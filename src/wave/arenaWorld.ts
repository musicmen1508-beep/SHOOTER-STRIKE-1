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
      roughness: 0.86,
      metalness: 0.02,
      envMapIntensity: 0.16,
    });
    this.leaf = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.12), dMat);
    this.leaf.castShadow = true;
    this.leaf.receiveShadow = true;
    this.leaf.position.set(width / 2, height / 2, 0);
    this.group.add(this.leaf);

    const braceMat = new THREE.MeshStandardMaterial({
      color: 0x2f343b,
      roughness: 0.56,
      metalness: 0.52,
      envMapIntensity: 0.25,
    });
    const braceTop = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 0.08, 0.14), braceMat);
    braceTop.position.set(width / 2, height * 0.82, 0);
    this.group.add(braceTop);
    const braceBot = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 0.08, 0.14), braceMat);
    braceBot.position.set(width / 2, height * 0.18, 0);
    this.group.add(braceBot);

    const hMat = new THREE.MeshStandardMaterial({ color: 0xd9a845, roughness: 0.4, metalness: 0.72, envMapIntensity: 0.35 });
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

function hash2(x: number, y: number, seed = 1337): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function finalizePbrCanvasMaps(
  colorCanvas: HTMLCanvasElement,
  bumpCanvas: HTMLCanvasElement,
  roughCanvas: HTMLCanvasElement,
  aniso: number,
  roughness: number,
  metalness: number,
  bumpScale: number
): TextureSet {
  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = aniso;
  map.needsUpdate = true;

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

  return { map, bumpMap, roughnessMap, roughness, metalness, bumpScale };
}

function createCanvasTriplet(size = 256) {
  const c = document.createElement('canvas');
  const b = document.createElement('canvas');
  const r = document.createElement('canvas');
  c.width = c.height = b.width = b.height = r.width = r.height = size;
  return {
    size,
    c,
    b,
    r,
    ctx: c.getContext('2d')!,
    btx: b.getContext('2d')!,
    rtx: r.getContext('2d')!,
  };
}

function makeCourtyardTileSet(aniso: number): TextureSet {
  const { size, c, b, r, ctx, btx, rtx } = createCanvasTriplet(256);
  ctx.fillStyle = '#8b95a2';
  ctx.fillRect(0, 0, size, size);
  btx.fillStyle = '#a0a0a0';
  btx.fillRect(0, 0, size, size);
  rtx.fillStyle = '#c8c8c8';
  rtx.fillRect(0, 0, size, size);

  const tiles = 4;
  const tilePx = size / tiles;
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const shade = Math.round((hash2(tx, ty, 11) - 0.5) * 14);
      const cr = 136 + shade;
      const cg = 146 + shade;
      const cb = 158 + shade;
      const x0 = tx * tilePx;
      const y0 = ty * tilePx;
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      ctx.fillRect(x0 + 2, y0 + 2, tilePx - 4, tilePx - 4);

      // Subtle beveled top-left highlight & bottom-right edge
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(x0 + 2, y0 + 2, tilePx - 4, 2);
      ctx.fillRect(x0 + 2, y0 + 2, 2, tilePx - 4);

      const roughTone = 192 + Math.round((hash2(tx, ty, 29) - 0.5) * 26);
      rtx.fillStyle = `rgb(${roughTone},${roughTone},${roughTone})`;
      rtx.fillRect(x0 + 2, y0 + 2, tilePx - 4, tilePx - 4);

      // Crisp mortar/expansion seam
      ctx.fillStyle = '#626c78';
      ctx.fillRect(x0, y0, tilePx, 3);
      ctx.fillRect(x0, y0, 3, tilePx);
      btx.fillStyle = '#484848';
      btx.fillRect(x0, y0, tilePx, 3);
      btx.fillRect(x0, y0, 3, tilePx);
      rtx.fillStyle = '#ececec';
      rtx.fillRect(x0, y0, tilePx, 3);
      rtx.fillRect(x0, y0, 3, tilePx);
    }
  }

  // Fine mineral grain
  for (let i = 0; i < 1600; i++) {
    const px = Math.floor(hash2(i, 1, 7) * size);
    const py = Math.floor(hash2(i, 2, 7) * size);
    const bright = hash2(i, 3, 7) > 0.5;
    ctx.fillStyle = bright ? 'rgba(255,255,255,0.045)' : 'rgba(20,28,38,0.05)';
    ctx.fillRect(px, py, 2, 2);
  }
  return finalizePbrCanvasMaps(c, b, r, aniso, 0.88, 0.04, 0.02);
}

