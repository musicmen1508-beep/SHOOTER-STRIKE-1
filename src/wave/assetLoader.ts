import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { HOLD, SoldierMeta, W } from '../strike/types';
import { createRoundedBox, createSculptedPhalanxGeo, createTaperedLimb } from '../strike/sculptedHead';
import { GrenadeType, GRENADE_TYPES, WaveWeaponConfig, WEAPON_CONFIGS } from './types';
import {
  FingerKey,
  FingerOverrideMap,
  HandFistTuning,
  HandLabConfig,
  HandSide,
  loadHandLabConfig,
  resolveWeaponLabValues,
} from './handLabConfig';

export const ARENA_DTEX_KEYS = [
  'dtex4',
  'dtex5',
  'dtex8',
  'dtex10',
  'dtex13',
  'dtex14',
  'dtex16',
  'dtex18',
  'dtex22',
] as const;

export type ArenaDtexKey = (typeof ARENA_DTEX_KEYS)[number];

export interface LoadedWaveAssets {
  metaR: SoldierMeta;
  metaSA: SoldierMeta;
  /** Real photographic Dust 2 textures from /assets/strike/dtex/*.jpg */
  dtexImages: Record<string, HTMLImageElement>;
  /** Keyed by WaveShooter weapon key (`pistol`, `rifle`, `sniper`, `negev`, ...) */
  waveWeapons: Record<string, THREE.Object3D>;
  /** Keyed by Strike weapon id (`usp`, `ak47`, `m4a1`, `awp`, `negev`, ...) for SoldierRig.setGun */
  soldierWeapons: Record<string, THREE.Object3D>;
}

const RETRYABLE_HTTP_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function fetchWithRetry(url: string, attempts = 5, timeoutMs = 15000): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : 0;
    try {
      const res = await fetch(url, {
        signal: controller?.signal,
        cache: i > 0 ? 'no-store' : 'default',
      });
      if (timer) clearTimeout(timer);
      if (res.ok) return res;
      lastErr = new Error(`HTTP ${res.status} for ${url}`);
      if (!RETRYABLE_HTTP_STATUS.has(res.status)) {
        throw lastErr;
      }
    } catch (err) {
      if (timer) clearTimeout(timer);
      lastErr = err;
    }
    if (i < attempts - 1) {
      const backoff = Math.min(2400, 220 * Math.pow(2, i)) + Math.round(Math.random() * 140);
      await waitMs(backoff);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`Failed to fetch ${url}`);
}

async function runPool<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const count = Math.min(concurrency, items.length);
  const runners = Array.from({ length: count }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

async function fetchBinOptional(url: string): Promise<ArrayBuffer | null> {
  try {
    const res = await fetchWithRetry(url, 5, 18000);
    const buf = await res.arrayBuffer();
    return buf.byteLength > 0 ? buf : null;
  } catch (err) {
    console.warn(`[wave] Fallback procedural mesh after binary fetch error (${url}):`, err);
    return null;
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetchWithRetry(url, 5, 12000);
  return res.json() as Promise<T>;
}

function fitWeapon(o: THREE.Object3D, len: number): THREE.Group {
  const box = () => new THREE.Box3().setFromObject(o);
  let s = box().getSize(new THREE.Vector3());
  const maxDim = Math.max(s.x, s.y, s.z) || 1;
  o.scale.multiplyScalar(len / maxDim);

  const g = new THREE.Group();
  g.add(o);
  g.updateMatrixWorld(true);

  s = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());
  if (s.y >= s.x && s.y >= s.z) o.rotation.x = -Math.PI / 2;
  else if (s.x >= s.z) o.rotation.y = Math.PI / 2;

  g.updateMatrixWorld(true);
  const c = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3());
  o.position.sub(c);
  g.updateMatrixWorld(true);
  g.rotation.y = Math.PI;
  return g;
}

function calibrateGunMaterials(g: THREE.Object3D) {
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const convert = (mt: THREE.Material) => {
      const mAny = mt as THREE.MeshStandardMaterial & { name?: string; map?: THREE.Texture | null };
      const n = (mAny.name || '').toLowerCase();
      if (n.includes('scope') || n.includes('glass') || n.includes('lens')) {
        return new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(0x164a78),
          roughness: 0.08,
          metalness: 0.14,
          clearcoat: 0.45,
          clearcoatRoughness: 0.12,
          reflectivity: 0.65,
          envMapIntensity: 0.72,
          side: mAny.side ?? THREE.FrontSide,
        });
      }

      const col = mAny.color ? mAny.color.clone() : new THREE.Color(0x707b88);
      const lum = col.r * 0.299 + col.g * 0.587 + col.b * 0.114;
      let r = 0.48;
      let me = 0.36;
      let env = 0.58;

      if (n.includes('lightmetal') || n.includes('chrome')) {
        r = 0.26;
        me = 0.88;
        env = 0.74;
        col.lerp(new THREE.Color(0xcbd5e1), 0.14);
      } else if (n.includes('darkmetal') || n.includes('dark_metal')) {
        r = 0.36;
        me = 0.82;
        env = 0.64;
        if (lum > 0.32) col.multiplyScalar(0.65);
        col.lerp(new THREE.Color(0x28313d), 0.22);
      } else if (n.includes('metal') || n.includes('steel') || n.includes('barrel') || n.includes('mainlight')) {
        r = 0.32;
        me = 0.84;
        env = 0.68;
        if (lum > 0.42) col.multiplyScalar(0.76);
        col.lerp(new THREE.Color(0x475363), 0.18);
      } else if (n.includes('wood') || n.includes('grip_w')) {
        r = 0.64;
        me = 0.04;
        env = 0.34;
      } else if (n.includes('green')) {
        r = 0.58;
        me = 0.12;
        env = 0.42;
      } else if (n.includes('black') || n.includes('polymer') || n.includes('plastic') || n.includes('maindark')) {
        r = 0.60;
        me = 0.12;
        env = 0.36;
        if (lum > 0.30) col.multiplyScalar(0.70);
        col.lerp(new THREE.Color(0x1a2029), 0.2);
      } else if (n.includes('main') || n.includes('grey')) {
        r = 0.40;
        me = 0.68;
        env = 0.60;
        if (lum > 0.40) col.multiplyScalar(0.74);
        col.lerp(new THREE.Color(0x3a4452), 0.18);
      }

      if (mAny.map) {
        mAny.map.colorSpace = THREE.SRGBColorSpace;
      }
      return new THREE.MeshStandardMaterial({
        color: col,
        map: mAny.map || null,
        roughness: r,
        metalness: me,
        envMapIntensity: env,
        side: mAny.side ?? THREE.FrontSide,
      });
    };
    o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
  });
}

interface TacticalHardwareMaterials {
  anodized: THREE.MeshStandardMaterial;
  gunmetal: THREE.MeshStandardMaterial;
  brushedBolt: THREE.MeshStandardMaterial;
  polymer: THREE.MeshStandardMaterial;
  tanAccent: THREE.MeshStandardMaterial;
  oliveBox: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  shellRed: THREE.MeshStandardMaterial;
  boreDark: THREE.MeshStandardMaterial;
  lensBlue: THREE.MeshPhysicalMaterial;
  lensRuby: THREE.MeshPhysicalMaterial;
  reticleRed: THREE.MeshBasicMaterial;
  tritiumGreen: THREE.MeshStandardMaterial;
  laserEmitter: THREE.MeshStandardMaterial;
}

let cachedTacticalMats: TacticalHardwareMaterials | null = null;

function getTacticalHardwareMaterials(): TacticalHardwareMaterials {
  if (cachedTacticalMats) return cachedTacticalMats;
  cachedTacticalMats = {
    anodized: new THREE.MeshStandardMaterial({ color: 0x161b23, roughness: 0.34, metalness: 0.84, envMapIntensity: 0.68 }),
    gunmetal: new THREE.MeshStandardMaterial({ color: 0x36414f, roughness: 0.30, metalness: 0.86, envMapIntensity: 0.74 }),
    brushedBolt: new THREE.MeshStandardMaterial({ color: 0xa4b0bd, roughness: 0.24, metalness: 0.90, envMapIntensity: 0.80 }),
    polymer: new THREE.MeshStandardMaterial({ color: 0x191f27, roughness: 0.68, metalness: 0.12, envMapIntensity: 0.34 }),
    tanAccent: new THREE.MeshStandardMaterial({ color: 0x6a5a44, roughness: 0.42, metalness: 0.68, envMapIntensity: 0.56 }),
    oliveBox: new THREE.MeshStandardMaterial({ color: 0x3b4c39, roughness: 0.64, metalness: 0.14, envMapIntensity: 0.38 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xd0a440, roughness: 0.30, metalness: 0.88, envMapIntensity: 0.70 }),
    shellRed: new THREE.MeshStandardMaterial({ color: 0x9b2420, roughness: 0.50, metalness: 0.12, envMapIntensity: 0.35 }),
    boreDark: new THREE.MeshStandardMaterial({ color: 0x06080b, roughness: 0.92, metalness: 0.05 }),
    lensBlue: new THREE.MeshPhysicalMaterial({
      color: 0x17568e,
      roughness: 0.06,
      metalness: 0.14,
      clearcoat: 0.45,
      clearcoatRoughness: 0.10,
      reflectivity: 0.65,
      transparent: true,
      opacity: 0.74,
      envMapIntensity: 0.76,
    }),
    lensRuby: new THREE.MeshPhysicalMaterial({
      color: 0x761724,
      roughness: 0.06,
      metalness: 0.18,
      clearcoat: 0.45,
      clearcoatRoughness: 0.10,
      reflectivity: 0.65,
      transparent: true,
      opacity: 0.64,
      envMapIntensity: 0.76,
    }),
    reticleRed: new THREE.MeshBasicMaterial({ color: 0xff2818, transparent: true, opacity: 0.95 }),
    tritiumGreen: new THREE.MeshStandardMaterial({
      color: 0x3eff77,
      emissive: 0x26ee5a,
      emissiveIntensity: 1.45,
      roughness: 0.25,
      metalness: 0.1,
    }),
    laserEmitter: new THREE.MeshStandardMaterial({
      color: 0xd62420,
      emissive: 0xb41512,
      emissiveIntensity: 0.95,
      roughness: 0.24,
      metalness: 0.24,
    }),
  };
  return cachedTacticalMats;
}

function buildPicatinnyRail(length: number, width = 0.021, toothStep = 0.011): THREE.Group {
  const m = getTacticalHardwareMaterials();
  const g = new THREE.Group();
  const hw = width * 0.5;
  const h = 0.0068;

  // Chamfered Weaver/Picatinny cross-section extruded along Z
  const shape = new THREE.Shape();
  shape.moveTo(-hw * 0.74, 0);
  shape.lineTo(hw * 0.74, 0);
  shape.lineTo(hw * 0.74, h * 0.36);
  shape.lineTo(hw, h * 0.66);
  shape.lineTo(hw * 0.84, h);
  shape.lineTo(-hw * 0.84, h);
  shape.lineTo(-hw, h * 0.66);
  shape.lineTo(-hw * 0.74, h * 0.36);
  shape.closePath();

  const spine = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false }),
    m.anodized
  );
  spine.position.z = -length * 0.5;
  g.add(spine);

  const count = Math.max(3, Math.floor((length - 0.008) / toothStep));
  const toothGeo = new THREE.BoxGeometry(width * 0.98, 0.0032, toothStep * 0.52);
  const teeth = new THREE.InstancedMesh(toothGeo, m.gunmetal, count);
  const dummy = new THREE.Object3D();
  const startZ = -((count - 1) * toothStep) * 0.5;
  for (let i = 0; i < count; i++) {
    dummy.position.set(0, h + 0.0012, startZ + i * toothStep);
    dummy.updateMatrix();
    teeth.setMatrixAt(i, dummy.matrix);
  }
  teeth.instanceMatrix.needsUpdate = true;
  g.add(teeth);
  return g;
}

function buildHolographicSight(scale = 1.0): THREE.Group {
  const m = getTacticalHardwareMaterials();
  const g = new THREE.Group();

  // QD mount base + locking lever on +X (camera-facing) side
  const base = new THREE.Mesh(createRoundedBox(0.032, 0.011, 0.056, 0.002, 1), m.anodized);
  base.position.set(0, 0.0055, 0);
  g.add(base);

  const qdLever = new THREE.Mesh(createRoundedBox(0.005, 0.008, 0.022, 0.0015, 1), m.gunmetal);
  qdLever.position.set(0.0175, 0.0055, -0.006);
  qdLever.rotation.y = 0.08;
  g.add(qdLever);

  // Armored beveled U-arch hood extruded along Z
  const hoodOuterW = 0.0175;
  const hoodInnerW = 0.0132;
  const arch = new THREE.Shape();
  arch.moveTo(-hoodOuterW, 0.010);
  arch.lineTo(-hoodOuterW, 0.038);
  arch.lineTo(-hoodOuterW + 0.004, 0.043);
  arch.lineTo(hoodOuterW - 0.004, 0.043);
  arch.lineTo(hoodOuterW, 0.038);
  arch.lineTo(hoodOuterW, 0.010);
  arch.lineTo(hoodInnerW, 0.010);
  arch.lineTo(hoodInnerW, 0.036);
  arch.lineTo(hoodInnerW - 0.0025, 0.0385);
  arch.lineTo(-hoodInnerW + 0.0025, 0.0385);
  arch.lineTo(-hoodInnerW, 0.036);
  arch.lineTo(-hoodInnerW, 0.010);
  arch.closePath();

  const hood = new THREE.Mesh(
    new THREE.ExtrudeGeometry(arch, {
      depth: 0.034,
      bevelEnabled: true,
      bevelThickness: 0.0014,
      bevelSize: 0.0012,
      bevelSegments: 2,
    }),
    m.anodized
  );
  hood.position.set(0, 0, -0.021);
  g.add(hood);

  // Front battery housing shroud
  const batteryCap = new THREE.Mesh(createRoundedBox(0.028, 0.014, 0.024, 0.003, 1), m.gunmetal);
  batteryCap.position.set(0, 0.016, 0.018);
  g.add(batteryCap);

  // Side windage turret & elevation screw
  const windage = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.006, 12), m.tanAccent);
  windage.rotation.z = Math.PI / 2;
  windage.position.set(0.0185, 0.021, -0.004);
  g.add(windage);

  const elev = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.004, 12), m.tanAccent);
  elev.position.set(0.006, 0.044, -0.004);
  g.add(elev);

  // Rear brightness buttons (+ / -)
  for (const bx of [-0.006, 0.006]) {
    const btn = new THREE.Mesh(createRoundedBox(0.007, 0.006, 0.004, 0.001, 1), m.polymer);
    btn.position.set(bx, 0.012, -0.027);
    g.add(btn);
  }

  // Coated sapphire/ruby reflex glass + crisp glowing red-dot reticle
  const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.024, 0.024), m.lensRuby);
  lens.position.set(0, 0.0245, -0.003);
  lens.rotation.x = 0.08;
  g.add(lens);

  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0013, 8, 6), m.reticleRed);
  dot.position.set(0, 0.025, -0.0035);
  g.add(dot);

  const ring = new THREE.Mesh(new THREE.RingGeometry(0.0042, 0.005, 16), m.reticleRed);
  ring.position.set(0, 0.025, -0.0035);
  g.add(ring);

  if (scale !== 1.0) g.scale.setScalar(scale);
  return g;
}

function buildMicroPistolOptic(): THREE.Group {
  const m = getTacticalHardwareMaterials();
  const g = new THREE.Group();

  const base = new THREE.Mesh(createRoundedBox(0.021, 0.0045, 0.028, 0.0012, 1), m.anodized);
  base.position.set(0, 0.0022, 0);
  g.add(base);

  const arch = new THREE.Shape();
  arch.moveTo(-0.0105, 0.004);
  arch.lineTo(-0.0105, 0.0195);
  arch.lineTo(-0.007, 0.022);
  arch.lineTo(0.007, 0.022);
  arch.lineTo(0.0105, 0.0195);
  arch.lineTo(0.0105, 0.004);
  arch.lineTo(0.008, 0.004);
  arch.lineTo(0.008, 0.0185);
  arch.lineTo(0.0058, 0.0195);
  arch.lineTo(-0.0058, 0.0195);
  arch.lineTo(-0.008, 0.0185);
  arch.lineTo(-0.008, 0.004);
  arch.closePath();

  const shroud = new THREE.Mesh(
    new THREE.ExtrudeGeometry(arch, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.0008, bevelSize: 0.0007, bevelSegments: 1 }),
    m.anodized
  );
  shroud.position.set(0, 0, -0.004);
  g.add(shroud);

  const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.015, 0.0135), m.lensBlue);
  lens.position.set(0, 0.0125, 0.002);
  g.add(lens);

  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0009, 6, 6), m.reticleRed);
  dot.position.set(0, 0.0125, 0.0018);
  g.add(dot);
  return g;
}

type MuzzleDeviceStyle =
  | 'suppressor'
  | 'pistol_comp'
  | 'thread_cap'
  | 'smg_comp'
  | 'three_prong'
  | 'ak_brake'
  | 'sniper_brake'
  | 'breacher';

