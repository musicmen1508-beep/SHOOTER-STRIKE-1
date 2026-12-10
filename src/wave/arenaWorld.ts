import * as THREE from 'three';
import { WaveAudioEngine } from './audioEngine';
import { BASEMENT, HOLE } from './types';

export interface ColliderBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface FloorPlate {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
}

export interface LadderDef {
  x: number;
  z: number;
  fromY: number;
  toY: number;
  radius: number;
  topExit: { x: number; y: number; z: number };
  exitDir: { x: number; z: number };
}

export interface JumpPadDef {
  x: number;
  z: number;
  force: number;
  group: THREE.Group;
  arrow: THREE.Mesh;
  cooldown: number;
  baseY: number;
}

interface TextureSet {
  map: THREE.Texture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  roughness: number;
  metalness: number;
  bumpScale: number;
}

export class ArenaDoor {
  public pivotX: number;
  public pivotZ: number;
  public baseAngle: number;
  public openAmount = 0;
  public targetOpen = 0;
  public width: number;
  public height: number;
  public speed = 2.2;
  private lastCreak = 0;
  public group: THREE.Group;
  public leaf: THREE.Mesh;
  private audio: WaveAudioEngine;

  constructor(
    scene: THREE.Scene,
    woodTex: THREE.Texture,
    woodBump: THREE.Texture,
    audio: WaveAudioEngine,
    x: number,
    z: number,
    angle: number,
    width: number,
    height: number
  ) {
    this.pivotX = x;
    this.pivotZ = z;
    this.baseAngle = angle;
    this.width = width;
    this.height = height;
    this.audio = audio;

    this.group = new THREE.Group();
    scene.add(this.group);

    const map = woodTex.clone();
    map.needsUpdate = true;
    map.repeat.set(1, 2);
    const bump = woodBump.clone();
    bump.needsUpdate = true;
    bump.repeat.set(1, 2);

    const dMat = new THREE.MeshStandardMaterial({
      color: 0xb08252,
      map,
      bumpMap: bump,
      bumpScale: 0.036,
      roughness: 0.78,
      metalness: 0.04,
      envMapIntensity: 0.42,
    });
    this.leaf = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.12), dMat);
    this.leaf.castShadow = true;
    this.leaf.receiveShadow = true;
    this.leaf.position.set(width / 2, height / 2, 0);
    this.group.add(this.leaf);

    const braceMat = new THREE.MeshStandardMaterial({
      color: 0x2f343b,
      roughness: 0.44,
      metalness: 0.78,
      envMapIntensity: 0.6,
    });
    const braceTop = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 0.08, 0.14), braceMat);
    braceTop.position.set(width / 2, height * 0.82, 0);
    this.group.add(braceTop);
    const braceBot = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 0.08, 0.14), braceMat);
    braceBot.position.set(width / 2, height * 0.18, 0);
    this.group.add(braceBot);

    const hMat = new THREE.MeshStandardMaterial({ color: 0xd9a845, roughness: 0.25, metalness: 0.9 });
    const h1 = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), hMat);
    h1.position.set(width - 0.16, height / 2, 0.1);
    this.group.add(h1);
    const h2 = h1.clone();
    h2.position.z = -0.1;
    this.group.add(h2);

    this.group.position.set(x, 0, z);
    this.group.rotation.y = angle;
  }

  toggle() {
    this.targetOpen = this.targetOpen > 0.5 ? 0 : 1;
  }

  update(dt: number) {
    const prev = this.openAmount;
    const dir = Math.sign(this.targetOpen - this.openAmount);
    if (dir !== 0) {
      this.openAmount += dir * this.speed * dt;
      if (Math.abs(this.targetOpen - this.openAmount) < 0.02 || this.openAmount < 0 || this.openAmount > 1) {
        this.openAmount = this.targetOpen;
      }
      this.group.rotation.y = this.baseAngle + this.openAmount * Math.PI * 0.55;
      const now = performance.now();
      if (Math.abs(this.openAmount - prev) > 0.001 && now - this.lastCreak > 600) {
        this.lastCreak = now;
        this.audio.sfxCreak();
      }
    }
  }

  collide(pos: THREE.Vector3, radius: number) {
    if (this.openAmount > 0.6) return;
    const ax = this.pivotX;
    const az = this.pivotZ;
    const a = this.baseAngle + this.openAmount * Math.PI * 0.55;
    const ex = ax + Math.cos(a) * this.width;
    const ez = az - Math.sin(a) * this.width;
    const dx = ex - ax;
    const dz = ez - az;
    const len2 = dx * dx + dz * dz;
    if (len2 < 0.0001) return;
    let t = ((pos.x - ax) * dx + (pos.z - az) * dz) / len2;
    t = Math.max(0, Math.min(1, t));
    const cx = ax + t * dx;
    const cz = az + t * dz;
    const px = pos.x - cx;
    const pz = pos.z - cz;
    const d2 = px * px + pz * pz;
    const r2 = radius * radius;
    if (d2 < r2) {
      const d = Math.sqrt(d2);
      if (d > 0.0001) {
        const push = (radius - d) / d;
        pos.x += px * push;
        pos.z += pz * push;
      } else {
        const nx = -dz;
        const nz = dx;
        const nl = Math.hypot(nx, nz);
        if (nl > 0.0001) {
          pos.x += (nx / nl) * radius;
          pos.z += (nz / nl) * radius;
        }
      }
    }
  }
}