function makeOuterTerrainSet(aniso: number): TextureSet {
  const { size, c, b, r, ctx, btx, rtx } = createCanvasTriplet(256);
  ctx.fillStyle = '#6d7885';
  ctx.fillRect(0, 0, size, size);
  btx.fillStyle = '#888888';
  btx.fillRect(0, 0, size, size);
  rtx.fillStyle = '#dcdcdc';
  rtx.fillRect(0, 0, size, size);

  const step = 64;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const s = Math.round((hash2(x, y, 41) - 0.5) * 10);
      ctx.fillStyle = `rgb(${107 + s},${118 + s},${131 + s})`;
      ctx.fillRect(x + 1, y + 1, step - 2, step - 2);
      ctx.fillStyle = 'rgba(40,48,58,0.22)';
      ctx.fillRect(x, y, step, 2);
      ctx.fillRect(x, y, 2, step);
      btx.fillStyle = '#5c5c5c';
      btx.fillRect(x, y, step, 2);
      btx.fillRect(x, y, 2, step);
    }
  }
  for (let i = 0; i < 1100; i++) {
    const px = Math.floor(hash2(i, 4, 19) * size);
    const py = Math.floor(hash2(i, 5, 19) * size);
    ctx.fillStyle = hash2(i, 6, 19) > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(15,20,28,0.04)';
    ctx.fillRect(px, py, 3, 2);
  }
  return finalizePbrCanvasMaps(c, b, r, aniso, 0.94, 0.02, 0.016);
}

function makeBrickSet(
  baseRgb: [number, number, number],
  mortarHex: string,
  aniso: number,
  seed: number
): TextureSet {
  const { size, c, b, r, ctx, btx, rtx } = createCanvasTriplet(256);
  ctx.fillStyle = mortarHex;
  ctx.fillRect(0, 0, size, size);
  btx.fillStyle = '#404040';
  btx.fillRect(0, 0, size, size);
  rtx.fillStyle = '#ebebeb';
  rtx.fillRect(0, 0, size, size);

  const rows = 8;
  const cols = 4;
  const rowH = size / rows;
  const colW = size / cols;
  const mortar = 3;

  for (let row = 0; row < rows; row++) {
    const offset = row % 2 === 1 ? colW * 0.5 : 0;
    for (let col = -1; col <= cols; col++) {
      const bx = col * colW + offset;
      const by = row * rowH;
      const v = Math.round((hash2(col + 10, row, seed) - 0.5) * 24);
      const cr = Math.max(0, Math.min(255, baseRgb[0] + v));
      const cg = Math.max(0, Math.min(255, baseRgb[1] + Math.round(v * 0.85)));
      const cb = Math.max(0, Math.min(255, baseRgb[2] + Math.round(v * 0.75)));
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      ctx.fillRect(bx + mortar, by + mortar, colW - mortar * 2, rowH - mortar * 2);

      // Subtle architectural top highlight & bottom lip
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(bx + mortar, by + mortar, colW - mortar * 2, 2);
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      ctx.fillRect(bx + mortar, by + rowH - mortar - 2, colW - mortar * 2, 2);

      const bumpTone = 178 + Math.round((hash2(col + 20, row, seed) - 0.5) * 28);
      btx.fillStyle = `rgb(${bumpTone},${bumpTone},${bumpTone})`;
      btx.fillRect(bx + mortar, by + mortar, colW - mortar * 2, rowH - mortar * 2);

      const roughTone = 198 + Math.round((hash2(col + 30, row, seed) - 0.5) * 30);
      rtx.fillStyle = `rgb(${roughTone},${roughTone},${roughTone})`;
      rtx.fillRect(bx + mortar, by + mortar, colW - mortar * 2, rowH - mortar * 2);
    }
  }
  return finalizePbrCanvasMaps(c, b, r, aniso, 0.9, 0.02, 0.028);
}