function buildMuzzleDevice(style: MuzzleDeviceStyle, r: number): { group: THREE.Group; extend: number } {
  const m = getTacticalHardwareMaterials();
  const g = new THREE.Group();

  if (style === 'suppressor') {
    const len = 0.092;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.06, r * 1.0, 0.014, 18), m.gunmetal);
    collar.rotation.x = Math.PI / 2;
    collar.position.z = 0.007;
    g.add(collar);

    const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len - 0.014, 20), m.anodized);
    body.rotation.x = Math.PI / 2;
    body.position.z = 0.014 + (len - 0.014) * 0.5;
    g.add(body);

    for (let i = 0; i < 4; i++) {
      const rib = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.03, r * 1.03, 0.0035, 20), m.gunmetal);
      rib.rotation.x = Math.PI / 2;
      rib.position.z = 0.024 + i * 0.017;
      g.add(rib);
    }

    const crown = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.94, 0.007, 18), m.gunmetal);
    crown.rotation.x = Math.PI / 2;
    crown.position.z = len + 0.001;
    g.add(crown);

    const bore = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.42, r * 0.42, 0.005, 14), m.boreDark);
    bore.rotation.x = Math.PI / 2;
    bore.position.z = len + 0.003;
    g.add(bore);
    return { group: g, extend: len };
  }

  if (style === 'sniper_brake') {
    const len = 0.046;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.15, r * 1.15, 0.01, 16), m.gunmetal);
    collar.rotation.x = Math.PI / 2;
    collar.position.z = 0.004;
    g.add(collar);

    const block = new THREE.Mesh(createRoundedBox(r * 2.55, r * 1.9, len - 0.008, 0.003, 1), m.anodized);
    block.position.z = 0.008 + (len - 0.008) * 0.5;
    g.add(block);

    for (const bz of [0.019, 0.034]) {
      const baffle = new THREE.Mesh(new THREE.BoxGeometry(r * 2.68, r * 1.15, 0.0065), m.boreDark);
      baffle.position.z = bz;
      g.add(baffle);
    }
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.56, r * 0.56, 0.008, 12), m.boreDark);
    bore.rotation.x = Math.PI / 2;
    bore.position.z = len - 0.001;
    g.add(bore);
    return { group: g, extend: len };
  }

  if (style === 'ak_brake') {
    const len = 0.036;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.18, r * 1.08, 0.014, 16), m.gunmetal);
    base.rotation.x = Math.PI / 2;
    base.position.z = 0.007;
    g.add(base);

    const chamber = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.24, r * 1.24, 0.022, 16), m.anodized);
    chamber.rotation.x = Math.PI / 2;
    chamber.position.z = 0.025;
    g.add(chamber);

    const sideSlot = new THREE.Mesh(new THREE.BoxGeometry(r * 2.65, r * 0.9, 0.008), m.boreDark);
    sideSlot.position.z = 0.024;
    g.add(sideSlot);

    const bore = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.008, 12), m.boreDark);
    bore.rotation.x = Math.PI / 2;
    bore.position.z = len - 0.001;
    g.add(bore);
    return { group: g, extend: len };
  }

  if (style === 'three_prong') {
    const len = 0.034;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.12, r * 1.1, 0.012, 16), m.gunmetal);
    collar.rotation.x = Math.PI / 2;
    collar.position.z = 0.006;
    g.add(collar);

    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2 + Math.PI / 6;
      const prong = new THREE.Mesh(createRoundedBox(r * 0.42, r * 0.54, 0.024, 0.0012, 1), m.anodized);
      prong.position.set(Math.cos(ang) * r * 0.88, Math.sin(ang) * r * 0.88, 0.022);
      prong.rotation.z = ang;
      g.add(prong);
    }
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, 0.008, 12), m.boreDark);
    bore.rotation.x = Math.PI / 2;
    bore.position.z = 0.012;
    g.add(bore);
    return { group: g, extend: len };
  }

  if (style === 'breacher') {
    const len = 0.032;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.24, r * 1.14, 0.022, 18), m.anodized);
    body.rotation.x = Math.PI / 2;
    body.position.z = 0.011;
    g.add(body);

    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(r * 0.24, 0.011, 5), m.gunmetal);
      tooth.rotation.x = Math.PI / 2;
      tooth.position.set(Math.cos(ang) * r * 1.0, Math.sin(ang) * r * 1.0, 0.026);
      g.add(tooth);
    }
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.72, 0.008, 14), m.boreDark);
    bore.rotation.x = Math.PI / 2;
    bore.position.z = 0.02;
    g.add(bore);
    return { group: g, extend: len };
  }

  if (style === 'pistol_comp') {
    const len = 0.022;
    const comp = new THREE.Mesh(createRoundedBox(r * 1.9, r * 2.05, len, 0.0025, 1), m.anodized);
    comp.position.z = len * 0.5;
    g.add(comp);
    const port = new THREE.Mesh(new THREE.BoxGeometry(r * 1.05, r * 0.5, 0.008), m.boreDark);
    port.position.set(0, r * 0.86, len * 0.52);
    g.add(port);
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.52, r * 0.52, 0.005, 12), m.boreDark);
    bore.rotation.x = Math.PI / 2;
    bore.position.z = len - 0.001;
    g.add(bore);
    return { group: g, extend: len };
  }

  // 'smg_comp' / 'thread_cap'
  const len = style === 'thread_cap' ? 0.015 : 0.028;
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.16, r * 1.12, len, 16), m.anodized);
  sleeve.rotation.x = Math.PI / 2;
  sleeve.position.z = len * 0.5;
  g.add(sleeve);
  if (style === 'smg_comp') {
    const port = new THREE.Mesh(new THREE.BoxGeometry(r * 2.45, r * 0.65, 0.007), m.boreDark);
    port.position.z = len * 0.62;
    g.add(port);
  }
  const bore = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.006, 12), m.boreDark);
  bore.rotation.x = Math.PI / 2;
  bore.position.z = len - 0.001;
  g.add(bore);
  return { group: g, extend: len };
}

function buildScopeEnhancement(r: number, length: number): THREE.Group {
  const m = getTacticalHardwareMaterials();
  const g = new THREE.Group();

  // Twin CNC scope rings with side clamping hex bolts
  for (const rz of [-length * 0.24, length * 0.22]) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.24, r * 1.24, 0.015, 18), m.anodized);
    ring.rotation.x = Math.PI / 2;
    ring.position.z = rz;
    g.add(ring);

    const clamp = new THREE.Mesh(createRoundedBox(0.007, r * 0.9, 0.013, 0.0015, 1), m.gunmetal);
    clamp.position.set(r * 1.25, -r * 0.35, rz);
    g.add(clamp);
  }

  // Elevation (top) & windage (+X camera-facing side) tactical turrets
  const elevTurret = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.48, r * 0.52, r * 0.68, 14), m.gunmetal);
  elevTurret.position.set(0, r * 1.18, -length * 0.02);
  g.add(elevTurret);

  const elevCap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.42, r * 0.42, 0.004, 14), m.tanAccent);
  elevCap.position.set(0, r * 1.54, -length * 0.02);
  g.add(elevCap);

  const windTurret = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.46, r * 0.5, r * 0.65, 14), m.gunmetal);
  windTurret.rotation.z = Math.PI / 2;
  windTurret.position.set(r * 1.15, 0, -length * 0.02);
  g.add(windTurret);

  // Extended front sunshade collar + sapphire coated objective & ocular lenses
  const sunshade = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.32, r * 1.24, 0.028, 18, 1, true), m.anodized);
  sunshade.rotation.x = Math.PI / 2;
  sunshade.position.z = length * 0.48;
  g.add(sunshade);

  const objLens = new THREE.Mesh(new THREE.CircleGeometry(r * 1.12, 18), m.lensBlue);
  objLens.position.z = length * 0.52;
  g.add(objLens);

  const ocLens = new THREE.Mesh(new THREE.CircleGeometry(r * 0.96, 18), m.lensBlue);
  ocLens.rotation.y = Math.PI;
  ocLens.position.z = -length * 0.5;
  g.add(ocLens);

  return g;
}

function buildChargingBolt(side: 1 | -1, style: 'ar' | 'ak' | 'hk' | 'bolt' | 'shotgun'): THREE.Group {
  const m = getTacticalHardwareMaterials();
  const g = new THREE.Group();

  if (style === 'ar') {
    const bar = new THREE.Mesh(createRoundedBox(0.028, 0.008, 0.016, 0.002, 1), m.gunmetal);
    g.add(bar);
    const latch = new THREE.Mesh(createRoundedBox(0.016, 0.009, 0.011, 0.002, 1), m.brushedBolt);
    latch.position.set(side * 0.016, 0, -0.002);
    g.add(latch);
  } else if (style === 'ak') {
    const carrier = new THREE.Mesh(createRoundedBox(0.008, 0.014, 0.068, 0.002, 1), m.brushedBolt);
    g.add(carrier);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.005, 0.015, 10), m.brushedBolt);
    knob.rotation.z = Math.PI / 2;
    knob.position.set(side * 0.009, 0.002, 0.022);
    g.add(knob);
  } else if (style === 'shotgun') {
    const carrier = new THREE.Mesh(createRoundedBox(0.006, 0.013, 0.054, 0.002, 1), m.gunmetal);
    g.add(carrier);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.0036, 0.0044, 0.011, 10), m.anodized);
    knob.rotation.z = Math.PI / 2;
    knob.position.set(side * 0.0065, 0.001, 0.016);
    g.add(knob);
  } else if (style === 'hk') {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0038, 0.013, 10), m.brushedBolt);
    stem.rotation.z = side * (Math.PI * 0.34);
    stem.position.set(side * 0.0045, 0.0025, 0);
    g.add(stem);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.0044, 10, 8), m.anodized);
    knob.position.set(side * 0.010, 0.005, 0);
    g.add(knob);
  } else {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0042, 0.026, 10), m.brushedBolt);
    stem.rotation.z = side * (Math.PI * 0.42);
    stem.position.set(side * 0.01, -0.003, 0);
    g.add(stem);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 12, 10), m.anodized);
    knob.scale.set(0.95, 1.15, 0.95);
    knob.position.set(side * 0.021, -0.008, 0);
    g.add(knob);
  }
  return g;
}

function buildSideLaserModule(compact = false): THREE.Group {
  const m = getTacticalHardwareMaterials();
  const g = new THREE.Group();
  const s = compact ? 0.82 : 1.0;

  const body = new THREE.Mesh(createRoundedBox(0.018 * s, 0.019 * s, 0.048 * s, 0.003, 1), m.anodized);
  g.add(body);

  const mount = new THREE.Mesh(createRoundedBox(0.007 * s, 0.012 * s, 0.032 * s, 0.0015, 1), m.gunmetal);
  mount.position.set(-0.011 * s, 0, 0);
  g.add(mount);

  const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.0068 * s, 0.0074 * s, 0.01 * s, 14), m.gunmetal);
  bezel.rotation.x = Math.PI / 2;
  bezel.position.set(0.001 * s, 0.001 * s, 0.026 * s);
  g.add(bezel);

  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.0052 * s, 12), m.lensBlue);
  lens.position.set(0.001 * s, 0.001 * s, 0.0312 * s);
  g.add(lens);

  const diode = new THREE.Mesh(new THREE.CylinderGeometry(0.0024 * s, 0.0024 * s, 0.004 * s, 10), m.laserEmitter);
  diode.rotation.x = Math.PI / 2;
  diode.position.set(-0.004 * s, -0.004 * s, 0.026 * s);
  g.add(diode);

  return g;
}

function buildTritiumSights(frontZ: number, rearZ: number, topY: number, height = 0.0052): THREE.Group {
  const m = getTacticalHardwareMaterials();
  const g = new THREE.Group();

  const frontPost = new THREE.Mesh(createRoundedBox(0.0038, height, 0.0085, 0.0008, 1), m.anodized);
  frontPost.position.set(0, topY + height * 0.5 - 0.0005, frontZ);
  g.add(frontPost);

  const frontDot = new THREE.Mesh(new THREE.SphereGeometry(0.0011, 8, 6), m.tritiumGreen);
  frontDot.position.set(0, topY + height * 0.78, frontZ - 0.0044);
  g.add(frontDot);

  for (const sx of [-0.0046, 0.0046]) {
    const ear = new THREE.Mesh(createRoundedBox(0.0042, height * 0.94, 0.009, 0.0008, 1), m.anodized);
    ear.position.set(sx, topY + height * 0.45 - 0.0005, rearZ);
    g.add(ear);

    const rearDot = new THREE.Mesh(new THREE.SphereGeometry(0.00095, 8, 6), m.tritiumGreen);
    rearDot.position.set(sx, topY + height * 0.72, rearZ - 0.0046);
    g.add(rearDot);
  }
  return g;
}

interface TacticalFitSpec {
  cx: number;
  maxZ: number;
  boreY: number;
  boreR: number;
  muzzleStyle: MuzzleDeviceStyle;
  railRange?: [number, number];
  holoZ?: number;
  holoScale?: number;
  rmrZ?: number;
  tritium?: { frontZ: number; rearZ: number; height?: number };
  underLight?: { z: number; y: number };
  sideLaser?: { x: number; y: number; z: number; compact?: boolean };
  scope?: { z: number; y: number; r: number; len: number };
  bolt?: { side: 1 | -1; style: 'ar' | 'ak' | 'hk' | 'bolt' | 'shotgun'; x: number; y: number; z: number };
  akBracket?: boolean;
}

const WEAPON_TACTICAL_SPECS: Record<string, TacticalFitSpec> = {
  pistol: {
    cx: 0,
    maxZ: 0.15,
    boreY: 0.068,
    boreR: 0.0108,
    muzzleStyle: 'suppressor',
    tritium: { frontZ: 0.125, rearZ: -0.095, height: 0.0054 },
    underLight: { z: 0.088, y: 0.024 },
  },
  glock: {
    cx: 0,
    maxZ: 0.15,
    boreY: 0.066,
    boreR: 0.0102,
    muzzleStyle: 'pistol_comp',
    tritium: { frontZ: 0.126, rearZ: -0.092, height: 0.0048 },
    underLight: { z: 0.086, y: 0.026 },
  },
  p228: {
    cx: 0,
    maxZ: 0.142,
    boreY: 0.066,
    boreR: 0.0098,
    muzzleStyle: 'thread_cap',
    rmrZ: -0.048,
    tritium: { frontZ: 0.118, rearZ: -0.096, height: 0.0048 },
    underLight: { z: 0.082, y: 0.024 },
  },
  fiveseven: {
    cx: 0,
    maxZ: 0.149,
    boreY: 0.084,
    boreR: 0.0098,
    muzzleStyle: 'thread_cap',
    rmrZ: -0.045,
    tritium: { frontZ: 0.122, rearZ: -0.096, height: 0.0048 },
    underLight: { z: 0.084, y: 0.042 },
  },
  deagle: {
    cx: 0,
    maxZ: 0.148,
    boreY: 0.052,
    boreR: 0.0106,
    muzzleStyle: 'pistol_comp',
    railRange: [-0.04, 0.085],
    rmrZ: -0.015,
    underLight: { z: 0.084, y: 0.022 },
  },
  mp5: {
    cx: 0,
    maxZ: 0.25,
    boreY: 0.094,
    boreR: 0.0105,
    muzzleStyle: 'smg_comp',
    railRange: [-0.04, 0.085],
    holoZ: 0.022,
    holoScale: 0.82,
    bolt: { side: 1, style: 'hk', x: 0.02, y: 0.112, z: 0.148 },
    sideLaser: { x: 0.024, y: 0.088, z: 0.192, compact: true },
  },
  ump: {
    cx: 0,
    maxZ: 0.223,
    boreY: 0.064,
    boreR: 0.0105,
    muzzleStyle: 'smg_comp',
    railRange: [-0.06, 0.1],
    holoZ: 0.012,
    holoScale: 0.84,
    bolt: { side: 1, style: 'hk', x: 0.02, y: 0.082, z: 0.145 },
    sideLaser: { x: 0.024, y: 0.062, z: 0.188, compact: true },
  },
  p90: {
    cx: 0,
    maxZ: 0.25,
    boreY: 0.058,
    boreR: 0.01,
    muzzleStyle: 'smg_comp',
    railRange: [0.055, 0.148],
    holoZ: 0.1,
    holoScale: 0.78,
    sideLaser: { x: 0.025, y: 0.06, z: 0.176, compact: true },
  },
  m3: {
    cx: 0,
    maxZ: 0.375,
    boreY: 0.043,
    boreR: 0.012,
    muzzleStyle: 'breacher',
    railRange: [-0.1, 0.045],
    holoZ: -0.028,
    holoScale: 0.80,
    bolt: { side: -1, style: 'shotgun', x: -0.015, y: 0.027, z: -0.036 },
  },
  shotgun: {
    cx: 0,
    maxZ: 0.375,
    boreY: 0.04,
    boreR: 0.012,
    muzzleStyle: 'breacher',
    railRange: [-0.1, 0.045],
    holoZ: -0.028,
    holoScale: 0.80,
    bolt: { side: -1, style: 'shotgun', x: -0.015, y: 0.024, z: -0.036 },
  },
  famas: {
    cx: 0,
    maxZ: 0.4,
    boreY: 0.077,
    boreR: 0.0105,
    muzzleStyle: 'three_prong',
    railRange: [-0.07, 0.095],
    holoZ: 0.018,
    holoScale: 0.88,
    sideLaser: { x: 0.024, y: 0.078, z: 0.235, compact: true },
  },
  galil: {
    cx: 0,
    maxZ: 0.4,
    boreY: 0.092,
    boreR: 0.0108,
    muzzleStyle: 'ak_brake',
    railRange: [-0.08, 0.08],
    holoZ: 0.0,
    holoScale: 0.88,
    bolt: { side: -1, style: 'ak', x: -0.019, y: 0.09, z: 0.02 },
    sideLaser: { x: 0.024, y: 0.086, z: 0.245, compact: true },
  },
  m4: {
    cx: 0,
    maxZ: 0.4,
    boreY: 0.071,
    boreR: 0.0105,
    muzzleStyle: 'three_prong',
    railRange: [-0.045, 0.1],
    holoZ: 0.028,
    holoScale: 0.90,
    bolt: { side: 1, style: 'ar', x: 0.0, y: 0.094, z: -0.105 },
    sideLaser: { x: 0.027, y: 0.072, z: 0.235, compact: false },
  },
  rifle: {
    cx: 0,
    maxZ: 0.4,
    boreY: 0.09,
    boreR: 0.0108,
    muzzleStyle: 'ak_brake',
    railRange: [-0.06, 0.085],
    holoZ: 0.015,
    holoScale: 0.88,
    akBracket: true,
    bolt: { side: -1, style: 'ak', x: -0.02, y: 0.102, z: 0.04 },
    sideLaser: { x: 0.024, y: 0.092, z: 0.245, compact: true },
  },
  sg552: {
    cx: 0,
    maxZ: 0.4,
    boreY: 0.096,
    boreR: 0.0105,
    muzzleStyle: 'three_prong',
    scope: { z: 0.0, y: 0.145, r: 0.017, len: 0.145 },
    sideLaser: { x: 0.026, y: 0.096, z: 0.235, compact: true },
  },
  aug: {
    cx: 0,
    maxZ: 0.4,
    boreY: 0.072,
    boreR: 0.0105,
    muzzleStyle: 'three_prong',
    scope: { z: 0.035, y: 0.101, r: 0.014, len: 0.135 },
    sideLaser: { x: 0.025, y: 0.072, z: 0.235, compact: true },
  },
  scout: {
    cx: 0.01,
    maxZ: 0.5,
    boreY: 0.044,
    boreR: 0.0115,
    muzzleStyle: 'sniper_brake',
    scope: { z: 0.0, y: 0.084, r: 0.0155, len: 0.21 },
    bolt: { side: -1, style: 'bolt', x: -0.012, y: 0.042, z: -0.055 },
  },
  g3sg1: {
    cx: 0.011,
    maxZ: 0.5,
    boreY: 0.026,
    boreR: 0.011,
    muzzleStyle: 'sniper_brake',
    scope: { z: -0.01, y: 0.067, r: 0.015, len: 0.21 },
    sideLaser: { x: 0.033, y: 0.028, z: 0.245, compact: true },
  },
  sniper: {
    cx: 0.008,
    maxZ: 0.5,
    boreY: 0.041,
    boreR: 0.0125,
    muzzleStyle: 'sniper_brake',
    scope: { z: 0.0, y: 0.086, r: 0.0175, len: 0.22 },
    bolt: { side: -1, style: 'bolt', x: -0.014, y: 0.042, z: -0.06 },
  },
};

function sampleSurfaceTopY(model: THREE.Object3D, x: number, z: number, fallbackY: number): number {
  model.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(x, 0.5, z), new THREE.Vector3(0, -1, 0));
  const hits = ray.intersectObject(model, true);
  if (hits.length > 0) return hits[0].point.y;
  return fallbackY;
}