export interface ArenaWorldData {
  colliders: ColliderBox[];
  solids: THREE.Object3D[];
  floorPlates: FloorPlate[];
  ladders: LadderDef[];
  doors: ArenaDoor[];
  jumpPads: JumpPadDef[];
  updateDust: (dt: number, focusPos: THREE.Vector3) => void;
  textures: {
    coin: THREE.CanvasTexture;
    blood: THREE.CanvasTexture;
    footprint: THREE.CanvasTexture;
    smoke: THREE.CanvasTexture;
    flame: THREE.CanvasTexture;
    spark: THREE.CanvasTexture;
    bloodPart: THREE.CanvasTexture;
  };
}

/**
 * Generates Dust 2 photographic bump + roughness maps exactly matching Strike Mobile FPS.
 */
function createSurfaceDetailMaps(
  img: HTMLImageElement,
  aniso: number
): {
  colorMap: THREE.Texture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const maxDim = 256;
  const w = Math.min(maxDim, img.naturalWidth || img.width || 128);
  const h = Math.min(maxDim, img.naturalHeight || img.height || 128);
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = w;
  srcCanvas.height = h;
  const sctx = srcCanvas.getContext('2d')!;
  sctx.drawImage(img, 0, 0, w, h);
  const srcData = sctx.getImageData(0, 0, w, h).data;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext('2d')!;
  const bumpImg = bctx.createImageData(w, h);
  const bDst = bumpImg.data;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rctx = roughCanvas.getContext('2d')!;
  const roughImg = rctx.createImageData(w, h);
  const rDst = roughImg.data;

  const lum = (x: number, y: number) => {
    const xx = (x + w) % w;
    const yy = (y + h) % h;
    const idx = (yy * w + xx) * 4;
    return srcData[idx] * 0.299 + srcData[idx + 1] * 0.587 + srcData[idx + 2] * 0.114;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = lum(x, y);
      const cSmooth =
        (c * 4 +
          lum(x + 1, y) +
          lum(x - 1, y) +
          lum(x, y + 1) +
          lum(x, y - 1)) /
        8;
      const gx = lum(x + 1, y) - lum(x - 1, y);
      const gy = lum(x, y + 1) - lum(x, y - 1);
      const edge = Math.min(28, Math.hypot(gx, gy) * 0.18);
      const bVal = Math.max(0, Math.min(255, Math.round(cSmooth * 0.65 + 48 - edge * 0.2)));
      const rVal = Math.max(188, Math.min(246, Math.round(234 - cSmooth * 0.16 + edge * 0.28)));
      const idx = (y * w + x) * 4;
      bDst[idx] = bVal;
      bDst[idx + 1] = bVal;
      bDst[idx + 2] = bVal;
      bDst[idx + 3] = 255;

      rDst[idx] = rVal;
      rDst[idx + 1] = rVal;
      rDst[idx + 2] = rVal;
      rDst[idx + 3] = 255;
    }
  }
  bctx.putImageData(bumpImg, 0, 0);
  rctx.putImageData(roughImg, 0, 0);

  const colorMap = new THREE.Texture(img);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = colorMap.wrapT = THREE.RepeatWrapping;
  colorMap.magFilter = THREE.LinearFilter;
  colorMap.minFilter = THREE.LinearMipmapLinearFilter;
  colorMap.generateMipmaps = true;
  colorMap.anisotropy = aniso;
  colorMap.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.magFilter = THREE.LinearFilter;
  bumpMap.minFilter = THREE.LinearMipmapLinearFilter;
  bumpMap.generateMipmaps = true;
  bumpMap.anisotropy = aniso;
  bumpMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.generateMipmaps = true;
  roughnessMap.anisotropy = aniso;
  roughnessMap.needsUpdate = true;

  return { colorMap, bumpMap, roughnessMap };
}

function makeFallbackTextureSet(r: number, g: number, b: number, aniso: number): TextureSet {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 900; i++) {
    const d = ((Math.random() - 0.5) * 28) | 0;
    ctx.fillStyle = `rgb(${Math.max(0, Math.min(255, r + d))},${Math.max(0, Math.min(255, g + d))},${Math.max(0, Math.min(255, b + d))})`;
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = aniso;
  const bump = new THREE.CanvasTexture(c);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return {
    map,
    bumpMap: bump,
    roughnessMap: bump,
    roughness: 0.9,
    metalness: 0.03,
    bumpScale: 0.03,
  };
}

