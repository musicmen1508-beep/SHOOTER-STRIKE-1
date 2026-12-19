import * as THREE from 'three';
import {
  BaseWeaponGripShape,
  createDefaultHandLabConfig,
  FINGER_LABELS,
  FINGER_ORDER,
  FingerKey,
  HandFistTuning,
  HandLabConfig,
  HandSide,
  resolveWeaponLabValues,
  ResolvedWeaponLabValues,
} from './handLabConfig';
import { ARMORY_CATEGORIES, WaveWeaponConfig } from './types';

export interface CodeSectionAnchor {
  id: string;
  label: string;
  marker: string;
}

export const CODE_SECTION_ANCHORS: CodeSectionAnchor[] = [
  { id: 'framing', label: 'Ракурс', marker: '// === 1. РАКУРС ОТ 1-ГО ЛИЦА' },
  { id: 'hands', label: 'Кисти', marker: '// === 2. ПОЗИЦИЯ КИСТЕЙ' },
  { id: 'palms', label: 'Ладони', marker: '// === 3. КУЛАКИ, ЛАДОНИ' },
  { id: 'fingers', label: '5 пальцев', marker: '// === 4. ВСЕ 5 ПАЛЬЦЕВ' },
  { id: 'ik', label: 'Предплечья IK', marker: '// === 5. ПРЕДПЛЕЧЬЯ' },
  { id: 'anim', label: 'Анимации', marker: '// === 6. ЖИВАЯ АНИМАЦИЯ' },
];

interface FingerGeometrySnapshot {
  key: FingerKey;
  label: string;
  isTriggerIndex: boolean;
  mcpPos: [number, number, number];
  c1: number;
  c2: number;
  c3: number;
  yaw: number;
  roll: number;
  splayAng: number;
  lengths: number[]; // [prox, dist] for thumb or [prox, mid, dist] for 4 fingers
  thicknessScale: number;
  effectiveRadiusScale: number;
}

interface ArmChainSnapshot {
  side: HandSide;
  visibleAtRest: boolean;
  armPos: [number, number, number];
  armRot: [number, number, number];
  handScaleParam: number;
  handScale: number;
  curlBias: number;
  pitchOffset: number;
  palmScale: [number, number, number];
  palmRot: [number, number, number];
  wristSocketLocal: [number, number, number];
  wristWorldInRoot: [number, number, number];
  elbowLocalInArm: [number, number, number];
  elbowWorldInRoot: [number, number, number];
  shoulderLocalInArm: [number, number, number];
  shoulderWorldInRoot: [number, number, number];
  restForearmLen: number;
  restUpperLen: number;
  cuffOffset: number;
  sleeveLen: number;
  upHint: [number, number, number];
  poleDir: [number, number, number];
  fingers: FingerGeometrySnapshot[];
}

export interface WeaponCodeBreakdown {
  weapon: WaveWeaponConfig;
  categoryLabel: string;
  isPistolGrip: boolean;
  dw: number;
  resolved: ResolvedWeaponLabValues;
  baseline: ResolvedWeaponLabValues;
  rightArm: ArmChainSnapshot;
  leftArm: ArmChainSnapshot;
  rightArmBase: ArmChainSnapshot;
  leftArmBase: ArmChainSnapshot;
}

function n(val: number, digits = 4): string {
  const fixed = Number(val.toFixed(digits));
  return Object.is(fixed, -0) ? '0' : String(fixed);
}

function arr3(v: [number, number, number], digits = 4): string {
  return `[${n(v[0], digits)}, ${n(v[1], digits)}, ${n(v[2], digits)}]`;
}

function diffNumComment(curr: number, base: number, digits = 4): string {
  if (Math.abs(curr - base) <= Math.pow(10, -digits) * 0.6) {
    return '// (база)';
  }
  const delta = curr - base;
  const sign = delta >= 0 ? '+' : '';
  return `// база: ${n(base, digits)} (правка: ${sign}${n(delta, digits)})`;
}

