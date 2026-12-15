export type KeyAction =
  | 'forward'
  | 'backward'
  | 'left'
  | 'right'
  | 'jump'
  | 'crouch'
  | 'sprint'
  | 'reload'
  | 'grenadeCycle'
  | 'grenadeThrow'
  | 'interact'
  | 'heal'
  | 'inspect';

export type BindingsMap = Record<KeyAction, string>;

export const DEFAULT_BINDINGS: BindingsMap = {
  forward: 'KeyW',
  backward: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  crouch: 'ControlLeft',
  sprint: 'ShiftLeft',
  reload: 'KeyR',
  grenadeCycle: 'KeyG',
  grenadeThrow: 'KeyF',
  interact: 'KeyE',
  heal: 'KeyH',
  inspect: 'KeyV',
};

export const ACTION_LABELS: Record<KeyAction, string> = {
  forward: 'Вперёд',
  backward: 'Назад',
  left: 'Влево',
  right: 'Вправо',
  jump: 'Прыжок',
  crouch: 'Присесть',
  sprint: 'Спринт',
  reload: 'Перезарядка',
  grenadeCycle: 'Сменить гранату',
  grenadeThrow: 'Бросить гранату',
  interact: 'Взаимодействие (E)',
  heal: 'Использовать аптечку',
  inspect: 'Осмотр оружия',
};

export function formatKey(code?: string): string {
  if (!code) return '—';
  return code
    .replace('Key', '')
    .replace('Digit', '')
    .replace('ControlLeft', 'L-Ctrl')
    .replace('ControlRight', 'R-Ctrl')
    .replace('ShiftLeft', 'L-Shift')
    .replace('ShiftRight', 'R-Shift')
    .replace('Space', 'Пробел')
    .replace('ArrowUp', '↑')
    .replace('ArrowDown', '↓')
    .replace('ArrowLeft', '←')
    .replace('ArrowRight', '→');
}

export type GrenadeType = 'he' | 'flash' | 'smoke' | 'molotov';

export const GRENADE_TYPES: GrenadeType[] = ['he', 'flash', 'smoke', 'molotov'];

export interface GrenadeSpec {
  name: string;
  color: number;
  hudColor: string;
  fuse: number;
  radius: number;
  dmg?: number;
}

export const GRENADE_INFO: Record<GrenadeType, GrenadeSpec> = {
  he: { name: 'HE', color: 0x3a5a2a, hudColor: '#88ff66', fuse: 3.0, radius: 7, dmg: 130 },
  flash: { name: 'FLASH', color: 0xcccccc, hudColor: '#ffffff', fuse: 1.8, radius: 16 },
  smoke: { name: 'SMOKE', color: 0x888888, hudColor: '#aabbcc', fuse: 1.8, radius: 10 },
  molotov: { name: 'MOLOTOV', color: 0xdd4422, hudColor: '#ff8844', fuse: 0, radius: 5, dmg: 20 },
};

export type WeaponCategory = 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'sniper' | 'heavy';

export const ARMORY_CATEGORIES: Array<{ id: 'all' | WeaponCategory; label: string }> = [
  { id: 'all', label: 'ВСЕ' },
  { id: 'pistol', label: 'ПИСТОЛЕТЫ' },
  { id: 'smg', label: 'ПП' },
  { id: 'shotgun', label: 'ДРОБОВИКИ' },
  { id: 'rifle', label: 'ВИНТОВКИ' },
  { id: 'sniper', label: 'СНАЙПЕРКИ' },
  { id: 'heavy', label: 'ПУЛЕМЁТЫ' },
];

export interface WaveWeaponConfig {
  key: string;
  name: string;
  category: WeaponCategory;
  price: number;
  purchaseId?: string;
  coinUnlock?: number;
  desc: string;
  strikeId: string | null;
  fbxFile: string | null;
  vmScale: number;
  hipPos?: [number, number, number];
  hipRot?: [number, number, number];
  adsFov?: number;
  adsZ?: number;
  dmg: number;
  rpm: number;
  auto: boolean;
  mag: number;
  spread: number;
  moveSpread: number;
  pellets: number;
  reloadTime: number;
  headMul: number;
  range: number;
  vol: number;
  sndFreq: number;
  sndThump: number;
  muzzle: number;
  kick: number;
  zoom?: boolean;
  zoomFov?: number;
}