function makeGraffitiTex(text: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 256);
  for (let i = 0; i < 30; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 256;
    const r = 2 + Math.random() * 8;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.28 + Math.random() * 0.45;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 0.92;
  ctx.font = 'bold 96px Impact,"Arial Black",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.lineWidth = 8;
  ctx.strokeText(text, 256, 130);
  ctx.fillStyle = color;
  ctx.fillText(text, 256, 130);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeBloodTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(150,5,5,1)');
  grad.addColorStop(0.45, 'rgba(95,0,0,0.85)');
  grad.addColorStop(1, 'rgba(40,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeFootprintTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(30,20,10,0.65)';
  ctx.beginPath();
  ctx.ellipse(32, 40, 10, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(32, 18, 8, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSmokeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(220,220,220,0.85)');
  grad.addColorStop(0.5, 'rgba(180,180,180,0.45)');
  grad.addColorStop(1, 'rgba(140,140,140,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeFlameTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,180,1)');
  grad.addColorStop(0.25, 'rgba(255,200,60,0.95)');
  grad.addColorStop(0.55, 'rgba(255,110,20,0.75)');
  grad.addColorStop(0.85, 'rgba(180,40,10,0.3)');
  grad.addColorStop(1, 'rgba(60,10,5,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSparkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,220,1)');
  grad.addColorStop(0.4, 'rgba(255,200,80,0.9)');
  grad.addColorStop(1, 'rgba(255,100,20,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeBloodParticleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(180,10,10,1)');
  grad.addColorStop(1, 'rgba(80,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeCoinTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, '#ffed88');
  grad.addColorStop(0.6, '#ffc32a');
  grad.addColorStop(1, '#aa7700');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(32, 32, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff8cc';
  ctx.font = 'bold 36px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('$', 32, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Sky dome matching Strike Mobile FPS Dust 2 atmospheric gradient (natural contrast, no blown-out glow).
 */
function createDesertSkyDome(sunDir: THREE.Vector3): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(280, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uZenith: { value: new THREE.Color(0x4b7db8) },
      uMidSky: { value: new THREE.Color(0x8db2d4) },
      uHorizon: { value: new THREE.Color(0xdcc6a4) },
      uGround: { value: new THREE.Color(0x9e8462) },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform vec3 uZenith;
      uniform vec3 uMidSky;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      varying vec3 vWorldDir;
      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = dir.y;
        vec3 col = mix(uGround, uHorizon, smoothstep(-0.18, 0.04, h));
        col = mix(col, uMidSky, smoothstep(0.02, 0.32, h));
        col = mix(col, uZenith, smoothstep(0.28, 0.88, h));
        float sunAmt = max(dot(dir, uSunDir), 0.0);
        col += vec3(1.0, 0.90, 0.72) * pow(sunAmt, 14.0) * 0.25;
        col += vec3(1.0, 0.96, 0.88) * smoothstep(0.9965, 0.9994, sunAmt) * 0.95;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(skyGeo, skyMat);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  return mesh;
}

function createDustParticles(): { points: THREE.Points; basePositions: Float32Array } {
  const count = 150;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 76;
    positions[i * 3 + 1] = 0.5 + Math.random() * 9.5;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 76;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  g.addColorStop(0, 'rgba(255,244,218,0.8)');
  g.addColorStop(1, 'rgba(255,244,218,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const sprite = new THREE.CanvasTexture(c);
  sprite.colorSpace = THREE.SRGBColorSpace;

  const mat = new THREE.PointsMaterial({
    map: sprite,
    size: 0.2,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    color: 0xf4dec0,
  });
  const points = new THREE.Points(geo, mat);
  points.raycast = () => {};
  points.frustumCulled = false;
  return { points, basePositions: new Float32Array(positions) };
}

/**
 * Generates an organic jagged desert rock geometry by perturbing icosahedron/dodecahedron
 * vertices along shared spatial hash coordinates (no gaps/cracks between shared vertices).
 */
function createDesertRockGeometry(seed: number): THREE.BufferGeometry {
  const geo = new THREE.DodecahedronGeometry(1, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n1 = Math.sin(x * 3.7 + seed) * Math.cos(z * 4.1 + seed * 1.3);
    const n2 = Math.sin(y * 5.2 - x * 2.9 + seed * 0.7);
    const disp = 0.82 + n1 * 0.16 + n2 * 0.12;
    const flatBottom = y < -0.25 ? 0.62 : 1.0;
    pos.setXYZ(i, x * disp, y * disp * flatBottom, z * disp);
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export function buildWaveArena(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  audio: WaveAudioEngine,
  dtexImages: Record<string, HTMLImageElement>,
  isSoftwareGl: boolean
): ArenaWorldData {
  const colliders: ColliderBox[] = [];
  const solids: THREE.Object3D[] = [];
  const floorPlates: FloorPlate[] = [];
  const ladders: LadderDef[] = [];
  const doors: ArenaDoor[] = [];
  const jumpPads: JumpPadDef[] = [];

  const maxAniso = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4;
  const aniso = Math.min(isSoftwareGl ? 2 : 16, maxAniso);

  const buildTexSet = (key: string, fallbackRgb: [number, number, number], roughness: number, metalness: number, bumpScale: number): TextureSet => {
    const img = dtexImages[key];
    if (!img || !img.complete || img.naturalWidth === 0) {
      return makeFallbackTextureSet(fallbackRgb[0], fallbackRgb[1], fallbackRgb[2], aniso);
    }
    try {
      const { colorMap, bumpMap, roughnessMap } = createSurfaceDetailMaps(img, aniso);
      return { map: colorMap, bumpMap, roughnessMap, roughness, metalness, bumpScale };
    } catch {
      return makeFallbackTextureSet(fallbackRgb[0], fallbackRgb[1], fallbackRgb[2], aniso);
    }
  };

  // Authentic Dust 2 Texture Palette (tuned bumpScale to eliminate grazing-angle shimmer)
  const sandRoadSet = buildTexSet('dtex18', [196, 174, 138], 0.96, 0.02, 0.024);
  const sandOuterSet = buildTexSet('dtex5', [190, 166, 128], 0.98, 0.01, 0.022);
  const sandWallSet = buildTexSet('dtex4', [186, 164, 132], 0.94, 0.03, 0.026);
  const sandWindowWallSet = buildTexSet('dtex22', [176, 154, 124], 0.94, 0.03, 0.026);
  const concreteSet = buildTexSet('dtex13', [152, 148, 140], 0.9, 0.05, 0.022);
  const crateMilSet = buildTexSet('dtex10', [122, 114, 90], 0.86, 0.06, 0.024);
  const crateSandSet = buildTexSet('dtex14', [165, 138, 102], 0.88, 0.04, 0.024);
  const rockSandSet = buildTexSet('dtex8', [168, 145, 114], 0.96, 0.03, 0.042);
  const doorWoodSet = buildTexSet('dtex16', [145, 110, 74], 0.86, 0.04, 0.024);

  // Sunlit Mobile FPS Sky Dome
  const sunDir = new THREE.Vector3(24, 42, 16).normalize();
  scene.add(createDesertSkyDome(sunDir));

  // Main Ground segments around the basement hole (Dust 2 textured pavement/sand + bump + roughness)
  const makeGroundSeg = (cx: number, cz: number, w: number, d: number, set: TextureSet) => {
    const map = set.map.clone();
    map.needsUpdate = true;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(Math.max(1, w / 4.5), Math.max(1, d / 4.5));
    map.anisotropy = aniso;

    const bump = set.bumpMap.clone();
    bump.needsUpdate = true;
    bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
    bump.repeat.copy(map.repeat);
    bump.anisotropy = aniso;

    const rough = set.roughnessMap.clone();
    rough.needsUpdate = true;
    rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
    rough.repeat.copy(map.repeat);
    rough.anisotropy = aniso;

    const mat = new THREE.MeshStandardMaterial({
      map,
      bumpMap: bump,
      bumpScale: set.bumpScale,
      roughnessMap: rough,
      roughness: set.roughness,
      metalness: set.metalness,
      envMapIntensity: 0.36,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(cx, 0, cz);
    m.receiveShadow = !isSoftwareGl;
    scene.add(m);
    solids.push(m);
  };

  // Non-overlapping inner arena pavement segments strictly bounded to [-43.5, +43.5] around the basement hole [6..14] x [-6..2]
  makeGroundSeg(-18.75, 0, 49.5, 87, sandRoadSet);
  makeGroundSeg(28.75, 0, 29.5, 87, sandRoadSet);
  makeGroundSeg(10, -24.75, 8, 37.5, sandRoadSet);
  makeGroundSeg(10, 22.75, 8, 41.5, sandRoadSet);

  // Non-overlapping outer desert plains strictly outside [-43.5, +43.5] (zero coplanar Z-fighting)
  const makeOuterSkirt = (sx: number, sz: number, sw: number, sd: number) => {
    const map = sandOuterSet.map.clone();
    map.needsUpdate = true;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(Math.max(1, sw / 6.5), Math.max(1, sd / 6.5));
    map.anisotropy = aniso;

    const bump = sandOuterSet.bumpMap.clone();
    bump.needsUpdate = true;
    bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
    bump.repeat.copy(map.repeat);
    bump.anisotropy = aniso;

    const mat = new THREE.MeshStandardMaterial({
      map,
      bumpMap: bump,
      bumpScale: 0.02,
      roughness: 0.96,
      metalness: 0.01,
      envMapIntensity: 0.28,
    });
    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(sw, sd), mat);
    skirt.rotation.x = -Math.PI / 2;
    skirt.position.set(sx, 0, sz);
    skirt.receiveShadow = !isSoftwareGl;
    skirt.raycast = () => {};
    scene.add(skirt);
  };
  makeOuterSkirt(0, -106.75, 340, 126.5);
  makeOuterSkirt(0, 106.75, 340, 126.5);
  makeOuterSkirt(-106.75, 0, 126.5, 87);
  makeOuterSkirt(106.75, 0, 126.5, 87);

  // Ground Rocks & Surrounding Sandstone Outcrops (InstancedMesh, non-blocking to center lanes)
  const rockGeoA = createDesertRockGeometry(1.7);
  const rockMat = new THREE.MeshStandardMaterial({
    map: rockSandSet.map,
    bumpMap: rockSandSet.bumpMap,
    bumpScale: 0.06,
    roughnessMap: rockSandSet.roughnessMap,
    roughness: 0.95,
    metalness: 0.03,
    envMapIntensity: 0.34,
  });

  // Outer desert canyon boulders (54 large natural rock formations outside ±45 perimeter)
  const outerRocks = new THREE.InstancedMesh(rockGeoA, rockMat, 54);
  const dummy = new THREE.Object3D();
  const cTint = new THREE.Color();
  for (let i = 0; i < 54; i++) {
    const ang = (i / 54) * Math.PI * 2 + Math.sin(i * 1.9) * 0.06;
    const dist = 50 + (i % 6) * 11 + Math.abs(Math.sin(i * 2.7)) * 10;
    const sx = 2.6 + (i % 4) * 1.85;
    const sy = 1.2 + (i % 3) * 1.15;
    const sz = 2.4 + ((i + 2) % 4) * 1.7;
    dummy.position.set(Math.cos(ang) * dist, sy * 0.34, Math.sin(ang) * dist);
    dummy.rotation.set(Math.sin(i) * 0.14, ang + i * 0.57, Math.cos(i) * 0.12);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    outerRocks.setMatrixAt(i, dummy.matrix);
    const shade = 0.74 + ((i * 17) % 24) / 100;
    cTint.setRGB(shade, shade * 0.94, shade * 0.84);
    outerRocks.setColorAt(i, cTint);
  }
  outerRocks.instanceMatrix.needsUpdate = true;
  if (outerRocks.instanceColor) outerRocks.instanceColor.needsUpdate = true;
  outerRocks.castShadow = !isSoftwareGl;
  outerRocks.receiveShadow = !isSoftwareGl;
  outerRocks.computeBoundingSphere();
  outerRocks.raycast = () => {};
  scene.add(outerRocks);

  // Inner arena ground rocks & rubble along perimeter walls and cover edges (never blocking walkways, doors, or ladders)
  const innerRockSpots: Array<[number, number, number, number]> = [
    [-38.8, -38.2, 1.35, 0.75],
    [-37.5, -39.2, 0.85, 0.45],
    [38.6, -38.4, 1.4, 0.8],
    [37.2, -39.0, 0.75, 0.42],
    [-38.6, 38.4, 1.3, 0.7],
    [38.5, 38.6, 1.45, 0.8],
    [-39.2, -26.5, 0.95, 0.55],
    [-39.4, -12.0, 0.85, 0.48],
    [-39.1, 6.0, 0.9, 0.5],
    [-39.2, 26.5, 1.0, 0.52],
    [39.2, -28.0, 0.95, 0.52],
    [39.3, -10.5, 0.85, 0.48],
    [39.1, 4.5, 0.95, 0.52],
    [39.2, 31.0, 1.05, 0.58],
    [-28.5, -39.4, 0.9, 0.48],
    [-6.0, -39.3, 0.85, 0.44],
    [12.0, -39.4, 0.95, 0.5],
    [29.5, -39.3, 1.05, 0.54],
    [-28.5, 39.3, 0.95, 0.5],
    [-7.5, 39.4, 0.85, 0.44],
    [12.5, 39.3, 1.0, 0.52],
    [29.0, 39.4, 0.9, 0.48],
    // Accent stones beside crates & bunker walls
    [-22.2, -12.8, 0.42, 0.25],
    [-14.2, -18.5, 0.46, 0.26],
    [24.6, 14.2, 0.52, 0.28],
    [16.2, 21.8, 0.44, 0.24],
    [-26.2, 13.8, 0.46, 0.25],
    [-31.2, 1.8, 0.44, 0.26],
    [27.4, -6.5, 0.48, 0.26],
    [33.2, 12.0, 0.46, 0.26],
    [-7.4, -4.5, 0.38, 0.22],
    [7.4, 16.5, 0.42, 0.24],
  ];
  const innerRocks = new THREE.InstancedMesh(rockGeoA, rockMat, innerRockSpots.length);
  innerRockSpots.forEach(([rx, rz, rw, rh], idx) => {
    dummy.position.set(rx, rh * 0.36, rz);
    dummy.rotation.set(idx * 0.31, idx * 1.17, (idx % 3) * 0.18);
    dummy.scale.set(rw, rh, rw * (0.85 + (idx % 3) * 0.14));
    dummy.updateMatrix();
    innerRocks.setMatrixAt(idx, dummy.matrix);
    const shade = 0.76 + ((idx * 13) % 22) / 100;
    cTint.setRGB(shade, shade * 0.94, shade * 0.86);
    innerRocks.setColorAt(idx, cTint);
  });
  innerRocks.instanceMatrix.needsUpdate = true;
  if (innerRocks.instanceColor) innerRocks.instanceColor.needsUpdate = true;
  innerRocks.castShadow = !isSoftwareGl;
  innerRocks.receiveShadow = !isSoftwareGl;
  innerRocks.computeBoundingSphere();
  innerRocks.raycast = () => {};
  scene.add(innerRocks);

  // Basement floor (Dust 2 concrete texture, moody underground contrast)
  const basMap = concreteSet.map.clone();
  basMap.needsUpdate = true;
  basMap.wrapS = basMap.wrapT = THREE.RepeatWrapping;
  basMap.repeat.set(7, 7);
  basMap.anisotropy = aniso;
  const basBump = concreteSet.bumpMap.clone();
  basBump.needsUpdate = true;
  basBump.wrapS = basBump.wrapT = THREE.RepeatWrapping;
  basBump.repeat.set(7, 7);
  const basFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(28, 28),
    new THREE.MeshStandardMaterial({
      map: basMap,
      bumpMap: basBump,
      bumpScale: 0.036,
      color: 0x7c7a76,
      roughness: 0.9,
      metalness: 0.05,
      envMapIntensity: 0.3,
    })
  );
  basFloor.rotation.x = -Math.PI / 2;
  basFloor.position.set(0, BASEMENT.y, 0);
  basFloor.receiveShadow = !isSoftwareGl;
  scene.add(basFloor);
  solids.push(basFloor);
  floorPlates.push({ minX: -14, maxX: 14, minZ: -14, maxZ: 14, y: BASEMENT.y });

  const pickPair = (name?: string): TextureSet | null => {
    const src =
      name === 'brick'
        ? sandWallSet
        : name === 'brick2'
          ? sandWindowWallSet
          : name === 'concrete'
            ? concreteSet
            : name === 'wood'
              ? crateSandSet
              : name === 'mil'
                ? crateMilSet
                : null;
    if (!src) return null;
    const map = src.map.clone();
    map.needsUpdate = true;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = aniso;

    const bumpMap = src.bumpMap.clone();
    bumpMap.needsUpdate = true;
    bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.anisotropy = aniso;

    const roughnessMap = src.roughnessMap.clone();
    roughnessMap.needsUpdate = true;
    roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.anisotropy = aniso;

    return {
      map,
      bumpMap,
      roughnessMap,
      roughness: src.roughness,
      metalness: src.metalness,
      bumpScale: src.bumpScale,
    };
  };

  const addBox = (
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color = 0xffffff,
    opts: { tex?: string; y0?: number; standable?: boolean; visualOnly?: boolean } = {}
  ) => {
    const y0 = opts.y0 !== undefined ? opts.y0 : 0;
    const texInfo = opts.tex ? pickPair(opts.tex) : null;
    if (texInfo) {
      const repX = Math.max(1, Math.max(w, d) / 3.4);
      const repY = Math.max(1, h / 3.4);
      texInfo.map.repeat.set(repX, repY);
      texInfo.bumpMap.repeat.set(repX, repY);
      texInfo.roughnessMap.repeat.set(repX, repY);
    }
    const mat = new THREE.MeshStandardMaterial({
      color,
      map: texInfo?.map ?? null,
      bumpMap: texInfo?.bumpMap ?? null,
      bumpScale: texInfo ? texInfo.bumpScale : 0,
      roughnessMap: texInfo?.roughnessMap ?? null,
      roughness: texInfo ? texInfo.roughness : 0.86,
      metalness: texInfo ? texInfo.metalness : 0.04,
      envMapIntensity: 0.42,
    });
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y0 + h / 2, z);
    m.castShadow = !isSoftwareGl;
    m.receiveShadow = !isSoftwareGl;
    scene.add(m);
    if (!opts.visualOnly) {
      colliders.push({ minX: x - w / 2, maxX: x + w / 2, minY: y0, maxY: y0 + h, minZ: z - d / 2, maxZ: z + d / 2 });
      solids.push(m);
      floorPlates.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, y: y0 + h });
    }
    return m;
  };

  // Exact arena geometry from WAVE SHOOTER — CS STYLE, skinned with Dust 2 PBR textures (zero coplanar overlaps)
  addBox(0, -42, 87, 9, 3, 0xeae2d2, { tex: 'concrete' });
  addBox(0, 42, 87, 9, 3, 0xeae2d2, { tex: 'concrete' });
  addBox(-42, 0, 3, 9, 80.96, 0xf2e9da, { tex: 'brick' });
  addBox(42, 0, 3, 9, 80.96, 0xf2e9da, { tex: 'brick' });
  addBox(-6, 6, 2, 5, 26, 0xf2e9da, { tex: 'brick' });
  addBox(6, 6, 2, 5, 26, 0xeee5d5, { tex: 'brick2' });
  addBox(-20, -14, 4, 3.5, 4, 0xf2ebdf, { tex: 'wood' });
  addBox(-16, -17, 4, 3.5, 4, 0xebe3d4, { tex: 'mil' });
  addBox(-20, -19, 4, 3.5, 4, 0xf2ebdf, { tex: 'wood' });
  addBox(22, 16, 5, 4, 5, 0xf0e7d8, { tex: 'brick' });
  addBox(18, 20, 4, 3, 4, 0xe8dfd0, { tex: 'brick2' });
  addBox(-24, 12, 4, 3, 4, 0xefe7da, { tex: 'mil' });
  addBox(24, -24, 14, 7, 14, 0xf2e9da, { tex: 'brick', standable: true });
  addBox(24, -31.0, 14, 0.6, 0.4, 0xe5dccb, { tex: 'brick', y0: 7 });
  addBox(24, -17.0, 14, 0.6, 0.4, 0xe5dccb, { tex: 'brick', y0: 7 });
  addBox(17.0, -24, 0.4, 0.6, 13.56, 0xe5dccb, { tex: 'brick', y0: 7 });
  addBox(31.0, -24, 0.4, 0.6, 13.56, 0xe5dccb, { tex: 'brick', y0: 7 });
  addBox(-24, 20, 10, 4, 10, 0xe8e1d5, { tex: 'concrete', standable: true });
  addBox(-24, 24.8, 10, 0.5, 0.4, 0xded6c8, { tex: 'concrete', y0: 4 });
  addBox(-24, 15.2, 10, 0.5, 0.4, 0xded6c8, { tex: 'concrete', y0: 4 });
  addBox(-28.8, 20, 0.4, 0.5, 9.16, 0xded6c8, { tex: 'concrete', y0: 4 });
  addBox(-19.2, 20, 0.4, 0.5, 9.16, 0xded6c8, { tex: 'concrete', y0: 4 });
  addBox(-15, -35, 8, 6, 8, 0xf2e9da, { tex: 'brick', standable: true });
  addBox(-15, -38.7, 8, 0.5, 0.4, 0xe5dccb, { tex: 'brick', y0: 6 });
  addBox(-15, -31.3, 8, 0.5, 0.4, 0xe5dccb, { tex: 'brick', y0: 6 });
  addBox(-18.7, -35, 0.4, 0.5, 6.96, 0xe5dccb, { tex: 'brick', y0: 6 });
  addBox(-11.3, -35, 0.4, 0.5, 6.96, 0xe5dccb, { tex: 'brick', y0: 6 });
  addBox(0, -22, 10, 2.2, 2, 0xeee5d6, { tex: 'brick' });
  addBox(0, 22, 10, 2.2, 2, 0xeae1d2, { tex: 'brick2' });
  addBox(-26, 27.01, 2, 4, 3.98, 0xeee5d6, { tex: 'brick' });
  addBox(26, -4, 2, 4, 14, 0xeae1d2, { tex: 'brick2' });
  addBox(14, -6, 6, 3, 2, 0xe2dbd0, { tex: 'concrete' });
  addBox(-30, 0, 2, 3, 6, 0xeee5d6, { tex: 'brick' });
  addBox(-12, -30, 6, 3, 2, 0xefe7da, { tex: 'wood' });
  addBox(32, 10, 2, 4, 10, 0xeae1d2, { tex: 'brick2' });
  addBox(-36, -18, 10, 2, 0.3, 0xede5d6, { tex: 'wood' });
  addBox(-36, -22, 10, 2, 0.3, 0xede5d6, { tex: 'wood' });
  addBox(36, 22, 0.3, 2, 10, 0xede5d6, { tex: 'wood' });
  addBox(36, 26, 0.3, 2, 10, 0xede5d6, { tex: 'wood' });
  addBox(5.5, -2, 0.4, 0.2, 8.4, 0x565a60, { tex: 'concrete' });
  addBox(14.5, -2, 0.4, 0.2, 8.4, 0x565a60, { tex: 'concrete' });
  addBox(10, -6.5, 8.4, 0.2, 0.4, 0x565a60, { tex: 'concrete' });
  addBox(10, 2.5, 8.4, 0.2, 0.4, 0x565a60, { tex: 'concrete' });

  const addBasementWall = (x: number, z: number, w: number, d: number) => {
    const tex = pickPair('concrete');
    if (tex) {
      tex.map.repeat.set(Math.max(1, Math.max(w, d) / 3), 1);
      tex.bumpMap.repeat.set(Math.max(1, Math.max(w, d) / 3), 1);
      tex.roughnessMap.repeat.set(Math.max(1, Math.max(w, d) / 3), 1);
    }
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, 2.8, d),
      new THREE.MeshStandardMaterial({
        color: 0x707274,
        map: tex?.map ?? null,
        bumpMap: tex?.bumpMap ?? null,
        bumpScale: 0.024,
        roughnessMap: tex?.roughnessMap ?? null,
        roughness: 0.88,
        metalness: 0.05,
        envMapIntensity: 0.3,
      })
    );
    m.position.set(x, BASEMENT.y + 1.4, z);
    m.castShadow = !isSoftwareGl;
    m.receiveShadow = !isSoftwareGl;
    scene.add(m);
    colliders.push({ minX: x - w / 2, maxX: x + w / 2, minY: BASEMENT.y, maxY: BASEMENT.y + 2.8, minZ: z - d / 2, maxZ: z + d / 2 });
    solids.push(m);
  };
  addBasementWall(-14, 0, 0.5, 28);
  addBasementWall(14, 0, 0.5, 28);
  addBasementWall(0, -14, 27.46, 0.5);
  addBasementWall(0, 14, 27.46, 0.5);
  addBox(-8.03, -8, 2, 2, 2, 0xd8c3a5, { tex: 'mil', y0: -3, standable: true });
  addBox(-5.97, -8, 2, 2, 2, 0xd8c3a5, { tex: 'wood', y0: -3, standable: true });
  addBox(8, 8, 2, 2, 2, 0xd8c3a5, { tex: 'mil', y0: -3, standable: true });

  // 4 Metal Ladders (PBR steel)
  const railMat = new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.38, metalness: 0.82, envMapIntensity: 0.6 });
  const rungMat = new THREE.MeshStandardMaterial({ color: 0x858e96, roughness: 0.3, metalness: 0.88, envMapIntensity: 0.7 });
  const addMetalLadder = (
    x: number,
    z: number,
    fromY: number,
    toY: number,
    facingAngle: number,
    topExit: { x: number; y: number; z: number },
    exitDir: { x: number; z: number }
  ) => {
    const H = toY - fromY;
    const g = new THREE.Group();
    const railGeo = new THREE.BoxGeometry(0.08, H, 0.08);
    const railL = new THREE.Mesh(railGeo, railMat);
    railL.position.set(-0.28, H / 2, 0);
    railL.castShadow = !isSoftwareGl;
    g.add(railL);
    const railR = new THREE.Mesh(railGeo, railMat);
    railR.position.set(0.28, H / 2, 0);
    railR.castShadow = !isSoftwareGl;
    g.add(railR);

    const rungCount = Math.max(4, Math.floor(H / 0.4));
    const rungGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.56, 8);
    for (let i = 0; i < rungCount; i++) {
      const t = (i + 0.5) / rungCount;
      const rung = new THREE.Mesh(rungGeo, rungMat);
      rung.rotation.z = Math.PI / 2;
      rung.position.set(0, t * H, 0);
      rung.castShadow = !isSoftwareGl;
      g.add(rung);
    }
    const mountGeo = new THREE.BoxGeometry(0.14, 0.14, 0.3);
    for (let i = 0; i < 4; i++) {
      const t = (i + 0.5) / 4;
      const mL = new THREE.Mesh(mountGeo, railMat);
      mL.position.set(-0.28, t * H, 0.15);
      g.add(mL);
      const mR = new THREE.Mesh(mountGeo, railMat);
      mR.position.set(0.28, t * H, 0.15);
      g.add(mR);
    }
    g.position.set(x, fromY, z);
    g.rotation.y = facingAngle;
    scene.add(g);
    ladders.push({ x, z, fromY, toY, radius: 1.0, topExit, exitDir });
  };
  addMetalLadder(13.3, 8, BASEMENT.y, 0, -Math.PI / 2, { x: 11.5, y: 0, z: 8 }, { x: -1, z: 0 });
  addMetalLadder(24, -16.7, 0, 7.4, 0, { x: 24, y: 7, z: -18.5 }, { x: 0, z: -1 });
  addMetalLadder(-18.7, 20, 0, 4.4, Math.PI / 2, { x: -20.5, y: 4, z: 20 }, { x: -1, z: 0 });
  addMetalLadder(-15, -30.7, 0, 6.4, 0, { x: -15, y: 6, z: -32.5 }, { x: 0, z: -1 });

  // 4 Jump Pads
  const addJumpPad = (x: number, z: number, force: number, baseY = 0) => {
    const g = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.78, 0.9, 0.15, 20),
      new THREE.MeshStandardMaterial({ color: 0x2a241b, roughness: 0.65, metalness: 0.4, envMapIntensity: 0.4 })
    );
    base.position.y = 0.075;
    base.receiveShadow = !isSoftwareGl;
    g.add(base);
    const disk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, 0.16, 20),
      new THREE.MeshStandardMaterial({ color: 0xe87b1e, emissive: 0xcc4400, emissiveIntensity: 0.45, roughness: 0.38, metalness: 0.45 })
    );
    disk.position.y = 0.15;
    disk.castShadow = !isSoftwareGl;
    g.add(disk);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.66, 0.05, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xffcc55, transparent: true, opacity: 0.65 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.24;
    g.add(ring);
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.55, 12), new THREE.MeshBasicMaterial({ color: 0xffcc55 }));
    arrow.position.y = 0.65;
    g.add(arrow);
    g.position.set(x, baseY, z);
    scene.add(g);
    jumpPads.push({ x, z, force, group: g, arrow, cooldown: 0, baseY });
  };
  addJumpPad(0, 12, 24, 0);
  addJumpPad(10, -10, 22, 0);
  addJumpPad(30, -30, 26, 0);
  addJumpPad(11, 10, -20, BASEMENT.y);

  // 7 Graffiti Murals
  const addGraffiti = (x: number, y: number, z: number, w: number, h: number, rotY: number, text: string, color: string) => {
    const tex = makeGraffitiTex(text, color);
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    );
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    scene.add(m);
  };
  addGraffiti(-20, 3.5, -40.45, 6, 3, 0, 'SKULL', '#ff2222');
  addGraffiti(15, 3.5, -40.45, 5, 2.5, 0, 'GG', '#ffdd22');
  addGraffiti(20, 3.5, 40.45, 6, 3, Math.PI, 'NO ENTRY', '#22ddff');
  addGraffiti(-15, 4, 40.45, 5, 2.5, Math.PI, 'BOOM', '#ff6600');
  addGraffiti(-40.45, 3.5, -10, 5, 2.5, Math.PI / 2, 'CS', '#aaff22');
  addGraffiti(40.45, 3.5, 15, 5, 2.5, -Math.PI / 2, 'RUSH', '#ff22aa');
  addGraffiti(24, 3.5, -16.95, 5, 2.5, 0, 'ROOF', '#44ff44');

  // 3 Doors + Door Frames (Dust 2 crate/wood texture)
  doors.push(new ArenaDoor(scene, doorWoodSet.map, doorWoodSet.bumpMap, audio, -30, 12, Math.PI / 2, 2.4, 2.6));
  doors.push(new ArenaDoor(scene, doorWoodSet.map, doorWoodSet.bumpMap, audio, 30, -18, -Math.PI / 2, 2.4, 2.6));
  doors.push(new ArenaDoor(scene, doorWoodSet.map, doorWoodSet.bumpMap, audio, -8, -20, 0, 2.4, 2.6));

  const addDoorFrame = (x: number, z: number, angle: number) => {
    const tex = pickPair('wood');
    const mat = new THREE.MeshStandardMaterial({
      color: 0x9b7952,
      map: tex?.map ?? null,
      bumpMap: tex?.bumpMap ?? null,
      bumpScale: 0.022,
      roughness: 0.82,
      metalness: 0.04,
      envMapIntensity: 0.38,
    });
    const fr = new THREE.Group();
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.3, 0.3), mat);
    top.position.y = 2.75;
    fr.add(top);
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.59, 0.3), mat);
    l.position.set(-1.25, 1.295, 0);
    fr.add(l);
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.59, 0.3), mat);
    r.position.set(1.25, 1.295, 0);
    fr.add(r);
    fr.position.set(x, 0, z);
    fr.rotation.y = angle;
    scene.add(fr);
  };
  addDoorFrame(-30, 12, Math.PI / 2);
  addDoorFrame(30, -18, -Math.PI / 2);
  addDoorFrame(-8, -20, 0);

  // Subtle floating dust particles in sunlight
  const dust = createDustParticles();
  if (!isSoftwareGl) {
    scene.add(dust.points);
  }
  let dustElapsed = 0;

  return {
    colliders,
    solids,
    floorPlates,
    ladders,
    doors,
    jumpPads,
    updateDust(dt: number, focusPos: THREE.Vector3) {
      if (isSoftwareGl) return;
      dustElapsed += dt;
      const posAttr = dust.points.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] = focusPos.x + ((dust.basePositions[i] + dustElapsed * 0.28 - focusPos.x + 114) % 76) - 38;
        arr[i + 1] = dust.basePositions[i + 1] + Math.sin(dustElapsed * 0.6 + i) * 0.16;
        arr[i + 2] = focusPos.z + ((dust.basePositions[i + 2] + dustElapsed * 0.12 - focusPos.z + 114) % 76) - 38;
      }
      posAttr.needsUpdate = true;
    },
    textures: {
      coin: makeCoinTexture(),
      blood: makeBloodTexture(),
      footprint: makeFootprintTexture(),
      smoke: makeSmokeTexture(),
      flame: makeFlameTexture(),
      spark: makeSparkTexture(),
      bloodPart: makeBloodParticleTexture(),
    },
  };
}
