import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { HOLD, SoldierMeta, W } from '../strike/types';
import { createRoundedBox, createSculptedPhalanxGeo, createTaperedLimb } from '../strike/sculptedHead';
import { GrenadeType, GRENADE_TYPES, WaveWeaponConfig, WEAPON_CONFIGS } from './types';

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

async function loadImageOptional(url: string, attempts = 4): Promise<HTMLImageElement | null> {
  for (let i = 0; i < attempts; i++) {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        let settled = false;
        const timer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          reject(new Error(`Timeout loading texture: ${url}`));
        }, 12000);
        el.crossOrigin = 'anonymous';
        el.onload = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (el.naturalWidth > 0) resolve(el);
          else reject(new Error(`Empty texture dimensions: ${url}`));
        };
        el.onerror = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(new Error(`Failed to load texture: ${url}`));
        };
        el.src = i > 0 ? `${url}${url.includes('?') ? '&' : '?'}retry=${i}` : url;
      });
      return img;
    } catch {
      if (i < attempts - 1) {
        const backoff = 200 * Math.pow(2, i) + Math.round(Math.random() * 100);
        await waitMs(backoff);
      }
    }
  }
  console.warn(`[wave] Using fallback procedural surface texture for ${url}`);
  return null;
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
      let r = 0.48;
      let me = 0.26;
      if (n.includes('metal') || n.includes('steel') || n.includes('barrel') || n.includes('chrome')) {
        r = 0.26;
        me = 0.88;
      } else if (n.includes('wood') || n.includes('grip_w')) {
        r = 0.68;
        me = 0.03;
      } else if (n.includes('black') || n.includes('polymer') || n.includes('plastic')) {
        r = 0.46;
        me = 0.22;
      } else if (n.includes('scope') || n.includes('glass') || n.includes('lens')) {
        r = 0.08;
        me = 0.6;
      }
      if (mAny.map) {
        mAny.map.colorSpace = THREE.SRGBColorSpace;
      }
      return new THREE.MeshStandardMaterial({
        color: mAny.color ? mAny.color.clone() : new THREE.Color(0x8c9198),
        map: mAny.map || null,
        roughness: r,
        metalness: me,
        envMapIntensity: 0.92,
        side: mAny.side ?? THREE.FrontSide,
      });
    };
    o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
  });
}

export function buildProceduralNegev(): THREE.Group {
  const g = new THREE.Group();
  const gunMetal = new THREE.MeshStandardMaterial({ color: 0x30353b, roughness: 0.34, metalness: 0.85, envMapIntensity: 0.95 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1c2024, roughness: 0.48, metalness: 0.62, envMapIntensity: 0.85 });
  const polymer = new THREE.MeshStandardMaterial({ color: 0x222528, roughness: 0.68, metalness: 0.14 });
  const oliveBox = new THREE.MeshStandardMaterial({ color: 0x3d4b32, roughness: 0.65, metalness: 0.12 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a23f, roughness: 0.3, metalness: 0.9 });

  const receiver = new THREE.Mesh(createRoundedBox(0.068, 0.092, 0.36, 0.01, 2), gunMetal);
  receiver.position.set(0, 0.015, 0.04);
  g.add(receiver);

  const feedCover = new THREE.Mesh(createRoundedBox(0.064, 0.032, 0.22, 0.008, 1), darkSteel);
  feedCover.position.set(0, 0.068, 0.03);
  g.add(feedCover);

  const rail = new THREE.Mesh(createRoundedBox(0.026, 0.012, 0.2, 0.002, 1), darkSteel);
  rail.position.set(0, 0.088, 0.02);
  g.add(rail);

  const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.24, 12), darkSteel);
  shroud.rotation.x = Math.PI / 2;
  shroud.position.set(0, 0.024, 0.32);
  g.add(shroud);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.013, 0.42, 12), gunMetal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.024, 0.42);
  g.add(barrel);

  const gasTube = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.24, 10), gunMetal);
  gasTube.rotation.x = Math.PI / 2;
  gasTube.position.set(0, -0.005, 0.33);
  g.add(gasTube);

  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.015, 0.055, 10), darkSteel);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.024, 0.64);
  g.add(muzzle);

  for (const sx of [-0.022, 0.022]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 8), darkSteel);
    leg.rotation.x = Math.PI / 2 - 0.16;
    leg.position.set(sx, -0.035, 0.33);
    g.add(leg);
  }

  const box = new THREE.Mesh(createRoundedBox(0.095, 0.12, 0.11, 0.014, 2), oliveBox);
  box.position.set(-0.022, -0.08, 0.06);
  g.add(box);

  for (let i = 0; i < 4; i++) {
    const round = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.036, 6), brass);
    round.rotation.x = Math.PI / 2;
    round.position.set(-0.042, -0.015 + i * 0.013, 0.06);
    g.add(round);
  }

  const grip = new THREE.Mesh(createRoundedBox(0.034, 0.105, 0.044, 0.008, 1), polymer);
  grip.position.set(0, -0.065, -0.085);
  grip.rotation.x = -0.3;
  g.add(grip);

  const stockTop = new THREE.Mesh(createRoundedBox(0.028, 0.024, 0.22, 0.006, 1), polymer);
  stockTop.position.set(0, 0.018, -0.24);
  g.add(stockTop);

  const stockPad = new THREE.Mesh(createRoundedBox(0.034, 0.095, 0.03, 0.006, 1), polymer);
  stockPad.position.set(0, -0.015, -0.34);
  g.add(stockPad);

  const wrapper = new THREE.Group();
  wrapper.add(g);
  calibrateGunMaterials(wrapper);
  return wrapper;
}

