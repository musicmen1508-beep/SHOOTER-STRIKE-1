import { WEAPON_CONFIGS, WaveWeaponConfig } from './types';

export type FingerKey = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';
export type HandSide = 'right' | 'left';

export const FINGER_ORDER: FingerKey[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];

export const FINGER_LABELS: Record<FingerKey, string> = {
  thumb: 'Большой палец',
  index: 'Указательный палец',
  middle: 'Средний палец',
  ring: 'Безымянный палец',
  pinky: 'Мизинец',
};

export interface FingerPoseTuning {
  c1: number;
  c2: number;
  c3: number;
  yaw: number;
  roll: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  lengthScale: number;
  thicknessScale: number;
}

export interface HandFistTuning {
  scale: number;
  palmPitch: number;
  palmYaw: number;
  palmRoll: number;
  palmWidth: number;
  palmThickness: number;
  palmLength: number;
  fingers: Record<FingerKey, FingerPoseTuning>;
}

export interface GlobalFistConfig {
  right: HandFistTuning;
  left: HandFistTuning;
}

export type FingerOverrideMap = Partial<Record<FingerKey, Partial<FingerPoseTuning>>>;

export interface WeaponLabOverride {
  rightPos?: [number, number, number];
  rightRot?: [number, number, number];
  rightScale?: number;
  leftPos?: [number, number, number];
  leftRot?: [number, number, number];
  leftScale?: number;
  gripWidth?: number;
  hipPos?: [number, number, number];
  hipRot?: [number, number, number];
  vmScale?: number;
  showLeftOnPistol?: boolean;
  fingers?: {
    right?: FingerOverrideMap;
    left?: FingerOverrideMap;
  };
}

export const CURRENT_HAND_LAB_PRESET_REV = 9;

export interface HandLabConfig {
  version: 1;
  presetRev?: number;
  fist: GlobalFistConfig;
  weapons: Record<string, WeaponLabOverride>;
}

export interface BaseWeaponGripShape {
  rightPos: [number, number, number];
  rightRot?: [number, number, number];
  leftPos: [number, number, number];
  leftRot?: [number, number, number];
  gripStyle: 'pistol' | 'cclamp' | 'cradle' | 'foregrip';
  gripWidth: number;
  magType: string;
  magWell: [number, number, number];
  boltPos: [number, number, number];
  rightPalmRotOffset?: [number, number, number];
  leftPalmRotOffset?: [number, number, number];
  fingerDefaults?: {
    right?: FingerOverrideMap;
    left?: FingerOverrideMap;
  };
}

export interface ResolvedWeaponLabValues {
  rightPos: [number, number, number];
  rightRot: [number, number, number];
  rightScale: number;
  leftPos: [number, number, number];
  leftRot: [number, number, number];
  leftScale: number;
  gripWidth: number;
  hipPos: [number, number, number];
  hipRot: [number, number, number];
  vmScale: number;
  showLeftOnPistol: boolean;
  rightHand: HandFistTuning;
  leftHand: HandFistTuning;
}

export const HAND_LAB_STORAGE_KEY = 'ws_hand_lab_v1';

export function createDefaultFingerPose(): FingerPoseTuning {
  return {
    c1: 0,
    c2: 0,
    c3: 0,
    yaw: 0,
    roll: 0,
    offsetX: 0,
    offsetY: 0,
    offsetZ: 0,
    lengthScale: 1,
    thicknessScale: 1,
  };
}

export function createDefaultHandFistTuning(): HandFistTuning {
  return {
    scale: 1,
    palmPitch: 0,
    palmYaw: 0,
    palmRoll: 0,
    palmWidth: 1,
    palmThickness: 1,
    palmLength: 1,
    fingers: {
      thumb: createDefaultFingerPose(),
      index: createDefaultFingerPose(),
      middle: createDefaultFingerPose(),
      ring: createDefaultFingerPose(),
      pinky: createDefaultFingerPose(),
    },
  };
}

export function createDefaultHandLabConfig(): HandLabConfig {
  return {
    version: 1,
    presetRev: CURRENT_HAND_LAB_PRESET_REV,
    fist: {
      right: createDefaultHandFistTuning(),
      left: createDefaultHandFistTuning(),
    },
    weapons: {},
  };
}

