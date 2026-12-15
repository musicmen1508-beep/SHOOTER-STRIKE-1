import * as THREE from 'three';

const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

const hash2D = (x: number, y: number): number => {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
};

/**
 * Second-Order Spring-Damper System (T3ssel8r formulation).
 * Produces organic inertia, anticipation, and overshoot-free settling
 * for chest breathing, head tracking, firing recoil, and stride cushion.
 */
export class SecondOrderSpring {
  private y: number;
  private yd = 0;
  private xp: number;
  private k1: number;
  private k2: number;
  private k3: number;

  constructor(f = 3.0, z = 0.72, r = 0.0, initialValue = 0) {
    this.y = initialValue;
    this.xp = initialValue;
    const w = 2 * Math.PI * f;
    this.k1 = z / (Math.PI * f);
    this.k2 = 1 / (w * w);
    this.k3 = (r * z) / w;
  }

  public reset(value: number): void {
    this.y = value;
    this.xp = value;
    this.yd = 0;
  }

  public update(dt: number, target: number): number {
    if (dt <= 0.00001) return this.y;
    const clampedDt = Math.min(dt, 0.05);
    const xd = (target - this.xp) / clampedDt;
    this.xp = target;
    const steps = Math.max(1, Math.ceil(clampedDt / 0.008));
    const subDt = clampedDt / steps;
    for (let i = 0; i < steps; i++) {
      const ydd = (target + this.k3 * xd - this.y - this.k1 * this.yd) / this.k2;
      this.yd += ydd * subDt;
      this.y += this.yd * subDt;
    }
    return this.y;
  }

  public get value(): number {
    return this.y;
  }
}