function attachTacticalWeaponDetails(model: THREE.Object3D, cfg: WaveWeaponConfig): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.add(model);
  const spec = WEAPON_TACTICAL_SPECS[cfg.key];
  if (!spec) return wrapper;

  // 1. Precision Muzzle Device (Suppressor / Slotted Brake / 3-Prong Flash Hider / Breacher)
  const { group: muzzleDev, extend } = buildMuzzleDevice(spec.muzzleStyle, spec.boreR);
  muzzleDev.position.set(spec.cx, spec.boreY, spec.maxZ - 0.004);
  wrapper.add(muzzleDev);
  wrapper.userData.muzzleExtend = extend;

  // 2. Top Toothed Picatinny Rail & Holographic Sight or Micro Pistol Optic
  let railTopY = 0;
  if (spec.railRange) {
    const [z0, z1] = spec.railRange;
    const len = z1 - z0;
    const zMid = (z0 + z1) * 0.5;
    const probed = Math.max(
      sampleSurfaceTopY(model, spec.cx, zMid, spec.boreY + 0.025),
      sampleSurfaceTopY(model, spec.cx, z0 + len * 0.25, spec.boreY + 0.025),
      sampleSurfaceTopY(model, spec.cx, z1 - len * 0.25, spec.boreY + 0.025)
    );
    const railBaseY = probed - 0.0012;
    const rail = buildPicatinnyRail(len, cfg.category === 'pistol' ? 0.017 : 0.021);
    rail.position.set(spec.cx, railBaseY, zMid);
    wrapper.add(rail);
    railTopY = railBaseY + 0.0085;

    if (spec.akBracket) {
      const m = getTacticalHardwareMaterials();
      const sidePlate = new THREE.Mesh(createRoundedBox(0.006, 0.022, 0.075, 0.0015, 1), m.anodized);
      sidePlate.position.set(0.021, railBaseY - 0.048, zMid);
      wrapper.add(sidePlate);
      const riserArm = new THREE.Mesh(createRoundedBox(0.012, 0.056, 0.032, 0.002, 1), m.gunmetal);
      riserArm.position.set(0.017, railBaseY - 0.024, zMid);
      riserArm.rotation.z = 0.24;
      wrapper.add(riserArm);
    }
  }

  let sightOffset: THREE.Vector3 | null = null;

  if (spec.holoZ !== undefined) {
    const hs = spec.holoScale ?? 1.0;
    const holo = buildHolographicSight(hs);
    const baseY = railTopY || sampleSurfaceTopY(model, spec.cx, spec.holoZ, spec.boreY + 0.03);
    const hy = baseY - 0.0005;
    holo.position.set(spec.cx, hy, spec.holoZ);
    wrapper.add(holo);
    sightOffset = new THREE.Vector3(spec.cx, hy + 0.025 * hs, spec.holoZ - 0.0035 * hs);
  }

  if (spec.rmrZ !== undefined) {
    const rmr = buildMicroPistolOptic();
    const baseY = railTopY || sampleSurfaceTopY(model, spec.cx, spec.rmrZ, spec.boreY + 0.02);
    const ry = baseY - 0.0006;
    rmr.position.set(spec.cx, ry, spec.rmrZ);
    wrapper.add(rmr);
    sightOffset = new THREE.Vector3(spec.cx, ry + 0.0125, spec.rmrZ + 0.0018);
  }

  // 3. Tritium 3-Dot Iron Sights (Pistols)
  if (spec.tritium) {
    const topY = sampleSurfaceTopY(model, spec.cx, spec.tritium.frontZ, spec.boreY + 0.02);
    const th = spec.tritium.height ?? 0.0052;
    const sights = buildTritiumSights(spec.tritium.frontZ, spec.tritium.rearZ, topY, th);
    sights.position.x = spec.cx;
    wrapper.add(sights);
    if (!sightOffset) {
      sightOffset = new THREE.Vector3(spec.cx, topY + th * 0.78, spec.tritium.frontZ - 0.0044);
    }
  }

  if (sightOffset) {
    wrapper.userData.sightOffset = sightOffset;
  }

  // 4. Sniper / Bullpup Scope Rings, Knurled Turrets & Coated Sapphire Lenses
  if (spec.scope) {
    const sc = buildScopeEnhancement(spec.scope.r, spec.scope.len);
    sc.position.set(spec.cx, spec.scope.y, spec.scope.z);
    wrapper.add(sc);
  }

  // 5. Machined Charging Handle / Bolt Knob
  if (spec.bolt) {
    const bolt = buildChargingBolt(spec.bolt.side, spec.bolt.style);
    bolt.position.set(spec.bolt.x, spec.bolt.y, spec.bolt.z);
    wrapper.add(bolt);
  }

  // 6. Side / Underbarrel Tactical Laser / Light Module (strictly clear of hand grips)
  if (spec.underLight) {
    const mod = buildSideLaserModule(true);
    mod.rotation.z = -Math.PI / 2;
    mod.position.set(spec.cx, spec.underLight.y, spec.underLight.z);
    wrapper.add(mod);
  }
  if (spec.sideLaser) {
    const mod = buildSideLaserModule(spec.sideLaser.compact ?? false);
    mod.position.set(spec.sideLaser.x, spec.sideLaser.y, spec.sideLaser.z);
    wrapper.add(mod);
  }

  wrapper.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return wrapper;
}

export function buildProceduralNegev(): THREE.Group {
  const m = getTacticalHardwareMaterials();
  const g = new THREE.Group();

  // Chamfered steel LMG receiver silhouette
  const recShape = new THREE.Shape();
  recShape.moveTo(-0.033, -0.028);
  recShape.lineTo(0.033, -0.028);
  recShape.lineTo(0.035, 0.038);
  recShape.lineTo(0.027, 0.058);
  recShape.lineTo(-0.027, 0.058);
  recShape.lineTo(-0.035, 0.038);
  recShape.closePath();

  const receiver = new THREE.Mesh(
    new THREE.ExtrudeGeometry(recShape, { depth: 0.35, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.0025, bevelSegments: 2 }),
    m.gunmetal
  );
  receiver.position.set(0, 0.008, -0.14);
  g.add(receiver);

  // Side reinforcement ribs & ejection port plate
  const sidePlate = new THREE.Mesh(createRoundedBox(0.008, 0.034, 0.17, 0.002, 1), m.anodized);
  sidePlate.position.set(0.034, 0.02, 0.02);
  g.add(sidePlate);

  const boltHandle = buildChargingBolt(-1, 'ak');
  boltHandle.position.set(-0.036, 0.024, 0.02);
  g.add(boltHandle);

  // Hinged feed-tray cover + toothed Picatinny rail + Armored Holographic Sight
  const feedCover = new THREE.Mesh(createRoundedBox(0.058, 0.028, 0.22, 0.006, 2), m.anodized);
  feedCover.position.set(0, 0.072, 0.025);
  g.add(feedCover);

  const topRail = buildPicatinnyRail(0.205, 0.022, 0.011);
  topRail.position.set(0, 0.085, 0.02);
  g.add(topRail);

  const holo = buildHolographicSight(1.02);
  holo.position.set(0, 0.093, 0.0);
  g.add(holo);

  // Ventilated barrel heat shroud with cooling collar rings + heavy fluted barrel + gas block
  const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.027, 0.24, 18), m.anodized);
  shroud.rotation.x = Math.PI / 2;
  shroud.position.set(0, 0.025, 0.32);
  g.add(shroud);

  for (let i = 0; i < 6; i++) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.0275, 0.0275, 0.008, 18), m.gunmetal);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.025, 0.225 + i * 0.036);
    g.add(ring);

    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.057, 0.01, 0.015), m.boreDark);
    slot.position.set(0, 0.029, 0.242 + i * 0.034);
    g.add(slot);
  }

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0135, 0.43, 18), m.gunmetal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.025, 0.425);
  g.add(barrel);

  const gasBlock = new THREE.Mesh(createRoundedBox(0.024, 0.044, 0.026, 0.003, 1), m.anodized);
  gasBlock.position.set(0, 0.015, 0.485);
  g.add(gasBlock);

  const gasTube = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.25, 14), m.gunmetal);
  gasTube.rotation.x = Math.PI / 2;
  gasTube.position.set(0, -0.004, 0.34);
  g.add(gasTube);

  // Front sight tower with glowing tritium dot + 3-prong birdcage muzzle brake
  const frontPost = buildTritiumSights(0.495, -0.1, 0.036, 0.018);
  g.add(frontPost);

  const { group: muzzleDev, extend } = buildMuzzleDevice('three_prong', 0.013);
  muzzleDev.position.set(0, 0.025, 0.635);
  g.add(muzzleDev);

  // Side tactical laser ahead of left hand
  const laser = buildSideLaserModule(false);
  laser.position.set(0.034, 0.024, 0.38);
  g.add(laser);

  // Ribbed 100-round olive ammo box + articulated brass belt with dark steel links
  const box = new THREE.Mesh(createRoundedBox(0.092, 0.118, 0.112, 0.012, 2), m.oliveBox);
  box.position.set(-0.024, -0.08, 0.058);
  g.add(box);

  for (const rz of [0.028, 0.058, 0.088]) {
    const rib = new THREE.Mesh(createRoundedBox(0.096, 0.104, 0.008, 0.002, 1), m.polymer);
    rib.position.set(-0.024, -0.08, rz);
    g.add(rib);
  }

  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const rx = -0.044 + t * 0.014;
    const ry = -0.02 + t * 0.048;
    const round = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0048, 0.034, 10), m.brass);
    round.rotation.x = Math.PI / 2;
    round.position.set(rx, ry, 0.058);
    g.add(round);

    const link = new THREE.Mesh(createRoundedBox(0.006, 0.006, 0.014, 0.001, 1), m.anodized);
    link.position.set(rx - 0.002, ry, 0.058);
    g.add(link);
  }

  // Ergonomic grip + curved trigger & guard + multi-piece skeletal stock
  const grip = new THREE.Mesh(createRoundedBox(0.032, 0.106, 0.044, 0.008, 2), m.polymer);
  grip.position.set(0, -0.066, -0.085);
  grip.rotation.x = -0.3;
  g.add(grip);

  const guard = new THREE.Mesh(new THREE.TorusGeometry(0.015, 0.0028, 8, 14, Math.PI * 1.1), m.anodized);
  guard.rotation.y = Math.PI / 2;
  guard.position.set(0, -0.03, -0.055);
  g.add(guard);

  const trigger = new THREE.Mesh(createRoundedBox(0.004, 0.016, 0.005, 0.001, 1), m.brushedBolt);
  trigger.position.set(0, -0.028, -0.058);
  trigger.rotation.x = 0.25;
  g.add(trigger);

  const stockTop = new THREE.Mesh(createRoundedBox(0.024, 0.022, 0.22, 0.005, 1), m.anodized);
  stockTop.position.set(0, 0.022, -0.245);
  g.add(stockTop);

  const stockStrut = new THREE.Mesh(createRoundedBox(0.018, 0.016, 0.2, 0.004, 1), m.gunmetal);
  stockStrut.position.set(0, -0.022, -0.24);
  stockStrut.rotation.x = 0.14;
  g.add(stockStrut);

  const stockPad = new THREE.Mesh(createRoundedBox(0.034, 0.098, 0.028, 0.006, 2), m.polymer);
  stockPad.position.set(0, -0.008, -0.345);
  g.add(stockPad);

  const wrapper = new THREE.Group();
  wrapper.add(g);
  wrapper.userData.muzzleExtend = extend * 0.5;
  wrapper.userData.sightOffset = new THREE.Vector3(0, 0.093 + 0.025 * 1.02, -0.0035 * 1.02);
  wrapper.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return wrapper;
}

export interface FirstPersonArmsRig {
  root: THREE.Group;
  rightArm: THREE.Group;
  leftArm: THREE.Group;
  restRightPos: THREE.Vector3;
  restLeftPos: THREE.Vector3;
  applyAnim: (p: {
    reload: number;
    draw: number;
    inspect: number;
    kick: number;
    sprint: number;
  }) => void;
  setFingerHighlight?: (handSide: HandSide | null, fingerKey: FingerKey | null) => void;
}

export type GripStyle = 'pistol' | 'cclamp' | 'cradle' | 'foregrip';
export type MagType = 'pistol' | 'smg' | 'curved_ak' | 'stanag' | 'p90_top' | 'sniper' | 'drum' | 'shell';

export interface WeaponGripProfile {
  rightPos: [number, number, number];
  rightRot?: [number, number, number];
  leftPos: [number, number, number];
  leftRot?: [number, number, number];
  gripStyle: GripStyle;
  gripWidth: number;
  magType: MagType;
  magWell: [number, number, number];
  boltPos: [number, number, number];
  rightPalmRotOffset?: [number, number, number];
  leftPalmRotOffset?: [number, number, number];
  fingerDefaults?: {
    right?: FingerOverrideMap;
    left?: FingerOverrideMap;
  };
}

export const WEAPON_GRIP_PROFILES: Record<string, WeaponGripProfile> = {
  pistol: {
    rightPos: [0.035, -0.034, 0.123],
    rightRot: [-0.06, 0.07, -0.09],
    leftPos: [-0.09, -0.25, 0.16],
    leftRot: [0.05, -0.08, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.0205,
    magType: 'pistol',
    magWell: [0.008, -0.082, 0.08],
    boltPos: [-0.01, 0.024, 0.048],
    fingerDefaults: {
      right: {
        thumb: { c1: -0.24, c2: 0.10, yaw: -0.18, roll: 0.08, offsetX: -0.004, offsetY: 0.002, offsetZ: -0.002 },
        index: { c1: 0.25, c2: 0.08, c3: -0.24, yaw: 0.18, roll: -0.04, offsetY: 0.004, offsetZ: 0.003 },
        middle: { c1: 0.00, c2: 0.08, c3: 0.02, offsetZ: -0.004 },
        ring: { c1: 0.06, c2: 0.16, c3: 0.08, offsetZ: -0.004 },
        pinky: { c1: 0.14, c2: 0.26, c3: 0.14, offsetZ: -0.004 },
      },
    },
  },
  glock: {
    rightPos: [0.035, -0.036, 0.126],
    rightRot: [-0.06, 0.07, -0.09],
    leftPos: [-0.09, -0.25, 0.16],
    leftRot: [0.05, -0.08, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.027,
    magType: 'pistol',
    magWell: [0.008, -0.082, 0.08],
    boltPos: [-0.01, 0.024, 0.05],
  },
  p228: {
    rightPos: [0.034, -0.038, 0.128],
    rightRot: [-0.06, 0.07, -0.09],
    leftPos: [-0.09, -0.25, 0.16],
    leftRot: [0.05, -0.08, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.026,
    magType: 'pistol',
    magWell: [0.008, -0.082, 0.084],
    boltPos: [-0.01, 0.024, 0.05],
  },
  fiveseven: {
    rightPos: [0.030, -0.040, 0.136],
    rightRot: [-0.06, 0.07, -0.09],
    leftPos: [-0.09, -0.25, 0.16],
    leftRot: [0.05, -0.08, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.021,
    magType: 'pistol',
    magWell: [0.008, -0.082, 0.086],
    boltPos: [-0.01, 0.024, 0.052],
  },
  deagle: {
    rightPos: [0.022, -0.028, 0.142],
    rightRot: [-0.06, 0.07, -0.09],
    leftPos: [-0.09, -0.25, 0.17],
    leftRot: [0.05, -0.08, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.014,
    magType: 'pistol',
    magWell: [0.009, -0.086, 0.096],
    boltPos: [-0.012, 0.026, 0.056],
  },
  mp5: {
    rightPos: [0.020, -0.014, 0.184],
    rightRot: [-0.20, 0.04, -0.04],
    leftPos: [-0.011, 0.038, -0.114],
    leftRot: [-0.14, -0.22, 0.30],
    gripStyle: 'foregrip',
    gripWidth: 0.02045,
    magType: 'smg',
    magWell: [-0.004, -0.072, -0.032],
    boltPos: [-0.028, 0.032, -0.105],
    rightPalmRotOffset: [0.04, -0.12, -0.34],
    leftPalmRotOffset: [-0.12, 0.04, 0.94],
    fingerDefaults: {
      right: {
        thumb: { c1: 0.1, c2: 0.06, yaw: -0.36, roll: -0.04, offsetX: 0.014, offsetY: -0.015, offsetZ: -0.007 },
        index: { c1: 0.12, c2: 0.02, c3: -0.06, yaw: 0.14, roll: -0.03, offsetX: 0.003, offsetY: 0.003, offsetZ: 0.006 },
        middle: { c1: -0.19, c2: -0.11, c3: 0.09, yaw: 0.0, roll: 0.0, offsetZ: -0.006 },
        ring: { c1: -0.17, c2: -0.09, c3: 0.11, yaw: 0.0, roll: -0.04, offsetX: -0.001, offsetY: -0.002, offsetZ: -0.003 },
        pinky: { c1: -0.11, c2: -0.03, c3: 0.15, yaw: 0.0, roll: -0.08, offsetX: -0.002, offsetY: -0.003, offsetZ: -0.001 },
      },
      left: {
        thumb: { c1: 0.04, c2: 0.16, yaw: -0.98, roll: 0.04, offsetX: 0.008, offsetY: 0.008, offsetZ: 0.004 },
        index: { c1: 0.19, c2: 0.21, c3: 0.145, yaw: 0.0, roll: -0.03 },
        middle: { c1: 0.16, c2: 0.18, c3: 0.125, yaw: 0.0, roll: -0.01 },
        ring: { c1: 0.13, c2: 0.15, c3: 0.105, yaw: 0.0, roll: 0.01 },
        pinky: { c1: 0.11, c2: 0.13, c3: 0.085, yaw: 0.0, roll: 0.03 },
      },
    },
  },
  ump: {
    rightPos: [0.022, -0.018, 0.064],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.004, 0.009, -0.16],
    leftRot: [-0.08, -0.32, 0.85],
    gripStyle: 'foregrip',
    gripWidth: 0.020,
    magType: 'smg',
    magWell: [-0.004, -0.078, -0.068],
    boltPos: [-0.028, 0.032, -0.115],
  },
  p90: {
    rightPos: [0.022, -0.016, 0.052],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.004, -0.084, -0.172],
    leftRot: [-0.08, -0.32, 0.85],
    gripStyle: 'foregrip',
    gripWidth: 0.018,
    magType: 'p90_top',
    magWell: [-0.01, 0.044, -0.045],
    boltPos: [-0.026, 0.016, -0.04],
  },
  m3: {
    rightPos: [0.020, 0.006, 0.208],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.004, -0.042, -0.15],
    leftRot: [-0.08, -0.32, 0.85],
    gripStyle: 'foregrip',
    gripWidth: 0.018,
    magType: 'shell',
    magWell: [-0.008, -0.052, 0.02],
    boltPos: [-0.024, 0.016, 0.055],
  },
  shotgun: {
    rightPos: [0.023, 0.008, 0.208],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.004, -0.039, -0.144],
    leftRot: [-0.08, -0.32, 0.85],
    gripStyle: 'foregrip',
    gripWidth: 0.017,
    magType: 'shell',
    magWell: [-0.008, -0.052, 0.015],
    boltPos: [-0.024, 0.016, 0.045],
  },
  famas: {
    rightPos: [0.028, -0.032, 0.198],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.004, 0.012, -0.14],
    leftRot: [-0.08, -0.32, 0.85],
    gripStyle: 'foregrip',
    gripWidth: 0.021,
    magType: 'stanag',
    magWell: [-0.004, -0.078, 0.01],
    boltPos: [-0.022, 0.052, 0.02],
  },
  galil: {
    rightPos: [0.019, -0.010, 0.204],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.004, 0.017, -0.142],
    leftRot: [-0.08, -0.32, 0.85],
    gripStyle: 'foregrip',
    gripWidth: 0.016,
    magType: 'curved_ak',
    magWell: [-0.004, -0.088, 0.01],
    boltPos: [-0.026, 0.024, 0.06],
  },
  m4: {
    rightPos: [0.027, -0.030, 0.198],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.004, 0.003, -0.144],
    leftRot: [-0.08, -0.32, 0.85],
    gripStyle: 'foregrip',
    gripWidth: 0.025,
    magType: 'stanag',
    magWell: [-0.004, -0.085, 0.022],
    boltPos: [-0.02, 0.036, 0.105],
  },
  rifle: {
    rightPos: [0.021, -0.018, 0.362],
    rightRot: [-0.22, 0.04, -0.04],
    leftPos: [-0.017, 0.021, -0.115],
    leftRot: [-0.04, -0.22, 0.42],
    gripStyle: 'foregrip',
    gripWidth: 0.020,
    magType: 'curved_ak',
    magWell: [-0.004, -0.096, 0.095],
    boltPos: [0.01, 0.032, 0.145],
    rightPalmRotOffset: [0.06, -0.14, -0.34],
    leftPalmRotOffset: [-0.14, 0.06, 0.86],
    fingerDefaults: {
      right: {
        thumb: { c1: -0.04, c2: 0.16, yaw: 0.04, roll: -0.18, offsetX: 0.010, offsetY: -0.015, offsetZ: 0.002 },
        index: { c1: 0.13, c2: -0.06, c3: -0.36, yaw: 0.015, roll: -0.02, offsetX: -0.0075, offsetY: 0.0125, offsetZ: -0.009 },
        middle: { c1: -0.04, c2: -0.22, c3: -0.18, offsetZ: 0.002 },
        ring: { c1: -0.02, c2: -0.20, c3: -0.16, offsetZ: 0.004 },
        pinky: { c1: 0.00, c2: -0.16, c3: -0.14, offsetZ: 0.006 },
      },
      left: {
        thumb: { c1: 0.16, c2: 0.44, yaw: -0.92, roll: 0.16 },
        index: { c1: 0.36, c2: 0.42, c3: 0.24, yaw: 0.08 },
        middle: { c1: 0.28, c2: 0.34, c3: 0.20, yaw: 0.0 },
        ring: { c1: 0.26, c2: 0.32, c3: 0.20, yaw: 0.0 },
        pinky: { c1: 0.26, c2: 0.34, c3: 0.22, yaw: -0.02 },
      },
    },
  },
  aug: {
    rightPos: [0.018, -0.052, 0.068],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.004, -0.068, -0.10],
    leftRot: [-0.08, -0.32, 0.85],
    gripStyle: 'foregrip',
    gripWidth: 0.016,
    magType: 'stanag',
    magWell: [-0.004, -0.088, 0.175],
    boltPos: [-0.03, 0.028, 0.02],
  },
  sg552: {
    rightPos: [0.021, -0.052, 0.182],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.004, 0.050, -0.148],
    leftRot: [-0.08, -0.32, 0.85],
    gripStyle: 'foregrip',
    gripWidth: 0.026,
    magType: 'stanag',
    magWell: [-0.004, -0.086, 0.18],
    boltPos: [-0.026, 0.028, 0.03],
  },
  scout: {
    rightPos: [0.012, 0.004, 0.226],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.014, -0.028, -0.135],
    leftRot: [-0.08, -0.32, 0.85],
    gripStyle: 'foregrip',
    gripWidth: 0.016,
    magType: 'sniper',
    magWell: [-0.004, -0.072, 0.11],
    boltPos: [-0.022, 0.036, 0.17],
  },
  sniper: {
    rightPos: [0.012, 0.004, 0.224],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.012, -0.026, -0.125],
    leftRot: [-0.08, -0.32, 0.85],
    gripStyle: 'foregrip',
    gripWidth: 0.016,
    magType: 'sniper',
    magWell: [-0.004, -0.075, 0.11],
    boltPos: [-0.022, 0.036, 0.175],
  },
  g3sg1: {
    rightPos: [0.011, -0.012, 0.222],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.015, -0.050, -0.135],
    leftRot: [-0.08, -0.32, 0.85],
    gripStyle: 'foregrip',
    gripWidth: 0.016,
    magType: 'sniper',
    magWell: [-0.004, -0.082, 0.095],
    boltPos: [-0.024, 0.034, -0.02],
  },
  negev: {
    rightPos: [0.025, -0.058, 0.114],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.004, -0.068, -0.225],
    leftRot: [-0.08, -0.32, 0.85],
    gripStyle: 'foregrip',
    gripWidth: 0.032,
    magType: 'drum',
    magWell: [0.02, -0.088, -0.055],
    boltPos: [-0.032, 0.022, 0.01],
  },
};

