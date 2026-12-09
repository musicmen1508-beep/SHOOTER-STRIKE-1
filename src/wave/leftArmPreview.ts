import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { createRoundedBox, createSculptedPhalanxGeo } from '../strike/sculptedHead';

export interface LeftArmPreviewParams {
  // Hand & support grip position relative to weapon origin (meters)
  handPosX: number;
  handPosY: number;
  handPosZ: number;
  // Hand & wrist rotation offsets (radians)
  handRotX: number;
  handRotY: number;
  handRotZ: number;
  // Uniform arm & glove scale
  armScale: number;
  // Forearm / elbow entry target relative to leftArmGroup (meters)
  elbowX: number;
  elbowY: number;
  elbowZ: number;
  // Finger wrap curl, thumb posture, and wrist-to-cuff reveal
  fingerCurl: number;
  thumbPitch: number;
  thumbYaw: number;
  cuffGap: number;
  // Isolated weapon viewmodel framing (meters / radians / degrees)
  gunPosX: number;
  gunPosY: number;
  gunPosZ: number;
  gunRotX: number;
  gunRotY: number;
  gunRotZ: number;
  camFov: number;
  // Matte sleeve & tactical glove material controls
  sleeveColor: string;
  sleeveRoughness: number;
  gloveColor: string;
  gloveRoughness: number;
  knuckleColor: string;
}

/** Quick-tune numeric constants grouped by section for easy editing or copy-back. */
export const LEFT_ARM_TRANSFORM = {
  handPosX: -0.021,
  handPosY: -0.041,
  handPosZ: -0.146,
  handRotX: 0.03,
  handRotY: 0.05,
  handRotZ: -0.04,
  armScale: 1.0,
  elbowX: -0.175,
  elbowY: -0.118,
  elbowZ: 0.25,
} as const;

export const LEFT_ARM_GRIP = {
  fingerCurl: 1.0,
  thumbPitch: 0.58,
  thumbYaw: 0.0,
  cuffGap: 0.011,
} as const;

export const LEFT_ARM_FRAMING = {
  gunPosX: 0.115,
  gunPosY: -0.155,
  gunPosZ: -0.445,
  gunRotX: 0.035,
  gunRotY: -0.165,
  gunRotZ: -0.025,
  camFov: 62,
} as const;

export const LEFT_ARM_MATERIALS = {
  sleeveColor: '#1a1d22',
  sleeveRoughness: 0.92,
  gloveColor: '#252931',
  gloveRoughness: 0.66,
  knuckleColor: '#1a1d23',
} as const;

export const DEFAULT_LEFT_ARM_PARAMS: LeftArmPreviewParams = {
  ...LEFT_ARM_TRANSFORM,
  ...LEFT_ARM_GRIP,
  ...LEFT_ARM_FRAMING,
  ...LEFT_ARM_MATERIALS,
};

interface PreviewArmMats {
  sleeve: THREE.MeshStandardMaterial;
  cuffInner: THREE.MeshStandardMaterial;
  gloveMesh: THREE.MeshStandardMaterial;
  gloveLeather: THREE.MeshStandardMaterial;
  glovePalm: THREE.MeshStandardMaterial;
  knuckle: THREE.MeshStandardMaterial;
  strapMetal: THREE.MeshStandardMaterial;
  skin: THREE.MeshStandardMaterial;
}

interface PreviewDigitRig {
  group: THREE.Group;
  p1: THREE.Group;
  p2: THREE.Group;
  p3: THREE.Group;
  baseC1: number;
  baseC2: number;
  baseC3: number;
}

