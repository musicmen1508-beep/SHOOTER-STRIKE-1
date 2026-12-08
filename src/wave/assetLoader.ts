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
  'dtex11',
  'dtex12',
  'dtex13',
  'dtex14',
  'dtex15',
  'dtex16',
  'dtex17',
  'dtex18',
  'dtex19',
  'dtex20',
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

async function fetchBin(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch binary: ${url} (${res.status})`);
  return res.arrayBuffer();
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch JSON: ${url} (${res.status})`);
  return res.json() as Promise<T>;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load texture: ${url}`));
    img.src = url;
  });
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
    rightPos: [0.013, -0.038, 0.074],
    rightRot: [-0.02, 0.03, -0.04],
    leftPos: [-0.016, -0.043, 0.071],
    leftRot: [0.06, 0.06, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.02,
    magType: 'pistol',
    magWell: [0.008, -0.092, 0.082],
    boltPos: [-0.01, 0.022, 0.048],
  },
  glock: {
    rightPos: [0.013, -0.038, 0.074],
    rightRot: [-0.02, 0.03, -0.04],
    leftPos: [-0.015, -0.043, 0.071],
    leftRot: [0.06, 0.06, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.02,
    magType: 'pistol',
    magWell: [0.008, -0.092, 0.082],
    boltPos: [-0.01, 0.022, 0.05],
  },
  p228: {
    rightPos: [0.014, -0.039, 0.078],
    rightRot: [-0.02, 0.03, -0.04],
    leftPos: [-0.016, -0.044, 0.074],
    leftRot: [0.06, 0.06, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.02,
    magType: 'pistol',
    magWell: [0.008, -0.092, 0.084],
    boltPos: [-0.01, 0.022, 0.05],
  },
  fiveseven: {
    rightPos: [0.014, -0.038, 0.08],
    rightRot: [-0.02, 0.03, -0.04],
    leftPos: [-0.016, -0.043, 0.076],
    leftRot: [0.06, 0.06, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.02,
    magType: 'pistol',
    magWell: [0.008, -0.092, 0.086],
    boltPos: [-0.01, 0.022, 0.052],
  },
  deagle: {
    rightPos: [0.015, -0.039, 0.09],
    rightRot: [-0.02, 0.03, -0.04],
    leftPos: [-0.018, -0.045, 0.085],
    leftRot: [0.06, 0.06, 0.04],
    gripStyle: 'pistol',
    gripWidth: 0.023,
    magType: 'pistol',
    magWell: [0.009, -0.094, 0.10],
    boltPos: [-0.012, 0.024, 0.056],
  },
  mp5: {
    rightPos: [0.015, -0.058, 0.145],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.046, -0.116],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
    gripWidth: 0.024,
    magType: 'smg',
    magWell: [-0.004, -0.072, -0.032],
    boltPos: [-0.028, 0.032, -0.105],
  },
  ump: {
    rightPos: [0.015, -0.056, 0.142],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.048, -0.112],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
    gripWidth: 0.025,
    magType: 'smg',
    magWell: [-0.004, -0.078, -0.022],
    boltPos: [-0.028, 0.032, -0.098],
  },
  p90: {
    rightPos: [0.015, -0.045, 0.036],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.056, -0.136],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
    gripWidth: 0.027,
    magType: 'p90_top',
    magWell: [-0.01, 0.044, -0.045],
    boltPos: [-0.026, 0.016, -0.04],
  },
  m3: {
    rightPos: [0.015, -0.038, 0.18],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.054, -0.116],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
    gripWidth: 0.028,
    magType: 'shell',
    magWell: [-0.008, -0.052, 0.02],
    boltPos: [-0.024, 0.016, 0.055],
  },
  shotgun: {
    rightPos: [0.015, -0.038, 0.168],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.054, -0.126],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
    gripWidth: 0.028,
    magType: 'shell',
    magWell: [-0.008, -0.052, 0.015],
    boltPos: [-0.024, 0.016, 0.045],
  },
  famas: {
    rightPos: [0.015, -0.054, 0.136],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.048, -0.106],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
    gripWidth: 0.025,
    magType: 'stanag',
    magWell: [-0.004, -0.078, 0.235],
    boltPos: [-0.022, 0.052, 0.02],
  },
  galil: {
    rightPos: [0.015, -0.05, 0.156],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.048, -0.11],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
    gripWidth: 0.025,
    magType: 'curved_ak',
    magWell: [-0.004, -0.088, 0.04],
    boltPos: [-0.026, 0.024, 0.06],
  },
  m4: {
    rightPos: [0.015, -0.054, 0.136],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.048, -0.114],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
    gripWidth: 0.024,
    magType: 'stanag',
    magWell: [-0.004, -0.085, 0.022],
    boltPos: [-0.02, 0.036, 0.105],
  },
  rifle: {
    rightPos: [0.015, -0.058, 0.192],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.049, -0.118],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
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
    rightPos: [0.015, -0.058, 0.12],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.052, -0.12],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
    gripWidth: 0.024,
    magType: 'stanag',
    magWell: [-0.004, -0.086, 0.04],
    boltPos: [-0.026, 0.028, 0.03],
  },
  scout: {
    rightPos: [0.016, -0.04, 0.194],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.056, -0.076],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
    gripWidth: 0.029,
    magType: 'sniper',
    magWell: [-0.004, -0.072, 0.11],
    boltPos: [-0.022, 0.036, 0.17],
  },
  sniper: {
    rightPos: [0.017, -0.042, 0.196],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.058, -0.086],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
    gripWidth: 0.03,
    magType: 'sniper',
    magWell: [-0.004, -0.075, 0.11],
    boltPos: [-0.022, 0.036, 0.175],
  },
  g3sg1: {
    rightPos: [0.016, -0.046, 0.186],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.056, -0.098],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
    gripWidth: 0.028,
    magType: 'sniper',
    magWell: [-0.004, -0.082, 0.095],
    boltPos: [-0.024, 0.034, -0.02],
  },
  negev: {
    rightPos: [0.016, -0.06, 0.084],
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: [-0.022, -0.056, -0.228],
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: 'foregrip',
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

function makeSleeveTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = 256;
  b.height = 256;
  const btx = b.getContext('2d')!;

  const r = document.createElement('canvas');
  r.width = 256;
  r.height = 256;
  const rtx = r.getContext('2d')!;

  // Tactical Cryzen/CS softshell slate-olive camo undertone
  ctx.fillStyle = '#2d3742';
  ctx.fillRect(0, 0, 256, 256);
  btx.fillStyle = '#808080';
  btx.fillRect(0, 0, 256, 256);
  rtx.fillStyle = '#d4d4d4';
  rtx.fillRect(0, 0, 256, 256);

  // Subtle tactical blotches
  const patches: Array<[number, number, number, number, string]> = [
    [20, 30, 96, 62, 'rgba(34, 44, 52, 0.45)'],
    [130, 80, 110, 74, 'rgba(56, 66, 76, 0.35)'],
    [40, 160, 120, 68, 'rgba(28, 35, 43, 0.48)'],
    [155, 195, 86, 52, 'rgba(58, 69, 77, 0.32)'],
  ];
  for (const [px, py, pw, ph, col] of patches) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.ellipse(px + pw * 0.5, py + ph * 0.5, pw * 0.5, ph * 0.5, 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ripstop grid weave
  for (let i = 0; i < 256; i += 8) {
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();

    btx.strokeStyle = 'rgba(230,230,230,0.22)';
    btx.beginPath();
    btx.moveTo(i, 0);
    btx.lineTo(i, 256);
    btx.stroke();
    btx.beginPath();
    btx.moveTo(0, i);
    btx.lineTo(256, i);
    btx.stroke();
  }

  // Diagonal cloth fold ripples along sleeve
  for (let i = 0; i < 8; i++) {
    const y0 = i * 32 + 10;
    const gFold = ctx.createLinearGradient(0, y0 - 12, 0, y0 + 12);
    gFold.addColorStop(0, 'rgba(0,0,0,0)');
    gFold.addColorStop(0.45, 'rgba(0,0,0,0.22)');
    gFold.addColorStop(0.7, 'rgba(255,255,255,0.08)');
    gFold.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gFold;
    ctx.fillRect(0, y0 - 12, 256, 24);

    const bFold = btx.createLinearGradient(0, y0 - 12, 0, y0 + 12);
    bFold.addColorStop(0, 'rgba(128,128,128,0)');
    bFold.addColorStop(0.45, 'rgba(40,40,40,0.65)');
    bFold.addColorStop(0.7, 'rgba(215,215,215,0.55)');
    bFold.addColorStop(1, 'rgba(128,128,128,0)');
    btx.fillStyle = bFold;
    btx.fillRect(0, y0 - 12, 256, 24);
  }

  // Double-stitched seam along sleeve inner/outer edge
  for (const sx of [16, 240]) {
    ctx.fillStyle = 'rgba(12, 16, 20, 0.55)';
    ctx.fillRect(sx - 2, 0, 4, 256);
    btx.fillStyle = '#303030';
    btx.fillRect(sx - 2, 0, 4, 256);
    ctx.strokeStyle = 'rgba(195, 205, 215, 0.25)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(sx + 4, 0);
    ctx.lineTo(sx + 4, 256);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1.5, 2);
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1.5, 2);

  const roughnessMap = new THREE.CanvasTexture(r);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1.5, 2);

  return { map, bumpMap, roughnessMap };
}

function makeGloveLeatherTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = 256;
  b.height = 256;
  const btx = b.getContext('2d')!;

  ctx.fillStyle = '#22272f';
  ctx.fillRect(0, 0, 256, 256);
  btx.fillStyle = '#868686';
  btx.fillRect(0, 0, 256, 256);

  // Fine tactical goatskin pebble grain + micro-perforation
  for (let y = 2; y < 256; y += 6) {
    for (let x = 2 + ((y / 6) & 1) * 3; x < 256; x += 6) {
      ctx.fillStyle = 'rgba(8,10,14,0.36)';
      ctx.fillRect(x, y, 2, 2);
      ctx.fillStyle = 'rgba(180,192,208,0.06)';
      ctx.fillRect(x + 2, y + 1, 1, 1);
      btx.fillStyle = '#383838';
      btx.fillRect(x, y, 2, 2);
      btx.fillStyle = '#bababa';
      btx.fillRect(x + 2, y + 1, 1, 1);
    }
  }
  // Subtle Kevlar weave accent bands & reinforced double stitch borders
  ctx.strokeStyle = 'rgba(210, 220, 232, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(8, 8, 240, 240);
  ctx.beginPath();
  ctx.moveTo(8, 128);
  ctx.lineTo(248, 128);
  ctx.stroke();
  ctx.setLineDash([]);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);
  return { map, bumpMap };
}

function makeCarbonKnuckleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#242931';
  ctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 4) {
    for (let x = 0; x < 64; x += 4) {
      const alt = ((x / 4 + y / 4) & 1) === 0;
      ctx.fillStyle = alt ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.28)';
      ctx.fillRect(x, y, 4, 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getFpsArmMaterials(): FpsArmMaterialSet {
  if (cachedFpsArmMats) return cachedFpsArmMats;

  const skinTex = makeSkinTextures();
  const sleeveTex = makeSleeveTextures();
  const gloveTex = makeGloveLeatherTextures();
  const carbonTex = makeCarbonKnuckleTexture();

  cachedFpsArmMats = {
    sleeveMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: sleeveTex.map,
      bumpMap: sleeveTex.bumpMap,
      bumpScale: 0.011,
      roughnessMap: sleeveTex.roughnessMap,
      roughness: 0.84,
      metalness: 0.04,
      envMapIntensity: 0.34,
    }),
    cuffMat: new THREE.MeshStandardMaterial({
      color: 0x1e252e,
      bumpMap: sleeveTex.bumpMap,
      bumpScale: 0.009,
      roughness: 0.74,
      metalness: 0.08,
      envMapIntensity: 0.38,
    }),
    gloveLeather: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: gloveTex.map,
      bumpMap: gloveTex.bumpMap,
      bumpScale: 0.006,
      roughness: 0.48,
      metalness: 0.14,
      envMapIntensity: 0.56,
    }),
    gloveFingerFabric: new THREE.MeshStandardMaterial({
      color: 0x2c323c,
      bumpMap: sleeveTex.bumpMap,
      bumpScale: 0.0055,
      roughness: 0.68,
      metalness: 0.06,
      envMapIntensity: 0.42,
    }),
    gloveRubberPad: new THREE.MeshStandardMaterial({
      color: 0x171a1f,
      roughness: 0.76,
      metalness: 0.08,
      envMapIntensity: 0.36,
    }),
    palmGripMat: new THREE.MeshStandardMaterial({
      color: 0x38342e,
      bumpMap: gloveTex.bumpMap,
      bumpScale: 0.0045,
      roughness: 0.82,
      metalness: 0.03,
      envMapIntensity: 0.28,
    }),
    armorPlate: new THREE.MeshStandardMaterial({
      color: 0x4b5461,
      map: carbonTex,
      roughness: 0.28,
      metalness: 0.42,
      envMapIntensity: 0.82,
    }),
    skinMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: skinTex.map,
      bumpMap: skinTex.bumpMap,
      bumpScale: 0.0038,
      roughness: 0.45,
      metalness: 0.02,
      envMapIntensity: 0.46,
    }),
    skinShadeMat: new THREE.MeshStandardMaterial({
      color: 0xdcb092,
      map: skinTex.map,
      bumpMap: skinTex.bumpMap,
      bumpScale: 0.004,
      roughness: 0.52,
      metalness: 0.02,
      envMapIntensity: 0.36,
    }),
    watchMetal: new THREE.MeshStandardMaterial({
      color: 0x1c2026,
      roughness: 0.28,
      metalness: 0.85,
      envMapIntensity: 0.9,
    }),
    watchStrapMat: new THREE.MeshStandardMaterial({
      color: 0x252b30,
      bumpMap: sleeveTex.bumpMap,
      bumpScale: 0.006,
      roughness: 0.76,
      metalness: 0.08,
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
 * Builds a closed 3-phalanx tactical combat glove digit extending along local -Z:
 * uses anatomically sculpted D-profile phalanges (joint condyles, mid-shaft waists, flatter grip underside)
 * with dorsal rubber impact ribs and palmar suede grip pads. Negative rotation.x flexes toward palm (-Y).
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

  // MCP base knuckle cushion
  const mcpDome = new THREE.Mesh(new THREE.SphereGeometry(rad * 1.18, 10, 8), mats.gloveLeather);
  mcpDome.scale.set(1.08, 0.96, 1.08);
  fg.add(mcpDome);

  const p1 = new THREE.Group();
  p1.rotation.x = c1;

  // Proximal phalanx (D-profile anatomical sculpt + dorsal rib + palmar suede strip)
  const seg1 = new THREE.Mesh(getFpsPhalanxGeo(l1, rad * 1.04, false), mats.gloveLeather);
  p1.add(seg1);

  const pad1 = new THREE.Mesh(createRoundedBox(rad * 1.32, rad * 0.32, l1 * 0.66, rad * 0.12, 1), mats.gloveRubberPad);
  pad1.position.set(0, rad * 0.88, -l1 * 0.5);
  p1.add(pad1);

  const grip1 = new THREE.Mesh(createRoundedBox(rad * 1.32, rad * 0.22, l1 * 0.72, rad * 0.08, 1), mats.palmGripMat);
  grip1.position.set(0, -rad * 0.72, -l1 * 0.5);
  p1.add(grip1);

  // PIP accordion flex knuckle & middle phalanx
  const p2 = new THREE.Group();
  p2.position.set(0, 0, -l1);
  p2.rotation.x = c2;

  const j2 = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.98, 9, 7), mats.gloveFingerFabric);
  j2.scale.set(1.08, 0.90, 1.04);
  p2.add(j2);

  for (const ribZ of [-0.0022, 0.0022]) {
    const flexRib = new THREE.Mesh(new THREE.TorusGeometry(rad * 0.94, rad * 0.15, 6, 10), mats.gloveRubberPad);
    flexRib.position.set(0, rad * 0.1, ribZ);
    p2.add(flexRib);
  }

  const seg2 = new THREE.Mesh(getFpsPhalanxGeo(l2, rad * 0.92, false), mats.gloveFingerFabric);
  p2.add(seg2);

  const pad2 = new THREE.Mesh(createRoundedBox(rad * 1.2, rad * 0.30, l2 * 0.66, rad * 0.11, 1), mats.gloveRubberPad);
  pad2.position.set(0, rad * 0.80, -l2 * 0.5);
  p2.add(pad2);

  const grip2 = new THREE.Mesh(createRoundedBox(rad * 1.18, rad * 0.20, l2 * 0.72, rad * 0.08, 1), mats.palmGripMat);
  grip2.position.set(0, -rad * 0.66, -l2 * 0.5);
  p2.add(grip2);

  // DIP crease + anatomically tapered closed leather distal phalanx with tactile pulp pad
  const p3 = new THREE.Group();
  p3.position.set(0, 0, -l2);
  p3.rotation.x = c3;

  const j3 = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.85, 8, 6), mats.gloveFingerFabric);
  j3.scale.set(1.06, 0.88, 1.0);
  p3.add(j3);

  const seg3 = new THREE.Mesh(getFpsPhalanxGeo(l3, rad * 0.82, true), mats.gloveLeather);
  p3.add(seg3);

  const tipPad = new THREE.Mesh(createRoundedBox(rad * 1.12, rad * 0.22, l3 * 0.76, rad * 0.09, 1), mats.palmGripMat);
  tipPad.position.set(0, -rad * 0.56, -l3 * 0.52);
  p3.add(tipPad);

  p2.add(p3);
  p1.add(p2);
  fg.add(p1);

  return { group: fg, p1, p2, p3, restC1: c1, restC2: c2, restC3: c3 };
}

/** Builds a closed armored tactical glove thumb with sculpted D-profile phalanges extending along local -Z */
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

  const base = new THREE.Mesh(new THREE.SphereGeometry(rad * 1.24, 10, 8), mats.gloveLeather);
  base.scale.set(1.12, 0.94, 1.18);
  p1.add(base);

  const seg1 = new THREE.Mesh(getFpsPhalanxGeo(l1, rad * 1.06, false), mats.gloveLeather);
  p1.add(seg1);

  const pad1 = new THREE.Mesh(createRoundedBox(rad * 1.32, rad * 0.32, l1 * 0.66, rad * 0.12, 1), mats.gloveRubberPad);
  pad1.position.set(0, rad * 0.88, -l1 * 0.5);
  p1.add(pad1);

  const p2 = new THREE.Group();
  p2.position.set(0, 0, -l1);
  p2.rotation.x = c2;

  const j2 = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.96, 9, 7), mats.gloveFingerFabric);
  j2.scale.set(1.08, 0.90, 1.02);
  p2.add(j2);

  const seg2 = new THREE.Mesh(getFpsPhalanxGeo(l2, rad * 0.92, true), mats.gloveLeather);
  p2.add(seg2);

  const tipPad = new THREE.Mesh(createRoundedBox(rad * 1.20, rad * 0.24, l2 * 0.78, rad * 0.09, 1), mats.palmGripMat);
  tipPad.position.set(0, -rad * 0.58, -l2 * 0.52);
  p2.add(tipPad);

  p1.add(p2);
  fg.add(p1);

  return { group: fg, p1, p2, p3: p2, restC1: c1, restC2: c2, restC3: c2 };
}

/**
 * Builds an anatomical 4-pod contoured carbon-kevlar knuckle armor shell following
 * the natural diagonal metacarpal arch (index -> proudest middle -> ring -> pinky stepped back).
 */
function buildContouredKnuckleShell(mats: FpsArmMaterialSet, spanY = 0.056, depthZ = 0.024): THREE.Group {
  const g = new THREE.Group();
  const basePlate = new THREE.Mesh(createRoundedBox(0.011, spanY, depthZ, 0.0045, 2), mats.gloveRubberPad);
  basePlate.rotation.x = 0.12;
  g.add(basePlate);

  const podOffsets = [
    { y: spanY * 0.36, z: -0.0045, x: 0.0036, r: 0.0085 },
    { y: spanY * 0.12, z: -0.0055, x: 0.0056, r: 0.0091 },
    { y: -spanY * 0.12, z: -0.001, x: 0.0042, r: 0.0082 },
    { y: -spanY * 0.36, z: 0.0045, x: 0.0024, r: 0.0074 },
  ];
  for (const pod of podOffsets) {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(pod.r, 10, 8), mats.armorPlate);
    dome.scale.set(0.86, 1.08, 1.24);
    dome.position.set(pod.x, pod.y, pod.z);
    g.add(dome);
  }

  const ridgeBar = new THREE.Mesh(createRoundedBox(0.007, spanY * 0.88, depthZ * 0.50, 0.003, 1), mats.armorPlate);
  ridgeBar.rotation.x = 0.12;
  ridgeBar.position.set(0.0042, 0, -0.001);
  g.add(ridgeBar);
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
    // Palmar hollow concavity across mid-palm, dorsal metacarpal tendon ridges on back of hand
    const palmCup = isPalmSide
      ? -Math.exp(-Math.pow((t - 0.56) / 0.28, 2)) * (1 - Math.min(1, sy * sy * 1.1)) * 0.0044
      : 0;
    const dorsalTendons = !isPalmSide
      ? Math.pow(Math.abs(Math.cos(sy * Math.PI * 2.2)), 4) * Math.sin(t * Math.PI) * 0.0018
      : 0;
    // Slight diagonal metacarpal drop toward pinky at distal knuckle border
    vz += -0.0075 * sy * Math.pow(t, 1.4) * scaleZ;

    pos.setXYZ(
      i,
      cx * rx + palmInSign * (palmCup - dorsalTendons),
      sy * ry,
      vz
    );
  }
  geo.computeVertexNormals();
  fpsPalmGeoCache.set(key, geo);
  return geo;
}

/**
 * Builds an anatomically contoured gloved palm with:
 * - concave palmar hollow, diagonal index-to-pinky knuckle arch, dorsal extensor ridges
 * - sculpted thenar & hypothenar muscle heels
 * - 1st dorsal interosseous thumb-index muscle web eliminating the grip gap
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

  // Textured suede anti-slip palm pad contoured slightly inward
  const suede = new THREE.Mesh(
    createRoundedBox(0.010 * scaleX, 0.048 * scaleY, 0.052 * scaleZ, 0.004, 1),
    mats.palmGripMat
  );
  suede.position.set(palmInSign * 0.0125 * scaleX, -0.002, 0.010);
  parent.add(suede);

  // Thenar (thumb muscle ball) & hypothenar (outer palm heel) cushions
  const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.020, 10, 8), mats.palmGripMat);
  thenar.scale.set(0.76 * scaleX, 0.94 * scaleY, 1.32 * scaleZ);
  thenar.position.set(palmInSign * 0.0115 * scaleX, 0.013 * scaleY, 0.006);
  parent.add(thenar);

  const hypothenar = new THREE.Mesh(new THREE.SphereGeometry(0.0165, 10, 8), mats.palmGripMat);
  hypothenar.scale.set(0.74 * scaleX, 0.88 * scaleY, 1.34 * scaleZ);
  hypothenar.position.set(palmInSign * 0.0105 * scaleX, -0.019 * scaleY, 0.016);
  parent.add(hypothenar);

  // First dorsal interosseous muscle web bridging thumb saddle and index metacarpal
  const thumbWeb = new THREE.Mesh(new THREE.SphereGeometry(0.0155, 10, 8), mats.gloveLeather);
  thumbWeb.scale.set(0.84 * scaleX, 0.88 * scaleY, 1.36 * scaleZ);
  thumbWeb.position.set(palmInSign * 0.003 * scaleX, 0.0235 * scaleY, -0.004 * scaleZ);
  thumbWeb.rotation.set(0.28, 0, -palmInSign * 0.24);
  parent.add(thumbWeb);

  // Dorsal stretch-Cordura panel & stitched knuckle gusset over back of metacarpals
  const dorsalPanel = new THREE.Mesh(
    createRoundedBox(0.009 * scaleX, 0.045 * scaleY, 0.038 * scaleZ, 0.0035, 1),
    mats.gloveFingerFabric
  );
  dorsalPanel.position.set(-palmInSign * 0.014 * scaleX, 0, 0.014);
  parent.add(dorsalPanel);
}

/** Aligns a Y-centered limb geometry (-len/2 at `from`, +len/2 at `to`) seamlessly between two joints. */
function alignFpsLimb(mesh: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const len = dir.length();
  if (len < 0.001) return;
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
}

/**
 * Builds Cryzen/CS2-grade muscular forearm (exposed anatomical wrist/forearm emerging from
 * a double-layered rolled tactical ripstop sleeve cuff) -> sculpted elbow fold -> upper arm & shoulder.
 */
function buildFpsArmChain(
  parent: THREE.Group,
  mats: FpsArmMaterialSet,
  wristPos: THREE.Vector3,
  elbowPos: THREE.Vector3,
  shoulderPos: THREE.Vector3,
  withWatch: boolean
) {
  const forearmLen = wristPos.distanceTo(elbowPos);
  const splitT = 0.43;
  const cuffPos = new THREE.Vector3().lerpVectors(wristPos, elbowPos, splitT);
  const sideSign = withWatch ? 1 : -1;

  // Anatomical wrist skin bridge tucked cleanly inside glove gauntlet collar
  const wristSkin = new THREE.Mesh(new THREE.SphereGeometry(0.0235, 14, 10), mats.skinMat);
  wristSkin.scale.set(1.04, 0.78, 1.08);
  wristSkin.position.copy(wristPos).lerp(elbowPos, 0.045);
  parent.add(wristSkin);

  // Tapered leather tactical glove wrist gauntlet overlapping palm-to-wrist seam smoothly
  const gauntletEnd = new THREE.Vector3().lerpVectors(wristPos, elbowPos, 0.105);
  const gauntlet = new THREE.Mesh(
    createSculptedLimbGeo(
      wristPos.distanceTo(gauntletEnd) + 0.022,
      (t) => ({
        rx: 0.031 - t * 0.0022 + Math.sin(t * Math.PI) * 0.0026,
        rz: 0.0258 - t * 0.0018 + Math.sin(t * Math.PI) * 0.0022,
        tendonRelief: 0.16,
      }),
      20,
      6
    ),
    mats.gloveLeather
  );
  alignFpsLimb(gauntlet, wristPos.clone().lerp(elbowPos, -0.035), gauntletEnd);
  parent.add(gauntlet);

  // Exposed muscular forearm (radial/ulnar styloid flare, flexor tendon groove & brachioradialis muscle swell)
  const bareStart = wristPos.clone().lerp(elbowPos, 0.03);
  const bareLen = bareStart.distanceTo(cuffPos) + 0.016;
  const bareForearm = new THREE.Mesh(
    createSculptedLimbGeo(bareLen, (t) => {
      const swell = Math.sin(Math.min(1, t * 0.94) * Math.PI * 0.72);
      return {
        rx: 0.0295 + 0.0118 * t + 0.0076 * swell,
        rz: 0.0242 + 0.0105 * t + 0.0058 * swell,
        tendonRelief: 0.68 + (1 - t) * 0.78,
        boneCurve: sideSign * 0.003,
        wristBones: 1.0,
      };
    }),
    mats.skinMat
  );
  alignFpsLimb(bareForearm, bareStart, cuffPos);
  parent.add(bareForearm);

  // Contoured glove Velcro wrist strap + dorsal buckle clasp right above hand joint
  const strapStart = new THREE.Vector3().lerpVectors(wristPos, elbowPos, 0.015);
  const strapEnd = new THREE.Vector3().lerpVectors(wristPos, elbowPos, 0.082);
  const strap = new THREE.Mesh(
    createSculptedLimbGeo(strapStart.distanceTo(strapEnd), () => ({ rx: 0.0326, rz: 0.0268, tendonRelief: 0 }), 20, 4),
    mats.armorPlate
  );
  alignFpsLimb(strap, strapStart, strapEnd);
  parent.add(strap);

  const clasp = new THREE.Mesh(createRoundedBox(0.015, 0.024, 0.02, 0.003, 1), mats.watchMetal);
  clasp.position.copy(strapStart).lerp(strapEnd, 0.5).add(new THREE.Vector3(sideSign * -0.022, 0.015, 0));
  clasp.quaternion.copy(strap.quaternion);
  parent.add(clasp);

  // Double-layered rolled-up tactical ripstop sleeve cuff (dark inner fold shadow + sculpted outer fabric roll)
  const innerLipStart = new THREE.Vector3().lerpVectors(wristPos, elbowPos, splitT - 0.02);
  const innerLipEnd = new THREE.Vector3().lerpVectors(wristPos, elbowPos, splitT + 0.036);
  const innerLip = new THREE.Mesh(
    createSculptedLimbGeo(
      innerLipStart.distanceTo(innerLipEnd),
      (t) => ({
        rx: 0.04 + Math.sin(t * Math.PI) * 0.0045,
        rz: 0.0355 + Math.sin(t * Math.PI) * 0.004,
        tendonRelief: 0.16,
      }),
      22,
      6
    ),
    mats.cuffMat
  );
  alignFpsLimb(innerLip, innerLipStart, innerLipEnd);
  parent.add(innerLip);

  const rollStart = new THREE.Vector3().lerpVectors(wristPos, elbowPos, splitT + 0.015);
  const rollEnd = new THREE.Vector3().lerpVectors(wristPos, elbowPos, splitT + 0.115);
  const rolledCuff = new THREE.Mesh(
    createSculptedLimbGeo(
      rollStart.distanceTo(rollEnd),
      (t) => {
        const fold = Math.sin(t * Math.PI);
        const doubleCrease = Math.sin(t * Math.PI * 2.0) * 0.0022;
        return {
          rx: 0.0435 + 0.007 * fold + 0.0022 * t + doubleCrease,
          rz: 0.0392 + 0.0064 * fold + 0.0022 * t + doubleCrease,
          tendonRelief: 0.3,
        };
      },
      22,
      10
    ),
    mats.sleeveMat
  );
  alignFpsLimb(rolledCuff, rollStart, rollEnd);
  parent.add(rolledCuff);

  // Upper tactical sleeve covering proximal forearm up to elbow with natural cloth folds
  const sleeveLen = cuffPos.distanceTo(elbowPos);
  const sleeve = new THREE.Mesh(
    createSculptedLimbGeo(
      sleeveLen,
      (t) => ({
        rx: 0.042 + 0.013 * t + Math.sin(t * Math.PI * 2.5) * 0.0025,
        rz: 0.0385 + 0.012 * t + Math.sin(t * Math.PI * 2.5) * 0.002,
        tendonRelief: 0.24,
      }),
      22,
      12
    ),
    mats.sleeveMat
  );
  alignFpsLimb(sleeve, cuffPos, elbowPos);
  parent.add(sleeve);

  // Velcro sleeve patch + tactical cobalt chevron badge on outer side of rolled forearm sleeve
  const patchCenter = new THREE.Vector3().lerpVectors(wristPos, elbowPos, 0.67);
  const patch = new THREE.Mesh(createRoundedBox(0.013, 0.06, 0.042, 0.003, 1), mats.cuffMat);
  patch.position.copy(patchCenter).add(new THREE.Vector3(withWatch ? -0.043 : 0.043, 0.004, 0));
  patch.quaternion.copy(sleeve.quaternion);
  parent.add(patch);

  const sleeveChevronMat = new THREE.MeshStandardMaterial({
    color: 0x3b82f6,
    roughness: 0.48,
    metalness: 0.1,
  });
  const patchBadge = new THREE.Mesh(createRoundedBox(0.004, 0.044, 0.01, 0.002, 1), sleeveChevronMat);
  patchBadge.position.copy(patchCenter).add(new THREE.Vector3(withWatch ? -0.049 : 0.049, 0.004, 0));
  patchBadge.quaternion.copy(sleeve.quaternion);
  parent.add(patchBadge);

  // Sculpted elbow fold & upper arm sleeve
  const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.049, 14, 10), mats.sleeveMat);
  elbowJoint.scale.set(0.98, 0.96, 1.05);
  elbowJoint.position.copy(elbowPos);
  parent.add(elbowJoint);

  const upperLen = elbowPos.distanceTo(shoulderPos);
  const upperArm = new THREE.Mesh(
    createSculptedLimbGeo(
      upperLen,
      (t) => ({
        rx: 0.048 + 0.015 * t + Math.sin(t * Math.PI) * 0.0045,
        rz: 0.046 + 0.014 * t + Math.sin(t * Math.PI) * 0.0035,
        tendonRelief: 0.16,
      }),
      20,
      8
    ),
    mats.sleeveMat
  );
  alignFpsLimb(upperArm, elbowPos, shoulderPos);
  parent.add(upperArm);

  const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 9), mats.sleeveMat);
  shoulderCap.position.copy(shoulderPos);
  parent.add(shoulderCap);

  // Snug tactical wrist watch + woven nylon band on exposed left wrist
  if (withWatch) {
    const watchPos = new THREE.Vector3().lerpVectors(wristPos, elbowPos, 0.17);
    const bandLen = 0.017;
    const bandEnd = new THREE.Vector3().lerpVectors(wristPos, elbowPos, 0.17 + bandLen / Math.max(0.1, forearmLen));
    const band = new THREE.Mesh(
      createSculptedLimbGeo(bandLen, () => ({ rx: 0.0322, rz: 0.0262, tendonRelief: 0 }), 20, 2),
      mats.watchStrapMat
    );
    alignFpsLimb(band, watchPos, bandEnd);
    parent.add(band);

    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.0155, 0.0165, 0.0085, 16), mats.watchMetal);
    bezel.position.copy(watchPos).add(new THREE.Vector3(-0.011, 0.0225, 0));
    bezel.rotation.set(0.15, 0, 0.42);
    parent.add(bezel);

    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.0118, 0.0118, 0.0094, 16), mats.watchDial);
    dial.position.copy(bezel.position);
    dial.rotation.copy(bezel.rotation);
    parent.add(dial);
  }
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
      : [-0.022, -0.052, Math.min(-0.08, -hold.fz * s)];

  const profile: WeaponGripProfile = WEAPON_GRIP_PROFILES[cfg.key] || {
    rightPos: fallbackRightPos,
    rightRot: [-0.03, 0.03, -0.04],
    leftPos: fallbackLeftPos,
    leftRot: [0.02, 0.04, 0.04],
    gripStyle: cfg.category === 'pistol' ? 'pistol' : 'foregrip',
    gripWidth: 0.026,
    magType: cfg.category === 'pistol' ? 'pistol' : cfg.category === 'smg' ? 'smg' : cfg.category === 'sniper' ? 'sniper' : cfg.category === 'heavy' ? 'drum' : 'stanag',
    magWell: [-0.004, -0.085, 0.04],
    boltPos: [-0.024, 0.028, 0.09],
  };

  // === RIGHT ARM (Zero-Gap Clenched Torch/Combat Fist & Live Trigger Finger) ===
  const rightArm = new THREE.Group();
  const restRightPos = new THREE.Vector3(...profile.rightPos);
  const restRightRot = new THREE.Euler(...(profile.rightRot || [0, 0, 0]));
  rightArm.position.copy(restRightPos);
  rightArm.rotation.copy(restRightRot);

  const rHandCluster = new THREE.Group();
  rHandCluster.rotation.set(0.18, -0.12, -0.14);
  buildTacticalPalmBase(rHandCluster, mats, -1, 1.0, 1.0, 1.0);

  const rKnuckle = buildContouredKnuckleShell(mats, 0.055, 0.024);
  rKnuckle.position.set(0.019, 0.001, -0.014);
  rHandCluster.add(rKnuckle);
  rightArm.add(rHandCluster);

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
      rightArm.add(f.group);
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
    rightArm.add(rIndexFinger.group);

    // Middle, ring, pinky clinch tightly side-by-side with zero air gaps into weapon grip
    const rGripSpecs = [
      { x: 0.012, y: 0.004, z: -0.018, l1: 0.028, l2: 0.021, l3: 0.015, r: 0.0083, c1: -0.44, c2: -1.32, c3: -1.04, yaw: 0.18 },
      { x: 0.0105, y: -0.0085, z: -0.016, l1: 0.026, l2: 0.019, l3: 0.014, r: 0.0079, c1: -0.46, c2: -1.35, c3: -1.06, yaw: 0.20 },
      { x: 0.008, y: -0.021, z: -0.013, l1: 0.022, l2: 0.016, l3: 0.012, r: 0.0073, c1: -0.48, c2: -1.30, c3: -1.00, yaw: 0.22 },
    ];
    for (const sp of rGripSpecs) {
      const f = buildGlovedDigit(mats, sp.l1, sp.l2, sp.l3, sp.r, sp.c1, sp.c2, sp.c3, sp.yaw, -Math.PI / 2 - 0.14);
      f.group.position.set(sp.x, sp.y, sp.z);
      rightArm.add(f.group);
      rightGripFingers.push(f);
    }
  }

  // Right thumb locks the clenched fist closed over index/middle knuckle or tang
  const rThumb =
    profile.gripStyle === 'knife'
      ? buildGlovedThumb(mats, 0.025, 0.021, 0.0088, -0.26, -0.88, 0.32, Math.PI * 0.44)
      : buildGlovedThumb(mats, 0.025, 0.02, 0.0088, -0.22, -0.76, 0.24, Math.PI * 0.42);
  rThumb.group.position.set(profile.gripStyle === 'knife' ? -0.008 : -0.01, 0.021, profile.gripStyle === 'knife' ? -0.008 : -0.002);
  rightArm.add(rThumb.group);

  buildFpsArmChain(
    rightArm,
    mats,
    new THREE.Vector3(0.014, -0.018, 0.05),
    new THREE.Vector3(0.146, -0.132, 0.365),
    new THREE.Vector3(0.282, -0.065, 0.64),
    false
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
  const gw = profile.gripWidth;

  if (profile.gripStyle === 'knife') {
    // Tight torch/combat fist ready on off-hand
    const lHandCluster = new THREE.Group();
    lHandCluster.rotation.set(0.14, 0.26, 0.2);
    buildTacticalPalmBase(lHandCluster, mats, 1, 0.96, 0.94, 0.96);

    const lKnuckle = buildContouredKnuckleShell(mats, 0.05, 0.023);
    lKnuckle.scale.x = -1;
    lKnuckle.position.set(-0.018, 0, -0.012);
    lHandCluster.add(lKnuckle);
    leftArm.add(lHandCluster);

    for (let i = 0; i < 4; i++) {
      const scale = i === 3 ? 0.85 : i === 2 ? 0.95 : 1;
      const f = buildGlovedDigit(
        mats,
        0.026 * scale,
        0.02 * scale,
        0.014 * scale,
        0.0076,
        -0.46 - i * 0.02,
        -1.32 - i * 0.02,
        -1.02,
        -0.2,
        Math.PI / 2 - 0.16
      );
      f.group.position.set(-0.007, 0.0175 - i * 0.0122, -0.018 + i * 0.0012);
      leftArm.add(f.group);
      leftFingers.push(f);
    }

    leftThumb = buildGlovedThumb(mats, 0.025, 0.021, 0.0085, -0.24, -0.84, -0.3, -Math.PI * 0.42);
    leftThumb.group.position.set(0.006, 0.021, -0.007);
    leftArm.add(leftThumb.group);

    buildFpsArmChain(
      leftArm,
      mats,
      new THREE.Vector3(-0.02, -0.012, 0.038),
      new THREE.Vector3(-0.21, -0.145, 0.34),
      new THREE.Vector3(-0.34, -0.075, 0.61),
      true
    );
  } else if (profile.gripStyle === 'pistol') {
    // Flush two-handed thumbs-forward fist lock over right frontstrap with zero inter-finger gaps
    const lHandCluster = new THREE.Group();
    lHandCluster.rotation.set(0.2, 0.4, 0.15);
    buildTacticalPalmBase(lHandCluster, mats, 1, 0.98, 0.94, 0.98);

    const lKnuckle = buildContouredKnuckleShell(mats, 0.05, 0.023);
    lKnuckle.scale.x = -1;
    lKnuckle.position.set(-0.019, 0.0, -0.013);
    lHandCluster.add(lKnuckle);
    leftArm.add(lHandCluster);

    const pistolOverlapSpecs = [
      { y: 0.016, z: -0.023, l1: 0.026, l2: 0.02, l3: 0.014, r: 0.0077, c1: -0.4, c2: -1.18, c3: -0.96 },
      { y: 0.0035, z: -0.024, l1: 0.027, l2: 0.02, l3: 0.014, r: 0.0078, c1: -0.42, c2: -1.22, c3: -0.98 },
      { y: -0.009, z: -0.022, l1: 0.025, l2: 0.019, l3: 0.013, r: 0.0075, c1: -0.42, c2: -1.22, c3: -0.98 },
      { y: -0.0215, z: -0.019, l1: 0.021, l2: 0.016, l3: 0.012, r: 0.007, c1: -0.44, c2: -1.16, c3: -0.92 },
    ];
    for (const sp of pistolOverlapSpecs) {
      const f = buildGlovedDigit(mats, sp.l1, sp.l2, sp.l3, sp.r, sp.c1, sp.c2, sp.c3, -0.16, Math.PI / 2 + 0.06);
      f.group.position.set(-0.005, sp.y, sp.z);
      leftArm.add(f.group);
      leftFingers.push(f);
    }

    leftThumb = buildGlovedThumb(mats, 0.029, 0.023, 0.0086, -0.06, -0.2, -0.1, -Math.PI * 0.42);
    leftThumb.group.position.set(-0.003, 0.025, -0.008);
    leftArm.add(leftThumb.group);

    buildFpsArmChain(
      leftArm,
      mats,
      new THREE.Vector3(-0.018, -0.01, 0.034),
      new THREE.Vector3(-0.222, -0.142, 0.34),
      new THREE.Vector3(-0.352, -0.075, 0.61),
      true
    );
  } else if (profile.gripStyle === 'foregrip') {
    // AUG / Vertical Torch-Staff Fist Gold Standard: zero-gap 4-finger clinch + thumb locked over index phalanx
    const lHandCluster = new THREE.Group();
    lHandCluster.rotation.set(0.14, 0.22, 0.14);
    buildTacticalPalmBase(lHandCluster, mats, 1, 0.98, 0.96, 0.98);

    const lKnuckle = buildContouredKnuckleShell(mats, 0.05, 0.023);
    lKnuckle.scale.x = -1;
    lKnuckle.position.set(-0.019, 0, -0.012);
    lHandCluster.add(lKnuckle);
    leftArm.add(lHandCluster);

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
        -0.18,
        Math.PI / 2 + 0.04
      );
      f.group.position.set(-0.004, 0.0175 - i * 0.0122, -0.019 + i * 0.0014);
      leftArm.add(f.group);
      leftFingers.push(f);
    }

    leftThumb = buildGlovedThumb(mats, 0.026, 0.021, 0.0086, -0.24, -0.82, -0.26, -Math.PI * 0.4);
    leftThumb.group.position.set(0.005, 0.022, -0.006);
    leftArm.add(leftThumb.group);

    buildFpsArmChain(
      leftArm,
      mats,
      new THREE.Vector3(-0.02, -0.012, 0.04),
      new THREE.Vector3(-0.242, -0.165, 0.385),
      new THREE.Vector3(-0.372, -0.075, 0.64),
      true
    );
  } else if (profile.gripStyle === 'cclamp') {
    // SG552 Angled Fist C-Clamp Standard: palm angled naturally in frame, zero-gap wrapped fingers, thumb-over-bore lock
    const lHandCluster = new THREE.Group();
    lHandCluster.position.set(-gw * 0.14, -0.003, 0.005);
    lHandCluster.rotation.set(0.08, 0.16, 0.38 + Math.PI * 0.5);
    buildTacticalPalmBase(lHandCluster, mats, -1, 0.96, 1.06, 1.05);

    const lKnuckle = buildContouredKnuckleShell(mats, 0.052, 0.024);
    lKnuckle.position.set(0.018, 0.002, -0.014);
    lHandCluster.add(lKnuckle);
    leftArm.add(lHandCluster);

    for (let i = 0; i < 4; i++) {
      const scale = i === 3 ? 0.84 : i === 2 ? 0.95 : 1;
      const f = buildGlovedDigit(
        mats,
        0.025 * scale,
        0.02 * scale,
        0.013 * scale,
        0.0077,
        -0.42,
        -1.14,
        -0.92,
        Math.PI / 2 - 0.12,
        Math.PI
      );
      f.group.position.set(gw * 0.44 + 0.003, 0.001 + (i === 1 ? -0.001 : 0), -0.022 + i * 0.013);
      leftArm.add(f.group);
      leftFingers.push(f);
    }

    // Aggressive thumb locked firmly across top rail & index knuckle
    leftThumb = buildGlovedThumb(mats, 0.028, 0.023, 0.0087, -0.14, -0.58, -0.42, -0.24);
    leftThumb.group.position.set(-gw * 0.42 - 0.009, 0.024, -0.01);
    leftArm.add(leftThumb.group);

    buildFpsArmChain(
      leftArm,
      mats,
      new THREE.Vector3(-0.022, -0.012, 0.042),
      new THREE.Vector3(-0.262, -0.145, 0.395),
      new THREE.Vector3(-0.382, -0.068, 0.65),
      true
    );
  } else {
    // AUG/Staff-inspired tight under-barrel clenched fist (shotguns, snipers, P90, Negev)
    const lHandCluster = new THREE.Group();
    lHandCluster.position.set(-gw * 0.1, -0.003, 0.004);
    lHandCluster.rotation.set(0.1, 0.22, 0.34 + Math.PI * 0.5);
    buildTacticalPalmBase(lHandCluster, mats, -1, 0.95, 1.08, 1.05);

    const lKnuckle = buildContouredKnuckleShell(mats, 0.052, 0.024);
    lKnuckle.position.set(0.018, 0.002, -0.014);
    lHandCluster.add(lKnuckle);
    leftArm.add(lHandCluster);

    for (let i = 0; i < 4; i++) {
      const scale = i === 3 ? 0.84 : i === 2 ? 0.95 : 1;
      const f = buildGlovedDigit(
        mats,
        0.025 * scale,
        0.02 * scale,
        0.013 * scale,
        0.0077,
        -0.42,
        -1.24,
        -1.0,
        Math.PI / 2 - 0.08,
        Math.PI
      );
      f.group.position.set(gw * 0.45 + 0.003, 0.001, -0.022 + i * 0.013);
      leftArm.add(f.group);
      leftFingers.push(f);
    }

    leftThumb = buildGlovedThumb(mats, 0.027, 0.022, 0.0086, -0.16, -0.56, -0.24, -0.2);
    leftThumb.group.position.set(-gw * 0.44 - 0.009, 0.023, -0.01);
    leftArm.add(leftThumb.group);

    buildFpsArmChain(
      leftArm,
      mats,
      new THREE.Vector3(-0.02, -0.012, 0.042),
      new THREE.Vector3(-0.252, -0.172, 0.415),
      new THREE.Vector3(-0.372, -0.08, 0.66),
      true
    );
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

    // Support hand fingers tighten naturally when grabbing magazine or charging handle
    const reloadPinch =
      reload > 0.06 && reload < 0.94 ? Math.sin(Math.min(1, (reload - 0.06) / 0.88) * Math.PI) * 0.24 : 0;
    for (const lf of leftFingers) {
      lf.p1.rotation.x = lf.restC1 - reloadPinch * 0.45;
      lf.p2.rotation.x = lf.restC2 - reloadPinch;
      lf.p3.rotation.x = lf.restC3 - reloadPinch * 0.7;
    }
    if (leftThumb) {
      leftThumb.p2.rotation.x = leftThumb.restC2 - reloadPinch * 0.55;
    }
    void rightGripFingers;

    // Subtle sprint tuck on support hand
    if (sprint > 0.001) {
      leftArm.position.y -= 0.016 * sprint;
      leftArm.rotation.z += 0.14 * sprint;
      rightArm.rotation.z -= 0.06 * sprint;
    }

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

    // Recoil kick feedback on wrists
    if (kick > 0.001) {
      rightArm.position.z += 0.012 * kick;
      rightArm.rotation.x += 0.085 * kick;
      leftArm.position.z += 0.008 * kick;
      leftArm.rotation.x += 0.05 * kick;
    }

    // Draw / equip lift-in motion (draw goes 1 -> 0)
    if (draw > 0.001) {
      const d = Math.sin(draw * Math.PI * 0.5);
      rightArm.position.y -= 0.08 * d;
      rightArm.position.z += 0.05 * d;
      rightArm.rotation.x -= 0.32 * d;
      rightArm.rotation.z -= 0.22 * d;
      leftArm.position.y -= 0.1 * d;
      leftArm.position.x -= 0.04 * d;
      leftArm.rotation.x -= 0.28 * d;
      leftArm.rotation.z += 0.25 * d;
    }

    // 4-phase reload choreography:
    // 0.00..0.34: pull spent magazine out of magwell down toward pouch
    // 0.34..0.48: grab fresh magazine from pouch
    // 0.48..0.72: drive fresh magazine into magwell + lock-in seat bump
    // 0.72..1.00: reach bolt / slide / charging handle, rack rearward, return to C-clamp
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
          leftArm.rotation.set(0.18 * u, -0.22 * u, -0.35 * u);
        } else {
          // Pull spent mag out & down toward pouch
          const u = (t - 0.35) / 0.65;
          const ease = u * u * (3 - 2 * u);
          leftArm.position.lerpVectors(magTargetPos, pouchPos, ease);
          leftArm.rotation.set(0.28 * (1 - ease), -0.25, -0.45);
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
          leftArm.rotation.set(0.22 * ease, -0.24 * ease, -0.38);
          magProp.visible = ins < 0.92;
        } else {
          // Mag tap / lock bump + release toward charging handle
          const tap = Math.sin(((u - 0.68) / 0.32) * Math.PI);
          leftArm.position.copy(magTargetPos);
          leftArm.position.y += 0.014 * tap;
          leftArm.rotation.set(0.2, -0.2, -0.32);
          rightArm.position.y += 0.01 * tap;
        }
      } else {
        // Phase 4 (0.72..1.00): rack bolt / charging handle / pistol slide rearward
        const u = (r - 0.72) / 0.28;
        if (u < 0.28) {
          const reach = u / 0.28;
          tmpV.copy(boltTargetPos);
          leftArm.position.lerpVectors(magTargetPos, tmpV, reach);
          leftArm.rotation.set(-0.16 * reach, -0.22 * reach, -0.28 * reach);
        } else if (u < 0.68) {
          const pull = Math.sin(((u - 0.28) / 0.4) * Math.PI);
          leftArm.position.copy(boltTargetPos);
          leftArm.position.z += 0.068 * pull;
          leftArm.rotation.set(-0.22, -0.24, -0.32 + 0.14 * pull);
          rightArm.position.z += 0.016 * pull;
          rightArm.rotation.x += 0.045 * pull;
        } else {
          const ret = (u - 0.68) / 0.32;
          const ease = ret * ret * (3 - 2 * ret);
          leftArm.position.lerpVectors(boltTargetPos, restLeftPos, ease);
          leftArm.rotation.set(-0.22 * (1 - ease), -0.24 * (1 - ease), -0.32 * (1 - ease));
        }
      }
    }

    // Weapon inspect choreography: support hand cleanly showcases weapon without breaking forearm continuity
    if (inspect > 0.001) {
      const insp = Math.sin(inspect * Math.PI);
      leftArm.position.y -= 0.032 * insp;
      leftArm.position.x -= 0.018 * insp;
      leftArm.rotation.x += 0.1 * insp;
      leftArm.rotation.y += 0.16 * insp;
      leftArm.rotation.z += 0.18 * insp;
      rightArm.rotation.x += 0.05 * insp;
      rightArm.rotation.y -= 0.06 * insp;
      rightArm.rotation.z += 0.08 * insp;
    }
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
    knuckle.position.set(sideSign * 0.019, 0.001, -0.013);
    handCluster.add(knuckle);
    parent.add(handCluster);

    const roll = sideSign > 0 ? -Math.PI / 2 - 0.12 : Math.PI / 2 + 0.12;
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
        sideSign * 0.2,
        roll
      );
      f.group.position.set(sideSign * 0.009, 0.0175 - i * 0.0124, -0.017 + i * 0.0012);
      parent.add(f.group);
    }

    const thumb = buildGlovedThumb(
      mats,
      0.025,
      0.021,
      0.0086,
      withPinFingers ? -0.26 : -0.24,
      withPinFingers ? -0.86 : -0.82,
      sideSign * 0.28,
      sideSign * Math.PI * 0.42
    );
    thumb.group.position.set(-sideSign * 0.008, 0.021, -0.006);
    parent.add(thumb.group);

    buildFpsArmChain(
      parent,
      mats,
      new THREE.Vector3(sideSign * 0.016, -0.014, 0.044),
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

export async function loadWaveAssets(
  onProgress?: (pct: number, label: string) => void
): Promise<LoadedWaveAssets> {
  const base = '/assets/strike';
  const fbxNames = Array.from(
    new Set(WEAPON_CONFIGS.map((w) => w.fbxFile).filter((f): f is string => Boolean(f)))
  );

  onProgress?.(10, 'Загрузка скелетов и текстур арены Dust 2...');
  const [metaR, metaSA, dtexLoaded] = await Promise.all([
    fetchJson<SoldierMeta>(`${base}/soldiers/metaR.json`),
    fetchJson<SoldierMeta>(`${base}/soldiers/metaSA.json`),
    Promise.all(
      ARENA_DTEX_KEYS.map(async (k) => {
        const img = await loadImage(`${base}/dtex/${k}.jpg`);
        return [k, img] as const;
      })
    ),
  ]);

  const dtexImages: Record<string, HTMLImageElement> = {};
  for (const [k, img] of dtexLoaded) {
    dtexImages[k] = img;
  }

  onProgress?.(32, 'Загрузка 3D-моделей оружия...');
  let loaded = 0;
  const fbxBuffers: Record<string, ArrayBuffer> = {};
  await Promise.all(
    fbxNames.map(async (name) => {
      const buf = await fetchBin(`${base}/fbx/${name}.fbx`);
      fbxBuffers[name] = buf;
      loaded++;
      const pct = 32 + Math.round((loaded / fbxNames.length) * 63);
      onProgress?.(pct, `Загрузка вооружения (${loaded}/${fbxNames.length})...`);
    })
  );

  const loader = new FBXLoader();
  const waveWeapons: Record<string, THREE.Object3D> = {};
  const soldierWeapons: Record<string, THREE.Object3D> = {};

  for (const cfg of WEAPON_CONFIGS) {
    let model: THREE.Object3D;
    const strikeDef = cfg.strikeId ? W[cfg.strikeId] : undefined;
    const targetLen = strikeDef ? strikeDef.len : cfg.key === 'negev' ? 0.92 : 0.72;

    if (cfg.fbxFile && fbxBuffers[cfg.fbxFile]) {
      try {
        const parsed = loader.parse(fbxBuffers[cfg.fbxFile], '');
        model = fitWeapon(parsed, targetLen);
        calibrateGunMaterials(model);
      } catch {
        model = buildProceduralNegev();
      }
    } else if (cfg.key === 'knife') {
      model = buildProceduralKnife();
    } else if (cfg.key === 'negev') {
      model = buildProceduralNegev();
    } else {
      model = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.1, targetLen),
        new THREE.MeshStandardMaterial({ color: 0x2a2d32, roughness: 0.45, metalness: 0.65 })
      );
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