function diffArr3Comment(curr: [number, number, number], base: [number, number, number], digits = 4): string {
  const eps = Math.pow(10, -digits) * 0.6;
  if (
    Math.abs(curr[0] - base[0]) <= eps &&
    Math.abs(curr[1] - base[1]) <= eps &&
    Math.abs(curr[2] - base[2]) <= eps
  ) {
    return '// (база)';
  }
  return `// база: ${arr3(base, digits)}`;
}

function computeArmChainSnapshot(
  side: HandSide,
  isPistolGrip: boolean,
  dw: number,
  armPosArr: [number, number, number],
  armRotArr: [number, number, number],
  handScaleMul: number,
  gripWidth: number,
  showLeftOnPistol: boolean,
  handTuning: HandFistTuning
): ArmChainSnapshot {
  const sideNum: -1 | 1 = side === 'right' ? 1 : -1;
  const innerDir = -sideNum;
  const isRight = side === 'right';
  const triggerIndex = isRight;

  const handScaleParam = isRight
    ? isPistolGrip
      ? THREE.MathUtils.clamp(0.75 + (gripWidth - 0.014) * 7.5, 0.75, 0.85)
      : THREE.MathUtils.clamp(0.75 + (gripWidth - 0.016) * 2.5, 0.74, 0.80)
    : isPistolGrip
      ? 0.75
      : THREE.MathUtils.clamp(0.74 + (gripWidth - 0.016) * 3.8, 0.74, 0.82);

  const hs = handScaleParam * handScaleMul;
  const handScale = hs * handTuning.scale;
  const curlBias = isRight
    ? THREE.MathUtils.clamp(-dw * 28, -0.20, 0.28)
    : isPistolGrip
      ? 0.08
      : THREE.MathUtils.clamp(-dw * 26, -0.22, 0.26);

  const pitchOffset = isRight ? (isPistolGrip ? 0.02 : 0.04) : isPistolGrip ? -0.04 : 0.0;
  const palmW = handTuning.palmWidth;
  const palmT = handTuning.palmThickness;
  const palmL = handTuning.palmLength;

  const palmRot: [number, number, number] = [
    0.16 + pitchOffset + handTuning.palmPitch,
    sideNum * 0.20 + handTuning.palmYaw,
    -sideNum * 1.12 + handTuning.palmRoll,
  ];
  const palmEuler = new THREE.Euler(palmRot[0], palmRot[1], palmRot[2]);

  // 5 Fingers math matching buildWizardWarFist 1:1
  const fingers: FingerGeometrySnapshot[] = [];

  // Thumb
  const thumbT = handTuning.fingers.thumb;
  const thumbLenS = thumbT.lengthScale;
  const thumbThkS = thumbT.thicknessScale;
  const thumbMcpPos: [number, number, number] = [
    innerDir * (triggerIndex ? 0.048 : 0.041) * handScale * palmW + thumbT.offsetX,
    (triggerIndex ? -0.006 : -0.008) * handScale * palmT + thumbT.offsetY,
    (triggerIndex ? 0.002 : -0.003) * handScale * palmL + thumbT.offsetZ,
  ];
  const tC1 = (triggerIndex ? -0.34 : -0.20) - curlBias * 0.25 + thumbT.c1;
  const tC2 = (triggerIndex ? -0.22 : -0.36) - curlBias * 0.38 + thumbT.c2;
  const tC3 = thumbT.c3;
  const tYaw = innerDir * (triggerIndex ? -0.36 : 0.44) + thumbT.yaw;
  const tRoll = -innerDir * (triggerIndex ? -0.12 : 0.34) + thumbT.roll;
  fingers.push({
    key: 'thumb',
    label: FINGER_LABELS.thumb,
    isTriggerIndex: false,
    mcpPos: thumbMcpPos,
    c1: tC1,
    c2: tC2,
    c3: tC3,
    yaw: tYaw,
    roll: tRoll,
    splayAng: 0,
    lengths: [0.049 * handScale * thumbLenS, 0.035 * handScale * thumbLenS],
    thicknessScale: thumbThkS,
    effectiveRadiusScale: handScale * thumbThkS,
  });

  // 4 fingers
  const fKeys: FingerKey[] = ['index', 'middle', 'ring', 'pinky'];
  const fOffsets = [
    innerDir * 0.031 * handScale,
    innerDir * 0.010 * handScale,
    innerDir * -0.011 * handScale,
    innerDir * -0.031 * handScale,
  ];
  const fLens = [0.106 * handScale, 0.116 * handScale, 0.106 * handScale, 0.086 * handScale];
  const fThickBase = [0.84, 0.86, 0.80, 0.72];

  fOffsets.forEach((xOff, idx) => {
    const fKey = fKeys[idx];
    const ft = handTuning.fingers[fKey];
    const fLen = fLens[idx] * ft.lengthScale;
    const fThick = fThickBase[idx] * handScale * ft.thicknessScale;
    const isTrigIdx = triggerIndex && idx === 0;
    const splayAng = (idx - 1.5) * -0.04 * innerDir;
    const c1 = (isTrigIdx ? -0.10 : -0.96 - idx * 0.02 - curlBias * 0.45) + ft.c1;
    const c2 = (isTrigIdx ? -0.32 : -1.16 - idx * 0.02 - curlBias * 0.55) + ft.c2;
    const c3 = (isTrigIdx ? -0.22 : -0.82 - idx * 0.02 - curlBias * 0.35) + ft.c3;
    const yaw = (isTrigIdx ? innerDir * 0.18 : 0) + ft.yaw;
    const roll = (isTrigIdx ? innerDir * 0.12 : splayAng) + ft.roll;

    fingers.push({
      key: fKey,
      label: FINGER_LABELS[fKey],
      isTriggerIndex: isTrigIdx,
      mcpPos: [
        xOff * palmW + ft.offsetX,
        0.004 * handScale * palmT + ft.offsetY,
        -0.053 * handScale * palmL + ft.offsetZ,
      ],
      c1,
      c2,
      c3,
      yaw,
      roll,
      splayAng,
      lengths: [fLen * 0.42, fLen * 0.34, fLen * 0.24],
      thicknessScale: ft.thicknessScale,
      effectiveRadiusScale: fThick,
    });
  });

  // Forearm, Elbow, Shoulder, and 2-bone IK geometry matching buildFpsArmChain 1:1
  const wristLocalVec = new THREE.Vector3(0, 0, 0.044 * handScale * palmL).applyEuler(palmEuler);
  const elbowLocalArr: [number, number, number] = isRight
    ? isPistolGrip
      ? [0.115, -0.098, 0.295]
      : [0.146, -0.132, 0.365]
    : isPistolGrip
      ? [-0.21, -0.26, 0.32]
      : [-0.195, -0.124, 0.295];

  const shoulderLocalArr: [number, number, number] = isRight
    ? isPistolGrip
      ? [0.245, -0.052, 0.55]
      : [0.282, -0.065, 0.64]
    : isPistolGrip
      ? [-0.34, -0.18, 0.56]
      : [-0.320, -0.075, 0.54];

  const armGrp = new THREE.Group();
  armGrp.position.set(armPosArr[0], armPosArr[1], armPosArr[2]);
  armGrp.rotation.set(armRotArr[0], armRotArr[1], armRotArr[2]);
  armGrp.updateMatrix();

  const wristOrigin = wristLocalVec.clone().applyMatrix4(armGrp.matrix);
  const elbowOrigin = new THREE.Vector3(...elbowLocalArr).add(armGrp.position);
  const shoulderOrigin = new THREE.Vector3(...shoulderLocalArr).add(armGrp.position);

  const restForearmLen = Math.max(0.14, wristOrigin.distanceTo(elbowOrigin));
  const restUpperLen = Math.max(0.08, elbowOrigin.distanceTo(shoulderOrigin));
  const cuffOffset = 0.044;
  const sleeveLen = Math.max(0.08, restForearmLen - cuffOffset);

  const upHintVec = isRight
    ? new THREE.Vector3(0.32, 0.92, -0.18).normalize()
    : new THREE.Vector3(-0.32, 0.92, -0.18).normalize();

  const lineDir = new THREE.Vector3().subVectors(shoulderOrigin, wristOrigin).normalize();
  const toRestElbow = new THREE.Vector3().subVectors(elbowOrigin, wristOrigin);
  const poleVec = toRestElbow.addScaledVector(lineDir, -toRestElbow.dot(lineDir));
  if (poleVec.lengthSq() < 1e-6) {
    poleVec.set(sideNum * 0.35, -0.92, 0.12);
  }
  poleVec.normalize();

  return {
    side,
    visibleAtRest: isRight ? true : !isPistolGrip || showLeftOnPistol,
    armPos: [...armPosArr],
    armRot: [...armRotArr],
    handScaleParam,
    handScale,
    curlBias,
    pitchOffset,
    palmScale: [palmW, palmT, palmL],
    palmRot,
    wristSocketLocal: [wristLocalVec.x, wristLocalVec.y, wristLocalVec.z],
    wristWorldInRoot: [wristOrigin.x, wristOrigin.y, wristOrigin.z],
    elbowLocalInArm: elbowLocalArr,
    elbowWorldInRoot: [elbowOrigin.x, elbowOrigin.y, elbowOrigin.z],
    shoulderLocalInArm: shoulderLocalArr,
    shoulderWorldInRoot: [shoulderOrigin.x, shoulderOrigin.y, shoulderOrigin.z],
    restForearmLen,
    restUpperLen,
    cuffOffset,
    sleeveLen,
    upHint: [upHintVec.x, upHintVec.y, upHintVec.z],
    poleDir: [poleVec.x, poleVec.y, poleVec.z],
    fingers,
  };
}