function makeConcreteSlabSet(aniso: number): TextureSet {
  const { size, c, b, r, ctx, btx, rtx } = createCanvasTriplet(256);
  ctx.fillStyle = '#7c8590';
  ctx.fillRect(0, 0, size, size);
  btx.fillStyle = '#9e9e9e';
  btx.fillRect(0, 0, size, size);
  rtx.fillStyle = '#cccccc';
  rtx.fillRect(0, 0, size, size);

  const panels = 2;
  const pSize = size / panels;
  for (let py = 0; py < panels; py++) {
    for (let px = 0; px < panels; px++) {
      const x0 = px * pSize;
      const y0 = py * pSize;
      const d = Math.round((hash2(px, py, 73) - 0.5) * 10);
      ctx.fillStyle = `rgb(${124 + d},${133 + d},${144 + d})`;
      ctx.fillRect(x0 + 2, y0 + 2, pSize - 4, pSize - 4);
      ctx.fillStyle = '#535b66';
      ctx.fillRect(x0, y0, pSize, 3);
      ctx.fillRect(x0, y0, 3, pSize);
      btx.fillStyle = '#525252';
      btx.fillRect(x0, y0, pSize, 3);
      btx.fillRect(x0, y0, 3, pSize);

      // Architectural form-tie circles
      for (const ox of [24, pSize - 24]) {
        for (const oy of [24, pSize - 24]) {
          ctx.fillStyle = '#59626e';
          ctx.beginPath();
          ctx.arc(x0 + ox, y0 + oy, 3.2, 0, Math.PI * 2);
          ctx.fill();
          btx.fillStyle = '#383838';
          btx.beginPath();
          btx.arc(x0 + ox, y0 + oy, 3.2, 0, Math.PI * 2);
          btx.fill();
        }
      }
    }
  }
  for (let i = 0; i < 1200; i++) {
    const px = Math.floor(hash2(i, 7, 31) * size);
    const py = Math.floor(hash2(i, 8, 31) * size);
    ctx.fillStyle = hash2(i, 9, 31) > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(15,20,25,0.04)';
    ctx.fillRect(px, py, 2, 2);
  }
  return finalizePbrCanvasMaps(c, b, r, aniso, 0.9, 0.04, 0.022);
}

