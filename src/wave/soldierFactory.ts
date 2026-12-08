import * as THREE from 'three';
import { createArticulatedSoldier } from '../strike/characterBuilder';
import { createRoundedBox } from '../strike/sculptedHead';
import { SoldierRig, Team } from '../strike/types';
import { LoadedWaveAssets } from './assetLoader';
import { BotClass, EnemyType } from './types';

export type SoldierRole = BotClass | EnemyType;

export interface WaveSoldierActor {
  root: THREE.Group;
  rig: SoldierRig;
  hitMeshes: THREE.Mesh[];
  setHitFlash: (amount: number) => void;
  setMuzzleFlash: (on: boolean, timeSec: number) => void;
  updateMotion: (dt: number, worldVx: number, worldVz: number, yaw: number, kick: number) => void;
  startRagdoll: (v0: THREE.Vector3, impulse: THREE.Vector3) => void;
  updateRagdoll: (
    dt: number,
    groundAt: (x: number, y: number, z: number) => number | null,
    collide: (p: THREE.Vector3, r: number, feet: number) => void
  ) => void;
  resetRagdoll: () => void;
  updateHealthBar: (hp: number, maxHp: number, cameraQuat: THREE.Quaternion, isBoss: boolean, visible: boolean) => void;
  dispose: () => void;
}

const ROLE_VISUALS: Record<
  SoldierRole,
  {
    team: Team;
    type: 'R' | 'A' | 'S';
    gunId: string;
    variant: number;
    uniformTint?: number;
    vestTint?: number;
    chevronColor: number;
    chevronEmissive: number;
    accentEmissive?: number;
  }
> = {
  assault: {
    team: 'CT',
    type: 'R',
    gunId: 'm4a1',
    variant: 0,
    uniformTint: 0x1e56ad,
    vestTint: 0x161c26,
    chevronColor: 0x3b9eff,
    chevronEmissive: 0x0b4894,
  },
  medic: {
    team: 'CT',
    type: 'A',
    gunId: 'mp5',
    variant: 1,
    uniformTint: 0x2260bd,
    vestTint: 0x171f2b,
    chevronColor: 0x55bbff,
    chevronEmissive: 0x0d529e,
  },
  red_standard: {
    team: 'T',
    type: 'R',
    gunId: 'ak47',
    variant: 0,
    uniformTint: 0xb01e1e,
    vestTint: 0x1e1618,
    chevronColor: 0xff2b2b,
    chevronEmissive: 0x7a0c0c,
  },
  normal: {
    team: 'T',
    type: 'R',
    gunId: 'galil',
    variant: 1,
    uniformTint: 0xa81c1c,
    vestTint: 0x1f1719,
    chevronColor: 0xff342b,
    chevronEmissive: 0x730e09,
  },
  runner: {
    team: 'T',
    type: 'A',
    gunId: 'glock',
    variant: 2,
    uniformTint: 0xc92626,
    vestTint: 0x221719,
    chevronColor: 0xff4d24,
    chevronEmissive: 0x821808,
  },
  sniper: {
    team: 'T',
    type: 'S',
    gunId: 'awp',
    variant: 1,
    uniformTint: 0x911820,
    vestTint: 0x1c1518,
    chevronColor: 0xff2a4e,
    chevronEmissive: 0x750a22,
  },
  shielded: {
    team: 'T',
    type: 'R',
    gunId: 'p90',
    variant: 0,
    uniformTint: 0xa81a1a,
    vestTint: 0x1d1619,
    chevronColor: 0xff3b2f,
    chevronEmissive: 0x7a0d0a,
  },
  boss: {
    team: 'CT',
    type: 'R',
    gunId: 'negev',
    variant: 0,
    uniformTint: 0x9e151b,
    vestTint: 0x1f1014,
    chevronColor: 0xff2222,
    chevronEmissive: 0x990c0c,
    accentEmissive: 0x4a0606,
  },
};