export function buildProceduralKnife(): THREE.Group {
  const g = new THREE.Group();
  const bladeSteel = new THREE.MeshStandardMaterial({ color: 0xcfd5dc, roughness: 0.2, metalness: 0.92, envMapIntensity: 1.15 });
  const fullerSteel = new THREE.MeshStandardMaterial({ color: 0x7c838c, roughness: 0.36, metalness: 0.85, envMapIntensity: 0.95 });
  const guardMetal = new THREE.MeshStandardMaterial({ color: 0x24282e, roughness: 0.38, metalness: 0.78, envMapIntensity: 0.85 });
  const gripPoly = new THREE.MeshStandardMaterial({ color: 0x1a1e23, roughness: 0.72, metalness: 0.12, envMapIntensity: 0.42 });
  const accentRing = new THREE.MeshStandardMaterial({ color: 0x8b6b35, roughness: 0.35, metalness: 0.82 });

  // Drop-point tanto combat blade pointing along +Z (gunPivot PI flips it forward toward -Z)
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0, 0.018);
  bladeShape.lineTo(0.155, 0.017);
  bladeShape.lineTo(0.228, -0.002);
  bladeShape.quadraticCurveTo(0.195, -0.021, 0.135, -0.022);
  bladeShape.lineTo(0, -0.022);
  bladeShape.lineTo(0, 0.018);

  const blade = new THREE.Mesh(
    new THREE.ExtrudeGeometry(bladeShape, { depth: 0.0038, bevelEnabled: true, bevelThickness: 0.0008, bevelSize: 0.0008, bevelSegments: 1 }),
    bladeSteel
  );
  blade.rotation.y = -Math.PI / 2;
  blade.position.set(0.0019, 0, 0.012);
  blade.castShadow = true;
  g.add(blade);

  // Fuller groove + spine serrations
  const fuller = new THREE.Mesh(new THREE.BoxGeometry(0.0046, 0.004, 0.105), fullerSteel);
  fuller.position.set(0, 0.006, 0.088);
  g.add(fuller);

  for (let i = 0; i < 6; i++) {
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.0044, 0.0034, 0.0065), guardMetal);
    tooth.position.set(0, 0.019, 0.026 + i * 0.013);
    g.add(tooth);
  }

  // Guard & pommel
  const guard = new THREE.Mesh(createRoundedBox(0.015, 0.056, 0.012, 0.003, 1), guardMetal);
  guard.position.set(0, -0.002, 0.007);
  g.add(guard);

  // Contoured handle (-Z: -0.01 to -0.14)
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.0145, 0.125, 14), gripPoly);
  handle.rotation.x = Math.PI / 2;
  handle.scale.set(0.84, 1, 1.15);
  handle.position.set(0, -0.003, -0.068);
  g.add(handle);

  for (let i = 0; i < 5; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.0145, 0.0016, 6, 14), guardMetal);
    rib.scale.set(0.84, 1.15, 1);
    rib.position.set(0, -0.003, -0.022 - i * 0.022);
    g.add(rib);
  }

  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.015, 12, 8), guardMetal);
  pommel.scale.set(0.86, 1.12, 1.0);
  pommel.position.set(0, -0.003, -0.132);
  g.add(pommel);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0142, 0.0142, 0.007, 12), accentRing);
  collar.rotation.x = Math.PI / 2;
  collar.scale.set(0.86, 1, 1.15);
  collar.position.set(0, -0.003, -0.011);
  g.add(collar);

  const wrapper = new THREE.Group();
  wrapper.add(g);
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
    slash?: number;
    slashHeavy?: boolean;
  }) => void;
}

type GripStyle = 'knife' | 'pistol' | 'cclamp' | 'cradle' | 'foregrip';
type MagType = 'pistol' | 'smg' | 'curved_ak' | 'stanag' | 'p90_top' | 'sniper' | 'drum' | 'shell';

interface WeaponGripProfile {
  rightPos: [number, number, number];
  rightRot?: [number, number, number];
  leftPos: [number, number, number];
  leftRot?: [number, number, number];
  gripStyle: GripStyle;
  gripWidth: number;
  magType: MagType;
  magWell: [number, number, number];
  boltPos: [number, number, number];
}

const WEAPON_GRIP_PROFILES: Record<string, WeaponGripProfile> = {
  knife: {
    rightPos: [0.011, -0.012, 0.048],
    rightRot: [-0.14, 0.14, -0.14],
    leftPos: [-0.185, -0.092, 0.068],
    leftRot: [0.22, 0.36, 0.24],
    gripStyle: 'knife',
    gripWidth: 0.018,
    magType: 'pistol',
    magWell: [0, 0, 0],
    boltPos: [0, 0, 0],
  },
  pistol: {
    rightPos: [0.009, -0.049, 0.080],
    rightRot: [-0.03, 0.04, -0.06],
    leftPos: [-0.008, -0.056, 0.055],
    leftRot: [0.03, -0.08, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.02,
    magType: 'pistol',
    magWell: [0.008, -0.092, 0.082],
    boltPos: [-0.01, 0.022, 0.048],
  },
  glock: {
    rightPos: [0.009, -0.049, 0.080],
    rightRot: [-0.03, 0.04, -0.06],
    leftPos: [-0.008, -0.056, 0.055],
    leftRot: [0.03, -0.08, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.02,
    magType: 'pistol',
    magWell: [0.008, -0.092, 0.082],
    boltPos: [-0.01, 0.022, 0.05],
  },
  p228: {
    rightPos: [0.010, -0.050, 0.084],
    rightRot: [-0.03, 0.04, -0.06],
    leftPos: [-0.009, -0.057, 0.058],
    leftRot: [0.03, -0.08, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.02,
    magType: 'pistol',
    magWell: [0.008, -0.092, 0.084],
    boltPos: [-0.01, 0.022, 0.05],
  },
  fiveseven: {
    rightPos: [0.010, -0.049, 0.086],
    rightRot: [-0.03, 0.04, -0.06],
    leftPos: [-0.009, -0.056, 0.060],
    leftRot: [0.03, -0.08, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.02,
    magType: 'pistol',
    magWell: [0.008, -0.092, 0.086],
    boltPos: [-0.01, 0.022, 0.052],
  },
  deagle: {
    rightPos: [0.011, -0.051, 0.096],
    rightRot: [-0.03, 0.04, -0.06],
    leftPos: [-0.010, -0.058, 0.067],
    leftRot: [0.03, -0.08, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.023,
    magType: 'pistol',
    magWell: [0.009, -0.094, 0.10],
    boltPos: [-0.012, 0.024, 0.056],
  },
  mp5: {
    rightPos: [0.015, -0.056, 0.145],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.021, -0.041, -0.146],
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: 'cclamp',
    gripWidth: 0.024,
    magType: 'smg',
    magWell: [-0.004, -0.072, -0.032],
    boltPos: [-0.028, 0.032, -0.105],
  },
  ump: {
    rightPos: [0.015, -0.055, 0.142],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.021, -0.041, -0.142],
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: 'cclamp',
    gripWidth: 0.025,
    magType: 'smg',
    magWell: [-0.004, -0.078, -0.022],
    boltPos: [-0.028, 0.032, -0.098],
  },
  p90: {
    rightPos: [0.015, -0.045, 0.036],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.046, -0.146],
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: 'cradle',
    gripWidth: 0.027,
    magType: 'p90_top',
    magWell: [-0.01, 0.044, -0.045],
    boltPos: [-0.026, 0.016, -0.04],
  },
  m3: {
    rightPos: [0.015, -0.038, 0.18],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.045, -0.14],
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: 'cradle',
    gripWidth: 0.028,
    magType: 'shell',
    magWell: [-0.008, -0.052, 0.02],
    boltPos: [-0.024, 0.016, 0.055],
  },
  shotgun: {
    rightPos: [0.015, -0.038, 0.168],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.046, -0.144],
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: 'cradle',
    gripWidth: 0.028,
    magType: 'shell',
    magWell: [-0.008, -0.052, 0.015],
    boltPos: [-0.024, 0.016, 0.045],
  },
  famas: {
    rightPos: [0.015, -0.053, 0.136],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.021, -0.04, -0.136],
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: 'cclamp',
    gripWidth: 0.025,
    magType: 'stanag',
    magWell: [-0.004, -0.078, 0.235],
    boltPos: [-0.022, 0.052, 0.02],
  },
  galil: {
    rightPos: [0.015, -0.05, 0.156],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.021, -0.041, -0.142],
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: 'cclamp',
    gripWidth: 0.025,
    magType: 'curved_ak',
    magWell: [-0.004, -0.088, 0.04],
    boltPos: [-0.026, 0.024, 0.06],
  },
  m4: {
    rightPos: [0.015, -0.053, 0.136],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.021, -0.04, -0.144],
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: 'cclamp',
    gripWidth: 0.024,
    magType: 'stanag',
    magWell: [-0.004, -0.085, 0.022],
    boltPos: [-0.02, 0.036, 0.105],
  },
  rifle: {
    rightPos: [0.015, -0.056, 0.19],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.021, -0.041, -0.146],
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: 'cclamp',
    gripWidth: 0.024,
    magType: 'curved_ak',
    magWell: [-0.004, -0.096, 0.09],
    boltPos: [0.01, 0.032, 0.145],
  },
  aug: {
    rightPos: [0.016, -0.064, 0.082],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.055, -0.134],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
    gripWidth: 0.023,
    magType: 'stanag',
    magWell: [-0.004, -0.088, 0.205],
    boltPos: [-0.03, 0.028, 0.02],
  },
  sg552: {
    rightPos: [0.015, -0.056, 0.12],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.021, -0.042, -0.144],
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: 'cclamp',
    gripWidth: 0.024,
    magType: 'stanag',
    magWell: [-0.004, -0.086, 0.04],
    boltPos: [-0.026, 0.028, 0.03],
  },
  scout: {
    rightPos: [0.016, -0.04, 0.194],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.046, -0.118],
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: 'cradle',
    gripWidth: 0.029,
    magType: 'sniper',
    magWell: [-0.004, -0.072, 0.11],
    boltPos: [-0.022, 0.036, 0.17],
  },
  sniper: {
    rightPos: [0.017, -0.042, 0.196],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.023, -0.047, -0.124],
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: 'cradle',
    gripWidth: 0.03,
    magType: 'sniper',
    magWell: [-0.004, -0.075, 0.11],
    boltPos: [-0.022, 0.036, 0.175],
  },
  g3sg1: {
    rightPos: [0.016, -0.046, 0.186],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.046, -0.132],
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: 'cradle',
    gripWidth: 0.028,
    magType: 'sniper',
    magWell: [-0.004, -0.082, 0.095],
    boltPos: [-0.024, 0.034, -0.02],
  },
  negev: {
    rightPos: [0.016, -0.06, 0.084],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.024, -0.048, -0.228],
    leftRot: [0.03, 0.05, -0.04],
    gripStyle: 'cradle',
    gripWidth: 0.03,
    magType: 'drum',
    magWell: [0.02, -0.088, -0.055],
    boltPos: [-0.032, 0.022, 0.01],
  },
};