export function buildWeaponCodeBreakdown(
  weapon: WaveWeaponConfig,
  baseProfile: BaseWeaponGripShape,
  labConfig: HandLabConfig
): WeaponCodeBreakdown {
  const baselineConfig = createDefaultHandLabConfig();
  const resolved = resolveWeaponLabValues(weapon, baseProfile, labConfig);
  const baseline = resolveWeaponLabValues(weapon, baseProfile, baselineConfig);
  const isPistolGrip = baseProfile.gripStyle === 'pistol';

  const dw = THREE.MathUtils.clamp(resolved.gripWidth - 0.021, -0.008, 0.012);
  const dwBase = THREE.MathUtils.clamp(baseline.gripWidth - 0.021, -0.008, 0.012);

  const rightArm = computeArmChainSnapshot(
    'right',
    isPistolGrip,
    dw,
    resolved.rightPos,
    resolved.rightRot,
    resolved.rightScale,
    resolved.gripWidth,
    resolved.showLeftOnPistol,
    resolved.rightHand
  );
  const leftArm = computeArmChainSnapshot(
    'left',
    isPistolGrip,
    dw,
    resolved.leftPos,
    resolved.leftRot,
    resolved.leftScale,
    resolved.gripWidth,
    resolved.showLeftOnPistol,
    resolved.leftHand
  );

  const rightArmBase = computeArmChainSnapshot(
    'right',
    isPistolGrip,
    dwBase,
    baseline.rightPos,
    baseline.rightRot,
    baseline.rightScale,
    baseline.gripWidth,
    baseline.showLeftOnPistol,
    baseline.rightHand
  );
  const leftArmBase = computeArmChainSnapshot(
    'left',
    isPistolGrip,
    dwBase,
    baseline.leftPos,
    baseline.leftRot,
    baseline.leftScale,
    baseline.gripWidth,
    baseline.showLeftOnPistol,
    baseline.leftHand
  );

  const categoryLabel = ARMORY_CATEGORIES.find((c) => c.id === weapon.category)?.label || weapon.category;

  return {
    weapon,
    categoryLabel,
    isPistolGrip,
    dw,
    resolved,
    baseline,
    rightArm,
    leftArm,
    rightArmBase,
    leftArmBase,
  };
}