function hash2d(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise2d(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2d(ix, iy);
  const b = hash2d(ix + 1, iy);
  const c = hash2d(ix, iy + 1);
  const d = hash2d(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Smooth dark matte woven fabric texture (organic micro-grain + subtle vertical seam, zero horizontal stripes). */
function makeMatteFabricTextures(): {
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
      // Seamless-friendly multi-scale cloth grain with gentle vertical drape (no horizontal bands)
      const grain = smoothNoise2d(x * 0.42, y * 0.42) * 0.55 + smoothNoise2d(x * 0.14, y * 0.08) * 0.45;
      const drape = Math.sin((x / size) * Math.PI * 2) * 0.035;
      const lum = Math.max(185, Math.min(242, Math.round(212 + (grain - 0.5) * 18 + drape * 120)));
      const bump = Math.max(96, Math.min(168, Math.round(128 + (grain - 0.5) * 44)));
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

  // Clean vertical tailored seam along outer sleeve edge
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(18, 0, 2, size);
  btx.fillStyle = '#525252';
  btx.fillRect(18, 0, 2, size);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);

  return { map, bumpMap };
}

/** Breathable tactical Cordura mesh & leather grain textures for the glove. */
function makeGloveMeshTextures(): {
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

  ctx.fillStyle = '#d8dce2';
  ctx.fillRect(0, 0, size, size);
  btx.fillStyle = '#7e7e7e';
  btx.fillRect(0, 0, size, size);

  for (let y = 2; y < size; y += 5) {
    const rowShift = ((y / 5) & 1) * 2.5;
    for (let x = 2 + rowShift; x < size; x += 5) {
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

/** Smooth elliptical tube for wrist skin / glove gauntlet (zero ring ripples). */
function createSmoothTaperedTube(
  length: number,
  rx0: number,
  rz0: number,
  rx1: number,
  rz1: number,
  flareMid = 0,
  radialSegs = 28,
  heightSegs = 10
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(1, 1, length, radialSegs, heightSegs, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const t = Math.max(0, Math.min(1, (vy + length * 0.5) / (length || 1)));
    const rPlanar = Math.hypot(vx, vz);
    if (rPlanar < 1e-4) {
      pos.setXYZ(i, 0, vy, 0);
      continue;
    }
    const ang = Math.atan2(vz, vx);
    const mid = Math.sin(t * Math.PI) * flareMid;
    const rx = rx0 + (rx1 - rx0) * t + mid;
    const rz = rz0 + (rz1 - rz0) * t + mid * 0.9;
    pos.setXYZ(i, Math.cos(ang) * rx, vy, Math.sin(ang) * rz);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Single continuous tailored sleeve mesh (length = 1 along Y: y = -0.5 cuff mouth .. +0.5 elbow).
 * Uses subtle longitudinal cloth drape rather than horizontal ring segments.
 */
function createContinuousSleeveGeo(radialSegs = 32, heightSegs = 16): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(1, 1, 1, radialSegs, heightSegs, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const t = Math.max(0, Math.min(1, vy + 0.5)); // 0 = cuff lip, 1 = upper forearm
    const rPlanar = Math.hypot(vx, vz);
    if (rPlanar < 1e-4) {
      // Recess cuff cap slightly inside so hollow sleeve opening looks real
      const capY = vy < 0 ? -0.475 : 0.5;
      pos.setXYZ(i, 0, capY, 0);
      continue;
    }
    const ang = Math.atan2(vz, vx);
    // Slight natural cloth lip turn at very bottom 3% + smooth forearm taper
    const lipBevel = t < 0.03 ? -0.0014 * (1 - t / 0.03) : 0;
    const baseRx = 0.0365 + 0.0235 * Math.pow(t, 0.85) + lipBevel;
    const baseRz = 0.0315 + 0.0225 * Math.pow(t, 0.85) + lipBevel;
    // Soft longitudinal tailoring crease (runs along sleeve length, never concentric rings)
    const drape =
      (Math.sin(ang * 2 + t * 0.9) * 0.0016 + Math.cos(ang * 3 - t * 0.6) * 0.001) *
      Math.min(1, t * 4.5);
    pos.setXYZ(i, Math.cos(ang) * (baseRx + drape), vy, Math.sin(ang) * (baseRz + drape * 0.85));
  }
  geo.computeVertexNormals();
  return geo;
}

function alignLimbSegment(mesh: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const len = dir.length();
  if (len < 1e-4) return;
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
}

/** Contoured anatomical palm aligned along -Z (knuckles) .. +Z (wrist), palm inward = +X. */
function createCleanPalmGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(1, 1, 0.068, 24, 10, false);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    let vz = pos.getZ(i);
    const t = Math.max(0, Math.min(1, (0.034 - vz) / 0.068));
    const rPlanar = Math.hypot(vx, vy);
    if (rPlanar < 1e-4) {
      pos.setXYZ(i, 0.002 * Math.sin(t * Math.PI), 0, vz);
      continue;
    }
    const ang = Math.atan2(vy, vx);
    const cx = Math.cos(ang);
    const sy = Math.sin(ang);
    const flare = Math.pow(t, 0.72);
    const rx = 0.0165 + 0.0028 * flare;
    const ry = 0.0245 + 0.0068 * flare;
    const palmCup = cx > 0 ? -Math.exp(-Math.pow((t - 0.56) / 0.28, 2)) * (1 - Math.min(1, sy * sy)) * 0.004 : 0;
    vz += -0.0068 * sy * Math.pow(t, 1.35);
    pos.setXYZ(i, cx * rx + palmCup, sy * ry, vz);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildCleanGlovedDigit(
  mats: PreviewArmMats,
  l1: number,
  l2: number,
  l3: number,
  rad: number,
  c1: number,
  c2: number,
  c3: number,
  yawOffset = 0,
  rollOffset = Math.PI / 2
): PreviewDigitRig {
  const group = new THREE.Group();
  group.rotation.set(0, yawOffset, rollOffset);

  const mcp = new THREE.Mesh(new THREE.SphereGeometry(rad * 1.12, 10, 8), mats.gloveMesh);
  mcp.scale.set(1.05, 0.94, 1.06);
  group.add(mcp);

  const p1 = new THREE.Group();
  p1.rotation.x = c1;
  const s1 = new THREE.Mesh(createSculptedPhalanxGeo(l1, rad * 1.02, false), mats.gloveMesh);
  p1.add(s1);
  const dorsal1 = new THREE.Mesh(createRoundedBox(rad * 1.24, rad * 0.28, l1 * 0.62, rad * 0.1, 1), mats.knuckle);
  dorsal1.position.set(0, rad * 0.84, -l1 * 0.5);
  p1.add(dorsal1);
  const palm1 = new THREE.Mesh(createRoundedBox(rad * 1.24, rad * 0.22, l1 * 0.72, rad * 0.08, 1), mats.glovePalm);
  palm1.position.set(0, -rad * 0.7, -l1 * 0.5);
  p1.add(palm1);

  const p2 = new THREE.Group();
  p2.position.set(0, 0, -l1);
  p2.rotation.x = c2;
  const j2 = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.94, 10, 8), mats.gloveLeather);
  j2.scale.set(1.04, 0.9, 1.0);
  p2.add(j2);
  const s2 = new THREE.Mesh(createSculptedPhalanxGeo(l2, rad * 0.9, false), mats.gloveLeather);
  p2.add(s2);
  const palm2 = new THREE.Mesh(createRoundedBox(rad * 1.14, rad * 0.2, l2 * 0.7, rad * 0.08, 1), mats.glovePalm);
  palm2.position.set(0, -rad * 0.64, -l2 * 0.5);
  p2.add(palm2);

  const p3 = new THREE.Group();
  p3.position.set(0, 0, -l2);
  p3.rotation.x = c3;
  const j3 = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.84, 9, 7), mats.gloveLeather);
  j3.scale.set(1.04, 0.88, 1.0);
  p3.add(j3);
  const s3 = new THREE.Mesh(createSculptedPhalanxGeo(l3, rad * 0.8, true), mats.gloveLeather);
  p3.add(s3);

  p2.add(p3);
  p1.add(p2);
  group.add(p1);

  return { group, p1, p2, p3, baseC1: c1, baseC2: c2, baseC3: c3 };
}

function buildCleanGlovedThumb(
  mats: PreviewArmMats,
  l1: number,
  l2: number,
  rad: number,
  c1: number,
  c2: number
): PreviewDigitRig {
  const group = new THREE.Group();

  const p1 = new THREE.Group();
  p1.rotation.x = c1;
  const base = new THREE.Mesh(new THREE.SphereGeometry(rad * 1.16, 10, 8), mats.gloveLeather);
  base.scale.set(1.08, 0.94, 1.12);
  p1.add(base);
  const s1 = new THREE.Mesh(createSculptedPhalanxGeo(l1, rad * 1.02, false), mats.gloveLeather);
  p1.add(s1);
  const reinforce = new THREE.Mesh(createRoundedBox(rad * 1.24, rad * 0.28, l1 * 0.66, rad * 0.1, 1), mats.knuckle);
  reinforce.position.set(0, rad * 0.84, -l1 * 0.5);
  p1.add(reinforce);

  const p2 = new THREE.Group();
  p2.position.set(0, 0, -l1);
  p2.rotation.x = c2;
  const j2 = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.94, 10, 8), mats.gloveMesh);
  j2.scale.set(1.05, 0.9, 1.0);
  p2.add(j2);
  const s2 = new THREE.Mesh(createSculptedPhalanxGeo(l2, rad * 0.88, true), mats.gloveLeather);
  p2.add(s2);
  const tipPad = new THREE.Mesh(createRoundedBox(rad * 1.15, rad * 0.22, l2 * 0.74, rad * 0.08, 1), mats.glovePalm);
  tipPad.position.set(0, -rad * 0.55, -l2 * 0.5);
  p2.add(tipPad);

  p1.add(p2);
  group.add(p1);

  return { group, p1, p2, p3: p2, baseC1: c1, baseC2: c2, baseC3: c2 };
}