function buildMagazineProp(magType: MagType): THREE.Group {
  const g = new THREE.Group();
  const magSteel = new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.42, metalness: 0.72, envMapIntensity: 0.75 });
  const magPoly = new THREE.MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.65, metalness: 0.18, envMapIntensity: 0.45 });
  const bakelite = new THREE.MeshStandardMaterial({ color: 0x6f3922, roughness: 0.56, metalness: 0.12, envMapIntensity: 0.45 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd0a846, roughness: 0.28, metalness: 0.88, envMapIntensity: 0.9 });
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
      color: 0x1a1d22,
      map: sleeveTex.map,
      bumpMap: sleeveTex.bumpMap,
      bumpScale: 0.0022,
      roughness: 0.92,
      metalness: 0.02,
      envMapIntensity: 0.16,
    }),
    cuffMat: new THREE.MeshStandardMaterial({
      color: 0x0d0f13,
      roughness: 0.96,
      metalness: 0.01,
      envMapIntensity: 0.08,
    }),
    gloveLeather: new THREE.MeshStandardMaterial({
      color: 0x1b1e24,
      bumpMap: gloveTex.bumpMap,
      bumpScale: 0.0035,
      roughness: 0.54,
      metalness: 0.1,
      envMapIntensity: 0.46,
    }),
    gloveFingerFabric: new THREE.MeshStandardMaterial({
      color: 0x252931,
      map: gloveTex.map,
      bumpMap: gloveTex.bumpMap,
      bumpScale: 0.0055,
      roughness: 0.66,
      metalness: 0.08,
      envMapIntensity: 0.4,
    }),
    gloveRubberPad: new THREE.MeshStandardMaterial({
      color: 0x181b21,
      roughness: 0.64,
      metalness: 0.1,
      envMapIntensity: 0.34,
    }),
    palmGripMat: new THREE.MeshStandardMaterial({
      color: 0x252320,
      bumpMap: gloveTex.bumpMap,
      bumpScale: 0.0035,
      roughness: 0.85,
      metalness: 0.04,
      envMapIntensity: 0.22,
    }),
    armorPlate: new THREE.MeshStandardMaterial({
      color: 0x1a1d23,
      roughness: 0.42,
      metalness: 0.16,
      envMapIntensity: 0.52,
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
      color: 0x16181d,
      roughness: 0.36,
      metalness: 0.62,
      envMapIntensity: 0.6,
    }),
    watchStrapMat: new THREE.MeshStandardMaterial({
      color: 0x1a1d22,
      roughness: 0.72,
      metalness: 0.06,
    }),
    watchDial: new THREE.MeshStandardMaterial({
      color: 0x11251d,
      emissive: 0x1f6246,
      emissiveIntensity: 0.55,
      roughness: 0.14,
      metalness: 0.25,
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

  const mcpDome = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.94, 10, 8), mats.gloveLeather);
  mcpDome.scale.set(0.96, 0.90, 0.96);
  fg.add(mcpDome);

  const p1 = new THREE.Group();
  p1.rotation.x = c1;

  const seg1 = new THREE.Mesh(getFpsPhalanxGeo(l1, rad * 1.0, false), mats.gloveLeather);
  seg1.scale.set(0.92, 0.94, 1);
  p1.add(seg1);

  const p2 = new THREE.Group();
  p2.position.set(0, 0, -l1);
  p2.rotation.x = c2;

  const j2 = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.86, 9, 7), mats.gloveFingerFabric);
  j2.scale.set(0.96, 0.84, 0.96);
  p2.add(j2);

  const seg2 = new THREE.Mesh(getFpsPhalanxGeo(l2, rad * 0.90, false), mats.gloveFingerFabric);
  seg2.scale.set(0.92, 0.94, 1);
  p2.add(seg2);

  const p3 = new THREE.Group();
  p3.position.set(0, 0, -l2);
  p3.rotation.x = c3;

  const j3 = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.76, 8, 6), mats.gloveFingerFabric);
  j3.scale.set(0.96, 0.84, 0.96);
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

  const base = new THREE.Mesh(new THREE.SphereGeometry(rad * 1.0, 10, 8), mats.gloveLeather);
  base.scale.set(0.98, 0.88, 1.04);
  p1.add(base);

  const seg1 = new THREE.Mesh(getFpsPhalanxGeo(l1, rad * 1.02, false), mats.gloveLeather);
  seg1.scale.set(0.92, 0.94, 1);
  p1.add(seg1);

  const p2 = new THREE.Group();
  p2.position.set(0, 0, -l1);
  p2.rotation.x = c2;

  const j2 = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.86, 9, 7), mats.gloveFingerFabric);
  j2.scale.set(0.96, 0.84, 0.96);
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
    createRoundedBox(0.0075, spanY, depthZ * 0.92, 0.0035, 2),
    mats.armorPlate
  );
  guardPlate.rotation.x = 0.12;
  g.add(guardPlate);
  return g;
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

/** Aligns a Y-centered limb geometry (-len/2 at `from`, +len/2 at `to`) seamlessly between two joints. */
function alignFpsLimb(mesh: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  _ikDir.subVectors(to, from);
  const len = _ikDir.length();
  if (len < 0.001) return;
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(_ikUp, _ikDir.divideScalar(len));
}

