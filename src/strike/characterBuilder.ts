import * as THREE from 'three';
import {
  createKevlarWeaveTexture,
  createRipstopCanvasTexture,
  createRoundedBox,
  createSculptedBootParts,
  createSculptedCalfGeo,
  createSculptedForearmGeo,
  createSculptedHeadGeometry,
  createSculptedKneeCapGeo,
  createSculptedPalm3PGeo,
  createSculptedPhalanxGeo,
  createSculptedThighGeo,
  createSculptedUpperArmGeo,
  createTaperedLimb,
} from './sculptedHead';
import { BotPersonality, HOLD, HoldPose, SoldierMeta, SoldierRig, Team, W } from './types';

const UP = new THREE.Vector3(0, 1, 0);
const AXX = new THREE.Vector3(1, 0, 0);
const HR_ = new THREE.Vector3(-0.12, -1, 0.05);
const HL_ = new THREE.Vector3(0.12, -1, 0.05);
const VY = new THREE.Vector3(0, 1, 0);
const ZZ = new THREE.Vector3(0, 0, 1);

interface SharedKit {
  ctUniformMats: THREE.MeshStandardMaterial[];
  ctVestMat: THREE.MeshStandardMaterial;
  ctHelmetMat: THREE.MeshStandardMaterial;
  ctVisorMat: THREE.MeshPhysicalMaterial;
  ctGloveMat: THREE.MeshStandardMaterial;
  tJacketMats: THREE.MeshStandardMaterial[];
  tPantsMat: THREE.MeshStandardMaterial;
  tRigMat: THREE.MeshStandardMaterial;
  tShemaghMats: THREE.MeshStandardMaterial[];
  tHeadbandMats: THREE.MeshStandardMaterial[];
  tBootMat: THREE.MeshStandardMaterial;
  skinMats: THREE.MeshStandardMaterial[];
  hairMats: THREE.MeshStandardMaterial[];
  eyeWhiteMat: THREE.MeshStandardMaterial;
  irisMat: THREE.MeshStandardMaterial;
  darkGearMat: THREE.MeshStandardMaterial;
  chevronAccentMat: THREE.MeshStandardMaterial;
  metalMat: THREE.MeshStandardMaterial;
  bootBlackMat: THREE.MeshStandardMaterial;
  headGeoCT: THREE.BufferGeometry;
  headGeoT: THREE.BufferGeometry;
  neckGeo: THREE.BufferGeometry;
  pelvisGeo: THREE.BufferGeometry;
  abdomenGeo: THREE.BufferGeometry;
  chestGeo: THREE.BufferGeometry;
  vestFrontGeo: THREE.BufferGeometry;
  vestBackGeo: THREE.BufferGeometry;
  backpackGeo: THREE.BufferGeometry;
  strapGeo: THREE.BufferGeometry;
  pouchGeo: THREE.BufferGeometry;
  beltGeo: THREE.BufferGeometry;
  holsterGeo: THREE.BufferGeometry;
  shoulderCapGeo: THREE.BufferGeometry;
  elbowCapGeo: THREE.BufferGeometry;
  hipCapGeo: THREE.BufferGeometry;
  kneeCapLGeo: THREE.BufferGeometry;
  kneeCapRGeo: THREE.BufferGeometry;
  kneePadGeo: THREE.BufferGeometry;
  kneeCushionGeo: THREE.BufferGeometry;
  kneeStrapGeo: THREE.BufferGeometry;
  glovePalmLGeo: THREE.BufferGeometry;
  glovePalmRGeo: THREE.BufferGeometry;
  knuckleBarGeo: THREE.BufferGeometry;
  knucklePodGeo: THREE.BufferGeometry;
  bootPartsL: ReturnType<typeof createSculptedBootParts>;
  bootPartsR: ReturnType<typeof createSculptedBootParts>;
  bootTongueGeo: THREE.BufferGeometry;
  helmetDomeGeo: THREE.BufferGeometry;
  helmetRimGeo: THREE.BufferGeometry;
  nvgMountGeo: THREE.BufferGeometry;
  earcupGeo: THREE.BufferGeometry;
  earGeo: THREE.BufferGeometry;
  micBoomGeo: THREE.BufferGeometry;
  visorLensGeo: THREE.BufferGeometry;
  visorFrameGeo: THREE.BufferGeometry;
  balaclavaGeo: THREE.BufferGeometry;
  hairCapGeo: THREE.BufferGeometry;
  shemaghCollarGeo: THREE.BufferGeometry;
  headbandGeo: THREE.BufferGeometry;
  eyeGeo: THREE.BufferGeometry;
  browGeo: THREE.BufferGeometry;
  mzTex: THREE.CanvasTexture;
}

let cachedKit: SharedKit | null = null;
const limbGeoCache = new Map<string, THREE.BufferGeometry>();

function getCachedLimbGeo(key: string, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = limbGeoCache.get(key);
  if (!g) {
    g = build();
    limbGeoCache.set(key, g);
  }
  return g;
}

function createMuzzleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(64, 64, 2, 64, 64, 60);
  g.addColorStop(0, 'rgba(255,255,235,1)');
  g.addColorStop(0.25, 'rgba(255,215,110,0.95)');
  g.addColorStop(0.55, 'rgba(255,125,30,0.55)');
  g.addColorStop(1, 'rgba(255,80,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function getSharedKit(): SharedKit {
  if (cachedKit) return cachedKit;

  // Unmistakable Cobalt Blue tactical ripstop uniforms for Allies (CT)
  const ctRipstopCobalt = createRipstopCanvasTexture(0x1d4e96, 0x2b65bd);
  const ctRipstopRoyal = createRipstopCanvasTexture(0x1a4486, 0x2659ab);
  const ctRipstopNavy = createRipstopCanvasTexture(0x2155a3, 0x316dc7);

  const ctKevlar = createKevlarWeaveTexture(0x1a2029);

  // Unmistakable Crimson Red tactical ripstop uniforms for Enemies (T)
  const tFabricCrimson = createRipstopCanvasTexture(0x9e1b1b, 0xc22727);
  const tFabricScarlet = createRipstopCanvasTexture(0xab2020, 0xd12e2e);
  const tFabricBurgundy = createRipstopCanvasTexture(0x8c1717, 0xb02121);
  const tPantsTex = createRipstopCanvasTexture(0x881818, 0xa82222);
  const tRigTex = createKevlarWeaveTexture(0x1c1a1d);

  cachedKit = {
    ctUniformMats: [
      new THREE.MeshStandardMaterial({ map: ctRipstopCobalt, roughness: 0.82, metalness: 0.04, envMapIntensity: 0.4 }),
      new THREE.MeshStandardMaterial({ map: ctRipstopRoyal, roughness: 0.82, metalness: 0.04, envMapIntensity: 0.4 }),
      new THREE.MeshStandardMaterial({ map: ctRipstopNavy, roughness: 0.82, metalness: 0.04, envMapIntensity: 0.4 }),
    ],
    ctVestMat: new THREE.MeshStandardMaterial({ map: ctKevlar, roughness: 0.72, metalness: 0.08, envMapIntensity: 0.48 }),
    ctHelmetMat: new THREE.MeshStandardMaterial({ color: 0x1d3458, roughness: 0.50, metalness: 0.16, envMapIntensity: 0.7 }),
    ctVisorMat: new THREE.MeshPhysicalMaterial({
      color: 0x101822,
      roughness: 0.08,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.2,
    }),
    ctGloveMat: new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.65, metalness: 0.12 }),
    tJacketMats: [
      new THREE.MeshStandardMaterial({ map: tFabricCrimson, roughness: 0.84, metalness: 0.03, envMapIntensity: 0.36 }),
      new THREE.MeshStandardMaterial({ map: tFabricScarlet, roughness: 0.84, metalness: 0.03, envMapIntensity: 0.36 }),
      new THREE.MeshStandardMaterial({ map: tFabricBurgundy, roughness: 0.84, metalness: 0.03, envMapIntensity: 0.36 }),
    ],
    tPantsMat: new THREE.MeshStandardMaterial({ map: tPantsTex, roughness: 0.85, metalness: 0.03, envMapIntensity: 0.35 }),
    tRigMat: new THREE.MeshStandardMaterial({ map: tRigTex, roughness: 0.75, metalness: 0.08, envMapIntensity: 0.44 }),
    tShemaghMats: [
      new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.88, metalness: 0.0 }),
      new THREE.MeshStandardMaterial({ color: 0x7a1414, roughness: 0.88, metalness: 0.0 }),
      new THREE.MeshStandardMaterial({ color: 0x262022, roughness: 0.88, metalness: 0.0 }),
    ],
    tHeadbandMats: [
      new THREE.MeshStandardMaterial({ color: 0xd92626, roughness: 0.86, metalness: 0.0 }),
      new THREE.MeshStandardMaterial({ color: 0xb81d1d, roughness: 0.86, metalness: 0.0 }),
      new THREE.MeshStandardMaterial({ color: 0xef3030, roughness: 0.86, metalness: 0.0 }),
    ],
    tBootMat: new THREE.MeshStandardMaterial({ color: 0x1d191a, roughness: 0.72, metalness: 0.08 }),
    skinMats: [
      new THREE.MeshStandardMaterial({ color: 0xd49c76, roughness: 0.56, metalness: 0.02, envMapIntensity: 0.35 }),
      new THREE.MeshStandardMaterial({ color: 0xc28a63, roughness: 0.58, metalness: 0.02, envMapIntensity: 0.35 }),
      new THREE.MeshStandardMaterial({ color: 0xdeb08c, roughness: 0.54, metalness: 0.02, envMapIntensity: 0.35 }),
    ],
    hairMats: [
      new THREE.MeshStandardMaterial({ color: 0x221b17, roughness: 0.85, metalness: 0.04 }),
      new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.85, metalness: 0.04 }),
      new THREE.MeshStandardMaterial({ color: 0x171412, roughness: 0.85, metalness: 0.04 }),
    ],
    eyeWhiteMat: new THREE.MeshStandardMaterial({ color: 0xf4f2ee, roughness: 0.25, metalness: 0.0 }),
    irisMat: new THREE.MeshStandardMaterial({ color: 0x283645, roughness: 0.15, metalness: 0.05 }),
    darkGearMat: new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.68, metalness: 0.14 }),
    chevronAccentMat: new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.44, metalness: 0.12 }),
    metalMat: new THREE.MeshStandardMaterial({ color: 0x7d848d, roughness: 0.32, metalness: 0.85, envMapIntensity: 1.0 }),
    bootBlackMat: new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.62, metalness: 0.12 }),

    headGeoCT: createSculptedHeadGeometry('tactical_ct'),
    headGeoT: createSculptedHeadGeometry('tactical_t'),
    neckGeo: new THREE.CylinderGeometry(0.068, 0.084, 0.125, 14),
    pelvisGeo: createRoundedBox(0.395, 0.198, 0.258, 0.06, 2),
    abdomenGeo: createTaperedLimb(0.205, 0.186, 0.198, 0.228, 16),
    chestGeo: createRoundedBox(0.495, 0.285, 0.278, 0.075, 2),
    vestFrontGeo: createRoundedBox(0.395, 0.295, 0.095, 0.026, 2),
    vestBackGeo: createRoundedBox(0.375, 0.285, 0.078, 0.025, 2),
    backpackGeo: createRoundedBox(0.265, 0.30, 0.105, 0.032, 2),
    strapGeo: createRoundedBox(0.076, 0.048, 0.275, 0.015, 1),
    pouchGeo: createRoundedBox(0.078, 0.132, 0.062, 0.015, 1),
    beltGeo: createRoundedBox(0.415, 0.064, 0.278, 0.018, 1),
    holsterGeo: createRoundedBox(0.074, 0.17, 0.118, 0.022, 1),

    shoulderCapGeo: new THREE.SphereGeometry(0.102, 14, 10),
    elbowCapGeo: new THREE.SphereGeometry(0.068, 12, 9),
    hipCapGeo: new THREE.SphereGeometry(0.126, 14, 10),
    kneeCapLGeo: createSculptedKneeCapGeo(1),
    kneeCapRGeo: createSculptedKneeCapGeo(-1),
    kneePadGeo: createRoundedBox(0.122, 0.128, 0.052, 0.022, 2),
    kneeCushionGeo: createRoundedBox(0.140, 0.154, 0.044, 0.018, 2),
    kneeStrapGeo: new THREE.TorusGeometry(0.088, 0.011, 6, 16),

    glovePalmLGeo: createSculptedPalm3PGeo(1),
    glovePalmRGeo: createSculptedPalm3PGeo(-1),
    knuckleBarGeo: createRoundedBox(0.078, 0.016, 0.028, 0.007, 2),
    knucklePodGeo: new THREE.SphereGeometry(0.011, 8, 6),
    bootPartsL: createSculptedBootParts(1),
    bootPartsR: createSculptedBootParts(-1),
    bootTongueGeo: createRoundedBox(0.058, 0.024, 0.094, 0.008, 1),

    helmetDomeGeo: new THREE.SphereGeometry(0.122, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
    helmetRimGeo: new THREE.TorusGeometry(0.120, 0.013, 8, 24),
    nvgMountGeo: createRoundedBox(0.044, 0.052, 0.028, 0.008, 1),
    earcupGeo: new THREE.CylinderGeometry(0.038, 0.038, 0.032, 14),
    earGeo: new THREE.SphereGeometry(0.021, 10, 8),
    micBoomGeo: createRoundedBox(0.008, 0.008, 0.09, 0.003, 1),
    visorLensGeo: createRoundedBox(0.145, 0.052, 0.048, 0.018, 2),
    visorFrameGeo: createRoundedBox(0.154, 0.060, 0.042, 0.018, 2),
    balaclavaGeo: new THREE.CylinderGeometry(0.088, 0.076, 0.105, 18),
    hairCapGeo: new THREE.SphereGeometry(0.097, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
    shemaghCollarGeo: new THREE.TorusGeometry(0.082, 0.034, 10, 20),
    headbandGeo: new THREE.CylinderGeometry(0.096, 0.096, 0.034, 20, 1, true),
    eyeGeo: new THREE.SphereGeometry(0.011, 10, 8),
    browGeo: createRoundedBox(0.028, 0.006, 0.01, 0.002, 1),
    mzTex: createMuzzleTexture(),
  };

  return cachedKit;
}