/** Builds a clean MP5-style ribbed handguard + upper rail + front sight proxy matching the reference frame. */
export function buildMp5HandguardProp(): THREE.Group {
  const gun = new THREE.Group();
  const parkSteel = new THREE.MeshStandardMaterial({ color: 0x262a30, roughness: 0.42, metalness: 0.72, envMapIntensity: 0.85 });
  const darkReceiver = new THREE.MeshStandardMaterial({ color: 0x1d2025, roughness: 0.52, metalness: 0.48, envMapIntensity: 0.65 });
  const polymer = new THREE.MeshStandardMaterial({ color: 0x17191d, roughness: 0.74, metalness: 0.1 });

  const hgCore = new THREE.Mesh(new THREE.CylinderGeometry(0.0225, 0.024, 0.168, 22), polymer);
  hgCore.rotation.x = Math.PI / 2;
  hgCore.position.set(0, -0.008, -0.155);
  gun.add(hgCore);

  for (let i = 0; i < 16; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.0233, 0.0014, 6, 22), polymer);
    rib.position.set(0, -0.008, -0.086 - i * 0.009);
    gun.add(rib);
  }

  const cockingTube = new THREE.Mesh(new THREE.CylinderGeometry(0.0145, 0.0145, 0.21, 16), parkSteel);
  cockingTube.rotation.x = Math.PI / 2;
  cockingTube.position.set(0, 0.022, -0.165);
  gun.add(cockingTube);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.01, 0.12, 14), parkSteel);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.001, -0.27);
  gun.add(barrel);

  const chSlot = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.024, 10), parkSteel);
  chSlot.rotation.z = Math.PI / 2 - 0.35;
  chSlot.position.set(-0.019, 0.031, -0.235);
  gun.add(chSlot);

  const fsBase = new THREE.Mesh(createRoundedBox(0.018, 0.026, 0.028, 0.003, 1), parkSteel);
  fsBase.position.set(0, 0.028, -0.255);
  gun.add(fsBase);

  const fsHood = new THREE.Mesh(new THREE.TorusGeometry(0.0145, 0.0026, 8, 20), parkSteel);
  fsHood.position.set(0, 0.052, -0.255);
  gun.add(fsHood);

  const fsPost = new THREE.Mesh(new THREE.BoxGeometry(0.0024, 0.014, 0.003), parkSteel);
  fsPost.position.set(0, 0.047, -0.255);
  gun.add(fsPost);

  const upperRec = new THREE.Mesh(createRoundedBox(0.039, 0.042, 0.24, 0.007, 2), darkReceiver);
  upperRec.position.set(0, 0.012, 0.04);
  gun.add(upperRec);

  const railBase = new THREE.Mesh(createRoundedBox(0.024, 0.01, 0.19, 0.002, 1), parkSteel);
  railBase.position.set(0, 0.038, 0.025);
  gun.add(railBase);

  for (let i = 0; i < 12; i++) {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.006, 0.007), parkSteel);
    slot.position.set(0, 0.044, -0.056 + i * 0.0145);
    gun.add(slot);
  }

  const rearSight = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.015, 0.022, 14), parkSteel);
  rearSight.position.set(0, 0.051, 0.115);
  gun.add(rearSight);

  const lowerRec = new THREE.Mesh(createRoundedBox(0.036, 0.055, 0.16, 0.005, 1), polymer);
  lowerRec.position.set(0, -0.028, 0.06);
  gun.add(lowerRec);

  const magUpper = new THREE.Mesh(createRoundedBox(0.022, 0.08, 0.034, 0.003, 1), parkSteel);
  magUpper.position.set(0, -0.058, -0.044);
  magUpper.rotation.x = -0.14;
  gun.add(magUpper);

  const magLower = new THREE.Mesh(createRoundedBox(0.022, 0.085, 0.034, 0.003, 1), parkSteel);
  magLower.position.set(0, -0.132, -0.064);
  magLower.rotation.x = -0.34;
  gun.add(magLower);

  return gun;
}