function attachMedicBadge(rig: SoldierRig) {
  const chestBone = rig.bones[9];
  const headBone = rig.bones[10];
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf0f4f8, roughness: 0.5, metalness: 0.05 });
  const redCrossMat = new THREE.MeshStandardMaterial({ color: 0xee2222, emissive: 0x440000, emissiveIntensity: 0.35, roughness: 0.4 });

  if (chestBone) {
    const patch = new THREE.Mesh(createRoundedBox(0.12, 0.12, 0.022, 0.004, 1), whiteMat);
    patch.position.set(0, 0.07, -0.214);
    chestBone.add(patch);

    const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.024, 0.01), redCrossMat);
    hBar.position.set(0, 0.07, -0.226);
    chestBone.add(hBar);

    const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.076, 0.01), redCrossMat);
    vBar.position.set(0, 0.07, -0.226);
    chestBone.add(vBar);
  }
  if (headBone) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.026, 16, 1, true), whiteMat);
    band.position.set(0, 0.155, 0.012);
    headBone.add(band);
  }
}

function attachRiotShield(rig: SoldierRig) {
  // Left forearm (bone 14) carries the ballistic riot shield in front-left guard pose
  const leftForearm = rig.bones[14];
  if (!leftForearm) return;

  const shieldGroup = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x272d35, roughness: 0.38, metalness: 0.78, envMapIntensity: 1.1 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.55, metalness: 0.45 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x1b3044,
    roughness: 0.1,
    metalness: 0.15,
    transparent: true,
    opacity: 0.75,
    clearcoat: 1,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0x660909,
    emissiveIntensity: 0.32,
    roughness: 0.42,
    metalness: 0.2,
  });
  const redBandMat = new THREE.MeshStandardMaterial({
    color: 0xff3b30,
    emissive: 0x7f1111,
    emissiveIntensity: 0.35,
    roughness: 0.42,
    metalness: 0.25,
  });

  const body = new THREE.Mesh(createRoundedBox(0.56, 1.08, 0.045, 0.012, 2), steelMat);
  body.castShadow = true;
  body.receiveShadow = true;
  shieldGroup.add(body);

  const rim = new THREE.Mesh(createRoundedBox(0.59, 1.11, 0.025, 0.01, 1), trimMat);
  rim.position.z = -0.01;
  shieldGroup.add(rim);

  const viewportFrame = new THREE.Mesh(createRoundedBox(0.34, 0.13, 0.056, 0.008, 1), trimMat);
  viewportFrame.position.set(0, 0.28, 0.004);
  shieldGroup.add(viewportFrame);

  const viewportGlass = new THREE.Mesh(createRoundedBox(0.29, 0.085, 0.06, 0.005, 1), glassMat);
  viewportGlass.position.set(0, 0.28, 0.006);
  shieldGroup.add(viewportGlass);

  const topStripe = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.042, 0.05), redBandMat);
  topStripe.position.set(0, 0.44, 0.004);
  shieldGroup.add(topStripe);

  const warnStripe = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.052, 0.05), stripeMat);
  warnStripe.position.set(0, -0.34, 0.004);
  shieldGroup.add(warnStripe);

  // Position in front of body, angled forward so head remains targetable above viewport
  shieldGroup.position.set(0.14, 0.06, 0.18);
  shieldGroup.rotation.set(0.15, 0.35, 0.1);
  leftForearm.add(shieldGroup);
}

function attachBossArmor(rig: SoldierRig) {
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0x3b1418,
    emissive: 0x3a0606,
    emissiveIntensity: 0.45,
    roughness: 0.34,
    metalness: 0.72,
  });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xff3322 });

  for (const shIdx of [13, 36]) {
    const b = rig.bones[shIdx];
    if (!b) continue;
    const pauldron = new THREE.Mesh(createRoundedBox(0.165, 0.145, 0.165, 0.028, 2), plateMat);
    pauldron.position.set(0, 0.02, 0);
    pauldron.castShadow = true;
    b.add(pauldron);
  }

  const headBone = rig.bones[10];
  if (headBone) {
    const visorStrip = new THREE.Mesh(createRoundedBox(0.14, 0.025, 0.03, 0.004, 1), glowMat);
    visorStrip.position.set(0, 0.165, 0.125);
    visorStrip.userData.isHead = true;
    headBone.add(visorStrip);
  }
}