function formatFingersBlock(
  arm: ArmChainSnapshot,
  baseArm: ArmChainSnapshot,
  handTitle: string
): string[] {
  const lines: string[] = [];
  lines.push(`  // --- ${handTitle} (все 5 пальцев, координаты MCP в локале ладони + углы суставов в рад) ---`);
  lines.push(`  ${arm.side}Fingers: {`);

  FINGER_ORDER.forEach((fk) => {
    const f = arm.fingers.find((item) => item.key === fk)!;
    const bf = baseArm.fingers.find((item) => item.key === fk)!;
    const roleTag =
      fk === 'thumb'
        ? '2 сустава: MCP -> IP'
        : f.isTriggerIndex
          ? '3 сустава: MCP -> PIP -> DIP [КУРКОВЫЙ ПАЛЕЦ]'
          : '3 сустава: MCP -> PIP -> DIP [В КУЛАКЕ]';

    lines.push(`    ${fk}: { // ${f.label} · ${roleTag}`);
    lines.push(`      mcpPos: ${arr3(f.mcpPos, 5)}, ${diffArr3Comment(f.mcpPos, bf.mcpPos, 5)}`);
    lines.push(`      c1_MCP: ${n(f.c1)}, ${diffNumComment(f.c1, bf.c1)}`);
    lines.push(`      c2_PIP_or_IP: ${n(f.c2)}, ${diffNumComment(f.c2, bf.c2)}`);
    lines.push(`      c3_DIP_or_BaseRoll: ${n(f.c3)}, ${diffNumComment(f.c3, bf.c3)}`);
    lines.push(`      yaw: ${n(f.yaw)}, ${diffNumComment(f.yaw, bf.yaw)}`);
    lines.push(`      roll: ${n(f.roll)}, ${diffNumComment(f.roll, bf.roll)}`);
    if (fk === 'thumb') {
      lines.push(
        `      phalanxLengths: { proximal: ${n(f.lengths[0], 5)}, distal: ${n(f.lengths[1], 5)} }, // база: [${n(bf.lengths[0], 5)}, ${n(bf.lengths[1], 5)}]`
      );
    } else {
      lines.push(
        `      phalanxLengths: { proximal: ${n(f.lengths[0], 5)}, middle: ${n(f.lengths[1], 5)}, distal: ${n(f.lengths[2], 5)} }, // база: [${n(bf.lengths[0], 5)}, ${n(bf.lengths[1], 5)}, ${n(bf.lengths[2], 5)}]`
      );
    }
    lines.push(
      `      thicknessScale: ${n(f.thicknessScale, 3)}, // итоговый множитель радиуса fThick = ${n(f.effectiveRadiusScale, 5)} (база: ${n(bf.effectiveRadiusScale, 5)})`
    );
    lines.push(`    },`);
  });

  lines.push(`  },`);
  return lines;
}