export async function loadActualMp5Fbx(): Promise<THREE.Group | null> {
  try {
    const res = await fetch('/assets/strike/fbx/SubmachineGun_1.fbx');
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const loader = new FBXLoader();
    const parsed = loader.parse(buf, '');
    const box = () => new THREE.Box3().setFromObject(parsed);
    let s = box().getSize(new THREE.Vector3());
    const maxDim = Math.max(s.x, s.y, s.z) || 1;
    parsed.scale.multiplyScalar(0.5 / maxDim);

    const g = new THREE.Group();
    g.add(parsed);
    g.updateMatrixWorld(true);

    s = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());
    if (s.y >= s.x && s.y >= s.z) parsed.rotation.x = -Math.PI / 2;
    else if (s.x >= s.z) parsed.rotation.y = Math.PI / 2;

    g.updateMatrixWorld(true);
    const c = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3());
    parsed.position.sub(c);
    g.updateMatrixWorld(true);

    g.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.material = new THREE.MeshStandardMaterial({
        color: 0x262a31,
        roughness: 0.44,
        metalness: 0.58,
        envMapIntensity: 0.85,
      });
    });

    const holder = new THREE.Group();
    const pivot = new THREE.Group();
    pivot.add(g);
    pivot.rotation.y = Math.PI;
    pivot.scale.setScalar(1.04);
    holder.add(pivot);
    return holder;
  } catch {
    return null;
  }
}