export const WEAPON_CONFIGS: WaveWeaponConfig[] = [
  { key: 'pistol', name: 'USP-S', category: 'pistol', price: 0, desc: 'Сбалансированный тактический пистолет с высокой точностью.', strikeId: 'usp', fbxFile: 'Pistol_2', vmScale: 0.86, hipPos: [0.168, -0.152, -0.492], hipRot: [-0.008, 0.065, -0.042], adsFov: 56, adsZ: -0.27, dmg: 28, rpm: 430, auto: false, mag: 12, spread: 0.008, moveSpread: 0.03, pellets: 1, reloadTime: 2.0, headMul: 4, range: 150, vol: 0.22, sndFreq: 1200, sndThump: 110, muzzle: 0.26, kick: 0.03 },
  { key: 'glock', name: 'GLOCK-18', category: 'pistol', price: 200, desc: 'Лёгкий пистолет с увеличенным магазином на 20 патронов.', strikeId: 'glock', fbxFile: 'Pistol_1', vmScale: 0.86, hipPos: [0.168, -0.152, -0.492], hipRot: [-0.008, 0.065, -0.042], adsFov: 56, adsZ: -0.27, dmg: 20, rpm: 600, auto: false, mag: 20, spread: 0.012, moveSpread: 0.025, pellets: 1, reloadTime: 1.9, headMul: 3, range: 120, vol: 0.18, sndFreq: 1300, sndThump: 120, muzzle: 0.24, kick: 0.018 },
  { key: 'p228', name: 'P228', category: 'pistol', price: 600, desc: 'Классический компактный пистолет Shooter Strike с мягкой отдачей.', strikeId: 'p228', fbxFile: 'Pistol_3', vmScale: 0.86, hipPos: [0.168, -0.152, -0.492], hipRot: [-0.008, 0.065, -0.042], adsFov: 55, adsZ: -0.25, dmg: 31, rpm: 440, auto: false, mag: 13, spread: 0.01, moveSpread: 0.028, pellets: 1, reloadTime: 1.9, headMul: 3.8, range: 145, vol: 0.23, sndFreq: 1120, sndThump: 105, muzzle: 0.26, kick: 0.026 },
  { key: 'fiveseven', name: 'FIVE-SEVEN', category: 'pistol', price: 750, desc: 'Скорострельный бронебойный пистолет на 20 патронов калибра 5.7 мм.', strikeId: 'fiveseven', fbxFile: 'Pistol_4', vmScale: 0.86, hipPos: [0.168, -0.158, -0.492], hipRot: [-0.008, 0.065, -0.042], adsFov: 55, adsZ: -0.25, dmg: 25, rpm: 520, auto: false, mag: 20, spread: 0.009, moveSpread: 0.026, pellets: 1, reloadTime: 2.0, headMul: 4, range: 160, vol: 0.22, sndFreq: 1250, sndThump: 108, muzzle: 0.26, kick: 0.024 },
  { key: 'deagle', name: 'DEAGLE', category: 'pistol', price: 700, desc: 'Крупнокалиберный пистолет, пробивающий броню и шлемы.', strikeId: 'deagle', fbxFile: 'Revolver_1', vmScale: 0.86, hipPos: [0.170, -0.150, -0.498], hipRot: [-0.008, 0.065, -0.042], adsFov: 54, adsZ: -0.26, dmg: 64, rpm: 267, auto: false, mag: 7, spread: 0.005, moveSpread: 0.055, pellets: 1, reloadTime: 2.3, headMul: 4, range: 180, vol: 0.35, sndFreq: 850, sndThump: 65, muzzle: 0.3, kick: 0.075 },
  { key: 'mp5', name: 'MP5 NAVY', category: 'smg', price: 1500, desc: 'Скорострельный пистолет-пулемёт для ближних и средних дистанций.', strikeId: 'mp5', fbxFile: 'SubmachineGun_1', vmScale: 0.92, hipPos: [0.168, -0.205, -0.535], hipRot: [-0.012, 0.085, -0.032], adsFov: 52, adsZ: -0.21, dmg: 23, rpm: 800, auto: true, mag: 30, spread: 0.019, moveSpread: 0.038, pellets: 1, reloadTime: 2.2, headMul: 3, range: 140, vol: 0.2, sndFreq: 1000, sndThump: 75, muzzle: 0.38, kick: 0.025 },
  { key: 'ump', name: 'UMP45', category: 'smg', price: 1700, desc: 'Классический ПП .45 ACP с высоким уроном за выстрел и точным спреем.', strikeId: 'ump', fbxFile: 'SubmachineGun_2', vmScale: 0.92, hipPos: [0.168, -0.202, -0.535], hipRot: [-0.012, 0.085, -0.032], adsFov: 52, adsZ: -0.21, dmg: 29, rpm: 620, auto: true, mag: 25, spread: 0.017, moveSpread: 0.036, pellets: 1, reloadTime: 2.3, headMul: 3.2, range: 150, vol: 0.24, sndFreq: 860, sndThump: 70, muzzle: 0.38, kick: 0.029 },
  { key: 'p90', name: 'P90', category: 'smg', price: 2350, desc: 'Высокая плотность огня и магазин на 50 патронов.', strikeId: 'p90', fbxFile: 'SubmachineGun_3', vmScale: 0.88, hipPos: [0.172, -0.212, -0.552], hipRot: [-0.014, 0.095, -0.032], adsFov: 52, adsZ: -0.21, dmg: 21, rpm: 900, auto: true, mag: 50, spread: 0.023, moveSpread: 0.042, pellets: 1, reloadTime: 3.0, headMul: 3, range: 130, vol: 0.2, sndFreq: 1050, sndThump: 72, muzzle: 0.38, kick: 0.022 },
  { key: 'm3', name: 'M3 SUPER 90', category: 'shotgun', price: 1700, desc: 'Классический помповый дробовик Shooter Strike — сокрушительный залп в упор.', strikeId: 'm3', fbxFile: 'Shotgun_1', vmScale: 0.88, hipPos: [0.170, -0.206, -0.555], hipRot: [-0.012, 0.085, -0.032], adsFov: 56, adsZ: -0.22, dmg: 18, rpm: 72, auto: false, mag: 8, spread: 0.05, moveSpread: 0.02, pellets: 9, reloadTime: 2.8, headMul: 2.2, range: 52, vol: 0.38, sndFreq: 560, sndThump: 56, muzzle: 0.52, kick: 0.095 },
  { key: 'shotgun', name: 'XM1014', category: 'shotgun', price: 2000, desc: 'Полуавтоматический боевой дробовик с 9 дробинами за выстрел.', strikeId: 'xm1014', fbxFile: 'Shotgun_2', vmScale: 0.88, hipPos: [0.170, -0.206, -0.555], hipRot: [-0.012, 0.085, -0.032], adsFov: 56, adsZ: -0.22, dmg: 15, rpm: 140, auto: false, mag: 8, spread: 0.055, moveSpread: 0.02, pellets: 9, reloadTime: 2.9, headMul: 2, range: 45, vol: 0.35, sndFreq: 600, sndThump: 60, muzzle: 0.5, kick: 0.085 },
  { key: 'famas', name: 'FAMAS', category: 'rifle', price: 2050, desc: 'Надёжная штурмовая булл-пап винтовка для контроля флангов.', strikeId: 'famas', fbxFile: 'AssaultRifle2_2', vmScale: 0.89, hipPos: [0.172, -0.212, -0.558], hipRot: [-0.012, 0.092, -0.032], adsFov: 48, adsZ: -0.21, dmg: 28, rpm: 700, auto: true, mag: 25, spread: 0.013, moveSpread: 0.046, pellets: 1, reloadTime: 2.4, headMul: 4, range: 190, vol: 0.26, sndFreq: 930, sndThump: 74, muzzle: 0.48, kick: 0.032 },
  { key: 'galil', name: 'GALIL', category: 'rifle', price: 1800, desc: 'Автомат с увеличенным магазином на 35 патронов.', strikeId: 'galil', fbxFile: 'AssaultRifle_2', vmScale: 0.90, hipPos: [0.170, -0.208, -0.552], hipRot: [-0.012, 0.085, -0.032], adsFov: 48, adsZ: -0.21, dmg: 32, rpm: 666, auto: true, mag: 35, spread: 0.016, moveSpread: 0.05, pellets: 1, reloadTime: 2.6, headMul: 4, range: 200, vol: 0.28, sndFreq: 920, sndThump: 76, muzzle: 0.5, kick: 0.036 },
  { key: 'm4', name: 'M4A1', category: 'rifle', price: 3100, desc: 'Точная и управляемая штурмовая винтовка спецподразделений.', strikeId: 'm4a1', fbxFile: 'AssaultRifle2_1', vmScale: 0.90, hipPos: [0.170, -0.208, -0.552], hipRot: [-0.012, 0.085, -0.032], adsFov: 48, adsZ: -0.21, dmg: 31, rpm: 666, auto: true, mag: 30, spread: 0.01, moveSpread: 0.04, pellets: 1, reloadTime: 2.5, headMul: 4, range: 200, vol: 0.26, sndFreq: 950, sndThump: 78, muzzle: 0.5, kick: 0.033 },
  { key: 'rifle', name: 'AK-47', category: 'rifle', price: 2700, desc: 'Легендарный калибр 7.62 с сокрушительным уроном в голову.', strikeId: 'ak47', fbxFile: 'AssaultRifle_1', vmScale: 0.90, hipPos: [0.170, -0.210, -0.552], hipRot: [-0.012, 0.085, -0.032], adsFov: 48, adsZ: -0.21, dmg: 35, rpm: 600, auto: true, mag: 30, spread: 0.013, moveSpread: 0.052, pellets: 1, reloadTime: 2.5, headMul: 4, range: 220, vol: 0.3, sndFreq: 900, sndThump: 80, muzzle: 0.52, kick: 0.038 },
  { key: 'sg552', name: 'SG 552', category: 'rifle', price: 3500, desc: 'Штурмовая винтовка SG 552 Commando из Shooter Strike с оптическим прицелом.', strikeId: 'sg552', fbxFile: 'Bullpup_2', vmScale: 0.89, hipPos: [0.172, -0.216, -0.558], hipRot: [-0.012, 0.092, -0.032], dmg: 36, rpm: 650, auto: true, mag: 30, spread: 0.0085, moveSpread: 0.045, pellets: 1, reloadTime: 2.6, headMul: 3.8, range: 240, vol: 0.29, sndFreq: 880, sndThump: 75, muzzle: 0.5, kick: 0.036, zoom: true, zoomFov: 24 },
  { key: 'aug', name: 'AUG', category: 'rifle', price: 3300, desc: 'Штурмовая винтовка с интегрированной оптикой на ПКМ.', strikeId: 'aug', fbxFile: 'Bullpup_1', vmScale: 0.89, hipPos: [0.172, -0.212, -0.558], hipRot: [-0.012, 0.092, -0.032], dmg: 42, rpm: 545, auto: true, mag: 30, spread: 0.008, moveSpread: 0.048, pellets: 1, reloadTime: 2.7, headMul: 3, range: 250, vol: 0.32, sndFreq: 800, sndThump: 70, muzzle: 0.5, kick: 0.042, zoom: true, zoomFov: 20 },
  { key: 'scout', name: 'SCOUT', category: 'sniper', price: 1700, desc: 'Лёгкая снайперская винтовка для быстрых выстрелов в голову.', strikeId: 'scout', fbxFile: 'SniperRifle_1', vmScale: 0.84, hipPos: [0.174, -0.212, -0.575], hipRot: [-0.012, 0.085, -0.032], dmg: 80, rpm: 80, auto: false, mag: 10, spread: 0.002, moveSpread: 0.07, pellets: 1, reloadTime: 2.5, headMul: 3, range: 280, vol: 0.32, sndFreq: 800, sndThump: 62, muzzle: 0.58, kick: 0.06, zoom: true, zoomFov: 32 },
  { key: 'g3sg1', name: 'G3/SG1', category: 'sniper', price: 5000, desc: 'Автоматическая снайперская винтовка Shooter Strike с магазином на 20 патронов.', strikeId: 'g3sg1', fbxFile: 'SniperRifle_3', vmScale: 0.84, hipPos: [0.174, -0.212, -0.575], hipRot: [-0.012, 0.085, -0.032], dmg: 76, rpm: 240, auto: true, mag: 20, spread: 0.003, moveSpread: 0.068, pellets: 1, reloadTime: 2.9, headMul: 2.6, range: 300, vol: 0.35, sndFreq: 770, sndThump: 58, muzzle: 0.62, kick: 0.065, zoom: true, zoomFov: 22 },
  { key: 'sniper', name: 'AWP', category: 'sniper', price: 4750, purchaseId: 'start_awp', coinUnlock: 600, desc: 'Крупнокалиберная снайперская винтовка — один выстрел, одна цель.', strikeId: 'awp', fbxFile: 'SniperRifle_2', vmScale: 0.84, hipPos: [0.174, -0.212, -0.575], hipRot: [-0.012, 0.085, -0.032], dmg: 165, rpm: 46, auto: false, mag: 10, spread: 0.0015, moveSpread: 0.09, pellets: 1, reloadTime: 3.3, headMul: 2, range: 320, vol: 0.4, sndFreq: 750, sndThump: 55, muzzle: 0.65, kick: 0.11, zoom: true, zoomFov: 20 },
  { key: 'negev', name: 'NEGEV', category: 'heavy', price: 4000, purchaseId: 'start_negev', coinUnlock: 800, desc: 'Ручной пулемёт на 100 патронов для подавления целых волн.', strikeId: 'negev', fbxFile: null, vmScale: 0.84, hipPos: [0.176, -0.216, -0.580], hipRot: [-0.012, 0.085, -0.032], adsFov: 50, adsZ: -0.22, dmg: 26, rpm: 1000, auto: true, mag: 100, spread: 0.03, moveSpread: 0.07, pellets: 1, reloadTime: 5.2, headMul: 3, range: 180, vol: 0.24, sndFreq: 850, sndThump: 70, muzzle: 0.58, kick: 0.028 },
];