function clampFinite(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function sanitizeTuple3(
  raw: unknown,
  min: number,
  max: number
): [number, number, number] | undefined {
  if (!Array.isArray(raw) || raw.length !== 3) return undefined;
  const a = raw[0];
  const b = raw[1];
  const c = raw[2];
  if (
    typeof a !== 'number' ||
    typeof b !== 'number' ||
    typeof c !== 'number' ||
    !Number.isFinite(a) ||
    !Number.isFinite(b) ||
    !Number.isFinite(c)
  ) {
    return undefined;
  }
  return [
    Math.max(min, Math.min(max, a)),
    Math.max(min, Math.min(max, b)),
    Math.max(min, Math.min(max, c)),
  ];
}

function sanitizeFingerPose(raw: unknown, base: FingerPoseTuning): FingerPoseTuning {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<FingerPoseTuning>;
  return {
    c1: clampFinite(src.c1, base.c1, -1.8, 1.8),
    c2: clampFinite(src.c2, base.c2, -1.8, 1.8),
    c3: clampFinite(src.c3, base.c3, -1.8, 1.8),
    yaw: clampFinite(src.yaw, base.yaw, -1.5, 1.5),
    roll: clampFinite(src.roll, base.roll, -1.5, 1.5),
    offsetX: clampFinite(src.offsetX, base.offsetX, -0.05, 0.05),
    offsetY: clampFinite(src.offsetY, base.offsetY, -0.05, 0.05),
    offsetZ: clampFinite(src.offsetZ, base.offsetZ, -0.05, 0.05),
    lengthScale: clampFinite(src.lengthScale, base.lengthScale, 0.5, 1.6),
    thicknessScale: clampFinite(src.thicknessScale, base.thicknessScale, 0.55, 1.6),
  };
}

function sanitizeHandFist(raw: unknown): HandFistTuning {
  const def = createDefaultHandFistTuning();
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<HandFistTuning>;
  const rawFingers = (src.fingers && typeof src.fingers === 'object' ? src.fingers : {}) as Record<
    string,
    unknown
  >;
  return {
    scale: clampFinite(src.scale, def.scale, 0.65, 1.45),
    palmPitch: clampFinite(src.palmPitch, def.palmPitch, -1.2, 1.2),
    palmYaw: clampFinite(src.palmYaw, def.palmYaw, -1.2, 1.2),
    palmRoll: clampFinite(src.palmRoll, def.palmRoll, -1.2, 1.2),
    palmWidth: clampFinite(src.palmWidth, def.palmWidth, 0.65, 1.45),
    palmThickness: clampFinite(src.palmThickness, def.palmThickness, 0.65, 1.45),
    palmLength: clampFinite(src.palmLength, def.palmLength, 0.65, 1.45),
    fingers: {
      thumb: sanitizeFingerPose(rawFingers.thumb, def.fingers.thumb),
      index: sanitizeFingerPose(rawFingers.index, def.fingers.index),
      middle: sanitizeFingerPose(rawFingers.middle, def.fingers.middle),
      ring: sanitizeFingerPose(rawFingers.ring, def.fingers.ring),
      pinky: sanitizeFingerPose(rawFingers.pinky, def.fingers.pinky),
    },
  };
}

function sanitizeFingerOverrideMap(raw: unknown): FingerOverrideMap | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as Record<string, unknown>;
  const out: FingerOverrideMap = {};
  let hasAny = false;
  for (const fk of FINGER_ORDER) {
    const fRaw = src[fk];
    if (!fRaw || typeof fRaw !== 'object') continue;
    const fObj = fRaw as Record<string, unknown>;
    const partial: Partial<FingerPoseTuning> = {};
    const keys: Array<[keyof FingerPoseTuning, number, number]> = [
      ['c1', -1.8, 1.8],
      ['c2', -1.8, 1.8],
      ['c3', -1.8, 1.8],
      ['yaw', -1.5, 1.5],
      ['roll', -1.5, 1.5],
      ['offsetX', -0.05, 0.05],
      ['offsetY', -0.05, 0.05],
      ['offsetZ', -0.05, 0.05],
      ['lengthScale', 0.5, 1.6],
      ['thicknessScale', 0.55, 1.6],
    ];
    let hasField = false;
    for (const [k, min, max] of keys) {
      const v = fObj[k];
      if (typeof v === 'number' && Number.isFinite(v)) {
        partial[k] = Math.max(min, Math.min(max, v));
        hasField = true;
      }
    }
    if (hasField) {
      out[fk] = partial;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

function sanitizeWeaponOverride(raw: unknown): WeaponLabOverride | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const out: WeaponLabOverride = {};
  const rightPos = sanitizeTuple3(src.rightPos, -0.6, 0.6);
  const rightRot = sanitizeTuple3(src.rightRot, -Math.PI, Math.PI);
  const leftPos = sanitizeTuple3(src.leftPos, -0.6, 0.6);
  const leftRot = sanitizeTuple3(src.leftRot, -Math.PI, Math.PI);
  const hipPos = sanitizeTuple3(src.hipPos, -0.8, 0.8);
  const hipRot = sanitizeTuple3(src.hipRot, -Math.PI, Math.PI);

  if (rightPos) out.rightPos = rightPos;
  if (rightRot) out.rightRot = rightRot;
  if (typeof src.rightScale === 'number' && Number.isFinite(src.rightScale)) {
    out.rightScale = Math.max(0.6, Math.min(1.5, src.rightScale));
  }
  if (leftPos) out.leftPos = leftPos;
  if (leftRot) out.leftRot = leftRot;
  if (typeof src.leftScale === 'number' && Number.isFinite(src.leftScale)) {
    out.leftScale = Math.max(0.6, Math.min(1.5, src.leftScale));
  }
  if (typeof src.gripWidth === 'number' && Number.isFinite(src.gripWidth)) {
    out.gripWidth = Math.max(0.01, Math.min(0.055, src.gripWidth));
  }
  if (hipPos) out.hipPos = hipPos;
  if (hipRot) out.hipRot = hipRot;
  if (typeof src.vmScale === 'number' && Number.isFinite(src.vmScale)) {
    out.vmScale = Math.max(0.55, Math.min(1.3, src.vmScale));
  }
  if (typeof src.showLeftOnPistol === 'boolean') {
    out.showLeftOnPistol = src.showLeftOnPistol;
  }

  if (src.fingers && typeof src.fingers === 'object') {
    const fObj = src.fingers as Record<string, unknown>;
    const rMap = sanitizeFingerOverrideMap(fObj.right);
    const lMap = sanitizeFingerOverrideMap(fObj.left);
    if (rMap || lMap) {
      out.fingers = {};
      if (rMap) out.fingers.right = rMap;
      if (lMap) out.fingers.left = lMap;
    }
  }

  return Object.keys(out).length > 0 ? out : null;
}

export function sanitizeHandLabConfig(raw: unknown): HandLabConfig {
  const def = createDefaultHandLabConfig();
  if (!raw || typeof raw !== 'object') return def;
  const src = raw as Record<string, unknown>;
  const fistObj = (src.fist && typeof src.fist === 'object' ? src.fist : {}) as Record<string, unknown>;
  const weaponsObj = (src.weapons && typeof src.weapons === 'object' ? src.weapons : {}) as Record<
    string,
    unknown
  >;

  const weapons: Record<string, WeaponLabOverride> = {};
  for (const [k, val] of Object.entries(weaponsObj)) {
    const clean = sanitizeWeaponOverride(val);
    if (clean) weapons[k] = clean;
  }

  // Migrate stale pre-fix AK-47 (rifle) and USP-S (pistol) preset snapshots
  const isMatch = (
    arr: [number, number, number] | undefined,
    tx: number,
    ty: number,
    tz: number
  ) =>
    Boolean(
      arr &&
        Math.abs(arr[0] - tx) < 0.001 &&
        Math.abs(arr[1] - ty) < 0.001 &&
        Math.abs(arr[2] - tz) < 0.001
    );

  const rawPresetRev = typeof src.presetRev === 'number' && Number.isFinite(src.presetRev) ? src.presetRev : 1;
  if (rawPresetRev < 2) {
    // Clear pre-integration AK-47 (rifle) and USP-S (pistol) overrides once so calibrated trigger-finger defaults take effect cleanly in-game
    delete weapons.rifle;
    delete weapons.pistol;
  }
  if (rawPresetRev < 9) {
    // Clear pre-refinement MP5 NAVY (mp5) overrides once so slope-matched even ring/pinky defaults apply
    delete weapons.mp5;
  }

  if (weapons.rifle) {
    const rPos = weapons.rifle.rightPos;
    const lPos = weapons.rifle.leftPos;
    const isLegacyRight =
      isMatch(rPos, 0.022, 0.002, 0.218) ||
      isMatch(rPos, 0.014, -0.048, 0.172) ||
      isMatch(rPos, 0.023, -0.032, 0.388) ||
      isMatch(rPos, 0.023, -0.032, 0.380) ||
      isMatch(rPos, 0.021, -0.029, 0.362);
    const isLegacyLeft =
      isMatch(lPos, -0.004, 0.011, -0.142) ||
      isMatch(lPos, -0.018, -0.034, -0.148) ||
      isMatch(lPos, -0.026, 0.046, -0.125) ||
      isMatch(lPos, -0.019, 0.026, -0.125);
    if (isLegacyRight || isLegacyLeft) {
      delete weapons.rifle;
    }
  }

  if (weapons.pistol) {
    const pOv = weapons.pistol;
    const isLegacyPistolPos = isMatch(pOv.rightPos, 0.035, -0.036, 0.126);
    const isLegacyGripWidth = typeof pOv.gripWidth === 'number' && Math.abs(pOv.gripWidth - 0.027) < 0.001;
    if ((isLegacyPistolPos || isLegacyGripWidth) && !pOv.fingers?.right) {
      delete weapons.pistol;
    }
  }

  if (weapons.mp5) {
    const mOv = weapons.mp5;
    const isLegacyMp5Right = isMatch(mOv.rightPos, 0.027, -0.042, 0.204);
    const isLegacyMp5Left =
      isMatch(mOv.leftPos, -0.004, 0.025, -0.17) ||
      isMatch(mOv.leftPos, -0.014, 0.044, -0.112);
    const isLegacyMp5Width = typeof mOv.gripWidth === 'number' && Math.abs(mOv.gripWidth - 0.026) < 0.001;
    if (isLegacyMp5Right || isLegacyMp5Left || (isLegacyMp5Width && !mOv.fingers?.right)) {
      delete weapons.mp5;
    }
  }

  return {
    version: 1,
    presetRev: CURRENT_HAND_LAB_PRESET_REV,
    fist: {
      right: sanitizeHandFist(fistObj.right),
      left: sanitizeHandFist(fistObj.left),
    },
    weapons,
  };
}

export function loadHandLabConfig(): HandLabConfig {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultHandLabConfig();
  }
  try {
    const raw = window.localStorage.getItem(HAND_LAB_STORAGE_KEY);
    if (!raw) return createDefaultHandLabConfig();
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    const sanitized = sanitizeHandLabConfig(parsed);
    const prevRev = parsed && typeof parsed.presetRev === 'number' ? parsed.presetRev : 1;
    if (prevRev < CURRENT_HAND_LAB_PRESET_REV) {
      saveHandLabConfig(sanitized);
    }
    return sanitized;
  } catch {
    return createDefaultHandLabConfig();
  }
}

export function saveHandLabConfig(cfg: HandLabConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(HAND_LAB_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export function cloneHandLabConfig(cfg: HandLabConfig): HandLabConfig {
  return JSON.parse(JSON.stringify(cfg)) as HandLabConfig;
}

function mergeFingerOverrides(
  base: HandFistTuning,
  overrides?: FingerOverrideMap
): HandFistTuning {
  const out: HandFistTuning = {
    ...base,
    fingers: {
      thumb: { ...base.fingers.thumb },
      index: { ...base.fingers.index },
      middle: { ...base.fingers.middle },
      ring: { ...base.fingers.ring },
      pinky: { ...base.fingers.pinky },
    },
  };
  if (!overrides) return out;
  for (const fk of FINGER_ORDER) {
    const ov = overrides[fk];
    if (!ov) continue;
    const dst = out.fingers[fk];
    if (typeof ov.c1 === 'number') dst.c1 += ov.c1;
    if (typeof ov.c2 === 'number') dst.c2 += ov.c2;
    if (typeof ov.c3 === 'number') dst.c3 += ov.c3;
    if (typeof ov.yaw === 'number') dst.yaw += ov.yaw;
    if (typeof ov.roll === 'number') dst.roll += ov.roll;
    if (typeof ov.offsetX === 'number') dst.offsetX += ov.offsetX;
    if (typeof ov.offsetY === 'number') dst.offsetY += ov.offsetY;
    if (typeof ov.offsetZ === 'number') dst.offsetZ += ov.offsetZ;
    if (typeof ov.lengthScale === 'number') dst.lengthScale *= ov.lengthScale;
    if (typeof ov.thicknessScale === 'number') dst.thicknessScale *= ov.thicknessScale;
  }
  return out;
}

export function resolveWeaponLabValues(
  weaponCfg: WaveWeaponConfig,
  baseProfile: BaseWeaponGripShape,
  labConfig: HandLabConfig
): ResolvedWeaponLabValues {
  const ov = labConfig.weapons[weaponCfg.key];
  const baseHipPos: [number, number, number] = weaponCfg.hipPos
    ? [weaponCfg.hipPos[0], weaponCfg.hipPos[1], weaponCfg.hipPos[2]]
    : [0.17, -0.208, -0.552];
  const baseHipRot: [number, number, number] = weaponCfg.hipRot
    ? [weaponCfg.hipRot[0], weaponCfg.hipRot[1], weaponCfg.hipRot[2]]
    : [-0.012, 0.085, -0.032];

  const rightBasePalm: HandFistTuning = baseProfile.rightPalmRotOffset
    ? {
        ...labConfig.fist.right,
        palmPitch: labConfig.fist.right.palmPitch + baseProfile.rightPalmRotOffset[0],
        palmYaw: labConfig.fist.right.palmYaw + baseProfile.rightPalmRotOffset[1],
        palmRoll: labConfig.fist.right.palmRoll + baseProfile.rightPalmRotOffset[2],
      }
    : labConfig.fist.right;

  const leftBasePalm: HandFistTuning = baseProfile.leftPalmRotOffset
    ? {
        ...labConfig.fist.left,
        palmPitch: labConfig.fist.left.palmPitch + baseProfile.leftPalmRotOffset[0],
        palmYaw: labConfig.fist.left.palmYaw + baseProfile.leftPalmRotOffset[1],
        palmRoll: labConfig.fist.left.palmRoll + baseProfile.leftPalmRotOffset[2],
      }
    : labConfig.fist.left;

  const rightWithWeaponBase = mergeFingerOverrides(rightBasePalm, baseProfile.fingerDefaults?.right);
  const leftWithWeaponBase = mergeFingerOverrides(leftBasePalm, baseProfile.fingerDefaults?.left);

  const rightHand = mergeFingerOverrides(rightWithWeaponBase, ov?.fingers?.right);
  const leftHand = mergeFingerOverrides(leftWithWeaponBase, ov?.fingers?.left);

  return {
    rightPos: ov?.rightPos ? [...ov.rightPos] : [...baseProfile.rightPos],
    rightRot: ov?.rightRot
      ? [...ov.rightRot]
      : baseProfile.rightRot
        ? [...baseProfile.rightRot]
        : [0, 0, 0],
    rightScale: ov?.rightScale ?? 1,
    leftPos: ov?.leftPos ? [...ov.leftPos] : [...baseProfile.leftPos],
    leftRot: ov?.leftRot
      ? [...ov.leftRot]
      : baseProfile.leftRot
        ? [...baseProfile.leftRot]
        : [0, 0, 0],
    leftScale: ov?.leftScale ?? 1,
    gripWidth: ov?.gripWidth ?? baseProfile.gripWidth,
    hipPos: ov?.hipPos ? [...ov.hipPos] : baseHipPos,
    hipRot: ov?.hipRot ? [...ov.hipRot] : baseHipRot,
    vmScale: ov?.vmScale ?? weaponCfg.vmScale,
    showLeftOnPistol: ov?.showLeftOnPistol ?? false,
    rightHand,
    leftHand,
  };
}

export function copyWeaponGripToCategory(
  cfg: HandLabConfig,
  sourceKey: string,
  baseProfiles: Record<string, BaseWeaponGripShape>,
  targetCategory: WaveWeaponConfig['category'] | 'all'
): HandLabConfig {
  const next = cloneHandLabConfig(cfg);
  const srcWeapon = WEAPON_CONFIGS.find((w) => w.key === sourceKey);
  const srcProfile = baseProfiles[sourceKey];
  if (!srcWeapon || !srcProfile) return next;
  const resolved = resolveWeaponLabValues(srcWeapon, srcProfile, cfg);

  for (const w of WEAPON_CONFIGS) {
    if (w.key === sourceKey) continue;
    if (targetCategory !== 'all' && w.category !== targetCategory) continue;
    const prev = next.weapons[w.key] || {};
    next.weapons[w.key] = {
      ...prev,
      rightPos: [...resolved.rightPos],
      rightRot: [...resolved.rightRot],
      rightScale: resolved.rightScale,
      leftPos: [...resolved.leftPos],
      leftRot: [...resolved.leftRot],
      leftScale: resolved.leftScale,
      gripWidth: resolved.gripWidth,
      showLeftOnPistol: resolved.showLeftOnPistol,
      fingers: cfg.weapons[sourceKey]?.fingers
        ? JSON.parse(JSON.stringify(cfg.weapons[sourceKey].fingers))
        : prev.fingers,
    };
  }
  return next;
}

export function exportHandLabJson(cfg: HandLabConfig): string {
  return JSON.stringify(cfg, null, 2);
}

function fmtArr(arr: [number, number, number]): string {
  return `[${arr.map((n) => Number(n.toFixed(4))).join(', ')}]`;
}

export function exportHandLabTypeScript(
  cfg: HandLabConfig,
  baseProfiles: Record<string, BaseWeaponGripShape>
): string {
  const lines: string[] = [];
  lines.push('// Экспорт калибровок из «Лаборатории рук»');
  lines.push('export const EXPORTED_GLOBAL_FIST = ' + JSON.stringify(cfg.fist, null, 2) + ';');
  lines.push('');
  lines.push('// Обновлённые профили хвата и ракурсов оружия:');
  lines.push('export const EXPORTED_WEAPON_GRIPS = {');
  for (const w of WEAPON_CONFIGS) {
    const base = baseProfiles[w.key];
    if (!base) continue;
    const hasOverride = Boolean(cfg.weapons[w.key]);
    const r = resolveWeaponLabValues(w, base, cfg);
    if (!hasOverride) continue;
    lines.push(`  ${w.key}: {`);
    lines.push(`    rightPos: ${fmtArr(r.rightPos)},`);
    lines.push(`    rightRot: ${fmtArr(r.rightRot)},`);
    lines.push(`    leftPos: ${fmtArr(r.leftPos)},`);
    lines.push(`    leftRot: ${fmtArr(r.leftRot)},`);
    lines.push(`    gripWidth: ${Number(r.gripWidth.toFixed(4))},`);
    lines.push(`    rightScale: ${Number(r.rightScale.toFixed(3))},`);
    lines.push(`    leftScale: ${Number(r.leftScale.toFixed(3))},`);
    lines.push(`    hipPos: ${fmtArr(r.hipPos)},`);
    lines.push(`    hipRot: ${fmtArr(r.hipRot)},`);
    lines.push(`    vmScale: ${Number(r.vmScale.toFixed(3))},`);
    if (w.category === 'pistol') {
      lines.push(`    showLeftOnPistol: ${r.showLeftOnPistol},`);
    }
    if (cfg.weapons[w.key]?.fingers) {
      lines.push(`    fingers: ${JSON.stringify(cfg.weapons[w.key].fingers)},`);
    }
    lines.push('  },');
  }
  lines.push('};');
  return lines.join('\n');
}