function formatForearmIkBlock(arm: ArmChainSnapshot, baseArm: ArmChainSnapshot, label: string): string[] {
  const lines: string[] = [];
  lines.push(`  // --- ${label} (предплечье, локоть, плечо и 2-костный IK в пространстве armsRig.root) ---`);
  lines.push(`  ${arm.side}ForearmIK: {`);
  lines.push(`    visibleAtRest: ${arm.visibleAtRest},`);
  lines.push(
    `    wristSocketLocal: ${arr3(arm.wristSocketLocal, 5)}, ${diffArr3Comment(arm.wristSocketLocal, baseArm.wristSocketLocal, 5)} // крепится к задней кромке ладони`
  );
  lines.push(
    `    wristWorldInRoot: ${arr3(arm.wristWorldInRoot, 5)}, ${diffArr3Comment(arm.wristWorldInRoot, baseArm.wristWorldInRoot, 5)} // точка запястья после arm.matrix`
  );
  lines.push(`    elbowLocalInArm: ${arr3(arm.elbowLocalInArm)}, // смещение локтя относительно кисти`);
  lines.push(
    `    elbowWorldInRoot: ${arr3(arm.elbowWorldInRoot, 5)}, ${diffArr3Comment(arm.elbowWorldInRoot, baseArm.elbowWorldInRoot, 5)}`
  );
  lines.push(`    shoulderLocalInArm: ${arr3(arm.shoulderLocalInArm)}, // якорь плеча за камерой`);
  lines.push(
    `    shoulderWorldInRoot: ${arr3(arm.shoulderWorldInRoot, 5)}, ${diffArr3Comment(arm.shoulderWorldInRoot, baseArm.shoulderWorldInRoot, 5)}`
  );
  lines.push(
    `    restForearmLen: ${n(arm.restForearmLen, 5)}, ${diffNumComment(arm.restForearmLen, baseArm.restForearmLen, 5)} // длина предплечья l1`
  );
  lines.push(
    `    restUpperLen: ${n(arm.restUpperLen, 5)}, ${diffNumComment(arm.restUpperLen, baseArm.restUpperLen, 5)} // длина плечевой кости l2`
  );
  lines.push(`    cuffOffset: ${n(arm.cuffOffset, 3)}, // длина кожаной краги перчатки от запястья`);
  lines.push(
    `    sleeveLen: ${n(arm.sleeveLen, 5)}, ${diffNumComment(arm.sleeveLen, baseArm.sleeveLen, 5)} // длина тканевого рукава до локтя`
  );
  lines.push(`    upHint: ${arr3(arm.upHint)}, // вектор ориентации рукава`);
  lines.push(`    poleDir: ${arr3(arm.poleDir)}, ${diffArr3Comment(arm.poleDir, baseArm.poleDir)} // полюс сгиба локтя`);
  if (arm.side === 'left') {
    lines.push(
      `    tacticalWatch: { strapY: 0.023, watchPos: [0, 0.023, 0.0265], rotX: 1.5708 }, // часы на левом предплечье`
    );
  }
  lines.push(`  },`);
  return lines;
}