export type BotClass = 'assault' | 'medic' | 'red_standard';
export type EnemyType = 'normal' | 'runner' | 'sniper' | 'shielded' | 'boss';

export const BOT_CLASSES: Record<
  BotClass,
  {
    color: number;
    accent: number;
    legColor: number;
    hp: number;
    speed: number;
    accuracy: number;
    damage: number;
    fireRate: number;
    preferRange: number;
  }
> = {
  assault: { color: 0x2a4a7a, accent: 0x55aaff, legColor: 0x18284a, hp: 150, speed: 5.6, accuracy: 0.62, damage: 12, fireRate: 0.32, preferRange: 12 },
  medic: { color: 0x1f5a3a, accent: 0x44dd88, legColor: 0x143a24, hp: 130, speed: 5.2, accuracy: 0.5, damage: 8, fireRate: 0.42, preferRange: 10 },
  red_standard: { color: 0x7a1a1a, accent: 0xff4422, legColor: 0x4a1212, hp: 150, speed: 5.6, accuracy: 0.55, damage: 10, fireRate: 0.38, preferRange: 13 },
};

export const ENEMY_TYPES = {
  normal: { hp: 95, speed: 3.1, prefer: 11, fire: 0.85, accuracy: 0.34, damage: 7, scale: 1, shoots: true, contact: 0, contactRate: 0.9, headshotOnly: false },
  runner: { hp: 55, speed: 5.8, prefer: 1.6, fire: 999, accuracy: 0, damage: 0, scale: 0.95, shoots: false, contact: 14, contactRate: 0.7, headshotOnly: false },
  sniper: { hp: 80, speed: 2.0, prefer: 28, fire: 1.7, accuracy: 0.82, damage: 26, scale: 1.0, shoots: true, contact: 0, contactRate: 0.9, headshotOnly: false },
  shielded: { hp: 220, speed: 2.3, prefer: 10, fire: 1.2, accuracy: 0.3, damage: 10, scale: 1.1, shoots: true, contact: 0, contactRate: 0.9, headshotOnly: true },
};

