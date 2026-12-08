import type * as THREE from 'three';

export type Team = 'T' | 'CT';
export type ModeKey = 'cls' | 'dm' | 'gg' | 'kn' | 'aw' | 'rg';
export type WeaponClass = 'p' | 'sg' | 's' | 'r' | 'sn' | 'k' | 'g';

export interface WeaponDef {
  id: string;
  n: string;
  f: string | null;
  team: Team | '';
  cost: number;
  cls: WeaponClass;
  dmg: number;
  rate: number;
  mag: number;
  res: number;
  rec: number;
  spr: number;
  rl: number;
  auto: number;
  kr: number;
  pel: number;
  len: number;
}

export interface HoldPose {
  gz: number;
  gy: number;
  fz: number;
  fy: number;
  bz: number;
  by: number;
  ay: number;
  st: number;
}

export interface ModeDef {
  n: string;
  d: string;
  rs?: number;
  free?: number;
  lim?: number;
  gg?: number;
  fixed?: string;
  range?: number;
}

export interface SoldierMeta {
  n: number;
  m: number;
  par: number[];
  loc: number[][];
  inv: number[][];
  off: Record<string, number>;
}

export interface Dust2GroupMeta {
  off: number;
  nv: number;
}

export interface Dust2Meta {
  groups: Record<string, Dust2GroupMeta>;
  segs: number[][];
  spawns: {
    T: number[][];
    CT: number[][];
  };
}

export interface NavMeta {
  n: number;
  ne: number;
}

export interface LoadedStrikeAssets {
  dust2Buf: ArrayBuffer;
  dust2Meta: Dust2Meta;
  navBuf: ArrayBuffer;
  navMeta: NavMeta;
  metaR: SoldierMeta;
  metaSA: SoldierMeta;
  dtexImages: Record<string, HTMLImageElement>;
  fbxBuffers: Record<string, ArrayBuffer>;
}

export const WD: Array<[string, string, string, Team | '', number, WeaponClass, number, number, number, number, number, number, number, number, number, number?]> = [
  ['glock', 'GLOCK 18', 'Pistol_1', 'T', 0, 'p', 22, 0.15, 20, 120, 0.012, 0.012, 1.4, 0, 300],
  ['usp', 'USP .45', 'Pistol_2', 'CT', 0, 'p', 28, 0.17, 12, 100, 0.012, 0.01, 1.4, 0, 300],
  ['p228', 'P228', 'Pistol_3', '', 600, 'p', 30, 0.17, 13, 52, 0.014, 0.012, 1.4, 0, 300],
  ['fiveseven', 'FIVE-SEVEN', 'Pistol_4', 'CT', 750, 'p', 24, 0.14, 20, 100, 0.012, 0.012, 1.4, 0, 300],
  ['deagle', 'DESERT EAGLE', 'Revolver_1', '', 650, 'p', 55, 0.27, 7, 35, 0.04, 0.012, 1.8, 0, 300],
  ['m3', 'M3 SUPER 90', 'Shotgun_1', '', 1700, 'sg', 14, 0.9, 8, 32, 0.03, 0.05, 2.4, 0, 900, 8],
  ['xm1014', 'XM1014', 'Shotgun_2', '', 3000, 'sg', 12, 0.25, 7, 32, 0.03, 0.045, 2.4, 1, 900, 6],
  ['mp5', 'MP5 NAVY', 'SubmachineGun_1', '', 1500, 's', 22, 0.075, 30, 120, 0.012, 0.022, 2, 1, 600],
  ['ump', 'UMP45', 'SubmachineGun_2', '', 1700, 's', 26, 0.1, 25, 100, 0.014, 0.02, 2, 1, 600],
  ['p90', 'P90', 'SubmachineGun_3', '', 2350, 's', 24, 0.07, 50, 100, 0.014, 0.025, 2.2, 1, 300],
  ['galil', 'GALIL', 'AssaultRifle_2', 'T', 2000, 'r', 30, 0.09, 35, 90, 0.02, 0.02, 2.2, 1, 300],
  ['famas', 'FAMAS', 'AssaultRifle2_2', 'CT', 2250, 'r', 30, 0.09, 25, 90, 0.02, 0.02, 2.2, 1, 300],
  ['ak47', 'AK-47', 'AssaultRifle_1', 'T', 2500, 'r', 36, 0.1, 30, 90, 0.028, 0.02, 2.4, 1, 300],
  ['m4a1', 'M4A1', 'AssaultRifle2_1', 'CT', 3100, 'r', 33, 0.09, 30, 90, 0.022, 0.018, 2.4, 1, 300],
  ['sg552', 'SG 552', 'Bullpup_2', 'T', 3500, 'r', 33, 0.09, 30, 90, 0.02, 0.017, 2.4, 1, 300],
  ['aug', 'AUG', 'Bullpup_1', 'CT', 3500, 'r', 32, 0.09, 30, 90, 0.02, 0.017, 2.4, 1, 300],
  ['scout', 'SCOUT', 'SniperRifle_1', '', 2750, 'sn', 75, 1.25, 10, 90, 0.05, 0.002, 2.5, 0, 100],
  ['awp', 'AWP', 'SniperRifle_2', '', 4750, 'sn', 115, 1.45, 10, 30, 0.07, 0.002, 2.8, 0, 100],
  ['g3sg1', 'G3/SG1', 'SniperRifle_3', 'T', 5000, 'sn', 80, 0.25, 20, 90, 0.05, 0.003, 2.6, 1, 100],
  ['sg550', 'SG 550', 'SniperRifle_4', 'CT', 4200, 'sn', 70, 0.25, 30, 90, 0.04, 0.003, 2.6, 1, 100],
];