function buildMagazineProp(magType: MagType): THREE.Group {
  const g = new THREE.Group();
  const magSteel = new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.48, metalness: 0.65, envMapIntensity: 0.42 });
  const magPoly = new THREE.MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.7, metalness: 0.14, envMapIntensity: 0.28 });
  const bakelite = new THREE.MeshStandardMaterial({ color: 0x6f3922, roughness: 0.62, metalness: 0.1, envMapIntensity: 0.28 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd0a846, roughness: 0.36, metalness: 0.78, envMapIntensity: 0.55 });
  const shellRed = new THREE.MeshStandardMaterial({ color: 0x8d1f1c, roughness: 0.52, metalness: 0.1 });
  const drumOlive = new THREE.MeshStandardMaterial({ color: 0x38462e, roughness: 0.62, metalness: 0.15 });

  if (magType === 'pistol') {
    const body = new THREE.Mesh(createRoundedBox(0.02, 0.095, 0.03, 0.004, 1), magSteel);
    body.rotation.x = 0.22;
    g.add(body);
    const pad = new THREE.Mesh(createRoundedBox(0.023, 0.013, 0.034, 0.003, 1), magPoly);
    pad.position.set(0, -0.048, 0.011);
    pad.rotation.x = 0.22;
    g.add(pad);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.022, 8), brass);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, 0.048, -0.01);
    g.add(tip);
  } else if (magType === 'smg') {
    const body = new THREE.Mesh(createRoundedBox(0.022, 0.135, 0.032, 0.004, 1), magSteel);
    body.rotation.x = -0.14;
    g.add(body);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.024, 8), brass);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, 0.068, 0.008);
    g.add(tip);
  } else if (magType === 'curved_ak') {
    const upper = new THREE.Mesh(createRoundedBox(0.025, 0.085, 0.052, 0.005, 1), bakelite);
    upper.position.set(0, 0.026, -0.006);
    upper.rotation.x = -0.08;
    g.add(upper);
    const lower = new THREE.Mesh(createRoundedBox(0.024, 0.095, 0.05, 0.005, 1), bakelite);
    lower.position.set(0, -0.052, -0.022);
    lower.rotation.x = -0.34;
    g.add(lower);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.036, 8), brass);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, 0.07, -0.003);
    g.add(tip);
  } else if (magType === 'stanag' || magType === 'sniper') {
    const h = magType === 'sniper' ? 0.09 : 0.14;
    const d = magType === 'sniper' ? 0.072 : 0.056;
    const body = new THREE.Mesh(createRoundedBox(0.024, h, d, 0.004, 1), magSteel);
    body.rotation.x = magType === 'sniper' ? 0 : -0.1;
    g.add(body);
    const floor = new THREE.Mesh(createRoundedBox(0.027, 0.014, d + 0.006, 0.003, 1), magPoly);
    floor.position.set(0, -h * 0.5, 0.004);
    g.add(floor);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, d * 0.72, 8), brass);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, h * 0.5 + 0.003, 0);
    g.add(tip);
  } else if (magType === 'p90_top') {
    const bar = new THREE.Mesh(createRoundedBox(0.034, 0.028, 0.19, 0.005, 1), magPoly);
    g.add(bar);
    for (let i = -2; i <= 2; i++) {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.024, 6), brass);
      r.rotation.z = Math.PI / 2;
      r.position.set(0, 0, i * 0.03);
      g.add(r);
    }
  } else if (magType === 'drum') {
    const box = new THREE.Mesh(createRoundedBox(0.088, 0.112, 0.1, 0.012, 2), drumOlive);
    g.add(box);
    for (let i = 0; i < 4; i++) {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.032, 6), brass);
      r.rotation.x = Math.PI / 2;
      r.position.set(-0.028, 0.058, -0.02 + i * 0.012);
      g.add(r);
    }
  } else {
    // Shotgun 12-gauge shell
    const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.052, 10), shellRed);
    hull.rotation.x = Math.PI / 2;
    g.add(hull);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.0108, 0.0108, 0.016, 10), brass);
    rim.rotation.x = Math.PI / 2;
    rim.position.z = 0.022;
    g.add(rim);
  }
  return g;
}

interface FpsArmMaterialSet {
  sleeveMat: THREE.MeshStandardMaterial;
  cuffMat: THREE.MeshStandardMaterial;
  gloveLeather: THREE.MeshStandardMaterial;
  gloveFingerFabric: THREE.MeshStandardMaterial;
  gloveRubberPad: THREE.MeshStandardMaterial;
  palmGripMat: THREE.MeshStandardMaterial;
  armorPlate: THREE.MeshStandardMaterial;
  skinMat: THREE.MeshStandardMaterial;
  skinShadeMat: THREE.MeshStandardMaterial;
  watchMetal: THREE.MeshStandardMaterial;
  watchStrapMat: THREE.MeshStandardMaterial;
  watchDial: THREE.MeshStandardMaterial;
}

let cachedFpsArmMats: FpsArmMaterialSet | null = null;

function makeSkinTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = 256;
  b.height = 256;
  const btx = b.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, '#c0825e');
  grad.addColorStop(0.24, '#d9a17d');
  grad.addColorStop(0.5, '#e6b491');
  grad.addColorStop(0.76, '#d39772');
  grad.addColorStop(1, '#c0825e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle vertical muscle-belly tonal depth along forearm
  const vGrad = ctx.createLinearGradient(0, 0, 0, 256);
  vGrad.addColorStop(0, 'rgba(92, 48, 28, 0.14)');
  vGrad.addColorStop(0.42, 'rgba(255, 224, 198, 0.08)');
  vGrad.addColorStop(1, 'rgba(78, 38, 22, 0.16)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 256, 256);

  btx.fillStyle = '#808080';
  btx.fillRect(0, 0, 256, 256);

  // Realistic forearm superficial vein relief & tendon shadow channels
  for (const [vx, w, alpha] of [
    [48, 2.8, 0.14],
    [66, 2.2, 0.12],
    [186, 2.6, 0.13],
    [204, 1.8, 0.1],
  ] as Array<[number, number, number]>) {
    ctx.strokeStyle = `rgba(92, 118, 134, ${alpha})`;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(vx, 0);
    ctx.bezierCurveTo(vx + 7, 78, vx - 6, 165, vx + 4, 256);
    ctx.stroke();

    btx.strokeStyle = 'rgba(205, 205, 205, 0.24)';
    btx.lineWidth = w + 0.5;
    btx.beginPath();
    btx.moveTo(vx, 0);
    btx.bezierCurveTo(vx + 7, 78, vx - 6, 165, vx + 4, 256);
    btx.stroke();
  }

  // Fine wrist & tendon crease bands near bottom (wrist end)
  for (let cy = 10; cy <= 26; cy += 7) {
    ctx.strokeStyle = 'rgba(110, 58, 36, 0.12)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.lineTo(256, cy);
    ctx.stroke();

    btx.strokeStyle = 'rgba(54, 54, 54, 0.35)';
    btx.lineWidth = 1.6;
    btx.beginPath();
    btx.moveTo(0, cy);
    btx.lineTo(256, cy);
    btx.stroke();
  }

  // Warm subsurface skin pores & micro-texture
  for (let i = 0; i < 4800; i++) {
    const x = (i * 73 + (i % 19) * 31) % 256;
    const y = (i * 139 + (i % 23) * 17) % 256;
    const light = (i & 3) === 0;
    ctx.fillStyle = light ? 'rgba(255,226,204,0.065)' : 'rgba(112,58,36,0.07)';
    ctx.fillRect(x, y, 2, 2);
    btx.fillStyle = light ? 'rgba(218,218,218,0.16)' : 'rgba(52,52,52,0.18)';
    btx.fillRect(x, y, 2, 2);
  }

  // Subtle dorsal forearm hair strokes
  ctx.strokeStyle = 'rgba(66, 40, 25, 0.095)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 280; i++) {
    const x = 86 + ((i * 53) % 104);
    const y = (i * 97) % 248;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + ((i & 1) ? 2 : -1), y + 5);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

function fpsNoiseHash2d(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function fpsSmoothNoise2d(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = fpsNoiseHash2d(ix, iy);
  const b = fpsNoiseHash2d(ix + 1, iy);
  const c = fpsNoiseHash2d(ix, iy + 1);
  const d = fpsNoiseHash2d(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Smooth dark charcoal matte fabric textures (organic cloth grain + subtle vertical edge seam, zero horizontal stripes). */
function makeSleeveTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = size;
  b.height = size;
  const btx = b.getContext('2d')!;

  const img = ctx.createImageData(size, size);
  const bImg = btx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grain = fpsSmoothNoise2d(x * 0.42, y * 0.42) * 0.55 + fpsSmoothNoise2d(x * 0.14, y * 0.08) * 0.45;
      const lum = Math.max(198, Math.min(232, Math.round(216 + (grain - 0.5) * 10)));
      const bump = Math.max(108, Math.min(148, Math.round(128 + (grain - 0.5) * 24)));
      const idx = (y * size + x) * 4;
      img.data[idx] = lum;
      img.data[idx + 1] = lum;
      img.data[idx + 2] = lum + 2;
      img.data[idx + 3] = 255;

      bImg.data[idx] = bump;
      bImg.data[idx + 1] = bump;
      bImg.data[idx + 2] = bump;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  btx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 1);
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1, 1);

  return { map, bumpMap };
}

/** Breathable tactical Cordura glove mesh & grain textures. */
function makeGloveLeatherTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = 256;
  b.height = 256;
  const btx = b.getContext('2d')!;

  ctx.fillStyle = '#d8dce2';
  ctx.fillRect(0, 0, 256, 256);
  btx.fillStyle = '#7e7e7e';
  btx.fillRect(0, 0, 256, 256);

  for (let y = 2; y < 256; y += 5) {
    const rowShift = ((y / 5) & 1) * 2.5;
    for (let x = 2 + rowShift; x < 256; x += 5) {
      ctx.fillStyle = 'rgba(0,0,0,0.20)';
      ctx.fillRect(x, y, 2, 2);
      btx.fillStyle = '#3a3a3a';
      btx.fillRect(x, y, 2, 2);
      btx.fillStyle = '#b4b4b4';
      btx.fillRect(x + 2, y + 1, 1, 1);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 3);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 3);
  return { map, bumpMap };
}

function getFpsArmMaterials(): FpsArmMaterialSet {
  if (cachedFpsArmMats) return cachedFpsArmMats;

  const skinTex = makeSkinTextures();
  const sleeveTex = makeSleeveTextures();
  const gloveTex = makeGloveLeatherTextures();

  cachedFpsArmMats = {
    sleeveMat: new THREE.MeshStandardMaterial({
      color: 0x1d2633,
      map: sleeveTex.map,
      bumpMap: sleeveTex.bumpMap,
      bumpScale: 0.0024,
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.22,
    }),
    cuffMat: new THREE.MeshStandardMaterial({
      color: 0x111720,
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.12,
    }),
    gloveLeather: new THREE.MeshStandardMaterial({
      color: 0x1a2029,
      bumpMap: gloveTex.bumpMap,
      bumpScale: 0.0035,
      roughness: 0.52,
      metalness: 0.12,
      envMapIntensity: 0.50,
    }),
    gloveFingerFabric: new THREE.MeshStandardMaterial({
      color: 0x1c222c,
      map: gloveTex.map,
      bumpMap: gloveTex.bumpMap,
      bumpScale: 0.0032,
      roughness: 0.58,
      metalness: 0.08,
      envMapIntensity: 0.44,
    }),
    gloveRubberPad: new THREE.MeshStandardMaterial({
      color: 0x171c24,
      roughness: 0.62,
      metalness: 0.12,
      envMapIntensity: 0.36,
    }),
    palmGripMat: new THREE.MeshStandardMaterial({
      color: 0x24262b,
      bumpMap: gloveTex.bumpMap,
      bumpScale: 0.0035,
      roughness: 0.82,
      metalness: 0.06,
      envMapIntensity: 0.25,
    }),
    armorPlate: new THREE.MeshStandardMaterial({
      color: 0x1a202a,
      roughness: 0.46,
      metalness: 0.18,
      envMapIntensity: 0.48,
    }),
    skinMat: new THREE.MeshStandardMaterial({
      color: 0xd19a78,
      map: skinTex.map,
      bumpMap: skinTex.bumpMap,
      bumpScale: 0.0028,
      roughness: 0.55,
      metalness: 0.02,
      envMapIntensity: 0.28,
    }),
    skinShadeMat: new THREE.MeshStandardMaterial({
      color: 0xc58d6c,
      map: skinTex.map,
      bumpMap: skinTex.bumpMap,
      bumpScale: 0.003,
      roughness: 0.58,
      metalness: 0.02,
      envMapIntensity: 0.24,
    }),
    watchMetal: new THREE.MeshStandardMaterial({
      color: 0x1f2631,
      roughness: 0.34,
      metalness: 0.72,
      envMapIntensity: 0.52,
    }),
    watchStrapMat: new THREE.MeshStandardMaterial({
      color: 0x161c24,
      roughness: 0.75,
      metalness: 0.06,
      envMapIntensity: 0.2,
    }),
    watchDial: new THREE.MeshStandardMaterial({
      color: 0x0a222d,
      emissive: 0x38d0ff,
      emissiveIntensity: 0.65,
      roughness: 0.22,
      metalness: 0.2,
      envMapIntensity: 0.3,
    }),
  };
  return cachedFpsArmMats;
}

/**
 * Builds an anatomically sculpted elliptical limb spanning y = [-length/2 .. +length/2],
 * featuring asymmetric brachioradialis muscle swell, ulna ridge, wrist styloid bone prominence,
 * twin flexor carpi tendon grooves, dorsal extensor ridges, and organic forearm bone curvature.
 */
function createSculptedLimbGeo(
  length: number,
  profile: (t: number) => { rx: number; rz: number; tendonRelief?: number; boneCurve?: number; wristBones?: number },
  radialSegs = 24,
  heightSegs = 18
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(1, 1, length, radialSegs, heightSegs, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const t = Math.max(0, Math.min(1, (vy + length * 0.5) / (length || 1)));
    const { rx, rz, tendonRelief = 0, boneCurve = 0, wristBones = 0 } = profile(t);
    const rPlanar = Math.hypot(vx, vz);
    if (rPlanar < 1e-4) {
      pos.setXYZ(i, Math.sin(t * Math.PI) * boneCurve, vy, 0);
      continue;
    }
    const ang = Math.atan2(vz, vx);
    // Asymmetric anatomical muscle contour:
    // brachioradialis swell, dorsal extensor ridges, ulna crest, anterior flexor tendons + radial vein
    const brachio = Math.max(0, Math.cos(ang - 1.32)) * Math.sin(Math.min(1, t * 1.1) * Math.PI) * 0.115;
    const extensorRidge = Math.max(0, Math.cos(ang - 2.35)) * Math.sin(Math.min(1, t * 0.92 + 0.1) * Math.PI) * 0.062;
    const ulnaRidge = Math.max(0, Math.cos(ang + 0.45)) * 0.056;
    const flexorGroove = Math.cos(ang * 2.0 + 1.1) * 0.052;
    const veinBump = Math.exp(-Math.pow((ang - 0.85) / 0.14, 2)) * Math.sin(Math.min(1, t * 1.05) * Math.PI) * 0.026;

    // Distal wrist bone landmarks (ulnar head bump, radial styloid flare, twin flexor tendon cords)
    const ulnarStyloid =
      wristBones *
      Math.exp(-Math.pow((t - 0.11) / 0.075, 2)) *
      Math.exp(-Math.pow((ang + 0.58) / 0.34, 2)) *
      0.115;
    const radialStyloid =
      wristBones *
      Math.exp(-Math.pow((t - 0.10) / 0.08, 2)) *
      Math.exp(-Math.pow((ang - 2.48) / 0.38, 2)) *
      0.085;
    const flexorTendons =
      wristBones *
      Math.exp(-Math.pow((t - 0.16) / 0.18, 2)) *
      (Math.exp(-Math.pow((ang - 1.46) / 0.11, 2)) + Math.exp(-Math.pow((ang - 1.78) / 0.10, 2))) *
      0.065;
    const extensorTendons =
      wristBones *
      Math.exp(-Math.pow((t - 0.22) / 0.22, 2)) *
      (Math.exp(-Math.pow((ang + 1.55) / 0.12, 2)) + Math.exp(-Math.pow((ang + 1.98) / 0.12, 2))) *
      0.052;

    const relief =
      1 +
      tendonRelief * (brachio + extensorRidge + ulnaRidge + veinBump - flexorGroove) +
      ulnarStyloid +
      radialStyloid +
      flexorTendons +
      extensorTendons;
    const curveX = Math.sin(t * Math.PI) * boneCurve;
    pos.setXYZ(i, Math.cos(ang) * rx * relief + curveX, vy, Math.sin(ang) * rz * relief);
  }
  geo.computeVertexNormals();
  return geo;
}