export interface MenuShopItem {
  id: string;
  icon: string;
  title: string;
  desc: string;
  price: number;
}

export const MENU_SHOP_ITEMS: MenuShopItem[] = [
  { id: 'skip_wave', icon: '⏭', title: 'Пропустить волну', desc: 'Начать сразу с волны +1', price: 500 },
  { id: 'start_armor', icon: '🛡', title: 'Старт с 200 брони', desc: '+200 брони на старте боя', price: 300 },
  { id: 'start_hp', icon: '❤', title: 'Старт с макс. HP', desc: 'Полное HP на старте', price: 200 },
  { id: 'start_awp', icon: '🎯', title: 'Старт с AWP', desc: 'Снайперская винтовка с самого начала', price: 600 },
  { id: 'start_negev', icon: '🔥', title: 'Старт с NEGEV', desc: 'Пулемёт с 100 патронами', price: 800 },
  { id: 'xp_x2', icon: '⭐', title: 'x2 опыт (навсегда)', desc: 'Удвоенный XP за все действия', price: 1500 },
  { id: 'coin_magnet', icon: '🧲', title: 'Магнит монет', desc: 'Монеты притягиваются с 3 м', price: 1000 },
];

export interface SaveProfile {
  nickname: string;
  coins: number;
  xp: number;
  level: number;
  wave: number;
  score: number;
  savedAt: string;
  purchases: Record<string, boolean>;
}