export function createWaveSoldierActor(
  role: SoldierRole,
  assets: LoadedWaveAssets,
  ownerTag: { key: 'enemy' | 'bot'; value: unknown },
  variantOffset = 0
): WaveSoldierActor {
  const cfg = ROLE_VISUALS[role];
  const meta = cfg.team === 'CT' ? assets.metaSA : assets.metaR;
  const rig = createArticulatedSoldier(
    cfg.type,
    cfg.team,
    false,
    meta,
    assets.soldierWeapons,
    cfg.variant + variantOffset
  );
  rig.setGun(cfg.gunId);
  rig.root.scale.setScalar(1.11);

  if (role === 'runner') {
    rig.setStyle({ st: 1.04, bn: 0.85, ln: 0.025, wd: 0.114, sw: 0 });
  } else if (role === 'sniper') {
    rig.setStyle({ st: 0.94, bn: 0.72, ln: 0.0, wd: 0.120, sw: 0 });
  } else if (role === 'boss') {
    rig.setStyle({ st: 0.96, bn: 0.78, ln: 0.02, wd: 0.136, sw: 0 });
  }

  if (role === 'medic') attachMedicBadge(rig);
  if (role === 'shielded') attachRiotShield(rig);
  if (role === 'boss') attachBossArmor(rig);

  // Clone Standard materials per soldier instance so hitFlash and chevron/role tinting stay isolated
  const flashMats: Array<{ mat: THREE.MeshStandardMaterial; baseColor: THREE.Color; baseEmissive: THREE.Color; baseIntensity: number }> = [];
  const clonedMap = new Map<string, THREE.Material>();
  const hitMeshes: THREE.Mesh[] = [];

  rig.root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    // Skip additive muzzle flash plane
    if (obj.material instanceof THREE.MeshBasicMaterial && obj.material.transparent && obj.material.blending === THREE.AdditiveBlending) {
      return;
    }

    obj.userData[ownerTag.key] = ownerTag.value;
    obj.userData.part = obj.userData.isHead ? 'head' : 'body';
    hitMeshes.push(obj);

    const isChevron = !!obj.userData.isChevron;
    const cloneStd = (m: THREE.Material): THREE.Material => {
      const cacheKey = `${m.uuid}:${isChevron ? 'chev' : obj.userData.isHead ? 'head' : 'body'}`;
      const existing = clonedMap.get(cacheKey);
      if (existing) return existing;
      if (m instanceof THREE.MeshStandardMaterial) {
        const c = m.clone();
        if (isChevron) {
          c.color.setHex(cfg.chevronColor);
          c.emissive.setHex(cfg.chevronEmissive);
          c.emissiveIntensity = 0.42;
        } else if (!obj.userData.isHead && cfg.uniformTint && m.roughness > 0.78 && m.metalness < 0.06) {
          c.color.lerp(new THREE.Color(cfg.uniformTint), 0.72);
        } else if (!obj.userData.isHead && cfg.vestTint && m.roughness > 0.68 && m.roughness < 0.79) {
          c.color.lerp(new THREE.Color(cfg.vestTint), 0.75);
        }
        if (cfg.accentEmissive && !obj.userData.isHead && !isChevron) {
          c.emissive.setHex(cfg.accentEmissive);
          c.emissiveIntensity = 0.2;
        }
        clonedMap.set(cacheKey, c);
        flashMats.push({
          mat: c,
          baseColor: c.color.clone(),
          baseEmissive: c.emissive.clone(),
          baseIntensity: c.emissiveIntensity,
        });
        return c;
      }
      return m;
    };

    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(cloneStd);
    } else if (obj.material) {
      obj.material = cloneStd(obj.material);
    }
  });

  // Floating health bar (added AFTER hitMeshes/flashMats traversal so bullets never collide with UI bar)
  const barW = role === 'boss' ? 1.15 : 0.72;
  const barH = role === 'boss' ? 0.11 : 0.075;
  const hpGroup = new THREE.Group();
  hpGroup.position.set(0, role === 'boss' ? 2.18 : 2.08, 0);
  hpGroup.visible = false;

  const hpBgGeo = new THREE.PlaneGeometry(barW + 0.06, barH + 0.05);
  const hpBgMat = new THREE.MeshBasicMaterial({
    color: 0x0b0f14,
    transparent: true,
    opacity: 0.78,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const hpBg = new THREE.Mesh(hpBgGeo, hpBgMat);
  hpBg.raycast = () => {};
  hpGroup.add(hpBg);

  const hpFillGeo = new THREE.PlaneGeometry(barW, barH);
  const hpFillMat = new THREE.MeshBasicMaterial({
    color: role === 'boss' ? 0xff4422 : 0xff5533,
    transparent: true,
    opacity: 0.95,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const hpFill = new THREE.Mesh(hpFillGeo, hpFillMat);
  hpFill.position.z = 0.004;
  hpFill.raycast = () => {};
  hpGroup.add(hpFill);

  let shieldPip: THREE.Mesh | null = null;
  let shieldPipGeo: THREE.PlaneGeometry | null = null;
  let shieldPipMat: THREE.MeshBasicMaterial | null = null;
  if (role === 'shielded') {
    shieldPipGeo = new THREE.PlaneGeometry(0.11, 0.11);
    shieldPipMat = new THREE.MeshBasicMaterial({
      color: 0xff4433,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    shieldPip = new THREE.Mesh(shieldPipGeo, shieldPipMat);
    shieldPip.position.set(-barW * 0.5 - 0.11, 0, 0.004);
    shieldPip.rotation.z = Math.PI / 4;
    shieldPip.raycast = () => {};
    hpGroup.add(shieldPip);
  }

  rig.root.add(hpGroup);
  const hpColor = new THREE.Color();
  const invRootQuat = new THREE.Quaternion();

  // Initial pose so soldier stands cleanly even before first combat frame
  rig.update({ dt: 0.016, vx: 0, vz: 0, ap: 1, kick: 0, ra: 0 });

  return {
    root: rig.root,
    rig,
    hitMeshes,
    setHitFlash(amount: number) {
      const f = Math.max(0, Math.min(1, amount));
      for (const entry of flashMats) {
        entry.mat.color.copy(entry.baseColor).lerp(new THREE.Color(0xff4433), f * 0.65);
        entry.mat.emissive.copy(entry.baseEmissive).lerp(new THREE.Color(0xff2211), f);
        entry.mat.emissiveIntensity = entry.baseIntensity + f * 0.75;
      }
    },
    setMuzzleFlash(on: boolean, timeSec: number) {
      rig.flash(on, timeSec);
    },
    updateMotion(dt: number, worldVx: number, worldVz: number, yaw: number, kick: number) {
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      // In Three.js right-handed rotation.y = yaw, local +Z = (sin, 0, cos), local +X = (cos, 0, -sin)
      const localVz = worldVx * sin + worldVz * cos;
      const localVx = worldVx * cos - worldVz * sin;
      rig.update({ dt, vx: localVx, vz: localVz, ap: 1, kick, ra: 0 });
    },
    startRagdoll(v0: THREE.Vector3, impulse: THREE.Vector3) {
      hpGroup.visible = false;
      rig.ragStart(v0, impulse);
    },
    updateRagdoll(dt, groundAt, collide) {
      rig.ragUpdate(dt, groundAt, collide);
    },
    resetRagdoll() {
      rig.ragReset?.();
      hpGroup.visible = false;
    },
    updateHealthBar(hp: number, maxHp: number, cameraQuat: THREE.Quaternion, isBoss: boolean, visible: boolean) {
      hpGroup.visible = visible;
      if (!visible) return;
      const pct = Math.max(0.001, Math.min(1, hp / Math.max(1, maxHp)));
      hpFill.scale.x = pct;
      hpFill.position.x = -(barW * 0.5) * (1 - pct);
      if (isBoss) {
        hpColor.setHex(pct > 0.35 ? 0xff4422 : 0xff1111);
      } else if (pct > 0.6) {
        hpColor.setHex(0x66e055);
      } else if (pct > 0.3) {
        hpColor.setHex(0xffbb33);
      } else {
        hpColor.setHex(0xff3322);
      }
      hpFillMat.color.copy(hpColor);
      if (rig.root.parent) {
        rig.root.parent.getWorldQuaternion(invRootQuat);
        hpGroup.quaternion.copy(invRootQuat).invert().multiply(cameraQuat);
      } else {
        hpGroup.quaternion.copy(cameraQuat);
      }
    },
    dispose() {
      clonedMap.forEach((mat) => mat.dispose());
      clonedMap.clear();
      hpBgGeo.dispose();
      hpBgMat.dispose();
      hpFillGeo.dispose();
      hpFillMat.dispose();
      shieldPipGeo?.dispose();
      shieldPipMat?.dispose();
    },
  };
}