export const LEN: Record<WeaponClass, number> = {
  p: 0.3,
  s: 0.5,
  sg: 0.75,
  r: 0.8,
  sn: 1,
  k: 0.35,
  g: 0.12,
};

export const W: Record<string, WeaponDef> = {};
WD.forEach((a) => {
  const [id, n, f, team, cost, cls, dmg, rate, mag, res, rec, spr, rl, auto, kr, pel] = a;
  W[id] = { id, n, f, team, cost, cls, dmg, rate, mag, res, rec, spr, rl, auto, kr, pel: pel || 1, len: LEN[cls] };
});
W.knife = { id: 'knife', n: 'KNIFE', f: null, team: '', cost: 0, cls: 'k', dmg: 40, rate: 0.6, mag: 1, res: 0, rec: 0, spr: 0, rl: 0, auto: 0, kr: 1500, pel: 1, len: 0.35 };
W.gren = { id: 'gren', n: 'HE GRENADE', f: null, team: '', cost: 300, cls: 'g', dmg: 95, rate: 0.8, mag: 1, res: 0, rec: 0, spr: 0, rl: 0, auto: 0, kr: 300, pel: 1, len: 0.12 };

export const HOLD: Record<string, HoldPose> = {
  glock: { gz: -0.095, gy: -0.04, fz: -0.055, fy: -0.062, bz: -0.095, by: -0.04, ay: 0.07, st: 0 },
  usp: { gz: -0.095, gy: -0.04, fz: -0.055, fy: -0.062, bz: -0.095, by: -0.04, ay: 0.07, st: 0 },
  p228: { gz: -0.1, gy: -0.04, fz: -0.06, fy: -0.062, bz: -0.1, by: -0.04, ay: 0.075, st: 0 },
  fiveseven: { gz: -0.09, gy: -0.05, fz: -0.055, fy: -0.068, bz: -0.09, by: -0.05, ay: 0.08, st: 0 },
  deagle: { gz: -0.115, gy: -0.04, fz: -0.08, fy: -0.058, bz: -0.115, by: -0.04, ay: 0.05, st: 0 },
  m3: { gz: -0.17, gy: -0.008, fz: 0.13, fy: -0.005, bz: -0.38, by: -0.03, ay: 0.045, st: 2 },
  xm1014: { gz: -0.2, gy: 0.0, fz: 0.13, fy: 0.0, bz: -0.38, by: -0.012, ay: 0.04, st: 2 },
  mp5: { gz: -0.17, gy: -0.055, fz: 0.12, fy: 0.045, bz: -0.25, by: 0.1, ay: 0.095, st: 1 },
  ump: { gz: -0.065, gy: -0.03, fz: 0.13, fy: 0.03, bz: -0.25, by: 0.06, ay: 0.07, st: 1 },
  p90: { gz: -0.03, gy: -0.03, fz: 0.15, fy: -0.01, bz: -0.25, by: 0.06, ay: 0.055, st: 1 },
  galil: { gz: -0.19, gy: -0.03, fz: 0.1, fy: 0.05, bz: -0.4, by: 0.025, ay: 0.09, st: 2 },
  famas: { gz: -0.15, gy: -0.045, fz: 0.09, fy: 0.045, bz: -0.4, by: 0.03, ay: 0.085, st: 2 },
  ak47: { gz: -0.32, gy: -0.075, fz: 0.1, fy: 0.06, bz: -0.4, by: 0.08, ay: 0.1, st: 1 },
  m4a1: { gz: -0.15, gy: -0.045, fz: 0.09, fy: 0.05, bz: -0.4, by: 0.03, ay: 0.085, st: 2 },
  sg552: { gz: -0.2, gy: -0.07, fz: 0.12, fy: -0.005, bz: -0.4, by: 0.07, ay: 0.1, st: 2 },
  aug: { gz: -0.085, gy: -0.07, fz: 0.14, fy: 0.025, bz: -0.4, by: 0.07, ay: 0.08, st: 2 },
  scout: { gz: -0.26, gy: -0.015, fz: -0.03, fy: -0.005, bz: -0.5, by: -0.04, ay: 0.045, st: 2 },
  awp: { gz: -0.26, gy: -0.015, fz: -0.03, fy: -0.005, bz: -0.5, by: -0.04, ay: 0.045, st: 2 },
  g3sg1: { gz: -0.27, gy: -0.03, fz: 0.0, fy: -0.005, bz: -0.5, by: -0.03, ay: 0.03, st: 2 },
  sg550: { gz: -0.26, gy: -0.025, fz: -0.02, fy: -0.005, bz: -0.5, by: -0.04, ay: 0.04, st: 2 },
};