export interface IsolatedLeftArmInstance {
  viewmodelGroup: THREE.Group;
  gunSlot: THREE.Group;
  leftArmGroup: THREE.Group;
  applyParams: (params: LeftArmPreviewParams) => void;
  dispose: () => void;
}

/**
 * Isolated left-arm + smooth matte sleeve cuff + tactical glove + handguard wrap rig.
 * Zero dependency on main game state or WaveShooterEngine.
 */
export function buildIsolatedLeftArmRig(initialParams: LeftArmPreviewParams = DEFAULT_LEFT_ARM_PARAMS): IsolatedLeftArmInstance {
  const fabricTex = makeMatteFabricTextures();
  const gloveTex = makeGloveMeshTextures();

  const mats: PreviewArmMats = {
    sleeve: new THREE.MeshStandardMaterial({
      color: new THREE.Color(initialParams.sleeveColor),
      map: fabricTex.map,
      bumpMap: fabricTex.bumpMap,
      bumpScale: 0.0022,
      roughness: initialParams.sleeveRoughness,
      metalness: 0.02,
      envMapIntensity: 0.16,
    }),
    cuffInner: new THREE.MeshStandardMaterial({
      color: 0x0d0f13,
      roughness: 0.96,
      metalness: 0.01,
      envMapIntensity: 0.08,
    }),
    gloveMesh: new THREE.MeshStandardMaterial({
      color: new THREE.Color(initialParams.gloveColor),
      map: gloveTex.map,
      bumpMap: gloveTex.bumpMap,
      bumpScale: 0.0055,
      roughness: initialParams.gloveRoughness,
      metalness: 0.08,
      envMapIntensity: 0.4,
    }),
    gloveLeather: new THREE.MeshStandardMaterial({
      color: 0x1b1e24,
      bumpMap: gloveTex.bumpMap,
      bumpScale: 0.0035,
      roughness: 0.54,
      metalness: 0.1,
      envMapIntensity: 0.46,
    }),
    glovePalm: new THREE.MeshStandardMaterial({
      color: 0x252320,
      roughness: 0.85,
      metalness: 0.04,
      envMapIntensity: 0.22,
    }),
    knuckle: new THREE.MeshStandardMaterial({
      color: new THREE.Color(initialParams.knuckleColor),
      roughness: 0.42,
      metalness: 0.16,
      envMapIntensity: 0.52,
    }),
    strapMetal: new THREE.MeshStandardMaterial({
      color: 0x16181d,
      roughness: 0.36,
      metalness: 0.62,
      envMapIntensity: 0.6,
    }),
    skin: new THREE.MeshStandardMaterial({
      color: 0xd19a78,
      roughness: 0.55,
      metalness: 0.02,
      envMapIntensity: 0.28,
    }),
  };

  const viewmodelGroup = new THREE.Group();
  const gunSlot = new THREE.Group();
  viewmodelGroup.add(gunSlot);

  const leftArmGroup = new THREE.Group();
  viewmodelGroup.add(leftArmGroup);

  // Hand cluster oriented to cradle the lower-left flank of the MP5 handguard
  const handCluster = new THREE.Group();
  const wristDir = new THREE.Vector3(-0.62, -0.26, 0.74).normalize();
  const desiredPalmUp = new THREE.Vector3(0.45, 0.88, 0.14);
  const palmX = desiredPalmUp.clone().addScaledVector(wristDir, -desiredPalmUp.dot(wristDir)).normalize();
  const handY = new THREE.Vector3().crossVectors(wristDir, palmX).normalize();
  handCluster.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(palmX, handY, wristDir));

  // Contoured palm + suede palm grip pad + thumb thenar web (seamless into thumb base)
  const palmMesh = new THREE.Mesh(createCleanPalmGeometry(), mats.gloveMesh);
  palmMesh.position.set(0, 0, 0.012);
  handCluster.add(palmMesh);

  const palmPad = new THREE.Mesh(createRoundedBox(0.01, 0.048, 0.052, 0.004, 1), mats.glovePalm);
  palmPad.position.set(0.0125, -0.002, 0.01);
  handCluster.add(palmPad);

  const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.0195, 12, 9), mats.gloveLeather);
  thenar.scale.set(0.8, 0.96, 1.3);
  thenar.position.set(0.0105, 0.014, 0.004);
  handCluster.add(thenar);

  const thumbWeb = new THREE.Mesh(new THREE.SphereGeometry(0.0155, 12, 9), mats.gloveLeather);
  thumbWeb.scale.set(0.88, 0.92, 1.35);
  thumbWeb.position.set(0.0045, 0.024, -0.005);
  thumbWeb.rotation.set(0.28, 0, -0.22);
  handCluster.add(thumbWeb);

  // Low-profile molded matte dorsal knuckle protector bar + 4 anatomical knuckle domes
  const knuckleGroup = new THREE.Group();
  knuckleGroup.position.set(-0.0175, 0.001, -0.011);
  const knuckBase = new THREE.Mesh(createRoundedBox(0.0095, 0.052, 0.023, 0.004, 2), mats.knuckle);
  knuckleGroup.add(knuckBase);
  for (const pod of [
    { y: 0.0185, z: -0.004, x: -0.003, r: 0.0082 },
    { y: 0.006, z: -0.005, x: -0.0045, r: 0.0088 },
    { y: -0.0065, z: -0.001, x: -0.0035, r: 0.008 },
    { y: -0.0185, z: 0.004, x: -0.002, r: 0.0072 },
  ]) {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(pod.r, 12, 8), mats.knuckle);
    dome.scale.set(0.82, 1.05, 1.22);
    dome.position.set(pod.x, pod.y, pod.z);
    knuckleGroup.add(dome);
  }
  handCluster.add(knuckleGroup);

  // 4 fingers tucked cleanly under & around the right underside of the ribbed handguard
  const fingers: PreviewDigitRig[] = [];
  const fingerSpecs = [
    { l1: 0.029, l2: 0.02, l3: 0.014, c1: -0.18, c2: -1.04, c3: -0.94 },
    { l1: 0.029, l2: 0.02, l3: 0.014, c1: -0.2, c2: -1.06, c3: -0.95 },
    { l1: 0.0265, l2: 0.0185, l3: 0.013, c1: -0.22, c2: -1.07, c3: -0.94 },
    { l1: 0.0235, l2: 0.0165, l3: 0.012, c1: -0.24, c2: -1.06, c3: -0.92 },
  ];
  fingerSpecs.forEach((sp, i) => {
    const f = buildCleanGlovedDigit(mats, sp.l1, sp.l2, sp.l3, 0.0075, sp.c1, sp.c2, sp.c3, 0.22, Math.PI / 2);
    f.group.position.set(0.007, 0.017 - i * 0.0122, -0.021 + i * 0.0018);
    handCluster.add(f.group);
    fingers.push(f);
  });

  // Thumb resting forward along the upper-left curve of the ribbed handguard
  const thumb = buildCleanGlovedThumb(mats, 0.0265, 0.0205, 0.0084, -0.04, -0.14);
  thumb.group.position.set(0.008, 0.025, -0.008);
  thumb.group.rotation.set(initialParams.thumbPitch, initialParams.thumbYaw, Math.PI * 0.44);
  handCluster.add(thumb.group);

  // Glove wrist gauntlet + contoured Velcro closure strap
  const gauntlet = new THREE.Mesh(createSmoothTaperedTube(0.044, 0.028, 0.023, 0.031, 0.026, 0.0014), mats.gloveLeather);
  gauntlet.rotation.x = Math.PI / 2;
  gauntlet.position.set(0, 0, 0.046);
  handCluster.add(gauntlet);

  const strapBand = new THREE.Mesh(createSmoothTaperedTube(0.022, 0.032, 0.027, 0.0326, 0.0275, 0), mats.gloveLeather);
  strapBand.rotation.x = Math.PI / 2;
  strapBand.position.set(0, 0, 0.056);
  handCluster.add(strapBand);

  const velcroTongue = new THREE.Mesh(createRoundedBox(0.008, 0.024, 0.02, 0.0025, 1), mats.knuckle);
  velcroTongue.position.set(-0.03, 0.005, 0.056);
  velcroTongue.rotation.y = 0.06;
  handCluster.add(velcroTongue);

  const strapLoop = new THREE.Mesh(createRoundedBox(0.005, 0.013, 0.011, 0.002, 1), mats.strapMetal);
  strapLoop.position.set(-0.03, -0.008, 0.056);
  handCluster.add(strapLoop);

  leftArmGroup.add(handCluster);

  // Continuous smooth sleeve + recessed cuff shadow lining + tailored cuff tab (NO segmented rings)
  const sleeveGroup = new THREE.Group();
  leftArmGroup.add(sleeveGroup);

  const wristSkinMesh = new THREE.Mesh(createSmoothTaperedTube(0.042, 0.0265, 0.022, 0.0285, 0.024, 0), mats.skin);
  const cuffInnerLip = new THREE.Mesh(createSmoothTaperedTube(0.024, 0.0358, 0.0308, 0.0365, 0.0315, 0), mats.cuffInner);
  const sleeveMesh = new THREE.Mesh(createContinuousSleeveGeo(), mats.sleeve);
  const cuffButtonTab = new THREE.Mesh(createRoundedBox(0.0055, 0.022, 0.015, 0.002, 1), mats.cuffInner);

  sleeveGroup.add(wristSkinMesh, cuffInnerLip, sleeveMesh, cuffButtonTab);

  const tmpWrist = new THREE.Vector3();
  const tmpElbow = new THREE.Vector3();
  const tmpCuffMouth = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpTabOffset = new THREE.Vector3();

  const applyParams = (p: LeftArmPreviewParams) => {
    viewmodelGroup.position.set(p.gunPosX, p.gunPosY, p.gunPosZ);
    viewmodelGroup.rotation.set(p.gunRotX, p.gunRotY, p.gunRotZ);

    leftArmGroup.position.set(p.handPosX, p.handPosY, p.handPosZ);
    leftArmGroup.rotation.set(p.handRotX, p.handRotY, p.handRotZ);
    leftArmGroup.scale.setScalar(p.armScale);

    mats.sleeve.color.set(p.sleeveColor);
    mats.sleeve.roughness = p.sleeveRoughness;
    mats.gloveMesh.color.set(p.gloveColor);
    mats.gloveMesh.roughness = p.gloveRoughness;
    mats.knuckle.color.set(p.knuckleColor);

    const curl = Math.max(0.4, Math.min(1.35, p.fingerCurl));
    for (const f of fingers) {
      f.p1.rotation.x = f.baseC1 * curl;
      f.p2.rotation.x = f.baseC2 * curl;
      f.p3.rotation.x = f.baseC3 * curl;
    }
    thumb.group.rotation.set(p.thumbPitch, p.thumbYaw, Math.PI * 0.44);

    // Wrist anchor exiting the glove gauntlet (+Z in handCluster)
    tmpWrist.set(0, 0, 0.064).applyQuaternion(handCluster.quaternion);
    tmpElbow.set(p.elbowX, p.elbowY, p.elbowZ);
    tmpDir.subVectors(tmpElbow, tmpWrist);
    const totalLen = Math.max(0.14, tmpDir.length());
    tmpDir.divideScalar(totalLen);

    const gap = Math.max(0, Math.min(0.04, p.cuffGap));
    const skinLen = 0.04 + gap;
    wristSkinMesh.scale.set(1, skinLen / 0.042, 1);
    alignLimbSegment(
      wristSkinMesh,
      tmpWrist.clone().addScaledVector(tmpDir, -0.015),
      tmpWrist.clone().addScaledVector(tmpDir, gap + 0.025)
    );

    // Continuous sleeve starts cleanly right after the narrow wrist reveal
    tmpCuffMouth.copy(tmpWrist).addScaledVector(tmpDir, gap + 0.004);
    alignLimbSegment(
      cuffInnerLip,
      tmpCuffMouth.clone().addScaledVector(tmpDir, -0.002),
      tmpCuffMouth.clone().addScaledVector(tmpDir, 0.022)
    );

    const sleeveLen = Math.max(0.08, tmpCuffMouth.distanceTo(tmpElbow));
    sleeveMesh.scale.set(1, sleeveLen, 1);
    alignLimbSegment(sleeveMesh, tmpCuffMouth, tmpElbow);

    // Subtle matte cuff button/closure tab hugging the outer cuff edge
    tmpTabOffset.set(-0.034, -0.46 + 0.016 / sleeveLen, 0.012);
    tmpTabOffset.y *= sleeveLen;
    tmpTabOffset.applyQuaternion(sleeveMesh.quaternion);
    cuffButtonTab.position.copy(sleeveMesh.position).add(tmpTabOffset);
    cuffButtonTab.quaternion.copy(sleeveMesh.quaternion);
  };

  applyParams(initialParams);

  const dispose = () => {
    fabricTex.map.dispose();
    fabricTex.bumpMap.dispose();
    gloveTex.map.dispose();
    gloveTex.bumpMap.dispose();
    Object.values(mats).forEach((m) => m.dispose());
    viewmodelGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
  };

  return { viewmodelGroup, gunSlot, leftArmGroup, applyParams, dispose };
}