function makeWoodCrateSet(aniso: number): TextureSet {
  const { size, c, b, r, ctx, btx, rtx } = createCanvasTriplet(256);
  ctx.fillStyle = '#976c42';
  ctx.fillRect(0, 0, size, size);
  btx.fillStyle = '#a0a0a0';
  btx.fillRect(0, 0, size, size);
  rtx.fillStyle = '#c4c4c4';
  rtx.fillRect(0, 0, size, size);

  const planks = 6;
  const pH = size / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * pH;
    const v = Math.round((hash2(i, 3, 91) - 0.5) * 18);
    ctx.fillStyle = `rgb(${151 + v},${108 + Math.round(v * 0.78)},${66 + Math.round(v * 0.55)})`;
    ctx.fillRect(0, y + 1, size, pH - 2);
    // Subtle wood grain streaks
    for (let g = 0; g < 6; g++) {
      const gy = y + 4 + hash2(i, g, 97) * (pH - 8);
      ctx.fillStyle = g % 2 === 0 ? 'rgba(55,32,12,0.12)' : 'rgba(255,215,165,0.07)';
      ctx.fillRect(0, gy, size, 1.5);
    }
    ctx.fillStyle = '#4e331b';
    ctx.fillRect(0, y, size, 2);
    btx.fillStyle = '#454545';
    btx.fillRect(0, y, size, 2);
  }

  // Dark steel tactical X-brace & perimeter trim
  const drawSteelBar = (x1: number, y1: number, x2: number, y2: number, lw: number) => {
    ctx.strokeStyle = '#2b313a';
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    btx.strokeStyle = '#e0e0e0';
    btx.lineWidth = lw;
    btx.beginPath();
    btx.moveTo(x1, y1);
    btx.lineTo(x2, y2);
    btx.stroke();

    rtx.strokeStyle = '#707070';
    rtx.lineWidth = lw;
    rtx.beginPath();
    rtx.moveTo(x1, y1);
    rtx.lineTo(x2, y2);
    rtx.stroke();
  };
  drawSteelBar(10, 10, size - 10, size - 10, 14);
  drawSteelBar(size - 10, 10, 10, size - 10, 14);

  ctx.strokeStyle = '#272d36';
  ctx.lineWidth = 24;
  ctx.strokeRect(0, 0, size, size);
  btx.strokeStyle = '#ececec';
  btx.lineWidth = 24;
  btx.strokeRect(0, 0, size, size);
  rtx.strokeStyle = '#686868';
  rtx.lineWidth = 24;
  rtx.strokeRect(0, 0, size, size);

  // Corner steel rivets
  for (const rx of [16, size - 16]) {
    for (const ry of [16, size - 16]) {
      ctx.fillStyle = '#7a8490';
      ctx.beginPath();
      ctx.arc(rx, ry, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return finalizePbrCanvasMaps(c, b, r, aniso, 0.82, 0.1, 0.025);
}

function makeMilCrateSet(aniso: number): TextureSet {
  const { size, c, b, r, ctx, btx, rtx } = createCanvasTriplet(256);
  ctx.fillStyle = '#36463e';
  ctx.fillRect(0, 0, size, size);
  btx.fillStyle = '#909090';
  btx.fillRect(0, 0, size, size);
  rtx.fillStyle = '#8e8e8e';
  rtx.fillRect(0, 0, size, size);

  // Corrugated steel vertical ribs
  const ribs = 8;
  const rw = size / ribs;
  for (let i = 0; i < ribs; i++) {
    const x = i * rw;
    ctx.fillStyle = '#405349';
    ctx.fillRect(x + 4, 14, rw - 10, size - 28);
    ctx.fillStyle = '#24302a';
    ctx.fillRect(x + rw - 6, 14, 4, size - 28);
    btx.fillStyle = '#d4d4d4';
    btx.fillRect(x + 4, 14, rw - 10, size - 28);
    btx.fillStyle = '#464646';
    btx.fillRect(x + rw - 6, 14, 4, size - 28);
  }

  // Reinforced border frame + subtle amber caution stripe
  ctx.strokeStyle = '#1f2824';
  ctx.lineWidth = 22;
  ctx.strokeRect(0, 0, size, size);
  rtx.strokeStyle = '#626262';
  rtx.lineWidth = 22;
  rtx.strokeRect(0, 0, size, size);

  ctx.fillStyle = '#d69832';
  ctx.fillRect(20, size - 26, 48, 6);
  return finalizePbrCanvasMaps(c, b, r, aniso, 0.68, 0.22, 0.026);
}

function makeBasaltRockSet(aniso: number): TextureSet {
  const { size, c, b, r, ctx, btx, rtx } = createCanvasTriplet(128);
  ctx.fillStyle = '#535c67';
  ctx.fillRect(0, 0, size, size);
  btx.fillStyle = '#888888';
  btx.fillRect(0, 0, size, size);
  rtx.fillStyle = '#d8d8d8';
  rtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 600; i++) {
    const px = Math.floor(hash2(i, 1, 55) * size);
    const py = Math.floor(hash2(i, 2, 55) * size);
    const d = Math.round((hash2(i, 3, 55) - 0.5) * 26);
    ctx.fillStyle = `rgb(${83 + d},${92 + d},${103 + d})`;
    ctx.fillRect(px, py, 3, 3);
    const bt = 136 + d * 2;
    btx.fillStyle = `rgb(${bt},${bt},${bt})`;
    btx.fillRect(px, py, 3, 3);
  }
  return finalizePbrCanvasMaps(c, b, r, aniso, 0.92, 0.03, 0.032);
}

function makeHazardCurbTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1f242c';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#e59b28';
  for (let x = -64; x < 320; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 16, 64);
    ctx.lineTo(x + 48, 0);
    ctx.lineTo(x + 32, 0);
    ctx.closePath();
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 1);
  return t;
}

function makeGraffitiTex(text: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 256);

  // Clean tactical stencil frame + bold emblem typography
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 34, 464, 188);
  ctx.fillStyle = 'rgba(10,14,20,0.42)';
  ctx.fillRect(26, 36, 460, 184);

  ctx.globalAlpha = 0.94;
  ctx.font = '800 76px "Barlow Condensed", Impact, "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = 'rgba(8,12,18,0.9)';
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
 * Clean azure-steel tactical arena sky dome with crisp horizon blend.
 */