export interface KillFeedItem {
  id: number;
  text: string;
  color: string;
}

export type GameState = 'menu' | 'playing' | 'intermission' | 'dead';

export interface WaveHudSnapshot {
  state: GameState;
  paused: boolean;
  armoryOpen: boolean;
  wave: number;
  score: number;
  coins: number;
  xp: number;
  level: number;
  hp: number;
  maxHealth: number;
  armor: number;
  maxArmor: number;
  regen: boolean;
  medkits: number;
  maxMedkits: number;
  ammo: number;
  mag: number;
  reloading: boolean;
  weaponName: string;
  weaponKey: string;
  isScoped: boolean;
  isAds: boolean;
  crosshairGap: number;
  grenadeName: string;
  grenadeColor: string;
  grenadeCount: number;
  alliesAlive: number;
  alliesTotal: number;
  enemiesAlive: number;
  enemiesTotal: number;
  bossHpPct: number | null;
  intermissionLeft: number;
  upgradesSpeed: number;
  upgradesDamage: number;
  hurtOpacity: number;
  flashOpacity: number;
  stanceText: string;
  ladderHint: boolean;
  interactHint: string | null;
  killStreak: number;
}

export interface WaveCallbacks {
  onHud: (hud: WaveHudSnapshot) => void;
  onMessage: (text: string, durationSec: number, color: string) => void;
  onStreakAlert?: (title: string, sub: string, color: string) => void;
  onToast: (text: string) => void;
  onKillFeed: (item: KillFeedItem) => void;
  onHitMarker: (info: { kill: boolean; headshot: boolean }) => void;
  onCoinsChange: (coins: number) => void;
  onPointerLockLost: () => void;
  onContextLost: (lost: boolean) => void;
}

export const HOLE = { minX: 6, maxX: 14, minZ: -6, maxZ: 2 };
export const BASEMENT = { minX: -14, maxX: 14, minZ: -14, maxZ: 14, y: -3 };
export const LEVELS = [0, 5000, 15000];
export const MAX_MEDKITS = 3;

export const MOVE_BASE = 6.4;
export const MOVE_SPRINT = 9.8;
export const MOVE_CROUCH = 1.9;
export const JUMP_VEL = 7.6;
export const GRAVITY = 22;
export const REGEN_DELAY = 5.0;
export const REGEN_RATE = 12;
