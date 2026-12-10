import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ArenaWorldData, buildWaveArena } from './arenaWorld';
import {
  buildRealisticGrenadeMesh,
  createFirstPersonArmsRig,
  createFirstPersonGrenadeRig,
  FirstPersonArmsRig,
  FirstPersonGrenadeRig,
  LoadedWaveAssets,
} from './assetLoader';
import { WaveAudioEngine } from './audioEngine';
import { createWaveSoldierActor, WaveSoldierActor } from './soldierFactory';
import {
  BASEMENT,
  BindingsMap,
  BOT_CLASSES,
  BotClass,
  DEFAULT_BINDINGS,
  ENEMY_TYPES,
  EnemyType,
  formatKey,
  GameState,
  GRAVITY,
  GRENADE_INFO,
  GRENADE_TYPES,
  GrenadeType,
  HOLE,
  JUMP_VEL,
  LEVELS,
  MAX_MEDKITS,
  MOVE_BASE,
  MOVE_CROUCH,
  MOVE_SPRINT,
  REGEN_DELAY,
  REGEN_RATE,
  WaveCallbacks,
  WaveWeaponConfig,
  WEAPON_CONFIGS,
} from './types';

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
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

function safeExitPointerLock() {
  if (typeof document === 'undefined' || !document.pointerLockElement || !document.exitPointerLock) return;
  try {
    Promise.resolve(document.exitPointerLock() as unknown).catch(() => {});
  } catch {
    // ignore pointer lock exit restrictions
  }
}

function createSafeWebGLRenderer(opts: THREE.WebGLRendererParameters): THREE.WebGLRenderer {
  try {
    return new THREE.WebGLRenderer(opts);
  } catch {
    return new THREE.WebGLRenderer({
      canvas: opts.canvas,
      alpha: opts.alpha,
      antialias: false,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: false,
    });
  }
}

interface WeaponRuntime extends WaveWeaponConfig {
  ammo: number;
}

interface TracerItem {
  line: THREE.Mesh;
  life: number;
  max: number;
}

interface ParticleItem {
  mesh: THREE.Sprite;
  vel: THREE.Vector3;
  life: number;
  max: number;
  growth: number;
}

interface ShellItem {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rot: THREE.Vector3;
  life: number;
}

interface CoinPickupItem {
  mesh: THREE.Mesh;
  baseY: number;
  bobT: number;
  value: number;
}

interface PickupItem {
  type: 'health' | 'armor' | 'weapon' | 'grenade' | 'ammo';
  level: string | number;
  picked: boolean;
  group: THREE.Group;
  ring: THREE.Mesh;
  baseY: number;
  bobT: number;
}

interface GrenadeProjectile {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  type: GrenadeType;
  fuse: number;
  bounces: number;
  alive: boolean;
  trailT: number;
}

interface FireZone {
  pos: THREE.Vector3;
  radius: number;
  life: number;
  tick: number;
}

interface SmokeZone {
  pos: THREE.Vector3;
  radius: number;
  life: number;
}

interface BotActor {
  team: 'blue' | 'red';
  isBlue: boolean;
  botClass: BotClass;
  dead: boolean;
  respawnTimer: number;
  maxHealth: number;
  health: number;
  speed: number;
  fireRate: number;
  accuracy: number;
  damage: number;
  preferRange: number;
  medicHealCooldown: number;
  group: THREE.Group;
  actor: WaveSoldierActor;
  target: BotActor | EnemyActor | null;
  targetIsPlayer: boolean;
  targetTimer: number;
  strafeDir: number;
  strafeTimer: number;
  fireCooldown: number;
  hitFlash: number;
  muzzleT: number;
  kick: number;
  vx: number;
  vz: number;
  lastHitDir: THREE.Vector3;
}

interface EnemyActor {
  type: EnemyType;
  isBoss: boolean;
  dead: boolean;
  deathT: number;
  scaleF: number;
  flashTimer: number;
  maxHealth: number;
  health: number;
  speed: number;
  preferRange: number;
  fireRate: number;
  accuracy: number;
  damage: number;
  shoots: boolean;
  contact: number;
  contactRate: number;
  contactCooldown: number;
  headshotOnly: boolean;
  strafeDir: number;
  strafeTimer: number;
  hitFlash: number;
  fireCooldown: number;
  targetIsPlayer: boolean;
  group: THREE.Group;
  actor: WaveSoldierActor;
  muzzleT: number;
  kick: number;
  vx: number;
  vz: number;
  lastHitDir: THREE.Vector3;
}

export class WaveShooterEngine {
  private container: HTMLElement;
  private radarCanvas: HTMLCanvasElement | null = null;
  private assets: LoadedWaveAssets;
  private cb: WaveCallbacks;
  public audio: WaveAudioEngine;

  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private vmScene: THREE.Scene;
  private vmCamera: THREE.PerspectiveCamera;
  private vmGroup: THREE.Group;
  private sun: THREE.DirectionalLight;

  private arena: ArenaWorldData;

  private bindings: BindingsMap = { ...DEFAULT_BINDINGS };
  private menuPurchases: Record<string, boolean> = {};
  private paused = false;
  private armoryOpen = false;
  private disposed = false;
  private contextLost = false;
  private rafId: number | null = null;
  private clock = new THREE.Clock();
  private hudEmitAccum = 0;
  private killFeedSeq = 1;
  private killStreak = 0;
  private multiKillCount = 0;
  private multiKillTimer = 0;

  // 3D Armory Previewer (#pvc)
  private pvCanvas: HTMLCanvasElement | null = null;
  private pvRenderer: THREE.WebGLRenderer | null = null;
  private pvScene: THREE.Scene | null = null;
  private pvCam: THREE.PerspectiveCamera | null = null;
  private pvPivot: THREE.Group | null = null;
  private pvKey = '';
  private pvRot = 0;
  private pvDrag = false;
  private pvRaf = 0;
  private pvActive = false;

  private raycastTargets: THREE.Object3D[] = [];
  private weapons: WeaponRuntime[] = WEAPON_CONFIGS.map((w) => ({ ...w, ammo: w.mag }));
  private weaponModels: Record<string, THREE.Object3D> = {};
  private armsRigs: Record<string, FirstPersonArmsRig> = {};
  private grenadeRig: FirstPersonGrenadeRig;
  private grenadeThrow = {
    active: false,
    type: 'he' as GrenadeType,
    timer: 0,
    dur: 0.64,
    released: false,
  };
  private muzzleFlashes: Record<string, THREE.Mesh> = {};
  private vmFlashLight: THREE.PointLight;
  private vmFlashTimer = 0;
  private vmKick = 0;
  private drawTimer = 0;
  private inspectTimer = 0;
  private meleeTimer = 0;
  private meleeDuration = 0.42;
  private meleeHeavy = false;
  private rightLatch = false;
  private lastWeaponIndex = 2;
  private camShake = 0;
  private wState = {
    index: 0,
    lastShot: -999,
    reloading: false,
    reloadEnd: 0,
    switchEnd: 0,
    spreadAccum: 0,
    zoom: false,
    baseFov: 80,
    fovAdd: 0,
    semiLatch: false,
  };

  private player = {
    pos: new THREE.Vector3(0, 0, 26),
    vel: new THREE.Vector3(),
    vy: 0,
    yaw: 0,
    pitch: 0,
    health: 100,
    maxHealth: 100,
    armor: 0,
    maxArmor: 200,
    radius: 0.42,
    eye: 1.7,
    eyeStand: 1.7,
    eyeCrouch: 1.05,
    onGround: true,
    bob: 0,
    hurtFlash: 0,
    wantCrouch: false,
    wantSprint: false,
    dead: false,
    footAccum: 0,
    footSide: 1,
    grenades: { he: 2, flash: 1, smoke: 1, molotov: 1 } as Record<GrenadeType, number>,
    currentGrenade: 'he' as GrenadeType,
    flashBlind: 0,
    onLadder: false,
    nearDoor: false,
    nearDoorOpen: false,
    ladderCooldown: 0,
    coins: 0,
    xp: 0,
    level: 1,
    medkits: 0,
    timeSinceHit: 99,
    regen: false,
  };

  private upgrades = { speed: 0, damage: 0 };
  private game = {
    state: 'menu' as GameState,
    wave: 0,
    score: 0,
    intermissionT: 0,
    toSpawn: 0,
    spawnTimer: 0,
    bossAlive: false,
    bossPending: false,
  };

  private keys: Record<string, boolean> = {};
  private mouse = { down: false, right: false };
  private mouseDX = 0;
  private mouseDY = 0;
  private inputBlocked = false;

  private tracers: TracerItem[] = [];
  private decals: THREE.Mesh[] = [];
  private decalIndex = 0;
  private bloodParts: ParticleItem[] = [];
  private bloodIndex = 0;
  private smokes: ParticleItem[] = [];
  private smokeIndex = 0;
  private flames: ParticleItem[] = [];
  private flameIndex = 0;
  private expSparks: ParticleItem[] = [];
  private expSparkIndex = 0;
  private shells: ShellItem[] = [];
  private shellIndex = 0;
  private footprints: THREE.Mesh[] = [];
  private footIndex = 0;
  private coinPickups: CoinPickupItem[] = [];
  private pickups: PickupItem[] = [];
  private grenadeProjectiles: GrenadeProjectile[] = [];
  private fireZones: FireZone[] = [];
  private smokeZones: SmokeZone[] = [];
  private bots: BotActor[] = [];
  private enemies: EnemyActor[] = [];

  private explosionLight: THREE.PointLight | null = null;
  private explosionLightTimer = 0;
  private losRay = new THREE.Raycaster();
  private shootRay = new THREE.Raycaster();
  private _v1 = new THREE.Vector3();
  private _dir = new THREE.Vector3();
  private _ragPos = new THREE.Vector3();
  private _hitVec = new THREE.Vector3();