const fpsPhalanxGeoCache = new Map<string, THREE.BufferGeometry>();

function getFpsPhalanxGeo(len: number, rad: number, isDistal: boolean): THREE.BufferGeometry {
  const key = `${len.toFixed(4)}_${rad.toFixed(4)}_${isDistal ? 1 : 0}`;
  let geo = fpsPhalanxGeoCache.get(key);
  if (!geo) {
    geo = createSculptedPhalanxGeo(len, rad, isDistal);
    fpsPhalanxGeoCache.set(key, geo);
  }
  return geo;
}

interface GlovedDigitRig {
  group: THREE.Group;
  p1: THREE.Group;
  p2: THREE.Group;
  p3: THREE.Group;
  restC1: number;
  restC2: number;
  restC3: number;
}

/**
 * Builds a clean, low-profile closed 3-phalanx tactical glove digit extending along local -Z:
 * slimmed D-profile phalanges with tucked joint spheres (zero protruding torus rings or blocky pads).
 */
function buildGlovedDigit(
  mats: FpsArmMaterialSet,
  l1: number,
  l2: number,
  l3: number,
  rad: number,
  c1: number,
  c2: number,
  c3: number,
  yawOffset = 0,
  rollOffset = 0
): GlovedDigitRig {
  const fg = new THREE.Group();
  fg.rotation.set(0, yawOffset, rollOffset);

  const mcpDome = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.78, 10, 8), mats.gloveLeather);
  mcpDome.scale.set(0.92, 0.84, 0.92);
  fg.add(mcpDome);

  const p1 = new THREE.Group();
  p1.rotation.x = c1;

  const seg1 = new THREE.Mesh(getFpsPhalanxGeo(l1, rad * 1.0, false), mats.gloveLeather);
  seg1.scale.set(0.92, 0.94, 1);
  p1.add(seg1);

  const p2 = new THREE.Group();
  p2.position.set(0, 0, -l1);
  p2.rotation.x = c2;

  const j2 = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.76, 9, 7), mats.gloveLeather);
  j2.scale.set(0.92, 0.80, 0.92);
  p2.add(j2);

  const seg2 = new THREE.Mesh(getFpsPhalanxGeo(l2, rad * 0.90, false), mats.gloveFingerFabric);
  seg2.scale.set(0.92, 0.94, 1);
  p2.add(seg2);

  const p3 = new THREE.Group();
  p3.position.set(0, 0, -l2);
  p3.rotation.x = c3;

  const j3 = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.68, 8, 6), mats.gloveLeather);
  j3.scale.set(0.92, 0.80, 0.92);
  p3.add(j3);

  const seg3 = new THREE.Mesh(getFpsPhalanxGeo(l3, rad * 0.82, true), mats.gloveLeather);
  seg3.scale.set(0.92, 0.94, 1);
  p3.add(seg3);

  p2.add(p3);
  p1.add(p2);
  fg.add(p1);

  return { group: fg, p1, p2, p3, restC1: c1, restC2: c2, restC3: c3 };
}

/** Builds a clean armored tactical glove thumb with sculpted D-profile phalanges extending along local -Z */
function buildGlovedThumb(
  mats: FpsArmMaterialSet,
  l1: number,
  l2: number,
  rad: number,
  c1: number,
  c2: number,
  yawOffset: number,
  rollOffset = 0
): GlovedDigitRig {
  const fg = new THREE.Group();
  fg.rotation.set(0, yawOffset, rollOffset);

  const p1 = new THREE.Group();
  p1.rotation.x = c1;

  const base = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.84, 10, 8), mats.gloveLeather);
  base.scale.set(0.94, 0.84, 0.98);
  p1.add(base);

  const seg1 = new THREE.Mesh(getFpsPhalanxGeo(l1, rad * 1.02, false), mats.gloveLeather);
  seg1.scale.set(0.92, 0.94, 1);
  p1.add(seg1);

  const p2 = new THREE.Group();
  p2.position.set(0, 0, -l1);
  p2.rotation.x = c2;

  const j2 = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.76, 9, 7), mats.gloveLeather);
  j2.scale.set(0.92, 0.80, 0.92);
  p2.add(j2);

  const seg2 = new THREE.Mesh(getFpsPhalanxGeo(l2, rad * 0.90, true), mats.gloveLeather);
  seg2.scale.set(0.92, 0.94, 1);
  p2.add(seg2);

  p1.add(p2);
  fg.add(p1);

  return { group: fg, p1, p2, p3: p2, restC1: c1, restC2: c2, restC3: c2 };
}

/**
 * Builds a sleek low-profile carbon-kevlar knuckle plate sitting flush across the metacarpal arch.
 */
function buildContouredKnuckleShell(mats: FpsArmMaterialSet, spanY = 0.056, depthZ = 0.024): THREE.Group {
  const g = new THREE.Group();
  const guardPlate = new THREE.Mesh(
    createRoundedBox(0.0045, spanY * 0.94, depthZ * 0.88, 0.0022, 2),
    mats.armorPlate
  );
  guardPlate.rotation.x = 0.12;
  g.add(guardPlate);
  return g;
}

let cachedHighlightMats: {
  leather: THREE.MeshStandardMaterial;
  fabric: THREE.MeshStandardMaterial;
  palm: THREE.MeshStandardMaterial;
} | null = null;

function getFingerHighlightMaterials() {
  if (cachedHighlightMats) return cachedHighlightMats;
  const base = getFpsArmMaterials();
  const makeHl = (src: THREE.MeshStandardMaterial) => {
    const m = src.clone();
    m.emissive.setHex(0xff9f24);
    m.emissiveIntensity = 0.42;
    return m;
  };
  cachedHighlightMats = {
    leather: makeHl(base.gloveLeather),
    fabric: makeHl(base.gloveFingerFabric),
    palm: makeHl(base.palmGripMat),
  };
  return cachedHighlightMats;
}

function tagFingerMesh(
  mesh: THREE.Mesh,
  handSide: HandSide,
  fingerKey: FingerKey,
  role: 'leather' | 'fabric' | 'palm'
): THREE.Mesh {
  mesh.userData.handSide = handSide;
  mesh.userData.fingerKey = fingerKey;
  mesh.userData.matRole = role;
  mesh.userData.origMaterial = mesh.material;
  return mesh;
}

/**
 * Builds the exact Wizard War Legendary 3D closed-fist geometry (`buildFPVArm` palm + 3-joint
 * cylindrical phalanges + dorsal armor lames + 2-joint locking thumb) in our tactical
 * glove & carbon-plate materials.
 * - `side = 1`  => Right hand (`palm.rotation = (+0.16, +0.20, -1.12)`, middle/ring/pinky fist + trigger index)
 * - `side = -1` => Left hand  (`palm.rotation = (+0.16, -0.20, +1.12)`, full 4-finger closed fist)
 */
function buildWizardWarFist(
  mats: FpsArmMaterialSet,
  side: -1 | 1,
  hs: number,
  curlBias: number,
  options: { triggerIndex?: boolean; pitchOffset?: number; handTuning?: HandFistTuning } = {}
): {
  palm: THREE.Group;
  gripFingers: GlovedDigitRig[];
  indexFinger: GlovedDigitRig | null;
  thumb: GlovedDigitRig;
  wristSocket: THREE.Vector3;
} {
  const handSide: HandSide = side === 1 ? 'right' : 'left';
  const ht = options.handTuning;
  const handScale = hs * (ht?.scale ?? 1);
  const palmW = ht?.palmWidth ?? 1;
  const palmT = ht?.palmThickness ?? 1;
  const palmL = ht?.palmLength ?? 1;

  const innerDir = -side; // +1 on Left hand (toward center), -1 on Right hand (toward center)
  const palm = new THREE.Group();
  palm.rotation.set(
    0.16 + (options.pitchOffset ?? 0) + (ht?.palmPitch ?? 0),
    side * 0.20 + (ht?.palmYaw ?? 0),
    -side * 1.12 + (ht?.palmRoll ?? 0)
  );

  const palmMeshGroup = new THREE.Group();
  palmMeshGroup.scale.set(palmW, palmT, palmL);
  palm.add(palmMeshGroup);

  // Sculpted metacarpal palm & wrist carpal bridge
  const palmCore = new THREE.Mesh(
    createRoundedBox(0.084 * handScale, 0.028 * handScale, 0.106 * handScale, 0.013 * handScale, 3),
    mats.gloveLeather
  );
  palmCore.position.set(0, 0, -0.004 * handScale);
  palmMeshGroup.add(palmCore);

  const carpalBridge = new THREE.Mesh(
    createRoundedBox(0.072 * handScale, 0.025 * handScale, 0.040 * handScale, 0.011 * handScale, 2),
    mats.gloveLeather
  );
  carpalBridge.position.set(0, 0.001 * handScale, 0.043 * handScale);
  palmMeshGroup.add(carpalBridge);

  // Thenar (thumb-base inner cushion) & Hypothenar (outer pinky flank) + palmar grip pad
  const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.021 * handScale, 12, 10), mats.palmGripMat);
  thenar.scale.set(0.82, 0.66, 1.38);
  thenar.position.set(innerDir * 0.031 * handScale, -0.008 * handScale, 0.010 * handScale);
  thenar.rotation.y = innerDir * 0.25;
  palmMeshGroup.add(thenar);

  const hypothenar = new THREE.Mesh(new THREE.SphereGeometry(0.019 * handScale, 10, 8), mats.palmGripMat);
  hypothenar.scale.set(0.70, 0.64, 1.34);
  hypothenar.position.set(-innerDir * 0.033 * handScale, -0.008 * handScale, 0.012 * handScale);
  palmMeshGroup.add(hypothenar);

  const gripPad = new THREE.Mesh(
    createRoundedBox(0.064 * handScale, 0.006 * handScale, 0.070 * handScale, 0.003 * handScale, 2),
    mats.palmGripMat
  );
  gripPad.position.set(0, -0.014 * handScale, -0.004 * handScale);
  palmMeshGroup.add(gripPad);

  // Low-profile tactical dorsal armor lames & smooth knuckle guard bar
  const dorsalLameBack = new THREE.Mesh(
    createRoundedBox(0.076 * handScale, 0.0072 * handScale, 0.044 * handScale, 0.0036 * handScale, 2),
    mats.armorPlate
  );
  dorsalLameBack.position.set(0, 0.0138 * handScale, 0.020 * handScale);
  dorsalLameBack.rotation.x = -0.05;
  palmMeshGroup.add(dorsalLameBack);

  const dorsalLameMid = new THREE.Mesh(
    createRoundedBox(0.080 * handScale, 0.0075 * handScale, 0.046 * handScale, 0.0038 * handScale, 2),
    mats.armorPlate
  );
  dorsalLameMid.position.set(0, 0.0145 * handScale, -0.016 * handScale);
  dorsalLameMid.rotation.x = 0.04;
  palmMeshGroup.add(dorsalLameMid);

  const knuckleGuard = new THREE.Mesh(
    createRoundedBox(0.082 * handScale, 0.009 * handScale, 0.021 * handScale, 0.0044 * handScale, 2),
    mats.armorPlate
  );
  knuckleGuard.position.set(0, 0.0122 * handScale, -0.048 * handScale);
  knuckleGuard.rotation.x = 0.14;
  palmMeshGroup.add(knuckleGuard);

  // 2-Joint Opposable Locking Thumb on inner ridge (MCP -> IP)
  const thumbT = ht?.fingers?.thumb;
  const thumbLenS = thumbT?.lengthScale ?? 1;
  const thumbThkS = thumbT?.thicknessScale ?? 1;
  const thumbMcp = new THREE.Group();
  const isRightTrig = Boolean(options.triggerIndex);
  thumbMcp.position.set(
    innerDir * (isRightTrig ? 0.048 : 0.041) * handScale * palmW + (thumbT?.offsetX ?? 0),
    (isRightTrig ? -0.006 : -0.008) * handScale * palmT + (thumbT?.offsetY ?? 0),
    (isRightTrig ? 0.002 : -0.003) * handScale * palmL + (thumbT?.offsetZ ?? 0)
  );
  const tC1 = (isRightTrig ? -0.34 : -0.20) - curlBias * 0.25 + (thumbT?.c1 ?? 0);
  const tC2 = (isRightTrig ? -0.22 : -0.36) - curlBias * 0.38 + (thumbT?.c2 ?? 0);
  thumbMcp.rotation.set(
    tC1,
    innerDir * (isRightTrig ? -0.36 : 0.44) + (thumbT?.yaw ?? 0),
    -innerDir * (isRightTrig ? -0.12 : 0.34) + (thumbT?.roll ?? 0)
  );
  palm.add(thumbMcp);

  const thkScale = handScale * thumbThkS;
  thumbMcp.add(
    tagFingerMesh(
      new THREE.Mesh(new THREE.SphereGeometry(0.0112 * thkScale, 10, 8), mats.gloveLeather),
      handSide,
      'thumb',
      'leather'
    )
  );

  const thumbProxLen = 0.049 * handScale * thumbLenS;
  const thumbProxLeather = tagFingerMesh(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.0102 * thkScale, 0.0124 * thkScale, thumbProxLen, 12),
      mats.gloveLeather
    ),
    handSide,
    'thumb',
    'leather'
  );
  thumbProxLeather.rotation.x = Math.PI / 2;
  thumbProxLeather.position.z = -thumbProxLen * 0.5;
  thumbMcp.add(thumbProxLeather);

  const thumbProxPad = tagFingerMesh(
    new THREE.Mesh(new THREE.SphereGeometry(0.009 * thkScale, 8, 6), mats.palmGripMat),
    handSide,
    'thumb',
    'palm'
  );
  thumbProxPad.scale.set(0.90, 0.62, 1.38);
  thumbProxPad.position.set(0, -0.0074 * thkScale, -thumbProxLen * 0.5);
  thumbMcp.add(thumbProxPad);

  const thumbIp = new THREE.Group();
  thumbIp.position.set(0, 0, -thumbProxLen);
  thumbIp.rotation.set(tC2, innerDir * (isRightTrig ? 0.14 : 0.52), thumbT?.c3 ?? 0);
  thumbMcp.add(thumbIp);

  thumbIp.add(
    tagFingerMesh(
      new THREE.Mesh(new THREE.SphereGeometry(0.0098 * thkScale, 10, 8), mats.gloveLeather),
      handSide,
      'thumb',
      'leather'
    )
  );

  const thumbDistLen = 0.035 * handScale * thumbLenS;
  const thumbDistLeather = tagFingerMesh(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.0080 * thkScale, 0.0098 * thkScale, thumbDistLen, 12),
      mats.gloveFingerFabric
    ),
    handSide,
    'thumb',
    'fabric'
  );
  thumbDistLeather.rotation.x = Math.PI / 2;
  thumbDistLeather.position.z = -thumbDistLen * 0.5;
  thumbIp.add(thumbDistLeather);

  const thumbDistTip = tagFingerMesh(
    new THREE.Mesh(new THREE.SphereGeometry(0.0082 * thkScale, 10, 8), mats.gloveLeather),
    handSide,
    'thumb',
    'leather'
  );
  thumbDistTip.scale.set(0.96, 0.84, 1.14);
  thumbDistTip.position.set(0, -0.0008 * thkScale, -thumbDistLen);
  thumbIp.add(thumbDistTip);

  const thumbDistPad = tagFingerMesh(
    new THREE.Mesh(new THREE.SphereGeometry(0.0084 * thkScale, 8, 6), mats.palmGripMat),
    handSide,
    'thumb',
    'palm'
  );
  thumbDistPad.scale.set(0.92, 0.60, 1.28);
  thumbDistPad.position.set(0, -0.0056 * thkScale, -thumbDistLen * 0.58);
  thumbIp.add(thumbDistPad);

  const thumb: GlovedDigitRig = {
    group: thumbMcp,
    p1: thumbMcp,
    p2: thumbIp,
    p3: thumbIp,
    restC1: tC1,
    restC2: tC2,
    restC3: tC2,
  };

  // 4 Cylindrical 3-Joint Fingers (0: Index, 1: Middle, 2: Ring, 3: Pinky)
  const fingerKeys: FingerKey[] = ['index', 'middle', 'ring', 'pinky'];
  const fingerOffsets = [
    innerDir * 0.031 * handScale,
    innerDir * 0.010 * handScale,
    innerDir * -0.011 * handScale,
    innerDir * -0.031 * handScale,
  ];
  const fingerLens = [0.106 * handScale, 0.116 * handScale, 0.106 * handScale, 0.086 * handScale];
  const fingerThickness = [0.84, 0.86, 0.80, 0.72];

  const gripFingers: GlovedDigitRig[] = [];
  let indexFinger: GlovedDigitRig | null = null;

  fingerOffsets.forEach((xOff, idx) => {
    const fKey = fingerKeys[idx];
    const ft = ht?.fingers?.[fKey];
    const fLen = fingerLens[idx] * (ft?.lengthScale ?? 1);
    const fThick = fingerThickness[idx] * handScale * (ft?.thicknessScale ?? 1);
    const isTrigIdx = Boolean(options.triggerIndex && idx === 0);

    const mcp = new THREE.Group();
    mcp.position.set(
      xOff * palmW + (ft?.offsetX ?? 0),
      0.004 * handScale * palmT + (ft?.offsetY ?? 0),
      -0.053 * handScale * palmL + (ft?.offsetZ ?? 0)
    );
    const splayAng = (idx - 1.5) * -0.04 * innerDir;
    const c1 = (isTrigIdx ? -0.10 : -0.96 - idx * 0.02 - curlBias * 0.45) + (ft?.c1 ?? 0);
    const c2 = (isTrigIdx ? -0.32 : -1.16 - idx * 0.02 - curlBias * 0.55) + (ft?.c2 ?? 0);
    const c3 = (isTrigIdx ? -0.22 : -0.82 - idx * 0.02 - curlBias * 0.35) + (ft?.c3 ?? 0);
    mcp.rotation.set(
      c1,
      (isTrigIdx ? innerDir * 0.18 : 0) + (ft?.yaw ?? 0),
      (isTrigIdx ? innerDir * 0.12 : splayAng) + (ft?.roll ?? 0)
    );
    palm.add(mcp);

    mcp.add(
      tagFingerMesh(
        new THREE.Mesh(new THREE.SphereGeometry(0.0114 * fThick, 10, 8), mats.gloveLeather),
        handSide,
        fKey,
        'leather'
      )
    );

    // Proximal Phalanx
    const proxLen = fLen * 0.42;
    const proxLeather = tagFingerMesh(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.0106 * fThick, 0.0124 * fThick, proxLen, 12),
        mats.gloveLeather
      ),
      handSide,
      fKey,
      'leather'
    );
    proxLeather.rotation.x = Math.PI / 2;
    proxLeather.position.z = -proxLen * 0.5;
    mcp.add(proxLeather);

    const proxPad = tagFingerMesh(
      new THREE.Mesh(new THREE.SphereGeometry(0.0094 * fThick, 8, 6), mats.palmGripMat),
      handSide,
      fKey,
      'palm'
    );
    proxPad.scale.set(0.88, 0.58, 1.38);
    proxPad.position.set(0, -0.0074 * fThick, -proxLen * 0.5);
    mcp.add(proxPad);

    // PIP Joint + Intermediate Phalanx
    const pip = new THREE.Group();
    pip.position.set(0, 0, -proxLen);
    pip.rotation.x = c2;
    mcp.add(pip);

    pip.add(
      tagFingerMesh(
        new THREE.Mesh(new THREE.SphereGeometry(0.0104 * fThick, 10, 8), mats.gloveLeather),
        handSide,
        fKey,
        'leather'
      )
    );

    const midLen = fLen * 0.34;
    const midLeather = tagFingerMesh(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.0092 * fThick, 0.0106 * fThick, midLen, 12),
        mats.gloveFingerFabric
      ),
      handSide,
      fKey,
      'fabric'
    );
    midLeather.rotation.x = Math.PI / 2;
    midLeather.position.z = -midLen * 0.5;
    pip.add(midLeather);

    const midPad = tagFingerMesh(
      new THREE.Mesh(new THREE.SphereGeometry(0.0084 * fThick, 8, 6), mats.palmGripMat),
      handSide,
      fKey,
      'palm'
    );
    midPad.scale.set(0.86, 0.56, 1.32);
    midPad.position.set(0, -0.0066 * fThick, -midLen * 0.5);
    pip.add(midPad);

    // DIP Joint + Tapered Distal Fingertip
    const dip = new THREE.Group();
    dip.position.set(0, 0, -midLen);
    dip.rotation.x = c3;
    pip.add(dip);

    dip.add(
      tagFingerMesh(
        new THREE.Mesh(new THREE.SphereGeometry(0.0090 * fThick, 10, 8), mats.gloveLeather),
        handSide,
        fKey,
        'leather'
      )
    );

    const distLen = fLen * 0.24;
    const distLeather = tagFingerMesh(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.0076 * fThick, 0.0092 * fThick, distLen, 12),
        mats.gloveLeather
      ),
      handSide,
      fKey,
      'leather'
    );
    distLeather.rotation.x = Math.PI / 2;
    distLeather.position.z = -distLen * 0.5;
    dip.add(distLeather);

    const distTipCap = tagFingerMesh(
      new THREE.Mesh(new THREE.SphereGeometry(0.0078 * fThick, 10, 8), mats.gloveLeather),
      handSide,
      fKey,
      'leather'
    );
    distTipCap.scale.set(0.96, 0.84, 1.12);
    distTipCap.position.set(0, -0.0006 * handScale, -distLen);
    dip.add(distTipCap);

    const pulpPad = tagFingerMesh(
      new THREE.Mesh(new THREE.SphereGeometry(0.0078 * fThick, 8, 6), mats.palmGripMat),
      handSide,
      fKey,
      'palm'
    );
    pulpPad.scale.set(0.90, 0.58, 1.24);
    pulpPad.position.set(0, -0.0052 * fThick, -distLen * 0.55);
    dip.add(pulpPad);

    const rig: GlovedDigitRig = {
      group: mcp,
      p1: mcp,
      p2: pip,
      p3: dip,
      restC1: c1,
      restC2: c2,
      restC3: c3,
    };

    if (isTrigIdx) {
      indexFinger = rig;
    } else {
      gripFingers.push(rig);
    }
  });

  const wristSocket = new THREE.Vector3(0, 0, 0.044 * handScale * palmL).applyQuaternion(palm.quaternion);
  return { palm, gripFingers, indexFinger, thumb, wristSocket };
}

