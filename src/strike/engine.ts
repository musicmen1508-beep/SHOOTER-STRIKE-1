import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createArticulatedSoldier } from './characterBuilder';
import { buildDust2Environment, Dust2Environment } from './mapEnvironment';
import {
  BP,
  DEF,
  GGL,
  LoadedStrikeAssets,
  MODES,
  ModeDef,
  ModeKey,
  PERS,
  RGM,
  SoldierRig,
  Team,
  W,
} from './types';
import { buildWeaponModels, SoundFX } from './weaponModels';

const NAMES = ['Саня', 'Дима', 'Макс', 'Лёха', 'Артём', 'Витя', 'Ромка', 'Кирилл', 'Паша', 'Игорь', 'Стас', 'Глеб', 'Назар', 'Тимур', 'Женя', 'Гоша'];
const GUP = new THREE.Vector3(0, 1, 0);

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return false;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(name);
  } catch {
    return false;
  }
}

function safePointerLock(el: HTMLElement | null) {
  if (!el?.requestPointerLock) return;
  try {
    Promise.resolve(el.requestPointerLock() as unknown).catch(() => {});
  } catch {
    // ignore pointer lock restrictions
  }
}

export type GamePhase = 'menu' | 'buy' | 'live' | 'end';

export interface HudSnapshot {
  phase: GamePhase;
  mode: ModeKey;
  modeDef: ModeDef;
  team: Team;
  hp: number;
  ammo: number;
  reserve: number;
  weaponId: string;
  weaponName: string;
  weaponCls: string;
  money: number;
  aliveT: number;
  aliveCT: number;
  scoreT: number;
  scoreCT: number;
  timeLeft: number;
  level: number;
  maxLevel: number;
  rgMode: number;
  rgLabel: string;
  zoomed: boolean;
  reloading: boolean;
  reloadPct: number;
  grenades: number;
  slot: number;
  slots: Array<string | null>;
  touch: boolean;
  bloodEnabled: boolean;
  dead: boolean;
  canBuy: boolean;
  buyOpen: boolean;
}

export interface EngineCallbacks {
  onHud: (hud: HudSnapshot) => void;
  onMessage: (text: string, durationSec: number) => void;
  onDamageFlash: (amount: number) => void;
  onHitMarker: (headshot: boolean) => void;
  onKnobMove: (dx: number, dy: number) => void;
}

interface BotEntity {
  g: THREE.Group;
  sol: SoldierRig;
  team: Team;
  w: string;
  hp: number;
  ammo: number;
  rel: number;
  react: number;
  acc: number;
  pref: number;
  sd: number;
  sdt: number;
  th: number;
  fire: number;
  burst: number;
  pause: number;
  rp: number;
  gt: number;
  path: THREE.Vector3[];
  wp: number;
  fall: number;
  dead: boolean;
  tgt: { p: THREE.Vector3; d: number; bot?: BotEntity; pl?: number } | null;
  vis: Array<{ p: THREE.Vector3; d: number; bot?: BotEntity; pl?: number }>;
  mem: { p: THREE.Vector3; t: number } | null;
  hurt: number;
  cover: boolean;
  goal: THREE.Vector3 | null;
  seen: number;
  kick: number;
  fl: number;
  ap: number;
  px: number;
  pz: number;
  gy: number;
  i: number;
  lvl: number;
  ps: (typeof PERS)[keyof typeof PERS];
  name: string;
  dummy?: boolean;
  passive?: boolean;
  home?: THREE.Vector3;
  sh?: THREE.Mesh;
  rz?: number;
  mel?: number;
  sl?: number;
  sk?: number;
  sx?: number;
  sz?: number;
  waitT?: number;
  scan?: number;
  avS?: number;
  avT?: number;
}

interface GrenadeEntity {
  m: THREE.Object3D;
  v: THREE.Vector3;
  t: number;
  s: THREE.Vector3;
}

interface DropEntity {
  m: THREE.Object3D;
  v: THREE.Vector3;
  t: number;
  s: THREE.Vector3;
}

interface FxEntity {
  t: number;
  L: number;
  m: THREE.Object3D;
  v?: THREE.Vector3;
  u: (f: FxEntity, k: number, dt: number) => void;
}

export class StrikeEngine {
  private container: HTMLElement;
  private assets: LoadedStrikeAssets;
  private cb: EngineCallbacks;

  private renderer: THREE.WebGLRenderer;
  private isSoftwareGl: boolean;
  private scene: THREE.Scene;
  private cam: THREE.PerspectiveCamera;
  private vm: THREE.Group;
  private env: Dust2Environment;
  private wg: Record<string, THREE.Object3D>;
  private sfx = new SoundFX();

  private touch: boolean;
  private fp: SoldierRig | null = null;
  private bots: BotEntity[] = [];
  private GR: GrenadeEntity[] = [];
  private DR: DropEntity[] = [];
  private FX: FxEntity[] = [];

  private phase: GamePhase = 'menu';
  private MODE: ModeKey = 'cls';
  private MO: ModeDef = MODES.cls;
  private rgMode = 0;
  private buyOpen = false;

  private timer = 0;
  private rt = 0;
  private round = 1;
  private diff = 0.25;
  private flash = 0;
  private shake = 0;
  private T = 0;
  private lastHudSig = '';
  private stepDist = 0;

  private BLOOD = true;
  private BLP: THREE.Vector3 | null = null;
  private BD: THREE.Mesh[] = [];
  private BM: THREE.Mesh[] = [];
  private BPS: Array<{ m: THREE.Mesh; v: THREE.Vector3; l: number; gy: number }> = [];
  private POOLS: Array<{ m: THREE.Mesh; b: BotEntity; t: number; max: number }> = [];
  private bdi = 0;
  private bpi = 0;

  private PT: Array<{ m: THREE.Mesh; v: THREE.Vector3; l: number }> = [];
  private pi = 0;

  private shGeo: THREE.PlaneGeometry;
  private shMat: THREE.MeshBasicMaterial;
  private dGeo: THREE.PlaneGeometry;
  private dMat: THREE.MeshBasicMaterial;
  private bpG: THREE.BoxGeometry;
  private bpM: THREE.MeshBasicMaterial[];
  private poolG: THREE.CircleGeometry;
  private poolM: THREE.MeshBasicMaterial;
  private sphG = new THREE.SphereGeometry(1, 16, 12);
  private boxG = new THREE.BoxGeometry(1, 1, 1);

  private P = {
    gr: 0,
    slot: 0,
    gy: 0,
    hp: 100,
    yaw: 0,
    pitch: 0,
    vy: 0,
    jy: 0,
    w: 'usp',
    pri: null as string | null,
    sec: 'usp' as string | null,
    am: {} as Record<string, number>,
    rs: {} as Record<string, number>,
    cd: 0,
    rl: 0,
    heat: 0,
    kick: 0,
    sw: 0,
    fire: false,
    latch: false,
    money: 800,
    team: 'CT' as Team,
    died: false,
    zoom: false,
    ls: 0,
    lvl: 0,
    rz: 0,
    fv: 0,
    ks: 0,
    up: 0,
    dn: 0,
  };

  private mv = { x: 0, y: 0 };
  private keys: Record<string, number> = {};
  private score = { T: 0, CT: 0 };
  private intel: Record<Team, { p: THREE.Vector3; t: number } | null> = { T: null, CT: null };
  private RH = { t: -9, d: 0 };

  // Scratch vectors (zero GC in loop)
  private readonly rc = new THREE.Raycaster();
  private readonly gray = new THREE.Raycaster();
  private readonly _pv = new THREE.Vector3();
  private readonly _v1 = new THREE.Vector3();
  private readonly _v2 = new THREE.Vector3();
  private readonly _v3 = new THREE.Vector3();

  // Touch tracking
  private tm: Record<number, { k: 'j' | 'f' | 'l'; x?: number; y?: number }> = {};
  private joyEl: HTMLElement | null = null;

  // 3D Weapon previewer for Buy UI
  private pvCanvas: HTMLCanvasElement | null = null;
  private pvRenderer: THREE.WebGLRenderer | null = null;
  private pvScene: THREE.Scene | null = null;
  private pvCam: THREE.PerspectiveCamera | null = null;
  private pvPivot: THREE.Group | null = null;
  private pvId = '';
  private pvBase = Math.PI / 2;
  private pvRot = 0;
  private pvDrag = false;
  private pvRaf = 0;

  // Lifecycle
  private rafId = 0;
  private timeoutId: number | null = null;
  private lastTime = performance.now();
  private disposed = false;
  private contextLost = false;