function orientBetween(
  mesh: THREE.Object3D,
  fromWorld: THREE.Vector3,
  toWorld: THREE.Vector3,
  boneWorldQuatInv: THREE.Quaternion,
  boneWorldPos: THREE.Vector3
): number {
  const worldVec = toWorld.clone().sub(fromWorld);
  const len = worldVec.length();
  const midWorld = fromWorld.clone().add(toWorld).multiplyScalar(0.5);
  const localMid = midWorld.sub(boneWorldPos).applyQuaternion(boneWorldQuatInv);
  mesh.position.copy(localMid);
  if (len > 1e-4) {
    const localDir = worldVec.normalize().applyQuaternion(boneWorldQuatInv).normalize();
    mesh.quaternion.setFromUnitVectors(UP, localDir);
  }
  return len;
}

function addAlignedToBone(
  bone: THREE.Bone,
  WqInv: THREE.Quaternion
): THREE.Group {
  const g = new THREE.Group();
  g.quaternion.copy(WqInv);
  bone.add(g);
  return g;
}

const _alignX = new THREE.Vector3();
const _alignY = new THREE.Vector3();
const _alignZ = new THREE.Vector3();
const _alignM = new THREE.Matrix4();

/** Places a Y-axis (+Y proximal .. -Y distal, +Z anterior) sculpted limb cleanly inside a world-aligned bone mount. */
function orientInAlignedMount(
  mount: THREE.Group,
  mesh: THREE.Object3D,
  fromWorld: THREE.Vector3,
  toWorld: THREE.Vector3
) {
  _alignY.copy(fromWorld).sub(toWorld);
  const len = _alignY.length();
  mesh.position.copy(toWorld).sub(fromWorld).multiplyScalar(0.5);
  if (len > 1e-4) {
    _alignY.divideScalar(len);
    _alignZ.copy(ZZ).addScaledVector(_alignY, -_alignY.z);
    if (_alignZ.lengthSq() < 1e-5) _alignZ.set(0, 1, 0);
    _alignZ.normalize();
    _alignX.crossVectors(_alignY, _alignZ).normalize();
    _alignM.makeBasis(_alignX, _alignY, _alignZ);
    mesh.quaternion.setFromRotationMatrix(_alignM);
  }
  mount.add(mesh);
}