const fpsPalmGeoCache = new Map<string, THREE.BufferGeometry>();

function getFpsPalmGeo(
  palmInSign: number,
  scaleX: number,
  scaleY: number,
  scaleZ: number
): THREE.BufferGeometry {
  const key = `${palmInSign}_${scaleX.toFixed(2)}_${scaleY.toFixed(2)}_${scaleZ.toFixed(2)}`;
  let geo = fpsPalmGeoCache.get(key);
  if (geo) return geo;

  // Cylinder along Y rotated +90° around X -> t=0 (+Z wrist) .. t=1 (-Z knuckles)
  geo = new THREE.CylinderGeometry(1, 1, 0.070 * scaleZ, 24, 10, false);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    let vz = pos.getZ(i);
    // t = 0 at wrist (+0.035), t = 1 at knuckles (-0.035)
    const t = Math.max(0, Math.min(1, (0.035 * scaleZ - vz) / (0.070 * scaleZ || 1)));
    const rPlanar = Math.hypot(vx, vy);
    if (rPlanar < 1e-4) {
      pos.setXYZ(i, palmInSign * 0.002 * Math.sin(t * Math.PI), 0, vz);
      continue;
    }
    const ang = Math.atan2(vy, vx);
    const cx = Math.cos(ang); // +1/-1 along X
    const sy = Math.sin(ang); // +1 index/thumb side (+Y), -1 pinky side (-Y)

    const knuckleFlare = Math.pow(t, 0.72);
    const rx = (0.0172 + 0.0034 * knuckleFlare) * scaleX;
    const ry = (0.025 + 0.0072 * knuckleFlare) * scaleY;

    const isPalmSide = cx * palmInSign > 0;
    // Palmar hollow concavity + smooth continuous thenar/hypothenar contour (no protruding spheres)
    const palmCup = isPalmSide
      ? -Math.exp(-Math.pow((t - 0.56) / 0.28, 2)) * (1 - Math.min(1, sy * sy * 1.1)) * 0.0044
      : 0;
    const thenarSwell = isPalmSide
      ? Math.exp(-Math.pow((t - 0.58) / 0.30, 2)) * Math.exp(-Math.pow((sy - 0.55) / 0.45, 2)) * 0.0032 * scaleX
      : 0;
    const hypoSwell = isPalmSide
      ? Math.exp(-Math.pow((t - 0.36) / 0.28, 2)) * Math.exp(-Math.pow((sy + 0.65) / 0.42, 2)) * 0.0022 * scaleX
      : 0;
    const dorsalTendons = !isPalmSide
      ? Math.pow(Math.abs(Math.cos(sy * Math.PI * 2.2)), 4) * Math.sin(t * Math.PI) * 0.0018
      : 0;
    // Slight diagonal metacarpal drop toward pinky at distal knuckle border
    vz += -0.0075 * sy * Math.pow(t, 1.4) * scaleZ;

    pos.setXYZ(
      i,
      cx * rx + palmInSign * (palmCup + thenarSwell + hypoSwell - dorsalTendons),
      sy * ry,
      vz
    );
  }
  geo.computeVertexNormals();
  fpsPalmGeoCache.set(key, geo);
  return geo;
}

/**
 * Builds a clean, continuous sculpted palm with subtle integrated thenar contour and flush suede inlay.
 */
function buildTacticalPalmBase(
  parent: THREE.Group,
  mats: FpsArmMaterialSet,
  palmInSign: number,
  scaleX = 1,
  scaleY = 1,
  scaleZ = 1
) {
  const palmGeo = getFpsPalmGeo(palmInSign, scaleX, scaleY, scaleZ);
  const palmMesh = new THREE.Mesh(palmGeo, mats.gloveLeather);
  palmMesh.position.set(0, 0, 0.012);
  parent.add(palmMesh);

  // Slim flush suede grip pad contoured onto palm surface
  const suede = new THREE.Mesh(
    createRoundedBox(0.006 * scaleX, 0.044 * scaleY, 0.048 * scaleZ, 0.003, 1),
    mats.palmGripMat
  );
  suede.position.set(palmInSign * 0.0115 * scaleX, -0.002, 0.010);
  parent.add(suede);
}

const _ikDir = new THREE.Vector3();
const _ikUp = new THREE.Vector3(0, 1, 0);
const _ikW = new THREE.Vector3();
const _ikToS = new THREE.Vector3();
const _ikDirWS = new THREE.Vector3();
const _ikPole = new THREE.Vector3();
const _ikElbow = new THREE.Vector3();
const _ikForearmDir = new THREE.Vector3();
const _ikForearmSide = new THREE.Vector3();
const _ikForearmUp = new THREE.Vector3();
const _ikBasis = new THREE.Matrix4();

/** Aligns a Y-centered limb geometry (-len/2 at `from`, +len/2 at `to`) seamlessly between two joints. */
function alignFpsLimb(mesh: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  _ikDir.subVectors(to, from);
  const len = _ikDir.length();
  if (len < 0.001) return;
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(_ikUp, _ikDir.divideScalar(len));
}

/** Single continuous matte cloth sleeve (length = 1 along Y) with smooth longitudinal drape and tapered cuff lip. */
function createContinuousFpsSleeveGeo(radialSegs = 28, heightSegs = 14): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(1, 1, 1, radialSegs, heightSegs, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const t = Math.max(0, Math.min(1, vy + 0.5));
    const rPlanar = Math.hypot(vx, vz);
    if (rPlanar < 1e-4) {
      const capY = vy < 0 ? -0.46 : 0.5;
      pos.setXYZ(i, 0, capY, 0);
      continue;
    }
    const ang = Math.atan2(vz, vx);
    const lipBevel = t < 0.06 ? -0.0024 * Math.pow(1 - t / 0.06, 1.4) : 0;
    const baseRx = 0.0342 + 0.0255 * Math.pow(t, 0.82) + lipBevel;
    const baseRz = 0.0294 + 0.0245 * Math.pow(t, 0.82) + lipBevel;
    const drape =
      (Math.sin(ang * 2 + t * 0.9) * 0.0016 + Math.cos(ang * 3 - t * 0.6) * 0.001) *
      Math.min(1, t * 4.5);
    pos.setXYZ(i, Math.cos(ang) * (baseRx + drape), vy, Math.sin(ang) * (baseRz + drape * 0.85));
  }
  geo.computeVertexNormals();
  return geo;
}

interface FpsArmIkHandle {
  arm: THREE.Group;
  sideSign: number;
  wristLocal: THREE.Vector3;
  cuffOffset: number;
  restShoulderInRoot: THREE.Vector3;
  poleDir: THREE.Vector3;
  upHint: THREE.Vector3;
  restForearmLen: number;
  restUpperLen: number;
  forearmGroup: THREE.Group;
  sleeve: THREE.Mesh;
  elbowJoint: THREE.Mesh;
  upperArm: THREE.Mesh;
}

function updateArmChainIK(handle: FpsArmIkHandle) {
  handle.arm.updateMatrix();
  _ikW.copy(handle.wristLocal).applyMatrix4(handle.arm.matrix);

  _ikToS.subVectors(handle.restShoulderInRoot, _ikW);
  const rawDist = _ikToS.length();
  if (rawDist < 1e-5) {
    _ikDirWS.set(handle.sideSign * 0.35, 0.05, 0.93).normalize();
  } else {
    _ikDirWS.copy(_ikToS).divideScalar(rawDist);
  }

  const l1 = handle.restForearmLen;
  const l2 = handle.restUpperLen;
  const minDist = Math.abs(l1 - l2) + 0.025;
  const maxDist = Math.max(minDist + 0.001, l1 + l2 - 0.006);
  const d = THREE.MathUtils.clamp(rawDist, minDist, maxDist);

  const cosAlpha = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const along = l1 * cosAlpha;
  const perp = Math.sqrt(Math.max(0, l1 * l1 - along * along));

  _ikPole.copy(handle.poleDir).addScaledVector(_ikDirWS, -handle.poleDir.dot(_ikDirWS));
  if (_ikPole.lengthSq() < 1e-6) {
    _ikPole.set(handle.sideSign * 0.35, -0.92, 0.12);
    _ikPole.addScaledVector(_ikDirWS, -_ikPole.dot(_ikDirWS));
    if (_ikPole.lengthSq() < 1e-6) {
      _ikPole.set(handle.sideSign, 0, 0);
      _ikPole.addScaledVector(_ikDirWS, -_ikPole.dot(_ikDirWS));
    }
  }
  _ikPole.normalize();

  _ikElbow.copy(_ikW).addScaledVector(_ikDirWS, along).addScaledVector(_ikPole, perp);

  // Orient forearmGroup collinearly from wrist -> elbow with a strictly right-handed basis (det = +1)
  const actualForearmLen = Math.max(0.11, _ikW.distanceTo(_ikElbow));
  _ikForearmDir.subVectors(_ikElbow, _ikW).divideScalar(actualForearmLen);
  _ikForearmSide.crossVectors(_ikForearmDir, handle.upHint);
  if (_ikForearmSide.lengthSq() < 1e-6) {
    _ikForearmSide.copy(_ikForearmDir).cross(new THREE.Vector3(1, 0, 0));
  }
  _ikForearmSide.normalize();
  _ikForearmUp.crossVectors(_ikForearmSide, _ikForearmDir).normalize();
  _ikBasis.makeBasis(_ikForearmSide, _ikForearmDir, _ikForearmUp);
  handle.forearmGroup.position.copy(_ikW);
  handle.forearmGroup.quaternion.setFromRotationMatrix(_ikBasis);

  const sleeveLen = Math.max(0.06, actualForearmLen - handle.cuffOffset);
  handle.sleeve.scale.set(1, sleeveLen, 1);
  handle.sleeve.position.set(0, handle.cuffOffset + sleeveLen * 0.5, 0);

  handle.elbowJoint.position.copy(_ikElbow);

  const actualUpperLen = Math.max(0.06, _ikElbow.distanceTo(handle.restShoulderInRoot));
  handle.upperArm.scale.set(1, actualUpperLen / l2, 1);
  alignFpsLimb(handle.upperArm, _ikElbow, handle.restShoulderInRoot);
}

/**
 * Builds a clean, continuous glove gauntlet tucked smoothly into a matte charcoal fabric sleeve
 * and shoulder cap. When `ikRoot` is provided, only the wrist joint sphere stays on `parent` (hand),
 * while the gauntlet, optional watch, cuff lining, and sleeve stay strictly collinear inside `forearmGroup`
 * along the IK wrist-to-elbow axis so wrist rotation never produces a broken sleeve kink.
 */
function buildFpsArmChain(
  parent: THREE.Group,
  mats: FpsArmMaterialSet,
  wristPos: THREE.Vector3,
  elbowPos: THREE.Vector3,
  shoulderPos: THREE.Vector3,
  isLeftArm: boolean,
  ikRoot?: THREE.Group,
  skipSleeveChain = false
): FpsArmIkHandle | null {
  const dir = new THREE.Vector3().subVectors(elbowPos, wristPos);
  const forearmLen = Math.max(0.14, dir.length());
  dir.divideScalar(forearmLen);
  const sideSign = isLeftArm ? -1 : 1;
  const cuffOffset = 0.044;

  // Compact wrist joint cap bridging hand palm smoothly into the IK forearm gauntlet at all bend angles
  const wristBall = new THREE.Mesh(new THREE.SphereGeometry(0.0235, 14, 10), mats.gloveLeather);
  wristBall.scale.set(0.86, 0.94, 1.02);
  wristBall.position.copy(wristPos);
  parent.add(wristBall);

  if (skipSleeveChain) {
    const gauntlet = new THREE.Mesh(
      createSculptedLimbGeo(
        0.056,
        (t) => ({
          rx: 0.0255 + 0.0052 * t,
          rz: 0.0218 + 0.0042 * t,
          tendonRelief: 0,
        }),
        24,
        8
      ),
      mats.gloveLeather
    );
    alignFpsLimb(gauntlet, wristPos.clone().addScaledVector(dir, -0.006), wristPos.clone().addScaledVector(dir, 0.05));
    parent.add(gauntlet);
    return null;
  }

  let sleeveHost: THREE.Group = parent;
  const wristOrigin = wristPos.clone();
  const elbowOrigin = elbowPos.clone();
  const shoulderOrigin = shoulderPos.clone();
  if (ikRoot) {
    parent.updateMatrix();
    sleeveHost = ikRoot;
    wristOrigin.applyMatrix4(parent.matrix);
    elbowOrigin.add(parent.position);
    shoulderOrigin.add(parent.position);
  }

  const restForearmLen = Math.max(0.14, wristOrigin.distanceTo(elbowOrigin));
  const forearmDir = new THREE.Vector3().subVectors(elbowOrigin, wristOrigin).divideScalar(restForearmLen);
  const upHint = isLeftArm ? new THREE.Vector3(-0.32, 0.92, -0.18).normalize() : new THREE.Vector3(0.32, 0.92, -0.18).normalize();
  const fSide = new THREE.Vector3().crossVectors(forearmDir, upHint);
  if (fSide.lengthSq() < 1e-6) fSide.copy(forearmDir).cross(new THREE.Vector3(1, 0, 0));
  fSide.normalize();
  const fUp = new THREE.Vector3().crossVectors(fSide, forearmDir).normalize();
  const fBasis = new THREE.Matrix4().makeBasis(fSide, forearmDir, fUp);

  const forearmGroup = new THREE.Group();
  forearmGroup.position.copy(wristOrigin);
  forearmGroup.quaternion.setFromRotationMatrix(fBasis);
  sleeveHost.add(forearmGroup);

  // Smooth tapered glove gauntlet aligned along local +Y (0 .. 0.050) inside forearmGroup
  const gauntlet = new THREE.Mesh(
    createSculptedLimbGeo(
      0.056,
      (t) => ({
        rx: 0.0255 + 0.0052 * t,
        rz: 0.0218 + 0.0042 * t,
        tendonRelief: 0,
      }),
      24,
      8
    ),
    mats.gloveLeather
  );
  gauntlet.position.set(0, 0.022, 0);
  forearmGroup.add(gauntlet);

  // Subtle recessed dark cuff lining bridging gauntlet into continuous sleeve mouth (y = 0.044 .. 0.062)
  const innerLip = new THREE.Mesh(
    createSculptedLimbGeo(0.018, (t) => ({ rx: 0.0322 + t * 0.0012, rz: 0.0276 + t * 0.0012, tendonRelief: 0 }), 24, 4),
    mats.cuffMat
  );
  innerLip.position.set(0, cuffOffset + 0.009, 0);
  forearmGroup.add(innerLip);

  if (isLeftArm) {
    // Low-profile titanium tactical chrono watch strapped collinearly onto left forearm gauntlet
    const strap = new THREE.Mesh(
      createSculptedLimbGeo(0.012, () => ({ rx: 0.0294, rz: 0.0248, tendonRelief: 0 }), 24, 2),
      mats.watchStrapMat
    );
    strap.position.set(0, 0.023, 0);
    forearmGroup.add(strap);

    const watchGroup = new THREE.Group();
    const bezel = new THREE.Mesh(createRoundedBox(0.017, 0.0042, 0.017, 0.0018, 1), mats.watchMetal);
    const dial = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.0014, 0.012), mats.watchDial);
    dial.position.y = 0.0021;
    watchGroup.add(bezel, dial);
    watchGroup.rotation.x = Math.PI / 2;
    watchGroup.position.set(0, 0.023, 0.0265);
    forearmGroup.add(watchGroup);
  }

  const sleeveLen = Math.max(0.08, restForearmLen - cuffOffset);
  const sleeve = new THREE.Mesh(createContinuousFpsSleeveGeo(), mats.sleeveMat);
  sleeve.scale.set(1, sleeveLen, 1);
  sleeve.position.set(0, cuffOffset + sleeveLen * 0.5, 0);
  forearmGroup.add(sleeve);

  // Smooth elbow & upper-arm sleeve continuation off-camera
  const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.056, 14, 10), mats.sleeveMat);
  elbowJoint.scale.set(0.98, 0.96, 1.04);
  elbowJoint.position.copy(elbowOrigin);
  sleeveHost.add(elbowJoint);

  const upperLen = Math.max(0.08, elbowOrigin.distanceTo(shoulderOrigin));
  const upperArm = new THREE.Mesh(
    createSculptedLimbGeo(
      upperLen,
      (t) => ({
        rx: 0.056 + 0.012 * t,
        rz: 0.051 + 0.012 * t,
        tendonRelief: 0,
      }),
      20,
      8
    ),
    mats.sleeveMat
  );
  alignFpsLimb(upperArm, elbowOrigin, shoulderOrigin);
  sleeveHost.add(upperArm);

  const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.066, 12, 9), mats.sleeveMat);
  shoulderCap.position.copy(shoulderOrigin);
  sleeveHost.add(shoulderCap);

  if (!ikRoot) {
    return null;
  }

  const lineDir = new THREE.Vector3().subVectors(shoulderOrigin, wristOrigin).normalize();
  const toRestElbow = new THREE.Vector3().subVectors(elbowOrigin, wristOrigin);
  const poleDir = toRestElbow.addScaledVector(lineDir, -toRestElbow.dot(lineDir));
  if (poleDir.lengthSq() < 1e-6) {
    poleDir.set(sideSign * 0.35, -0.92, 0.12);
  }
  poleDir.normalize();

  return {
    arm: parent,
    sideSign,
    wristLocal: wristPos.clone(),
    cuffOffset,
    restShoulderInRoot: shoulderOrigin.clone(),
    poleDir,
    upHint,
    restForearmLen,
    restUpperLen: upperLen,
    forearmGroup,
    sleeve,
    elbowJoint,
    upperArm,
  };
}