  constructor(container: HTMLElement, assets: LoadedStrikeAssets, cb: EngineCallbacks) {
    this.container = container;
    this.assets = assets;
    this.cb = cb;

    this.touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    try {
      this.BLOOD = localStorage.getItem('sk_blood') !== '0';
    } catch {
      this.BLOOD = true;
    }

    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.touch && !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });

    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, this.touch ? 1.5 : 2)
    );
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(75, 1, 0.05, 220);
    this.cam.rotation.order = 'YXZ';
    this.scene.add(this.cam);

    this.vm = new THREE.Group();
    this.cam.add(this.vm);

    this.env = buildDust2Environment(this.scene, this.renderer, assets, this.isSoftwareGl);
    this.wg = buildWeaponModels(assets);

    // Pooled impact sparks
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), new THREE.MeshBasicMaterial());
      m.visible = false;
      m.raycast = () => {};
      this.scene.add(m);
      this.PT.push({ m, v: new THREE.Vector3(), l: 0 });
    }

    // Shared blood & contact shadow geometries/materials
    const bTex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const x = c.getContext('2d')!;
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * 6.28;
        const r = Math.random() * 34;
        const cx = 64 + Math.cos(a) * r;
        const cy = 64 + Math.sin(a) * r;
        const rad = 5 + Math.random() * (26 - r * 0.4);
        const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
        g.addColorStop(0, 'rgba(120,6,6,.95)');
        g.addColorStop(0.7, 'rgba(90,4,4,.9)');
        g.addColorStop(1, 'rgba(70,0,0,0)');
        x.fillStyle = g;
        x.beginPath();
        x.arc(cx, cy, rad, 0, 6.28);
        x.fill();
      }
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * 6.28;
        const l = 20 + Math.random() * 40;
        x.strokeStyle = 'rgba(100,5,5,.8)';
        x.lineWidth = 1 + Math.random() * 3;
        x.beginPath();
        x.moveTo(64, 64);
        x.lineTo(64 + Math.cos(a) * l, 64 + Math.sin(a) * l);
        x.stroke();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    })();

    this.dGeo = new THREE.PlaneGeometry(1, 1);
    this.dMat = new THREE.MeshBasicMaterial({
      map: bTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.bpG = new THREE.BoxGeometry(0.035, 0.035, 0.035);
    this.bpM = [0x8a0707, 0xa30b0b, 0x6e0505].map((c) => new THREE.MeshBasicMaterial({ color: c }));
    for (let i = 0; i < 160; i++) {
      const m = new THREE.Mesh(this.bpG, this.bpM[i % 3]);
      m.visible = false;
      m.raycast = () => {};
      this.scene.add(m);
      this.BPS.push({ m, v: new THREE.Vector3(), l: 0, gy: 0 });
    }
    this.poolG = new THREE.CircleGeometry(1, 20);
    this.poolM = new THREE.MeshBasicMaterial({
      color: 0x5a0505,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    const shTex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const x = c.getContext('2d')!;
      const g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
      g.addColorStop(0, 'rgba(0,0,0,.55)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, 64, 64);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    this.shGeo = new THREE.PlaneGeometry(1.1, 1.1);
    this.shMat = new THREE.MeshBasicMaterial({
      map: shTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    // Camera initial scenic menu viewpoint on Dust 2
    const initPos = this.spawn('CT', 0);
    this.cam.position.set(initPos.x, initPos.y + 3.2, initPos.z);
    this.P.yaw = Math.PI * 0.75;
    this.P.pitch = -0.15;

    this.bindEvents();
    this.onResize();
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.cam);
    }
    this.emitHud();
    this.scheduleNext();
  }

  // ===== PUBLIC CONTROL API (called from React UI) =====

  setJoystickElement(el: HTMLElement | null) {
    this.joyEl = el;
  }

  setMode(mode: ModeKey) {
    this.MODE = mode;
    this.MO = MODES[mode];
    this.emitHud();
  }

  toggleBlood() {
    this.BLOOD = !this.BLOOD;
    try {
      localStorage.setItem('sk_blood', this.BLOOD ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    this.emitHud();
  }

  beginMatch(team: Team) {
    this.sfx.unlock();
    this.score.T = 0;
    this.score.CT = 0;
    this.round = 1;
    this.P.money = 800;
    this.P.ls = 0;
    this.P.gr = 0;
    this.P.lvl = 0;
    this.P.rs = {};
    this.P.am = {};
    this.P.team = team;
    this.P.pri = null;
    this.P.sec = DEF[team];
    this.P.w = this.P.sec;

    if (this.fp) {
      this.vm.remove(this.fp.root);
    }
    const meta = team === 'T' ? this.assets.metaSA : this.assets.metaR;
    this.fp = createArticulatedSoldier(team === 'T' ? 'A' : 'R', team, true, meta, this.wg);
    this.fp.root.rotation.y = Math.PI;
    this.fp.root.position.set(0, -1.62, 0);
    this.vm.add(this.fp.root);

    if (this.touch) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
    this.startRound();
  }

  toMenu() {
    this.phase = 'menu';
    this.buyOpen = false;
    this.clearBlood();
    this.bots.forEach((b) => this.scene.remove(b.g));
    this.bots = [];
    this.DR.forEach((d) => this.scene.remove(d.m));
    this.DR.length = 0;
    this.GR.forEach((g) => this.scene.remove(g.m));
    this.GR.length = 0;
    this.vm.visible = false;
    this.P.fire = false;
    this.P.zoom = false;
    const initPos = this.spawn('CT', 0);
    this.cam.position.set(initPos.x, initPos.y + 3.2, initPos.z);
    this.P.pitch = -0.15;
    if (document.pointerLockElement) document.exitPointerLock();
    this.emitHud();
  }

  cycleRangeMode() {
    this.rgMode = (this.rgMode + 1) % 3;
    this.respawnRange();
    this.emitHud();
  }

  toggleBuy() {
    if (this.phase === 'buy' || (this.MO.free && this.phase === 'live')) {
      this.buyOpen = !this.buyOpen;
      if (this.buyOpen) {
        this.P.fire = false;
        this.P.zoom = false;
        if (document.pointerLockElement) document.exitPointerLock();
      } else if (!this.touch && this.phase === 'live') {
        safePointerLock(this.renderer.domElement);
      }
      this.emitHud();
    }
  }

  closeBuyToPlay() {
    this.buyOpen = false;
    if (this.phase === 'buy') this.phase = 'live';
    if (!this.touch) safePointerLock(this.renderer.domElement);
    this.emitHud();
  }

  buyOrEquipWeapon(id: string) {
    this.sfx.unlock();
    const w = W[id];
    if (!w) return;
    if (id === 'gren') {
      const maxG = this.MO.range ? 9 : 2;
      if (this.P.gr < maxG && (this.MO.free || this.P.money >= 300)) {
        if (!this.MO.free) this.P.money -= 300;
        this.P.gr++;
      }
    } else {
      const own = this.P.pri === id || this.P.sec === id;
      if (!own && (this.MO.free || this.P.money >= w.cost)) {
        if (!this.MO.free) this.P.money -= w.cost;
        if (w.cls === 'p') this.P.sec = id;
        else this.P.pri = id;
        this.P.am[id] = w.mag;
        this.P.rs[id] = w.res;
      }
      if (this.P.pri === id || this.P.sec === id) {
        this.P.slot = this.P.pri === id ? 0 : 1;
        this.sel(id);
      }
    }
    this.emitHud();
  }

  getBuyCategories() {
    return [
      ['Пистолеты', 'p'],
      ['Дробовики', 'sg'],
      ['ПП', 's'],
      ['Винтовки', 'r'],
      ['Снайперки', 'sn'],
      ['Гранаты', 'g'],
    ] as const;
  }

  getCategoryWeaponIds(cls: string): string[] {
    if (cls === 'g') return ['gren'];
    return Object.values(W)
      .filter((w) => w.cls === cls && w.id !== 'knife' && w.id !== 'gren' && (this.MO.free || (w.cost > 0 && (!w.team || w.team === this.P.team))))
      .map((w) => w.id);
  }

  // Touch & HUD button triggers
  triggerReload() {
    this.sfx.unlock();
    this.reload();
  }

  triggerJump() {
    this.sfx.unlock();
    this.jump();
  }

  triggerZoom() {
    this.sfx.unlock();
    this.zoom();
  }

  triggerSlot(i: number) {
    this.sfx.unlock();
    this.selSlot(i);
  }

  triggerCycle(d: number) {
    this.sfx.unlock();
    this.cycle(d);
  }

  setTouchAscend(on: boolean) {
    this.P.up = on ? 1 : 0;
  }

  setTouchDescend(on: boolean) {
    this.P.dn = on ? 1 : 0;
  }

  // ===== 3D SHOP PREVIEW CANVAS =====

  attachPreviewCanvas(canvas: HTMLCanvasElement | null, weaponId: string) {
    if (!canvas) {
      if (this.pvRaf) cancelAnimationFrame(this.pvRaf);
      this.pvRaf = 0;
      this.pvCanvas = null;
      return;
    }

    if (this.pvCanvas !== canvas) {
      this.pvCanvas = canvas;
      if (!this.pvRenderer) {
        this.pvRenderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !this.isSoftwareGl });
        this.pvRenderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
        this.pvRenderer.outputColorSpace = THREE.SRGBColorSpace;
        this.pvRenderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.pvRenderer.toneMappingExposure = 1.15;

        this.pvScene = new THREE.Scene();
        const pm = new THREE.PMREMGenerator(this.pvRenderer);
        const re = new RoomEnvironment();
        this.pvScene.environment = pm.fromScene(re, 0.04).texture;
        re.dispose();
        pm.dispose();

        this.pvCam = new THREE.PerspectiveCamera(34, 1, 0.05, 20);
        this.pvCam.position.set(0, 0.2, 1.85);
        this.pvCam.lookAt(0, 0, 0);

        this.pvScene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.0));
        const d1 = new THREE.DirectionalLight(0xfff4e0, 1.6);
        d1.position.set(2, 3, 3);
        this.pvScene.add(d1);
        const d2 = new THREE.DirectionalLight(0x7aa2ff, 0.7);
        d2.position.set(-3, 1, -2);
        this.pvScene.add(d2);

        const floor = new THREE.Mesh(
          new THREE.CircleGeometry(1.1, 40),
          new THREE.MeshBasicMaterial({ color: 0x0b0f14, transparent: true, opacity: 0.48 })
        );
        floor.rotation.x = -Math.PI / 2;
        floor.position.y = -0.55;
        this.pvScene.add(floor);
      }
    }

    this.setPreviewWeapon(weaponId);

    if (!this.pvRaf) {
      const pvLoop = () => {
        if (!this.buyOpen || !this.pvCanvas || !this.pvRenderer || !this.pvScene || !this.pvCam) {
          this.pvRaf = 0;
          return;
        }
        this.pvRaf = requestAnimationFrame(pvLoop);
        const w = this.pvCanvas.clientWidth;
        const h = this.pvCanvas.clientHeight;
        const pr = this.pvRenderer.getPixelRatio();
        if (w && h && (this.pvCanvas.width !== Math.floor(w * pr) || this.pvCanvas.height !== Math.floor(h * pr))) {
          this.pvRenderer.setSize(w, h, false);
          this.pvCam.aspect = w / h;
          this.pvCam.updateProjectionMatrix();
        }
        if (!this.pvDrag) this.pvRot += 0.012;
        if (this.pvPivot) {
          this.pvPivot.rotation.y = this.pvBase + this.pvRot;
          this.pvPivot.rotation.x = 0.12;
        }
        this.pvRenderer.render(this.pvScene, this.pvCam);
      };
      this.pvRaf = requestAnimationFrame(pvLoop);
    }
  }

  setPreviewWeapon(id: string) {
    if (!this.pvScene || !this.wg[id]) return;
    if (this.pvId === id && this.pvPivot) return;
    this.pvId = id;
    if (this.pvPivot) this.pvScene.remove(this.pvPivot);
    const o = this.wg[id].clone(true);
    o.visible = true;
    const pv = new THREE.Group();
    pv.add(o);
    const bx = new THREE.Box3().setFromObject(pv);
    const sz = bx.getSize(new THREE.Vector3());
    const k = 1.35 / Math.max(sz.x, sz.y, sz.z, 0.001);
    o.scale.multiplyScalar(k);
    pv.updateMatrixWorld(true);
    const c = new THREE.Box3().setFromObject(pv).getCenter(new THREE.Vector3());
    o.position.sub(c);
    this.pvBase = W[id].cls === 'g' || W[id].cls === 'k' ? 0 : Math.PI / 2;
    this.pvPivot = pv;
    this.pvScene.add(pv);
  }

  setPreviewDragging(dragging: boolean, deltaX = 0) {
    this.pvDrag = dragging;
    if (deltaX) this.pvRot += deltaX * 0.015;
  }

  // ===== SPAWN, BOTS & GAMEPLAY =====

  private spawn(t: Team, i: number): THREE.Vector3 {
    const L = this.assets.dust2Meta.spawns[t === 'T' ? 'T' : 'CT'];
    const q = L[i % L.length];
    return new THREE.Vector3(q[0], q[1], q[2]);
  }

  private eyesOf(b: BotEntity): THREE.Vector3 {
    return new THREE.Vector3(b.g.position.x, b.g.position.y + 1.5, b.g.position.z);
  }

  private feetOf(p: THREE.Vector3): THREE.Vector3 {
    return p.clone().setY(p.y - 1.55);
  }

  private rndCellFar(from: THREE.Vector3): THREE.Vector3 {
    for (let t = 0; t < 40; t++) {
      const c = this.env.rndCell();
      if (c.distanceTo(from) > 14) return c;
    }
    return this.env.rndCell();
  }

  private coverPath(bp: THREE.Vector3, e: THREE.Vector3): THREE.Vector3[] | null {
    for (let t = 0; t < 30; t++) {
      const c = this.env.rndCell();
      if (Math.hypot(c.x - bp.x, c.z - bp.z) > 16 || Math.abs(c.y - bp.y) > 3) continue;
      if (this.env.los(e, new THREE.Vector3(c.x, c.y + 1.5, c.z))) continue;
      const p = this.env.astar(bp, c);
      if (p && p.length) return p;
    }
    return null;
  }

  private visibleEnemies(b: BotEntity) {
    const e0 = this.eyesOf(b);
    const out: Array<{ p: THREE.Vector3; d: number; bot?: BotEntity; pl?: number }> = [];
    for (const o of this.bots) {
      if (o === b || o.dead || o.team === b.team) continue;
      const e = this.eyesOf(o);
      const d = e.distanceTo(e0);
      if (d < 70 && this.env.los(e0, e)) out.push({ p: e, d, bot: o });
    }
    if (this.P.hp > 0 && this.P.team !== b.team) {
      const e = this.cam.position.clone();
      const d = e.distanceTo(e0);
      if (d < 70 && this.env.los(e0, e)) out.push({ p: e, d, pl: 1 });
    }
    return out.sort((x, y) => x.d - y.d);
  }

  private assignPers(b: BotEntity) {
    const w = W[b.w];
    const ks = ['rush', 'tact', 'camp', 'flank', 'rookie', 'vet'] as const;
    const k = w.cls === 'sn' ? 'snipe' : ks[(Math.random() * ks.length) | 0];
    const p = PERS[k];
    const j = () => Math.random() - 0.5;
    b.ps = p;
    b.name = NAMES[(Math.random() * NAMES.length) | 0];
    b.react *= p.react;
    b.acc = Math.min(0.95, b.acc * p.acc);
    b.pref *= p.pref;
    b.sol.setStyle({
      st: p.st.st * (1 + j() * 0.12),
      bn: p.st.bn * (1 + j() * 0.3),
      ln: p.st.ln + j() * 0.03,
      ay: p.st.ay + j() * 0.015,
      wd: p.st.wd + j() * 0.015,
      cr: p.st.cr + Math.max(0, j() * 0.02),
      sw: p.st.sw * (1 + j() * 0.4),
    });
    const s = 0.96 + Math.random() * 0.1;
    b.g.scale.set(s * (1 + j() * 0.05), s, s * (1 + j() * 0.05));
  }

  private mkBot(team: Team, i: number, lv: number): BotEntity {
    const type: 'R' | 'A' | 'S' = (team === 'T' ? ['A', 'S', 'A', 'S', 'A'] : ['R', 'S', 'R', 'S', 'R'])[i % 5] as 'R' | 'A' | 'S';
    const meta = type === 'R' ? this.assets.metaR : this.assets.metaSA;
    const sol = createArticulatedSoldier(type, team, false, meta, this.wg, i);
    const g = sol.root;

    let w: string;
    const sd = this.spawn(team, i);
    g.position.copy(sd);
    g.rotation.y = Math.atan2(-sd.x, -sd.z);
    if (this.MO.fixed) w = this.MO.fixed;
    else if (this.MO.gg) w = GGL[Math.min(GGL.length - 2, lv || 0)];
    else if (this.MO.range || (this.round < 2 && !this.MO.rs)) w = DEF[team];
    else {
      const r = Math.random();
      const p = BP[team];
      const k = r < 0.2 ? 's' : r < 0.75 ? 'r' : r < 0.87 ? 'sg' : 'sn';
      w = p[k][(Math.random() * p[k].length) | 0];
    }

    sol.setGun(w);
    sol.update({ dt: 0.016, ap: 0.4, kick: 0, ra: 0 });

    const b: BotEntity = {
      g,
      sol,
      team,
      w,
      hp: 100,
      ammo: W[w].mag,
      rel: 0,
      react: 0.9 - 0.5 * this.diff,
      acc: 0.25 + 0.4 * this.diff,
      pref: 9 + Math.random() * 12,
      sd: Math.random() < 0.5 ? 1 : -1,
      sdt: 1 + Math.random() * 1.5,
      th: Math.random() * 0.25,
      fire: 0,
      burst: 0,
      pause: 0,
      rp: 0,
      gt: 0,
      path: [],
      wp: 0,
      fall: 0,
      dead: false,
      tgt: null,
      vis: [],
      mem: null,
      hurt: 0,
      cover: false,
      goal: null,
      seen: 0,
      kick: 0,
      fl: 0,
      ap: 0.4,
      px: sd.x,
      pz: sd.z,
      gy: sd.y,
      i,
      lvl: lv || 0,
      ps: PERS.tact,
      name: 'Бот',
    };
    this.assignPers(b);
    g.traverse((o) => {
      o.userData.bot = b;
    });

    const sh = new THREE.Mesh(this.shGeo, this.shMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.03;
    sh.raycast = () => {};
    g.add(sh);
    b.sh = sh;
    this.scene.add(g);
    return b;
  }

  private turn(b: BotEntity, a: number, dt: number) {
    let d = a - b.g.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    b.g.rotation.y += d * Math.min(1, dt * 14);
  }

  private steerWall(b: BotEntity, dx: number, dz: number, dt: number): { x: number; z: number; blocked: boolean } {
    const bp = b.g.position;
    const r = 0.46;
    const c0 = this.env.probeWall(bp.x, bp.z, bp.y, dx, dz, 2.1, r);
    const wA = 0.44;
    const cw = Math.cos(wA);
    const sw = Math.sin(wA);
    const cL = this.env.probeWall(bp.x, bp.z, bp.y, dx * cw + dz * sw, -dx * sw + dz * cw, 1.55, r);
    const cR = this.env.probeWall(bp.x, bp.z, bp.y, dx * cw - dz * sw, dx * sw + dz * cw, 1.55, r);

    if (c0 > 1.7 && cL > 1.2 && cR > 1.2) {
      b.avT = Math.max(0, (b.avT || 0) - dt);
      if ((b.avT || 0) <= 0) b.avS = 0;
      return { x: dx, z: dz, blocked: false };
    }

    const candAngles = [0.55, -0.55, 0.98, -0.98, 1.44, -1.44, 1.98, -1.98];
    let bestScore = -1e9;
    let bestX = dx;
    let bestZ = dz;
    let bestSign = 1;
    let bestClear = c0;

    for (const a of candAngles) {
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const rx = dx * ca + dz * sa;
      const rz = -dx * sa + dz * ca;
      const clr = this.env.probeWall(bp.x, bp.z, bp.y, rx, rz, 2.8, r);
      const sgn = a >= 0 ? 1 : -1;
      const persist = (b.avT || 0) > 0 && b.avS === sgn ? 0.9 : 0;
      const score = clr + ca * 0.7 + persist - (clr < 0.65 ? 3.5 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestX = rx;
        bestZ = rz;
        bestSign = sgn;
        bestClear = clr;
      }
    }

    if (bestClear < 0.45) {
      return { x: 0, z: 0, blocked: true };
    }
    b.avS = bestSign;
    b.avT = 0.95;
    return { x: bestX, z: bestZ, blocked: false };
  }

  private follow(b: BotEntity, dt: number, sp: number): boolean {
    const p = b.path[0];
    if (!p) return false;
    const d = this._v1.copy(p).sub(b.g.position).setY(0);
    if (d.length() < 0.5) {
      b.path.shift();
      return true;
    }
    d.normalize();
    const st = this.steerWall(b, d.x, d.z, dt);
    if (st.blocked) {
      b.path = [];
      b.goal = null;
      b.rp = 0;
      return false;
    }
    b.g.position.x += st.x * sp * dt;
    b.g.position.z += st.z * sp * dt;
    this.turn(b, Math.atan2(st.x, st.z), dt);
    this.env.collide(b.g.position, 0.4, b.g.position.y);
    return true;
  }

  private sepChars() {
    const A = this.bots.filter((b) => !b.dead);
    for (let i = 0; i < A.length; i++) {
      for (let j = i + 1; j < A.length; j++) {
        const a = A[i].g.position;
        const c = A[j].g.position;
        if (Math.abs(a.y - c.y) > 1.4) continue;
        const dx = c.x - a.x;
        const dz = c.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.7) {
          if (d < 1e-4) {
            a.x -= 0.02;
            continue;
          }
          const k = (0.7 - d) / 2 / d;
          a.x -= dx * k;
          a.z -= dz * k;
          c.x += dx * k;
          c.z += dz * k;
        }
      }
    }
    if (this.P.hp > 0) {
      for (const b of A) {
        const p = b.g.position;
        if (Math.abs(p.y - this.P.gy) > 1.4) continue;
        const dx = p.x - this.cam.position.x;
        const dz = p.z - this.cam.position.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.7 && d > 1e-4) {
          const k = (0.7 - d) / d;
          this.cam.position.x -= dx * k * 0.65;
          this.cam.position.z -= dz * k * 0.65;
          p.x += dx * k * 0.35;
          p.z += dz * k * 0.35;
        }
      }
      this.env.collide(this.cam.position, 0.4, this.P.gy);
    }
    for (const b of A) this.env.collide(b.g.position, 0.4, b.g.position.y);
  }

  private botUpd(b: BotEntity, dt: number, t: number) {
    if (b.dead) {
      b.sol.ragUpdate(dt, this.env.groundAt, this.env.collide);
      if (this.MO.rs) {
        b.rz = (b.rz || 0) + dt;
        if (b.rz > (this.MO.range ? 2.5 : 3)) this.respawnBot(b);
      }
      return;
    }
    if (b.dummy) {
      b.sol.update({ dt, ap: 0.35, kick: 0, ra: 0 });
      return;
    }

    const bp = b.g.position;
    const w = W[b.w];
    const sp = (3 + this.diff * 1.2) * (b.hurt > 0 ? 1.2 : 1) * b.ps.spd;
    let mvg = false;
    let aimPose = false;

    b.th -= dt;
    b.mel = (b.mel || 0) - dt;
    b.rel -= dt;
    b.fire -= dt;
    b.rp -= dt;
    b.pause -= dt;
    b.hurt = Math.max(0, b.hurt - dt);
    b.sdt -= dt;

    if ((b.gt -= dt) <= 0) {
      b.gt = 0.15;
      const gy = this.env.groundAt(bp.x, bp.y + 0.8, bp.z);
      if (gy != null) b.gy = gy;
    }
    if (b.gy != null) bp.y += (b.gy - bp.y) * Math.min(1, dt * 14);

    if (b.th <= 0) {
      b.th = 0.25;
      b.vis = b.passive ? [] : this.visibleEnemies(b);
      b.tgt = b.vis[0] || null;
      if (b.tgt) {
        b.mem = { p: this.feetOf(b.tgt.p), t };
        this.intel[b.team] = { p: this.feetOf(b.tgt.p), t };
      }
      if (b.tgt && b.hp < b.ps.cv && !b.cover) {
        b.cover = true;
        b.path = this.coverPath(bp, b.tgt.p) || [];
      }
      if (b.cover && (!b.tgt || b.hp >= 60)) {
        b.cover = false;
        b.path = [];
      }
      if (!b.cover && !b.tgt) {
        const m =
          b.mem && t - b.mem.t < 7
            ? b.mem
            : this.intel[b.team] && t - this.intel[b.team]!.t < 8
              ? this.intel[b.team]
              : null;
        if (m) {
          if (!b.path.length && b.rp <= 0) {
            b.path = this.env.astar(bp, b.ps.fl && Math.random() < 0.6 ? this.rndNear(m.p) : m.p) || [];
            b.rp = 1.5;
          }
        } else if (!b.path.length && b.rp <= 0) {
          if ((b.waitT || 0) > 0) {
            b.waitT = (b.waitT || 0) - 0.25;
            b.scan = 1;
          } else {
            b.scan = 0;
            b.goal =
              b.goal && b.goal.distanceTo(bp) > 2
                ? b.goal
                : b.passive && b.home
                  ? this.rndNear(b.home)
                  : this.rndCellFar(bp);
            b.path = this.env.astar(bp, b.goal) || [];
            b.rp = b.path.length ? 2 : 0.3;
            if (!b.path.length) b.goal = null;
            b.waitT = Math.random() < b.ps.camp ? 2 + Math.random() * 6 : 0;
          }
        }
      }
    }

    b.seen = b.tgt ? b.seen + dt : 0;

    if (b.tgt && !b.cover) {
      const dv = this._v1.copy(b.tgt.p).sub(bp).setY(0);
      const d = dv.length() || 1;
      dv.normalize();
      const kn = w.cls === 'k';
      const perp = kn
        ? this._v2.copy(dv).multiplyScalar(d < 1.1 ? 0 : sp * 1.3)
        : this._v2.set(-dv.z, 0, dv.x).multiplyScalar(b.sd * sp * 0.55 * b.ps.mv);
      if (!kn) {
        if (d > b.pref + 3) perp.addScaledVector(dv, sp * 0.6);
        else if (d < b.pref - 3) perp.addScaledVector(dv, -sp * 0.5);
      }
      if (b.sdt <= 0) {
        b.sd = -b.sd;
        b.sdt = (1 + Math.random() * 1.5) / b.ps.sf;
      }
      const pLen = Math.hypot(perp.x, perp.z);
      let canStrafe = pLen > 0.05;
      if (canStrafe) {
        const clr = this.env.probeWall(bp.x, bp.z, bp.y, perp.x / pLen, perp.z / pLen, 0.95, 0.44);
        if (clr < 0.72) {
          b.sd = -b.sd;
          b.sdt = 0.9 / b.ps.sf;
          perp.set(-dv.z, 0, dv.x).multiplyScalar(b.sd * sp * 0.55 * b.ps.mv);
          if (!kn) {
            if (d > b.pref + 3) perp.addScaledVector(dv, sp * 0.6);
            else if (d < b.pref - 3) perp.addScaledVector(dv, -sp * 0.5);
          }
          const pLen2 = Math.hypot(perp.x, perp.z);
          if (pLen2 <= 0.05 || this.env.probeWall(bp.x, bp.z, bp.y, perp.x / pLen2, perp.z / pLen2, 0.85, 0.44) < 0.62) {
            canStrafe = false;
          }
        }
      }
      if (canStrafe) {
        bp.addScaledVector(perp, dt);
        this.env.collide(bp, 0.4, bp.y);
        mvg = true;
      }
    } else if (b.path.length) {
      mvg = this.follow(b, dt, sp);
    }

    if (mvg && !b.tgt) {
      b.sk = (b.sk || 0) + dt;
      if (b.sk > 0.45) {
        if (Math.hypot(bp.x - (b.sx || 0), bp.z - (b.sz || 0)) < 0.22) {
          b.path = [];
          b.rp = 0;
          b.goal = null;
          b.mem = null;
          b.avS = b.avS ? -b.avS : 1;
          b.avT = 0.8;
        }
        b.sx = bp.x;
        b.sz = bp.z;
        b.sk = 0;
      }
    }

    if (b.tgt && b.tgt.d < 2.2 && (b.mel || 0) <= 0) {
      b.mel = 0.7;
      b.sl = 1;
      if (Math.random() < 0.8) {
        if (b.tgt.pl) this.hurt(30, b);
        else if (b.tgt.bot) this.killBot(b.tgt.bot, 30, b);
      }
    }

    if (b.tgt) {
      const e0 = this.eyesOf(b);
      const dv = this._v1.copy(b.tgt.p).sub(e0);
      this.turn(b, Math.atan2(dv.x, dv.z), dt);
      if (w.cls !== 'k' && b.seen > b.react && b.rel <= 0 && b.fire <= 0 && b.pause <= 0 && this.env.los(e0, b.tgt.p)) {
        if (b.ammo <= 0) {
          b.rel = 2.2;
          b.ammo = w.mag;
        } else {
          b.fire = Math.max(w.rate, 0.12) * (1 + Math.random() * 0.6);
          b.ammo--;
          b.burst++;
          b.kick = 1;
          b.fl = 0.06;
          const distToCam = bp.distanceTo(this.cam.position);
          if (distToCam < 42) {
            this.sfx.playShot(w.cls, Math.max(0.08, 0.45 * (1 - distToCam / 42)));
          }
          if (b.burst >= b.ps.bu + ((Math.random() * 4) | 0)) {
            b.burst = 0;
            b.pause = (0.35 + Math.random() * 0.6) * b.ps.pz;
          }
          const acc = b.acc * (mvg ? 0.45 : 1) * (1 - Math.min(0.6, b.tgt.d / 120));
          if (Math.random() < acc) {
            const dm = Math.min(45, w.dmg * (w.pel > 1 ? 3 : 1) * 0.5);
            if (b.tgt.pl) this.hurt(dm, b);
            else if (b.tgt.bot) this.killBot(b.tgt.bot, dm, b);
          } else {
            this.impact(
              b.tgt.p.clone().add(new THREE.Vector3(Math.random() - 0.5, -0.8, Math.random() - 0.5)),
              0xffd070
            );
          }
        }
      }
      aimPose = b.rel <= 0;
    } else if (b.ammo < w.mag * 0.3 && b.rel <= 0) {
      b.rel = 2.2;
      b.ammo = w.mag;
    }

    if (b.scan && !b.tgt) b.g.rotation.y += Math.sin(t * 0.9 + b.i * 2) * dt * 0.5;
    b.sl = Math.max(0, (b.sl || 0) - dt * 2.6);
    const ry = b.g.rotation.y;
    const safeDt = Math.max(dt, 1e-4);
    const rawWx = (bp.x - b.px) / safeDt;
    const rawWz = (bp.z - b.pz) / safeDt;
    const actualSpd = Math.hypot(rawWx, rawWz);
    const movingOnGround = actualSpd >= 0.22;
    const wx = movingOnGround ? rawWx : 0;
    const wz = movingOnGround ? rawWz : 0;
    b.wp += mvg && movingOnGround ? dt * 8 : 0;
    b.ap += ((aimPose && b.tgt ? 1 : 0) - b.ap) * Math.min(1, dt * 8);
    b.kick = Math.max(0, b.kick - dt * 8);
    b.fl -= dt;

    b.px = bp.x;
    b.pz = bp.z;
    b.sol.update({
      dt,
      vx: wx * Math.cos(ry) - wz * Math.sin(ry),
      vz: wx * Math.sin(ry) + wz * Math.cos(ry),
      ap: b.ap,
      kick: b.kick,
      ra: b.rel > 0 ? 1 : 0,
      slash: b.sl,
    });
    b.sol.flash(b.fl > 0, t);
  }

  private impact(p: THREE.Vector3, c: number) {
    for (let k = 0; k < 5; k++) {
      const q = this.PT[this.pi++ % 40];
      q.m.position.copy(p);
      (q.m.material as THREE.MeshBasicMaterial).color.setHex(c);
      q.v.set(Math.random() - 0.5, Math.random() * 2, Math.random() - 0.5).multiplyScalar(3);
      q.l = 0.4;
      q.m.visible = true;
    }
  }

  private decal(p: THREE.Vector3, n: THREE.Vector3, s: number) {
    if (!this.BLOOD) return;
    const k = this.bdi++ % 90;
    let m = this.BD[k];
    if (!m) {
      m = new THREE.Mesh(this.dGeo, this.dMat);
      m.raycast = () => {};
      this.scene.add(m);
      this.BD[k] = m;
    }
    m.position.copy(p).addScaledVector(n, 0.012);
    m.lookAt(p.x + n.x, p.y + n.y, p.z + n.z);
    m.rotateZ(Math.random() * 6.28);
    m.scale.setScalar(s);
    m.visible = true;
  }

  private bloodHit(p: THREE.Vector3, dir: THREE.Vector3, amt: number, gy: number) {
    if (!this.BLOOD) return;
    const n = Math.min(26, 6 + ((amt * 0.25) | 0));
    for (let k = 0; k < n; k++) {
      const q = this.BPS[this.bpi++ % 160];
      q.m.position.copy(p);
      q.v.set(
        dir.x * (2 + Math.random() * 4) + (Math.random() - 0.5) * 2.2,
        Math.random() * 2.2 + 0.4,
        dir.z * (2 + Math.random() * 4) + (Math.random() - 0.5) * 2.2
      );
      q.l = 0.9;
      q.gy = gy;
      q.m.visible = true;
      q.m.scale.setScalar(0.6 + Math.random() * 1.2);
    }
    this.rc.set(p, dir.clone().normalize());
    this.rc.far = 3.2;
    const h = this.rc.intersectObjects(this.env.worldMeshes, false)[0];
    if (h && h.face) {
      const nn = h.face.normal.clone();
      if (nn.dot(dir) > 0) nn.negate();
      this.decal(h.point, nn, 0.3 + Math.random() * 0.4 + amt * 0.003);
    }
    this.decal(
      new THREE.Vector3(
        p.x + dir.x * (0.4 + Math.random() * 1.2) + (Math.random() - 0.5) * 0.3,
        gy,
        p.z + dir.z * (0.4 + Math.random() * 1.2) + (Math.random() - 0.5) * 0.3
      ),
      GUP,
      0.25 + Math.random() * 0.3
    );
  }

  private addPool(b: BotEntity) {
    if (!this.BLOOD) return;
    const m = new THREE.Mesh(this.poolG, this.poolM);
    m.rotation.x = -Math.PI / 2;
    m.raycast = () => {};
    m.scale.setScalar(0.01);
    m.visible = false;
    this.scene.add(m);
    this.BM.push(m);
    this.POOLS.push({ m, b, t: -0.5, max: 0.55 + Math.random() * 0.4 });
  }

  private bloodUpd(dt: number) {
    for (const q of this.BPS) {
      if (q.l > 0) {
        q.l -= dt;
        q.v.y -= 12 * dt;
        q.m.position.addScaledVector(q.v, dt);
        if (q.m.position.y < q.gy + 0.02) {
          q.l = 0;
          if (Math.random() < 0.35) {
            this.decal(new THREE.Vector3(q.m.position.x, q.gy, q.m.position.z), GUP, 0.12 + Math.random() * 0.18);
          }
        }
        if (q.l <= 0) q.m.visible = false;
      }
    }
    for (let i = this.POOLS.length - 1; i >= 0; i--) {
      const p = this.POOLS[i];
      p.t += dt;
      if (p.t < 0) continue;
      p.m.visible = true;
      const k = Math.min(1, p.t / 6);
      p.m.scale.setScalar(0.05 + p.max * (1 - Math.pow(1 - k, 2)));
      p.b.sol.bones[1].getWorldPosition(this._pv);
      p.m.position.set(this._pv.x, p.b.g.position.y + 0.025, this._pv.z);
      if (p.t > 8) this.POOLS.splice(i, 1);
    }
  }

  private clearBlood() {
    this.BD.forEach((m) => (m.visible = false));
    this.BPS.forEach((q) => {
      q.l = 0;
      q.m.visible = false;
    });
    this.BM.forEach((m) => this.scene.remove(m));
    this.BM.length = 0;
    this.POOLS.length = 0;
  }

  private spawnDrop(id: string, pos: THREE.Vector3, v: THREE.Vector3, ry: number) {
    const o = this.wg[id];
    if (!o) return;
    const m = o.clone(true);
    m.visible = true;
    m.scale.setScalar(1.05);
    m.position.copy(pos);
    m.rotation.y = ry;
    this.scene.add(m);
    this.DR.push({
      m,
      v: v.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 1.2, (Math.random() - 0.5) * 1.5)),
      t: 0,
      s: new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8),
    });
  }

  private dropStep(d: DropEntity, dt: number) {
    if (d.t > 2.5) return;
    d.t += dt;
    d.v.y -= 16 * dt;
    const m = d.m.position;
    m.addScaledVector(d.v, dt);
    d.m.rotation.x += d.s.x * dt;
    d.m.rotation.z += d.s.z * dt;
    d.s.multiplyScalar(1 - dt * 1.5);
    const gy = this.env.groundAt(m.x, m.y + 0.4, m.z);
    if (gy != null && m.y < gy + 0.05) {
      m.y = gy + 0.05;
      d.v.y = -d.v.y * 0.25;
      d.v.x *= 0.7;
      d.v.z *= 0.7;
      d.s.multiplyScalar(0.5);
    }
  }

  private killBot(b: BotEntity, d: number, by: 'p' | BotEntity, src?: THREE.Vector3) {
    if (b.dead) return;
    if (by === 'p' && this.MO.range) {
      this.RH.d = this.T - this.RH.t < 0.3 ? this.RH.d + d : d;
      this.RH.t = this.T;
      this.cb.onMessage(
        `-${this.RH.d | 0}${d > W[this.P.w].dmg * 1.5 ? ' · В ГОЛОВУ' : ''} · ${b.g.position.distanceTo(this.cam.position) | 0} м`,
        0.7
      );
    }
    b.hp -= d;
    const bs = src || (by !== 'p' && by.g ? by.g.position : null);
    if (this.BLOOD && bs) {
      const hp = this.BLP || new THREE.Vector3(b.g.position.x, b.g.position.y + 1.25, b.g.position.z);
      this.bloodHit(hp, hp.clone().sub(bs).normalize(), d, b.gy != null ? b.gy : b.g.position.y);
    }
    if (b.hp <= 0) {
      b.dead = true;
      b.sol.flash(false, 0);
      const s = src || (by !== 'p' && by.g ? by.g.position : null);
      const dir = new THREE.Vector3(
        b.g.position.x - (s ? s.x : b.g.position.x),
        0.35,
        b.g.position.z - (s ? s.z : b.g.position.z)
      );
      dir.normalize().multiplyScalar(Math.min(9, 2.2 + d * 0.045));
      const hv = new THREE.Vector3((b.g.position.x - (b.px || b.g.position.x)) * 30, 0, (b.g.position.z - (b.pz || b.g.position.z)) * 30);
      const wp = new THREE.Vector3();
      b.sol.bones[38].getWorldPosition(wp);
      this.spawnDrop(b.w, wp, hv.clone().multiplyScalar(0.5), b.g.rotation.y);
      b.sol.ragStart(hv, dir);
      if (this.BLOOD) {
        this.bloodHit(
          new THREE.Vector3(b.g.position.x, b.g.position.y + 1.2, b.g.position.z),
          dir.clone().normalize(),
          d + 50,
          b.gy != null ? b.gy : b.g.position.y
        );
        this.addPool(b);
      }
      if (b.sh) b.sh.visible = false;
      b.rz = 0;
      this.scoreKill(b, by);
      if (by === 'p') {
        const k = W[this.P.w].kr;
        this.P.money = Math.min(16000, this.P.money + k);
        this.cb.onMessage(`УБИТ ${b.name} (${b.ps.n}) +$${k}`, 0.9);
      }
    } else {
      b.hurt = 2;
      if (by !== 'p' && by.g) b.mem = { p: by.g.position.clone(), t: this.T };
      if (b.hp < 40) b.cover = true;
    }
  }

  private scoreKill(b: BotEntity, by: 'p' | BotEntity) {
    if (by === 'p' && this.MO.range) {
      const dd = b.g.position.distanceTo(this.cam.position);
      this.cb.onMessage(`УБИТ · ${dd | 0} м`, 0.8);
    }
    if (!this.MO.rs || this.MO.range) return;
    const kt = by === 'p' ? this.P.team : by.team;
    if (!kt || kt === b.team) return;
    this.score[kt]++;
    if (this.MO.gg) this.ggKill(by === 'p' ? 'p' : by);
  }

  private giveGG() {
    const id = GGL[this.P.lvl];
    const w = W[id];
    this.P.pri = null;
    this.P.sec = null;
    if (id === 'knife') {
      this.P.slot = 2;
      this.sel('knife');
    } else {
      if (w.cls === 'p') this.P.sec = id;
      else this.P.pri = id;
      this.P.am[id] = w.mag;
      this.P.rs[id] = w.res * 3;
      this.P.slot = w.cls === 'p' ? 1 : 0;
      this.sel(id);
    }
  }

  private ggKill(k: 'p' | BotEntity) {
    if (k === 'p') {
      if (this.P.lvl >= GGL.length - 1) {
        this.endMatch(this.P.team, 'ПОБЕДА В ГОНКЕ ВООРУЖЕНИЙ!');
        return;
      }
      this.P.lvl++;
      this.giveGG();
      this.cb.onMessage(`УРОВЕНЬ ${this.P.lvl + 1}/${GGL.length} · ${W[GGL[this.P.lvl]].n}`, 1.4);
    } else {
      if (k.lvl >= GGL.length - 1) {
        this.endMatch(k.team, 'БОТ ЗАКОНЧИЛ ГОНКУ · ПОРАЖЕНИЕ');
        return;
      }
      k.lvl++;
      const id = GGL[Math.min(GGL.length - 2, k.lvl)];
      if (id !== k.w) {
        k.w = id;
        k.sol.setGun(id);
        k.ammo = W[id].mag;
      }
    }
  }

  private matchCheck() {
    if (this.MO.range || this.phase !== 'live') return;
    const L = this.MO.lim;
    if (L && (this.score.T >= L || this.score.CT >= L)) {
      this.endMatch(this.score.T >= L ? 'T' : 'CT');
    } else if (this.rt <= 0) {
      this.endMatch(this.score.T === this.score.CT ? this.P.team : this.score.T > this.score.CT ? 'T' : 'CT');
    }
  }

  private endMatch(win: Team, t?: string) {
    if (this.phase !== 'live') return;
    this.phase = 'end';
    this.timer = 7;
    this.cb.onMessage(t || `${win === this.P.team ? 'ПОБЕДА! ' : 'ПОРАЖЕНИЕ · '}СП ${this.score.CT} : ${this.score.T} ТЕР`, 6);
  }

  private placeAt(nb: BotEntity, c: THREE.Vector3) {
    nb.g.position.copy(c);
    nb.px = c.x;
    nb.pz = c.z;
    nb.gy = c.y;
    nb.home = c.clone();
    nb.g.rotation.y = Math.atan2(this.cam.position.x - c.x, this.cam.position.z - c.z);
  }

  private respawnBot(b: BotEntity) {
    const k = this.bots.indexOf(b);
    if (k < 0) return;
    this.scene.remove(b.g);
    const nb = this.mkBot(b.team, this.MO.range ? b.i : (Math.random() * 20) | 0, b.lvl);
    nb.dummy = b.dummy;
    nb.passive = b.passive;
    if (b.home) this.placeAt(nb, b.home);
    this.bots[k] = nb;
  }

  private rndNear(h: THREE.Vector3): THREE.Vector3 {
    for (let t = 0; t < 40; t++) {
      const c = this.env.rndCell();
      if (c.distanceTo(h) < 20 && Math.abs(c.y - h.y) < 3) return c;
    }
    return h.clone();
  }

  private spawnRange() {
    const en: Team = this.P.team === 'T' ? 'CT' : 'T';
    const eye = this.cam.position.clone();
    const cand: Array<{ c: THREE.Vector3; d: number }> = [];
    for (let t = 0; t < 400; t++) {
      const c = this.env.rndCell();
      const d = Math.hypot(c.x - eye.x, c.z - eye.z);
      if (d < 7 || d > 45 || Math.abs(c.y - this.P.gy) > 2.5) continue;
      if (!this.env.los(eye, c.clone().setY(c.y + 1.5))) continue;
      cand.push({ c, d });
    }
    cand.sort((a, b) => a.d - b.d);
    const sel: Array<{ c: THREE.Vector3; d: number }> = [];
    const st = Math.max(1, (cand.length / 8) | 0);
    for (let i = 0; i < cand.length && sel.length < 8; i += st) sel.push(cand[i]);
    let cx = 0;
    let cz = 0;
    sel.forEach((s, i) => {
      const nb = this.mkBot(en, i, 0);
      nb.dummy = this.rgMode === 0;
      nb.passive = this.rgMode < 2;
      this.placeAt(nb, s.c);
      this.bots.push(nb);
      cx += s.c.x;
      cz += s.c.z;
    });
    if (sel.length) {
      cx /= sel.length;
      cz /= sel.length;
      this.P.yaw = Math.atan2(-(cx - eye.x), -(cz - eye.z));
    } else {
      this.cb.onMessage('Нет подходящих мест для мишеней', 2);
    }
  }

  private respawnRange() {
    this.bots.forEach((b) => this.scene.remove(b.g));
    this.bots = [];
    this.spawnRange();
  }

  private respawnP() {
    this.P.died = false;
    this.P.hp = 100;
    this.P.vy = 0;
    this.P.jy = 0;
    this.P.zoom = false;
    this.P.rz = 0;
    this.vm.visible = true;
    const s0 = this.spawn(this.P.team, (Math.random() * 20) | 0);
    this.P.gy = s0.y;
    this.cam.position.set(s0.x, s0.y + 1.6, s0.z);
    this.P.pitch = 0;
    this.P.yaw = Math.random() * 6.28;
    if (this.MO.gg) this.giveGG();
    else if (this.MO.fixed === 'knife') {
      this.P.slot = 2;
      this.sel('knife');
    } else {
      [this.P.pri, this.P.sec].forEach((id) => {
        if (id) {
          this.P.am[id] = W[id].mag;
          this.P.rs[id] = W[id].res;
        }
      });
      this.P.slot = this.P.pri ? 0 : 1;
      this.sel(this.P.pri || this.P.sec!);
    }
  }

  private loadout() {
    if (!this.MO.rs) {
      [this.P.pri, this.P.sec].forEach((id) => {
        if (id) {
          this.P.am[id] = W[id].mag;
          this.P.rs[id] = W[id].res;
        }
      });
      this.P.slot = this.P.pri ? 0 : 1;
      this.sel(this.P.pri || this.P.sec!);
      return;
    }
    if (this.MO.gg) {
      this.giveGG();
      return;
    }
    if (this.MO.fixed === 'knife') {
      this.P.pri = this.P.sec = null;
      this.P.gr = 0;
      this.P.slot = 2;
      this.sel('knife');
      return;
    }
    if (this.MO.fixed === 'awp') {
      this.P.pri = 'awp';
      this.P.sec = DEF[this.P.team];
    } else if (!this.P.pri && !this.P.sec) {
      this.P.sec = DEF[this.P.team];
    }
    [this.P.pri, this.P.sec].forEach((id) => {
      if (id) {
        this.P.am[id] = W[id].mag;
        this.P.rs[id] = W[id].res;
      }
    });
    this.P.slot = this.P.pri ? 0 : 1;
    this.sel(this.P.pri || this.P.sec!);
  }

  private startRound() {
    const rs = this.MO.rs;
    this.clearBlood();
    if (this.P.died && !rs) {
      this.P.pri = null;
      this.P.sec = DEF[this.P.team];
      this.P.gr = 0;
    }
    this.P.died = false;
    this.P.hp = 100;
    this.P.vy = 0;
    this.P.jy = 0;
    this.P.zoom = false;
    this.vm.visible = true;
    this.P.rz = 0;

    const s0 = this.spawn(this.P.team, rs ? (Math.random() * 20) | 0 : 0);
    this.P.gy = s0.y;
    this.cam.position.set(s0.x, s0.y + 1.6, s0.z);
    this.P.yaw = this.P.team === 'T' ? -Math.PI / 4 : Math.PI * 0.75;
    this.P.pitch = 0;
    this.loadout();

    this.bots.forEach((b) => this.scene.remove(b.g));
    this.bots = [];
    this.DR.forEach((d) => this.scene.remove(d.m));
    this.DR.length = 0;
    this.GR.forEach((g) => this.scene.remove(g.m));
    this.GR.length = 0;
    this.intel.T = null;
    this.intel.CT = null;

    this.diff = rs ? (this.MO.range ? 0.35 : 0.5) : Math.min(1, 0.25 + 0.08 * this.round);
    if (this.MO.range) {
      this.spawnRange();
    } else {
      const en: Team = this.P.team === 'T' ? 'CT' : 'T';
      for (let i = 1; i < 7; i++) this.bots.push(this.mkBot(this.P.team, i, 0));
      for (let i = 0; i < 7; i++) this.bots.push(this.mkBot(en, i, 0));
    }

    if (rs) {
      this.phase = 'live';
      this.rt = this.MO.range ? 1e9 : 360;
      this.buyOpen = false;
      if (!this.touch) safePointerLock(this.renderer.domElement);
    } else {
      this.phase = 'buy';
      this.timer = 8;
      this.rt = 115;
      this.buyOpen = true;
      if (document.pointerLockElement) document.exitPointerLock();
    }
    this.emitHud();
  }

  private endRound(win: Team) {
    if (this.phase !== 'live') return;
    this.phase = 'end';
    this.timer = 4;
    this.score[win]++;
    this.round++;
    if (win === this.P.team) {
      this.P.money += 3250;
      this.P.ls = 0;
    } else {
      this.P.money += 1400 + 500 * this.P.ls;
      this.P.ls = Math.min(4, this.P.ls + 1);
    }
    this.P.money = Math.min(16000, this.P.money);
    this.cb.onMessage(win === 'T' ? 'ТЕРРОРИСТЫ ПОБЕДИЛИ' : 'СПЕЦНАЗ ПОБЕДИЛ', 3.5);
  }

  private hurt(d: number, src?: BotEntity) {
    if (this.P.hp <= 0 || this.phase !== 'live') return;
    this.P.hp -= d;
    this.cb.onDamageFlash(d);
    if (this.P.hp <= 0) {
      this.P.hp = 0;
      this.P.died = true;
      this.P.zoom = false;
      this.vm.visible = false;
      this.P.rz = 0;
      this.cb.onMessage(
        `${src && src.name ? `${src.name} (${src.ps.n}) · ` : ''}${
          this.MO.rs ? 'ВЫ ПОГИБЛИ · респавн...' : 'ВЫ ПОГИБЛИ · летите как призрак'
        }`,
        this.MO.rs ? 2 : 3
      );
      if (this.MO.rs && !this.MO.range && src && src.team) {
        this.score[src.team]++;
        if (this.MO.gg) this.ggKill(src);
      }
    }
  }

  private shoot(): boolean {
    const w = W[this.P.w];
    if (w.cls === 'k') return this.knife();
    if (w.cls === 'g') return this.throwNade();
    if (this.P.rl > 0 || this.P.cd > 0 || this.P.hp <= 0 || this.phase !== 'live' || this.P.sw > 0.3) return false;
    if ((this.P.am[this.P.w] || 0) <= 0) {
      this.reload();
      return false;
    }
    this.P.am[this.P.w]--;
    this.P.cd = w.rate;
    this.sfx.playShot(w.cls, 1);

    const mvg = Math.hypot(this.mv.x, this.mv.y) > 0.1 || this.keys.KeyW || this.keys.KeyA || this.keys.KeyS || this.keys.KeyD;
    const sp = w.spr * (1 + this.P.heat * 3 + (mvg ? 2 : 0) + (this.P.jy > 0.1 ? 4 : 0)) * (w.cls === 'sn' && !this.P.zoom ? 6 : 1);
    this.P.heat = Math.min(1, this.P.heat + 0.15);

    const tg: THREE.Object3D[] = [
      ...this.env.worldMeshes,
      ...this.bots.filter((b) => !b.dead && b.team !== this.P.team).map((b) => b.g),
    ];

    let anyHead = false;
    let anyHit = false;
    for (let k = 0; k < w.pel; k++) {
      const d = new THREE.Vector3((Math.random() - 0.5) * sp * 2, (Math.random() - 0.5) * sp * 2, -1)
        .applyQuaternion(this.cam.quaternion)
        .normalize();
      this.rc.set(this.cam.position, d);
      this.rc.far = 100;
      const h = this.rc.intersectObjects(tg, true)[0];
      if (h) {
        const b = h.object.userData.bot as BotEntity | undefined;
        this.impact(h.point, b ? 0xff3030 : 0xffd070);
        if (b) {
          const isHead = Boolean(h.object.userData.isHead) || h.point.y - b.g.position.y > 1.48;
          anyHit = true;
          if (isHead) anyHead = true;
          this.BLP = h.point.clone();
          this.killBot(b, w.dmg * (isHead ? 2.5 : 1), 'p', this.cam.position);
          this.BLP = null;
        }
      }
    }

    if (anyHit) {
      this.sfx.playHit(anyHead);
      this.cb.onHitMarker(anyHead);
    }

    this.P.pitch += w.rec * (0.6 + Math.random() * 0.8);
    this.P.yaw += (Math.random() - 0.5) * w.rec * 0.6;
    this.P.kick = 1;
    this.flash = 0.05;
    return true;
  }

  private knife(): boolean {
    if (this.P.cd > 0 || this.phase !== 'live' || this.P.hp <= 0) return false;
    this.P.cd = 0.6;
    this.P.ks = 1;
    this.sfx.playKnife();
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.cam.quaternion);
    let hit: { b: BotEntity; d: number } | null = null;
    for (const b of this.bots) {
      if (b.dead || b.team === this.P.team) continue;
      const e = this.eyesOf(b);
      const d = e.distanceTo(this.cam.position);
      if (d > 2.2) continue;
      const dir = e.clone().sub(this.cam.position).normalize();
      if (dir.dot(f) > 0.55 && (!hit || d < hit.d)) hit = { b, d };
    }
    if (hit) {
      this.killBot(hit.b, W.knife.dmg, 'p', this.cam.position);
      this.impact(this.eyesOf(hit.b), 0xff3030);
      this.sfx.playHit(false);
      this.cb.onHitMarker(false);
    }
    return true;
  }

  private throwNade(): boolean {
    if (this.P.gr <= 0 || this.P.cd > 0 || this.phase !== 'live' || this.P.hp <= 0) return false;
    this.P.gr--;
    this.P.cd = 0.8;
    this.P.kick = 1;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.cam.quaternion);
    const m = this.wg.gren.clone(true);
    m.scale.setScalar(1.25);
    m.position.copy(this.cam.position).addScaledVector(f, 0.55);
    m.position.y -= 0.12;
    this.scene.add(m);
    this.GR.push({
      m,
      v: f.clone().multiplyScalar(14).add(new THREE.Vector3(0, 3.8, 0)),
      t: 1.9,
      s: new THREE.Vector3(9, 4, 6),
    });
    if (this.P.gr <= 0) {
      this.P.slot = this.P.pri ? 0 : 1;
      this.sel(this.P.pri || this.P.sec!);
    }
    return true;
  }

  private nadeStep(g: GrenadeEntity, dt: number) {
    g.v.y -= 16 * dt;
    const m = g.m.position;
    const mvVec = g.v.clone().multiplyScalar(dt);
    const len = mvVec.length();
    if (len > 1e-4) {
      this.rc.set(m, mvVec.clone().divideScalar(len));
      this.rc.far = len + 0.14;
      const h = this.rc.intersectObjects(this.env.worldMeshes, false)[0];
      if (h && h.face) {
        const n = h.face.normal.clone();
        if (n.dot(g.v) > 0) n.negate();
        m.copy(h.point).addScaledVector(n, 0.13);
        g.v.addScaledVector(n, -1.6 * g.v.dot(n)).multiplyScalar(0.6);
        g.s.multiplyScalar(0.7);
        return;
      }
    }
    m.add(mvVec);
    const gy = this.env.groundAt(m.x, m.y + 0.3, m.z);
    if (gy != null && m.y < gy + 0.12) {
      m.y = gy + 0.12;
      g.v.y = -g.v.y * 0.35;
      g.v.x *= 0.6;
      g.v.z *= 0.6;
    }
  }

  private fxMat(c: number, o: number) {
    return new THREE.MeshBasicMaterial({
      color: c,
      transparent: true,
      opacity: o,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
  }

  private boom(p: THREE.Vector3) {
    const R = 11;
    const gy = this.env.groundAt(p.x, p.y + 0.5, p.z);
    const pc = p.clone().setY(p.y + 0.3);
    for (const b of this.bots) {
      if (b.dead || b.team === this.P.team) continue;
      const e = b.g.position.clone().setY(b.g.position.y + 1);
      const d = e.distanceTo(p);
      if (d < R && this.env.los(pc, e)) this.killBot(b, W.gren.dmg * 1.5 * (1 - d / R), 'p', p);
    }
    const pe = this.cam.position.clone();
    const pd = pe.distanceTo(p);
    if (this.P.hp > 0 && pd < R && this.env.los(pc, pe)) this.hurt(70 * (1 - pd / R));
    this.shake = Math.max(this.shake, Math.min(2.2, 2.6 * (1 - pd / 26)));
    this.sfx.playBoom(Math.max(0.12, 1 - pd / 38));

    const fb = new THREE.Mesh(this.sphG, this.fxMat(0xff8a1a, 1));
    fb.position.copy(p).setY(p.y + 0.6);
    this.scene.add(fb);
    this.FX.push({
      t: 0,
      L: 0.7,
      m: fb,
      u(f, k) {
        const e = 1 - Math.pow(1 - k, 3);
        f.m.scale.setScalar(0.6 + e * 5.2);
        ((f.m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.95;
      },
    });

    const core = new THREE.Mesh(this.sphG, this.fxMat(0xfff2b0, 1));
    core.position.copy(fb.position);
    this.scene.add(core);
    this.FX.push({
      t: 0,
      L: 0.35,
      m: core,
      u(f, k) {
        f.m.scale.setScalar(0.4 + k * 3);
        ((f.m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - k;
      },
    });

    const rg = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 56), this.fxMat(0xffc070, 0.9));
    rg.rotation.x = -Math.PI / 2;
    rg.position.set(p.x, (gy ?? p.y) + 0.06, p.z);
    this.scene.add(rg);
    this.FX.push({
      t: 0,
      L: 0.55,
      m: rg,
      u(f, k) {
        f.m.scale.setScalar(0.5 + k * R * 1.05);
        ((f.m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.8;
      },
    });

    const lg = new THREE.PointLight(0xffa860, 14, 28);
    lg.position.copy(fb.position);
    this.scene.add(lg);
    this.FX.push({
      t: 0,
      L: 0.45,
      m: lg,
      u(f, k) {
        (f.m as THREE.PointLight).intensity = 14 * (1 - k) * (1 - k);
      },
    });

    for (let i = 0; i < 12; i++) {
      const sm = new THREE.Mesh(
        this.sphG,
        new THREE.MeshBasicMaterial({ color: 0x2a2a2a, transparent: true, opacity: 0, depthWrite: false, fog: false })
      );
      const a = Math.random() * 6.28;
      const r = Math.random() * 1.8;
      sm.position.set(p.x + Math.cos(a) * r, p.y + 0.3 + Math.random() * 0.6, p.z + Math.sin(a) * r);
      this.scene.add(sm);
      this.FX.push({
        t: -Math.random() * 0.15,
        L: 2.2,
        m: sm,
        v: new THREE.Vector3(Math.cos(a) * 0.6, 1.1 + Math.random() * 1.2, Math.sin(a) * 0.6),
        u(f, k, dt) {
          if (f.v) {
            f.m.position.addScaledVector(f.v, dt);
            f.v.multiplyScalar(1 - dt * 0.8);
          }
          f.m.scale.setScalar(0.9 + k * 2.8);
          ((f.m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.min(0.55, k * 6) * (1 - k);
        },
      });
    }

    for (let i = 0; i < 46; i++) {
      const sp = new THREE.Mesh(this.boxG, this.fxMat(i % 3 ? 0xffb030 : 0xffee90, 1));
      const sz = 0.04 + Math.random() * 0.05;
      sp.scale.set(sz, sz, sz * 3);
      sp.position.copy(fb.position);
      this.scene.add(sp);
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.1, Math.random() - 0.5)
        .normalize()
        .multiplyScalar(6 + Math.random() * 12);
      this.FX.push({
        t: 0,
        L: 0.7 + Math.random() * 0.8,
        m: sp,
        v: dir,
        u(f, k, dt) {
          if (f.v) {
            f.v.y -= 14 * dt;
            f.m.position.addScaledVector(f.v, dt);
            f.m.lookAt(f.m.position.x + f.v.x, f.m.position.y + f.v.y, f.m.position.z + f.v.z);
          }
          ((f.m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - k;
        },
      });
    }

    for (let i = 0; i < 14; i++) {
      const db = new THREE.Mesh(this.boxG, new THREE.MeshStandardMaterial({ color: 0x6b5a40, roughness: 0.9, transparent: true }));
      const sz = 0.06 + Math.random() * 0.1;
      db.scale.set(sz, sz, sz);
      db.position.copy(fb.position);
      this.scene.add(db);
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 + 0.4, Math.random() - 0.5)
        .normalize()
        .multiplyScalar(5 + Math.random() * 8);
      this.FX.push({
        t: 0,
        L: 1.3,
        m: db,
        v: dir,
        u(f, k, dt) {
          if (f.v) {
            f.v.y -= 16 * dt;
            f.m.position.addScaledVector(f.v, dt);
          }
          f.m.rotation.x += dt * 8;
          f.m.rotation.y += dt * 6;
          ((f.m as THREE.Mesh).material as THREE.MeshStandardMaterial).opacity = 1 - k * k;
        },
      });
    }
  }

  private fxUpdate(dt: number) {
    for (let i = this.FX.length - 1; i >= 0; i--) {
      const f = this.FX[i];
      f.t += dt;
      if (f.t < 0) continue;
      const k = Math.min(1, f.t / f.L);
      f.u(f, k, dt);
      if (k >= 1) {
        this.scene.remove(f.m);
        this.FX.splice(i, 1);
      }
    }
  }

  private reload() {
    const w = W[this.P.w];
    if (this.P.rl > 0 || (this.P.am[this.P.w] || 0) >= w.mag || (this.P.rs[this.P.w] || 0) <= 0) return;
    this.P.rl = w.rl;
    this.sfx.playReload();
  }

  private sel(id: string) {
    if (!id) return;
    this.P.w = id;
    this.P.sw = 0.5;
    this.P.rl = 0;
    this.P.zoom = false;
    if (this.fp) this.fp.setGun(id);
  }

  private getSlots(): Array<string | null> {
    return [this.P.pri, this.P.sec, 'knife', this.P.gr > 0 ? 'gren' : null];
  }

  private selSlot(i: number) {
    const id = this.getSlots()[i];
    if (!id) return;
    this.P.slot = i;
    if (id !== this.P.w) this.sel(id);
  }

  private cycle(d: number) {
    const slots = this.getSlots();
    let i = this.P.slot;
    for (let k = 0; k < 4; k++) {
      i = (i + d + 4) % 4;
      if (slots[i]) {
        this.selSlot(i);
        return;
      }
    }
  }

  private zoom() {
    if (W[this.P.w].cls === 'sn' && this.P.hp > 0 && this.phase === 'live' && !this.buyOpen) {
      this.P.zoom = !this.P.zoom;
    }
  }

  private jump() {
    if (this.P.jy <= 0.001 && this.phase === 'live') this.P.vy = 5.5;
  }

  private ghost(dt: number) {
    const f = (this.keys.KeyW ? 1 : 0) - (this.keys.KeyS ? 1 : 0) + this.mv.y;
    const r = (this.keys.KeyD ? 1 : 0) - (this.keys.KeyA ? 1 : 0) + this.mv.x;
    const u = (this.keys.Space || this.P.up ? 1 : 0) - (this.keys.ShiftLeft || this.keys.KeyC || this.P.dn ? 1 : 0);
    const cp = Math.cos(this.P.pitch);
    const sy = Math.sin(this.P.yaw);
    const cy = Math.cos(this.P.yaw);
    const sp = 9;
    this.cam.position.x += (-sy * cp * f + cy * r) * sp * dt;
    this.cam.position.z += (-cy * cp * f - sy * r) * sp * dt;
    this.cam.position.y += (Math.sin(this.P.pitch) * f + u) * sp * 0.8 * dt;
    this.cam.position.x = Math.max(-41, Math.min(41, this.cam.position.x));
    this.cam.position.z = Math.max(-41, Math.min(41, this.cam.position.z));
    this.cam.position.y = Math.max(-12, Math.min(16, this.cam.position.y));
  }

  private cnt(t: Team) {
    return this.bots.filter((b) => !b.dead && b.team === t).length + (this.P.team === t && this.P.hp > 0 ? 1 : 0);
  }

  private emitHud() {
    const w = W[this.P.w] || W.usp;
    const aT = this.cnt('T');
    const aC = this.cnt('CT');
    const tVal = Math.ceil(this.phase === 'live' ? this.rt : this.timer);
    const canBuy = this.phase === 'buy' || Boolean(this.MO.free && this.phase === 'live');
    const rlPct = w.rl > 0 && this.P.rl > 0 ? Math.max(0, Math.min(1, 1 - this.P.rl / w.rl)) : 0;

    const sig = [
      this.P.hp | 0,
      this.P.am[this.P.w] || 0,
      this.P.rs[this.P.w] || 0,
      this.P.w,
      this.P.money,
      this.phase,
      aT,
      aC,
      this.score.T,
      this.score.CT,
      tVal,
      this.MODE,
      this.P.lvl,
      this.rgMode,
      this.P.zoom ? 1 : 0,
      this.P.rl > 0 ? Math.round(rlPct * 20) : 0,
      this.P.gr,
      this.P.slot,
      this.BLOOD ? 1 : 0,
      this.buyOpen ? 1 : 0,
      this.P.pri || '',
      this.P.sec || '',
    ].join('|');

    if (sig === this.lastHudSig) return;
    this.lastHudSig = sig;

    this.cb.onHud({
      phase: this.phase,
      mode: this.MODE,
      modeDef: this.MO,
      team: this.P.team,
      hp: Math.max(0, this.P.hp | 0),
      ammo: this.P.am[this.P.w] || 0,
      reserve: this.P.rs[this.P.w] || 0,
      weaponId: this.P.w,
      weaponName: w.n,
      weaponCls: w.cls,
      money: this.P.money,
      aliveT: aT,
      aliveCT: aC,
      scoreT: this.score.T,
      scoreCT: this.score.CT,
      timeLeft: Math.max(0, tVal),
      level: this.P.lvl,
      maxLevel: GGL.length,
      rgMode: this.rgMode,
      rgLabel: RGM[this.rgMode],
      zoomed: this.P.zoom,
      reloading: this.P.rl > 0,
      reloadPct: rlPct,
      grenades: this.P.gr,
      slot: this.P.slot,
      slots: this.getSlots(),
      touch: this.touch,
      bloodEnabled: this.BLOOD,
      dead: this.P.hp <= 0,
      canBuy,
      buyOpen: this.buyOpen,
    });
  }

  // ===== INPUT & EVENTS =====

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
  };

  private onKeyDown = (e: KeyboardEvent) => {
    this.sfx.unlock();
    this.keys[e.code] = 1;
    if (e.code === 'KeyR') this.reload();
    if (e.code === 'KeyB' && (this.phase === 'buy' || (this.MO.free && this.phase === 'live'))) this.toggleBuy();
    if (e.code === 'Space') this.jump();
    if (e.code === 'Digit1') this.selSlot(0);
    if (e.code === 'Digit2') this.selSlot(1);
    if (e.code === 'Digit3') this.selSlot(2);
    if (e.code === 'Digit4') this.selSlot(3);
    if (e.code === 'KeyQ') this.cycle(-1);
    if (e.code === 'KeyE') this.cycle(1);
    if (e.code === 'KeyG') this.selSlot(3);
    if (e.code === 'KeyZ') this.zoom();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys[e.code] = 0;
  };

  private onMouseMove = (e: MouseEvent) => {
    if (document.pointerLockElement === this.renderer.domElement) {
      this.P.yaw -= (e.movementX * 0.0022 * this.cam.fov) / 75;
      this.P.pitch = Math.max(-1.4, Math.min(1.4, this.P.pitch - (e.movementY * 0.0022 * this.cam.fov) / 75));
    }
  };

  private onCanvasMouseDown = (e: MouseEvent) => {
    this.sfx.unlock();
    if (e.button === 2) {
      this.zoom();
      return;
    }
    if (this.phase === 'live' && !this.buyOpen) {
      if (!document.pointerLockElement && !this.touch) {
        safePointerLock(this.renderer.domElement);
      } else {
        this.P.fire = true;
      }
    }
  };

  private onMouseUp = () => {
    this.P.fire = false;
    this.P.latch = false;
  };

  private onWheel = (e: WheelEvent) => {
    if (this.phase === 'live' && !this.buyOpen) {
      this.cycle(e.deltaY > 0 ? 1 : -1);
    }
  };

  private onContextMenu = (e: Event) => {
    e.preventDefault();
  };

  private onTouchStart = (e: TouchEvent) => {
    this.sfx.unlock();
    for (const t of Array.from(e.changedTouches)) {
      const el = t.target as HTMLElement | null;
      if (!el) continue;
      if (el.closest('#joy')) {
        this.tm[t.identifier] = { k: 'j' };
      } else if (el.closest('#bFire')) {
        this.tm[t.identifier] = { k: 'f' };
        this.P.fire = true;
      } else if (el.closest('button, .ov-modal')) {
        continue;
      } else {
        this.tm[t.identifier] = { k: 'l', x: t.clientX, y: t.clientY };
      }
    }
  };

  private onTouchMove = (e: TouchEvent) => {
    const target = e.target as HTMLElement | null;
    if (!target || !target.closest('.ov-scroll')) {
      e.preventDefault();
    }
    for (const t of Array.from(e.changedTouches)) {
      const m = this.tm[t.identifier];
      if (!m) continue;
      if (m.k === 'j' && this.joyEl) {
        const r = this.joyEl.getBoundingClientRect();
        let dx = (t.clientX - r.left - r.width / 2) / 50;
        let dy = (t.clientY - r.top - r.height / 2) / 50;
        const l = Math.hypot(dx, dy);
        if (l > 1) {
          dx /= l;
          dy /= l;
        }
        this.mv.x = dx;
        this.mv.y = -dy;
        this.cb.onKnobMove(dx * 40, dy * 40);
      } else if (m.k === 'l') {
        this.P.yaw -= ((t.clientX - (m.x || t.clientX)) * 0.006 * this.cam.fov) / 75;
        this.P.pitch = Math.max(
          -1.4,
          Math.min(1.4, this.P.pitch - ((t.clientY - (m.y || t.clientY)) * 0.006 * this.cam.fov) / 75)
        );
        m.x = t.clientX;
        m.y = t.clientY;
      }
    }
  };

  private onTouchEnd = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) {
      const m = this.tm[t.identifier];
      if (!m) continue;
      if (m.k === 'j') {
        this.mv.x = 0;
        this.mv.y = 0;
        this.cb.onKnobMove(0, 0);
      }
      if (m.k === 'f') {
        this.P.fire = false;
        this.P.latch = false;
      }
      delete this.tm[t.identifier];
    }
  };

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.timeoutId !== null) clearTimeout(this.timeoutId);
  };

  private onContextRestored = () => {
    this.contextLost = false;
    this.lastTime = performance.now();
    this.scheduleNext();
  };

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('mousemove', this.onMouseMove);
    this.renderer.domElement.addEventListener('mousedown', this.onCanvasMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('contextmenu', this.onContextMenu);
    document.addEventListener('touchstart', this.onTouchStart, { passive: false });
    document.addEventListener('touchmove', this.onTouchMove, { passive: false });
    document.addEventListener('touchend', this.onTouchEnd);
    document.addEventListener('touchcancel', this.onTouchEnd);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  // ===== MAIN SIMULATION LOOP =====

  private afterDraw(cb: () => void) {
    if (!this.isSoftwareGl) {
      cb();
      return;
    }
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync !== 'function') {
      this.timeoutId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      this.timeoutId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed || this.contextLost) {
        gl.deleteSync(sync);
        return;
      }
      const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (status === gl.SIGNALED) {
        gl.deleteSync(sync);
        this.timeoutId = window.setTimeout(cb, 80);
      } else {
        this.timeoutId = window.setTimeout(poll, 8);
      }
    };
    this.timeoutId = window.setTimeout(poll, 0);
  }

  private scheduleNext() {
    if (this.disposed || this.contextLost) return;
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    if (this.disposed || this.contextLost) return;
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.T += dt;

    if (this.phase === 'menu') {
      // Gentle scenic Dust 2 overlook camera drift while in main menu
      this.P.yaw += dt * 0.06;
    }

    if (this.phase === 'buy') {
      this.timer -= dt;
      if (this.timer <= 0) this.closeBuyToPlay();
    }

    if (this.phase === 'end') {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.MO.rs) this.toMenu();
        else this.startRound();
      }
    }

    if (this.phase === 'live') {
      this.rt -= dt;
      if (this.P.hp > 0) {
        let f = (this.keys.KeyW ? 1 : 0) - (this.keys.KeyS ? 1 : 0) + this.mv.y;
        let r = (this.keys.KeyD ? 1 : 0) - (this.keys.KeyA ? 1 : 0) + this.mv.x;
        const l = Math.hypot(f, r);
        if (l > 1) {
          f /= l;
          r /= l;
        }
        const sp = (W[this.P.w].cls === 'sn' ? 4.2 : 5) * (this.P.zoom ? 0.5 : 1);
        const dx = (-Math.sin(this.P.yaw) * f + Math.cos(this.P.yaw) * r) * sp * dt;
        const dz = (-Math.cos(this.P.yaw) * f - Math.sin(this.P.yaw) * r) * sp * dt;
        this.cam.position.x += dx;
        this.cam.position.z += dz;
        this.env.collide(this.cam.position, 0.4, this.P.gy);

        // Footstep SFX synced with distance traveled on ground
        if (this.P.jy <= 0.02 && l > 0.15) {
          this.stepDist += Math.hypot(dx, dz);
          if (this.stepDist >= 1.55) {
            this.stepDist = 0;
            this.sfx.playFootstep();
          }
        }

        this.P.vy -= 15 * dt;
        if (this.P.vy > 0 && this.P.jy > 0) {
          this.gray.set(this.cam.position, GUP);
          this.gray.far = 0.3;
          if (this.gray.intersectObjects(this.env.worldMeshes, false).length) this.P.vy = -0.5;
        }
        this.P.jy = Math.max(0, this.P.jy + this.P.vy * dt);
        if (this.P.jy === 0 && this.P.vy < 0) this.P.vy = 0;

        if (this.P.fire && !this.buyOpen && (W[this.P.w].auto || !this.P.latch) && this.shoot()) {
          this.P.latch = true;
        }
      } else {
        this.ghost(dt);
      }

      if (this.MO.rs) {
        if (this.P.hp <= 0) {
          this.P.rz = (this.P.rz || 0) + dt;
          if (this.P.rz > 2.5) this.respawnP();
        }
        if (this.MO.range) {
          this.P.rs[this.P.w] = 999;
          if (this.P.gr < 3) this.P.gr = 5;
        }
        this.matchCheck();
      } else {
        const aT = this.cnt('T');
        const aC = this.cnt('CT');
        if (!aT || !aC) this.endRound(aT ? 'T' : 'CT');
        else if (this.rt <= 0) this.endRound('CT');
      }
    }

    if (this.phase === 'end' && this.P.hp <= 0) this.ghost(dt);

    for (const b of this.bots) {
      if (this.phase === 'live' || b.dead) this.botUpd(b, dt, this.T);
    }
    if (this.phase === 'live') this.sepChars();

    if (this.phase !== 'menu' && this.P.hp > 0) {
      const tg = this.env.groundAt(this.cam.position.x, this.P.gy + 0.9, this.cam.position.z);
      if (tg != null) {
        if (tg > this.P.gy) this.P.gy += Math.min(tg - this.P.gy, Math.max(3, (tg - this.P.gy) * 14) * dt);
        else {
          this.P.fv = Math.min(18, (this.P.fv || 0) + 22 * dt);
          this.P.gy = Math.max(tg, this.P.gy - this.P.fv * dt);
          if (this.P.gy <= tg) this.P.fv = 0;
        }
      }
      this.cam.position.y = this.P.gy + 1.6 + this.P.jy;
    }

    this.cam.rotation.set(
      this.P.pitch + (Math.random() - 0.5) * this.shake * 0.05,
      this.P.yaw + (Math.random() - 0.5) * this.shake * 0.05,
      (Math.random() - 0.5) * this.shake * 0.03
    );

    const tf = this.P.zoom ? 25 : 75;
    this.cam.fov += (tf - this.cam.fov) * Math.min(1, dt * 12);
    this.cam.updateProjectionMatrix();
    this.vm.visible = this.phase !== 'menu' && this.P.hp > 0 && this.cam.fov > 40;

    this.P.cd -= dt;
    this.P.heat = Math.max(0, this.P.heat - dt * 1.5);
    this.P.kick = Math.max(0, this.P.kick - dt * 9);
    this.P.sw = Math.max(0, this.P.sw - dt);

    if (this.P.rl > 0) {
      this.P.rl -= dt;
      if (this.P.rl <= 0) {
        const w = W[this.P.w];
        const need = w.mag - (this.P.am[this.P.w] || 0);
        const take = Math.min(need, this.P.rs[this.P.w] || 0);
        this.P.am[this.P.w] = (this.P.am[this.P.w] || 0) + take;
        this.P.rs[this.P.w] = (this.P.rs[this.P.w] || 0) - take;
      }
    }

    const w = W[this.P.w];
    const ra = this.P.rl > 0 ? Math.sin((1 - this.P.rl / w.rl) * Math.PI) : 0;
    const bob =
      Math.hypot(this.mv.x, this.mv.y) +
        (this.keys.KeyW || this.keys.KeyS || this.keys.KeyA || this.keys.KeyD ? 1 : 0) >
      0
        ? 1
        : 0;
    this.vm.position.set(Math.sin(this.T * 6) * 0.008 * bob, Math.abs(Math.cos(this.T * 6)) * 0.01 * bob - this.P.sw * 0.4, 0);

    if (this.fp) {
      this.P.ks = Math.max(0, (this.P.ks || 0) - dt * 2.6);
      this.fp.update({ dt, ap: 1, kick: this.P.kick, ra, slash: this.P.ks });
      this.fp.flash(this.flash > 0, this.T);
    }
    this.flash = Math.max(0, this.flash - dt);

    for (const q of this.PT) {
      if (q.l > 0) {
        q.l -= dt;
        q.v.y -= 9 * dt;
        q.m.position.addScaledVector(q.v, dt);
        if (q.l <= 0) q.m.visible = false;
      }
    }

    for (let i = this.GR.length - 1; i >= 0; i--) {
      const g = this.GR[i];
      g.t -= dt;
      this.nadeStep(g, dt);
      g.m.rotation.x += g.s.x * dt;
      g.m.rotation.y += g.s.y * dt;
      g.m.rotation.z += g.s.z * dt;
      if (g.t <= 0) {
        this.boom(g.m.position.clone());
        this.scene.remove(g.m);
        this.GR.splice(i, 1);
      }
    }

    for (let i = this.DR.length - 1; i >= 0; i--) this.dropStep(this.DR[i], dt);
    this.fxUpdate(dt);
    this.bloodUpd(dt);
    this.shake *= Math.max(0, 1 - dt * 3.5);

    this.env.update(dt, this.cam.position);
    this.emitHud();
    this.renderer.render(this.scene, this.cam);

    this.afterDraw(() => this.scheduleNext());
  };

  dispose() {
    this.disposed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.pvRaf) cancelAnimationFrame(this.pvRaf);
    if (this.timeoutId !== null) clearTimeout(this.timeoutId);

    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('mousemove', this.onMouseMove);
    this.renderer.domElement.removeEventListener('mousedown', this.onCanvasMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('contextmenu', this.onContextMenu);
    document.removeEventListener('touchstart', this.onTouchStart);
    document.removeEventListener('touchmove', this.onTouchMove);
    document.removeEventListener('touchend', this.onTouchEnd);
    document.removeEventListener('touchcancel', this.onTouchEnd);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.env.dispose();
    this.shGeo.dispose();
    this.shMat.dispose();
    this.dGeo.dispose();
    this.dMat.dispose();
    this.bpG.dispose();
    this.bpM.forEach((m) => m.dispose());
    this.poolG.dispose();
    this.poolM.dispose();
    this.sphG.dispose();
    this.boxG.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
    this.pvRenderer?.dispose();
  }
}
