import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { LoadedStrikeAssets, W, WeaponClass } from './types';

function fitWeapon(o: THREE.Object3D, len: number): THREE.Group {
  const box = () => new THREE.Box3().setFromObject(o);
  let s = box().getSize(new THREE.Vector3());
  const maxDim = Math.max(s.x, s.y, s.z) || 1;
  o.scale.multiplyScalar(len / maxDim);

  const g = new THREE.Group();
  g.add(o);
  g.updateMatrixWorld(true);

  s = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());
  if (s.y >= s.x && s.y >= s.z) o.rotation.x = -Math.PI / 2;
  else if (s.x >= s.z) o.rotation.y = Math.PI / 2;

  g.updateMatrixWorld(true);
  const c = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3());
  o.position.sub(c);
  g.updateMatrixWorld(true);
  g.rotation.y = Math.PI;
  return g;
}

function calibrateGunMaterials(g: THREE.Object3D) {
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const convert = (mt: THREE.Material) => {
      const mAny = mt as THREE.MeshStandardMaterial & { name?: string; map?: THREE.Texture | null };
      const n = (mAny.name || '').toLowerCase();
      let r = 0.48;
      let me = 0.25;
      if (n.includes('metal') || n.includes('steel') || n.includes('barrel') || n.includes('chrome')) {
        r = 0.26;
        me = 0.9;
      } else if (n.includes('wood') || n.includes('grip_w')) {
        r = 0.68;
        me = 0.02;
      } else if (n.includes('black') || n.includes('polymer') || n.includes('plastic')) {
        r = 0.46;
        me = 0.22;
      } else if (n.includes('scope') || n.includes('glass') || n.includes('lens')) {
        r = 0.08;
        me = 0.6;
      }
      if (mAny.map) {
        mAny.map.colorSpace = THREE.SRGBColorSpace;
      }
      return new THREE.MeshStandardMaterial({
        color: mAny.color ? mAny.color.clone() : new THREE.Color(0x888888),
        map: mAny.map || null,
        roughness: r,
        metalness: me,
        envMapIntensity: 1.15,
        side: mAny.side ?? THREE.FrontSide,
      });
    };
    o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
  });
}

function mkGrenade(): THREE.Group {
  const g = new THREE.Group();
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#55652f';
  c.fillRect(0, 0, 256, 256);
  c.strokeStyle = '#222c0d';
  c.lineWidth = 5;
  for (let i = 0; i <= 8; i++) {
    c.beginPath();
    c.moveTo(i * 32, 0);
    c.lineTo(i * 32, 256);
    c.stroke();
    c.beginPath();
    c.moveTo(0, i * 32);
    c.lineTo(256, i * 32);
    c.stroke();
  }
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      c.fillStyle = (i + j) & 1 ? '#3d4b21' : '#4a5a28';
      c.fillRect(i * 32 + 6, j * 32 + 6, 20, 20);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);

  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 28; i++) {
    const t = i / 28;
    const y = -0.046 + 0.092 * t;
    const r = 0.033 * Math.pow(Math.sin(Math.PI * (0.05 + 0.9 * t)), 0.5) * (1 + 0.025 * Math.sin(t * Math.PI * 18));
    pts.push(new THREE.Vector2(Math.max(0.003, r), y));
  }
  g.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 30), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.48, metalness: 0.3 })));

  const metal = new THREE.MeshStandardMaterial({ color: 0x9a9c92, roughness: 0.28, metalness: 0.92, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2c27, roughness: 0.48, metalness: 0.75 });
  const add = (geo: THREE.BufferGeometry, mt: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mt);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    if (ry) m.rotation.y = ry;
    if (rz) m.rotation.z = rz;
    m.castShadow = true;
    g.add(m);
    return m;
  };
  add(new THREE.CylinderGeometry(0.0135, 0.017, 0.02, 18), dark, 0, 0.052, 0);
  add(new THREE.CylinderGeometry(0.0105, 0.0105, 0.03, 18), metal, 0, 0.076, 0);
  add(new THREE.CylinderGeometry(0.0145, 0.0145, 0.006, 18), dark, 0, 0.092, 0);
  add(new THREE.TorusGeometry(0.0165, 0.0016, 8, 24), metal, 0, 0.044, 0, Math.PI / 2);
  add(new THREE.CylinderGeometry(0.0338, 0.0338, 0.007, 30, 1, true), new THREE.MeshStandardMaterial({ color: 0xd9b22f, roughness: 0.58, side: THREE.DoubleSide }), 0, 0.006, 0);
  add(new THREE.CylinderGeometry(0.0356, 0.0356, 0.084, 18, 1, true, -0.4, 0.8), metal, 0, 0.008, 0);
  add(new THREE.BoxGeometry(0.016, 0.014, 0.0045), metal, 0, 0.057, 0.02);
  add(new THREE.CylinderGeometry(0.0024, 0.0024, 0.036, 8), metal, 0, 0.062, 0, 0, 0, Math.PI / 2);
  add(new THREE.TorusGeometry(0.0115, 0.0018, 8, 22), metal, 0.0235, 0.062, 0, 0, Math.PI / 2);
  add(new THREE.CylinderGeometry(0.012, 0.012, 0.006, 16), dark, 0, -0.048, 0);
  return g;
}