export const BP: Record<Team, { s: string[]; r: string[]; sg: string[]; sn: string[] }> = {
  T: { s: ['mp5', 'p90'], r: ['ak47', 'galil', 'sg552'], sg: ['m3'], sn: ['awp', 'g3sg1'] },
  CT: { s: ['mp5', 'ump'], r: ['m4a1', 'famas', 'aug'], sg: ['xm1014'], sn: ['awp', 'sg550'] },
};

export const DEF: Record<Team, string> = { T: 'glock', CT: 'usp' };

export const MODES: Record<ModeKey, ModeDef> = {
  cls: { n: 'Классика 5×5', d: 'Закупка, раунды, без респавна — как в КС 1.6' },
  dm: { n: 'Бой насмерть', d: 'Мгновенный респавн, всё оружие бесплатно (B). До 40 убийств или 6 минут', rs: 1, free: 1, lim: 40 },
  gg: { n: 'Гонка вооружений', d: 'Каждое убийство — следующее оружие (20 уровней). Убей на последнем — победа', rs: 1, gg: 1 },
  kn: { n: 'Только ножи', d: 'Ближний бой, респавн, до 20 убийств', rs: 1, fixed: 'knife', lim: 20 },
  aw: { n: 'Только AWP', d: 'У всех AWP, респавн, до 20 убийств', rs: 1, fixed: 'awp', lim: 20 },
  rg: { n: 'Полигон', d: 'Тест оружия: всё бесплатно, патроны бесконечные, мишени, показ урона', rs: 1, free: 1, range: 1 },
};