  constructor(container: HTMLElement, assets: LoadedWaveAssets, callbacks: WaveCallbacks, initialVolume = 0.9) {
    this.container = container;
    this.assets = assets;
    this.cb = callbacks;
    this.audio = new WaveAudioEngine(initialVolume);
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = createSafeWebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.8));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    this.container.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xdcc6a4);
    this.scene.fog = new THREE.FogExp2(0xd8c3a5, 0.0085);
    this.camera = new THREE.PerspectiveCamera(80, window.innerWidth / window.innerHeight, 0.35, 360);
    this.scene.add(this.camera);

    this.vmScene = new THREE.Scene();
    this.vmCamera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.04, 16);
    this.vmScene.add(new THREE.HemisphereLight(0xdbe8f8, 0x705d45, 0.92));
    const vmDir = new THREE.DirectionalLight(0xfff1d8, 1.55);
    vmDir.position.set(0.95, 1.35, 0.85);
    this.vmScene.add(vmDir);
    const vmFill = new THREE.DirectionalLight(0x9ab8e0, 0.52);
    vmFill.position.set(-1.25, 0.65, -0.55);
    this.vmScene.add(vmFill);

    // Subtle studio reflection map for metallic weapons & shields without washing out terrain
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const roomEnv = new RoomEnvironment();
      const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
      roomEnv.dispose();
      pmrem.dispose();
      this.scene.environment = envTex;
      this.vmScene.environment = envTex;
    } catch {
      // ignore environment map failure on constrained WebGL contexts
    }

    // Mobile FPS calibrated outdoor Dust 2 lighting (zero bloom / zero overexposure)
    this.scene.add(new THREE.HemisphereLight(0xbcd8f8, 0x9b7c56, 0.85));
    this.sun = new THREE.DirectionalLight(0xfff0d4, 2.25);
    this.sun.position.set(24, 42, 16);
    this.sun.castShadow = !this.isSoftwareGl;
    const shadowSize = this.isSoftwareGl ? 1024 : 2048;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    this.sun.shadow.camera.left = -45;
    this.sun.shadow.camera.right = 45;
    this.sun.shadow.camera.top = 45;
    this.sun.shadow.camera.bottom = -45;
    this.sun.shadow.camera.near = 4;
    this.sun.shadow.camera.far = 155;
    this.sun.shadow.bias = -0.0007;
    this.sun.shadow.normalBias = 0.035;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    const bounceLight = new THREE.DirectionalLight(0xdfbc8c, 0.42);
    bounceLight.position.set(-28, 18, -22);
    this.scene.add(bounceLight);

    // Wave Shooter arena layout upgraded with Dust 2 photographic PBR textures & rocks
    this.arena = buildWaveArena(this.scene, this.renderer, this.audio, this.assets.dtexImages, this.isSoftwareGl);
    this.raycastTargets = [...this.arena.solids];

    // Setup viewmodel weapons (gunPivot rotates +Z-facing asset by PI -> -Z downrange) + tactical arms
    this.vmGroup = new THREE.Group();
    this.vmGroup.position.set(0.118, -0.162, -0.460);
    this.vmGroup.rotation.set(0.032, -0.152, -0.022);
    this.vmScene.add(this.vmGroup);

    this.vmFlashLight = new THREE.PointLight(0xffbe55, 0, 8, 2);
    this.scene.add(this.vmFlashLight);

    this.weapons.forEach((w) => {
      const srcModel = this.assets.waveWeapons[w.key];
      const holder = new THREE.Group();

      const gunPivot = new THREE.Group();
      const inner = srcModel ? srcModel.clone(true) : new THREE.Group();
      gunPivot.add(inner);
      gunPivot.rotation.y = Math.PI;
      gunPivot.scale.setScalar(w.vmScale);
      holder.add(gunPivot);

      const armsRig = createFirstPersonArmsRig(w);
      holder.add(armsRig.root);
      this.armsRigs[w.key] = armsRig;

      holder.visible = false;
      this.vmGroup.add(holder);
      this.weaponModels[w.key] = holder;

      const flash = new THREE.Mesh(
        new THREE.PlaneGeometry(0.28, 0.28),
        new THREE.MeshBasicMaterial({
          color: 0xffdd66,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          depthTest: false,
        })
      );
      flash.position.set(0, 0.02, -w.muzzle);
      holder.add(flash);
      this.muzzleFlashes[w.key] = flash;
    });

    this.grenadeRig = createFirstPersonGrenadeRig();
    this.grenadeRig.root.visible = false;
    this.vmScene.add(this.grenadeRig.root);

    this.initPools();
    this.updateWeaponModels();
    this.attachEvents();
    this.scheduleNextFrame();
  }

  public setRadarCanvas(canvas: HTMLCanvasElement | null) {
    this.radarCanvas = canvas;
  }

  public setInputBlocked(blocked: boolean) {
    this.inputBlocked = blocked;
    if (blocked) this.clearAllKeys();
  }

  public setBindings(next: BindingsMap) {
    this.bindings = { ...next };
  }

  public setVolume(v: number) {
    this.audio.setVolume(v);
  }

  public syncExternalMeta(coins: number, xp: number, purchases: Record<string, boolean>) {
    this.player.coins = coins;
    this.player.xp = xp;
    this.menuPurchases = { ...purchases };
    this.applyLevelBonuses();
    this.emitHud();
  }

  private initPools() {
    const { textures } = this.arena;
    for (let i = 0; i < 70; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: textures.blood,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        opacity: 0.95,
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      m.visible = false;
      this.scene.add(m);
      this.decals.push(m);
    }
    for (let i = 0; i < 90; i++) {
      const mat = new THREE.SpriteMaterial({
        map: textures.bloodPart,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        color: 0xaa0000,
      });
      const spr = new THREE.Sprite(mat);
      spr.visible = false;
      this.scene.add(spr);
      this.bloodParts.push({ mesh: spr, vel: new THREE.Vector3(), life: 0, max: 0, growth: 0 });
    }
    for (let i = 0; i < 220; i++) {
      const mat = new THREE.SpriteMaterial({
        map: textures.smoke,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        color: 0xdddddd,
      });
      const spr = new THREE.Sprite(mat);
      spr.visible = false;
      this.scene.add(spr);
      this.smokes.push({ mesh: spr, vel: new THREE.Vector3(), life: 0, max: 0, growth: 0.4 });
    }
    for (let i = 0; i < 180; i++) {
      const mat = new THREE.SpriteMaterial({
        map: textures.flame,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        color: 0xff8822,
        blending: THREE.AdditiveBlending,
      });
      const spr = new THREE.Sprite(mat);
      spr.visible = false;
      this.scene.add(spr);
      this.flames.push({ mesh: spr, vel: new THREE.Vector3(), life: 0, max: 0, growth: 0.6 });
    }
    for (let i = 0; i < 200; i++) {
      const mat = new THREE.SpriteMaterial({
        map: textures.spark,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        color: 0xffaa44,
        blending: THREE.AdditiveBlending,
      });
      const spr = new THREE.Sprite(mat);
      spr.visible = false;
      this.scene.add(spr);
      this.expSparks.push({ mesh: spr, vel: new THREE.Vector3(), life: 0, max: 0, growth: 0 });
    }
    const shellGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6);
    const shellMat = new THREE.MeshStandardMaterial({ color: 0xd9b048, roughness: 0.3, metalness: 0.85 });
    for (let i = 0; i < 30; i++) {
      const m = new THREE.Mesh(shellGeo, shellMat);
      m.visible = false;
      this.scene.add(m);
      this.shells.push({ mesh: m, vel: new THREE.Vector3(), rot: new THREE.Vector3(), life: 0 });
    }
    const footGeo = new THREE.PlaneGeometry(0.42, 0.42);
    for (let i = 0; i < 70; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: textures.footprint,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        opacity: 0.55,
      });
      const m = new THREE.Mesh(footGeo, mat);
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      this.scene.add(m);
      this.footprints.push(m);
    }
  }

  private clearAllKeys = () => {
    for (const k in this.keys) this.keys[k] = false;
    this.mouse.down = false;
    this.mouse.right = false;
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.inputBlocked) return;
    this.keys[e.code] = true;

    if ((this.game.state === 'playing' || this.game.state === 'intermission') && !this.paused) {
      if (e.code === 'KeyB') {
        e.preventDefault();
        this.toggleArmory();
        return;
      }
      if (e.code === 'Escape' && this.armoryOpen) {
        e.preventDefault();
        this.toggleArmory(false);
        return;
      }
    }

    if (this.armoryOpen) return;

    if (this.game.state === 'intermission') {
      if (e.code === 'Digit1') this.buyIntermissionItem(0);
      if (e.code === 'Digit2') this.buyIntermissionItem(1);
      if (e.code === 'Digit3') this.buyIntermissionItem(2);
      if (e.code === 'Digit4') this.buyIntermissionItem(3);
      if (e.code === 'Digit5') this.buyIntermissionItem(4);
      if (e.code === 'Digit6') this.buyIntermissionItem(5);
    } else if (this.game.state === 'playing' && !this.paused) {
      if (e.code === this.bindings.reload) this.startReload();
      if (e.code === this.bindings.inspect) this.triggerInspect();
      if (e.code === 'KeyQ') this.switchWeapon(this.lastWeaponIndex);
      if (e.code === 'Digit1') this.switchWeapon(0);
      if (e.code === 'Digit2') this.switchWeapon(1);
      if (e.code === 'Digit3') this.switchWeapon(2);
      if (e.code === 'Digit4') this.switchWeapon(3);
      if (e.code === 'Digit5') this.switchWeapon(4);
      if (e.code === 'Digit6') this.switchWeapon(5);
      if (e.code === 'Digit7') this.switchWeapon(6);
      if (e.code === 'Digit8') this.switchWeapon(7);
      if (e.code === 'Digit9') this.switchWeapon(8);
      if (e.code === 'Digit0') this.switchWeapon(9);
      if (e.code === this.bindings.grenadeCycle) this.cycleGrenade();
      if (e.code === this.bindings.grenadeThrow) this.throwGrenade();
      if (e.code === this.bindings.interact) this.interactDoors();
      if (e.code === this.bindings.heal) this.useMedkit();
    }
    const allBindKeys = Object.values(this.bindings);
    if (
      (this.game.state === 'playing' || this.game.state === 'intermission') &&
      !this.paused &&
      (allBindKeys.includes(e.code) ||
        ['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight'].includes(e.code))
    ) {
      e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys[e.code] = false;
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.game.state !== 'playing' || this.paused || this.armoryOpen) return;
    if (document.pointerLockElement !== this.renderer.domElement) return;
    if (e.button === 0) this.mouse.down = true;
    if (e.button === 2) this.mouse.right = true;
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouse.down = false;
    if (e.button === 2) this.mouse.right = false;
  };

  private onContextMenu = (e: MouseEvent) => {
    if (this.game.state === 'playing' || this.game.state === 'intermission') {
      e.preventDefault();
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    if (document.pointerLockElement !== this.renderer.domElement) return;
    const w = this.weapons[this.wState.index];
    const isScoped = this.wState.zoom && !!w.zoom;
    const sens = 0.0022 * (isScoped ? 0.35 : 1);
    this.player.yaw -= e.movementX * sens;
    this.player.pitch -= e.movementY * sens;
    this.player.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.player.pitch));
    this.mouseDX += e.movementX;
    this.mouseDY += e.movementY;
  };

  private onWheel = (e: WheelEvent) => {
    if (this.game.state !== 'playing' || this.paused || this.armoryOpen) return;
    const dir = e.deltaY > 0 ? 1 : -1;
    this.switchWeapon((this.wState.index + dir + this.weapons.length) % this.weapons.length);
  };

  private onCanvasClick = () => {
    if ((this.game.state === 'playing' || this.game.state === 'intermission') && !this.paused && !this.armoryOpen) {
      if (document.pointerLockElement !== this.renderer.domElement) {
        safePointerLock(this.renderer.domElement);
      }
    }
  };

  private onPointerLockChange = () => {
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (!locked) {
      this.clearAllKeys();
      if ((this.game.state === 'playing' || this.game.state === 'intermission') && !this.paused && !this.armoryOpen) {
        this.paused = true;
        this.audio.combatMusicActive = false;
        this.audio.menuMusicActive = true;
        this.vmGroup.visible = true;
        this.cb.onPointerLockLost();
        this.emitHud();
      }
    } else {
      this.paused = false;
      this.audio.menuMusicActive = this.game.state === 'intermission';
      this.emitHud();
    }
  };

  private onVisibilityChange = () => {
    if (document.hidden) this.clearAllKeys();
  };

  private onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.vmCamera.aspect = w / h;
    this.vmCamera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    this.cb.onContextLost(true);
  };

  private onContextRestored = () => {
    this.contextLost = false;
    this.cb.onContextLost(false);
  };

  private attachEvents() {
    window.addEventListener('blur', this.clearAllKeys);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('mouseleave', this.clearAllKeys);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('resize', this.onResize);
    this.renderer.domElement.addEventListener('click', this.onCanvasClick);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  public startGame(opts: { coins: number; xp: number; purchases: Record<string, boolean>; startWeaponKey?: string }) {
    this.audio.init();
    this.audio.menuMusicActive = false;
    this.paused = false;
    this.armoryOpen = false;
    this.clearAllKeys();
    this.vmGroup.visible = true;
    this.menuPurchases = { ...opts.purchases };
    this.player.coins = opts.coins;
    this.player.xp = opts.xp;

    this.clearRunEntities();

    this.player.pos.set(0, 0, 26);
    this.player.vel.set(0, 0, 0);
    this.player.vy = 0;
    this.player.onGround = true;
    this.player.yaw = 0;
    this.player.pitch = 0;
    this.player.health = 100;
    this.player.maxHealth = 100;
    this.player.armor = 0;
    this.player.hurtFlash = 0;
    this.player.eye = this.player.eyeStand;
    this.player.wantCrouch = false;
    this.player.wantSprint = false;
    this.player.dead = false;
    this.player.footAccum = 0;
    this.player.grenades = { he: 2, flash: 1, smoke: 1, molotov: 1 };
    this.player.currentGrenade = 'he';
    this.player.flashBlind = 0;
    this.player.onLadder = false;
    this.player.nearDoor = false;
    this.player.ladderCooldown = 0;
    this.player.medkits = 0;
    this.player.timeSinceHit = 99;
    this.player.regen = false;

    this.wState.fovAdd = 0;
    this.vmKick = 0;
    this.drawTimer = 0.45;
    this.inspectTimer = 0;
    this.meleeTimer = 0;
    this.meleeHeavy = false;
    this.rightLatch = false;
    this.camShake = 0;
    this.vmFlashTimer = 0;
    this.vmFlashLight.intensity = 0;
    this.killStreak = 0;
    this.multiKillCount = 0;
    this.multiKillTimer = 0;
    this.upgrades.speed = 0;
    this.upgrades.damage = 0;

    this.applyLevelBonuses();
    if (this.menuPurchases.start_hp) this.player.health = this.player.maxHealth;
    if (this.menuPurchases.start_armor) this.player.armor = 200;

    this.weapons.forEach((w) => {
      w.ammo = w.mag;
    });
    this.wState.index = 0;
    this.wState.reloading = false;
    this.wState.switchEnd = 0;
    this.wState.spreadAccum = 0;
    this.wState.zoom = false;

    this.spawnInitialBots();
    this.spawnPickups();

    // Respect explicit Armory starting weapon selection if unlocked; otherwise fall back to shop unlocks
    const requestedKey = opts.startWeaponKey;
    const reqWeapon = requestedKey ? this.weapons.find((w) => w.key === requestedKey) : undefined;
    const reqUnlocked = reqWeapon ? (!reqWeapon.purchaseId || !!this.menuPurchases[reqWeapon.purchaseId]) : false;
    if (reqWeapon && reqUnlocked && requestedKey !== 'pistol') {
      this.wState.index = this.weapons.indexOf(reqWeapon);
    } else if (this.menuPurchases.start_awp) {
      const idx = this.weapons.findIndex((w) => w.key === 'sniper');
      if (idx >= 0) this.wState.index = idx;
    } else if (this.menuPurchases.start_negev) {
      const idx = this.weapons.findIndex((w) => w.key === 'negev');
      if (idx >= 0) this.wState.index = idx;
    }
    const knifeIdx = this.weapons.findIndex((w) => w.key === 'knife');
    this.lastWeaponIndex = this.wState.index === knifeIdx ? 0 : Math.max(0, knifeIdx);
    this.updateWeaponModels();

    this.game.state = 'playing';
    this.game.wave = 0;
    this.game.score = 0;
    this.game.toSpawn = 0;
    this.game.bossAlive = false;
    this.game.bossPending = false;

    this.startWave(this.menuPurchases.skip_wave ? 2 : 1);
    safePointerLock(this.renderer.domElement);
    this.emitHud();
  }

  public resumeGame() {
    this.paused = false;
    this.armoryOpen = false;
    this.audio.init();
    this.audio.menuMusicActive = this.game.state === 'intermission';
    safePointerLock(this.renderer.domElement);
    this.emitHud();
  }

  public goToMainMenu() {
    this.clearRunEntities();
    this.audio.combatMusicActive = false;
    this.audio.menuMusicActive = true;
    this.clearAllKeys();
    this.paused = false;
    this.armoryOpen = false;
    this.vmGroup.visible = true;
    this.wState.zoom = false;
    this.game.state = 'menu';
    safeExitPointerLock();
    this.emitHud();
  }

  public toggleArmory(force?: boolean) {
    if (this.game.state !== 'playing' && this.game.state !== 'intermission') return;
    const next = force !== undefined ? force : !this.armoryOpen;
    this.armoryOpen = next;
    this.clearAllKeys();
    if (next) {
      this.wState.zoom = false;
      this.paused = false;
      this.audio.combatMusicActive = false;
      this.audio.menuMusicActive = true;
      safeExitPointerLock();
    } else if (!this.paused) {
      this.audio.menuMusicActive = this.game.state === 'intermission';
      safePointerLock(this.renderer.domElement);
    }
    this.emitHud();
  }

  public equipArmoryWeapon(weaponKey: string, refillWithScore = false): boolean {
    const idx = this.weapons.findIndex((w) => w.key === weaponKey);
    if (idx < 0) return false;
    const w = this.weapons[idx];
    if (this.game.state === 'intermission') {
      w.ammo = w.mag;
    } else if (refillWithScore && w.ammo < w.mag && this.game.score >= 100) {
      this.game.score -= 100;
      w.ammo = w.mag;
    }
    if (this.wState.index !== idx) this.lastWeaponIndex = this.wState.index;
    this.wState.index = idx;
    this.wState.reloading = false;
    this.wState.switchEnd = performance.now() + 280;
    this.drawTimer = 0.4;
    this.inspectTimer = 0;
    this.meleeTimer = 0;
    this.wState.spreadAccum = 0;
    this.wState.zoom = false;
    this.updateWeaponModels();
    this.audio.sfxBeep(880, 0.06, 0.1, 'sine');
    window.setTimeout(() => this.audio.sfxBeep(1240, 0.07, 0.08, 'sine'), 50);
    this.cb.onToast(`Экипировано: ${w.name}`);
    this.emitHud();
    return true;
  }

  // ===== 3D ARMORY PREVIEW CANVAS (Mobile FPS Showcase) =====

  public attachPreviewCanvas(canvas: HTMLCanvasElement | null, weaponKey: string, active: boolean) {
    this.pvActive = active;
    if (!canvas || !active) {
      if (this.pvRaf) cancelAnimationFrame(this.pvRaf);
      this.pvRaf = 0;
      if (!canvas) this.pvCanvas = null;
      return;
    }

    if (this.pvCanvas !== canvas) {
      this.pvCanvas = canvas;
      if (this.pvRenderer && this.pvRenderer.domElement !== canvas) {
        this.pvRenderer.dispose();
        this.pvRenderer = null;
      }
      if (!this.pvRenderer) {
        this.pvPivot = null;
        this.pvKey = '';
        try {
          this.pvRenderer = createSafeWebGLRenderer({ canvas, alpha: true, antialias: !this.isSoftwareGl });
          this.pvRenderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
          this.pvRenderer.outputColorSpace = THREE.SRGBColorSpace;
          this.pvRenderer.toneMapping = THREE.ACESFilmicToneMapping;
          this.pvRenderer.toneMappingExposure = 1.08;

          this.pvScene = new THREE.Scene();
          try {
            const pm = new THREE.PMREMGenerator(this.pvRenderer);
            const re = new RoomEnvironment();
            this.pvScene.environment = pm.fromScene(re, 0.04).texture;
            re.dispose();
            pm.dispose();
          } catch {
            // ignore preview PMREM error
          }

          this.pvCam = new THREE.PerspectiveCamera(34, 1, 0.05, 20);
          this.pvCam.position.set(0, 0.18, 1.82);
          this.pvCam.lookAt(0, 0, 0);

          this.pvScene.add(new THREE.HemisphereLight(0xf6f9ff, 0x3b3228, 0.95));
          const d1 = new THREE.DirectionalLight(0xfff4e0, 1.55);
          d1.position.set(2, 3, 3);
          this.pvScene.add(d1);
          const d2 = new THREE.DirectionalLight(0x7aa2ff, 0.65);
          d2.position.set(-3, 1, -2);
          this.pvScene.add(d2);

          const floor = new THREE.Mesh(
            new THREE.CircleGeometry(1.05, 40),
            new THREE.MeshBasicMaterial({ color: 0x0b0f14, transparent: true, opacity: 0.48 })
          );
          floor.rotation.x = -Math.PI / 2;
          floor.position.y = -0.52;
          this.pvScene.add(floor);
        } catch (err) {
          console.warn('[wave] Weapon 3D preview disabled (WebGL unavailable):', err);
          this.pvRenderer = null;
          this.pvScene = null;
          this.pvCam = null;
          return;
        }
      }
    }

    this.setPreviewWeapon(weaponKey);

    if (!this.pvRaf && this.pvRenderer) {
      const pvLoop = () => {
        if (this.disposed || !this.pvActive || !this.pvCanvas || !this.pvRenderer || !this.pvScene || !this.pvCam) {
          this.pvRaf = 0;
          return;
        }
        this.pvRaf = requestAnimationFrame(pvLoop);
        try {
          const w = this.pvCanvas.clientWidth;
          const h = this.pvCanvas.clientHeight;
          const pr = this.pvRenderer.getPixelRatio();
          if (w && h && (this.pvCanvas.width !== Math.floor(w * pr) || this.pvCanvas.height !== Math.floor(h * pr))) {
            this.pvRenderer.setSize(w, h, false);
            this.pvCam.aspect = w / h;
            this.pvCam.updateProjectionMatrix();
          }
          if (!this.pvDrag) this.pvRot += 0.011;
          if (this.pvPivot) {
            this.pvPivot.rotation.y = Math.PI / 2 + this.pvRot;
            this.pvPivot.rotation.x = 0.12;
          }
          this.pvRenderer.render(this.pvScene, this.pvCam);
        } catch {
          this.pvActive = false;
          this.pvRaf = 0;
        }
      };
      this.pvRaf = requestAnimationFrame(pvLoop);
    }
  }

  public setPreviewWeapon(weaponKey: string) {
    if (!this.pvScene || !this.assets.waveWeapons[weaponKey]) return;
    if (this.pvKey === weaponKey && this.pvPivot) return;
    this.pvKey = weaponKey;
    if (this.pvPivot) this.pvScene.remove(this.pvPivot);
    const o = this.assets.waveWeapons[weaponKey].clone(true);
    o.visible = true;
    const pv = new THREE.Group();
    pv.add(o);
    const bx = new THREE.Box3().setFromObject(pv);
    const sz = bx.getSize(new THREE.Vector3());
    const k = 1.32 / Math.max(sz.x, sz.y, sz.z, 0.001);
    o.scale.multiplyScalar(k);
    pv.updateMatrixWorld(true);
    const c = new THREE.Box3().setFromObject(pv).getCenter(new THREE.Vector3());
    o.position.sub(c);
    this.pvPivot = pv;
    this.pvScene.add(pv);
  }

  public setPreviewDragging(dragging: boolean, deltaX = 0) {
    this.pvDrag = dragging;
    if (deltaX) this.pvRot += deltaX * 0.015;
  }

  private clearRunEntities() {
    this.enemies.slice().forEach((e) => this.disposeEnemy(e));
    this.enemies.length = 0;

    this.bots.slice().forEach((b) => {
      this.removeHitboxes(b.actor.hitMeshes);
      this.scene.remove(b.group);
      b.actor.dispose();
    });
    this.bots.length = 0;

    this.pickups.slice().forEach((p) => this.disposePickup(p));
    this.pickups.length = 0;

    this.coinPickups.slice().forEach((c) => {
      this.scene.remove(c.mesh);
      c.mesh.geometry.dispose();
      (c.mesh.material as THREE.Material).dispose();
    });
    this.coinPickups.length = 0;

    this.tracers.slice().forEach((t) => {
      this.scene.remove(t.line);
      t.line.geometry.dispose();
      (t.line.material as THREE.Material).dispose();
    });
    this.tracers.length = 0;

    this.grenadeProjectiles.slice().forEach((g) => this.scene.remove(g.mesh));
    this.grenadeProjectiles.length = 0;
    this.fireZones.length = 0;
    this.smokeZones.length = 0;
    this.grenadeThrow.active = false;
    this.grenadeRig.root.visible = false;

    this.bloodParts.forEach((b) => {
      b.mesh.visible = false;
      b.life = 0;
    });
    this.smokes.forEach((s) => {
      s.mesh.visible = false;
      s.life = 0;
    });
    this.flames.forEach((f) => {
      f.mesh.visible = false;
      f.life = 0;
    });
    this.expSparks.forEach((s) => {
      s.mesh.visible = false;
      s.life = 0;
    });
    this.shells.forEach((s) => {
      s.mesh.visible = false;
      s.life = 0;
    });
    this.decals.forEach((d) => {
      d.visible = false;
    });
    this.footprints.forEach((f) => {
      f.visible = false;
    });
  }

  private applyLevelBonuses() {
    let lvl = 1;
    for (let i = LEVELS.length - 1; i >= 0; i--) {
      if (this.player.xp >= LEVELS[i]) {
        lvl = i + 1;
        break;
      }
    }
    this.player.level = lvl;
    const baseMaxHp = 100 + (lvl - 1) * 25;
    if (this.player.maxHealth < baseMaxHp) this.player.maxHealth = baseMaxHp;
  }

  private addXP(amount: number) {
    const mult = this.menuPurchases.xp_x2 ? 2 : 1;
    this.player.xp += amount * mult;
    this.applyLevelBonuses();
  }

  private resolveCollisions(pos: THREE.Vector3, radius: number) {
    const py0 = pos.y;
    const py1 = pos.y + 1.7;
    for (const c of this.arena.colliders) {
      if (py1 <= c.minY || py0 >= c.maxY) continue;
      const cx = Math.max(c.minX, Math.min(pos.x, c.maxX));
      const cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < radius * radius) {
        const d = Math.sqrt(d2);
        if (d > 0.0001) {
          const push = (radius - d) / d;
          pos.x += dx * push;
          pos.z += dz * push;
        } else {
          const pxl = pos.x - c.minX;
          const pxr = c.maxX - pos.x;
          const pzl = pos.z - c.minZ;
          const pzr = c.maxZ - pos.z;
          const m = Math.min(pxl, pxr, pzl, pzr);
          if (m === pxl) pos.x = c.minX - radius;
          else if (m === pxr) pos.x = c.maxX + radius;
          else if (m === pzl) pos.z = c.minZ - radius;
          else pos.z = c.maxZ + radius;
        }
      }
    }
  }

  private insideAnyCollider(x: number, z: number, r: number): boolean {
    for (const c of this.arena.colliders) {
      if (x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r) return true;
    }
    return false;
  }

  private getFloorY(x: number, z: number, currentY: number, wasAboveGround: boolean): number {
    let floor = -999;
    const inHoleXZ = x > HOLE.minX && x < HOLE.maxX && z > HOLE.minZ && z < HOLE.maxZ;
    const inBasementXZ = x > BASEMENT.minX && x < BASEMENT.maxX && z > BASEMENT.minZ && z < BASEMENT.maxZ;
    for (const p of this.arena.floorPlates) {
      if (x > p.minX && x < p.maxX && z > p.minZ && z < p.maxZ) {
        if (p.y <= currentY + 0.4) floor = Math.max(floor, p.y);
      }
    }
    if (wasAboveGround) {
      if (!inHoleXZ && 0 <= currentY + 0.4) floor = Math.max(floor, 0);
    } else {
      if (inBasementXZ && BASEMENT.y <= currentY + 0.4) floor = Math.max(floor, BASEMENT.y);
      else if (0 <= currentY + 0.4) floor = Math.max(floor, 0);
    }
    return floor === -999 ? -10 : floor;
  }

  private ragGroundAt = (x: number, y: number, z: number): number | null => {
    const fy = this.getFloorY(x, z, y, y > -0.35);
    return fy > -9 ? fy : 0;
  };

  private ragCollide = (p: THREE.Vector3, r: number, feet: number): void => {
    this._ragPos.set(p.x, feet, p.z);
    this.resolveCollisions(this._ragPos, r);
    for (const d of this.arena.doors) d.collide(this._ragPos, r);
    p.x = Math.max(-40, Math.min(40, this._ragPos.x));
    p.z = Math.max(-40, Math.min(40, this._ragPos.z));
  };

  private hasLOS(from: THREE.Vector3, to: THREE.Vector3): boolean {
    this._v1.copy(to).sub(from);
    const dist = this._v1.length();
    if (dist < 0.001) return true;
    // Tactical smoke clouds occlude AI line of sight
    for (const sz of this.smokeZones) {
      if (sz.life <= 0) continue;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dz = to.z - from.z;
      const lenSq = dx * dx + dy * dy + dz * dz;
      const t = Math.max(0, Math.min(1, ((sz.pos.x - from.x) * dx + (sz.pos.y + 1.2 - from.y) * dy + (sz.pos.z - from.z) * dz) / lenSq));
      const cx = from.x + dx * t - sz.pos.x;
      const cy = from.y + dy * t - (sz.pos.y + 1.2);
      const cz = from.z + dz * t - sz.pos.z;
      if (cx * cx + cy * cy + cz * cz < sz.radius * sz.radius * 0.72) return false;
    }
    this._v1.normalize();
    this.losRay.set(from, this._v1);
    this.losRay.far = dist - 0.3;
    const hits = this.losRay.intersectObjects(this.arena.solids, false);
    return hits.length === 0;
  }

  private pushTracer(from: THREE.Vector3, to: THREE.Vector3, color = 0xffee88) {
    if (this.tracers.length >= 64) {
      const old = this.tracers.shift()!;
      this.scene.remove(old.line);
      old.line.geometry.dispose();
      (old.line.material as THREE.Material).dispose();
    }
    const delta = new THREE.Vector3().subVectors(to, from);
    const len = delta.length();
    if (len < 0.05) return;
    const mid = new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5);
    const geo = new THREE.CylinderGeometry(0.008, 0.016, len, 5, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(mid);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    mesh.raycast = () => {};
    this.scene.add(mesh);
    this.tracers.push({ line: mesh, life: 0.11, max: 0.11 });
  }

  private spawnDecal(pos: THREE.Vector3, normal: THREE.Vector3, size: number) {
    const d = this.decals[this.decalIndex];
    this.decalIndex = (this.decalIndex + 1) % this.decals.length;
    d.position.copy(pos).addScaledVector(normal, 0.02);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    d.quaternion.copy(q);
    d.rotateZ(Math.random() * Math.PI * 2);
    d.scale.setScalar(size * (0.7 + Math.random() * 0.6));
    d.visible = true;
  }

  private spawnBlood(pos: THREE.Vector3, dir: THREE.Vector3, count = 6) {
    for (let i = 0; i < count; i++) {
      const b = this.bloodParts[this.bloodIndex];
      this.bloodIndex = (this.bloodIndex + 1) % this.bloodParts.length;
      b.mesh.visible = true;
      b.mesh.position.copy(pos);
      const s = 0.08 + Math.random() * 0.14;
      b.mesh.scale.setScalar(s);
      b.mesh.material.opacity = 0.9;
      b.vel.set(dir.x * 2 + (Math.random() - 0.5) * 3, Math.random() * 3 + 1, dir.z * 2 + (Math.random() - 0.5) * 3);
      b.life = 0.55 + Math.random() * 0.25;
      b.max = b.life;
    }
  }

  private spawnSmoke(pos: THREE.Vector3, vel: THREE.Vector3, size: number, life: number, color = 0xdddddd, growth = 0.4) {
    const s = this.smokes[this.smokeIndex];
    this.smokeIndex = (this.smokeIndex + 1) % this.smokes.length;
    s.mesh.visible = true;
    s.mesh.position.copy(pos);
    s.mesh.scale.setScalar(size);
    s.mesh.material.opacity = 0.75;
    s.mesh.material.color.setHex(color);
    s.vel.copy(vel);
    s.life = life;
    s.max = life;
    s.growth = growth;
  }

  private spawnFlame(pos: THREE.Vector3, vel: THREE.Vector3, size: number, life: number) {
    const s = this.flames[this.flameIndex];
    this.flameIndex = (this.flameIndex + 1) % this.flames.length;
    s.mesh.visible = true;
    s.mesh.position.copy(pos);
    s.mesh.scale.setScalar(size);
    s.mesh.material.opacity = 1;
    s.mesh.material.color.setHex(Math.random() < 0.5 ? 0xff8822 : 0xffcc44);
    s.vel.copy(vel);
    s.life = life;
    s.max = life;
  }

  private spawnExpSpark(pos: THREE.Vector3, vel: THREE.Vector3, size: number, life: number, color: number) {
    const s = this.expSparks[this.expSparkIndex];
    this.expSparkIndex = (this.expSparkIndex + 1) % this.expSparks.length;
    s.mesh.visible = true;
    s.mesh.position.copy(pos);
    s.mesh.scale.setScalar(size);
    s.mesh.material.opacity = 1;
    s.mesh.material.color.setHex(color);
    s.vel.copy(vel);
    s.life = life;
    s.max = life;
  }

  private ejectShell(pos: THREE.Vector3, dir: THREE.Vector3) {
    const s = this.shells[this.shellIndex];
    this.shellIndex = (this.shellIndex + 1) % this.shells.length;
    s.mesh.visible = true;
    s.mesh.position.copy(pos);
    s.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    s.vel.set(dir.x * 1.5 + (Math.random() - 0.5) * 1.6, 2.4 + Math.random() * 1.6, dir.z * 1.5 + (Math.random() - 0.5) * 1.6);
    s.rot.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
    s.life = 2.8;
  }

  private spawnFootprint(x: number, z: number, y: number, yaw: number, side: number) {
    const f = this.footprints[this.footIndex];
    this.footIndex = (this.footIndex + 1) % this.footprints.length;
    f.position.set(x, y + 0.012, z);
    f.rotation.z = -yaw + (side > 0 ? 0 : Math.PI);
    f.visible = true;
  }

  private spawnCoin(x: number, z: number, y = 0) {
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.05, 20),
      new THREE.MeshStandardMaterial({
        map: this.arena.textures.coin,
        emissive: 0x664400,
        emissiveIntensity: 0.4,
        metalness: 0.72,
        roughness: 0.28,
      })
    );
    m.rotation.x = Math.PI / 2;
    m.castShadow = true;
    m.position.set(x, y + 0.45, z);
    this.scene.add(m);
    this.coinPickups.push({ mesh: m, baseY: y + 0.45, bobT: Math.random() * Math.PI * 2, value: 1 });
  }

  private updateCoins(dt: number) {
    for (let i = this.coinPickups.length - 1; i >= 0; i--) {
      const c = this.coinPickups[i];
      c.bobT += dt * 3;
      c.mesh.position.y = c.baseY + Math.sin(c.bobT) * 0.15;
      c.mesh.rotation.z += dt * 2.5;
      const dx = c.mesh.position.x - this.player.pos.x;
      const dz = c.mesh.position.z - this.player.pos.z;
      const dy = c.mesh.position.y - (this.player.pos.y + 1);
      const magnet = this.menuPurchases.coin_magnet ? 3 : 1.1;
      if (dx * dx + dz * dz < magnet * magnet && Math.abs(dy) < 1.5) {
        this.player.coins += c.value;
        this.audio.sfxCoin();
        this.cb.onToast(`+${c.value} 💰`);
        this.cb.onCoinsChange(this.player.coins);
        this.scene.remove(c.mesh);
        c.mesh.geometry.dispose();
        (c.mesh.material as THREE.Material).dispose();
        this.coinPickups.splice(i, 1);
      }
    }
  }

  private createPickup(type: PickupItem['type'], level: string | number, x: number, z: number, y = 0) {
    const group = new THREE.Group();
    if (type === 'health') {
      const lv = Number(level) || 1;
      const s = 0.18 + lv * 0.04;
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(s * 1.4, s * 0.8, s * 1.4),
        new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.4, metalness: 0.05 })
      );
      body.castShadow = true;
      group.add(body);
      const cMat = new THREE.MeshBasicMaterial({ color: 0xff2222 });
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(s * 0.9, s * 0.05, s * 0.28), cMat);
      c1.position.y = s * 0.42;
      group.add(c1);
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(s * 0.28, s * 0.05, s * 0.9), cMat);
      c2.position.y = s * 0.42;
      group.add(c2);
      const c3 = new THREE.Mesh(new THREE.BoxGeometry(s * 0.28, s * 0.55, s * 0.02), cMat);
      c3.position.set(0, 0, s * 0.71);
      group.add(c3);
      const c4 = new THREE.Mesh(new THREE.BoxGeometry(s * 0.9, s * 0.18, s * 0.02), cMat);
      c4.position.set(0, 0, s * 0.71);
      group.add(c4);
    } else if (type === 'armor') {
      const lv = Number(level) || 1;
      const s = 0.22 + lv * 0.04;
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(s * 1.6, s * 1.0, s * 0.7),
        new THREE.MeshStandardMaterial({ color: 0x1a3d6e, roughness: 0.55, metalness: 0.25 })
      );
      body.castShadow = true;
      group.add(body);
      const shMat = new THREE.MeshStandardMaterial({ color: 0x2a5a9c, roughness: 0.5, metalness: 0.3 });
      const shL = new THREE.Mesh(new THREE.BoxGeometry(s * 0.4, s * 0.35, s * 0.6), shMat);
      shL.position.set(-s * 0.95, s * 0.3, 0);
      group.add(shL);
      const shR = shL.clone();
      shR.position.x = s * 0.95;
      group.add(shR);
    } else if (type === 'weapon') {
      const src = this.assets.waveWeapons[String(level)];
      const mini = src ? src.clone(true) : new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.6));
      mini.scale.setScalar(1.35);
      mini.rotation.x = 0.3;
      mini.rotation.z = 0.2;
      group.add(mini);
    } else if (type === 'ammo') {
      const crate = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.28, 0.30),
        new THREE.MeshStandardMaterial({ color: 0x2f3c2e, roughness: 0.62, metalness: 0.22 })
      );
      crate.castShadow = true;
      group.add(crate);
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.50, 0.05, 0.32),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      );
      stripe.position.y = 0.05;
      group.add(stripe);
      const tipMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, metalness: 0.85 });
      for (let b = -1; b <= 1; b++) {
        const bullet = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.11, 8), tipMat);
        bullet.position.set(b * 0.085, 0.16, 0);
        group.add(bullet);
      }
    } else {
      const gMesh = this.makeGrenadeMesh(String(level) as GrenadeType);
      group.add(gMesh);
    }

    const baseY = y + 0.55;
    group.position.set(x, baseY, z);
    group.rotation.y = Math.random() * Math.PI * 2;
    this.scene.add(group);

    const ringColor =
      type === 'health'
        ? 0xff4444
        : type === 'armor'
          ? 0x66b3ff
          : type === 'ammo'
            ? 0x38bdf8
            : type === 'weapon'
              ? 0xffdd66
              : GRENADE_INFO[level as GrenadeType]?.color ?? 0xffaa44;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.78, 24),
      new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, y + 0.02, z);
    this.scene.add(ring);

    this.pickups.push({ type, level, picked: false, group, ring, baseY, bobT: Math.random() * Math.PI * 2 });
  }

  private disposePickup(p: PickupItem) {
    if (p.picked) return;
    p.picked = true;
    this.scene.remove(p.group);
    this.scene.remove(p.ring);
    p.ring.geometry.dispose();
    (p.ring.material as THREE.Material).dispose();
  }

  private findPickupPos(): { x: number; z: number } | null {
    for (let i = 0; i < 100; i++) {
      const x = (Math.random() - 0.5) * 70;
      const z = (Math.random() - 0.5) * 70;
      if (this.insideAnyCollider(x, z, 1.5)) continue;
      if (x > HOLE.minX - 1 && x < HOLE.maxX + 1 && z > HOLE.minZ - 1 && z < HOLE.maxZ + 1) continue;
      let close = false;
      for (const p of this.pickups) {
        if (Math.hypot(p.group.position.x - x, p.group.position.z - z) < 3) {
          close = true;
          break;
        }
      }
      if (close) continue;
      for (const cp of this.coinPickups) {
        if (Math.hypot(cp.mesh.position.x - x, cp.mesh.position.z - z) < 2) {
          close = true;
          break;
        }
      }
      if (close) continue;
      return { x, z };
    }
    return null;
  }

  private spawnPickups() {
    const configs: Array<{ type: PickupItem['type']; level: string | number }> = [
      { type: 'health', level: 1 },
      { type: 'health', level: 1 },
      { type: 'health', level: 2 },
      { type: 'health', level: 3 },
      { type: 'armor', level: 1 },
      { type: 'armor', level: 2 },
      { type: 'ammo', level: 1 },
      { type: 'ammo', level: 1 },
      { type: 'ammo', level: 1 },
      { type: 'ammo', level: 1 },
      { type: 'weapon', level: 'glock' },
      { type: 'weapon', level: 'p228' },
      { type: 'weapon', level: 'fiveseven' },
      { type: 'weapon', level: 'ump' },
      { type: 'weapon', level: 'p90' },
      { type: 'weapon', level: 'm3' },
      { type: 'weapon', level: 'scout' },
      { type: 'weapon', level: 'negev' },
      { type: 'weapon', level: 'famas' },
      { type: 'weapon', level: 'galil' },
      { type: 'weapon', level: 'deagle' },
      { type: 'weapon', level: 'm4' },
      { type: 'weapon', level: 'aug' },
      { type: 'weapon', level: 'sg552' },
      { type: 'weapon', level: 'shotgun' },
      { type: 'weapon', level: 'sniper' },
      { type: 'weapon', level: 'g3sg1' },
      { type: 'grenade', level: 'he' },
      { type: 'grenade', level: 'he' },
      { type: 'grenade', level: 'flash' },
      { type: 'grenade', level: 'smoke' },
      { type: 'grenade', level: 'molotov' },
    ];
    for (const c of configs) {
      const p = this.findPickupPos();
      if (p) this.createPickup(c.type, c.level, p.x, p.z, 0);
    }
    for (let i = 0; i < 15; i++) {
      const p = this.findPickupPos();
      if (p) this.spawnCoin(p.x, p.z, 0);
    }
  }

  private updatePickups(dt: number) {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.bobT += dt * 2.0;
      p.group.position.y = p.baseY + Math.sin(p.bobT) * 0.13;
      p.group.rotation.y += dt * 1.4;
      (p.ring.material as THREE.MeshBasicMaterial).opacity = 0.25 + Math.sin(p.bobT * 0.8) * 0.12;

      const dx = p.group.position.x - this.player.pos.x;
      const dz = p.group.position.z - this.player.pos.z;
      const dy = p.group.position.y - (this.player.pos.y + 1);
      if (dx * dx + dz * dz < 1.3 * 1.3 && Math.abs(dy) < 1.5) {
        let applied = false;
        if (p.type === 'health') {
          if (this.player.health >= this.player.maxHealth) {
            if (this.player.medkits < MAX_MEDKITS) {
              this.player.medkits++;
              this.cb.onToast(`💊 Аптечка в запасе (${this.player.medkits}/${MAX_MEDKITS})`);
              this.audio.sfxPickup();
              applied = true;
            }
          } else {
            const lv = Number(p.level) || 1;
            const pct = lv === 1 ? 0.3 : lv === 2 ? 0.5 : 1.0;
            const heal = Math.round(this.player.maxHealth * pct);
            this.player.health = Math.min(this.player.maxHealth, this.player.health + heal);
            this.cb.onToast(`+${heal} HP`);
            this.audio.sfxPickup();
            applied = true;
          }
        } else if (p.type === 'armor') {
          if (this.player.armor < this.player.maxArmor) {
            const lv = Number(p.level) || 1;
            const add = lv === 1 ? 30 : lv === 2 ? 50 : 100;
            this.player.armor = Math.min(this.player.maxArmor, this.player.armor + add);
            this.cb.onToast(`+${add} ARMOR`);
            this.audio.sfxPickup();
            applied = true;
          }
        } else if (p.type === 'ammo') {
          this.weapons.forEach((w) => {
            w.ammo = w.mag;
          });
          this.wState.reloading = false;
          this.player.grenades.he = Math.min(5, (this.player.grenades.he || 0) + 1);
          this.cb.onToast('📦 БОЕПРИПАСЫ ПОПОЛНЕНЫ (+1 HE)');
          this.audio.sfxAmmo();
          applied = true;
        } else if (p.type === 'weapon') {
          const idx = this.weapons.findIndex((x) => x.key === p.level);
          if (idx >= 0) {
            const w = this.weapons[idx];
            w.ammo = w.mag;
            this.switchWeapon(idx);
            this.cb.onToast(`ПОДОБРАН ${w.name}`);
            this.audio.sfxPickup();
            applied = true;
          }
        } else if (p.type === 'grenade') {
          const gt = p.level as GrenadeType;
          this.player.grenades[gt] = (this.player.grenades[gt] || 0) + 2;
          this.cb.onToast(`${GRENADE_INFO[gt].name} ×2`);
          this.audio.sfxPickup();
          applied = true;
        }
        if (applied) {
          this.disposePickup(p);
          this.pickups.splice(i, 1);
        }
      }
    }
  }

  private useMedkit() {
    if (this.game.state !== 'playing' || this.paused) return;
    if (this.player.medkits <= 0) {
      this.audio.sfxEmpty();
      this.cb.onToast('Нет аптечек в запасе');
      return;
    }
    if (this.player.health >= this.player.maxHealth) {
      this.cb.onToast('Уже полное HP');
      return;
    }
    this.player.medkits--;
    const heal = Math.round(this.player.maxHealth * 0.5);
    this.player.health = Math.min(this.player.maxHealth, this.player.health + heal);
    this.cb.onToast(`💊 +${heal} HP (осталось ${this.player.medkits})`);
    this.audio.sfxHeal();
  }

  private makeGrenadeMesh(type: GrenadeType): THREE.Group {
    return buildRealisticGrenadeMesh(type, type === 'molotov' ? 1.85 : 2.15).group;
  }

  private cycleGrenade() {
    const i = GRENADE_TYPES.indexOf(this.player.currentGrenade);
    this.player.currentGrenade = GRENADE_TYPES[(i + 1) % GRENADE_TYPES.length];
    this.audio.sfxBeep(800, 0.04, 0.05, 'square');
  }

  private throwGrenade() {
    if (this.game.state !== 'playing' || this.paused || this.grenadeThrow.active) return;
    const t = this.player.currentGrenade;
    if ((this.player.grenades[t] || 0) <= 0) {
      this.audio.sfxEmpty();
      return;
    }
    this.wState.reloading = false;
    this.wState.zoom = false;
    this.inspectTimer = 0;
    this.grenadeThrow = {
      active: true,
      type: t,
      timer: 0,
      dur: 0.64,
      released: false,
    };
    this.audio.sfxGrenadePin(t === 'molotov');
  }

  private spawnGrenadeProjectile(t: GrenadeType) {
    if ((this.player.grenades[t] || 0) <= 0) return;
    this.player.grenades[t]--;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const startPos = this.camera.position
      .clone()
      .add(dir.clone().multiplyScalar(0.62))
      .add(right.multiplyScalar(0.14));
    startPos.y -= 0.1;
    const vel = dir
      .clone()
      .multiplyScalar(20.5)
      .add(new THREE.Vector3(this.player.vel.x * 0.35, 3.8, this.player.vel.z * 0.35));
    const info = GRENADE_INFO[t];
    const g = this.makeGrenadeMesh(t);
    g.position.copy(startPos);
    this.scene.add(g);
    this.grenadeProjectiles.push({
      mesh: g,
      pos: startPos.clone(),
      vel: vel.clone(),
      type: t,
      fuse: info.fuse > 0 ? info.fuse : 999,
      bounces: 0,
      alive: true,
      trailT: 0,
    });
    this.audio.sfxKnifeSwing(false);
  }

  private flashLight(pos: THREE.Vector3, color: number, intensity: number, range: number, dur: number) {
    if (!this.explosionLight) {
      this.explosionLight = new THREE.PointLight(0xffffff, 0, 20, 2);
      this.scene.add(this.explosionLight);
    }
    this.explosionLight.color.setHex(color);
    this.explosionLight.intensity = intensity;
    this.explosionLight.distance = range;
    this.explosionLight.position.copy(pos);
    this.explosionLightTimer = dur;
  }

  private explodeGrenade(g: GrenadeProjectile) {
    if (!g.alive) return;
    g.alive = false;
    const pos = g.pos.clone();
    const t = g.type;
    if (t === 'he') {
      this.flashLight(pos, 0xffaa22, 45, 18, 0.35);
      for (let i = 0; i < 50; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.random() * Math.PI - Math.PI / 2;
        const speed = 8 + Math.random() * 22;
        this.spawnExpSpark(
          pos.clone(),
          new THREE.Vector3(Math.cos(theta) * Math.cos(phi) * speed, Math.sin(phi) * speed + 5, Math.sin(theta) * Math.cos(phi) * speed),
          0.5 + Math.random() * 0.5,
          0.5 + Math.random() * 0.5,
          Math.random() < 0.4 ? 0xffffff : Math.random() < 0.5 ? 0xffdd66 : 0xff8822
        );
      }
      for (let i = 0; i < 30; i++) {
        const theta = Math.random() * Math.PI * 2;
        const r = Math.random() * 2;
        this.spawnSmoke(
          pos.clone().add(new THREE.Vector3(Math.cos(theta) * r, Math.random() * 2, Math.sin(theta) * r)),
          new THREE.Vector3((Math.random() - 0.5) * 2, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 2),
          1.5 + Math.random() * 1.2,
          0.8 + Math.random() * 0.6,
          Math.random() < 0.5 ? 0xff8822 : Math.random() < 0.5 ? 0xff5533 : 0x333333,
          0.6
        );
      }
      for (let i = 0; i < 25; i++) {
        const theta = Math.random() * Math.PI * 2;
        this.spawnFlame(
          pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 0.2 + Math.random() * 0.8, (Math.random() - 0.5) * 1.5)),
          new THREE.Vector3(Math.cos(theta) * 2, 1 + Math.random() * 2, Math.sin(theta) * 2),
          1.2 + Math.random() * 0.8,
          0.6 + Math.random() * 0.4
        );
      }
      // Blast scorch decal & shockwave dust ring
      const groundY = this.getFloorY(pos.x, pos.z, pos.y + 0.5, pos.y > -0.3);
      if (groundY > -8 && Math.abs(pos.y - groundY) < 2.2) {
        this.spawnDecal(new THREE.Vector3(pos.x, groundY + 0.02, pos.z), new THREE.Vector3(0, 1, 0), 2.8);
      }
      this.audio.sfxBigBoom();
      const R = 7;
      const DMG = 130;
      for (const en of this.enemies) {
        if (en.dead) continue;
        const d = pos.distanceTo(en.group.position);
        if (d < R) {
          en.lastHitDir.copy(en.group.position).sub(pos).setY(0.25).normalize();
          const dmg = DMG * (1 - d / R);
          const killed = this.damageEnemy(en, dmg, 'head', true); // HE bypasses shield like CS grenade
          if (killed) this.cb.onHitMarker({ kill: true, headshot: false });
        }
      }
      for (const b of this.bots) {
        if (b.team !== 'red' || b.dead) continue;
        const d = pos.distanceTo(b.group.position);
        if (d < R) {
          b.lastHitDir.copy(b.group.position).sub(pos).setY(0.25).normalize();
          this.damageBot(b, DMG * (1 - d / R));
        }
      }
      const pd = pos.distanceTo(this.player.pos);
      if (pd < 22) {
        this.camShake = Math.min(0.65, this.camShake + (1 - pd / 22) * 0.55);
      }
      if (pd < R) this.hurtPlayer(DMG * (1 - pd / R) * 0.6);
    } else if (t === 'flash') {
      this.flashLight(pos, 0xffffff, 80, 26, 0.55);
      for (let i = 0; i < 40; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.random() * Math.PI - Math.PI / 2;
        const speed = 6 + Math.random() * 18;
        this.spawnExpSpark(
          pos.clone(),
          new THREE.Vector3(Math.cos(theta) * Math.cos(phi) * speed, Math.sin(phi) * speed + 3, Math.sin(theta) * Math.cos(phi) * speed),
          0.35 + Math.random() * 0.3,
          0.5 + Math.random() * 0.4,
          0xffffff
        );
      }
      this.audio.sfxBeep(1600, 0.35, 0.35, 'sawtooth');
      window.setTimeout(() => this.audio.sfxBeep(2000, 0.3, 0.3, 'sine'), 80);
      const toPlayer = this.player.pos.clone().sub(pos);
      toPlayer.y = 0;
      const dist = toPlayer.length();
      if (dist < 16) {
        const dir = toPlayer.clone().normalize();
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
        fwd.y = 0;
        fwd.normalize();
        const dot = dir.dot(fwd);
        if (dot > 0.4 && this.hasLOS(pos, this.camera.position)) {
          this.player.flashBlind = Math.min(3.2, (1 - dist / 16) * dot * 3);
          this.audio.sfxBeep(2000, 0.5, 0.4, 'sine');
        }
      }
      for (const en of this.enemies) {
        if (en.dead) continue;
        const d = Math.hypot(en.group.position.x - pos.x, en.group.position.z - pos.z);
        if (d < 16 && this.hasLOS(pos, en.group.position)) en.flashTimer = 3.5;
      }
    } else if (t === 'smoke') {
      this.smokeZones.push({ pos: pos.clone(), radius: 5.5, life: 11.5 });
      for (let i = 0; i < 44; i++) {
        window.setTimeout(() => {
          if (this.disposed) return;
          const a = Math.random() * Math.PI * 2;
          const r = Math.random() * 4.4;
          const shade = Math.random() < 0.5 ? 0xd2d6dc : 0xb4bbc4;
          this.spawnSmoke(
            new THREE.Vector3(pos.x + Math.cos(a) * r, pos.y + 0.35 + Math.random() * 2.3, pos.z + Math.sin(a) * r),
            new THREE.Vector3((Math.random() - 0.5) * 0.45, 0.25 + Math.random() * 0.35, (Math.random() - 0.5) * 0.45),
            2.9 + Math.random() * 1.3,
            9.5 + Math.random() * 3.5,
            shade,
            0.28
          );
        }, i * 45);
      }
      this.audio.sfxBeep(280, 0.6, 0.18, 'square');
    } else {
      this.flashLight(pos, 0xff7722, 30, 15, 0.6);
      this.audio.sfxGrenadeBounce(pos, 15, true);
      for (let i = 0; i < 24; i++) {
        const theta = Math.random() * Math.PI * 2;
        this.spawnFlame(
          pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.2, Math.random() * 0.6, (Math.random() - 0.5) * 2.2)),
          new THREE.Vector3(Math.cos(theta) * 1.5, 1.5 + Math.random() * 2, Math.sin(theta) * 1.5),
          1.2 + Math.random() * 0.8,
          0.8 + Math.random() * 0.5
        );
      }
      this.fireZones.push({ pos: pos.clone(), radius: 5, life: 9, tick: 0 });
      this.audio.sfxBeep(120, 0.7, 0.3, 'sawtooth');
      window.setTimeout(() => this.audio.sfxBeep(80, 0.6, 0.25, 'sine'), 50);
    }
  }

  private updateGrenades(dt: number) {
    if (this.explosionLightTimer > 0) {
      this.explosionLightTimer -= dt;
      if (this.explosionLight) this.explosionLight.intensity *= Math.pow(0.05, dt);
      if (this.explosionLightTimer <= 0 && this.explosionLight) this.explosionLight.intensity = 0;
    }
    for (let i = this.smokeZones.length - 1; i >= 0; i--) {
      this.smokeZones[i].life -= dt;
      if (this.smokeZones[i].life <= 0) this.smokeZones.splice(i, 1);
    }
    for (let i = this.grenadeProjectiles.length - 1; i >= 0; i--) {
      const g = this.grenadeProjectiles[i];
      if (!g.alive) {
        this.scene.remove(g.mesh);
        this.grenadeProjectiles.splice(i, 1);
        continue;
      }
      g.fuse -= dt;
      g.vel.y -= 22 * dt;
      const np = g.pos.clone().addScaledVector(g.vel, dt);
      const fy = this.getFloorY(np.x, np.z, g.pos.y, g.pos.y > -0.3);
      g.trailT -= dt;
      if (g.trailT <= 0) {
        if (g.type === 'molotov') {
          g.trailT = 0.03;
          this.spawnFlame(
            g.pos.clone(),
            new THREE.Vector3((Math.random() - 0.5) * 1, Math.random() * 0.5, (Math.random() - 0.5) * 1),
            0.5,
            0.4
          );
        } else {
          g.trailT = 0.045;
          this.spawnSmoke(g.pos.clone(), new THREE.Vector3(0, 0.25, 0), 0.14, 0.26, 0xcfd4dc, 0.15);
        }
      }

      if (np.y < fy + 0.15) {
        np.y = fy + 0.15;
        const speed = g.vel.length();
        const wasMoving = Math.abs(g.vel.y) > 1.2;
        g.vel.y = -g.vel.y * 0.42;
        g.vel.x *= 0.72;
        g.vel.z *= 0.72;
        if (Math.abs(g.vel.y) < 0.65) g.vel.y = 0;
        g.bounces++;
        if (wasMoving) {
          this.audio.sfxGrenadeBounce(np, speed, g.type === 'molotov');
          for (let k = 0; k < 5; k++) {
            this.spawnSmoke(
              g.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.1, (Math.random() - 0.5) * 0.3)),
              new THREE.Vector3((Math.random() - 0.5) * 1, 0.5 + Math.random(), (Math.random() - 0.5) * 1),
              0.2,
              0.3,
              0xbbbbbb,
              0.2
            );
          }
        }
        if (g.type === 'molotov' && g.bounces >= 1) {
          g.pos.copy(np);
          this.explodeGrenade(g);
          continue;
        }
      }

      // Surface-normal AABB bounce against arena walls & crates
      const rPad = 0.15;
      let hitWall = false;
      for (const c of this.arena.colliders) {
        if (np.x > c.minX - rPad && np.x < c.maxX + rPad && np.z > c.minZ - rPad && np.z < c.maxZ + rPad && np.y > c.minY && np.y < c.maxY) {
          const oxL = np.x - (c.minX - rPad);
          const oxR = c.maxX + rPad - np.x;
          const ozL = np.z - (c.minZ - rPad);
          const ozR = c.maxZ + rPad - np.z;
          const oyB = np.y - c.minY;
          const oyT = c.maxY - np.y;
          const minPen = Math.min(oxL, oxR, ozL, ozR, oyB, oyT);
          const spd = g.vel.length();
          if (minPen === oxL) {
            np.x = c.minX - rPad - 0.01;
            g.vel.x = -Math.abs(g.vel.x) * 0.48;
          } else if (minPen === oxR) {
            np.x = c.maxX + rPad + 0.01;
            g.vel.x = Math.abs(g.vel.x) * 0.48;
          } else if (minPen === ozL) {
            np.z = c.minZ - rPad - 0.01;
            g.vel.z = -Math.abs(g.vel.z) * 0.48;
          } else if (minPen === ozR) {
            np.z = c.maxZ + rPad + 0.01;
            g.vel.z = Math.abs(g.vel.z) * 0.48;
          } else if (minPen === oyT) {
            np.y = c.maxY + 0.02;
            g.vel.y = Math.abs(g.vel.y) * 0.42;
          } else {
            np.y = c.minY - 0.02;
            g.vel.y = -Math.abs(g.vel.y) * 0.42;
          }
          hitWall = true;
          this.audio.sfxGrenadeBounce(np, spd, g.type === 'molotov');
          break;
        }
      }
      g.pos.copy(np);
      if (hitWall && g.type === 'molotov') {
        this.explodeGrenade(g);
        continue;
      }

      g.mesh.position.copy(g.pos);
      const spinScale = Math.min(1.4, g.vel.length() * 0.12);
      g.mesh.rotation.x += dt * 11 * spinScale;
      g.mesh.rotation.z += dt * 8 * spinScale;
      g.mesh.rotation.y += dt * 5 * spinScale;
      if (g.fuse <= 0) this.explodeGrenade(g);
    }

    for (let i = this.fireZones.length - 1; i >= 0; i--) {
      const fz = this.fireZones[i];
      fz.life -= dt;
      fz.tick -= dt;
      if (fz.life <= 0) {
        this.fireZones.splice(i, 1);
        continue;
      }
      if (fz.tick <= 0) {
        fz.tick = 0.4;
        for (const en of this.enemies) {
          if (en.dead) continue;
          const d = Math.hypot(en.group.position.x - fz.pos.x, en.group.position.z - fz.pos.z);
          if (d < fz.radius) this.damageEnemy(en, 22, 'body');
        }
        for (const b of this.bots) {
          if (b.team !== 'red' || b.dead) continue;
          const d = Math.hypot(b.group.position.x - fz.pos.x, b.group.position.z - fz.pos.z);
          if (d < fz.radius) this.damageBot(b, 15);
        }
        const pd = Math.hypot(this.player.pos.x - fz.pos.x, this.player.pos.z - fz.pos.z);
        if (pd < fz.radius) this.hurtPlayer(9);
      }
      if (Math.random() < 0.85) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * fz.radius;
        const fp = new THREE.Vector3(fz.pos.x + Math.cos(a) * r, fz.pos.y + 0.2 + Math.random() * 0.5, fz.pos.z + Math.sin(a) * r);
        this.spawnFlame(
          fp,
          new THREE.Vector3((Math.random() - 0.5) * 0.8, 1.5 + Math.random() * 0.8, (Math.random() - 0.5) * 0.8),
          0.9 + Math.random() * 0.5,
          0.7 + Math.random() * 0.4
        );
      }
    }
  }

  private addHitboxes(meshes: THREE.Object3D[]) {
    for (const m of meshes) {
      if (!this.raycastTargets.includes(m)) this.raycastTargets.push(m);
    }
  }

  private removeHitboxes(meshes: THREE.Object3D[]) {
    for (const m of meshes) {
      const i = this.raycastTargets.indexOf(m);
      if (i >= 0) this.raycastTargets.splice(i, 1);
    }
  }

  private findBotSpawnPos(team: 'blue' | 'red'): THREE.Vector3 {
    const isBlue = team === 'blue';
    for (let i = 0; i < 80; i++) {
      const x = (Math.random() - 0.5) * 72;
      const z = (Math.random() - 0.5) * 72;
      if (this.insideAnyCollider(x, z, 1.2)) continue;
      if (x > HOLE.minX - 2 && x < HOLE.maxX + 2 && z > HOLE.minZ - 2 && z < HOLE.maxZ + 2) continue;
      const d = Math.hypot(x - this.player.pos.x, z - this.player.pos.z);
      if (isBlue && d > 22) continue;
      if (!isBlue && d < 22) continue;
      return new THREE.Vector3(x, 0, z);
    }
    return new THREE.Vector3((Math.random() - 0.5) * 60, 0, (Math.random() - 0.5) * 60);
  }

  private spawnBot(team: 'blue' | 'red', botClass: BotClass, x: number, z: number) {
    const C = BOT_CLASSES[botClass];
    const bot: BotActor = {
      team,
      isBlue: team === 'blue',
      botClass,
      dead: false,
      respawnTimer: 0,
      maxHealth: C.hp,
      health: C.hp,
      speed: C.speed + Math.random() * 0.6,
      fireRate: C.fireRate + Math.random() * 0.15,
      accuracy: C.accuracy,
      damage: C.damage,
      preferRange: C.preferRange + Math.random() * 3,
      medicHealCooldown: 3,
      group: new THREE.Group(),
      actor: null as unknown as WaveSoldierActor,
      target: null,
      targetIsPlayer: false,
      targetTimer: 0,
      strafeDir: Math.random() < 0.5 ? 1 : -1,
      strafeTimer: 0,
      fireCooldown: 0.4 + Math.random(),
      hitFlash: 0,
      muzzleT: 0,
      kick: 0,
      vx: 0,
      vz: 0,
      lastHitDir: new THREE.Vector3(0, 0, -1),
    };

    const actor = createWaveSoldierActor(botClass, this.assets, { key: 'bot', value: bot }, this.bots.length);
    bot.actor = actor;
    bot.group.add(actor.root);
    bot.group.position.set(x, 0, z);
    this.scene.add(bot.group);
    if (!bot.isBlue) this.addHitboxes(actor.hitMeshes);
    this.bots.push(bot);
  }

  private spawnInitialBots() {
    const classes: BotClass[] = ['assault', 'medic'];
    for (const cls of classes) {
      const p = this.findBotSpawnPos('blue');
      this.spawnBot('blue', cls, p.x, p.z);
    }
    for (let i = 0; i < 3; i++) {
      const p = this.findBotSpawnPos('red');
      this.spawnBot('red', 'red_standard', p.x, p.z);
    }
  }

  private registerPlayerKill(isHead: boolean, label: string, color: string) {
    this.killStreak++;
    this.multiKillCount++;
    this.multiKillTimer = 4.6;

    if (isHead) {
      this.game.score += 50;
      this.addXP(50);
    }
    this.pushKillFeed(isHead ? `${label}  [ХЭДШОТ +50]` : label, isHead ? '#ffd700' : color);

    if (this.multiKillCount === 2) {
      this.game.score += 80;
      this.addXP(80);
      this.cb.onStreakAlert?.('ДВОЙНОЕ УБИЙСТВО!', '+80 ОЧКОВ', '#ffb340');
      this.audio.say('Double kill!', true);
    } else if (this.multiKillCount === 3) {
      this.game.score += 150;
      this.addXP(150);
      this.cb.onStreakAlert?.('ТРОЙНОЕ УБИЙСТВО!', '+150 ОЧКОВ', '#ff8822');
      this.audio.say('Triple kill!', true);
    } else if (this.multiKillCount === 4) {
      this.game.score += 250;
      this.addXP(250);
      this.cb.onStreakAlert?.('УЛЬТРА-СЕРИЯ ×4!', '+250 ОЧКОВ', '#ff4444');
      this.audio.say('Rampage!', true);
    } else if (this.multiKillCount >= 5) {
      this.game.score += 400;
      this.addXP(400);
      this.cb.onStreakAlert?.(`БУЙСТВО ×${this.multiKillCount}!`, '+400 ОЧКОВ', '#ff2255');
      this.audio.say('Unstoppable!', true);
    } else if (this.killStreak > 0 && this.killStreak % 5 === 0) {
      const bonusCoins = 2;
      this.player.coins += bonusCoins;
      this.cb.onCoinsChange(this.player.coins);
      this.cb.onStreakAlert?.(`СЕРИЯ ${this.killStreak} УБИЙСТВ!`, `+${bonusCoins} 💰 БОНУС`, '#ffd700');
      this.audio.say('Dominating!', true);
    } else if (isHead) {
      this.cb.onStreakAlert?.('ХЭДШОТ!', '+50 ОЧКОВ', '#ffd700');
      this.audio.say('Headshot!');
    }
  }

  private damageBot(b: BotActor, amount: number, byPlayer = false, isHead = false): boolean {
    if (b.dead) return false;
    b.health -= amount;
    b.hitFlash = 0.12;
    if (b.health <= 0) {
      b.dead = true;
      b.respawnTimer = 5 + Math.random() * 3;
      this.removeHitboxes(b.actor.hitMeshes);
      const v0 = this._v1.set(b.vx * 0.45, 0.6, b.vz * 0.45);
      const imp = this._hitVec.copy(b.lastHitDir).multiplyScalar(4.8);
      b.actor.startRagdoll(v0, imp);
      this.spawnDecal(new THREE.Vector3(b.group.position.x, 0.02, b.group.position.z), new THREE.Vector3(0, 1, 0), 0.9);
      if (b.isBlue) {
        this.pushKillFeed('СОЮЗНИК ПОГИБ', '#33aaff');
        this.audio.say(b.botClass === 'medic' ? 'Medic down!' : 'Man down!');
      } else {
        this.game.score += 75;
        this.addXP(75);
        if (byPlayer) {
          this.registerPlayerKill(isHead, 'ВРАЖЕСКИЙ БОТ  +75', '#ff4422');
        } else {
          this.pushKillFeed('ВРАЖЕСКИЙ БОТ УНИЧТОЖЕН  +75', '#ff4422');
        }
        if (isHead) this.audio.sfxHeadshot();
        else this.audio.sfxKill();
        const dropPos = b.group.position;
        if (Math.random() < 0.35) {
          this.createPickup('ammo', 1, dropPos.x, dropPos.z, dropPos.y < -0.5 ? BASEMENT.y : 0);
        }
        for (let i = 0; i < 2; i++) {
          const p = this.findPickupPos();
          if (p) this.spawnCoin(p.x, p.z, 0);
        }
      }
      return true;
    }
    return false;
  }

  private updateBots(dt: number) {
    const nowSec = performance.now() * 0.001;
    const safeDt = Math.max(0.001, dt);
    for (const b of this.bots) {
      if (b.dead) {
        b.actor.updateRagdoll(dt, this.ragGroundAt, this.ragCollide);
        b.respawnTimer -= dt;
        if (b.respawnTimer <= 0) {
          b.dead = false;
          b.health = b.maxHealth;
          b.vx = 0;
          b.vz = 0;
          b.actor.resetRagdoll();
          b.group.rotation.x = 0;
          const p = this.findBotSpawnPos(b.team);
          b.group.position.set(p.x, 0, p.z);
          if (!b.isBlue) this.addHitboxes(b.actor.hitMeshes);
          b.target = null;
          b.fireCooldown = 0.5;
        }
        continue;
      }

      if (b.hitFlash > 0) {
        b.hitFlash = Math.max(0, b.hitFlash - dt);
        b.actor.setHitFlash(b.hitFlash / 0.12);
      } else {
        b.actor.setHitFlash(0);
      }

      if (b.muzzleT > 0) {
        b.muzzleT -= dt;
        b.actor.setMuzzleFlash(b.muzzleT > 0, nowSec);
      }
      b.kick *= Math.pow(0.02, dt);

      if (b.isBlue && b.botClass === 'medic') {
        b.medicHealCooldown -= dt;
        if (b.medicHealCooldown <= 0) {
          const d = Math.hypot(b.group.position.x - this.player.pos.x, b.group.position.z - this.player.pos.z);
          if (d < 9 && this.player.health < this.player.maxHealth) {
            this.player.health = Math.min(this.player.maxHealth, this.player.health + 20);
            this.spawnSmoke(
              new THREE.Vector3(this.player.pos.x, this.player.pos.y + 0.5, this.player.pos.z),
              new THREE.Vector3(0, 0.5, 0),
              0.6,
              0.8,
              0x66ff99
            );
            this.audio.sfxBeep(1200, 0.12, 0.08, 'sine');
            b.medicHealCooldown = 3;
          }
        }
      }

      b.targetTimer -= dt;
      const invalid = !b.target || (!b.targetIsPlayer && b.target.dead) || (b.targetIsPlayer && this.player.dead);
      if (invalid || b.targetTimer <= 0) {
        const candidates: Array<{ ent: BotActor | EnemyActor | null; isPlayer: boolean }> = [];
        if (b.isBlue) {
          for (const other of this.bots) {
            if (other !== b && other.team === 'red' && !other.dead) candidates.push({ ent: other, isPlayer: false });
          }
          if (candidates.length === 0) {
            for (const e of this.enemies) {
              if (!e.dead) candidates.push({ ent: e, isPlayer: false });
            }
          }
        } else {
          if (!this.player.dead) candidates.push({ ent: null, isPlayer: true });
          for (const other of this.bots) {
            if (other.team === 'blue' && !other.dead) candidates.push({ ent: other, isPlayer: false });
          }
        }
        let best: { ent: BotActor | EnemyActor | null; isPlayer: boolean } | null = null;
        let bestD = Infinity;
        for (const c of candidates) {
          const p = c.isPlayer ? this.player.pos : c.ent!.group.position;
          const d = Math.hypot(p.x - b.group.position.x, p.z - b.group.position.z);
          if (d < bestD) {
            bestD = d;
            best = c;
          }
        }
        b.target = best ? best.ent : null;
        b.targetIsPlayer = best ? best.isPlayer : false;
        b.targetTimer = 1.2 + Math.random() * 0.8;
      }

      const pos = b.group.position;
      const prevX = pos.x;
      const prevZ = pos.z;

      if (b.target || b.targetIsPlayer) {
        const tPos = b.targetIsPlayer
          ? new THREE.Vector3(this.player.pos.x, this.player.pos.y + this.player.eye, this.player.pos.z)
          : new THREE.Vector3(b.target!.group.position.x, 1.2, b.target!.group.position.z);

        const dx = tPos.x - pos.x;
        const dz = tPos.z - pos.z;
        const dist = Math.hypot(dx, dz);

        const nx = dist > 0.01 ? dx / dist : 0;
        const nz = dist > 0.01 ? dz / dist : 0;
        let mvx = 0;
        let mvz = 0;
        b.strafeTimer -= dt;
        if (b.strafeTimer <= 0) {
          b.strafeTimer = 0.75 + Math.random() * 0.8;
          b.strafeDir *= -1;
        }
        if (dist > b.preferRange + 3) {
          mvx += nx;
          mvz += nz;
        } else if (dist < b.preferRange - 3) {
          mvx -= nx;
          mvz -= nz;
        } else {
          mvx += -nz * b.strafeDir * 0.62 + nx * 0.35;
          mvz += nx * b.strafeDir * 0.62 + nz * 0.35;
        }
        for (const o of this.bots) {
          if (o === b || o.dead) continue;
          const ox = pos.x - o.group.position.x;
          const oz = pos.z - o.group.position.z;
          const od = Math.hypot(ox, oz);
          if (od < 1.1 && od > 0.001) {
            mvx += (ox / od) * (1 - od / 1.1) * 2.2;
            mvz += (oz / od) * (1 - od / 1.1) * 2.2;
          }
        }
        const ml = Math.hypot(mvx, mvz);
        if (ml > 0.001) {
          const strafeScale = dist > b.preferRange - 3 && dist < b.preferRange + 3 ? 0.78 : 1;
          mvx = (mvx / ml) * b.speed * strafeScale;
          mvz = (mvz / ml) * b.speed * strafeScale;
          pos.x += mvx * dt;
          pos.z += mvz * dt;
          this.resolveCollisions(pos, 0.42);
          for (const d of this.arena.doors) d.collide(pos, 0.42);
          pos.x = Math.max(-40, Math.min(40, pos.x));
          pos.z = Math.max(-40, Math.min(40, pos.z));
        }

        // Face target smoothly (blending toward travel path when advancing or maneuvering)
        const aimRot = Math.atan2(dx, dz);
        const moved = Math.hypot(pos.x - prevX, pos.z - prevZ) > 0.004;
        const moveRot = moved ? Math.atan2(pos.x - prevX, pos.z - prevZ) : aimRot;
        const blendAmt = moved && dist > b.preferRange + 3.5 ? 0.5 : moved ? 0.2 : 0;
        const targetRot = aimRot + Math.atan2(Math.sin(moveRot - aimRot), Math.cos(moveRot - aimRot)) * blendAmt;
        let diff = targetRot - b.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        b.group.rotation.y += diff * Math.min(1, dt * 8);

        b.fireCooldown -= dt;
        if (b.fireCooldown <= 0 && dist < 42) {
          const eye = new THREE.Vector3(pos.x, 1.55, pos.z);
          if (this.hasLOS(eye, tPos)) {
            const acc = Math.max(0.15, b.accuracy - dist * 0.007);
            const hit = Math.random() < acc;
            let endPoint: THREE.Vector3;
            if (hit) {
              endPoint = tPos.clone();
              if (b.targetIsPlayer) this.hurtPlayer(b.damage);
              else if (b.target && !b.target.dead) {
                const hitDir = endPoint.clone().sub(eye).normalize();
                b.target.lastHitDir.copy(hitDir);
                if ('isBoss' in b.target) this.damageEnemy(b.target, b.damage, 'body');
                else this.damageBot(b.target, b.damage);
              }
            } else {
              endPoint = tPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 3));
            }
            this.pushTracer(eye.clone(), endPoint, b.isBlue ? 0x55aaff : 0xff5533);
            this.audio.sfxShot(0.09, 720, 70, eye.clone());
            b.muzzleT = 0.05;
            b.kick = 0.25;
            b.fireCooldown = b.fireRate * (0.8 + Math.random() * 0.5);
          } else {
            b.fireCooldown = 0.18;
          }
        }
      }

      b.vx = (pos.x - prevX) / safeDt;
      b.vz = (pos.z - prevZ) / safeDt;
      b.actor.updateMotion(dt, b.vx, b.vz, b.group.rotation.y, b.kick);
    }
  }

  private findEnemySpawnPos(): THREE.Vector3 {
    for (let i = 0; i < 80; i++) {
      const x = (Math.random() - 0.5) * 72;
      const z = (Math.random() - 0.5) * 72;
      if (Math.hypot(x - this.player.pos.x, z - this.player.pos.z) < 26) continue;
      if (this.insideAnyCollider(x, z, 1.5)) continue;
      if (x > HOLE.minX - 2 && x < HOLE.maxX + 2 && z > HOLE.minZ - 2 && z < HOLE.maxZ + 2) continue;
      return new THREE.Vector3(x, 0, z);
    }
    return new THREE.Vector3((Math.random() - 0.5) * 60, 0, (Math.random() - 0.5) * 60);
  }

  private pickEnemyType(wave: number): Exclude<EnemyType, 'boss'> {
    if (wave < 2) return 'normal';
    const r = Math.random();
    if (r < 0.35) return 'normal';
    if (r < 0.58) return 'runner';
    if (r < 0.75) return 'sniper';
    if (r < 0.9) return 'shielded';
    return 'normal';
  }

  private spawnEnemy(type: Exclude<EnemyType, 'boss'>, wave: number, isBoss = false) {
    const role: EnemyType = isBoss ? 'boss' : type;
    const T = isBoss
      ? { hp: 1400 + wave * 180, speed: 2.3, prefer: 9, fire: 0.42, accuracy: 0.55, damage: 13, scale: 2.1, shoots: true, contact: 0, contactRate: 0.9, headshotOnly: false }
      : ENEMY_TYPES[type];

    const en: EnemyActor = {
      type: role,
      isBoss,
      dead: false,
      deathT: 0,
      scaleF: T.scale,
      flashTimer: 0,
      maxHealth: T.hp + (isBoss ? 0 : wave * 10),
      health: T.hp + (isBoss ? 0 : wave * 10),
      speed: T.speed + Math.random() * 0.5,
      preferRange: T.prefer,
      fireRate: T.fire,
      accuracy: T.accuracy,
      damage: T.damage,
      shoots: T.shoots,
      contact: T.contact || 0,
      contactRate: T.contactRate || 0.9,
      contactCooldown: 0,
      headshotOnly: !!T.headshotOnly,
      strafeDir: Math.random() < 0.5 ? 1 : -1,
      strafeTimer: 0,
      hitFlash: 0,
      fireCooldown: 0.6 + Math.random(),
      targetIsPlayer: true,
      group: new THREE.Group(),
      actor: null as unknown as WaveSoldierActor,
      muzzleT: 0,
      kick: 0,
      vx: 0,
      vz: 0,
      lastHitDir: new THREE.Vector3(0, 0, -1),
    };

    const actor = createWaveSoldierActor(role, this.assets, { key: 'enemy', value: en }, this.enemies.length);
    en.actor = actor;
    en.group.add(actor.root);
    en.group.scale.setScalar(en.scaleF);
    en.group.position.copy(this.findEnemySpawnPos());
    this.scene.add(en.group);
    this.addHitboxes(actor.hitMeshes);
    this.enemies.push(en);
  }

  private damageEnemy(en: EnemyActor, amount: number, part: 'head' | 'body', byPlayer = false): boolean {
    if (en.dead) return false;
    if (en.headshotOnly && part !== 'head') return false;
    en.health -= amount;
    en.hitFlash = 0.12;
    if (en.health <= 0) {
      en.dead = true;
      en.deathT = 0;
      this.removeHitboxes(en.actor.hitMeshes);
      const isHead = part === 'head';
      if (isHead) this.audio.sfxHeadshot();
      else this.audio.sfxKill();
      const v0 = this._v1.set(en.vx * 0.45, 0.55, en.vz * 0.45);
      const imp = this._hitVec.copy(en.lastHitDir).multiplyScalar(en.isBoss ? 2.6 : 5.2);
      en.actor.startRagdoll(v0, imp);
      const pos = en.group.position.clone();
      this.spawnDecal(new THREE.Vector3(pos.x, 0.02, pos.z), new THREE.Vector3(0, 1, 0), 1.0);
      const pts = en.isBoss ? 1500 : en.type === 'runner' ? 60 : en.type === 'sniper' ? 150 : en.type === 'shielded' ? 180 : 100;
      this.game.score += pts;
      this.addXP(pts);
      const label = en.isBoss
        ? 'БОСС УНИЧТОЖЕН'
        : en.type === 'runner'
          ? 'БЕГУН УНИЧТОЖЕН'
          : en.type === 'sniper'
            ? 'СНАЙПЕР УНИЧТОЖЕН'
            : en.type === 'shielded'
              ? 'ЩИТОНОСЕЦ УНИЧТОЖЕН'
              : 'ВРАГ УНИЧТОЖЕН';
      if (byPlayer) {
        this.registerPlayerKill(isHead && !en.isBoss, label, en.isBoss ? '#ff3333' : '#ff8844');
      } else {
        this.pushKillFeed(label, en.isBoss ? '#ff3333' : '#ff8844');
      }
      if (en.isBoss) {
        this.cb.onMessage('БОСС УНИЧТОЖЕН!', 2, '#ff5555');
        this.audio.say('Boss eliminated.', true);
      }

      const dropY = pos.y < -0.5 ? BASEMENT.y : 0;
      const rand = Math.random();
      if (rand < 0.14) {
        const lvl = Math.random() < 0.6 ? 1 : Math.random() < 0.7 ? 2 : 3;
        this.createPickup('health', lvl, pos.x, pos.z, dropY);
      } else if (rand < 0.27) {
        const lvl = Math.random() < 0.7 ? 1 : 2;
        this.createPickup('armor', lvl, pos.x, pos.z, dropY);
      } else if (rand < 0.42) {
        this.createPickup('ammo', 1, pos.x, pos.z, dropY);
      } else if (rand < 0.52) {
        const gtype = GRENADE_TYPES[Math.floor(Math.random() * GRENADE_TYPES.length)];
        this.createPickup('grenade', gtype, pos.x, pos.z, dropY);
      } else if (rand < 0.78) {
        this.spawnCoin(pos.x, pos.z, dropY);
      }
      if (Math.random() < 0.08) {
        const wkeys = [
          'glock',
          'p228',
          'fiveseven',
          'deagle',
          'mp5',
          'ump',
          'p90',
          'm3',
          'shotgun',
          'famas',
          'galil',
          'm4',
          'aug',
          'sg552',
          'scout',
          'sniper',
          'g3sg1',
          'negev',
        ];
        const wk = wkeys[Math.floor(Math.random() * wkeys.length)];
        this.createPickup('weapon', wk, pos.x, pos.z, dropY);
      }
      if (en.isBoss) {
        this.createPickup('health', 3, pos.x + 1, pos.z, dropY);
        this.createPickup('armor', 2, pos.x - 1, pos.z, dropY);
        this.createPickup('ammo', 1, pos.x, pos.z + 1, dropY);
        for (let i = 0; i < 6; i++) {
          this.spawnCoin(pos.x + (Math.random() - 0.5) * 3, pos.z + (Math.random() - 0.5) * 3, dropY);
        }
      }
      return true;
    }
    return false;
  }

  private disposeEnemy(en: EnemyActor) {
    this.removeHitboxes(en.actor.hitMeshes);
    this.scene.remove(en.group);
    en.actor.dispose();
  }

  private updateEnemies(dt: number) {
    const nowSec = performance.now() * 0.001;
    const safeDt = Math.max(0.001, dt);
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const en = this.enemies[i];
      if (en.dead) {
        en.deathT += dt;
        en.actor.updateRagdoll(dt, this.ragGroundAt, this.ragCollide);
        if (en.deathT > 2.6) {
          this.disposeEnemy(en);
          this.enemies.splice(i, 1);
        }
        continue;
      }

      if (en.hitFlash > 0) {
        en.hitFlash = Math.max(0, en.hitFlash - dt);
        en.actor.setHitFlash(en.hitFlash / 0.12);
      } else {
        en.actor.setHitFlash(0);
      }

      if (en.muzzleT > 0) {
        en.muzzleT -= dt;
        en.actor.setMuzzleFlash(en.muzzleT > 0, nowSec);
      }
      en.kick *= Math.pow(0.02, dt);

      if (en.flashTimer > 0) {
        en.flashTimer -= dt;
        en.actor.updateMotion(dt, 0, 0, en.group.rotation.y, 0);
        en.actor.updateHealthBar(en.health, en.maxHealth, this.camera.quaternion, en.isBoss, en.isBoss || en.health < en.maxHealth);
        continue;
      }

      const pos = en.group.position;
      const prevX = pos.x;
      const prevZ = pos.z;

      let tx = this.player.pos.x;
      let tz = this.player.pos.z;
      let ty = this.player.pos.y + this.player.eye;
      let targetIsPlayer = true;
      let minD = Math.hypot(this.player.pos.x - pos.x, this.player.pos.z - pos.z);
      for (const b of this.bots) {
        if (b.team !== 'blue' || b.dead) continue;
        const bd = Math.hypot(b.group.position.x - pos.x, b.group.position.z - pos.z);
        if (bd < minD) {
          minD = bd;
          tx = b.group.position.x;
          tz = b.group.position.z;
          ty = 1.2;
          targetIsPlayer = false;
        }
      }
      en.targetIsPlayer = targetIsPlayer;

      const dx = tx - pos.x;
      const dz = tz - pos.z;
      const dist = Math.hypot(dx, dz);

      const nx = dist > 0.01 ? dx / dist : 0;
      const nz = dist > 0.01 ? dz / dist : 0;
      let mvx = 0;
      let mvz = 0;
      en.strafeTimer -= dt;
      if (en.strafeTimer <= 0) {
        en.strafeTimer = 0.8 + Math.random() * 0.9;
        en.strafeDir *= -1;
      }
      if (dist > en.preferRange + 1.5) {
        mvx += nx;
        mvz += nz;
      } else if (dist < en.preferRange - 2.5 && en.preferRange > 3) {
        mvx -= nx;
        mvz -= nz;
      } else {
        mvx += -nz * en.strafeDir * 0.62 + nx * 0.36;
        mvz += nx * en.strafeDir * 0.62 + nz * 0.36;
      }
      for (const o of this.enemies) {
        if (o === en || o.dead) continue;
        const ox = pos.x - o.group.position.x;
        const oz = pos.z - o.group.position.z;
        const od = Math.hypot(ox, oz);
        const md = (en.scaleF + o.scaleF) * 0.55;
        if (od < md && od > 0.001) {
          mvx += (ox / od) * (1 - od / md) * 2.2;
          mvz += (oz / od) * (1 - od / md) * 2.2;
        }
      }

      const ml = Math.hypot(mvx, mvz);
      if (ml > 0.001) {
        const strafeScale = dist > en.preferRange - 2.5 && dist < en.preferRange + 1.5 && en.preferRange > 3 ? 0.78 : 1;
        const sp = en.speed * (en.isBoss ? 0.85 : 1) * strafeScale;
        mvx = (mvx / ml) * sp;
        mvz = (mvz / ml) * sp;
        pos.x += mvx * dt;
        pos.z += mvz * dt;
        this.resolveCollisions(pos, 0.42 * en.scaleF);
        for (const d of this.arena.doors) d.collide(pos, 0.42 * en.scaleF);
        pos.x = Math.max(-40, Math.min(40, pos.x));
        pos.z = Math.max(-40, Math.min(40, pos.z));
      }

      const aimRot = Math.atan2(dx, dz);
      const moved = Math.hypot(pos.x - prevX, pos.z - prevZ) > 0.004;
      const moveRot = moved ? Math.atan2(pos.x - prevX, pos.z - prevZ) : aimRot;
      const blendAmt = moved && dist > en.preferRange + 3 ? 0.5 : moved ? 0.2 : 0;
      const targetRot = aimRot + Math.atan2(Math.sin(moveRot - aimRot), Math.cos(moveRot - aimRot)) * blendAmt;
      let diff = targetRot - en.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      en.group.rotation.y += diff * Math.min(1, dt * 7);

      if (en.contact > 0) {
        en.contactCooldown -= dt;
        if (en.contactCooldown <= 0 && targetIsPlayer && dist < 1.6) {
          this.hurtPlayer(en.contact);
          en.contactCooldown = en.contactRate;
        }
      }

      if (en.shoots) {
        en.fireCooldown -= dt;
        if (en.fireCooldown <= 0 && dist < 50) {
          const eye = new THREE.Vector3(pos.x, 1.62 * en.scaleF, pos.z);
          const target = new THREE.Vector3(tx, ty - 0.25, tz);
          if (this.hasLOS(eye, target)) {
            const acc = Math.max(0.08, en.accuracy - dist * 0.006);
            const hit = Math.random() < acc;
            let endPoint: THREE.Vector3;
            if (hit) {
              endPoint = target.clone();
              if (en.targetIsPlayer) this.hurtPlayer(en.damage);
              else {
                let victim: BotActor | null = null;
                let bestD = Infinity;
                for (const b of this.bots) {
                  if (b.team !== 'blue' || b.dead) continue;
                  const d = Math.hypot(b.group.position.x - tx, b.group.position.z - tz);
                  if (d < bestD) {
                    bestD = d;
                    victim = b;
                  }
                }
                if (victim) {
                  victim.lastHitDir.copy(endPoint).sub(eye).normalize();
                  this.damageBot(victim, en.damage);
                }
              }
            } else {
              endPoint = target.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.4, (Math.random() - 0.5) * 2.0, (Math.random() - 0.5) * 2.4));
            }
            this.pushTracer(eye.clone(), endPoint, en.isBoss ? 0xff5533 : 0xffcc44);
            this.audio.sfxShot(en.isBoss ? 0.16 : 0.1, 700, 70, eye.clone());
            this.spawnSmoke(eye.clone().add(new THREE.Vector3(0, 0.05, 0)), new THREE.Vector3(0, 0.4, 0), 0.35, 0.5, 0xcccccc);
            en.muzzleT = 0.05;
            en.kick = en.isBoss ? 0.3 : 0.25;
            en.fireCooldown = en.fireRate * (0.75 + Math.random() * 0.5);
          } else {
            en.fireCooldown = 0.25;
          }
        }
      }

      en.vx = (pos.x - prevX) / safeDt;
      en.vz = (pos.z - prevZ) / safeDt;
      en.actor.updateMotion(dt, en.vx, en.vz, en.group.rotation.y, en.kick);
      const showHpBar = dist < 44 && (en.isBoss || en.health < en.maxHealth);
      en.actor.updateHealthBar(en.health, en.maxHealth, this.camera.quaternion, en.isBoss, showHpBar);
    }
  }

  private pushKillFeed(text: string, color: string) {
    this.cb.onKillFeed({ id: this.killFeedSeq++, text, color });
  }

  private hurtPlayer(amount: number) {
    if (this.game.state !== 'playing') return;
    if (this.player.armor > 0) {
      const absorbed = Math.min(this.player.armor, amount * 0.6);
      this.player.armor -= absorbed;
      amount -= absorbed;
    }
    this.player.health -= amount;
    this.player.hurtFlash = 1;
    this.camShake = Math.min(0.45, this.camShake + Math.min(0.26, amount * 0.008));
    this.player.timeSinceHit = 0;
    this.audio.sfxHurt();
    if (this.player.health <= 0) {
      this.player.health = 0;
      this.player.dead = true;
      this.triggerGameOver();
    }
  }

  private triggerGameOver() {
    if (this.game.state === 'dead') return;
    this.game.state = 'dead';
    this.paused = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.audio.combatMusicActive = false;
    this.audio.menuMusicActive = false;
    this.vmGroup.visible = true;
    this.wState.zoom = false;
    this.clearAllKeys();
    this.cb.onMessage('ВЫ ПОГИБЛИ', 3, '#ff3333');
    this.audio.say('You died.');
    this.cb.onCoinsChange(this.player.coins);
    this.emitHud();
  }

  public buyIntermissionItem(i: number) {
    if (this.game.state !== 'intermission') return;
    const costs = [150, 100, 250, 300, 200, 400];
    const cost = costs[i];
    if (cost === undefined || this.game.score < cost) {
      this.audio.sfxBeep(200, 0.1, 0.1, 'square');
      return;
    }
    if (i === 2 && this.upgrades.speed >= 3) {
      this.audio.sfxBeep(200, 0.1, 0.1, 'square');
      return;
    }
    if (i === 3 && this.upgrades.damage >= 3) {
      this.audio.sfxBeep(200, 0.1, 0.1, 'square');
      return;
    }
    if (i === 4 && Math.floor(this.player.armor / 50) >= 4) {
      this.audio.sfxBeep(200, 0.1, 0.1, 'square');
      return;
    }
    if (i === 5 && Math.floor((this.player.maxHealth - 100) / 20) >= 5) {
      this.audio.sfxBeep(200, 0.1, 0.1, 'square');
      return;
    }

    this.game.score -= cost;
    if (i === 0) this.player.health = Math.min(this.player.maxHealth, this.player.health + 50);
    else if (i === 1) {
      this.weapons.forEach((w) => {
        w.ammo = w.mag;
      });
      this.wState.reloading = false;
    } else if (i === 2) this.upgrades.speed++;
    else if (i === 3) this.upgrades.damage++;
    else if (i === 4) this.player.armor = Math.min(this.player.maxArmor, this.player.armor + 50);
    else if (i === 5) {
      this.player.maxHealth += 20;
      this.player.health += 20;
    }

    this.audio.sfxBeep(1100, 0.06, 0.1, 'sine');
    window.setTimeout(() => this.audio.sfxBeep(1500, 0.08, 0.1, 'sine'), 60);
    this.emitHud();
  }

  private switchWeapon(i: number) {
    if (this.grenadeThrow.active) return;
    if (i < 0 || i >= this.weapons.length) return;
    if (i === this.wState.index) return;
    if (performance.now() < this.wState.switchEnd) return;
    this.lastWeaponIndex = this.wState.index;
    this.wState.index = i;
    this.wState.reloading = false;
    this.wState.switchEnd = performance.now() + 440;
    this.drawTimer = 0.42;
    this.inspectTimer = 0;
    this.meleeTimer = 0;
    this.wState.spreadAccum = 0;
    this.wState.zoom = false;
    this.audio.sfxBeep(600, 0.05, 0.07, 'square');
    this.updateWeaponModels();
  }

  private triggerInspect() {
    if (this.game.state !== 'playing' || this.paused || this.grenadeThrow.active) return;
    if (this.wState.reloading || this.wState.zoom || this.meleeTimer > 0 || performance.now() < this.wState.switchEnd) return;
    this.inspectTimer = 2.2;
    this.audio.sfxBeep(520, 0.04, 0.04, 'sine');
  }

  private updateWeaponModels() {
    this.weapons.forEach((w, i) => {
      if (this.weaponModels[w.key]) {
        this.weaponModels[w.key].visible = i === this.wState.index;
      }
    });
  }

  private startReload() {
    if (this.grenadeThrow.active) return;
    const w = this.weapons[this.wState.index];
    if (w.category === 'melee' || w.mag <= 0) return;
    if (this.wState.reloading || w.ammo >= w.mag) return;
    if (performance.now() < this.wState.switchEnd) return;
    this.inspectTimer = 0;
    this.wState.reloading = true;
    this.wState.reloadEnd = performance.now() + w.reloadTime * 1000;
    this.audio.sfxReload();
    this.audio.say('Reloading.');
  }

  private tryMelee(now: number, heavy: boolean) {
    const w = this.weapons[this.wState.index];
    if (w.category !== 'melee') return;
    if (now < this.wState.switchEnd) return;
    const cooldownMs = heavy ? 680 : 390;
    if (now - this.wState.lastShot < cooldownMs) return;

    this.wState.lastShot = now;
    this.inspectTimer = 0;
    this.meleeHeavy = heavy;
    this.meleeDuration = heavy ? 0.56 : 0.38;
    this.meleeTimer = this.meleeDuration;
    this.audio.sfxKnifeSwing(heavy);

    const origin = this.camera.position.clone();
    const camDir = this._dir.set(0, 0, -1).applyQuaternion(this.camera.quaternion).clone();
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const reach = heavy ? 2.85 : 2.45;
    const dmgMul = 1 + this.upgrades.damage * 0.12 + (this.player.level - 1) * 0.1;
    const baseDmg = (heavy ? 95 : w.dmg) * dmgMul;

    const offsets: Array<[number, number]> = [
      [0, 0],
      [-0.1, 0],
      [0.1, 0],
      [0, -0.08],
      [0, 0.08],
    ];

    let bestHit: THREE.Intersection | null = null;
    for (const [ox, oy] of offsets) {
      const dir = camDir.clone().addScaledVector(camRight, ox).addScaledVector(camUp, oy).normalize();
      this.shootRay.set(origin, dir);
      this.shootRay.far = reach;
      const hits = this.shootRay.intersectObjects(this.raycastTargets, false);
      if (hits.length > 0) {
        const h = hits[0];
        if (!bestHit || h.distance < bestHit.distance) {
          bestHit = h;
        }
        if (h.object.userData.enemy || h.object.userData.bot) {
          bestHit = h;
          break;
        }
      }
    }

    if (!bestHit) return;

    const hitNormal = bestHit.face
      ? bestHit.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(bestHit.object.matrixWorld)).normalize()
      : new THREE.Vector3(0, 1, 0);

    const en = bestHit.object.userData.enemy as EnemyActor | undefined;
    if (en && !en.dead) {
      const part: 'head' | 'body' = bestHit.object.userData.part === 'head' ? 'head' : 'body';
      const isHead = part === 'head';
      const dmg = baseDmg * (isHead ? (heavy ? 2.0 : w.headMul) : 1);
      en.lastHitDir.copy(camDir);
      const killed = this.damageEnemy(en, dmg, part, true);
      this.cb.onHitMarker({ kill: killed, headshot: isHead });
      this.audio.sfxKnifeImpact(true);
      if (isHead) this.audio.sfxHeadshot();
      else this.audio.sfxHit();
      this.spawnBlood(bestHit.point.clone(), camDir.clone(), heavy ? 12 : 8);
      this.camShake = Math.min(0.28, this.camShake + (heavy ? 0.12 : 0.07));
      return;
    }

    const bot = bestHit.object.userData.bot as BotActor | undefined;
    if (bot && bot.team === 'red' && !bot.dead) {
      const isHead = bestHit.object.userData.part === 'head';
      const dmg = baseDmg * (isHead ? (heavy ? 2.0 : w.headMul) : 1);
      bot.lastHitDir.copy(camDir);
      const killed = this.damageBot(bot, dmg, true, isHead);
      this.cb.onHitMarker({ kill: killed, headshot: isHead });
      this.audio.sfxKnifeImpact(true);
      if (isHead) this.audio.sfxHeadshot();
      else this.audio.sfxHit();
      this.spawnBlood(bestHit.point.clone(), camDir.clone(), heavy ? 12 : 8);
      this.camShake = Math.min(0.28, this.camShake + (heavy ? 0.12 : 0.07));
      return;
    }

    this.audio.sfxKnifeImpact(false);
    this.spawnExpSpark(
      bestHit.point.clone().addScaledVector(hitNormal, 0.03),
      hitNormal.clone().multiplyScalar(3.2).add(new THREE.Vector3((Math.random() - 0.5) * 2.5, Math.random() * 2.0, (Math.random() - 0.5) * 2.5)),
      0.1,
      0.14,
      0xffe29a
    );
    this.camShake = Math.min(0.2, this.camShake + 0.045);
  }

  private tryFire(now: number) {
    if (this.grenadeThrow.active) return;
    const w = this.weapons[this.wState.index];
    if (w.category === 'melee') {
      this.tryMelee(now, false);
      return;
    }
    if (this.wState.reloading) return;
    if (now < this.wState.switchEnd) return;
    if (now - this.wState.lastShot < 60000 / w.rpm) return;
    if (w.ammo <= 0) {
      this.audio.sfxEmpty();
      this.startReload();
      this.wState.lastShot = now + 200;
      return;
    }
    this.wState.lastShot = now;
    this.inspectTimer = 0;
    w.ammo--;
    this.player.pitch += w.kick * 0.01 * (this.wState.zoom ? 0.35 : 1);
    this.player.pitch = Math.min(Math.PI / 2 - 0.01, this.player.pitch);
    this.wState.spreadAccum = Math.min(0.09, this.wState.spreadAccum + w.spread * 0.9);
    this.vmGroup.position.z = -0.460 + w.kick * 1.4;
    this.vmGroup.rotation.x = w.kick * 2.1;
    this.vmKick = Math.min(1, this.vmKick + 0.85);
    this.camShake = Math.min(0.35, this.camShake + w.kick * 1.6);

    const flash = this.muzzleFlashes[w.key];
    if (flash) {
      (flash.material as THREE.MeshBasicMaterial).opacity = 1;
      flash.rotation.z = Math.random() * Math.PI;
      const fs = 0.8 + Math.random() * 0.6;
      flash.scale.set(fs, fs, fs);
    }
    this.audio.sfxShot(w.vol, w.sndFreq, w.sndThump);

    const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const muzzleWorldPos = this.camera.position
      .clone()
      .addScaledVector(camDir, 0.72)
      .addScaledVector(camRight, 0.14)
      .addScaledVector(camUp, -0.09);

    this.vmFlashLight.position.copy(muzzleWorldPos);
    this.vmFlashLight.intensity = w.key === 'shotgun' || w.key === 'sniper' ? 5.5 : 3.8;
    this.vmFlashTimer = 0.055;

    const smokeCount = w.key === 'shotgun' ? 5 : 2;
    for (let i = 0; i < smokeCount; i++) {
      this.spawnSmoke(
        muzzleWorldPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.14, (Math.random() - 0.5) * 0.14, (Math.random() - 0.5) * 0.14)),
        camDir.clone().multiplyScalar(2.0).add(new THREE.Vector3(0, 0.55, 0)),
        0.16 + Math.random() * 0.14,
        0.48 + Math.random() * 0.35,
        w.key === 'shotgun' ? 0xeeeeee : 0xd8d8d8
      );
    }
    this.spawnExpSpark(
      muzzleWorldPos.clone(),
      camDir.clone().multiplyScalar(11 + Math.random() * 5).add(new THREE.Vector3((Math.random() - 0.5) * 1.8, (Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 1.8)),
      0.13,
      0.08,
      0xffe088
    );

    const shellWorld = this.camera.position
      .clone()
      .addScaledVector(camRight, 0.28)
      .addScaledVector(camUp, -0.13)
      .addScaledVector(camDir, 0.38);
    this.ejectShell(shellWorld, camRight);

    const moving = Math.hypot(this.player.vel.x, this.player.vel.z) > 0.5;
    const totalSpread = w.spread + (moving ? w.moveSpread : 0) + this.wState.spreadAccum;
    const dmgMul = 1 + this.upgrades.damage * 0.12 + (this.player.level - 1) * 0.1;
    for (let p = 0; p < w.pellets; p++) this.fireRay(w, totalSpread, dmgMul);
  }

  private fireRay(w: WeaponRuntime, spread: number, dmgMul: number) {
    const camDir = this._dir.set(0, 0, -1).applyQuaternion(this.camera.quaternion).clone();
    const sx = (Math.random() - 0.5) * 2 * spread;
    const sy = (Math.random() - 0.5) * 2 * spread;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const dir = camDir.clone().add(right.multiplyScalar(sx)).add(up.multiplyScalar(sy)).normalize();
    const origin = this.camera.position.clone();
    this.shootRay.set(origin, dir);
    this.shootRay.far = w.range;

    const hits = this.shootRay.intersectObjects(this.raycastTargets, false);
    let endPoint = origin.clone().add(dir.clone().multiplyScalar(w.range));
    for (const h of hits) {
      endPoint = h.point.clone();
      const hitNormal = h.face
        ? h.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(h.object.matrixWorld)).normalize()
        : new THREE.Vector3(0, 1, 0);

      const en = h.object.userData.enemy as EnemyActor | undefined;
      if (en && !en.dead) {
        const part: 'head' | 'body' = h.object.userData.part === 'head' ? 'head' : 'body';
        const isHead = part === 'head';
        let dmg = w.dmg * (isHead ? w.headMul : 1) * dmgMul;
        if (w.key === 'shotgun') dmg *= Math.max(0.25, 1 - h.distance / 45);
        en.lastHitDir.copy(dir);
        const killed = this.damageEnemy(en, dmg, part, true);
        this.cb.onHitMarker({ kill: killed, headshot: isHead });
        if (isHead) this.audio.sfxHeadshot();
        else this.audio.sfxHit();
        this.spawnBlood(h.point.clone(), dir.clone(), isHead ? 12 : 8);
        this.spawnDecal(h.point.clone(), hitNormal, isHead ? 0.9 : 0.55);
        break;
      }

      const bot = h.object.userData.bot as BotActor | undefined;
      if (bot && bot.team === 'red' && !bot.dead) {
        const isHead = h.object.userData.part === 'head';
        let dmg = w.dmg * (isHead ? w.headMul : 1) * dmgMul;
        if (w.key === 'shotgun') dmg *= Math.max(0.25, 1 - h.distance / 45);
        bot.lastHitDir.copy(dir);
        const killed = this.damageBot(bot, dmg, true, isHead);
        this.cb.onHitMarker({ kill: killed, headshot: isHead });
        if (isHead) this.audio.sfxHeadshot();
        else this.audio.sfxHit();
        this.spawnBlood(h.point.clone(), dir.clone(), isHead ? 12 : 8);
        this.spawnDecal(h.point.clone(), hitNormal, isHead ? 0.85 : 0.55);
        break;
      }

      this.spawnSmoke(h.point.clone(), new THREE.Vector3(0, 0.4, 0), 0.15, 0.35, 0xd9ccaa);
      this.spawnExpSpark(
        h.point.clone().addScaledVector(hitNormal, 0.04),
        hitNormal.clone().multiplyScalar(3.5).add(new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 2.5, (Math.random() - 0.5) * 3)),
        0.11,
        0.16,
        0xffd277
      );
      break;
    }

    const tracerStart = origin.clone().addScaledVector(dir, 0.65).addScaledVector(right, 0.08).addScaledVector(up, -0.07);
    this.pushTracer(tracerStart, endPoint, w.key === 'sniper' || w.key === 'scout' ? 0xfff3b0 : 0xffdf6b);
  }

  private interactDoors() {
    if (this.game.state !== 'playing' || this.paused) return;
    let nearest = null;
    let nd = 3.5;
    for (const d of this.arena.doors) {
      const dist = Math.hypot(d.pivotX - this.player.pos.x, d.pivotZ - this.player.pos.z);
      if (dist < nd) {
        nd = dist;
        nearest = d;
      }
    }
    if (nearest) nearest.toggle();
  }

  private updatePlayer(dt: number) {
    if (this.player.flashBlind > 0) this.player.flashBlind = Math.max(0, this.player.flashBlind - dt);
    this.player.timeSinceHit += dt;
    let regen = false;
    if (!this.player.dead && this.player.timeSinceHit > REGEN_DELAY && this.player.health < this.player.maxHealth) {
      const prev = this.player.health;
      this.player.health = Math.min(this.player.maxHealth, this.player.health + REGEN_RATE * dt);
      regen = this.player.health > prev;
    }
    this.player.regen = regen;

    this.player.ladderCooldown = Math.max(0, this.player.ladderCooldown - dt);
    this.player.wantCrouch = !!this.keys[this.bindings.crouch];
    this.player.wantSprint = !!this.keys[this.bindings.sprint] && !this.player.wantCrouch;

    let moveSpeed = MOVE_BASE * (1 + this.upgrades.speed * 0.08 + (this.player.level - 1) * 0.05);
    if (this.player.wantCrouch) moveSpeed = MOVE_CROUCH;
    else if (this.player.wantSprint) moveSpeed = MOVE_SPRINT * (1 + this.upgrades.speed * 0.08 + (this.player.level - 1) * 0.05);
    if (this.weapons[this.wState.index]?.category === 'melee' && !this.player.wantCrouch) moveSpeed *= 1.12;
    if (this.wState.zoom) moveSpeed *= 0.35;

    let ix = 0;
    let iz = 0;
    if (this.keys[this.bindings.forward]) iz -= 1;
    if (this.keys[this.bindings.backward]) iz += 1;
    if (this.keys[this.bindings.left]) ix -= 1;
    if (this.keys[this.bindings.right]) ix += 1;
    const len = Math.hypot(ix, iz);
    if (len > 0) {
      ix /= len;
      iz /= len;
    }

    const cos = Math.cos(this.player.yaw);
    const sin = Math.sin(this.player.yaw);
    const wx = ix * cos + iz * sin;
    const wz = -ix * sin + iz * cos;

    let onLadder = null;
    if (!this.player.ladderCooldown && (this.keys[this.bindings.forward] || this.keys[this.bindings.backward])) {
      for (const l of this.arena.ladders) {
        const dx = this.player.pos.x - l.x;
        const dz = this.player.pos.z - l.z;
        if (dx * dx + dz * dz < l.radius * l.radius && this.player.pos.y >= l.fromY - 0.4 && this.player.pos.y < l.toY - 0.05) {
          onLadder = l;
          break;
        }
      }
    }

    if (this.player.onLadder && this.keys[this.bindings.jump]) {
      this.player.vy = 4.5;
      this.player.vel.x = -Math.sin(this.player.yaw) * 4;
      this.player.vel.z = -Math.cos(this.player.yaw) * 4;
      this.player.onLadder = false;
      this.player.ladderCooldown = 0.6;
      onLadder = null;
      this.audio.sfxBeep(400, 0.08, 0.07, 'sine');
    }

    this.player.onLadder = !!onLadder;
    if (onLadder) {
      if (this.keys[this.bindings.forward]) {
        const newY = Math.min(onLadder.toY, this.player.pos.y + 3.8 * dt);
        this.player.pos.y = newY;
        this.player.vy = 0;
        this.player.vel.x *= Math.pow(0.001, dt);
        this.player.vel.z *= Math.pow(0.001, dt);
        if (this.player.pos.y >= onLadder.toY - 0.12) {
          this.player.pos.set(onLadder.topExit.x, onLadder.topExit.y, onLadder.topExit.z);
          this.player.vel.x = onLadder.exitDir.x * 5;
          this.player.vel.z = onLadder.exitDir.z * 5;
          this.player.vy = 0;
          this.player.onGround = true;
          this.player.onLadder = false;
          this.player.ladderCooldown = 0.5;
          this.audio.sfxBeep(700, 0.1, 0.1, 'sine');
        }
      } else if (this.keys[this.bindings.backward]) {
        const newY = Math.max(onLadder.fromY, this.player.pos.y - 3.8 * dt);
        this.player.pos.y = newY;
        this.player.vy = 0;
        this.player.vel.x *= Math.pow(0.001, dt);
        this.player.vel.z *= Math.pow(0.001, dt);
        if (this.player.pos.y <= onLadder.fromY + 0.1) {
          this.player.onLadder = false;
          this.player.ladderCooldown = 0.3;
        }
      }
      this.player.onGround = false;
    } else {
      const targetVX = wx * moveSpeed;
      const targetVZ = wz * moveSpeed;
      const accel = this.player.onGround ? 14 : 4;
      this.player.vel.x += (targetVX - this.player.vel.x) * Math.min(1, accel * dt);
      this.player.vel.z += (targetVZ - this.player.vel.z) * Math.min(1, accel * dt);
    }

    this.player.pos.x += this.player.vel.x * dt;
    this.player.pos.z += this.player.vel.z * dt;
    this.resolveCollisions(this.player.pos, this.player.radius);
    for (const d of this.arena.doors) d.collide(this.player.pos, this.player.radius);
    this.player.pos.x = Math.max(-40, Math.min(40, this.player.pos.x));
    this.player.pos.z = Math.max(-40, Math.min(40, this.player.pos.z));

    if (!this.player.onLadder && this.keys[this.bindings.jump] && this.player.onGround) {
      this.player.vy = JUMP_VEL;
      this.player.onGround = false;
      this.audio.sfxBeep(280, 0.06, 0.05, 'sine');
    }

    if (!this.player.onLadder) {
      const wasAboveGround = this.player.pos.y > -0.3;
      const prevY = this.player.pos.y;
      const floorBefore = this.getFloorY(this.player.pos.x, this.player.pos.z, prevY, wasAboveGround);

      this.player.vy -= GRAVITY * dt;
      this.player.pos.y += this.player.vy * dt;

      if (this.player.vy <= 0 && this.player.pos.y < floorBefore && prevY >= floorBefore - 0.05) {
        const impact = -this.player.vy;
        this.player.pos.y = floorBefore;
        this.player.vy = 0;
        this.player.onGround = true;
        if (impact > 5) this.audio.sfxBeep(110, 0.08, 0.06, 'sine');
      } else if (this.player.pos.y > floorBefore + 0.05) {
        this.player.onGround = false;
      } else {
        this.player.pos.y = floorBefore;
        this.player.vy = 0;
        this.player.onGround = true;
      }

      const floorAfter = this.getFloorY(this.player.pos.x, this.player.pos.z, this.player.pos.y, wasAboveGround);
      if (this.player.pos.y < floorAfter) {
        this.player.pos.y = floorAfter;
        this.player.vy = 0;
        this.player.onGround = true;
      }
    }

    for (const jp of this.arena.jumpPads) {
      jp.cooldown -= dt;
      const dx = this.player.pos.x - jp.x;
      const dz = this.player.pos.z - jp.z;
      if (dx * dx + dz * dz < 0.65 * 0.65 && jp.cooldown <= 0) {
        if (Math.abs(this.player.pos.y - jp.baseY) < 0.6) {
          this.player.vy = Math.abs(jp.force);
          this.player.onGround = false;
          jp.cooldown = 0.8;
          this.audio.sfxJump();
          this.spawnSmoke(new THREE.Vector3(jp.x, jp.baseY + 0.3, jp.z), new THREE.Vector3(0, 2, 0), 1.0, 0.6, 0xffaa44, 0.5);
          jp.arrow.scale.set(1.6, 0.3, 1.6);
          window.setTimeout(() => jp.arrow.scale.set(1, 1, 1), 180);
        }
      }
      jp.arrow.rotation.y += dt * 1.5;
      jp.arrow.position.y = 0.65 + Math.sin(performance.now() * 0.004) * 0.05;
    }

    const targetEye = this.player.wantCrouch ? this.player.eyeCrouch : this.player.eyeStand;
    this.player.eye += (targetEye - this.player.eye) * Math.min(1, dt * 12);
    const spd = Math.hypot(this.player.vel.x, this.player.vel.z);
    if (this.player.onGround && spd > 0.5) this.player.bob += dt * spd * 1.5;
    const bobAmt = this.player.onGround ? Math.min(1, spd / 6) * (this.player.wantCrouch ? 0.35 : 1) : 0;
    const bobY = Math.sin(this.player.bob * 2) * 0.035 * bobAmt;
    const bobX = Math.cos(this.player.bob) * 0.02 * bobAmt;

    if (this.player.onGround && spd > 0.8) {
      this.player.footAccum += spd * dt;
      const stepDist = this.player.wantCrouch ? 1.1 : this.player.wantSprint ? 0.65 : 0.85;
      if (this.player.footAccum > stepDist) {
        this.player.footAccum = 0;
        this.player.footSide *= -1;
        this.audio.sfxFootstep(this.player.wantSprint, this.player.wantCrouch);
        const fx = this.player.pos.x + Math.cos(this.player.yaw) * 0.15 * this.player.footSide;
        const fz = this.player.pos.z - Math.sin(this.player.yaw) * 0.15 * this.player.footSide;
        this.spawnFootprint(fx, fz, this.player.pos.y, this.player.yaw, this.player.footSide);
      }
    }

    if (this.camShake > 0.001) {
      this.camShake = Math.max(0, this.camShake - dt * 2.2);
    } else {
      this.camShake = 0;
    }
    const shakeMag = this.camShake * this.camShake * 0.08;
    const shakeX = (Math.random() - 0.5) * shakeMag;
    const shakeY = (Math.random() - 0.5) * shakeMag;
    const shakeRoll = (Math.random() - 0.5) * shakeMag * 0.45;

    this.camera.position.set(
      this.player.pos.x + bobX * 0.5 + shakeX,
      this.player.pos.y + this.player.eye + bobY + shakeY,
      this.player.pos.z
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.player.yaw;
    this.camera.rotation.x = this.player.pitch + shakeY * 0.35;
    this.camera.rotation.z = bobX * 0.35 + shakeRoll;

    if (this.vmFlashTimer > 0) {
      this.vmFlashTimer -= dt;
      if (this.vmFlashTimer <= 0) this.vmFlashLight.intensity = 0;
    }

    const sprinting = this.player.wantSprint && !this.player.wantCrouch && spd > 5.5;
    const fovTargetAdd = sprinting ? 6 : 0;
    this.wState.fovAdd += (fovTargetAdd - this.wState.fovAdd) * Math.min(1, dt * 8);
    const w = this.weapons[this.wState.index];
    const zoomFov = w.zoom && w.zoomFov ? w.zoomFov : 26;
    const targetFov = this.wState.zoom ? zoomFov : this.wState.baseFov + this.wState.fovAdd;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 12);
    this.camera.updateProjectionMatrix();
    this.vmCamera.fov = 64 + this.wState.fovAdd * 0.45;
    this.vmCamera.updateProjectionMatrix();

    this.vmGroup.visible = !(this.wState.zoom && !!w.zoom) && !this.grenadeThrow.active;

    let nearDoor = null;
    let ndist = 3.0;
    for (const d of this.arena.doors) {
      const dist = Math.hypot(d.pivotX - this.player.pos.x, d.pivotZ - this.player.pos.z);
      if (dist < ndist) {
        ndist = dist;
        nearDoor = d;
      }
    }
    this.player.nearDoor = !!nearDoor;
    this.player.nearDoorOpen = nearDoor ? nearDoor.targetOpen > 0.5 : false;
  }

  private updateWeapons(dt: number, now: number) {
    const w = this.weapons[this.wState.index];
    if (this.grenadeThrow.active) {
      this.grenadeThrow.timer += dt;
      const norm = Math.min(1, this.grenadeThrow.timer / this.grenadeThrow.dur);
      this.grenadeRig.root.visible = true;
      this.grenadeRig.applyGrenadeAnim(this.grenadeThrow.type, norm);
      if (!this.grenadeThrow.released && norm >= 0.56) {
        this.grenadeThrow.released = true;
        this.spawnGrenadeProjectile(this.grenadeThrow.type);
      }
      if (norm >= 1) {
        this.grenadeThrow.active = false;
        this.grenadeRig.root.visible = false;
        this.drawTimer = 0.36;
      }
      return;
    }
    this.grenadeRig.root.visible = false;

    if (this.wState.reloading && now >= this.wState.reloadEnd) {
      w.ammo = w.mag;
      this.wState.reloading = false;
    }
    if (this.mouse.down && !this.paused && this.game.state === 'playing') {
      if (w.auto) this.tryFire(now);
      else if (!this.wState.semiLatch) {
        this.tryFire(now);
        this.wState.semiLatch = true;
      }
    }
    if (!this.mouse.down) this.wState.semiLatch = false;

    if (w.category === 'melee') {
      this.wState.zoom = false;
      if (this.mouse.right && !this.rightLatch && !this.paused && this.game.state === 'playing') {
        this.tryMelee(now, true);
        this.rightLatch = true;
      }
      if (!this.mouse.right) this.rightLatch = false;
    } else {
      this.wState.zoom = this.mouse.right && !!w.zoom && !this.paused && this.game.state === 'playing';
      if (!this.mouse.right) this.rightLatch = false;
    }
    if (this.wState.zoom) this.inspectTimer = 0;

    this.wState.spreadAccum *= Math.pow(0.02, dt);
    if (this.wState.spreadAccum < 0.0001) this.wState.spreadAccum = 0;

    this.vmKick *= Math.pow(0.0008, dt);
    if (this.vmKick < 0.001) this.vmKick = 0;
    if (this.drawTimer > 0) this.drawTimer = Math.max(0, this.drawTimer - dt);
    if (this.inspectTimer > 0) this.inspectTimer = Math.max(0, this.inspectTimer - dt);
    if (this.meleeTimer > 0) this.meleeTimer = Math.max(0, this.meleeTimer - dt);

    Object.values(this.muzzleFlashes).forEach((f) => {
      const m = f.material as THREE.MeshBasicMaterial;
      if (m.opacity > 0) m.opacity = Math.max(0, m.opacity - dt * 18);
    });

    const isScoped = this.wState.zoom && !!w.zoom;
    const isMelee = w.category === 'melee';
    const spd = Math.hypot(this.player.vel.x, this.player.vel.z);
    const bobAmt = isScoped ? 0 : Math.min(1, spd / 6);
    const bx = Math.sin(this.player.bob * 2) * 0.011 * bobAmt;
    const by = Math.abs(Math.cos(this.player.bob * 2)) * 0.009 * bobAmt;
    this.mouseDX *= Math.pow(0.001, dt);
    this.mouseDY *= Math.pow(0.001, dt);
    const swayX = Math.max(-0.045, Math.min(0.045, this.mouseDX * 0.00055));
    const swayY = Math.max(-0.045, Math.min(0.045, this.mouseDY * 0.00055));
    const crouchY = this.player.wantCrouch ? -0.018 : 0;

    const reloadNorm =
      this.wState.reloading && w.reloadTime > 0
        ? Math.max(0, Math.min(1, 1 - (this.wState.reloadEnd - now) / (w.reloadTime * 1000)))
        : 0;
    const drawNorm = Math.max(0, Math.min(1, this.drawTimer / 0.45));
    const inspectNorm = this.inspectTimer > 0 ? Math.max(0, Math.min(1, 1 - this.inspectTimer / 2.2)) : 0;
    const slashNorm =
      this.meleeTimer > 0 && this.meleeDuration > 0
        ? Math.max(0, Math.min(1, 1 - this.meleeTimer / this.meleeDuration))
        : 0;
    const sprintNorm =
      this.player.wantSprint && !this.player.wantCrouch && !isScoped && !this.wState.reloading && spd > 4.5
        ? Math.min(1, (spd - 4.5) / 2.5)
        : 0;

    const inspEnvelope = inspectNorm > 0 ? Math.sin(inspectNorm * Math.PI) : 0;
    const reloadDip = reloadNorm > 0 ? Math.sin(Math.min(1, reloadNorm / 0.94) * Math.PI) * 0.055 : 0;
    const magSeatBump =
      reloadNorm > 0.62 && reloadNorm < 0.72
        ? Math.sin(((reloadNorm - 0.62) / 0.1) * Math.PI) * 0.016
        : 0;
    const boltPullKick =
      reloadNorm > 0.78 && reloadNorm < 0.92
        ? Math.sin(((reloadNorm - 0.78) / 0.14) * Math.PI) * 0.02
        : 0;
    const drawDip = drawNorm > 0 ? Math.sin(drawNorm * Math.PI * 0.5) * 0.13 : 0;

    // Approved first-person viewmodel framing + dedicated melee blade stance & slash sweep
    const baseX = isMelee ? 0.125 : 0.118;
    const baseY = isMelee ? -0.172 : -0.162;
    const baseZ = isMelee ? -0.415 : -0.460;

    let slashPosX = 0;
    let slashPosY = 0;
    let slashPosZ = 0;
    let slashRotX = 0;
    let slashRotY = 0;
    let slashRotZ = 0;
    if (slashNorm > 0) {
      const sEnv = Math.sin(slashNorm * Math.PI);
      if (this.meleeHeavy) {
        const thrust = slashNorm < 0.26 ? -slashNorm / 0.26 : Math.sin(((slashNorm - 0.26) / 0.74) * Math.PI);
        slashPosZ = -0.11 * thrust;
        slashPosX = -0.045 * sEnv;
        slashPosY = 0.02 * sEnv;
        slashRotX = -0.18 * thrust;
        slashRotZ = 0.24 * sEnv;
      } else {
        slashPosX = -0.08 * sEnv;
        slashPosY = -0.02 * sEnv;
        slashPosZ = -0.055 * sEnv;
        slashRotY = 0.42 * sEnv;
        slashRotZ = 0.36 * sEnv;
      }
    }

    const targetX = baseX + bx + swayX - (isScoped ? baseX : 0) - inspEnvelope * 0.06 + slashPosX;
    const targetY = baseY - by + swayY + crouchY - reloadDip + magSeatBump - drawDip + inspEnvelope * 0.035 + slashPosY;
    const targetZ = baseZ - inspEnvelope * 0.028 + boltPullKick + slashPosZ;

    this.vmGroup.position.x += (targetX - this.vmGroup.position.x) * Math.min(1, dt * 13);
    this.vmGroup.position.y += (targetY - this.vmGroup.position.y) * Math.min(1, dt * 13);
    this.vmGroup.position.z += (targetZ - this.vmGroup.position.z) * Math.min(1, dt * 15);

    const reloadRotX =
      reloadNorm > 0
        ? reloadNorm < 0.72
          ? Math.sin((reloadNorm / 0.72) * Math.PI) * 0.1
          : -Math.sin(((reloadNorm - 0.72) / 0.28) * Math.PI) * 0.08
        : 0;
    const reloadRotZ =
      reloadNorm > 0 ? Math.sin(Math.min(1, reloadNorm / 0.95) * Math.PI) * 0.34 : 0;
    const targetRotX = (isMelee ? 0.22 : 0.032) + inspEnvelope * 0.14 - drawNorm * 0.35 + reloadRotX + slashRotX;
    const targetRotY = (isMelee ? 0.16 : -0.152) + inspEnvelope * 0.62 - sprintNorm * 0.12 + slashRotY;
    const targetRotZ =
      (isMelee ? -0.42 : -0.022) +
      reloadRotZ +
      (inspectNorm > 0 ? Math.sin(inspectNorm * Math.PI * 2) * 0.18 : 0) +
      sprintNorm * 0.11 +
      slashRotZ;

    this.vmGroup.rotation.x += (targetRotX - this.vmGroup.rotation.x) * Math.min(1, dt * 13);
    this.vmGroup.rotation.y += (targetRotY - this.vmGroup.rotation.y) * Math.min(1, dt * 11);
    this.vmGroup.rotation.z += (targetRotZ - this.vmGroup.rotation.z) * Math.min(1, dt * 11);

    this.armsRigs[w.key]?.applyAnim({
      reload: reloadNorm,
      draw: drawNorm,
      inspect: inspectNorm,
      kick: this.vmKick,
      sprint: sprintNorm,
      slash: slashNorm,
      slashHeavy: this.meleeHeavy,
    });
  }

  private startWave(n: number) {
    this.game.wave = n;
    const isBossWave = n % 5 === 0;
    this.game.toSpawn = Math.min(16, 2 + Math.floor(n * 1.6));
    this.game.spawnTimer = 0;
    this.game.bossAlive = false;
    this.game.bossPending = isBossWave;
    if (isBossWave) {
      this.cb.onMessage('⚠ БОСС ⚠', 2.2, '#ff4444');
      this.audio.sfxBeep(120, 0.5, 0.2, 'sawtooth');
      this.audio.say('Boss incoming!');
    } else {
      this.cb.onMessage(`ВОЛНА ${n}`, 1.4, '#ffb340');
    }
  }

  private updateWave(dt: number) {
    if (this.game.state === 'intermission') {
      this.game.intermissionT -= dt;
      if (this.game.intermissionT <= 0) {
        this.game.state = 'playing';
        this.startWave(this.game.wave + 1);
      }
      return;
    }
    if (this.game.state !== 'playing') return;

    if (this.game.toSpawn > 0) {
      this.game.spawnTimer -= dt;
      if (this.game.spawnTimer <= 0) {
        this.game.spawnTimer = 0.55;
        if (this.game.bossPending) {
          this.spawnEnemy('normal', this.game.wave, true);
          this.game.bossAlive = true;
          this.game.bossPending = false;
          this.audio.sfxBeep(90, 0.7, 0.22, 'sawtooth');
        } else {
          this.spawnEnemy(this.pickEnemyType(this.game.wave), this.game.wave, false);
        }
        this.game.toSpawn--;
      }
    }

    if (this.game.bossAlive) {
      const boss = this.enemies.find((e) => e.isBoss && !e.dead);
      if (!boss) this.game.bossAlive = false;
    }

    const anyThreat = this.enemies.some((e) => !e.dead) || this.bots.some((b) => b.team === 'red' && !b.dead);
    this.audio.combatMusicActive = anyThreat && !this.paused && !this.armoryOpen;
    this.audio.menuMusicActive = this.paused || this.armoryOpen;

    const alive = this.enemies.filter((e) => !e.dead).length;
    if (this.game.toSpawn === 0 && alive === 0) {
      this.game.state = 'intermission';
      this.game.intermissionT = 8;
      this.player.health = Math.min(this.player.maxHealth, this.player.health + 30);
      this.game.score += 250;
      this.addXP(250);
      this.cb.onMessage('ВОЛНА ЗАЧИЩЕНА!', 2.2, '#4dff88');
      this.audio.sfxBeep(900, 0.12, 0.15, 'square');
      window.setTimeout(() => this.audio.sfxBeep(1300, 0.15, 0.15, 'square'), 130);
      this.audio.say('Wave cleared.');
      this.audio.combatMusicActive = false;
      this.audio.menuMusicActive = true;
      for (let i = 0; i < 3; i++) {
        const p = this.findPickupPos();
        if (p) this.spawnCoin(p.x, p.z, 0);
      }
    }
  }

  private updateParticles(dt: number) {
    for (const b of this.bloodParts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      if (b.life <= 0) {
        b.mesh.visible = false;
        continue;
      }
      b.vel.y -= 16 * dt;
      b.mesh.position.addScaledVector(b.vel, dt);
      if (b.mesh.position.y < 0.05) {
        b.mesh.position.y = 0.05;
        b.vel.set(0, 0, 0);
      }
      b.mesh.material.opacity = Math.max(0, b.life / b.max);
    }
    for (const s of this.smokes) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
        continue;
      }
      s.mesh.position.addScaledVector(s.vel, dt);
      s.vel.multiplyScalar(Math.pow(0.3, dt));
      s.mesh.scale.addScalar(dt * s.growth);
      s.mesh.material.opacity = Math.max(0, (s.life / s.max) * 0.75);
    }
    for (const f of this.flames) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.mesh.visible = false;
        continue;
      }
      f.mesh.position.addScaledVector(f.vel, dt);
      f.vel.y += 3 * dt;
      f.vel.multiplyScalar(Math.pow(0.4, dt));
      f.mesh.scale.addScalar(dt * 0.8);
      f.mesh.material.opacity = Math.max(0, f.life / f.max);
    }
    for (const s of this.expSparks) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
        continue;
      }
      s.vel.y -= 12 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.vel.multiplyScalar(Math.pow(0.6, dt));
      s.mesh.material.opacity = Math.max(0, s.life / s.max);
      s.mesh.scale.multiplyScalar(Math.pow(0.5, dt));
    }
    for (const s of this.shells) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
        continue;
      }
      s.vel.y -= 20 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.rot.x * dt;
      s.mesh.rotation.y += s.rot.y * dt;
      s.mesh.rotation.z += s.rot.z * dt;
      const fy = this.getFloorY(s.mesh.position.x, s.mesh.position.z, s.mesh.position.y + 0.25, s.mesh.position.y > -0.3);
      if (s.mesh.position.y < fy + 0.025) {
        s.mesh.position.y = fy + 0.025;
        s.vel.y = -s.vel.y * 0.35;
        s.vel.x *= 0.5;
        s.vel.z *= 0.5;
        if (Math.abs(s.vel.y) < 0.5) s.vel.y = 0;
      }
    }
  }

  private drawRadar() {
    if (!this.radarCanvas) return;
    const ctx = this.radarCanvas.getContext('2d');
    if (!ctx) return;
    const W = 160;
    const H = 160;
    const R = 78;
    const CX = 80;
    const CY = 80;
    const RANGE = 45;
    const s = R / RANGE;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath();
    ctx.arc(CX, CY, R, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(6,14,9,0.86)';
    ctx.fillRect(0, 0, W, H);

    const cy = Math.cos(this.player.yaw);
    const sy = Math.sin(this.player.yaw);
    const a = s * cy;
    const b = s * sy;
    const c = -s * sy;
    const d = s * cy;
    const e = CX - a * this.player.pos.x - c * this.player.pos.z;
    const f = CY - b * this.player.pos.x - d * this.player.pos.z;
    ctx.setTransform(a, b, c, d, e, f);

    ctx.strokeStyle = 'rgba(90,180,110,0.14)';
    ctx.lineWidth = 1.2 / s;
    for (let r = 15; r <= RANGE; r += 15) {
      ctx.beginPath();
      ctx.arc(this.player.pos.x, this.player.pos.z, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(130,170,120,0.45)';
    for (const col of this.arena.colliders) {
      ctx.fillRect(col.minX, col.minZ, col.maxX - col.minX, col.maxZ - col.minZ);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(HOLE.minX, HOLE.minZ, HOLE.maxX - HOLE.minX, HOLE.maxZ - HOLE.minZ);

    for (const cp of this.coinPickups) {
      const p = cp.mesh.position;
      if (Math.hypot(p.x - this.player.pos.x, p.z - this.player.pos.z) > RANGE) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.z, 2, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd700';
      ctx.fill();
    }
    for (const p of this.pickups) {
      const pos = p.group.position;
      if (Math.hypot(pos.x - this.player.pos.x, pos.z - this.player.pos.z) > RANGE) continue;
      ctx.beginPath();
      ctx.arc(pos.x, pos.z, 1.8, 0, Math.PI * 2);
      ctx.fillStyle =
        p.type === 'health'
          ? '#ff4444'
          : p.type === 'armor'
            ? '#66b3ff'
            : p.type === 'ammo'
              ? '#38bdf8'
              : p.type === 'weapon'
                ? '#ffdd66'
                : '#88ff44';
      ctx.fill();
    }
    for (const bot of this.bots) {
      if (bot.dead) continue;
      const p = bot.group.position;
      if (Math.hypot(p.x - this.player.pos.x, p.z - this.player.pos.z) > RANGE) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.z, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = bot.team === 'blue' ? (bot.botClass === 'medic' ? '#66ff99' : '#33aaff') : '#ff3333';
      ctx.fill();
    }
    for (const en of this.enemies) {
      if (en.dead) continue;
      const p = en.group.position;
      if (Math.hypot(p.x - this.player.pos.x, p.z - this.player.pos.z) > RANGE) continue;
      const color = en.isBoss
        ? '#ff2244'
        : en.type === 'runner'
          ? '#ffaa22'
          : en.type === 'sniper'
            ? '#ff4488'
            : en.type === 'shielded'
              ? '#ff4d4d'
              : '#ff9944';
      ctx.beginPath();
      ctx.arc(p.x, p.z, en.isBoss ? 5 : 2.6, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }

    ctx.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.moveTo(CX, CY - 7);
    ctx.lineTo(CX - 5, CY + 6);
    ctx.lineTo(CX + 5, CY + 6);
    ctx.closePath();
    ctx.fillStyle = '#4dff88';
    ctx.fill();
  }

  private emitHud() {
    const w = this.weapons[this.wState.index];
    const spd = Math.hypot(this.player.vel.x, this.player.vel.z);
    const gap = Math.min(60, 5 + (this.wState.spreadAccum + w.spread + (spd > 0.5 ? w.moveSpread : 0)) * 700);
    const alliesAlive = this.bots.filter((b) => b.team === 'blue' && !b.dead).length;
    const alliesTotal = this.bots.filter((b) => b.team === 'blue').length;
    const enemiesAlive = this.bots.filter((b) => b.team === 'red' && !b.dead).length;
    const enemiesTotal = this.bots.filter((b) => b.team === 'red').length;
    const boss = this.enemies.find((e) => e.isBoss && !e.dead);
    const gInfo = GRENADE_INFO[this.player.currentGrenade];

    const stanceText = this.player.onLadder
      ? '• ЛЕСТНИЦА •'
      : this.player.wantCrouch
        ? '• ПРИСЕЛ •'
        : this.player.wantSprint && spd > 5.5
          ? '• СПРИНТ •'
          : '';

    const interactHint = this.player.nearDoor
      ? `${formatKey(this.bindings.interact)} — ${this.player.nearDoorOpen ? 'закрыть дверь' : 'открыть дверь'}`
      : null;

    this.cb.onHud({
      state: this.game.state,
      paused: this.paused,
      armoryOpen: this.armoryOpen,
      wave: this.game.wave,
      score: this.game.score,
      coins: this.player.coins,
      xp: this.player.xp,
      level: this.player.level,
      hp: Math.max(0, Math.round(this.player.health)),
      maxHealth: this.player.maxHealth,
      armor: Math.round(this.player.armor),
      maxArmor: this.player.maxArmor,
      regen: this.player.regen,
      medkits: this.player.medkits,
      maxMedkits: MAX_MEDKITS,
      ammo: w.ammo,
      mag: w.mag,
      reloading: this.wState.reloading,
      weaponName: w.name,
      weaponKey: w.key,
      isScoped: this.wState.zoom && !!w.zoom,
      crosshairGap: gap,
      grenadeName: gInfo.name,
      grenadeColor: gInfo.hudColor,
      grenadeCount: this.player.grenades[this.player.currentGrenade] || 0,
      alliesAlive,
      alliesTotal,
      enemiesAlive,
      enemiesTotal,
      bossHpPct: boss ? Math.max(0, (boss.health / boss.maxHealth) * 100) : null,
      intermissionLeft: Math.max(0, Math.ceil(this.game.intermissionT)),
      upgradesSpeed: this.upgrades.speed,
      upgradesDamage: this.upgrades.damage,
      hurtOpacity: Math.max(0, Math.min(0.85, this.player.hurtFlash * 0.8)),
      flashOpacity: Math.max(0, Math.min(1, this.player.flashBlind / 0.5)),
      stanceText,
      ladderHint: this.player.onLadder,
      interactHint,
      killStreak: this.killStreak,
    });
  }

  private afterDraw(cb: () => void) {
    if (!this.isSoftwareGl) {
      cb();
      return;
    }
    try {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      if (!gl.fenceSync) {
        cb();
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        cb();
        return;
      }
      gl.flush();
      let polls = 0;
      const poll = () => {
        if (this.disposed) {
          try {
            gl.deleteSync(sync);
          } catch {
            // ignore
          }
          return;
        }
        try {
          const status = gl.clientWaitSync(sync, 0, 0);
          if (status === gl.TIMEOUT_EXPIRED && polls < 8) {
            polls++;
            setTimeout(poll, 16);
            return;
          }
          gl.deleteSync(sync);
        } catch {
          // ignore sync poll failures and continue frame loop
        }
        cb();
      };
      setTimeout(poll, 0);
    } catch {
      cb();
    }
  }

  private scheduleNextFrame = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.tick);
  };

  private tick = () => {
    if (this.disposed) return;
    if (this.contextLost) {
      this.scheduleNextFrame();
      return;
    }

    try {
      const dt = Math.min(this.clock.getDelta(), 0.05);
      const now = performance.now();

      if ((this.game.state === 'playing' || this.game.state === 'intermission') && !this.paused && !this.armoryOpen) {
        this.updatePlayer(dt);
        this.updateWeapons(dt, now);
        this.updateBots(dt);
        this.updateEnemies(dt);
        this.updateGrenades(dt);
        this.updatePickups(dt);
        this.updateCoins(dt);
        for (const d of this.arena.doors) d.update(dt);
        this.updateWave(dt);
        this.drawRadar();
        if (this.game.state === 'intermission') {
          this.audio.combatMusicActive = false;
          this.audio.menuMusicActive = true;
        }
      } else if (this.game.state === 'dead') {
        this.audio.combatMusicActive = false;
        this.audio.menuMusicActive = false;
        this.updatePlayer(dt);
        this.updateBots(dt);
        this.updateEnemies(dt);
        this.updateGrenades(dt);
        for (const d of this.arena.doors) d.update(dt);
        this.drawRadar();
      } else if (this.game.state === 'menu') {
        const t = now * 0.0002;
        this.camera.position.set(Math.sin(t) * 30, 12, Math.cos(t) * 30);
        this.camera.lookAt(0, 2, 0);
        this.audio.combatMusicActive = false;
        this.audio.menuMusicActive = true;
      } else {
        // Paused or Armory open in battle
        this.audio.combatMusicActive = false;
        this.audio.menuMusicActive = true;
      }

      this.arena.updateDust(dt, this.camera.position);

      if (this.player.hurtFlash > 0) {
        this.player.hurtFlash = Math.max(0, this.player.hurtFlash - dt * 3);
      }

      this.sun.position.set(this.player.pos.x + 24, 42, this.player.pos.z + 16);
      this.sun.target.position.set(this.player.pos.x, 0, this.player.pos.z);
      this.sun.target.updateMatrixWorld();
      this.audio.updateListener(this.camera);

      if (this.multiKillTimer > 0 && this.game.state === 'playing' && !this.paused && !this.armoryOpen) {
        this.multiKillTimer -= dt;
        if (this.multiKillTimer <= 0) this.multiKillCount = 0;
      }

      for (let i = this.tracers.length - 1; i >= 0; i--) {
        const tr = this.tracers[i];
        tr.life -= dt;
        if (tr.life <= 0) {
          this.scene.remove(tr.line);
          tr.line.geometry.dispose();
          (tr.line.material as THREE.Material).dispose();
          this.tracers.splice(i, 1);
        } else {
          (tr.line.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (tr.life / tr.max) * 0.92);
        }
      }
      this.updateParticles(dt);

      this.renderer.autoClear = true;
      this.renderer.render(this.scene, this.camera);
      if ((this.vmGroup.visible || this.grenadeThrow.active) && (this.game.state === 'playing' || this.game.state === 'intermission')) {
        this.renderer.autoClear = false;
        this.renderer.clearDepth();
        this.renderer.render(this.vmScene, this.vmCamera);
        this.renderer.autoClear = true;
      }

      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.05) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }

      this.afterDraw(this.scheduleNextFrame);
    } catch (err) {
      console.warn('[wave] Recovered from frame error:', err);
      this.scheduleNextFrame();
    }
  };

  public dispose() {
    this.disposed = true;
    this.pvActive = false;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.pvRaf) cancelAnimationFrame(this.pvRaf);
    window.removeEventListener('blur', this.clearAllKeys);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('mouseleave', this.clearAllKeys);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('resize', this.onResize);
    this.renderer.domElement.removeEventListener('click', this.onCanvasClick);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.clearRunEntities();
    this.audio.dispose();
    this.pvRenderer?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