export interface SoldierFaceTextureSet {
  albedoMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/**
 * Generates seamless 512x512 UV-aligned skin albedo + roughness textures calibrated
 * specifically to `createSculptedHeadGeometry` (eyeX=0.033, eyeY=0.018).
 */
export function createSoldierFaceTextures(
  baseRgb: [number, number, number],
  stubbleStrength: number,
  includeHairlineFade: boolean
): SoldierFaceTextureSet {
  const W = 512;
  const H = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = W;
  albedoCanvas.height = H;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(W, H);
  const aData = aImg.data;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = W;
  roughCanvas.height = H;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(W, H);
  const rData = rImg.data;

  const [baseR, baseG, baseB] = baseRgb;

  for (let py = 0; py < H; py++) {
    const theta = ((py + 0.5) / H) * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    for (let px = 0; px < W; px++) {
      const u = (px + 0.5) / W;
      const phi = (u - 0.5) * Math.PI * 2;
      const dx = sinT * Math.sin(phi);
      const dy = cosT;
      const dz = sinT * Math.cos(phi);

      const x = dx * 0.089;
      const y = dy * 0.112 + 0.008;
      const z = dz * 0.102 - 0.002;
      const ax = Math.abs(x);

      let r = baseR;
      let g = baseG;
      let b = baseB;
      let rough = 0.55;

      const front01 = smoothstep(0.015, 0.055, z);
      const grain = hash2D(px, py);

      // 1. Subsurface cheek & nasal bridge warmth + natural T-zone specular sheen
      const cheekWarmth =
        Math.exp(-Math.pow((ax - 0.052) / 0.024, 2) - Math.pow((y - 0.001) / 0.017, 2)) * front01;
      const noseWarmth =
        Math.exp(-Math.pow(ax / 0.014, 2) - Math.pow((y + 0.006) / 0.024, 2)) * front01;
      const warmMix = clamp(cheekWarmth * 0.45 + noseWarmth * 0.36, 0, 0.58);
      r += warmMix * 12;
      g -= warmMix * 5;
      b -= warmMix * 8;

      const tZone =
        Math.exp(-Math.pow(ax / 0.028, 2) - Math.pow((y - 0.056) / 0.020, 2)) * front01 +
        noseWarmth * 0.9 +
        cheekWarmth * 0.65;
      rough -= clamp(tZone * 0.14, 0, 0.18);

      // 2. Orbital socket AO & upper eyelid crease
      const orbAO =
        Math.exp(-Math.pow((ax - 0.033) / 0.018, 2) - Math.pow((y - 0.018) / 0.013, 2)) *
        smoothstep(0.035, 0.068, z);
      const upperCreaseAO =
        Math.exp(-Math.pow((ax - 0.033) / 0.015, 2) - Math.pow((y - 0.0245) / 0.0048, 2)) *
        smoothstep(0.04, 0.072, z);
      const eyeShade = clamp(orbAO * 0.13 + upperCreaseAO * 0.16, 0, 0.26);
      r *= 1 - eyeShade;
      g *= 1 - eyeShade * 1.08;
      b *= 1 - eyeShade * 1.06;

      // 3. Nostril recesses & sub-nasal AO
      const nostrilHole =
        Math.exp(-Math.pow((ax - 0.0058) / 0.0033, 2) - Math.pow((y + 0.0195) / 0.003, 2)) *
        smoothstep(0.055, 0.08, z);
      const subNasalAO =
        Math.exp(-Math.pow(ax / 0.012, 2) - Math.pow((y + 0.0205) / 0.0048, 2)) *
        smoothstep(0.05, 0.08, z);
      const noseShade = clamp(nostrilHole * 0.56 + subNasalAO * 0.15, 0, 0.62);
      r *= 1 - noseShade;
      g *= 1 - noseShade * 1.06;
      b *= 1 - noseShade * 1.04;

      // 4. Sculpted natural lips & subtle mouth parting
      const lipSpan =
        Math.exp(-Math.pow(ax / 0.0172, 2)) * smoothstep(0.0245, 0.012, ax) * smoothstep(0.042, 0.074, z);
      const bow = 0.0006 * Math.exp(-Math.pow((ax - 0.0055) / 0.005, 2));
      const upperLip = Math.exp(-Math.pow((y - (-0.0362 + bow)) / 0.0048, 2)) * lipSpan;
      const lowerLipSpan =
        Math.exp(-Math.pow(ax / 0.0145, 2)) * smoothstep(0.022, 0.011, ax) * smoothstep(0.042, 0.074, z);
      const lowerLip = Math.exp(-Math.pow((y + 0.0468) / 0.0052, 2)) * lowerLipSpan;
      const mouthCrease =
        Math.exp(-Math.pow((y + 0.0414) / 0.0028, 2)) *
        Math.exp(-Math.pow(ax / 0.0175, 2)) *
        smoothstep(0.024, 0.0125, ax) *
        smoothstep(0.042, 0.074, z);

      if (upperLip > 0.01) {
        const lm = clamp(upperLip * 0.18, 0, 0.20);
        r = r * (1 - lm) + 176 * lm;
        g = g * (1 - lm) + 124 * lm;
        b = b * (1 - lm) + 110 * lm;
      }
      if (lowerLip > 0.01) {
        const lm = clamp(lowerLip * 0.15, 0, 0.17);
        r = r * (1 - lm) + 188 * lm;
        g = g * (1 - lm) + 136 * lm;
        b = b * (1 - lm) + 122 * lm;
        rough -= lm * 0.05;
      }
      if (mouthCrease > 0.01) {
        const cm = clamp(mouthCrease * 0.16, 0, 0.17);
        r *= 1 - cm;
        g *= 1 - cm * 1.06;
        b *= 1 - cm * 1.06;
      }

      // 5. Groomed tactical stubble along jawline & chin
      if (stubbleStrength > 0.01) {
        const mouthClear = Math.exp(-Math.pow(ax / 0.024, 2) - Math.pow((y + 0.0415) / 0.0085, 2));
        const noseClear = Math.exp(-Math.pow(ax / 0.015, 2) - Math.pow((y + 0.014) / 0.011, 2));
        const upperCheekY = -0.042 + smoothstep(0.018, 0.074, ax) * 0.042;
        const underJawY = -0.098 + ax * 0.52;
        const cheekBeard =
          smoothstep(upperCheekY + 0.012, upperCheekY - 0.008, y) *
          smoothstep(underJawY - 0.014, underJawY + 0.006, y) *
          smoothstep(-0.015, 0.035, z);
        const mustache =
          Math.exp(-Math.pow(ax / 0.020, 2.2) - Math.pow((y + 0.0285) / 0.0064, 2)) *
          smoothstep(0.05, 0.075, z);
        const goatee =
          Math.exp(-Math.pow(ax / 0.026, 2) - Math.pow((y + 0.073) / 0.025, 2)) *
          smoothstep(0.02, 0.065, z);
        const rawStubble =
          clamp(
            Math.max(cheekBeard * 0.88, mustache * 0.9, goatee * 0.92) *
              (1 - mouthClear * 0.96) *
              (1 - noseClear * 0.96),
            0,
            1
          ) * stubbleStrength;

        if (rawStubble > 0.02) {
          const shadowA = rawStubble * 0.18;
          r = r * (1 - shadowA) + 46 * shadowA;
          g = g * (1 - shadowA) + 37 * shadowA;
          b = b * (1 - shadowA) + 34 * shadowA;
          const dot = grain > 0.64 ? (grain - 0.64) / 0.36 : 0;
          if (dot > 0) {
            const foll = clamp(rawStubble * dot * 0.44, 0, 0.46);
            r = r * (1 - foll) + 24 * foll;
            g = g * (1 - foll) + 19 * foll;
            b = b * (1 - foll) + 18 * foll;
            rough += foll * 0.18;
          }
        }
      }

      // 6. Clean tapered hairline & sideburns (zero overlapping scalp Z-fighting)
      if (includeHairlineFade) {
        const hairlineY =
          0.068 + 0.008 * smoothstep(0.02, 0.054, ax) - 0.015 * smoothstep(0.054, 0.08, ax);
        const topMask = smoothstep(hairlineY - 0.004, hairlineY + 0.009, y);
        const backWrap = smoothstep(0.022, -0.016, z) * smoothstep(-0.058, -0.024, y);
        const sideburn =
          smoothstep(0.062, 0.075, ax) *
          smoothstep(0.044, 0.024, z) *
          smoothstep(-0.026, -0.005, y) *
          smoothstep(-0.022, 0.002, z);
        const fade = clamp(
          Math.max(topMask, backWrap * smoothstep(-0.058, 0.015, y), sideburn * 0.85),
          0,
          1
        );
        if (fade > 0.01) {
          const strand = hash2D(Math.floor(px * 0.85), Math.floor(py * 0.45));
          const hm = clamp(fade * (0.76 + strand * 0.24), 0, 0.98);
          r = r * (1 - hm) + (26 + strand * 14) * hm;
          g = g * (1 - hm) + (21 + strand * 11) * hm;
          b = b * (1 - hm) + (18 + strand * 10) * hm;
          rough = rough * (1 - hm) + 0.78 * hm;
        }
      }

      // 7. Gentle sub-jaw shadow
      const jawEdgeZ = 0.074 - ax * 1.12;
      const jawEdgeY = -0.088 + ax * 0.56;
      const subJawShade =
        smoothstep(jawEdgeZ + 0.01, jawEdgeZ - 0.02, z) *
        smoothstep(jawEdgeY + 0.008, jawEdgeY - 0.018, y) *
        smoothstep(-0.108, -0.068, y);
      if (subJawShade > 0.01) {
        const sAO = clamp(subJawShade * 0.16, 0, 0.18);
        r *= 1 - sAO;
        g *= 1 - sAO * 1.06;
        b *= 1 - sAO * 1.04;
      }

      const micro = (grain - 0.5) * 6;
      const idx = (py * W + px) * 4;
      aData[idx] = clamp(Math.round(r + micro), 0, 255);
      aData[idx + 1] = clamp(Math.round(g + micro * 0.85), 0, 255);
      aData[idx + 2] = clamp(Math.round(b + micro * 0.75), 0, 255);
      aData[idx + 3] = 255;

      const roughByte = clamp(Math.round(rough * 255), 40, 245);
      rData[idx] = roughByte;
      rData[idx + 1] = roughByte;
      rData[idx + 2] = roughByte;
      rData[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 4;

  return { albedoMap, roughnessMap };
}

/**
 * Generates expressive eyeball texture (shaded sclera + limbal ring + radial iris fibers + pupil).
 */
export function createEyeballTexture(irisPalette: 'steel' | 'amber'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#eceef2';
  ctx.fillRect(0, 0, 256, 256);

  const scleraShade = ctx.createLinearGradient(0, 86, 0, 170);
  scleraShade.addColorStop(0, '#bcc4d2');
  scleraShade.addColorStop(0.28, '#eef0f4');
  scleraShade.addColorStop(0.76, '#f4f5f7');
  scleraShade.addColorStop(1, '#d2dae4');
  ctx.fillStyle = scleraShade;
  ctx.fillRect(0, 0, 256, 256);

  const cx = 128;
  const cy = 128;
  const irisOuter = ctx.createRadialGradient(cx, cy, 7, cx, cy, 31);
  irisOuter.addColorStop(0, '#06090e');
  irisOuter.addColorStop(0.32, '#080c13');
  if (irisPalette === 'steel') {
    irisOuter.addColorStop(0.36, '#5889a8');
    irisOuter.addColorStop(0.68, '#365b75');
    irisOuter.addColorStop(0.9, '#1b2f3f');
  } else {
    irisOuter.addColorStop(0.36, '#9c6e3b');
    irisOuter.addColorStop(0.68, '#6e4926');
    irisOuter.addColorStop(0.9, '#2b1b10');
  }
  irisOuter.addColorStop(1, 'rgba(209,217,227,0)');
  ctx.fillStyle = irisOuter;
  ctx.beginPath();
  ctx.arc(cx, cy, 32, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle =
    irisPalette === 'steel' ? 'rgba(145, 200, 232, 0.36)' : 'rgba(218, 174, 114, 0.34)';
  ctx.lineWidth = 0.9;
  for (let a = 0; a < 36; a++) {
    const ang = (a / 36) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * 10, cy + Math.sin(ang) * 10);
    ctx.lineTo(cx + Math.cos(ang) * 25, cy + Math.sin(ang) * 25);
    ctx.stroke();
  }

  ctx.fillStyle = '#04060a';
  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates high-contrast 3K diagonal twill carbon fiber weave texture (Neon-Drive style).
 */
export function createCarbonWeaveTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0b0e15';
  ctx.fillRect(0, 0, 64, 64);

  const cell = 8;
  for (let y = 0; y < 64; y += cell) {
    for (let x = 0; x < 64; x += cell) {
      const phase = (x / cell + y / cell) & 3;
      const g =
        phase === 0 || phase === 1
          ? ctx.createLinearGradient(x, y, x + cell, y + cell)
          : ctx.createLinearGradient(x + cell, y, x, y + cell);
      if (phase === 0 || phase === 1) {
        g.addColorStop(0, '#1f2738');
        g.addColorStop(0.5, '#42516b');
        g.addColorStop(1, '#161b26');
      } else {
        g.addColorStop(0, '#0d1119');
        g.addColorStop(0.5, '#263042');
        g.addColorStop(1, '#090c12');
      }
      ctx.fillStyle = g;
      ctx.fillRect(x, y, cell - 0.5, cell - 0.5);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates cyber-tactical micro-hex ripstop weave for high-contrast soldier uniforms.
 */
export function createCyberRipstopTexture(baseHex: number, accentHex: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const c0 = new THREE.Color(baseHex);
  const c1 = new THREE.Color(accentHex);

  ctx.fillStyle = `#${c0.getHexString()}`;
  ctx.fillRect(0, 0, 128, 128);

  // Diagonal tactical cross-hatch + ripstop grid
  ctx.strokeStyle = `rgba(${Math.round(c1.r * 255)}, ${Math.round(c1.g * 255)}, ${Math.round(c1.b * 255)}, 0.22)`;
  ctx.lineWidth = 1;
  for (let i = 0; i < 128; i += 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 128);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(128, i);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  for (let i = -128; i < 256; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 128, 128);
    ctx.stroke();
  }
  for (let y = 0; y < 128; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const h = ((x * 37 + y * 91) ^ (x * y)) & 15;
      ctx.fillStyle = h > 8 ? 'rgba(255,255,255,0.038)' : 'rgba(0,0,0,0.065)';
      ctx.fillRect(x, y, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.5, 3.5);
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates directional hair strand texture for sculpted undercut hair crowns.
 */
export function createHairStrandTexture(baseColor: string, highlightColor: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 950; i++) {
    const hx = hash2D(i, 1.3) * 256;
    const hy = hash2D(i, 7.9) * 256;
    const len = 18 + hash2D(i, 3.1) * 32;
    const bright = hash2D(i, 9.4);
    ctx.strokeStyle =
      bright > 0.65
        ? highlightColor
        : bright > 0.25
          ? 'rgba(34, 26, 22, 0.55)'
          : 'rgba(12, 9, 8, 0.65)';
    ctx.lineWidth = 1 + bright * 1.4;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.quadraticCurveTo(hx + 3, hy + len * 0.5, hx + 6, hy + len);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 4;
  return tex;
}