/** Single continuous matte cloth sleeve (length = 1 along Y) with smooth longitudinal drape and zero horizontal ring segments. */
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
      const capY = vy < 0 ? -0.475 : 0.5;
      pos.setXYZ(i, 0, capY, 0);
      continue;
    }
    const ang = Math.atan2(vz, vx);
    const lipBevel = t < 0.03 ? -0.0014 * (1 - t / 0.03) : 0;
    const baseRx = 0.0365 + 0.0235 * Math.pow(t, 0.85) + lipBevel;
    const baseRz = 0.0315 + 0.0225 * Math.pow(t, 0.85) + lipBevel;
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
  cuffMouthLocal: THREE.Vector3;
  restShoulderInRoot: THREE.Vector3;
  poleDir: THREE.Vector3;
  restSleeveLen: number;
  restUpperLen: number;
  sleeve: THREE.Mesh;
  elbowJoint: THREE.Mesh;
  upperArm: THREE.Mesh;
}

function updateArmChainIK(handle: FpsArmIkHandle) {
  handle.arm.updateMatrix();
  _ikW.copy(handle.cuffMouthLocal).applyMatrix4(handle.arm.matrix);

  _ikToS.subVectors(handle.restShoulderInRoot, _ikW);
  const rawDist = _ikToS.length();
  if (rawDist < 1e-5) {
    _ikDirWS.set(handle.sideSign * 0.35, 0.05, 0.93).normalize();
  } else {
    _ikDirWS.copy(_ikToS).divideScalar(rawDist);
  }

  const l1 = handle.restSleeveLen;
  const l2 = handle.restUpperLen;
  const minDist = Math.abs(l1 - l2) + 0.02;
  const maxDist = Math.max(minDist + 0.001, l1 + l2 - 0.004);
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

  const actualSleeveLen = Math.max(0.06, _ikW.distanceTo(_ikElbow));
  handle.sleeve.scale.set(1, actualSleeveLen, 1);
  alignFpsLimb(handle.sleeve, _ikW, _ikElbow);

  handle.elbowJoint.position.copy(_ikElbow);

  const actualUpperLen = Math.max(0.06, _ikElbow.distanceTo(handle.restShoulderInRoot));
  handle.upperArm.scale.set(1, actualUpperLen / l2, 1);
  alignFpsLimb(handle.upperArm, _ikElbow, handle.restShoulderInRoot);
}