export const GGL = [
  'glock', 'usp', 'p228', 'fiveseven', 'deagle', 'm3', 'xm1014', 'mp5', 'ump', 'p90',
  'galil', 'famas', 'ak47', 'm4a1', 'aug', 'sg552', 'scout', 'g3sg1', 'awp', 'knife',
];

export const RGM = ['Мишени стоят', 'Мишени ходят', 'Мишени стреляют'];

export interface BotPersonality {
  n: string;
  spd: number;
  react: number;
  acc: number;
  pref: number;
  cv: number;
  camp: number;
  mv: number;
  sf: number;
  bu: number;
  pz: number;
  fl: number;
  st: { st: number; bn: number; ln: number; ay: number; wd: number; cr: number; sw: number };
}

export const PERS: Record<string, BotPersonality> = {
  rush: { n: 'Раш', spd: 1.15, react: 0.75, acc: 0.9, pref: 0.45, cv: 25, camp: 0, mv: 1.25, sf: 1.4, bu: 3, pz: 0.7, fl: 0, st: { st: 1.05, bn: 1.1, ln: 0.03, ay: -0.005, wd: 0.16, cr: 0, sw: 1.2 } },
  tact: { n: 'Тактик', spd: 0.95, react: 1, acc: 1.1, pref: 1.1, cv: 55, camp: 0.45, mv: 0.8, sf: 0.8, bu: 3, pz: 1, fl: 0, st: { st: 0.95, bn: 0.8, ln: 0, ay: 0, wd: 0.15, cr: 0, sw: 0.6 } },
  camp: { n: 'Кемпер', spd: 0.85, react: 1.05, acc: 1.15, pref: 1.5, cv: 40, camp: 0.95, mv: 0.2, sf: 0.5, bu: 4, pz: 1.2, fl: 0, st: { st: 0.9, bn: 0.7, ln: -0.01, ay: 0.005, wd: 0.155, cr: 0, sw: 0.4 } },
  snipe: { n: 'Снайпер', spd: 0.8, react: 1.2, acc: 1.25, pref: 1.8, cv: 45, camp: 1, mv: 0, sf: 0.4, bu: 1, pz: 1.4, fl: 0, st: { st: 0.9, bn: 0.7, ln: -0.01, ay: 0.005, wd: 0.15, cr: 0, sw: 0.3 } },
  flank: { n: 'Обходчик', spd: 1.05, react: 0.95, acc: 1, pref: 0.9, cv: 40, camp: 0.1, mv: 1, sf: 1.1, bu: 3, pz: 0.9, fl: 1, st: { st: 1.0, bn: 0.95, ln: 0.02, ay: 0, wd: 0.155, cr: 0, sw: 0.9 } },
  rookie: { n: 'Новичок', spd: 1, react: 1.35, acc: 0.6, pref: 1, cv: 65, camp: 0.2, mv: 0.9, sf: 2, bu: 6, pz: 0.4, fl: 0, st: { st: 0.92, bn: 1.0, ln: 0, ay: -0.015, wd: 0.17, cr: 0, sw: 1.3 } },
  vet: { n: 'Ветеран', spd: 1, react: 0.85, acc: 1.2, pref: 1, cv: 40, camp: 0.25, mv: 1, sf: 1, bu: 3, pz: 0.9, fl: 0, st: { st: 1, bn: 0.88, ln: 0.015, ay: 0, wd: 0.155, cr: 0, sw: 0.75 } },
};

export interface SoldierRig {
  root: THREE.Group;
  bones: THREE.Bone[];
  setStyle: (o: Partial<BotPersonality['st']>) => void;
  setGun: (id: string) => void;
  update: (o: { dt?: number; vx?: number; vz?: number; ap?: number; kick?: number; ra?: number; slash?: number }) => void;
  flash: (on: boolean, t: number) => void;
  ragStart: (v0: THREE.Vector3, imp: THREE.Vector3) => void;
  ragUpdate: (dt: number, groundAt: (x: number, y: number, z: number) => number | null, collide: (p: THREE.Vector3, r: number, feet: number) => void) => void;
  ragReset?: () => void;
}