export function generateFullWeaponHandCode(
  weapon: WaveWeaponConfig,
  baseProfile: BaseWeaponGripShape,
  labConfig: HandLabConfig
): string {
  const b = buildWeaponCodeBreakdown(weapon, baseProfile, labConfig);
  const { resolved: r, baseline: base, rightArm: ra, leftArm: la, rightArmBase: rab, leftArmBase: lab } = b;
  const lines: string[] = [];

  lines.push(`// ============================================================================`);
  lines.push(`// ПОЛНАЯ СПЕЦИФИКАЦИЯ ДЕРЖАНИЯ ОРУЖИЯ: ${weapon.name} (${weapon.key})`);
  lines.push(`// Категория: ${b.categoryLabel} | Стиль хвата: ${baseProfile.gripStyle} | Магазин: ${baseProfile.magType}`);
  lines.push(`// Все числа ниже — ЖИВЫЕ итоговые значения с ползунков (с базой в комментариях).`);
  lines.push(`// ============================================================================`);
  lines.push(``);

  // Section 1
  lines.push(`// === 1. РАКУРС ОТ 1-ГО ЛИЦА И ПРИЦЕЛ (WaveShooterEngine -> vmScene) ===`);
  lines.push(`export const VIEWMODEL_FRAMING_${weapon.key.toUpperCase()} = {`);
  lines.push(`  cameraFovDeg: 56, // vmCamera = PerspectiveCamera(56, aspect, 0.03, 16)`);
  lines.push(`  gunPivotRotationY: ${n(Math.PI, 4)}, // модель оружия развёрнута стволом вперёд (-Z)`);
  lines.push(`  hipPos: ${arr3(r.hipPos)}, ${diffArr3Comment(r.hipPos, base.hipPos)}`);
  lines.push(`  hipRot: ${arr3(r.hipRot)}, ${diffArr3Comment(r.hipRot, base.hipRot)}`);
  lines.push(`  vmScale: ${n(r.vmScale, 3)}, ${diffNumComment(r.vmScale, base.vmScale, 3)} // единый масштаб ствола и обеих рук`);
  lines.push(`  adsZ: ${n(weapon.adsZ ?? -0.22, 3)}, // приближение при прицеливании ПКМ`);
  lines.push(`};`);
  lines.push(``);

  // Section 2
  lines.push(`// === 2. ПОЗИЦИЯ КИСТЕЙ НА ОРУЖИИ И ПРОФИЛЬ ХВАТА (WEAPON_GRIP_PROFILES) ===`);
  lines.push(`export const GRIP_PLACEMENT_${weapon.key.toUpperCase()} = {`);
  lines.push(`  gripStyle: '${baseProfile.gripStyle}',`);
  lines.push(`  gripWidth: ${n(r.gripWidth, 4)}, ${diffNumComment(r.gripWidth, base.gripWidth, 4)} // dw = ${n(b.dw, 4)}`);
  lines.push(`  showLeftOnPistol: ${r.showLeftOnPistol}, // база: ${base.showLeftOnPistol}`);
  lines.push(`  rightHandOnWeapon: {`);
  lines.push(`    position: ${arr3(r.rightPos)}, ${diffArr3Comment(r.rightPos, base.rightPos)}`);
  lines.push(`    rotation: ${arr3(r.rightRot)}, ${diffArr3Comment(r.rightRot, base.rightRot)}`);
  lines.push(`    scaleMultiplier: ${n(r.rightScale, 3)}, ${diffNumComment(r.rightScale, base.rightScale, 3)}`);
  lines.push(`  },`);
  lines.push(`  leftHandOnWeapon: {`);
  lines.push(`    position: ${arr3(r.leftPos)}, ${diffArr3Comment(r.leftPos, base.leftPos)}`);
  lines.push(`    rotation: ${arr3(r.leftRot)}, ${diffArr3Comment(r.leftRot, base.leftRot)}`);
  lines.push(`    scaleMultiplier: ${n(r.leftScale, 3)}, ${diffNumComment(r.leftScale, base.leftScale, 3)}`);
  lines.push(`  },`);
  lines.push(`  reloadAnchors: {`);
  lines.push(`    magType: '${baseProfile.magType}',`);
  lines.push(`    magWellPos: ${arr3(baseProfile.magWell)}, // шахта магазина`);
  lines.push(`    pouchPos: [-0.09, -0.22, 0.18], // точка подсумка`);
  lines.push(`    boltPos: ${arr3(baseProfile.boltPos)}, // рукоятка затвора / слайд`);
  lines.push(`  },`);
  lines.push(`};`);
  lines.push(``);

  // Section 3
  lines.push(`// === 3. КУЛАКИ, ЛАДОНИ И ЗАПЯСТЬЯ (buildWizardWarFist) ===`);
  lines.push(`export const FIST_AND_PALM_${weapon.key.toUpperCase()} = {`);
  lines.push(`  rightPalm: {`);
  lines.push(`    handScaleTotal: ${n(ra.handScale, 4)}, ${diffNumComment(ra.handScale, rab.handScale, 4)} // base(${n(ra.handScaleParam, 3)}) * weaponMul(${n(r.rightScale, 2)}) * globalScale(${n(r.rightHand.scale, 2)})`);
  lines.push(`    curlBias: ${n(ra.curlBias, 4)}, ${diffNumComment(ra.curlBias, rab.curlBias, 4)} // поджим кулака под ширину рукояти`);
  lines.push(`    palmPitchYawRoll: ${arr3(ra.palmRot)}, ${diffArr3Comment(ra.palmRot, rab.palmRot)}`);
  lines.push(`    palmScaleXYZ: ${arr3(ra.palmScale, 3)}, ${diffArr3Comment(ra.palmScale, rab.palmScale, 3)} // [ширина, толщина, длина]`);
  lines.push(`    palmCoreBox: [${n(0.084 * ra.handScale)}, ${n(0.028 * ra.handScale)}, ${n(0.106 * ra.handScale)}],`);
  lines.push(`    knuckleGuardPos: [0, ${n(0.0122 * ra.handScale)}, ${n(-0.048 * ra.handScale)}],`);
  lines.push(`  },`);
  lines.push(`  leftPalm: {`);
  lines.push(`    handScaleTotal: ${n(la.handScale, 4)}, ${diffNumComment(la.handScale, lab.handScale, 4)} // base(${n(la.handScaleParam, 3)}) * weaponMul(${n(r.leftScale, 2)}) * globalScale(${n(r.leftHand.scale, 2)})`);
  lines.push(`    curlBias: ${n(la.curlBias, 4)}, ${diffNumComment(la.curlBias, lab.curlBias, 4)}`);
  lines.push(`    palmPitchYawRoll: ${arr3(la.palmRot)}, ${diffArr3Comment(la.palmRot, lab.palmRot)}`);
  lines.push(`    palmScaleXYZ: ${arr3(la.palmScale, 3)}, ${diffArr3Comment(la.palmScale, lab.palmScale, 3)} // [ширина, толщина, длина]`);
  lines.push(`    palmCoreBox: [${n(0.084 * la.handScale)}, ${n(0.028 * la.handScale)}, ${n(0.106 * la.handScale)}],`);
  lines.push(`    knuckleGuardPos: [0, ${n(0.0122 * la.handScale)}, ${n(-0.048 * la.handScale)}],`);
  lines.push(`  },`);
  lines.push(`};`);
  lines.push(``);

  // Section 4
  lines.push(`// === 4. ВСЕ 5 ПАЛЬЦЕВ ОБЕИХ РУК (СУСТАВЫ, СМЕЩЕНИЯ, ДЛИНА И ТОЛЩИНА) ===`);
  lines.push(`export const FINGERS_POSE_${weapon.key.toUpperCase()} = {`);
  lines.push(...formatFingersBlock(ra, rab, 'ПРАВАЯ РУКА (хват рукояти + указательный палец у курка)'));
  lines.push(...formatFingersBlock(la, lab, 'ЛЕВАЯ РУКА (полный 4-пальцевый кулак + запирающий большой)'));
  lines.push(`};`);
  lines.push(``);

  // Section 5
  lines.push(`// === 5. ПРЕДПЛЕЧЬЯ, ЛОКТИ, ПЛЕЧИ И 2-КОСТНЫЙ IK (buildFpsArmChain + updateArmChainIK) ===`);
  lines.push(`export const FOREARMS_AND_IK_${weapon.key.toUpperCase()} = {`);
  lines.push(...formatForearmIkBlock(ra, rab, 'ПРАВОЕ ПРЕДПЛЕЧЬЕ И ПЛЕЧО'));
  lines.push(...formatForearmIkBlock(la, lab, 'ЛЕВОЕ ПРЕДПЛЕЧЬЕ, ЧАСЫ И ПЛЕЧО'));
  lines.push(`  // Формула 2-bone IK на каждом кадре:`);
  lines.push(`  // d = clamp(dist(wristWorld, shoulderWorld), |l1 - l2| + 0.025, l1 + l2 - 0.006)`);
  lines.push(`  // cosAlpha = (l1^2 + d^2 - l2^2) / (2 * l1 * d)`);
  lines.push(`  // elbowPos = wristWorld + dirWS * (l1 * cosAlpha) + poleOrtho * sqrt(l1^2 - along^2)`);
  lines.push(`};`);
  lines.push(``);

  // Section 6
  lines.push(`// === 6. ЖИВАЯ АНИМАЦИЯ КУЛАКОВ И ПЕРЕЗАРЯДКИ (applyAnim) ===`);
  lines.push(`export const ANIMATION_RULES_${weapon.key.toUpperCase()} = {`);
  lines.push(`  triggerFingerPull: 'p1.x = restC1 - 0.24*pull, p2.x = restC2 - 0.42*pull, p3.x = restC3 - 0.26*pull (safeOut убирает палец при reload/sprint/inspect)',`);
  lines.push(`  rightFistSqueeze: 'rightSqueeze = min(0.18, kick*0.16 + sprint*0.04) сжимает средний, безымянный, мизинец и большой',`);
  lines.push(`  leftFistTighten: 'gripTighten = reloadPinch + sprint*0.04 + kick*0.03 поджимает левый кулак при захвате магазина',`);
  lines.push(`  reload4Phases: {`);
  lines.push(`    phase1_pullSpentMag: '0.00..0.34 -> левая кисть к magWell ${arr3(baseProfile.magWell)} и вниз к подсумку',`);
  lines.push(`    phase2_fetchFreshMag: '0.34..0.48 -> захват свежего магазина (${baseProfile.magType}) в подсумке',`);
  lines.push(`    phase3_seatMag: '0.48..0.72 -> досыл в magWell с импульсом вверх +0.014',`);
  lines.push(`    phase4_rackBolt: '0.72..1.00 -> перехват затвора boltPos ${arr3(baseProfile.boltPos)} и возврат к restLeftPos',`);
  lines.push(`  },`);
  lines.push(`};`);

  return lines.join('\n');
}