function mkKnife(): THREE.Group {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9ced3, roughness: 0.2, metalness: 0.95 });
  const blk = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.72, metalness: 0.15 });
  const gold = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.38, metalness: 0.9 });

  const sh = new THREE.Shape();
  sh.moveTo(0, 0.016);
  sh.lineTo(0.15, 0.016);
  sh.lineTo(0.225, -0.002);
  sh.quadraticCurveTo(0.2, -0.02, 0.14, -0.021);
  sh.lineTo(0, -0.021);
  sh.lineTo(0, 0.016);

  const bl = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.0034, bevelEnabled: false }), steel);
  bl.rotation.y = -Math.PI / 2;
  bl.position.set(-0.0017, 0, 0.012);
  bl.castShadow = true;
  g.add(bl);

  const add = (geo: THREE.BufferGeometry, mt: THREE.Material, x: number, y: number, z: number, rx = 0) => {
    const m = new THREE.Mesh(geo, mt);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    g.add(m);
    return m;
  };
  add(new THREE.CylinderGeometry(0.0125, 0.0135, 0.11, 16), blk, 0, 0, -0.055, Math.PI / 2);
  for (let i = 0; i < 6; i++) add(new THREE.TorusGeometry(0.0135, 0.0014, 6, 16), gold, 0, 0, -0.012 - i * 0.018);
  add(new THREE.BoxGeometry(0.011, 0.052, 0.008), gold, 0, 0, 0.008);
  add(new THREE.SphereGeometry(0.0145, 12, 8), gold, 0, 0, -0.112);
  add(new THREE.BoxGeometry(0.0036, 0.0035, 0.1), new THREE.MeshStandardMaterial({ color: 0x8a8f94, roughness: 0.4, metalness: 0.9 }), 0, 0.006, 0.08);
  for (let i = 0; i < 7; i++) add(new THREE.BoxGeometry(0.004, 0.003, 0.006), blk, 0, 0.017, 0.02 + i * 0.012);

  const w = new THREE.Group();
  w.add(g);
  g.position.z = 0.055;
  return w;
}

export function buildWeaponModels(assets: LoadedStrikeAssets): Record<string, THREE.Object3D> {
  const wg: Record<string, THREE.Object3D> = {};
  const loader = new FBXLoader();

  for (const w of Object.values(W)) {
    if (!w.f) continue;
    const buf = assets.fbxBuffers[w.f];
    let g: THREE.Object3D;
    try {
      if (!buf) throw new Error(`Missing FBX ${w.f}`);
      const parsed = loader.parse(buf, '');
      g = fitWeapon(parsed, w.len);
      calibrateGunMaterials(g);
    } catch {
      g = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.1, w.len),
        new THREE.MeshStandardMaterial({ color: 0x2a2d32, roughness: 0.5, metalness: 0.6 })
      );
    }
    wg[w.id] = g;
  }

  wg.knife = mkKnife();
  wg.gren = mkGrenade();
  return wg;
}

export class SoundFX {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;

  private ensure(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      const len = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    this.ensure();
  }

  playShot(cls: WeaponClass, gainScale = 1) {
    const ctx = this.ensure();
    if (!ctx || !this.noiseBuf) return;
    const now = ctx.currentTime;

    const dur = cls === 'sn' ? 0.28 : cls === 'sg' ? 0.22 : cls === 'r' ? 0.14 : 0.11;
    const freq = cls === 'sn' ? 680 : cls === 'sg' ? 520 : cls === 'r' ? 950 : cls === 's' ? 1400 : 1200;
    const punchFreq = cls === 'sn' ? 120 : cls === 'sg' ? 110 : 165;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + dur);
    filter.Q.value = 0.7;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.26 * gainScale, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + dur);

    // Low chest thump
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(punchFreq, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.08);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.24 * gainScale, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(og);
    og.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  playKnife() {
    const ctx = this.ensure();
    if (!ctx || !this.noiseBuf) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(1800, now);
    filter.frequency.exponentialRampToValueAtTime(600, now + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    src.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.13);
  }

  playReload() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const click = (t: number, f: number) => {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.06, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.05);
    };
    click(now, 420);
    click(now + 0.16, 680);
  }

  playBoom(distFactor = 1) {
    const ctx = this.ensure();
    if (!ctx || !this.noiseBuf) return;
    const now = ctx.currentTime;
    const vol = Math.max(0.1, Math.min(1, distFactor));

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(480, now);
    lp.frequency.exponentialRampToValueAtTime(65, now + 0.85);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.45 * vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    src.connect(lp);
    lp.connect(g);
    g.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.92);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.45);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.42 * vol, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc.connect(og);
    og.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.52);
  }

  playHit(headshot: boolean) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(headshot ? 1450 : 880, now);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 920 : 440, now + 0.06);
    const g = ctx.createGain();
    g.gain.setValueAtTime(headshot ? 0.14 : 0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  playFootstep() {
    const ctx = this.ensure();
    if (!ctx || !this.noiseBuf) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(260, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.055, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    src.connect(lp);
    lp.connect(g);
    g.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.07);
  }
}