export function createArticulatedSoldier(
  type: 'R' | 'A' | 'S',
  team: Team,
  fpv: boolean,
  meta: SoldierMeta,
  weaponModels: Record<string, THREE.Object3D>,
  variant = 0
): SoldierRig {
  const kit = getSharedKit();
  const n = meta.par.length;
  const bones: THREE.Bone[] = [];
  const Wq: THREE.Quaternion[] = [];
  const WqInv: THREE.Quaternion[] = [];
  const Pb: THREE.Vector3[] = [];
  const Wm: THREE.Matrix4[] = [];
  const aw: (THREE.Quaternion | undefined)[] = [];
  const q0: THREE.Quaternion[] = [];

  for (let i = 0; i < n; i++) {
    const b = new THREE.Bone();
    const M = new THREE.Matrix4().fromArray(meta.loc[i]);
    M.decompose(b.position, b.quaternion, b.scale);
    bones.push(b);
    q0.push(b.quaternion.clone());
    if (meta.par[i] >= 0) bones[meta.par[i]].add(b);
    const w = meta.par[i] >= 0 ? Wm[meta.par[i]].clone().multiply(M) : M.clone();
    Wm.push(w);
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    w.decompose(p, q, sc);
    Pb.push(p);
    Wq.push(q);
    WqInv.push(q.clone().invert());
  }

  const root = new THREE.Group();
  root.add(bones[0]);

  const isCT = team === 'CT';
  const vIdx = Math.abs(variant | 0);
  const skinMat = kit.skinMats[vIdx % kit.skinMats.length];
  const hairMat = kit.hairMats[(vIdx >> 1) % kit.hairMats.length];
  const uniformMat = isCT
    ? kit.ctUniformMats[vIdx % kit.ctUniformMats.length]
    : kit.tJacketMats[vIdx % kit.tJacketMats.length];
  const pantsMat = isCT ? uniformMat : kit.tPantsMat;
  const vestMat = isCT ? kit.ctVestMat : kit.tRigMat;
  const gloveMat = isCT ? kit.ctGloveMat : kit.darkGearMat;
  const bootMat = isCT ? kit.bootBlackMat : kit.tBootMat;
  const shemaghMat = kit.tShemaghMats[vIdx % kit.tShemaghMats.length];
  const headbandMat = kit.tHeadbandMats[(vIdx + 1) % kit.tHeadbandMats.length];

  const markMesh = (m: THREE.Mesh, isHead = false) => {
    m.castShadow = !fpv;
    m.receiveShadow = !fpv;
    m.userData.isHead = isHead;
    return m;
  };

  // === BUILD SCULPTED ANATOMICAL BODY PARTS ONTO SKELETON BONES ===

  // 1. Arms, Forearms, Aligned Palms & Articulated Finger Phalanges (both 3rd-person and FPV)
  const attachArmLimb = (
    clavIdx: number,
    shIdx: number,
    elIdx: number,
    wrIdx: number,
    sideSign: number
  ) => {
    if (!fpv) {
      // Broad trapezius/clavicle yoke filling shoulder-to-neck transition
      const clLen = Pb[clavIdx].distanceTo(Pb[shIdx]);
      const clGeo = createTaperedLimb(0.104, 0.095, 0.088, clLen * 1.24, 10);
      const clMesh = markMesh(new THREE.Mesh(clGeo, uniformMat));
      orientBetween(clMesh, Pb[clavIdx], Pb[shIdx], WqInv[clavIdx], Pb[clavIdx]);
      bones[clavIdx].add(clMesh);
    }

    // Muscular upper arm (deltoid, biceps, triceps): bone shIdx -> elIdx inside world-aligned mount
    const uaLen = Pb[shIdx].distanceTo(Pb[elIdx]);
    const uaMount = addAlignedToBone(bones[shIdx], WqInv[shIdx]);
    const uaKey = `ua_${sideSign}_${uaLen.toFixed(3)}`;
    const uaGeo = getCachedLimbGeo(uaKey, () => createSculptedUpperArmGeo(uaLen * 1.12, sideSign));
    const uaMesh = markMesh(new THREE.Mesh(uaGeo, uniformMat));
    orientInAlignedMount(uaMount, uaMesh, Pb[shIdx], Pb[elIdx]);

    if (!fpv) {
      const shCap = markMesh(new THREE.Mesh(kit.shoulderCapGeo, uniformMat));
      shCap.scale.set(1.06, 0.96, 1.02);
      uaMount.add(shCap);

      // Shoulder tactical armor pad + bright team/role chevron armband
      const dirToElbow = Pb[elIdx].clone().sub(Pb[shIdx]);
      const pad = markMesh(
        new THREE.Mesh(createRoundedBox(0.056, 0.115, 0.115, 0.016, 1), vestMat)
      );
      pad.position.set(sideSign * 0.072, -uaLen * 0.16, 0);
      uaMount.add(pad);

      const armband = markMesh(
        new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.080, 0.055, 14), kit.chevronAccentMat)
      );
      armband.userData.isChevron = true;
      armband.position.copy(dirToElbow.clone().multiplyScalar(0.42));
      armband.quaternion.setFromUnitVectors(UP, dirToElbow.clone().normalize());
      uaMount.add(armband);

      // Raised chevron V-bars on outer upper arm
      for (const zOff of [-0.016, 0.016]) {
        const chevBar = markMesh(
          new THREE.Mesh(createRoundedBox(0.018, 0.042, 0.012, 0.003, 1), kit.chevronAccentMat)
        );
        chevBar.userData.isChevron = true;
        chevBar.position.set(sideSign * 0.086, -uaLen * 0.42, zOff);
        chevBar.rotation.x = zOff < 0 ? 0.55 : -0.55;
        uaMount.add(chevBar);
      }
    }

    // Thick elbow cap
    const elCap = markMesh(new THREE.Mesh(kit.elbowCapGeo, isCT ? uniformMat : skinMat));
    bones[elIdx].add(elCap);

    // Muscular forearm (brachioradialis swell, flexor tendon taper & wrist flare): bone elIdx -> wrIdx
    const faLen = Pb[elIdx].distanceTo(Pb[wrIdx]);
    const faMat = isCT ? uniformMat : skinMat;
    const faMount = addAlignedToBone(bones[elIdx], WqInv[elIdx]);
    const faKey = `fa_${sideSign}_${faLen.toFixed(3)}`;
    const faGeo = getCachedLimbGeo(faKey, () => createSculptedForearmGeo(faLen * 1.09, sideSign));
    const faMesh = markMesh(new THREE.Mesh(faGeo, faMat));
    orientInAlignedMount(faMount, faMesh, Pb[elIdx], Pb[wrIdx]);

    const dirToWrist = Pb[wrIdx].clone().sub(Pb[elIdx]);
    if (!isCT) {
      const roll = markMesh(
        new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.076, 0.082, 12), uniformMat)
      );
      roll.position.copy(dirToWrist.clone().multiplyScalar(0.18));
      roll.quaternion.setFromUnitVectors(UP, dirToWrist.clone().normalize());
      faMount.add(roll);
    } else {
      const cuff = markMesh(
        new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.052, 0.042, 12), kit.darkGearMat)
      );
      cuff.position.copy(dirToWrist.clone().multiplyScalar(0.86));
      cuff.quaternion.setFromUnitVectors(UP, dirToWrist.clone().normalize());
      faMount.add(cuff);
    }

    // Align palm strictly along actual skeleton knuckle axes in bind pose (wrIdx -> midKnuckle)
    const isLeft = wrIdx === 15;
    const idxKnuckle = isLeft ? 20 : 43;
    const midKnuckle = isLeft ? 24 : 47;
    const pnkKnuckle = isLeft ? 32 : 55;

    const palmFwd = Pb[midKnuckle].clone().sub(Pb[wrIdx]).normalize();
    const acrossRaw = Pb[idxKnuckle].clone().sub(Pb[pnkKnuckle]);
    const palmX = acrossRaw.clone().multiplyScalar(isLeft ? 1 : -1).normalize();
    const palmUp = new THREE.Vector3().crossVectors(palmFwd, palmX).normalize();
    palmX.crossVectors(palmUp, palmFwd).normalize();

    const palmGroup = new THREE.Group();
    const handBasis = new THREE.Matrix4().makeBasis(palmX, palmUp, palmFwd);
    palmGroup.quaternion.copy(WqInv[wrIdx]).multiply(new THREE.Quaternion().setFromRotationMatrix(handBasis));
    bones[wrIdx].add(palmGroup);

    const palmMesh = markMesh(new THREE.Mesh(isLeft ? kit.glovePalmLGeo : kit.glovePalmRGeo, gloveMat));
    palmMesh.position.set(0, 0, 0.036);
    palmGroup.add(palmMesh);

    if (isCT) {
      const guard = markMesh(new THREE.Mesh(kit.knuckleBarGeo, kit.darkGearMat));
      guard.position.set(0, 0.017, 0.064);
      palmGroup.add(guard);
    }
    for (let k = 0; k < 4; k++) {
      const pod = markMesh(new THREE.Mesh(kit.knucklePodGeo, isCT ? kit.darkGearMat : gloveMat));
      pod.scale.set(0.95, 0.78, 1.05);
      pod.position.set((-0.026 + k * 0.0175) * (isLeft ? 1 : -1), 0.017, 0.067 - k * 0.0025);
      palmGroup.add(pod);
    }

    // Articulated D-profile finger phalanges bound directly to skeleton finger bones
    const tipMat = isCT ? gloveMat : skinMat;
    const attachFinger = (chain: number[], baseR: number) => {
      for (let j = 0; j < chain.length - 1; j++) {
        const b0 = chain[j];
        const b1 = chain[j + 1];
        const segLen = Pb[b0].distanceTo(Pb[b1]);
        if (segLen < 0.005) continue;
        const rSeg = baseR * (1 - j * 0.13);
        const isDistal = j === chain.length - 2;
        const phKey = `ph_${rSeg.toFixed(4)}_${segLen.toFixed(3)}_${isDistal ? 1 : 0}`;
        const fGeo = getCachedLimbGeo(phKey, () => {
          const g = createSculptedPhalanxGeo(segLen * 1.15, rSeg, isDistal);
          g.rotateX(Math.PI / 2);
          g.translate(0, -segLen * 1.15 * 0.5, 0);
          return g;
        });
        const fMesh = markMesh(new THREE.Mesh(fGeo, j >= 1 ? tipMat : gloveMat));
        orientBetween(fMesh, Pb[b0], Pb[b1], WqInv[b0], Pb[b0]);
        bones[b0].add(fMesh);
      }
    };

    const base = isLeft ? 16 : 39;
    attachFinger([base, base + 1, base + 2], 0.0114); // Thumb
    attachFinger([base + 4, base + 5, base + 6], 0.0092); // Index
    attachFinger([base + 8, base + 9, base + 10], 0.0095); // Middle
    attachFinger([base + 12, base + 13, base + 14], 0.0088); // Ring
    attachFinger([base + 16, base + 17, base + 18], 0.0080); // Pinky

    // Metacarpal bridges from palm wrist to index/pinky bases + 1st dorsal interosseous thumb web
    for (const kn of [base + 4, base + 16]) {
      const knBone = bones[kn - 1];
      const mLen = Pb[wrIdx].distanceTo(Pb[kn]);
      const mGeo = getCachedLimbGeo(`mc_${mLen.toFixed(3)}`, () => createTaperedLimb(0.013, 0.014, 0.016, mLen * 0.92, 7));
      const mMesh = markMesh(new THREE.Mesh(mGeo, gloveMat));
      orientBetween(mMesh, Pb[wrIdx], Pb[kn], WqInv[kn - 1], Pb[kn - 1]);
      knBone.add(mMesh);
    }

    const tbLen = Pb[wrIdx].distanceTo(Pb[base + 1]);
    const tbGeo = getCachedLimbGeo(`tb_${tbLen.toFixed(3)}`, () => createTaperedLimb(0.015, 0.018, 0.019, tbLen * 0.88, 8));
    const tbMesh = markMesh(new THREE.Mesh(tbGeo, gloveMat));
    orientBetween(tbMesh, Pb[wrIdx], Pb[base + 1], WqInv[base], Pb[base]);
    bones[base].add(tbMesh);
  };

  attachArmLimb(12, 13, 14, 15, 1);
  attachArmLimb(35, 36, 37, 38, -1);

  if (!fpv) {
    // 2. Pelvis & Tactical Belt (bone 1)
    const pelvisMount = addAlignedToBone(bones[1], WqInv[1]);
    const pelvisMesh = markMesh(new THREE.Mesh(kit.pelvisGeo, pantsMat));
    pelvisMesh.position.set(0, -0.08, 0.01);
    pelvisMount.add(pelvisMesh);

    const beltMesh = markMesh(new THREE.Mesh(kit.beltGeo, kit.darkGearMat));
    beltMesh.position.set(0, -0.01, 0.01);
    pelvisMount.add(beltMesh);

    const buckle = markMesh(new THREE.Mesh(createRoundedBox(0.062, 0.042, 0.022, 0.006, 1), kit.metalMat));
    buckle.position.set(0, -0.01, 0.132);
    pelvisMount.add(buckle);

    // 3. Abdomen (bone 8 -> 9) and Broad Thoracic Chest, Plate Carrier Vest, Chevrons & Gear (bone 9)
    const abdomenMesh = markMesh(new THREE.Mesh(kit.abdomenGeo, uniformMat));
    orientBetween(abdomenMesh, Pb[8], Pb[9], WqInv[8], Pb[8]);
    abdomenMesh.scale.set(1.18, 1.0, 0.90);
    bones[8].add(abdomenMesh);

    const chestMount = addAlignedToBone(bones[9], WqInv[9]);
    const chest = markMesh(new THREE.Mesh(kit.chestGeo, uniformMat));
    chest.position.set(0, 0.055, -0.005);
    chestMount.add(chest);

    const vestFront = markMesh(new THREE.Mesh(kit.vestFrontGeo, vestMat));
    vestFront.position.set(0, 0.045, 0.118);
    chestMount.add(vestFront);

    const vestBack = markMesh(new THREE.Mesh(kit.vestBackGeo, vestMat));
    vestBack.position.set(0, 0.045, -0.122);
    chestMount.add(vestBack);

    // High-contrast Chest Chevron Strip + Back Team/Role Plate Band (always crisp team ID)
    const chestChevronBar = markMesh(
      new THREE.Mesh(createRoundedBox(0.24, 0.036, 0.018, 0.005, 1), kit.chevronAccentMat)
    );
    chestChevronBar.userData.isChevron = true;
    chestChevronBar.position.set(0, 0.132, 0.168);
    chestMount.add(chestChevronBar);

    const backChevronBar = markMesh(
      new THREE.Mesh(createRoundedBox(0.22, 0.038, 0.018, 0.005, 1), kit.chevronAccentMat)
    );
    backChevronBar.userData.isChevron = true;
    backChevronBar.position.set(0, 0.132, -0.218);
    chestMount.add(backChevronBar);

    const pack = markMesh(new THREE.Mesh(kit.backpackGeo, isCT ? vestMat : kit.darkGearMat));
    pack.position.set(0, 0.035, -0.178);
    chestMount.add(pack);

    for (const sx of [-0.132, 0.132]) {
      const strap = markMesh(new THREE.Mesh(kit.strapGeo, vestMat));
      strap.position.set(sx, 0.195, -0.005);
      chestMount.add(strap);
    }

    // 3 Rifle Magazine Pouches across chest
    for (let px = -1; px <= 1; px++) {
      const pouch = markMesh(new THREE.Mesh(kit.pouchGeo, isCT ? vestMat : kit.darkGearMat));
      pouch.position.set(px * 0.095, -0.012, 0.165);
      chestMount.add(pouch);
    }

    // Tactical Radio + Antenna on left chest/shoulder
    const radio = markMesh(new THREE.Mesh(createRoundedBox(0.050, 0.096, 0.038, 0.008, 1), kit.darkGearMat));
    radio.position.set(0.155, 0.105, 0.130);
    chestMount.add(radio);
    const antenna = markMesh(new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, 0.145, 6), kit.darkGearMat));
    antenna.position.set(0.165, 0.198, 0.130);
    chestMount.add(antenna);

    // 4. Sculpted Anatomical Head, Eyes, Ears, Gear & Helmet (bone 10)
    const headMount = addAlignedToBone(bones[10], WqInv[10]);

    const neck = markMesh(new THREE.Mesh(kit.neckGeo, isCT ? kit.darkGearMat : skinMat), true);
    neck.position.set(0, 0.038, 0.006);
    headMount.add(neck);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.145, 0.018);
    headMount.add(headGroup);

    const sculptedHead = markMesh(
      new THREE.Mesh(isCT ? kit.headGeoCT : kit.headGeoT, skinMat),
      true
    );
    headGroup.add(sculptedHead);

    // Eyes & eyebrows nestled precisely inside orbital sockets (eyeY = 0.018)
    for (const side of [-1, 1]) {
      const eye = markMesh(new THREE.Mesh(kit.eyeGeo, kit.eyeWhiteMat), true);
      eye.position.set(side * 0.033, 0.018, 0.077);
      headGroup.add(eye);

      const iris = markMesh(new THREE.Mesh(kit.eyeGeo, kit.irisMat), true);
      iris.scale.setScalar(0.54);
      iris.position.set(side * 0.033, 0.018, 0.083);
      headGroup.add(iris);

      const pupil = markMesh(new THREE.Mesh(kit.eyeGeo, kit.darkGearMat), true);
      pupil.scale.setScalar(0.28);
      pupil.position.set(side * 0.033, 0.018, 0.086);
      headGroup.add(pupil);

      const brow = markMesh(new THREE.Mesh(kit.browGeo, hairMat), true);
      brow.position.set(side * 0.033, 0.037, 0.087);
      brow.rotation.z = side * -0.08;
      headGroup.add(brow);
    }

    if (isCT) {
      const mask = markMesh(new THREE.Mesh(kit.balaclavaGeo, kit.darkGearMat), true);
      mask.position.set(0, -0.036, 0.004);
      headGroup.add(mask);

      const helmet = markMesh(new THREE.Mesh(kit.helmetDomeGeo, kit.ctHelmetMat), true);
      helmet.position.set(0, 0.026, -0.004);
      helmet.rotation.x = -0.08;
      headGroup.add(helmet);

      const rim = markMesh(new THREE.Mesh(kit.helmetRimGeo, kit.darkGearMat), true);
      rim.rotation.x = Math.PI / 2 - 0.08;
      rim.position.set(0, 0.012, -0.004);
      headGroup.add(rim);

      const helmetStripe = markMesh(
        new THREE.Mesh(new THREE.TorusGeometry(0.122, 0.009, 8, 24), kit.chevronAccentMat),
        true
      );
      helmetStripe.userData.isChevron = true;
      helmetStripe.rotation.x = Math.PI / 2 - 0.08;
      helmetStripe.position.set(0, 0.036, -0.004);
      headGroup.add(helmetStripe);

      const nvg = markMesh(new THREE.Mesh(kit.nvgMountGeo, kit.metalMat), true);
      nvg.position.set(0, 0.068, 0.106);
      headGroup.add(nvg);

      for (const side of [-1, 1]) {
        const cup = markMesh(new THREE.Mesh(kit.earcupGeo, kit.darkGearMat), true);
        cup.rotation.z = Math.PI / 2;
        cup.position.set(side * 0.102, 0.008, -0.004);
        headGroup.add(cup);
      }

      // Comms boom microphone on left cheek
      const mic = markMesh(new THREE.Mesh(kit.micBoomGeo, kit.darkGearMat), true);
      mic.position.set(0.082, -0.024, 0.048);
      mic.rotation.set(0.25, -0.58, 0);
      headGroup.add(mic);

      const vFrame = markMesh(new THREE.Mesh(kit.visorFrameGeo, kit.darkGearMat), true);
      vFrame.position.set(0, 0.021, 0.088);
      headGroup.add(vFrame);

      const vLens = markMesh(new THREE.Mesh(kit.visorLensGeo, kit.ctVisorMat), true);
      vLens.position.set(0, 0.021, 0.092);
      headGroup.add(vLens);
    } else {
      for (const side of [-1, 1]) {
        const ear = markMesh(new THREE.Mesh(kit.earGeo, skinMat), true);
        ear.scale.set(0.55, 1.0, 0.72);
        ear.position.set(side * 0.090, 0.008, -0.006);
        headGroup.add(ear);
      }

      const hair = markMesh(new THREE.Mesh(kit.hairCapGeo, hairMat), true);
      hair.position.set(0, 0.026, -0.006);
      headGroup.add(hair);

      const headband = markMesh(new THREE.Mesh(kit.headbandGeo, kit.chevronAccentMat), true);
      headband.userData.isChevron = true;
      headband.position.set(0, 0.056, -0.004);
      headGroup.add(headband);

      const shemagh = markMesh(new THREE.Mesh(kit.shemaghCollarGeo, shemaghMat), true);
      shemagh.rotation.x = Math.PI / 2 + 0.1;
      shemagh.position.set(0, -0.072, 0.002);
      headGroup.add(shemagh);

      if (type === 'S') {
        const shades = markMesh(new THREE.Mesh(kit.visorLensGeo, kit.chevronAccentMat), true);
        shades.userData.isChevron = true;
        shades.scale.set(0.95, 0.78, 0.85);
        shades.position.set(0, 0.020, 0.089);
        headGroup.add(shades);
      }
    }

    // 5. Anatomical Thighs, Sculpted Knees & Guards, Muscular Calves & Multi-Part Combat Boots
    const attachLegLimb = (hipIdx: number, kneeIdx: number, ankleIdx: number, sideSign: number) => {
      const thLen = Pb[hipIdx].distanceTo(Pb[kneeIdx]);
      const thMount = addAlignedToBone(bones[hipIdx], WqInv[hipIdx]);
      const thGeo = getCachedLimbGeo(`th_${sideSign}_${thLen.toFixed(3)}`, () =>
        createSculptedThighGeo(thLen * 1.12, sideSign)
      );
      const thMesh = markMesh(new THREE.Mesh(thGeo, pantsMat));
      orientInAlignedMount(thMount, thMesh, Pb[hipIdx], Pb[kneeIdx]);

      const hipCap = markMesh(new THREE.Mesh(kit.hipCapGeo, pantsMat));
      bones[hipIdx].add(hipCap);

      // Tactical holster on right thigh (sideSign < 0)
      if (sideSign < 0) {
        const holster = markMesh(new THREE.Mesh(kit.holsterGeo, kit.darkGearMat));
        holster.position.set(-0.122, -thLen * 0.44, 0.012);
        thMount.add(holster);
      }

      // Sculpted Knee Condyles/Patella + Multi-part Tactical Knee Pad & Retention Straps
      const kneeMount = addAlignedToBone(bones[kneeIdx], WqInv[kneeIdx]);
      const kneeCap = markMesh(new THREE.Mesh(sideSign > 0 ? kit.kneeCapLGeo : kit.kneeCapRGeo, pantsMat));
      kneeMount.add(kneeCap);

      const kneeCushion = markMesh(new THREE.Mesh(kit.kneeCushionGeo, vestMat));
      kneeCushion.position.set(sideSign * 0.004, 0.004, 0.064);
      kneeMount.add(kneeCushion);

      const kneePad = markMesh(new THREE.Mesh(kit.kneePadGeo, kit.darkGearMat));
      kneePad.position.set(sideSign * 0.005, 0.004, 0.082);
      kneeMount.add(kneePad);

      for (const sy of [-0.052, 0.046]) {
        const strap = markMesh(new THREE.Mesh(kit.kneeStrapGeo, kit.darkGearMat));
        strap.rotation.x = Math.PI / 2;
        strap.scale.set(1.06, 1.0, 0.85);
        strap.position.set(0, sy, -0.002);
        kneeMount.add(strap);
      }

      // Anatomical Calf (gastrocnemius twin-heads, shin crest, Achilles & malleolus ankle bones)
      const caLen = Pb[kneeIdx].distanceTo(Pb[ankleIdx]);
      const caMount = addAlignedToBone(bones[kneeIdx], WqInv[kneeIdx]);
      const caGeo = getCachedLimbGeo(`ca_${sideSign}_${caLen.toFixed(3)}`, () =>
        createSculptedCalfGeo(caLen * 1.10, sideSign)
      );
      const caMesh = markMesh(new THREE.Mesh(caGeo, pantsMat));
      orientInAlignedMount(caMount, caMesh, Pb[kneeIdx], Pb[ankleIdx]);

      // 5-Part Anatomical Tactical Combat Boot (sole strictly grounded at y = -0.111)
      const bootParts = sideSign > 0 ? kit.bootPartsL : kit.bootPartsR;
      const bootMount = addAlignedToBone(bones[ankleIdx], WqInv[ankleIdx]);

      const shaft = markMesh(new THREE.Mesh(bootParts.shaftGeo, bootMat));
      shaft.position.set(0, -0.006, 0.0);
      bootMount.add(shaft);

      const heel = markMesh(new THREE.Mesh(bootParts.heelGeo, bootMat));
      heel.position.set(0, -0.066, -0.022);
      bootMount.add(heel);

      const vamp = markMesh(new THREE.Mesh(bootParts.vampGeo, bootMat));
      vamp.rotation.x = -Math.PI * 0.5 + 0.14;
      vamp.position.set(0, -0.062, 0.045);
      bootMount.add(vamp);

      const tongue = markMesh(new THREE.Mesh(kit.bootTongueGeo, kit.darkGearMat));
      tongue.rotation.x = 0.42;
      tongue.position.set(0, -0.036, 0.048);
      bootMount.add(tongue);

      const toeCap = markMesh(new THREE.Mesh(bootParts.toeGeo, kit.bootBlackMat));
      toeCap.position.set(sideSign * 0.003, -0.068, 0.128);
      bootMount.add(toeCap);

      const sole = markMesh(new THREE.Mesh(bootParts.soleGeo, kit.bootBlackMat));
      sole.position.set(0, -0.096, 0.0);
      bootMount.add(sole);
    };

    attachLegLimb(2, 3, 4, 1);
    attachLegLimb(5, 6, 7, -1);
  }

  // === WEAPON MOUNT & MUZZLE FLASH ===
  const gg = new THREE.Group();
  const mzMat = new THREE.MeshBasicMaterial({
    map: kit.mzTex,
    color: 0xffd875,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const mz = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.38), mzMat);
  mz.visible = false;
  mz.raycast = () => {};
  gg.add(mz);
  root.add(gg);
  gg.rotation.order = 'YXZ';

  let mdl: THREE.Object3D | null = null;
  let cur: {
    one: boolean;
    h?: HoldPose;
    L: number;
    cls?: string;
    knife?: boolean;
    c?: number;
    rg?: number;
    ry?: number;
  } = { one: false, h: HOLD.usp, L: 0.3 };

  const lt = fpv ? new THREE.PointLight(0xffbe55, 0, 7, 2) : null;
  if (lt) gg.add(lt);

  const rx = (a: number) => new THREE.Quaternion().setFromAxisAngle(AXX, a);
  const I = new THREE.Quaternion();
  const H1 = new THREE.Vector3();
  const H2 = new THREE.Vector3();

  const Pc = Pb.map((p) => p.clone());
  const Qc = Wq.map((q) => q.clone());
  const isUp = new Uint8Array(n);
  const isLo = new Uint8Array(n);
  for (let i = 1; i < n; i++) {
    let a = i;
    while (a >= 0 && a !== 8 && a !== 1) a = meta.par[a];
    if (a === 8) isUp[i] = 1;
    else if (a === 1) isLo[i] = 1;
  }

  const QT = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _p8 = new THREE.Vector3();

  function setW(i: number, qd: THREE.Quaternion) {
    const pi = meta.par[i];
    const a = qd.clone().multiply(Qc[i]);
    aw[i] = a;
    const pq = pi >= 0 ? (aw[pi] || Qc[pi]).clone().invert() : null;
    bones[i].quaternion.copy(pq ? pq.multiply(a) : a);
  }

  function frame(off: THREE.Vector3, Qp: THREE.Quaternion, Qt: THREE.Quaternion) {
    const p0 = Pb[0];
    QT.copy(Qt);
    aw.length = 0;
    _p8.copy(Pb[8]).sub(p0).applyQuaternion(Qp).add(p0).add(off);
    Pc[0].copy(p0).add(off);
    Qc[0].copy(Qp).multiply(Wq[0]);
    for (let i = 1; i < n; i++) {
      if (isUp[i]) {
        Pc[i].copy(Pb[i]).sub(Pb[8]).applyQuaternion(Qt).add(_p8);
        Qc[i].copy(Qt).multiply(Wq[i]);
      } else if (isLo[i]) {
        Pc[i].copy(Pb[i]).sub(p0).applyQuaternion(Qp).add(p0).add(off);
        Qc[i].copy(Qp).multiply(Wq[i]);
      }
    }
    bones[0].position.copy(Pc[0]);
    setW(0, I);
    setW(8, I);
  }

  function arm(sh: number, el: number, wr: number, H: THREE.Vector3, hint: THREE.Vector3, side: number, pn?: THREE.Vector3 | null) {
    const S = Pc[sh];
    const E0 = Pc[el];
    const W0 = Pc[wr];
    const l1 = S.distanceTo(E0);
    const l2 = E0.distanceTo(W0);
    const dg = H.clone().sub(S);
    const dl0 = dg.length() || 1e-3;
    dg.divideScalar(dl0);
    const Hw = H.clone().addScaledVector(dg, -0.06);
    const dv = Hw.clone().sub(S);
    const dl = dv.length() || 1e-3;
    const d = Math.min(Math.max(dl, Math.abs(l1 - l2) + 0.001), l1 + l2 - 0.001);
    const dr = dv.divideScalar(dl);
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
    const ht = hint.clone().addScaledVector(dr, -hint.dot(dr)).normalize();
    const El = S.clone().addScaledVector(dr, a).addScaledVector(ht, h);
    const Hh = S.clone().addScaledVector(dr, d);
    const q1 = new THREE.Quaternion().setFromUnitVectors(E0.clone().sub(S).normalize(), El.clone().sub(S).normalize());
    const q2 = new THREE.Quaternion().setFromUnitVectors(W0.clone().sub(E0).normalize(), Hh.clone().sub(El).normalize());
    const ax = Hh.clone().sub(El).normalize();
    const n0 = new THREE.Vector3(0, -1, 0).applyQuaternion(QT).applyQuaternion(q2);
    const nt = pn || new THREE.Vector3(side, -0.25, 0);
    const pa = n0.clone().addScaledVector(ax, -n0.dot(ax)).normalize();
    const pb = nt.clone().addScaledVector(ax, -nt.dot(ax)).normalize();
    let phi = Math.atan2(new THREE.Vector3().crossVectors(pa, pb).dot(ax), pa.dot(pb));
    phi = Math.max(-1.9, Math.min(1.9, phi));
    const u = El.clone().sub(S).normalize();
    setW(sh, new THREE.Quaternion().setFromAxisAngle(u, 0.35 * phi).multiply(q1));
    setW(el, new THREE.Quaternion().setFromAxisAngle(ax, phi).multiply(q2));
  }

  const LR = Pb[2].distanceTo(Pb[3]) + Pb[3].distanceTo(Pb[4]) - 0.008;
  const H0 = Pb[2].y - Pb[4].y;
  const ANK = Pb[4].y;
  const BZ = Pb[4].z;

  // Twist-locked orthonormal basis 2-bone leg IK (mirrors Neon-Drive biomechanicsIK.ts)
  const _legBindM = new THREE.Matrix4();
  const _legTgtM = new THREE.Matrix4();
  const _legBindInvM = new THREE.Matrix4();
  const _legSide = new THREE.Vector3();
  const _legBy = new THREE.Vector3();
  const _legBx = new THREE.Vector3();
  const _legBz = new THREE.Vector3();
  const _legTy = new THREE.Vector3();
  const _legTx = new THREE.Vector3();
  const _legTz = new THREE.Vector3();
  const _legFootAx = new THREE.Vector3();
  const QFT = new THREE.Quaternion();

  function twistLockedSegQuat(
    bindFrom: THREE.Vector3,
    bindTo: THREE.Vector3,
    tgtFrom: THREE.Vector3,
    tgtTo: THREE.Vector3,
    sagittalSide: THREE.Vector3
  ): THREE.Quaternion {
    _legBy.copy(bindFrom).sub(bindTo).normalize();
    _legBx.copy(sagittalSide).addScaledVector(_legBy, -sagittalSide.dot(_legBy));
    if (_legBx.lengthSq() < 1e-6) _legBx.set(1, 0, 0);
    _legBx.normalize();
    _legBz.crossVectors(_legBx, _legBy).normalize();
    _legBindM.makeBasis(_legBx, _legBy, _legBz);

    _legTy.copy(tgtFrom).sub(tgtTo).normalize();
    _legTx.copy(sagittalSide).addScaledVector(_legTy, -sagittalSide.dot(_legTy));
    if (_legTx.lengthSq() < 1e-6) _legTx.copy(_legBx);
    _legTx.normalize();
    _legTz.crossVectors(_legTx, _legTy).normalize();
    _legTgtM.makeBasis(_legTx, _legTy, _legTz);

    _legBindInvM.copy(_legBindM).transpose();
    _legTgtM.multiply(_legBindInvM);
    return new THREE.Quaternion().setFromRotationMatrix(_legTgtM);
  }

  const _legFlatQ = new THREE.Quaternion();
  const _legQpInv = new THREE.Quaternion();

  function leg(
    th: number,
    kn: number,
    ft: number,
    T: THREE.Vector3,
    hint: THREE.Vector3,
    pitch: number,
    pelvisHeadingQ: THREE.Quaternion,
    pelvisFullQ: THREE.Quaternion
  ) {
    const S = Pc[th];
    const E0 = Pc[kn];
    const W0 = Pc[ft];
    const l1 = S.distanceTo(E0);
    const l2 = E0.distanceTo(W0);
    const dv = T.clone().sub(S);
    const dl = dv.length() || 1e-3;
    // Prevent hyperextension snap while keeping upright standing height (minBendRad ~ 0.055 rad)
    const maxReach = Math.sqrt(l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(0.055));
    const minReach = Math.abs(l1 - l2) + 0.015;
    const d = Math.min(Math.max(dl, minReach), Math.min(l1 + l2 - 0.002, maxReach));
    const dr = dv.divideScalar(dl);
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
    const ht = hint.clone().addScaledVector(dr, -hint.dot(dr));
    if (ht.lengthSq() < 1e-6) ht.set(0, 0, 1).applyQuaternion(pelvisHeadingQ);
    ht.normalize();

    const El = S.clone().addScaledVector(dr, a).addScaledVector(ht, h);
    const Hh = S.clone().addScaledVector(dr, d);

    // Compute sagittal lateral axis perpendicular to leg plane (zero knee/ankle axial twist)
    _legSide.crossVectors(ht, dr);
    if (_legSide.lengthSq() < 1e-6) {
      _legSide.set(1, 0, 0).applyQuaternion(pelvisHeadingQ);
    } else {
      _legSide.normalize();
      // Keep positive alignment with pelvis heading +X so left/right basis never flips sign
      const px = _legFootAx.set(1, 0, 0).applyQuaternion(pelvisHeadingQ);
      if (_legSide.dot(px) < 0) _legSide.negate();
    }

    const q1 = twistLockedSegQuat(S, E0, S, El, _legSide);
    const q2 = twistLockedSegQuat(E0, W0, El, Hh, _legSide);
    setW(th, q1);
    setW(kn, q2);
    // Strip pelvic roll/pitch from ankle so combat boots plant flat on ground during stance while rocking sagittally around _legSide
    QFT.setFromAxisAngle(_legSide, pitch);
    _legQpInv.copy(pelvisFullQ).invert();
    _legFlatQ.copy(QFT).multiply(pelvisHeadingQ).multiply(_legQpInv);
    setW(ft, _legFlatQ);
  }

  const CR: Record<number, number[]> = { 42: [25, 35, 20], 46: [65, 75, 55], 50: [70, 80, 60], 54: [70, 80, 60] };
  const CL: Record<number, number[]> = { 42: [60, 70, 55], 46: [65, 75, 55], 50: [65, 75, 55], 54: [65, 75, 55] };
  const QC = new THREE.Quaternion();
  const curl = (first: number, angs: number[], side: number) => {
    for (let j = 0; j < 3; j++) {
      const i = first + j;
      if (!bones[i]) continue;
      const axl = ZZ.clone().applyQuaternion(Wq[i].clone().invert());
      bones[i].quaternion.copy(q0[i]).multiply(QC.setFromAxisAngle(axl, THREE.MathUtils.degToRad(angs[j] * side)));
    }
  };
  for (const f in CR) {
    curl(+f, CR[+f], 1);
    curl(+f - 23, CL[+f], -1);
  }

  // === GAIT CYCLE (Realistic Soldier Biomechanics: Weight Shift, Heel-Toe Roll, Loading Knee & Counter-Twist) ===
  const STY = { st: 1, bn: 1, ln: 0, ay: 0, wd: 0.118, cr: 0, sw: 0 };
  const GS = { ph: Math.random() * 6.28, vx: 0, vz: 0, w: 0, br: Math.random() * 6, fo: 0, hipYaw: 0 };
  const OFF = new THREE.Vector3();
  const QX = new THREE.Quaternion();
  const QY = new THREE.Quaternion();
  const QZ = new THREE.Quaternion();
  const QP = new THREE.Quaternion();
  const QPHead = new THREE.Quaternion();
  const QH = new THREE.Quaternion();
  const QTi = new THREE.Quaternion();
  const T1 = new THREE.Vector3();
  const HK = new THREE.Vector3();
  const VZ = new THREE.Vector3(0, 0, 1);

  const need = (fx: number, fz: number, hx: number, hz: number) =>
    Math.sqrt(Math.max(LR * LR - (fx - hx) * (fx - hx) - (fz - hz) * (fz - hz), 0)) - H0;

  function ph(u: number, L: number, duty: number, Hh: number, K: number) {
    u -= Math.floor(u);
    if (u < duty) {
      // Stance phase: crisp heel-strike dorsiflexion -> flat mid-stance -> toe-off plantarflexion & heel rise
      const s = u / duty;
      const pushT = s > 0.64 ? (s - 0.64) / 0.36 : 0;
      const pushEase = pushT * pushT * (3 - 2 * pushT);
      const heelRise = (0.024 + 0.018 * K) * pushEase;
      const strikePitch = -(0.27 + 0.08 * K);
      const pushPitch = 0.34 + 0.14 * K;
      const pitch =
        s < 0.18
          ? strikePitch * Math.pow(1 - s / 0.18, 1.35)
          : s > 0.64
          ? pushPitch * pushEase
          : 0;
      // Loading knee shock absorption curve peaking right after heel plant (s ~ 0.16)
      const loadShock = s < 0.36 ? Math.sin((s / 0.36) * Math.PI) : 0;
      const pos = L * (1 - 2 * s) + 0.04 * L * Math.sin(2 * Math.PI * s);
      return { pos, lift: heelRise, pitch, s, st: 1, loadShock };
    }
    const t = (u - duty) / (1 - duty);
    // Swing phase: toe trail at lift-off -> brisk knee drive clearance -> terminal swing heel-first prep
    const jerkU = t * t * t * (10 + t * (-15 + 6 * t));
    const lift = Hh * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.68)), 0.92);
    const pushRelease = (0.34 + 0.14 * K) * Math.max(0, 1 - t / 0.38);
    const strikePrepRaw = Math.max(0, Math.min(1, (t - 0.32) / 0.64));
    const strikePrepEase = strikePrepRaw * strikePrepRaw * (3 - 2 * strikePrepRaw);
    const pitch = pushRelease - (0.27 + 0.08 * K) * strikePrepEase;
    return { pos: -L + 2 * L * jerkU, lift, pitch, s: t, st: 0, loadShock: 0 };
  }

  function gait(dt: number, o: { vx?: number; vz?: number }, ap: number) {
    const s = GS;
    const kk = Math.min(1, dt * 8.5);
    s.vx += ((o.vx || 0) - s.vx) * kk;
    s.vz += ((o.vz || 0) - s.vz) * kk;
    const spd = Math.hypot(s.vx, s.vz);
    s.w += ((spd > 0.2 ? 1 : 0) - s.w) * Math.min(1, dt * 8.0);
    s.br += dt * 1.4;
    const W_ = s.w;
    const dx = spd > 1e-3 ? s.vx / spd : 0;
    const dz = spd > 1e-3 ? s.vz / spd : 1;

    // Align lower pelvis cleanly along travel vector (forward or controlled backpedal)
    let targetHipYaw = 0;
    let strideSign = 1;
    if (spd > 0.16) {
      const ang = Math.atan2(s.vx, s.vz);
      if (Math.cos(ang) >= -0.25) {
        targetHipYaw = Math.max(-0.85, Math.min(0.85, ang));
        strideSign = 1;
      } else {
        const backAng = Math.atan2(-s.vx, -s.vz);
        targetHipYaw = Math.max(-0.72, Math.min(0.72, backAng));
        strideSign = -1;
      }
    }
    s.hipYaw += (targetHipYaw * W_ - s.hipYaw) * Math.min(1, dt * 9.5);
    const sinH = Math.sin(s.hipYaw);
    const cosH = Math.cos(s.hipYaw);

    const K = Math.max(0, Math.min(1, (spd - 2.1) / 3.4));
    const L = Math.max(0.115, Math.min(0.38, (0.115 + 0.048 * spd) * Math.min(1.08, STY.st)));
    const duty = Math.max(0.48, Math.min(0.62, 0.62 - (spd - 1.2) * 0.03));
    const Hh = Math.max(0.028, Math.min(0.102, 0.028 + 0.0135 * spd));
    const phaseRate = (Math.PI * 2 * Math.min(spd, 6.6) * duty) / (2 * L);
    s.ph += phaseRate * dt * (W_ > 0.04 ? 1 : 0);
    const u = s.ph / (Math.PI * 2);
    const A = [ph(u, L, duty, Hh, K), ph(u + 0.5, L, duty, Hh, K)];

    const residualSide = Math.max(-0.022, Math.min(0.022, (dx * cosH - dz * sinH) * 0.022)) * W_;
    const p0x = Pb[0].x;
    const p0z = Pb[0].z;
    let off = 1e9;
    const tg = [];
    for (let i = 0; i < 2; i++) {
      const sx = i ? -1 : 1;
      const baseX = sx * STY.wd;
      const baseZ = BZ - p0z + (i ? -0.028 : 0.032) * (1 - W_);
      const bx = p0x + cosH * baseX + sinH * baseZ;
      const bz = p0z - sinH * baseX + cosH * baseZ;

      const hx0 = sx * Pb[2].x - p0x;
      const hz0 = Pb[2].z - p0z;
      const hx = p0x + cosH * hx0 + sinH * hz0;
      const hz = p0z - sinH * hx0 + cosH * hz0;

      const a = A[i];
      const stride = a.pos * strideSign * W_;
      const tx = bx + sinH * stride + cosH * residualSide;
      const tz = bz + cosH * stride - sinH * residualSide;
      const lift = a.lift * W_;
      const pit = a.pitch * W_ * strideSign;
      tg.push({ x: tx, y: ANK + lift, z: tz, p: pit, sx });
      if (a.st) off = Math.min(off, need(tx, tz, hx, hz));
    }
    const v = (u * 2) % 1;
    const sf = (v - 2 * duty) / (1 - 2 * duty);
    if (off > 1e8) off = s.fo + 0.005 * Math.sin(Math.PI * Math.max(0, Math.min(1, sf)));
    else s.fo = off;

    // Upright athletic posture: natural loading-response knee shock absorption + subtle mid-stance vault (no crouching!)
    const reachNeed = Math.min(0, Math.max(-0.078, off));
    const strideSquat = -(0.004 * W_ + 0.012 * K * W_);
    const loadShock = (0.011 + 0.016 * K) * Math.max(A[0].loadShock, A[1].loadShock) * W_;
    const stepBounce = (0.005 + 0.012 * K) * Math.min(1.0, STY.bn) * 0.5 * (1 - Math.cos(4 * Math.PI * u)) * W_;
    off = Math.max(-0.095, Math.min(reachNeed, strideSquat) - loadShock - stepBounce * 0.7);

    // Lateral weight shift over planted stance foot + frontal-plane pelvic drop on swing side
    const wL = A[0].st ? Math.sin(Math.PI * A[0].s) : 0;
    const wR = A[1].st ? Math.sin(Math.PI * A[1].s) : 0;
    const latWeight = wL - wR;
    const localSway = (0.021 + 0.008 * K) * latWeight * W_ + 0.0018 * Math.sin(s.br * 0.45) * (1 - W_);
    const swayX = cosH * localSway;
    const swayZ = -sinH * localSway;
    const pelvicRoll = (0.046 + 0.018 * K) * latWeight * W_;

    // Pelvic yaw follows forward-swinging hip; upper torso counter-rotates smoothly to keep aim stabilized
    const strideFrac = (A[0].pos - A[1].pos) / Math.max(0.01, 2 * L);
    const pelvicStrideYaw = -strideFrac * strideSign * (0.075 + 0.055 * K) * W_;

    // Athletic forward combat sprint lean (upright walk -> energetic sprint forward drive)
    const lean =
      (0.032 + 0.055 * Math.min(spd, 3.2) / 3.2 + 0.098 * K) * W_ +
      0.01 * ap +
      Math.max(-0.01, Math.min(0.025, STY.ln)) +
      Math.sin(s.br) * 0.0018;
    const yaw = (fpv ? 0 : -0.08 * ap) - pelvicStrideYaw * 0.25;
    return {
      off,
      swayX,
      swayZ,
      lean,
      yaw,
      hipYaw: s.hipYaw,
      pelvicStrideYaw,
      pelvicRoll,
      K,
      tg,
    };
  }

  // === 15-NODE VERLET RAGDOLL ===
  const RGI = [11, 9, 1, 13, 14, 15, 36, 37, 38, 2, 3, 4, 5, 6, 7];
  const NP = 15;
  const RGR = [0.09, 0.12, 0.11, 0.08, 0.06, 0.05, 0.08, 0.06, 0.05, 0.1, 0.08, 0.1, 0.1, 0.08, 0.1];
  const RGD = [
    [0, 1], [0, 2], [0, 3], [0, 6], [1, 2], [1, 3], [1, 6], [1, 9], [1, 12], [2, 3], [2, 6], [2, 9], [2, 12],
    [3, 6], [3, 9], [3, 12], [6, 9], [6, 12], [9, 12], [3, 4], [4, 5], [6, 7], [7, 8], [9, 10], [10, 11], [12, 13], [13, 14],
  ].map(([a, b]) => ({ a, b, l: Pb[RGI[a]].distanceTo(Pb[RGI[b]]) }));

  let rg: {
    P: THREE.Vector3[];
    Pp: THREE.Vector3[];
    gy: number[];
    f: number;
    t: number;
    still: number;
    asleep: boolean;
    acc: number;
    s: number;
  } | null = null;

  const _d = new THREE.Vector3();
  const _e = new THREE.Vector3();
  const _f = new THREE.Vector3();
  const MX = new THREE.Matrix4();
  const QR = new THREE.Quaternion();

  function minD(a: number, b: number, l: number) {
    if (!rg) return;
    l *= rg.s;
    const P = rg.P;
    _d.copy(P[b]).sub(P[a]);
    const d = _d.length();
    if (d < l && d > 1e-6) {
      const k = ((d - l) / d) * 0.5;
      P[a].addScaledVector(_d, k);
      P[b].addScaledVector(_d, -k);
    }
  }

  function bendFix(h: number, j: number, a: number, sgn: number) {
    if (!rg) return;
    const P = rg.P;
    _e.copy(P[1]).sub(P[2]);
    _f.copy(P[3]).sub(P[6]).normalize();
    _d.crossVectors(_f, _e.normalize());
    _e.copy(P[h]).add(P[a]).multiplyScalar(0.5);
    const dd = _f.copy(P[j]).sub(_e).dot(_d) * sgn;
    if (dd < 0) P[j].addScaledVector(_d, -dd * sgn * 0.4);
  }

  function stepRag(
    gAt: (x: number, y: number, z: number) => number | null,
    wall: (p: THREE.Vector3, r: number, feet: number) => void
  ) {
    if (!rg) return;
    const P = rg.P;
    const Pp = rg.Pp;
    const dt = 1 / 60;
    const g = -17 * dt * dt;
    rg.t += dt;
    rg.f++;
    let mv = 0;
    for (let i = 0; i < NP; i++) {
      const p = P[i];
      const q = Pp[i];
      const vx = (p.x - q.x) * 0.992;
      const vy = (p.y - q.y) * 0.992;
      const vz = (p.z - q.z) * 0.992;
      q.copy(p);
      p.x += vx;
      p.y += vy + g;
      p.z += vz;
    }
    for (let i = 0; i < NP; i++) {
      if ((rg.f + i) % 4 === 0) {
        const y = gAt(P[i].x, P[i].y + 0.5, P[i].z);
        if (y != null) rg.gy[i] = y;
      }
    }
    for (let it = 0; it < 7; it++) {
      for (const c of RGD) {
        const a = P[c.a];
        const b = P[c.b];
        _d.copy(b).sub(a);
        const d = _d.length() || 1e-6;
        const k = ((d - c.l * rg.s) / d) * 0.5;
        a.addScaledVector(_d, k);
        b.addScaledVector(_d, -k);
      }
      minD(3, 5, 0.15);
      minD(6, 8, 0.15);
      minD(9, 11, 0.2);
      minD(12, 14, 0.2);
      for (let i = 0; i < NP; i++) {
        const y = rg.gy[i] + RGR[i] * rg.s;
        if (P[i].y < y) {
          P[i].y = y;
          const q = Pp[i];
          q.x += (P[i].x - q.x) * 0.15;
          q.z += (P[i].z - q.z) * 0.15;
          q.y = P[i].y;
        }
      }
    }
    bendFix(9, 10, 11, 1);
    bendFix(12, 13, 14, 1);
    bendFix(3, 4, 5, -1);
    bendFix(6, 7, 8, -1);
    for (const i of [0, 1, 2, 3, 6, 9, 12]) wall(P[i], 0.12, rg.gy[2]);
    for (let i = 0; i < NP; i++) mv += P[i].distanceTo(Pp[i]);
    if (rg.t > 0.5 && mv / NP < 0.0015) rg.still++;
    else rg.still = 0;
    if (rg.still > 25 || rg.t > 5) rg.asleep = true;
  }

  const pl: THREE.Vector3[] = [];
  for (let i = 0; i < NP; i++) pl.push(new THREE.Vector3());
  const AXr = new THREE.Vector3();
  const AYr = new THREE.Vector3();
  const AZr = new THREE.Vector3();

  function seg(i: number, j: number, a: number, b: number) {
    _d.copy(Pc[j]).sub(Pc[i]).normalize();
    _e.copy(pl[b]).sub(pl[a]).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(_d, _e);
    setW(i, q);
    return q;
  }

  function poseRag() {
    if (!rg) return;
    root.updateMatrixWorld(true);
    for (let i = 0; i < NP; i++) {
      pl[i].copy(rg.P[i]);
      root.worldToLocal(pl[i]);
    }
    AXr.copy(pl[3]).sub(pl[6]).add(_e.copy(pl[9]).sub(pl[12])).normalize();
    AYr.copy(pl[1]).sub(pl[2]);
    AYr.addScaledVector(AXr, -AYr.dot(AXr)).normalize();
    AZr.crossVectors(AXr, AYr);
    MX.makeBasis(AXr, AYr, AZr);
    QR.setFromRotationMatrix(MX);
    OFF.copy(pl[2]).sub(Pb[0]).sub(_f.copy(Pb[1]).sub(Pb[0]).applyQuaternion(QR));
    frame(OFF, QR, QR);
    seg(2, 3, 9, 10);
    setW(4, seg(3, 4, 10, 11));
    seg(5, 6, 12, 13);
    setW(7, seg(6, 7, 13, 14));
    seg(13, 14, 3, 4);
    setW(15, seg(14, 15, 4, 5));
    seg(36, 37, 6, 7);
    setW(38, seg(37, 38, 7, 8));
    _d.copy(Pc[11]).sub(Pc[9]).normalize();
    _e.copy(pl[0]).sub(pl[1]).normalize();
    setW(10, new THREE.Quaternion().setFromUnitVectors(_d, _e));
  }

  return {
    root,
    bones,
    setStyle(o) {
      Object.assign(STY, o);
    },
    setGun(id: string) {
      if (mdl) gg.remove(mdl);
      const w = W[id];
      const baseModel = weaponModels[id];
      if (!baseModel || !w) return;
      const g = baseModel.clone(true);
      g.visible = true;
      mdl = new THREE.Group();
      if (w.cls === 'k' || w.cls === 'g') {
        const kn = w.cls === 'k';
        if (kn) {
          g.scale.multiplyScalar(1.9);
          g.position.z = 0.055 * 1.9;
        }
        mdl.add(g);
        cur = { L: 0.2, c: 0.44, rg: 0.44, ry: 0, one: true, knife: kn };
        mz.position.set(0, 0, 0.3);
      } else {
        g.scale.multiplyScalar(1.05);
        const h = HOLD[id] || HOLD.usp;
        mdl.add(g);
        cur = { one: false, h, L: w.len * 1.05, cls: w.cls };
        mz.position.set(0, h.ay * 1.05, (w.len * 1.05) / 2 + 0.05);
      }
      gg.add(mdl);
    },
    update(o) {
      const dt = Math.min(0.05, o.dt || 0.016);
      const ap = o.ap == null ? 1 : o.ap;
      const kick = o.kick || 0;
      const ra = o.ra || 0;
      const off = OFF.set(0, 0, 0);
      let yaw = 0;
      let lean = 0;
      let pelvicRoll = 0;
      let G_: ReturnType<typeof gait> | null = null;
      if (!fpv) {
        G_ = gait(dt, o, ap);
        off.set(G_.swayX, G_.off, G_.swayZ);
        yaw = G_.yaw;
        lean = G_.lean;
        pelvicRoll = G_.pelvicRoll;
      }
      QPHead.setFromAxisAngle(VY, G_ ? G_.hipYaw : 0);
      QP.setFromAxisAngle(VY, G_ ? G_.hipYaw + G_.pelvicStrideYaw : 0);
      QZ.setFromAxisAngle(VZ, pelvicRoll);
      QP.multiply(QZ);
      QX.setFromAxisAngle(AXX, lean * 0.34);
      QP.multiply(QX);

      QY.setFromAxisAngle(VY, yaw);
      QZ.setFromAxisAngle(VZ, -pelvicRoll * 0.35);
      QY.multiply(QZ);
      QX.setFromAxisAngle(AXX, lean);
      QY.multiply(QX);
      frame(off, QP, QY);
      QTi.copy(QY).invert();
      QH.identity().slerp(QTi, 0.65);
      setW(10, QH);
      if (G_) {
        for (let i = 0; i < 2; i++) {
          const t = G_.tg[i];
          T1.set(t.x, t.y, t.z);
          // Knee tracks cleanly along travel heading with natural ~4 deg anatomical toe-out
          HK.set(t.sx * 0.072, 0, 1.0).applyQuaternion(QPHead).normalize();
          if (i) leg(5, 6, 7, T1, HK, t.p, QPHead, QP);
          else leg(2, 3, 4, T1, HK, t.p, QPHead, QP);
        }
      }
      if (cur.one && cur.knife) {
        const sl = o.slash || 0;
        const s = 1 - sl;
        const bl = sl > 0 ? Math.sin(Math.PI * s) : 0;
        const s2 = sl > 0 ? Math.sin(2 * Math.PI * s) : 0;
        gg.rotation.set(-0.5 + 0.9 * bl + ra * 0.3, 0.15, 0.7 * s2);
        gg.position.set(-0.17 - 0.2 * s2, 1.2 + (fpv ? 0.15 : 0) + off.y * 0.7 + STY.ay + 0.1 * bl, 0.34 + 0.3 * bl);
        gg.updateMatrix();
        H1.set(0, 0, 0).applyMatrix4(gg.matrix);
        H2.set(0.14 - 0.06 * bl, 1.25 + (fpv ? 0.1 : 0) + off.y * 0.7, 0.3);
        arm(36, 37, 38, H1, HR_, 1);
        arm(13, 14, 15, H2, HL_, -1);
        return;
      }
      if (cur.one) {
        gg.rotation.set((1 - ap) * 0.5 + ra * 0.9 + kick * 0.9, 0, 0);
        gg.position.set(-0.07, 1.32 - (1 - ap) * 0.05 - ra * 0.12 + off.y * 0.7, (cur.c || 0.44) + kick * 0.16);
        gg.updateMatrix();
        H1.set(0, cur.ry || 0, (cur.rg || 0.44) - (cur.c || 0.44)).applyMatrix4(gg.matrix);
        H2.set(0.13, 1.02, 0.3);
        H2.y -= ra * 0.15;
        arm(36, 37, 38, H1, HR_, 1);
        arm(13, 14, 15, H2, HL_, -1);
        return;
      }
      const h = cur.h || HOLD.usp;
      const st = h.st;
      const S = 1.05;
      const aimY = (st === 0 ? 1.47 : st === 1 ? 1.44 : 1.45) - (st === 0 ? h.ay - h.gy : h.ay - h.by) * S;
      let px: number, py: number, pz: number, pitch: number, yw: number;
      if (st === 0) {
        px = -0.045 + -0.055 * (1 - ap);
        py = aimY + (1.13 - aimY) * (1 - ap);
        pz = 0.34 + (0.22 - 0.34) * (1 - ap);
        pitch = 0.45 * (1 - ap);
        yw = 0.06;
      } else if (st === 1) {
        px = -0.12;
        py = aimY + (1.2 - aimY) * (1 - ap);
        pz = -0.03 + (0.06 + 0.03) * (1 - ap);
        pitch = 0.5 * (1 - ap);
        yw = 0.1;
      } else {
        px = -0.14;
        py = aimY + (1.22 - aimY) * (1 - ap);
        pz = -0.04 + (0.0 + 0.04) * (1 - ap);
        pitch = 0.55 * (1 - ap);
        yw = 0.13;
      }
      pitch += ra * 0.7 - kick * 0.08;
      py += off.y * 0.7 - ra * 0.1 + STY.ay + Math.sin(GS.ph * 2) * 0.008 * GS.w;
      px += Math.sin(GS.ph) * 0.006 * GS.w;
      pz -= kick * 0.04;
      gg.rotation.set(pitch, yw, 0);
      gg.updateMatrixWorld();
      const bx = st === 0 ? h.gz : h.bz;
      const by = st === 0 ? h.gy : h.by;
      _v.set(0, by * S, bx * S).applyQuaternion(gg.quaternion);
      gg.position.set(px - _v.x, py - _v.y, pz - _v.z);
      gg.updateMatrix();
      H1.set(-0.012, h.gy * S, h.gz * S).applyMatrix4(gg.matrix);
      H2.set(0.016, h.fy * S, h.fz * S).applyMatrix4(gg.matrix);
      H2.y -= ra * 0.2;
      H2.z -= ra * 0.05;
      arm(36, 37, 38, H1, HR_, 1);
      arm(13, 14, 15, H2, HL_, -1, st === 0 ? null : new THREE.Vector3(-0.5, 0.85, 0));
    },
    flash(on: boolean, t: number) {
      mz.visible = on;
      mz.rotation.z = t * 40;
      if (lt) lt.intensity = on ? 4.5 : 0;
    },
    ragStart(v0: THREE.Vector3, imp: THREE.Vector3) {
      gg.visible = false;
      root.updateMatrixWorld(true);
      const P: THREE.Vector3[] = [];
      const Pp: THREE.Vector3[] = [];
      const w = [1, 1, 0.7, 0.9, 0.8, 0.8, 0.9, 0.8, 0.8, 0.5, 0.4, 0.3, 0.5, 0.4, 0.3];
      for (let i = 0; i < NP; i++) {
        const p = new THREE.Vector3();
        bones[RGI[i]].getWorldPosition(p);
        P.push(p);
        const v = v0.clone().addScaledVector(imp, w[i]);
        v.x += (Math.random() - 0.5) * 0.8;
        v.z += (Math.random() - 0.5) * 0.8;
        Pp.push(p.clone().addScaledVector(v, -1 / 60));
      }
      const ws = new THREE.Vector3();
      root.getWorldScale(ws);
      rg = { P, Pp, gy: P.map((p) => p.y - 0.3), f: 0, t: 0, still: 0, asleep: false, acc: 0, s: ws.y || 1 };
      poseRag();
    },
    ragUpdate(dt, gAt, wall) {
      if (!rg || rg.asleep) return;
      rg.acc += dt;
      let s = 0;
      while (rg.acc >= 1 / 60 && s < 3) {
        rg.acc -= 1 / 60;
        s++;
        stepRag(gAt, wall);
      }
      if (s) poseRag();
    },
    ragReset() {
      rg = null;
      gg.visible = true;
      GS.vx = 0;
      GS.vz = 0;
      GS.w = 0;
      for (let i = 0; i < n; i++) {
        bones[i].quaternion.copy(q0[i]);
      }
      bones[0].position.copy(Pb[0]);
      for (const f in CR) {
        curl(+f, CR[+f], 1);
        curl(+f - 23, CL[+f], -1);
      }
    },
  };
}