interface GripWidthOffsets {
  dw: number;
  leftFingerX: number;
  leftCurl1Delta: number;
  leftCurl2Delta: number;
  rightFingerX: number;
  rightCurl1Delta: number;
}

function computeGripWidthOffsets(
  profile: WeaponGripProfile,
  _category: WaveWeaponConfig['category'],
  _key?: string
): GripWidthOffsets {
  const baseWidth = profile.gripStyle === 'pistol' ? 0.021 : 0.021;
  const dw = THREE.MathUtils.clamp(profile.gripWidth - baseWidth, -0.008, 0.012);
  return {
    dw,
    leftFingerX: dw * 0.45,
    leftCurl1Delta: dw * 10,
    leftCurl2Delta: dw * 14,
    rightFingerX: dw * 0.35,
    rightCurl1Delta: dw * 8,
  };
}

/**
 * Builds anatomically sculpted first-person arms & closed full-finger tactical gloves with
 * contoured carbon knuckle armor, flush per-weapon grips, live trigger-finger pull, and
 * 4-phase reload choreography.
 */
export function createFirstPersonArmsRig(
  cfg: WaveWeaponConfig,
  options: { labConfig?: HandLabConfig } = {}
): FirstPersonArmsRig {
  const root = new THREE.Group();
  const mats = getFpsArmMaterials();

  const hold = (cfg.strikeId && HOLD[cfg.strikeId]) || HOLD.usp;
  const s = cfg.vmScale;
  const fallbackRightPos: [number, number, number] = [
    0.018,
    cfg.category === 'pistol' ? -0.048 : Math.min(-0.028, hold.gy * s - 0.012),
    Math.max(0.035, -hold.gz * s),
  ];
  const fallbackLeftPos: [number, number, number] =
    cfg.category === 'pistol'
      ? [-0.022, fallbackRightPos[1] - 0.01, fallbackRightPos[2] - 0.002]
      : [-0.021, -0.041, Math.min(-0.125, -hold.fz * s)];

  const baseProfile: WeaponGripProfile = WEAPON_GRIP_PROFILES[cfg.key] || {
    rightPos: fallbackRightPos,
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: fallbackLeftPos,
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: cfg.category === 'pistol' ? 'pistol' : cfg.category === 'shotgun' || cfg.category === 'sniper' || cfg.category === 'heavy' ? 'cradle' : 'cclamp',
    gripWidth: 0.026,
    magType: cfg.category === 'pistol' ? 'pistol' : cfg.category === 'smg' ? 'smg' : cfg.category === 'sniper' ? 'sniper' : cfg.category === 'heavy' ? 'drum' : 'stanag',
    magWell: [-0.004, -0.085, 0.04],
    boltPos: [-0.024, 0.028, 0.09],
  };

  const labCfg = options.labConfig ?? loadHandLabConfig();
  const resolved = resolveWeaponLabValues(cfg, baseProfile, labCfg);
  const profile: WeaponGripProfile = {
    ...baseProfile,
    rightPos: resolved.rightPos,
    rightRot: resolved.rightRot,
    leftPos: resolved.leftPos,
    leftRot: resolved.leftRot,
    gripWidth: resolved.gripWidth,
  };

  const gripOff = computeGripWidthOffsets(profile, cfg.category, cfg.key);

  // === RIGHT ARM (Exact Wizard War 3-Joint Closed Fist + Live Trigger Finger) ===
  const rightArm = new THREE.Group();
  const restRightPos = new THREE.Vector3(...profile.rightPos);
  const restRightRot = new THREE.Euler(...(profile.rightRot || [0, 0, 0]));
  rightArm.position.copy(restRightPos);
  rightArm.rotation.copy(restRightRot);

  const rightIkRoot = new THREE.Group();
  const leftIkRoot = new THREE.Group();
  root.add(rightIkRoot, leftIkRoot);

  const isPistolGrip = profile.gripStyle === 'pistol';
  const showLeftAlways = isPistolGrip && resolved.showLeftOnPistol;
  const rScale =
    (isPistolGrip
      ? THREE.MathUtils.clamp(0.75 + (profile.gripWidth - 0.014) * 7.5, 0.75, 0.85)
      : THREE.MathUtils.clamp(0.75 + (profile.gripWidth - 0.016) * 2.5, 0.74, 0.80)) *
    resolved.rightScale;
  const rCurlBias = THREE.MathUtils.clamp(-gripOff.dw * 28, -0.20, 0.28);
  const rFist = buildWizardWarFist(mats, 1, rScale, rCurlBias, {
    triggerIndex: true,
    pitchOffset: isPistolGrip ? 0.02 : 0.04,
    handTuning: resolved.rightHand,
  });
  rightArm.add(rFist.palm);

  const rIndexFinger: GlovedDigitRig | null = rFist.indexFinger;
  const rThumbRig: GlovedDigitRig | null = rFist.thumb;
  const rightGripFingers: GlovedDigitRig[] = rFist.gripFingers;

  const rightArmIk = buildFpsArmChain(
    rightArm,
    mats,
    rFist.wristSocket,
    isPistolGrip ? new THREE.Vector3(0.115, -0.098, 0.295) : new THREE.Vector3(0.146, -0.132, 0.365),
    isPistolGrip ? new THREE.Vector3(0.245, -0.052, 0.55) : new THREE.Vector3(0.282, -0.065, 0.64),
    false,
    rightIkRoot
  );
  root.add(rightArm);

  // === LEFT ARM (Exact Wizard War 3-Joint Closed Fist on ALL Weapons Including Pistols Reload & NEGEV) ===
  const leftArm = new THREE.Group();
  const restLeftPos = new THREE.Vector3(...profile.leftPos);
  const restLeftRot = new THREE.Euler(...(profile.leftRot || [0, 0, 0]));
  leftArm.position.copy(restLeftPos);
  leftArm.rotation.copy(restLeftRot);

  const lScale =
    (isPistolGrip
      ? 0.75
      : THREE.MathUtils.clamp(0.74 + (profile.gripWidth - 0.016) * 3.8, 0.74, 0.82)) *
    resolved.leftScale;
  const lCurlBias = isPistolGrip ? 0.08 : THREE.MathUtils.clamp(-gripOff.dw * 26, -0.22, 0.26);
  const lFist = buildWizardWarFist(mats, -1, lScale, lCurlBias, {
    triggerIndex: false,
    pitchOffset: isPistolGrip ? -0.04 : 0.0,
    handTuning: resolved.leftHand,
  });
  leftArm.add(lFist.palm);

  const leftFingers: GlovedDigitRig[] = lFist.gripFingers;
  const leftThumb: GlovedDigitRig | null = lFist.thumb;
  const leftArmIk = buildFpsArmChain(
    leftArm,
    mats,
    lFist.wristSocket,
    isPistolGrip ? new THREE.Vector3(-0.21, -0.26, 0.32) : new THREE.Vector3(-0.195, -0.124, 0.295),
    isPistolGrip ? new THREE.Vector3(-0.34, -0.18, 0.56) : new THREE.Vector3(-0.320, -0.075, 0.54),
    true,
    leftIkRoot
  );
  if (isPistolGrip && !showLeftAlways) {
    leftArm.visible = false;
    leftIkRoot.visible = false;
  }

  // Tactile magazine prop inside left palm (visible only during mag pull & fresh mag seat)
  const magProp = buildMagazineProp(profile.magType);
  magProp.position.set(0.002, -0.016, -0.01);
  magProp.rotation.set(0.18, 0.12, -0.12);
  magProp.visible = false;
  leftArm.add(magProp);

  root.add(leftArm);

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = false;
      obj.receiveShadow = true;
    }
  });

  const magTargetPos = new THREE.Vector3(...profile.magWell);
  const pouchPos = new THREE.Vector3(-0.09, -0.22, 0.18);
  const boltTargetPos = new THREE.Vector3(...profile.boltPos);
  const tmpV = new THREE.Vector3();

  const applyAnim: FirstPersonArmsRig['applyAnim'] = ({ reload, draw, inspect, kick, sprint }) => {
    rightArm.position.copy(restRightPos);
    rightArm.rotation.copy(restRightRot);
    leftArm.position.copy(restLeftPos);
    leftArm.rotation.copy(restLeftRot);
    if (isPistolGrip) {
      const showLeft = showLeftAlways || reload > 0.001;
      leftArm.visible = showLeft;
      leftIkRoot.visible = showLeft;
    }
    magProp.visible = false;
    magProp.position.set(0.002, -0.016, -0.01);

    // Live trigger-finger squeeze on fire + automatic trigger discipline off-trigger during reload/sprint/inspect
    if (rIndexFinger) {
      const safeOut =
        reload > 0.02 || inspect > 0.04 || draw > 0.25 ? 1 : Math.max(0, Math.min(1, (sprint - 0.25) / 0.5));
      const pull = Math.max(0, Math.min(1, kick)) * (1 - safeOut);
      rIndexFinger.p1.rotation.x = rIndexFinger.restC1 - 0.24 * pull + 0.06 * safeOut;
      rIndexFinger.p2.rotation.x = rIndexFinger.restC2 - 0.42 * pull + 0.36 * safeOut;
      rIndexFinger.p3.rotation.x = rIndexFinger.restC3 - 0.26 * pull + 0.28 * safeOut;
    }

    // Support hand fingers tighten naturally when grabbing magazine, sprinting, or firing
    const reloadPinch =
      reload > 0.06 && reload < 0.94 ? Math.sin(Math.min(1, (reload - 0.06) / 0.88) * Math.PI) * 0.24 : 0;
    const gripTighten = reloadPinch + sprint * 0.04 + kick * 0.03;
    for (const lf of leftFingers) {
      lf.p1.rotation.x = lf.restC1 - gripTighten * 0.45;
      lf.p2.rotation.x = lf.restC2 - gripTighten;
      lf.p3.rotation.x = lf.restC3 - gripTighten * 0.7;
    }
    if (leftThumb) {
      leftThumb.p2.rotation.x = leftThumb.restC2 - gripTighten * 0.55;
    }

    // Live clenched-fist squeeze on right hand when firing or sprinting across all weapons
    const rightSqueeze = Math.min(0.18, kick * 0.16 + sprint * 0.04);
    for (const rf of rightGripFingers) {
      rf.p1.rotation.x = rf.restC1 - rightSqueeze * 0.35;
      rf.p2.rotation.x = rf.restC2 - rightSqueeze * 0.85;
      rf.p3.rotation.x = rf.restC3 - rightSqueeze * 0.65;
    }
    if (rThumbRig) {
      rThumbRig.p1.rotation.x = rThumbRig.restC1 - rightSqueeze * 0.25;
      rThumbRig.p2.rotation.x = rThumbRig.restC2 - rightSqueeze * 0.55;
    }

    // Recoil & draw keep both hands locked flush onto the weapon while vmGroup carries weapon + arms smoothly
    if (kick > 0.001) {
      rightArm.rotation.x += 0.02 * kick;
    }

    // Draw / equip subtle settle-in without detaching left hand from the forend
    if (draw > 0.001) {
      const d = Math.sin(draw * Math.PI * 0.5);
      rightArm.rotation.x -= 0.06 * d;
      leftArm.rotation.x -= 0.04 * d;
    }

    // 4-phase reload choreography:
    // 0.00..0.34: pull spent magazine out of magwell down toward pouch
    // 0.34..0.48: grab fresh magazine from pouch
    // 0.48..0.72: drive fresh magazine into magwell + lock-in seat bump
    // 0.72..1.00: reach bolt / slide / charging handle, rack rearward, return cleanly to restLeftRot
    if (reload > 0.001) {
      const r = Math.max(0, Math.min(1, reload));
      const cantEnv = Math.sin(Math.min(1, r / 0.92) * Math.PI);
      rightArm.rotation.x += 0.06 * cantEnv;
      rightArm.rotation.y += 0.04 * cantEnv;
      rightArm.rotation.z += 0.14 * cantEnv;

      if (r < 0.34) {
        const t = r / 0.34;
        if (t < 0.35) {
          // Reach from forend to magwell
          const u = Math.sin((t / 0.35) * Math.PI * 0.5);
          leftArm.position.lerpVectors(restLeftPos, magTargetPos, u);
          leftArm.rotation.set(
            THREE.MathUtils.lerp(restLeftRot.x, 0.12, u),
            THREE.MathUtils.lerp(restLeftRot.y, -0.14, u),
            THREE.MathUtils.lerp(restLeftRot.z, -0.18, u)
          );
        } else {
          // Pull spent mag out & down toward pouch
          const u = (t - 0.35) / 0.65;
          const ease = u * u * (3 - 2 * u);
          leftArm.position.lerpVectors(magTargetPos, pouchPos, ease);
          leftArm.rotation.set(
            THREE.MathUtils.lerp(0.12, 0.06, ease),
            THREE.MathUtils.lerp(-0.14, -0.12, ease),
            THREE.MathUtils.lerp(-0.18, -0.20, ease)
          );
          magProp.visible = u < 0.85;
          magProp.position.y = -0.016 - u * 0.03;
        }
      } else if (r < 0.48) {
        // Fetch fresh magazine from pouch
        const u = (r - 0.34) / 0.14;
        leftArm.position.copy(pouchPos);
        leftArm.position.y -= Math.sin(u * Math.PI) * 0.03;
        leftArm.rotation.set(0.06, -0.12, -0.20);
        magProp.visible = u > 0.35;
      } else if (r < 0.72) {
        // Insert fresh mag up into magwell & seat with crisp upward bump
        const u = (r - 0.48) / 0.24;
        if (u < 0.68) {
          const ins = u / 0.68;
          const ease = 1 - Math.pow(1 - ins, 2);
          leftArm.position.lerpVectors(pouchPos, magTargetPos, ease);
          leftArm.rotation.set(
            THREE.MathUtils.lerp(0.06, 0.12, ease),
            THREE.MathUtils.lerp(-0.12, -0.12, ease),
            THREE.MathUtils.lerp(-0.20, -0.16, ease)
          );
          magProp.visible = ins < 0.92;
        } else {
          // Mag tap / lock bump + prepare reach toward charging handle
          const tap = Math.sin(((u - 0.68) / 0.32) * Math.PI);
          leftArm.position.copy(magTargetPos);
          leftArm.position.y += 0.014 * tap;
          leftArm.rotation.set(0.12, -0.12, -0.16);
          rightArm.position.y += 0.01 * tap;
        }
      } else {
        // Phase 4 (0.72..1.00): rack bolt / charging handle / pistol slide rearward
        const u = (r - 0.72) / 0.28;
        if (u < 0.28) {
          const reach = u / 0.28;
          tmpV.copy(boltTargetPos);
          leftArm.position.lerpVectors(magTargetPos, tmpV, reach);
          leftArm.rotation.set(
            THREE.MathUtils.lerp(0.12, -0.10, reach),
            THREE.MathUtils.lerp(-0.12, -0.14, reach),
            THREE.MathUtils.lerp(-0.16, -0.14, reach)
          );
        } else if (u < 0.68) {
          const pull = Math.sin(((u - 0.28) / 0.4) * Math.PI);
          leftArm.position.copy(boltTargetPos);
          leftArm.position.z += 0.068 * pull;
          leftArm.rotation.set(-0.10, -0.14, -0.14 + 0.08 * pull);
          rightArm.position.z += 0.016 * pull;
          rightArm.rotation.x += 0.045 * pull;
        } else {
          const ret = (u - 0.68) / 0.32;
          const ease = ret * ret * (3 - 2 * ret);
          leftArm.position.lerpVectors(boltTargetPos, restLeftPos, ease);
          leftArm.rotation.set(
            THREE.MathUtils.lerp(-0.10, restLeftRot.x, ease),
            THREE.MathUtils.lerp(-0.14, restLeftRot.y, ease),
            THREE.MathUtils.lerp(-0.14, restLeftRot.z, ease)
          );
        }
      }
    }

    // Weapon inspect choreography: vmGroup rotates the weapon while left hand stays flush on the handguard
    if (inspect > 0.001) {
      const insp = Math.sin(inspect * Math.PI);
      for (const lf of leftFingers) {
        lf.p2.rotation.x -= 0.03 * insp;
      }
    }

    // Solve 2-bone elbow IK in armsRig.root space so shoulders remain anchored while hands move
    if (rightArmIk) updateArmChainIK(rightArmIk);
    if (leftArmIk) updateArmChainIK(leftArmIk);
  };

  const setFingerHighlight: FirstPersonArmsRig['setFingerHighlight'] = (handSide, fingerKey) => {
    const hl = handSide && fingerKey ? getFingerHighlightMaterials() : null;
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const origMat = obj.userData.origMaterial as THREE.Material | undefined;
      if (!origMat) return;
      if (hl && obj.userData.handSide === handSide && obj.userData.fingerKey === fingerKey) {
        const role = obj.userData.matRole as 'leather' | 'fabric' | 'palm' | undefined;
        obj.material = role === 'fabric' ? hl.fabric : role === 'palm' ? hl.palm : hl.leather;
      } else {
        obj.material = origMat;
      }
    });
  };

  applyAnim({ reload: 0, draw: 0, inspect: 0, kick: 0, sprint: 0 });

  return {
    root,
    rightArm,
    leftArm,
    restRightPos,
    restLeftPos,
    applyAnim,
    setFingerHighlight,
  };
}