/**
 * Builds a clean, continuous glove gauntlet tucked smoothly into a matte charcoal fabric sleeve
 * (zero wrist stripe bands, bulky straps, or accordion rings) and shoulder cap.
 * When `ikRoot` is provided, wrist/cuff parts remain on `parent` (arm) while sleeve/elbow/upperArm/shoulder
 * live in `ikRoot` and return an `FpsArmIkHandle` for analytical 2-bone elbow IK.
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
  const cuffGap = 0.011;
  const cuffMouth = wristPos.clone().addScaledVector(dir, 0.036 + cuffGap);

  // Single smooth tapered gauntlet extending cleanly inside cuffMouth (zero stepped strap/skin rings)
  const gauntletEnd = wristPos.clone().addScaledVector(dir, 0.050);
  const gauntlet = new THREE.Mesh(
    createSculptedLimbGeo(
      0.058,
      (t) => ({
        rx: 0.0265 + 0.0045 * t,
        rz: 0.022 + 0.004 * t,
        tendonRelief: 0,
      }),
      24,
      8
    ),
    mats.gloveLeather
  );
  alignFpsLimb(gauntlet, wristPos.clone().addScaledVector(dir, -0.008), gauntletEnd);
  parent.add(gauntlet);

  // Subtle recessed dark cuff lining bridging gauntlet into continuous sleeve mouth
  const innerLip = new THREE.Mesh(
    createSculptedLimbGeo(0.018, (t) => ({ rx: 0.0332 + t * 0.0008, rz: 0.0285 + t * 0.0008, tendonRelief: 0 }), 24, 4),
    mats.cuffMat
  );
  alignFpsLimb(innerLip, cuffMouth, cuffMouth.clone().addScaledVector(dir, 0.018));
  parent.add(innerLip);

  if (skipSleeveChain) {
    return null;
  }

  let sleeveHost: THREE.Group = parent;
  const cuffOrigin = cuffMouth.clone();
  const elbowOrigin = elbowPos.clone();
  const shoulderOrigin = shoulderPos.clone();
  if (ikRoot) {
    parent.updateMatrix();
    sleeveHost = ikRoot;
    cuffOrigin.applyMatrix4(parent.matrix);
    elbowOrigin.applyMatrix4(parent.matrix);
    shoulderOrigin.applyMatrix4(parent.matrix);
  }

  const sleeveLen = Math.max(0.08, cuffOrigin.distanceTo(elbowOrigin));
  const sleeve = new THREE.Mesh(createContinuousFpsSleeveGeo(), mats.sleeveMat);
  sleeve.scale.set(1, sleeveLen, 1);
  alignFpsLimb(sleeve, cuffOrigin, elbowOrigin);
  sleeveHost.add(sleeve);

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

  const lineDir = new THREE.Vector3().subVectors(shoulderOrigin, cuffOrigin).normalize();
  const toRestElbow = new THREE.Vector3().subVectors(elbowOrigin, cuffOrigin);
  const poleDir = toRestElbow.addScaledVector(lineDir, -toRestElbow.dot(lineDir));
  if (poleDir.lengthSq() < 1e-6) {
    poleDir.set(sideSign * 0.35, -0.92, 0.12);
  }
  poleDir.normalize();

  return {
    arm: parent,
    sideSign,
    cuffMouthLocal: cuffMouth.clone(),
    restShoulderInRoot: shoulderOrigin.clone(),
    poleDir,
    restSleeveLen: sleeveLen,
    restUpperLen: upperLen,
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

function attachPreservingArmPose(cluster: THREE.Group, obj: THREE.Object3D, qInv: THREE.Quaternion) {
  obj.position.applyQuaternion(qInv);
  obj.quaternion.premultiply(qInv);
  cluster.add(obj);
}

function computeGripWidthOffsets(
  profile: WeaponGripProfile,
  category: WaveWeaponConfig['category']
): GripWidthOffsets {
  let baseWidth = profile.gripWidth;
  if (profile.gripStyle === 'pistol') {
    // 0.020 pistols (USP-S, Glock-18, P228, Five-SeveN) stay at dw = 0; Deagle (0.023) gets dw = +0.003
    baseWidth = 0.020;
  } else if (
    profile.gripStyle === 'knife' ||
    profile.gripStyle === 'foregrip' ||
    category === 'smg' ||
    category === 'sniper' ||
    category === 'heavy'
  ) {
    // Preserve NEGEV, AWP/snipers, AUG, SMGs, and knife untouched (dw = 0)
    baseWidth = profile.gripWidth;
  } else {
    // Rifles/shotguns baseline (M4A1, AK-47, SG 552 -> dw = 0; FAMAS/GALIL +0.001; M3/XM1014 +0.004)
    baseWidth = 0.024;
  }

  const dw = THREE.MathUtils.clamp(profile.gripWidth - baseWidth, -0.004, 0.008);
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
export function createFirstPersonArmsRig(cfg: WaveWeaponConfig): FirstPersonArmsRig {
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

  const profile: WeaponGripProfile = WEAPON_GRIP_PROFILES[cfg.key] || {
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

  const gripOff = computeGripWidthOffsets(profile, cfg.category);

  // === RIGHT ARM (Zero-Gap Clenched Torch/Combat Fist & Live Trigger Finger) ===
  const rightArm = new THREE.Group();
  const restRightPos = new THREE.Vector3(...profile.rightPos);
  const restRightRot = new THREE.Euler(...(profile.rightRot || [0, 0, 0]));
  rightArm.position.copy(restRightPos);
  rightArm.rotation.copy(restRightRot);

  const isPistolGrip = profile.gripStyle === 'pistol';
  const rHandCluster = new THREE.Group();
  if (isPistolGrip) {
    rHandCluster.rotation.set(0.16, -0.14, -0.18);
    buildTacticalPalmBase(rHandCluster, mats, -1, 0.84, 0.88, 0.90);

    const rKnuckle = buildContouredKnuckleShell(mats, 0.048, 0.021);
    rKnuckle.scale.set(0.75, 0.88, 0.92);
    rKnuckle.position.set(0.0145, 0.001, -0.011);
    rHandCluster.add(rKnuckle);
  } else {
    rHandCluster.rotation.set(0.18, -0.12, -0.14);
    buildTacticalPalmBase(rHandCluster, mats, -1, 1.0, 1.0, 1.0);

    const rKnuckle = buildContouredKnuckleShell(mats, 0.055, 0.024);
    rKnuckle.position.set(0.019, 0.001, -0.014);
    rHandCluster.add(rKnuckle);
  }
  rightArm.add(rHandCluster);
  const rClusterInvQ = rHandCluster.quaternion.clone().invert();

  let rIndexFinger: GlovedDigitRig | null = null;
  const rightGripFingers: GlovedDigitRig[] = [];

  if (profile.gripStyle === 'knife') {
    // 1-to-1 torch/staff clenched fist around combat knife handle: zero finger gaps + deep palmar curl
    const rKnifeSpecs = [
      { x: 0.011, y: 0.0195, z: -0.017, l1: 0.028, l2: 0.021, l3: 0.015, r: 0.0082, c1: -0.48, c2: -1.36, c3: -1.08, yaw: 0.18 },
      { x: 0.012, y: 0.0065, z: -0.0185, l1: 0.029, l2: 0.021, l3: 0.015, r: 0.0084, c1: -0.50, c2: -1.40, c3: -1.10, yaw: 0.20 },
      { x: 0.0105, y: -0.0065, z: -0.0165, l1: 0.026, l2: 0.019, l3: 0.014, r: 0.0079, c1: -0.50, c2: -1.38, c3: -1.08, yaw: 0.22 },
      { x: 0.008, y: -0.0195, z: -0.0135, l1: 0.022, l2: 0.016, l3: 0.013, r: 0.0074, c1: -0.48, c2: -1.32, c3: -1.02, yaw: 0.24 },
    ];
    for (const sp of rKnifeSpecs) {
      const f = buildGlovedDigit(mats, sp.l1, sp.l2, sp.l3, sp.r, sp.c1, sp.c2, sp.c3, sp.yaw, -Math.PI / 2 - 0.12);
      f.group.position.set(sp.x, sp.y, sp.z);
      attachPreservingArmPose(rHandCluster, f.group, rClusterInvQ);
      rightGripFingers.push(f);
    }
  } else if (isPistolGrip) {
    // Sleek, slimmed pistol right-hand wrap parented inside rHandCluster so dorsal palm & fingers stay flush to the grip
    rIndexFinger = buildGlovedDigit(
      mats,
      0.026,
      0.019,
      0.013,
      0.0069,
      -0.10,
      -0.58,
      -0.44,
      0.22,
      -Math.PI / 2 - 0.06
    );
    rIndexFinger.group.position.set(0.0085, 0.0155, -0.015);
    rHandCluster.add(rIndexFinger.group);

    const rPistolGripSpecs = [
      { x: 0.0085, y: 0.002, z: -0.015, l1: 0.026, l2: 0.019, l3: 0.014, r: 0.0072, c1: -0.42, c2: -1.28, c3: -1.02, yaw: 0.16 },
      { x: 0.0075, y: -0.0095, z: -0.0135, l1: 0.024, l2: 0.018, l3: 0.013, r: 0.0069, c1: -0.44, c2: -1.30, c3: -1.04, yaw: 0.18 },
      { x: 0.006, y: -0.020, z: -0.011, l1: 0.020, l2: 0.015, l3: 0.011, r: 0.0065, c1: -0.46, c2: -1.26, c3: -0.98, yaw: 0.20 },
    ];
    for (const sp of rPistolGripSpecs) {
      const f = buildGlovedDigit(
        mats,
        sp.l1,
        sp.l2,
        sp.l3,
        sp.r,
        sp.c1 + gripOff.rightCurl1Delta,
        sp.c2,
        sp.c3,
        sp.yaw,
        -Math.PI / 2 - 0.12
      );
      f.group.position.set(sp.x + gripOff.rightFingerX, sp.y, sp.z);
      rHandCluster.add(f.group);
      rightGripFingers.push(f);
    }
  } else {
    // Index finger poised neatly inside trigger guard (animated on fire & trigger discipline)
    rIndexFinger = buildGlovedDigit(
      mats,
      0.028,
      0.021,
      0.014,
      0.0078,
      -0.11,
      -0.66,
      -0.48,
      0.26,
      -Math.PI / 2 - 0.08
    );
    rIndexFinger.group.position.set(0.012, 0.0195, -0.018);
    attachPreservingArmPose(rHandCluster, rIndexFinger.group, rClusterInvQ);

    // Middle, ring, pinky clinch tightly side-by-side with zero air gaps into weapon grip
    const rGripSpecs = [
      { x: 0.012, y: 0.004, z: -0.018, l1: 0.028, l2: 0.021, l3: 0.015, r: 0.0083, c1: -0.44, c2: -1.32, c3: -1.04, yaw: 0.18 },
      { x: 0.0105, y: -0.0085, z: -0.016, l1: 0.026, l2: 0.019, l3: 0.014, r: 0.0079, c1: -0.46, c2: -1.35, c3: -1.06, yaw: 0.20 },
      { x: 0.008, y: -0.021, z: -0.013, l1: 0.022, l2: 0.016, l3: 0.012, r: 0.0073, c1: -0.48, c2: -1.30, c3: -1.00, yaw: 0.22 },
    ];
    for (const sp of rGripSpecs) {
      const f = buildGlovedDigit(
        mats,
        sp.l1,
        sp.l2,
        sp.l3,
        sp.r,
        sp.c1 + gripOff.rightCurl1Delta,
        sp.c2,
        sp.c3,
        sp.yaw,
        -Math.PI / 2 - 0.14
      );
      f.group.position.set(sp.x + gripOff.rightFingerX, sp.y, sp.z);
      attachPreservingArmPose(rHandCluster, f.group, rClusterInvQ);
      rightGripFingers.push(f);
    }
  }

  // Right thumb locks the clenched fist closed over index/middle knuckle or tang
  if (isPistolGrip) {
    const rThumb = buildGlovedThumb(mats, 0.023, 0.018, 0.0076, -0.26, -0.78, 0.14, Math.PI * 0.42);
    rThumb.group.position.set(-0.008, 0.019, -0.001);
    rHandCluster.add(rThumb.group);
  } else {
    const rThumb =
      profile.gripStyle === 'knife'
        ? buildGlovedThumb(mats, 0.025, 0.021, 0.0088, -0.26, -0.88, 0.32, Math.PI * 0.44)
        : buildGlovedThumb(mats, 0.025, 0.02, 0.0088, -0.22, -0.76, 0.24, Math.PI * 0.42);
    rThumb.group.position.set(profile.gripStyle === 'knife' ? -0.008 : -0.01, 0.021, profile.gripStyle === 'knife' ? -0.008 : -0.002);
    attachPreservingArmPose(rHandCluster, rThumb.group, rClusterInvQ);
  }

  const rWristSocket = new THREE.Vector3(0, 0, 0.032).applyQuaternion(rHandCluster.quaternion);
  const rightArmIk = buildFpsArmChain(
    rightArm,
    mats,
    rWristSocket,
    new THREE.Vector3(0.146, -0.132, 0.365),
    new THREE.Vector3(0.282, -0.065, 0.64),
    false,
    root
  );
  root.add(rightArm);

  // === LEFT ARM (Combined Gold Standard: SG552 Angled Fist + AUG Vertical Torch/Staff Fist) ===
  const leftArm = new THREE.Group();
  const restLeftPos = new THREE.Vector3(...profile.leftPos);
  const restLeftRot = new THREE.Euler(...(profile.leftRot || [0, 0, 0]));
  leftArm.position.copy(restLeftPos);
  leftArm.rotation.copy(restLeftRot);

  const leftFingers: GlovedDigitRig[] = [];
  let leftThumb: GlovedDigitRig | null = null;
  let leftArmIk: FpsArmIkHandle | null = null;

  if (profile.gripStyle === 'knife') {
    // Single-handed combat knife viewmodel: hide off-hand arm cleanly and omit left sleeve chain
    leftArm.visible = false;
  } else if (profile.gripStyle === 'pistol') {
    // Sleek two-handed thumbs-forward wrap: inward-yawed palm & smooth front-strap wrap with horizontal forward thumb
    const lHandCluster = new THREE.Group();
    lHandCluster.rotation.set(0.04, -0.22, 0.12);
    buildTacticalPalmBase(lHandCluster, mats, 1, 0.80, 0.86, 0.92);

    const lKnuckle = buildContouredKnuckleShell(mats, 0.044, 0.018);
    lKnuckle.scale.set(-0.45, 0.80, 0.85);
    lKnuckle.position.set(-0.012, 0.0, -0.010);
    lHandCluster.add(lKnuckle);

    const pistolOverlapSpecs = [
      { y: 0.0115, z: -0.0155, l1: 0.025, l2: 0.019, l3: 0.013, r: 0.0068, c1: -0.34, c2: -1.06, c3: -0.86 },
      { y: 0.0003, z: -0.0160, l1: 0.026, l2: 0.019, l3: 0.013, r: 0.0069, c1: -0.36, c2: -1.10, c3: -0.90 },
      { y: -0.0109, z: -0.0145, l1: 0.024, l2: 0.018, l3: 0.012, r: 0.0066, c1: -0.36, c2: -1.12, c3: -0.92 },
      { y: -0.0221, z: -0.0120, l1: 0.020, l2: 0.015, l3: 0.011, r: 0.0062, c1: -0.38, c2: -1.08, c3: -0.88 },
    ];
    for (const sp of pistolOverlapSpecs) {
      const f = buildGlovedDigit(
        mats,
        sp.l1,
        sp.l2,
        sp.l3,
        sp.r,
        sp.c1 + gripOff.leftCurl1Delta,
        sp.c2 + gripOff.leftCurl2Delta,
        sp.c3,
        -0.08,
        Math.PI / 2
      );
      f.group.position.set(0.005 + gripOff.leftFingerX, sp.y, sp.z);
      lHandCluster.add(f.group);
      leftFingers.push(f);
    }

    const PISTOL_THUMB_POSE = {
      c1: -0.14,
      c2: -0.30,
      pos: [0.002, 0.019, -0.006] as const,
      rot: [-0.03, 0.34, 0.22] as const,
    };
    leftThumb = buildGlovedThumb(mats, 0.026, 0.020, 0.0076, PISTOL_THUMB_POSE.c1, PISTOL_THUMB_POSE.c2, 0, 0);
    leftThumb.group.position.set(...PISTOL_THUMB_POSE.pos);
    leftThumb.group.rotation.set(...PISTOL_THUMB_POSE.rot);
    lHandCluster.add(leftThumb.group);
    leftArm.add(lHandCluster);

    const lWristSocket = new THREE.Vector3(0, 0, 0.032).applyQuaternion(lHandCluster.quaternion);
    leftArmIk = buildFpsArmChain(
      leftArm,
      mats,
      lWristSocket,
      new THREE.Vector3(-0.222, -0.142, 0.34),
      new THREE.Vector3(-0.352, -0.075, 0.61),
      true,
      root
    );
  } else if (profile.gripStyle === 'foregrip') {
    // AUG / Vertical Torch-Staff Fist Gold Standard: zero-gap 4-finger clinch + thumb locked inside lHandCluster
    const lHandCluster = new THREE.Group();
    lHandCluster.rotation.set(0.14, 0.22, 0.14);
    buildTacticalPalmBase(lHandCluster, mats, 1, 0.98, 0.96, 0.98);

    const lKnuckle = buildContouredKnuckleShell(mats, 0.05, 0.023);
    lKnuckle.scale.x = -1;
    lKnuckle.position.set(-0.0175, 0, -0.011);
    lHandCluster.add(lKnuckle);

    for (let i = 0; i < 4; i++) {
      const scale = i === 3 ? 0.84 : i === 2 ? 0.95 : 1;
      const f = buildGlovedDigit(
        mats,
        0.026 * scale,
        0.02 * scale,
        0.014 * scale,
        0.0077,
        -0.42,
        -1.3,
        -1.04,
        0.18,
        Math.PI / 2
      );
      f.group.position.set(0.006, 0.0175 - i * 0.0122, -0.020 + i * 0.0014);
      lHandCluster.add(f.group);
      leftFingers.push(f);
    }

    leftThumb = buildGlovedThumb(mats, 0.026, 0.021, 0.0086, -0.24, -0.82, 0, 0);
    leftThumb.group.position.set(0.008, 0.023, -0.007);
    leftThumb.group.rotation.set(0.34, -0.22, Math.PI * 0.44);
    lHandCluster.add(leftThumb.group);
    leftArm.add(lHandCluster);

    const lWristSocket = new THREE.Vector3(0, 0, 0.032).applyQuaternion(lHandCluster.quaternion);
    leftArmIk = buildFpsArmChain(
      leftArm,
      mats,
      lWristSocket,
      new THREE.Vector3(-0.205, -0.128, 0.315),
      new THREE.Vector3(-0.325, -0.075, 0.56),
      true,
      root
    );
  } else {
    // Approved isolated preview support grip: palm (+X) cradles lower-left of handguard,
    // thumb (+Y) extends along upper-left ridge, fingers wrap cleanly under & around right side.
    const isCradle = profile.gripStyle === 'cradle';
    const lHandCluster = new THREE.Group();

    const wristDir = new THREE.Vector3(-0.62, -0.26, 0.74).normalize();
    const desiredPalmUp = new THREE.Vector3(isCradle ? 0.36 : 0.45, 0.88, 0.14);
    const palmX = desiredPalmUp.clone().addScaledVector(wristDir, -desiredPalmUp.dot(wristDir)).normalize();
    const handY = new THREE.Vector3().crossVectors(wristDir, palmX).normalize();
    const handMat = new THREE.Matrix4().makeBasis(palmX, handY, wristDir);
    lHandCluster.quaternion.setFromRotationMatrix(handMat);

    buildTacticalPalmBase(lHandCluster, mats, 1, 0.96, 1.0, 1.0);

    const lKnuckle = buildContouredKnuckleShell(mats, 0.052, 0.023);
    lKnuckle.scale.x = -1;
    lKnuckle.position.set(-0.0175, 0.001, -0.011);
    lHandCluster.add(lKnuckle);

    const c1 = isCradle ? -0.16 : -0.18;
    const c2 = isCradle ? -0.98 : -1.04;
    const c3 = isCradle ? -0.88 : -0.94;
    for (let i = 0; i < 4; i++) {
      const scale = i === 3 ? 0.82 : i === 2 ? 0.92 : 1;
      const f = buildGlovedDigit(
        mats,
        (isCradle ? 0.03 : 0.029) * scale,
        0.02 * scale,
        0.014 * scale,
        0.0075,
        c1 - i * 0.02 + gripOff.leftCurl1Delta,
        c2 - i * 0.015 + gripOff.leftCurl2Delta,
        c3,
        0.22,
        Math.PI / 2
      );
      f.group.position.set(0.007 + gripOff.leftFingerX, 0.017 - i * 0.0122, -0.021 + i * 0.0018);
      lHandCluster.add(f.group);
      leftFingers.push(f);
    }

    const isSniper = cfg.category === 'sniper';
    const isSmg = cfg.category === 'smg';
    const isNegev = cfg.key === 'negev';
    // Dedicated SMG thumb pose (MP5 NAVY / UMP45 / P90): tucks inward & flat along handguard
    const SMG_THUMB_POSE = {
      c1: -0.14,
      c2: -0.34,
      pos: [0.007, 0.0235, -0.008] as const,
      rot: [0.38, 0.22, 0.24] as const,
    };
    // Unified tucked forend thumb pose for remaining rifles (FAMAS, GALIL, M4A1, AK-47, SG 552) & shotguns (M3, XM1014)
    const FOREND_THUMB_POSE = {
      c1: -0.14,
      c2: -0.34,
      pos: [0.007, 0.0235, -0.008] as const,
      rot: [0.38, 0.22, 0.24] as const,
    };

    leftThumb = buildGlovedThumb(
      mats,
      0.0265,
      0.0205,
      0.0084,
      isSniper ? -0.18 : isSmg ? SMG_THUMB_POSE.c1 : isNegev ? (isCradle ? -0.06 : -0.04) : FOREND_THUMB_POSE.c1,
      isSniper ? -0.46 : isSmg ? SMG_THUMB_POSE.c2 : isNegev ? (isCradle ? -0.18 : -0.14) : FOREND_THUMB_POSE.c2,
      0,
      0
    );
    if (isSniper) {
      leftThumb.group.position.set(0.007, 0.023, -0.008);
      leftThumb.group.rotation.set(0.36, 0.28, 0.22);
    } else if (isSmg) {
      leftThumb.group.position.set(...SMG_THUMB_POSE.pos);
      leftThumb.group.rotation.set(...SMG_THUMB_POSE.rot);
    } else if (isNegev) {
      leftThumb.group.position.set(0.008, 0.025, -0.008);
      leftThumb.group.rotation.set(0.58, 0.0, Math.PI * 0.44);
    } else {
      leftThumb.group.position.set(...FOREND_THUMB_POSE.pos);
      leftThumb.group.rotation.set(...FOREND_THUMB_POSE.rot);
    }
    lHandCluster.add(leftThumb.group);
    leftArm.add(lHandCluster);

    // Connect wrist, wrist reveal, cuff, and continuous sleeve collinearly out of +Z into bottom-left elbow
    const lWristSocket = new THREE.Vector3(0, 0, 0.032).applyQuaternion(lHandCluster.quaternion);
    const lElbowPos = new THREE.Vector3(-0.175, -0.118, 0.25);
    const lShoulderPos = new THREE.Vector3(-0.305, -0.075, 0.5);

    leftArmIk = buildFpsArmChain(leftArm, mats, lWristSocket, lElbowPos, lShoulderPos, true, root);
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

  const applyAnim: FirstPersonArmsRig['applyAnim'] = ({ reload, draw, inspect, kick, sprint, slash = 0, slashHeavy = false }) => {
    rightArm.position.copy(restRightPos);
    rightArm.rotation.copy(restRightRot);
    leftArm.position.copy(restLeftPos);
    leftArm.rotation.copy(restLeftRot);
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
    void rightGripFingers;

    // Knife slash / heavy stab choreography (slash runs 0 -> 1)
    if (slash > 0.001) {
      const sl = Math.max(0, Math.min(1, slash));
      if (slashHeavy) {
        // Heavy thrust: quick windup back (0..0.26), lunge forward (0.26..0.64), return (0.64..1)
        if (sl < 0.26) {
          const u = Math.sin((sl / 0.26) * Math.PI * 0.5);
          rightArm.position.z += 0.065 * u;
          rightArm.position.x += 0.035 * u;
          rightArm.rotation.x += 0.14 * u;
          leftArm.position.x -= 0.025 * u;
        } else if (sl < 0.64) {
          const u = Math.sin(((sl - 0.26) / 0.38) * Math.PI);
          rightArm.position.z -= 0.135 * u;
          rightArm.position.x -= 0.055 * u;
          rightArm.position.y += 0.028 * u;
          rightArm.rotation.x -= 0.18 * u;
          rightArm.rotation.z += 0.24 * u;
          leftArm.position.z += 0.035 * u;
          leftArm.rotation.x += 0.12 * u;
        } else {
          const u = 1 - (sl - 0.64) / 0.36;
          rightArm.position.z += 0.01 * u;
        }
      } else {
        // Quick diagonal slash: windup right (0..0.2), sweep across center-left (0.2..0.68), recover
        if (sl < 0.2) {
          const u = sl / 0.2;
          rightArm.position.x += 0.045 * u;
          rightArm.position.y += 0.03 * u;
          rightArm.rotation.z -= 0.28 * u;
        } else if (sl < 0.68) {
          const u = Math.sin(((sl - 0.2) / 0.48) * Math.PI);
          rightArm.position.x -= 0.125 * u;
          rightArm.position.y -= 0.025 * u;
          rightArm.position.z -= 0.085 * u;
          rightArm.rotation.y += 0.58 * u;
          rightArm.rotation.z += 0.48 * u;
          leftArm.position.x -= 0.04 * u;
          leftArm.position.z += 0.03 * u;
        }
      }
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
      rightArm.rotation.x += 0.07 * cantEnv;
      rightArm.rotation.y += 0.05 * cantEnv;
      rightArm.rotation.z += 0.18 * cantEnv;

      if (r < 0.34) {
        const t = r / 0.34;
        if (t < 0.35) {
          // Reach from forend to magwell
          const u = Math.sin((t / 0.35) * Math.PI * 0.5);
          leftArm.position.lerpVectors(restLeftPos, magTargetPos, u);
          leftArm.rotation.set(
            THREE.MathUtils.lerp(restLeftRot.x, 0.22, u),
            THREE.MathUtils.lerp(restLeftRot.y, -0.25, u),
            THREE.MathUtils.lerp(restLeftRot.z, -0.38, u)
          );
        } else {
          // Pull spent mag out & down toward pouch
          const u = (t - 0.35) / 0.65;
          const ease = u * u * (3 - 2 * u);
          leftArm.position.lerpVectors(magTargetPos, pouchPos, ease);
          leftArm.rotation.set(
            THREE.MathUtils.lerp(0.22, 0.1, ease),
            THREE.MathUtils.lerp(-0.25, -0.22, ease),
            THREE.MathUtils.lerp(-0.38, -0.42, ease)
          );
          magProp.visible = u < 0.85;
          magProp.position.y = -0.016 - u * 0.03;
        }
      } else if (r < 0.48) {
        // Fetch fresh magazine from pouch
        const u = (r - 0.34) / 0.14;
        leftArm.position.copy(pouchPos);
        leftArm.position.y -= Math.sin(u * Math.PI) * 0.03;
        leftArm.rotation.set(0.1, -0.22, -0.42);
        magProp.visible = u > 0.35;
      } else if (r < 0.72) {
        // Insert fresh mag up into magwell & seat with crisp upward bump
        const u = (r - 0.48) / 0.24;
        if (u < 0.68) {
          const ins = u / 0.68;
          const ease = 1 - Math.pow(1 - ins, 2);
          leftArm.position.lerpVectors(pouchPos, magTargetPos, ease);
          leftArm.rotation.set(
            THREE.MathUtils.lerp(0.1, 0.2, ease),
            THREE.MathUtils.lerp(-0.22, -0.22, ease),
            THREE.MathUtils.lerp(-0.42, -0.34, ease)
          );
          magProp.visible = ins < 0.92;
        } else {
          // Mag tap / lock bump + prepare reach toward charging handle
          const tap = Math.sin(((u - 0.68) / 0.32) * Math.PI);
          leftArm.position.copy(magTargetPos);
          leftArm.position.y += 0.014 * tap;
          leftArm.rotation.set(0.2, -0.22, -0.34);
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
            THREE.MathUtils.lerp(0.2, -0.2, reach),
            THREE.MathUtils.lerp(-0.22, -0.24, reach),
            THREE.MathUtils.lerp(-0.34, -0.32, reach)
          );
        } else if (u < 0.68) {
          const pull = Math.sin(((u - 0.28) / 0.4) * Math.PI);
          leftArm.position.copy(boltTargetPos);
          leftArm.position.z += 0.068 * pull;
          leftArm.rotation.set(-0.2, -0.24, -0.32 + 0.14 * pull);
          rightArm.position.z += 0.016 * pull;
          rightArm.rotation.x += 0.045 * pull;
        } else {
          const ret = (u - 0.68) / 0.32;
          const ease = ret * ret * (3 - 2 * ret);
          leftArm.position.lerpVectors(boltTargetPos, restLeftPos, ease);
          leftArm.rotation.set(
            THREE.MathUtils.lerp(-0.2, restLeftRot.x, ease),
            THREE.MathUtils.lerp(-0.24, restLeftRot.y, ease),
            THREE.MathUtils.lerp(-0.32, restLeftRot.z, ease)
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

  return {
    root,
    rightArm,
    leftArm,
    restRightPos,
    restLeftPos,
    applyAnim,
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
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x353b42, roughness: 0.34, metalness: 0.86, envMapIntensity: 0.95 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4aa42, roughness: 0.28, metalness: 0.9, envMapIntensity: 1.0 });
  const pinGroup = new THREE.Group();
  let flameTip: THREE.Mesh | undefined;

  if (type === 'he') {
    const oliveMat = new THREE.MeshStandardMaterial({ color: 0x3f542c, roughness: 0.54, metalness: 0.26, envMapIntensity: 0.6 });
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
    const canMat = new THREE.MeshStandardMaterial({ color: 0xc2c8d0, roughness: 0.34, metalness: 0.78, envMapIntensity: 0.95 });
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
    const canMat = new THREE.MeshStandardMaterial({ color: 0x4b565e, roughness: 0.46, metalness: 0.42, envMapIntensity: 0.72 });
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
      roughness: 0.16,
      metalness: 0.12,
      transparent: true,
      opacity: 0.88,
      envMapIntensity: 1.1,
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
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.42, metalness: 0.72 });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.7, metalness: 0.14 });
  const isPistol = cfg.category === 'pistol';
  const bodyH = isPistol ? 0.042 : 0.068;
  const bodyW = isPistol ? 0.028 : 0.048;
  const bodyL = isPistol ? targetLen * 0.85 : targetLen * 0.56;

  const receiver = new THREE.Mesh(createRoundedBox(bodyW, bodyH, bodyL, 0.005, 1), bodyMat);
  receiver.position.set(0, 0.015, isPistol ? 0.02 : 0.04);
  g.add(receiver);

  const grip = new THREE.Mesh(createRoundedBox(bodyW * 0.82, 0.088, 0.036, 0.005, 1), gripMat);
  grip.position.set(0, -0.046, isPistol ? -0.035 : -0.065);
  grip.rotation.x = -0.26;
  g.add(grip);

  if (!isPistol) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.011, targetLen * 0.42, 10), bodyMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.022, targetLen * 0.34);
    g.add(barrel);

    const stock = new THREE.Mesh(createRoundedBox(0.03, 0.075, targetLen * 0.24, 0.004, 1), gripMat);
    stock.position.set(0, -0.004, -targetLen * 0.28);
    g.add(stock);
  }

  calibrateGunMaterials(g);
  return g;
}

export async function loadWaveAssets(
  onProgress?: (pct: number, label: string) => void
): Promise<LoadedWaveAssets> {
  const base = '/assets/strike';
  const fbxNames = Array.from(
    new Set(WEAPON_CONFIGS.map((w) => w.fbxFile).filter((f): f is string => Boolean(f)))
  );

  onProgress?.(10, 'Загрузка скелетов и текстур арены Dust 2...');
  const dtexImages: Record<string, HTMLImageElement> = {};
  const [metaR, metaSA] = await Promise.all([
    fetchJson<SoldierMeta>(`${base}/soldiers/metaR.json`),
    fetchJson<SoldierMeta>(`${base}/soldiers/metaSA.json`),
    runPool(ARENA_DTEX_KEYS, 4, async (k) => {
      const img = await loadImageOptional(`${base}/dtex/${k}.jpg`);
      if (img) dtexImages[k] = img;
    }),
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
        model = fitWeapon(parsed, targetLen);
        calibrateGunMaterials(model);
      } catch (err) {
        console.warn(`[wave] Failed parsing FBX for ${cfg.key}, using procedural fallback:`, err);
        model = cfg.key === 'negev' ? buildProceduralNegev() : buildProceduralFallbackWeapon(cfg, targetLen);
      }
    } else if (cfg.key === 'knife') {
      model = buildProceduralKnife();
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