function createArenaSkyDome(sunDir: THREE.Vector3): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(280, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uZenith: { value: new THREE.Color(0x3a6eb6) },
      uMidSky: { value: new THREE.Color(0x84b0dc) },
      uHorizon: { value: new THREE.Color(0xcbd9e6) },
      uGround: { value: new THREE.Color(0x697482) },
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
        col = mix(col, uMidSky, smoothstep(0.02, 0.34, h));
        col = mix(col, uZenith, smoothstep(0.28, 0.88, h));
        float sunAmt = max(dot(dir, uSunDir), 0.0);
        col += vec3(1.0, 0.93, 0.82) * pow(sunAmt, 16.0) * 0.22;
        col += vec3(1.0, 0.98, 0.92) * smoothstep(0.9965, 0.9994, sunAmt) * 0.85;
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
  const count = 130;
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
  g.addColorStop(0, 'rgba(235,246,255,0.75)');
  g.addColorStop(1, 'rgba(235,246,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const sprite = new THREE.CanvasTexture(c);
  sprite.colorSpace = THREE.SRGBColorSpace;

  const mat = new THREE.PointsMaterial({
    map: sprite,
    size: 0.16,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
    color: 0xe6f2ff,
  });
  const points = new THREE.Points(geo, mat);
  points.raycast = () => {};
  points.frustumCulled = false;
  return { points, basePositions: new Float32Array(positions) };
}

/**
 * Generates clean faceted low-poly basalt rock geometry matching our graphic-tactical aesthetic.
 */
function createFacetedBasaltGeometry(seed: number): THREE.BufferGeometry {
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n1 = Math.sin(x * 3.1 + seed) * Math.cos(z * 3.7 + seed * 1.2);
    const n2 = Math.sin(y * 4.4 - x * 2.5 + seed * 0.7);
    const disp = 0.86 + n1 * 0.14 + n2 * 0.1;
    const flatBottom = y < -0.2 ? 0.56 : 1.0;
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

  void dtexImages;

  // Unified Graphic-Tactical Arena Material Sets
  const courtyardTileSet = makeCourtyardTileSet(aniso);
  const outerTerrainSet = makeOuterTerrainSet(aniso);
  const brickSet = makeBrickSet([164, 92, 68], '#524944', aniso, 17);
  const brick2Set = makeBrickSet([68, 82, 102], '#2c3442', aniso, 43);
  const concreteSet = makeConcreteSlabSet(aniso);
  const crateMilSet = makeMilCrateSet(aniso);
  const crateWoodSet = makeWoodCrateSet(aniso);
  const basaltRockSet = makeBasaltRockSet(aniso);
  const doorWoodSet = crateWoodSet;
  const hazardTex = makeHazardCurbTexture();

  // Azure-Steel Sky Dome
  const sunDir = new THREE.Vector3(24, 42, 16).normalize();
  scene.add(createArenaSkyDome(sunDir));

  // Main Ground segments around the basement hole (crisp slate-concrete courtyard paving)
  const makeGroundSeg = (cx: number, cz: number, w: number, d: number, set: TextureSet) => {
    const map = set.map.clone();
    map.needsUpdate = true;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(Math.max(1, w / 4.2), Math.max(1, d / 4.2));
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
      envMapIntensity: 0.14,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(cx, 0, cz);
    m.receiveShadow = !isSoftwareGl;
    scene.add(m);
    solids.push(m);
  };

  // Non-overlapping inner arena pavement segments strictly bounded to [-43.5, +43.5] around the basement hole [6..14] x [-6..2]
  makeGroundSeg(-18.75, 0, 49.5, 87, courtyardTileSet);
  makeGroundSeg(28.75, 0, 29.5, 87, courtyardTileSet);
  makeGroundSeg(10, -24.75, 8, 37.5, courtyardTileSet);
  makeGroundSeg(10, 22.75, 8, 41.5, courtyardTileSet);

  // Non-overlapping outer quarry plains strictly outside [-43.5, +43.5]
  const makeOuterSkirt = (sx: number, sz: number, sw: number, sd: number) => {
    const map = outerTerrainSet.map.clone();
    map.needsUpdate = true;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(Math.max(1, sw / 8), Math.max(1, sd / 8));
    map.anisotropy = aniso;

    const bump = outerTerrainSet.bumpMap.clone();
    bump.needsUpdate = true;
    bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
    bump.repeat.copy(map.repeat);
    bump.anisotropy = aniso;

    const mat = new THREE.MeshStandardMaterial({
      map,
      bumpMap: bump,
      bumpScale: 0.016,
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.12,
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

  // Faceted Slate-Basalt Outcrops (flat-shaded crisp graphic rocks matching the arena)
  const rockGeoA = createFacetedBasaltGeometry(1.7);
  const rockMat = new THREE.MeshStandardMaterial({
    map: basaltRockSet.map,
    bumpMap: basaltRockSet.bumpMap,
    bumpScale: 0.03,
    roughnessMap: basaltRockSet.roughnessMap,
    roughness: 0.92,
    metalness: 0.03,
    flatShading: true,
    envMapIntensity: 0.16,
  });

  // Outer perimeter basalt monoliths (54 formations outside ±45)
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
    const shade = 0.72 + ((i * 17) % 24) / 100;
    cTint.setRGB(shade * 0.92, shade * 0.96, shade * 1.04);
    outerRocks.setColorAt(i, cTint);
  }
  outerRocks.instanceMatrix.needsUpdate = true;
  if (outerRocks.instanceColor) outerRocks.instanceColor.needsUpdate = true;
  outerRocks.castShadow = !isSoftwareGl;
  outerRocks.receiveShadow = !isSoftwareGl;
  outerRocks.computeBoundingSphere();
  outerRocks.raycast = () => {};
  scene.add(outerRocks);

  // Inner arena basalt boulders along perimeter walls and cover edges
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
    const shade = 0.74 + ((idx * 13) % 22) / 100;
    cTint.setRGB(shade * 0.92, shade * 0.96, shade * 1.04);
    innerRocks.setColorAt(idx, cTint);
  });
  innerRocks.instanceMatrix.needsUpdate = true;
  if (innerRocks.instanceColor) innerRocks.instanceColor.needsUpdate = true;
  innerRocks.castShadow = !isSoftwareGl;
  innerRocks.receiveShadow = !isSoftwareGl;
  innerRocks.computeBoundingSphere();
  innerRocks.raycast = () => {};
  scene.add(innerRocks);

  // Basement floor (industrial tactical concrete + underground accent fixtures)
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
      bumpScale: 0.028,
      color: 0xa6b0bc,
      roughness: 0.9,
      metalness: 0.04,
      envMapIntensity: 0.14,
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
        ? brickSet
        : name === 'brick2'
          ? brick2Set
          : name === 'concrete'
            ? concreteSet
            : name === 'wood'
              ? crateWoodSet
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
      const repX = Math.max(1, Math.max(w, d) / 3.2);
      const repY = Math.max(1, h / 3.2);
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
      roughness: texInfo ? texInfo.roughness : 0.88,
      metalness: texInfo ? texInfo.metalness : 0.04,
      envMapIntensity: 0.16,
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

  // Unified Graphic-Tactical Arena Architecture (zero overlapping or coplanar faces)
  addBox(0, -42, 87, 9, 3, 0xf2f5f8, { tex: 'concrete' });
  addBox(0, 42, 87, 9, 3, 0xf2f5f8, { tex: 'concrete' });
  addBox(-42, 0, 3, 9, 80.92, 0xfaf6f2, { tex: 'brick' });
  addBox(42, 0, 3, 9, 80.92, 0xfaf6f2, { tex: 'brick' });
  addBox(-6, 6, 2, 5, 26, 0xfaf6f2, { tex: 'brick' });
  addBox(6, 6, 2, 5, 26, 0xf2f6fa, { tex: 'brick2' });
  addBox(-20.04, -14, 4, 3.5, 4, 0xffffff, { tex: 'wood' });
  addBox(-15.96, -17, 4, 3.5, 4, 0xffffff, { tex: 'mil' });
  addBox(-20.04, -19, 4, 3.5, 4, 0xffffff, { tex: 'wood' });
  addBox(22, 16, 5, 4, 5, 0xfaf6f2, { tex: 'brick' });
  addBox(17.46, 20.54, 4, 3, 4, 0xf2f6fa, { tex: 'brick2' });
  addBox(-24, 12, 4, 3, 4, 0xffffff, { tex: 'mil' });
  addBox(24, -24, 14, 7, 14, 0xfaf6f2, { tex: 'brick', standable: true });
  addBox(24, -31.0, 14, 0.6, 0.4, 0xe8eef4, { tex: 'concrete', y0: 7 });
  addBox(24, -17.0, 14, 0.6, 0.4, 0xe8eef4, { tex: 'concrete', y0: 7 });
  addBox(17.0, -24, 0.4, 0.6, 13.52, 0xe8eef4, { tex: 'concrete', y0: 7 });
  addBox(31.0, -24, 0.4, 0.6, 13.52, 0xe8eef4, { tex: 'concrete', y0: 7 });
  addBox(-24, 20, 10, 4, 10, 0xf2f5f8, { tex: 'concrete', standable: true });
  addBox(-24, 24.8, 10, 0.5, 0.4, 0xe2e8f0, { tex: 'concrete', y0: 4 });
  addBox(-24, 15.2, 10, 0.5, 0.4, 0xe2e8f0, { tex: 'concrete', y0: 4 });
  addBox(-28.8, 20, 0.4, 0.5, 9.12, 0xe2e8f0, { tex: 'concrete', y0: 4 });
  addBox(-19.2, 20, 0.4, 0.5, 9.12, 0xe2e8f0, { tex: 'concrete', y0: 4 });
  addBox(-15, -35, 8, 6, 8, 0xfaf6f2, { tex: 'brick', standable: true });
  addBox(-15, -38.7, 8, 0.5, 0.4, 0xe8eef4, { tex: 'concrete', y0: 6 });
  addBox(-15, -31.3, 8, 0.5, 0.4, 0xe8eef4, { tex: 'concrete', y0: 6 });
  addBox(-18.7, -35, 0.4, 0.5, 6.92, 0xe8eef4, { tex: 'concrete', y0: 6 });
  addBox(-11.3, -35, 0.4, 0.5, 6.92, 0xe8eef4, { tex: 'concrete', y0: 6 });
  addBox(0, -22, 10, 2.2, 2, 0xfaf6f2, { tex: 'brick' });
  addBox(0, 22, 10, 2.2, 2, 0xf2f6fa, { tex: 'brick2' });
  addBox(-26, 27.02, 2, 4, 3.96, 0xfaf6f2, { tex: 'brick' });
  addBox(26, -4, 2, 4, 14, 0xf2f6fa, { tex: 'brick2' });
  addBox(14, -6, 6, 3, 2, 0xf2f5f8, { tex: 'concrete' });
  addBox(-30, 0, 2, 3, 6, 0xfaf6f2, { tex: 'brick' });
  addBox(-12, -29.96, 6, 3, 2, 0xffffff, { tex: 'wood' });
  addBox(32, 10, 2, 4, 10, 0xf2f6fa, { tex: 'brick2' });
  addBox(-35.4, -18, 9.8, 2, 0.3, 0xffffff, { tex: 'wood' });
  addBox(-35.4, -22, 9.8, 2, 0.3, 0xffffff, { tex: 'wood' });
  addBox(34.5, 24, 0.3, 2, 10, 0xffffff, { tex: 'wood' });
  addBox(38.0, 24, 0.3, 2, 10, 0xffffff, { tex: 'wood' });

  // Hazard-striped steel pit curbing around [6..14] x [-6..2] (non-overlapping with walls and concrete blocks)
  const hazardCurbMat = new THREE.MeshStandardMaterial({
    map: hazardTex,
    roughness: 0.64,
    metalness: 0.28,
    envMapIntensity: 0.22,
  });
  const addCurbBar = (x: number, z: number, w: number, h: number, d: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), hazardCurbMat);
    m.position.set(x, h / 2, z);
    m.castShadow = !isSoftwareGl;
    m.receiveShadow = !isSoftwareGl;
    scene.add(m);
    colliders.push({ minX: x - w / 2, maxX: x + w / 2, minY: 0, maxY: h, minZ: z - d / 2, maxZ: z + d / 2 });
    solids.push(m);
    floorPlates.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, y: h });
  };
  addCurbBar(14.25, -1.38, 0.4, 0.2, 7.16);
  addCurbBar(9.0, -6.25, 3.92, 0.2, 0.4);
  addCurbBar(10.52, 2.25, 6.96, 0.2, 0.4);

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
        color: 0x9aa4b0,
        map: tex?.map ?? null,
        bumpMap: tex?.bumpMap ?? null,
        bumpScale: 0.022,
        roughnessMap: tex?.roughnessMap ?? null,
        roughness: 0.9,
        metalness: 0.04,
        envMapIntensity: 0.14,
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
  addBox(-8.03, -8, 2, 2, 2, 0xffffff, { tex: 'mil', y0: -3, standable: true });
  addBox(-5.97, -8, 2, 2, 2, 0xffffff, { tex: 'wood', y0: -3, standable: true });
  addBox(8, 8, 2, 2, 2, 0xffffff, { tex: 'mil', y0: -3, standable: true });

  // Atmospheric underground lighting & glowing light strips in basement
  if (!isSoftwareGl) {
    const basLightCyan = new THREE.PointLight(0x46c8ff, 2.0, 18, 1.8);
    basLightCyan.position.set(-7, BASEMENT.y + 2.45, -4);
    scene.add(basLightCyan);

    const basLightAmber = new THREE.PointLight(0xffaa38, 1.8, 16, 1.8);
    basLightAmber.position.set(8, BASEMENT.y + 2.45, 7);
    scene.add(basLightAmber);
  }
  const stripCyanMat = new THREE.MeshStandardMaterial({
    color: 0x80e5ff,
    emissive: 0x26b8ff,
    emissiveIntensity: 0.78,
    roughness: 0.3,
  });
  const stripAmberMat = new THREE.MeshStandardMaterial({
    color: 0xffd280,
    emissive: 0xff9a1a,
    emissiveIntensity: 0.72,
    roughness: 0.3,
  });
  const basStrip1 = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.22), stripCyanMat);
  basStrip1.position.set(-7, BASEMENT.y + 2.75, -4);
  basStrip1.raycast = () => {};
  scene.add(basStrip1);
  const basStrip2 = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.22), stripAmberMat);
  basStrip2.position.set(8, BASEMENT.y + 2.75, 7);
  basStrip2.raycast = () => {};
  scene.add(basStrip2);

  // 4 Metal Ladders (PBR steel)
  const railMat = new THREE.MeshStandardMaterial({ color: 0x353c46, roughness: 0.44, metalness: 0.75, envMapIntensity: 0.38 });
  const rungMat = new THREE.MeshStandardMaterial({ color: 0x909ba8, roughness: 0.38, metalness: 0.78, envMapIntensity: 0.42 });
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

  // 4 Luminous Tactical Jump Pads
  const addJumpPad = (x: number, z: number, force: number, baseY = 0) => {
    const g = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.78, 0.92, 0.16, 20),
      new THREE.MeshStandardMaterial({ color: 0x1b212a, roughness: 0.44, metalness: 0.65, envMapIntensity: 0.35 })
    );
    base.position.y = 0.08;
    base.receiveShadow = !isSoftwareGl;
    g.add(base);
    const disk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, 0.16, 20),
      new THREE.MeshStandardMaterial({ color: 0xffb340, emissive: 0xd97312, emissiveIntensity: 0.75, roughness: 0.34, metalness: 0.35 })
    );
    disk.position.y = 0.15;
    disk.castShadow = !isSoftwareGl;
    g.add(disk);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.67, 0.048, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x38d0ff, transparent: true, opacity: 0.75 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.24;
    g.add(ring);
    const arrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 0.55, 8),
      new THREE.MeshStandardMaterial({ color: 0x7ae3ff, emissive: 0x2699cc, emissiveIntensity: 0.65, roughness: 0.32 })
    );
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

  // 7 Stencil Arena Sector Murals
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
  addGraffiti(-20, 3.5, -40.45, 6, 3, 0, 'SECTOR A', '#ff5436');
  addGraffiti(15, 3.5, -40.45, 5, 2.5, 0, 'APEX', '#ffb340');
  addGraffiti(20, 3.5, 40.45, 6, 3, Math.PI, 'NO ENTRY', '#38c8ff');
  addGraffiti(-15, 4, 40.45, 5, 2.5, Math.PI, 'DANGER', '#ff7426');
  addGraffiti(-40.45, 3.5, -10, 5, 2.5, Math.PI / 2, 'VANGUARD', '#38d0ff');
  addGraffiti(40.45, 3.5, 15, 5, 2.5, -Math.PI / 2, 'RUSH', '#ff3b6b');
  addGraffiti(24, 3.5, -16.95, 5, 2.5, 0, 'ROOF', '#2ee68a');

  // 3 Doors + Door Frames (unified braced timber & steel, cleanly aligned without wall intersections)
  doors.push(new ArenaDoor(scene, doorWoodSet.map, doorWoodSet.bumpMap, audio, -30, 12, Math.PI / 2, 2.4, 2.6));
  doors.push(new ArenaDoor(scene, doorWoodSet.map, doorWoodSet.bumpMap, audio, 30, -14.2, -Math.PI / 2, 2.4, 2.6));
  doors.push(new ArenaDoor(scene, doorWoodSet.map, doorWoodSet.bumpMap, audio, -8, -20, 0, 2.4, 2.6));

  const addDoorFrame = (x: number, z: number, angle: number) => {
    const tex = pickPair('wood');
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex?.map ?? null,
      bumpMap: tex?.bumpMap ?? null,
      bumpScale: 0.022,
      roughness: 0.8,
      metalness: 0.08,
      envMapIntensity: 0.18,
    });
    const fr = new THREE.Group();
    const top = new THREE.Mesh(new THREE.BoxGeometry(3.04, 0.3, 0.3), mat);
    top.position.set(1.2, 2.77, 0);
    fr.add(top);
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.6, 0.3), mat);
    l.position.set(-0.17, 1.3, 0);
    fr.add(l);
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.6, 0.3), mat);
    r.position.set(2.57, 1.3, 0);
    fr.add(r);
    fr.position.set(x, 0, z);
    fr.rotation.y = angle;
    scene.add(fr);
  };
  addDoorFrame(-30, 12, Math.PI / 2);
  addDoorFrame(30, -14.2, -Math.PI / 2);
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