export interface RealisticGrenadeVisual {
  group: THREE.Group;
  pinGroup?: THREE.Group;
  flameTip?: THREE.Mesh;
}

/**
 * Builds detailed, recognizable CS / Shooter Strike 3D grenades:
 * M67 HE Frag, M84 Flashbang, M18 Smoke, and Molotov Cocktail.
 */
export function buildRealisticGrenadeMesh(type: GrenadeType, scale = 1): RealisticGrenadeVisual {
  const group = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x353b42, roughness: 0.44, metalness: 0.72, envMapIntensity: 0.45 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4aa42, roughness: 0.36, metalness: 0.8, envMapIntensity: 0.55 });
  const pinGroup = new THREE.Group();
  let flameTip: THREE.Mesh | undefined;

  if (type === 'he') {
    const oliveMat = new THREE.MeshStandardMaterial({ color: 0x3f542c, roughness: 0.66, metalness: 0.18, envMapIntensity: 0.3 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.042, 18, 14), oliveMat);
    body.scale.set(0.96, 1.08, 0.96);
    body.castShadow = true;
    group.add(body);

    // Horizontal frag ribs
    for (const ry of [-0.015, 0.014]) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.0028, 6, 18), oliveMat);
      rib.rotation.x = Math.PI / 2;
      rib.position.y = ry;
      group.add(rib);
    }

    // M213 fuze collar & top block
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.016, 12), steelMat);
    neck.position.y = 0.046;
    group.add(neck);

    const fuze = new THREE.Mesh(createRoundedBox(0.022, 0.016, 0.026, 0.003, 1), steelMat);
    fuze.position.set(0.004, 0.056, 0);
    group.add(fuze);

    // Curved safety spoon hugging side of grenade
    const spoon = new THREE.Mesh(createRoundedBox(0.012, 0.068, 0.008, 0.002, 1), oliveMat);
    spoon.position.set(0.033, 0.022, 0);
    spoon.rotation.z = 0.28;
    group.add(spoon);

    // Pull-ring pin
    pinGroup.position.set(-0.014, 0.056, 0);
    const pinRing = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0022, 6, 16), brassMat);
    pinRing.position.set(-0.012, 0, 0);
    pinRing.rotation.y = Math.PI / 2;
    pinGroup.add(pinRing);
    group.add(pinGroup);
  } else if (type === 'flash') {
    const canMat = new THREE.MeshStandardMaterial({ color: 0xb6bdc6, roughness: 0.46, metalness: 0.62, envMapIntensity: 0.42 });
    const bandMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.42, metalness: 0.25 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.11, 8), canMat);
    body.castShadow = true;
    group.add(body);

    const endTop = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 12), steelMat);
    endTop.position.y = 0.054;
    group.add(endTop);
    const endBot = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 12), steelMat);
    endBot.position.y = -0.054;
    group.add(endBot);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0272, 0.0272, 0.022, 12), bandMat);
    band.position.y = 0.018;
    group.add(band);

    // Radial vent ports
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.006, 6), steelMat);
      hole.rotation.z = Math.PI / 2;
      hole.position.set(Math.cos(a) * 0.025, -0.018, Math.sin(a) * 0.025);
      hole.rotation.y = -a;
      group.add(hole);
    }

    const fuze = new THREE.Mesh(createRoundedBox(0.02, 0.015, 0.022, 0.003, 1), steelMat);
    fuze.position.set(0.004, 0.065, 0);
    group.add(fuze);

    const spoon = new THREE.Mesh(createRoundedBox(0.011, 0.072, 0.007, 0.002, 1), canMat);
    spoon.position.set(0.026, 0.028, 0);
    spoon.rotation.z = 0.14;
    group.add(spoon);

    pinGroup.position.set(-0.012, 0.065, 0);
    const pinRing = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0021, 6, 16), brassMat);
    pinRing.position.set(-0.011, 0, 0);
    pinRing.rotation.y = Math.PI / 2;
    pinGroup.add(pinRing);
    group.add(pinGroup);
  } else if (type === 'smoke') {
    const canMat = new THREE.MeshStandardMaterial({ color: 0x4b565e, roughness: 0.56, metalness: 0.34, envMapIntensity: 0.35 });
    const bandMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.44, metalness: 0.18 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.029, 0.118, 16), canMat);
    body.castShadow = true;
    group.add(body);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.024, 16), bandMat);
    band.position.y = 0.016;
    group.add(band);

    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.029, 0.014, 14), steelMat);
    capTop.position.y = 0.064;
    group.add(capTop);

    const spoon = new THREE.Mesh(createRoundedBox(0.011, 0.074, 0.007, 0.002, 1), steelMat);
    spoon.position.set(0.028, 0.03, 0);
    spoon.rotation.z = 0.14;
    group.add(spoon);

    pinGroup.position.set(-0.012, 0.072, 0);
    const pinRing = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0021, 6, 16), brassMat);
    pinRing.position.set(-0.011, 0, 0);
    pinRing.rotation.y = Math.PI / 2;
    pinGroup.add(pinRing);
    group.add(pinGroup);
  } else {
    // Realistic Molotov Cocktail: amber-green glass bottle + fuel fill + cloth wick + flame
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x6c421c,
      roughness: 0.24,
      metalness: 0.08,
      transparent: true,
      opacity: 0.88,
      envMapIntensity: 0.48,
    });
    const ragMat = new THREE.MeshStandardMaterial({ color: 0xc2b296, roughness: 0.92, metalness: 0.02 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.095, 16), glassMat);
    body.castShadow = true;
    group.add(body);

    const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.032, 0.038, 16), glassMat);
    shoulder.position.y = 0.066;
    group.add(shoulder);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.013, 0.042, 12), glassMat);
    neck.position.y = 0.104;
    group.add(neck);

    const ragWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.026, 12), ragMat);
    ragWrap.position.y = 0.118;
    group.add(ragWrap);

    const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.011, 0.038, 8), ragMat);
    wick.position.set(0.005, 0.142, 0);
    wick.rotation.z = -0.25;
    group.add(wick);

    flameTip = new THREE.Mesh(
      new THREE.ConeGeometry(0.015, 0.044, 8),
      new THREE.MeshBasicMaterial({ color: 0xffaa22, transparent: true, opacity: 0.92 })
    );
    flameTip.position.set(0.01, 0.172, 0);
    group.add(flameTip);
  }

  group.scale.setScalar(scale);
  return { group, pinGroup, flameTip };
}

export interface FirstPersonGrenadeRig {
  root: THREE.Group;
  applyGrenadeAnim: (type: GrenadeType, norm: number) => void;
}

/**
 * First-person hands holding & pulling the pin (or lighting the wick) on a visible 3D grenade
 * before throwing it downrange.
 */
export function createFirstPersonGrenadeRig(): FirstPersonGrenadeRig {
  const root = new THREE.Group();
  const mats = getFpsArmMaterials();

  const rightArm = new THREE.Group();
  const leftArm = new THREE.Group();
  root.add(rightArm, leftArm);

  const buildGlovedGrenadeArm = (
    parent: THREE.Group,
    sideSign: number,
    withPinFingers: boolean
  ) => {
    const handCluster = new THREE.Group();
    handCluster.rotation.set(0.16, -sideSign * 0.16, -sideSign * 0.14);
    buildTacticalPalmBase(handCluster, mats, -sideSign, 0.98, 0.94, 0.98);

    const knuckle = buildContouredKnuckleShell(mats, 0.052, 0.023);
    knuckle.scale.x = sideSign;
    knuckle.position.set(sideSign * 0.0175, 0.001, -0.012);
    handCluster.add(knuckle);

    const roll = sideSign > 0 ? -Math.PI / 2 : Math.PI / 2;
    for (let i = 0; i < 4; i++) {
      const scale = i === 3 ? 0.85 : i === 2 ? 0.95 : 1;
      const c1 = withPinFingers ? (i === 0 ? -0.34 : -0.44) : -0.46;
      const c2 = withPinFingers ? (i === 0 ? -1.04 : -1.28) : -1.34;
      const c3 = withPinFingers ? (i === 0 ? -0.82 : -1.02) : -1.06;
      const f = buildGlovedDigit(
        mats,
        0.027 * scale,
        0.02 * scale,
        0.014 * scale,
        0.0077,
        c1,
        c2,
        c3,
        -sideSign * 0.18,
        roll
      );
      f.group.position.set(-sideSign * 0.006, 0.0175 - i * 0.0124, -0.020 + i * 0.0014);
      handCluster.add(f.group);
    }

    const thumb = buildGlovedThumb(
      mats,
      0.025,
      0.021,
      0.0086,
      withPinFingers ? -0.26 : -0.24,
      withPinFingers ? -0.86 : -0.82,
      0,
      0
    );
    thumb.group.position.set(-sideSign * 0.008, 0.022, -0.007);
    thumb.group.rotation.set(0.32, sideSign * 0.22, -sideSign * Math.PI * 0.44);
    handCluster.add(thumb.group);
    parent.add(handCluster);

    const wristSocket = new THREE.Vector3(0, 0, 0.032).applyQuaternion(handCluster.quaternion);
    buildFpsArmChain(
      parent,
      mats,
      wristSocket,
      new THREE.Vector3(sideSign * 0.145, -0.128, 0.32),
      new THREE.Vector3(sideSign * 0.24, -0.08, 0.56),
      sideSign < 0
    );
  };

  buildGlovedGrenadeArm(rightArm, 1, false);
  buildGlovedGrenadeArm(leftArm, -1, true);

  // Build all 4 grenade meshes inside right hand so switching grenades never allocates at runtime
  const grenadeVisuals: Record<GrenadeType, RealisticGrenadeVisual> = {
    he: buildRealisticGrenadeMesh('he', 1.15),
    flash: buildRealisticGrenadeMesh('flash', 1.15),
    smoke: buildRealisticGrenadeMesh('smoke', 1.15),
    molotov: buildRealisticGrenadeMesh('molotov', 1.08),
  };
  for (const gt of GRENADE_TYPES) {
    const v = grenadeVisuals[gt];
    v.group.position.set(-0.018, 0.015, -0.024);
    v.group.rotation.set(0.15, 0.2, -0.08);
    v.group.visible = false;
    rightArm.add(v.group);
  }

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = false;
      obj.receiveShadow = true;
    }
  });

  const applyGrenadeAnim: FirstPersonGrenadeRig['applyGrenadeAnim'] = (type, norm) => {
    const t = Math.max(0, Math.min(1, norm));
    for (const gt of GRENADE_TYPES) {
      grenadeVisuals[gt].group.visible = gt === type && t < 0.62;
    }
    const vis = grenadeVisuals[type];
    if (vis.flameTip) {
      const flicker = 0.85 + Math.sin(t * 48) * 0.22;
      vis.flameTip.scale.set(flicker, 0.8 + flicker * 0.35, flicker);
    }
    if (vis.pinGroup) {
      const pull = Math.max(0, Math.min(1, (t - 0.14) / 0.22));
      vis.pinGroup.position.x = -0.014 - pull * 0.055;
      vis.pinGroup.visible = t < 0.42;
    }

    if (t < 0.36) {
      // Phase 1 (0..0.36): Lift grenade center-right & left hand pulls safety pin / lights wick
      const u = Math.min(1, t / 0.2);
      const pull = Math.max(0, (t - 0.16) / 0.2);
      rightArm.position.set(0.11, -0.14 + u * 0.04, -0.34);
      rightArm.rotation.set(0.12, -0.18, 0.08);
      leftArm.position.set(0.035 - pull * 0.14, -0.13 - pull * 0.05, -0.35 + pull * 0.06);
      leftArm.rotation.set(0.08, 0.25, -0.12 - pull * 0.35);
    } else if (t < 0.54) {
      // Phase 2 (0.36..0.54): Cock grenade arm back over right shoulder
      const u = (t - 0.36) / 0.18;
      const ease = u * u * (3 - 2 * u);
      rightArm.position.set(0.11 + ease * 0.12, -0.1 + ease * 0.07, -0.34 + ease * 0.14);
      rightArm.rotation.set(0.12 + ease * 0.42, -0.18 - ease * 0.2, 0.08 - ease * 0.22);
      leftArm.position.set(-0.14, -0.19 - ease * 0.05, -0.31);
      leftArm.rotation.set(0.08, 0.2, -0.45);
    } else if (t < 0.72) {
      // Phase 3 (0.54..0.72): Snap whip forward & release projectile!
      const u = (t - 0.54) / 0.18;
      const swing = Math.sin(u * Math.PI * 0.5);
      rightArm.position.set(0.23 - swing * 0.16, -0.03 - swing * 0.12, -0.2 - swing * 0.22);
      rightArm.rotation.set(0.54 - swing * 0.92, -0.38 + swing * 0.45, -0.14 + swing * 0.3);
      leftArm.position.set(-0.14 - swing * 0.06, -0.24, -0.31);
      leftArm.rotation.set(0.08, 0.2, -0.45);
    } else {
      // Phase 4 (0.72..1.00): Drop arm down so weapon draws smoothly back in
      const u = (t - 0.72) / 0.28;
      rightArm.position.set(0.07, -0.15 - u * 0.14, -0.42 + u * 0.08);
      rightArm.rotation.set(-0.38 - u * 0.25, 0.07, 0.16);
      leftArm.position.set(-0.2, -0.24 - u * 0.1, -0.31);
      leftArm.rotation.set(0.08, 0.2, -0.45);
    }
  };

  return { root, applyGrenadeAnim };
}

function buildProceduralFallbackWeapon(cfg: WaveWeaponConfig, targetLen: number): THREE.Group {
  const m = getTacticalHardwareMaterials();
  const g = new THREE.Group();
  const isPistol = cfg.category === 'pistol';
  const bodyH = isPistol ? 0.042 : 0.068;
  const bodyW = isPistol ? 0.028 : 0.048;
  const bodyL = isPistol ? targetLen * 0.85 : targetLen * 0.56;

  const receiver = new THREE.Mesh(createRoundedBox(bodyW, bodyH, bodyL, 0.005, 2), m.gunmetal);
  receiver.position.set(0, 0.015, isPistol ? 0.02 : 0.04);
  g.add(receiver);

  const grip = new THREE.Mesh(createRoundedBox(bodyW * 0.82, 0.088, 0.036, 0.005, 2), m.polymer);
  grip.position.set(0, -0.046, isPistol ? -0.035 : -0.065);
  grip.rotation.x = -0.26;
  g.add(grip);

  if (!isPistol) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, targetLen * 0.42, 16), m.anodized);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.022, targetLen * 0.34);
    g.add(barrel);

    const stock = new THREE.Mesh(createRoundedBox(0.03, 0.075, targetLen * 0.24, 0.004, 2), m.polymer);
    stock.position.set(0, -0.004, -targetLen * 0.28);
    g.add(stock);

    const rail = buildPicatinnyRail(bodyL * 0.65, 0.02);
    rail.position.set(0, 0.049, 0.03);
    g.add(rail);

    const holo = buildHolographicSight(0.9);
    holo.position.set(0, 0.056, 0.02);
    g.add(holo);
    g.userData.sightOffset = new THREE.Vector3(0, 0.056 + 0.025 * 0.9, 0.02 - 0.0035 * 0.9);

    const { group: brake } = buildMuzzleDevice('three_prong', 0.011);
    brake.position.set(0, 0.022, targetLen * 0.55);
    g.add(brake);
  } else {
    const rmr = buildMicroPistolOptic();
    rmr.position.set(0, 0.036, -0.03);
    g.add(rmr);
    g.userData.sightOffset = new THREE.Vector3(0, 0.036 + 0.0125, -0.03 + 0.0018);
  }

  g.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return g;
}

export async function loadWaveAssets(
  onProgress?: (pct: number, label: string) => void
): Promise<LoadedWaveAssets> {
  const base = '/assets/strike';
  const fbxNames = Array.from(
    new Set(WEAPON_CONFIGS.map((w) => w.fbxFile).filter((f): f is string => Boolean(f)))
  );

  onProgress?.(10, 'Загрузка 3D-арены и скелетов...');
  const dtexImages: Record<string, HTMLImageElement> = {};
  const [metaR, metaSA] = await Promise.all([
    fetchJson<SoldierMeta>(`${base}/soldiers/metaR.json`),
    fetchJson<SoldierMeta>(`${base}/soldiers/metaSA.json`),
  ]);

  onProgress?.(32, 'Загрузка 3D-моделей оружия...');
  let loaded = 0;
  const fbxBuffers: Record<string, ArrayBuffer | null> = {};
  await runPool(fbxNames, 3, async (name) => {
    const buf = await fetchBinOptional(`${base}/fbx/${name}.fbx`);
    fbxBuffers[name] = buf;
    loaded++;
    const pct = 32 + Math.round((loaded / Math.max(1, fbxNames.length)) * 63);
    onProgress?.(pct, `Загрузка вооружения (${loaded}/${fbxNames.length})...`);
  });

  const loader = new FBXLoader();
  const waveWeapons: Record<string, THREE.Object3D> = {};
  const soldierWeapons: Record<string, THREE.Object3D> = {};

  for (const cfg of WEAPON_CONFIGS) {
    let model: THREE.Object3D;
    const strikeDef = cfg.strikeId ? W[cfg.strikeId] : undefined;
    const targetLen = strikeDef ? strikeDef.len : cfg.key === 'negev' ? 0.92 : 0.72;
    const fbxBuf = cfg.fbxFile ? fbxBuffers[cfg.fbxFile] : null;

    if (fbxBuf) {
      try {
        const parsed = loader.parse(fbxBuf, '');
        const fitted = fitWeapon(parsed, targetLen);
        calibrateGunMaterials(fitted);
        model = attachTacticalWeaponDetails(fitted, cfg);
      } catch (err) {
        console.warn(`[wave] Failed parsing FBX for ${cfg.key}, using procedural fallback:`, err);
        model = cfg.key === 'negev' ? buildProceduralNegev() : buildProceduralFallbackWeapon(cfg, targetLen);
      }
    } else if (cfg.key === 'negev') {
      model = buildProceduralNegev();
    } else {
      model = buildProceduralFallbackWeapon(cfg, targetLen);
    }

    waveWeapons[cfg.key] = model;
    if (cfg.strikeId) {
      soldierWeapons[cfg.strikeId] = model;
    }
  }

  if (!W.negev) {
    W.negev = {
      id: 'negev',
      n: 'NEGEV',
      f: null,
      team: 'CT',
      cost: 5700,
      cls: 'r',
      dmg: 26,
      rate: 0.06,
      mag: 100,
      res: 200,
      rec: 0.03,
      spr: 0.03,
      rl: 5.5,
      auto: 1,
      kr: 300,
      pel: 1,
      len: 0.92,
    };
  }
  if (!HOLD.negev) {
    HOLD.negev = { gz: -0.22, gy: -0.04, fz: 0.14, fy: 0.04, bz: -0.4, by: 0.04, ay: 0.085, st: 2 };
  }
  soldierWeapons.negev = waveWeapons.negev;

  onProgress?.(100, 'Готово к бою');
  return { metaR, metaSA, dtexImages, waveWeapons, soldierWeapons };
}
