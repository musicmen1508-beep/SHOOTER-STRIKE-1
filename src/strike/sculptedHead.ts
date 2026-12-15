import * as THREE from 'three';

const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface HeadSculptParams {
  segsU: number;
  segsV: number;
  rx: number;
  ry: number;
  rz: number;
  yOffset: number;
  zOffset: number;
  eyeX: number;
  eyeY: number;
  eyeSockRadiusX: number;
  eyeSockRadiusY: number;
  eyeSockDepth: number;
  browStrength: number;
  cheekProminence: number;
  hollowStrength: number;
  noseHeight: number;
  noseWidth: number;
  lipFullness: number;
  chinForward: number;
  chinDrop: number;
  chinWidthScale: number;
  gonionFlare: number;
  neckBlendRadius: number;
  neckCenterY: number;
  neckCenterZ: number;
  smoothPasses: number;
  smoothLambda: number;
  smoothMu: number;
}

const HEAD_PARAMS: Record<'tactical_ct' | 'tactical_t', HeadSculptParams> = {
  tactical_ct: {
    segsU: 34,
    segsV: 26,
    rx: 0.088,
    ry: 0.112,
    rz: 0.102,
    yOffset: 0.008,
    zOffset: -0.002,
    eyeX: 0.033,
    eyeY: 0.018,
    eyeSockRadiusX: 0.017,
    eyeSockRadiusY: 0.012,
    eyeSockDepth: 0.013,
    browStrength: 0.0056,
    cheekProminence: 0.005,
    hollowStrength: 0.0034,
    noseHeight: 0.022,
    noseWidth: 1.02,
    lipFullness: 0.95,
    chinForward: 0.007,
    chinDrop: 0.0046,
    chinWidthScale: 1.04,
    gonionFlare: 0.0066,
    neckBlendRadius: 0.054,
    neckCenterY: -0.068,
    neckCenterZ: -0.006,
    smoothPasses: 2,
    smoothLambda: 0.24,
    smoothMu: -0.225,
  },
  tactical_t: {
    segsU: 34,
    segsV: 26,
    rx: 0.09,
    ry: 0.113,
    rz: 0.103,
    yOffset: 0.008,
    zOffset: -0.002,
    eyeX: 0.0335,
    eyeY: 0.018,
    eyeSockRadiusX: 0.0175,
    eyeSockRadiusY: 0.012,
    eyeSockDepth: 0.0135,
    browStrength: 0.0062,
    cheekProminence: 0.0054,
    hollowStrength: 0.004,
    noseHeight: 0.023,
    noseWidth: 1.08,
    lipFullness: 0.96,
    chinForward: 0.0075,
    chinDrop: 0.0048,
    chinWidthScale: 1.08,
    gonionFlare: 0.007,
    neckBlendRadius: 0.055,
    neckCenterY: -0.068,
    neckCenterZ: -0.006,
    smoothPasses: 2,
    smoothLambda: 0.24,
    smoothMu: -0.225,
  },
};

export function createSculptedHeadGeometry(variant: 'tactical_ct' | 'tactical_t'): THREE.BufferGeometry {
  const p = HEAD_PARAMS[variant];
  const { segsU, segsV } = p;
  const cols = segsU + 1;
  const rows = segsV + 1;
  const vertexCount = cols * rows;
  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);

  for (let r = 0; r < rows; r++) {
    const vFrac = r / segsV;
    const tSigned = vFrac * 2 - 1;
    const theta = Math.PI * 0.5 * (1 + 0.68 * tSigned + 0.32 * tSigned * tSigned * tSigned);
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const uvY = 1.0 - theta / Math.PI;

    for (let c = 0; c < cols; c++) {
      const uFrac = c / segsU;
      const sSigned = uFrac * 2 - 1;
      const phi = Math.PI * (0.58 * sSigned + 0.42 * sSigned * sSigned * sSigned);
      const uvX = 0.5 + phi / (Math.PI * 2);

      const dx = sinT * Math.sin(phi);
      const dy = cosT;
      const dz = sinT * Math.cos(phi);

      const idx = r * cols + c;
      uvs[idx * 2] = uvX;
      uvs[idx * 2 + 1] = uvY;

      let x = dx * p.rx;
      let y = dy * p.ry + p.yOffset;
      let z = dz * p.rz + p.zOffset;

      const templeMask =
        smoothstep(-0.08, 0.14, dy) *
        smoothstep(0.68, 0.38, dy) *
        smoothstep(0.32, 0.72, Math.abs(dx)) *
        smoothstep(-0.15, 0.35, dz);
      x *= 1 - 0.085 * templeMask;

      const foreheadMask =
        smoothstep(0.24, 0.48, dy) * smoothstep(0.88, 0.52, dy) * smoothstep(0.18, 0.62, dz);
      z -= 0.004 * foreheadMask;

      if (dy < 0.08) {
        const down01 = clamp((0.08 - dy) / 1.08, 0, 1);
        const front01 = smoothstep(-0.2, 0.65, dz);
        const narrowFactor = 1 - down01 * (0.22 + 0.24 * front01) * (2.0 - p.chinWidthScale);
        x *= clamp(narrowFactor, 0.48, 1.0);
      }

      const ax = Math.abs(x);
      const sx = x >= 0 ? 1 : -1;
      const frontWeight = smoothstep(0.015, 0.055, z);

      const gonionMask = Math.exp(
        -Math.pow((ax - p.rx * 0.74) / 0.02, 2) -
          Math.pow((y + 0.05) / 0.02, 2) -
          Math.pow((z - 0.008) / 0.026, 2)
      );
      x += sx * p.gonionFlare * gonionMask;
      y -= p.gonionFlare * 0.45 * gonionMask;

      const browCenterY = p.eyeY + 0.0185;
      const browArchY = browCenterY - Math.pow(ax / 0.048, 2) * 0.003;
      const browMask =
        Math.exp(-Math.pow((y - browArchY) / 0.0105, 2)) *
        smoothstep(0.056, 0.014, ax) *
        frontWeight;
      z += p.browStrength * browMask;

      const orbDistSq =
        Math.pow((ax - p.eyeX) / p.eyeSockRadiusX, 2) +
        Math.pow((y - p.eyeY) / p.eyeSockRadiusY, 2);
      const orbitalMask = Math.exp(-orbDistSq) * smoothstep(0.035, 0.068, z);
      z -= p.eyeSockDepth * orbitalMask;

      const lowerRimMask =
        Math.exp(-Math.pow((ax - p.eyeX) / 0.018, 2) - Math.pow((y - (p.eyeY - 0.0155)) / 0.0065, 2)) *
        smoothstep(0.04, 0.072, z);
      z += 0.0024 * lowerRimMask;

      const cheekMask =
        Math.exp(-Math.pow((ax - p.rx * 0.62) / 0.02, 2) - Math.pow((y - 0.001) / 0.014, 2)) *
        smoothstep(0.02, 0.058, z);
      x += sx * p.cheekProminence * 0.78 * cheekMask;
      z += p.cheekProminence * cheekMask;

      const hollowMask =
        Math.exp(-Math.pow((ax - p.rx * 0.54) / 0.017, 2) - Math.pow((y + 0.031) / 0.016, 2)) *
        smoothstep(0.022, 0.055, z);
      x -= sx * p.hollowStrength * hollowMask;
      z -= p.hollowStrength * 0.85 * hollowMask;

      if (z > 0.045) {
        const nasionMask = Math.exp(
          -Math.pow(ax / 0.0085, 2) - Math.pow((y - (p.eyeY + 0.006)) / 0.007, 2)
        );
        z -= 0.0022 * nasionMask;

        const tNose = clamp((0.023 - y) / 0.0365, 0, 1);
        const yCutTop = smoothstep(0.034, 0.016, y);
        const yCutBot = smoothstep(-0.0225, -0.0125, y);
        const ridgeWidth = (0.0064 + 0.0028 * tNose) * p.noseWidth;
        const ridgeProfile =
          Math.exp(-Math.pow(ax / ridgeWidth, 2)) * yCutTop * yCutBot * smoothstep(0.048, 0.076, z);
        const bridgeRamp = 0.26 + 0.74 * Math.pow(tNose, 0.88);
        z += p.noseHeight * bridgeRamp * ridgeProfile;

        const tipMask =
          Math.exp(-Math.pow(ax / (0.0072 * p.noseWidth), 2) - Math.pow((y + 0.013) / 0.0065, 2)) *
          smoothstep(0.05, 0.08, z);
        z += p.noseHeight * 0.18 * tipMask;

        const wingX = 0.0108 * p.noseWidth;
        const wingMask =
          Math.exp(-Math.pow((ax - wingX) / 0.0058, 2) - Math.pow((y + 0.015) / 0.0052, 2)) *
          smoothstep(0.05, 0.076, z);
        z += p.noseHeight * 0.42 * wingMask;
        x += sx * 0.0024 * wingMask;

        const nostrilMask =
          Math.exp(-Math.pow((ax - 0.0056 * p.noseWidth) / 0.0032, 2) - Math.pow((y + 0.0195) / 0.003, 2)) *
          smoothstep(0.055, 0.08, z);
        z -= 0.0024 * nostrilMask;
      }

      if (z > 0.038) {
        const philtrumEnv =
          smoothstep(-0.037, -0.028, y) * smoothstep(-0.018, -0.024, y) * smoothstep(0.045, 0.075, z);
        const philtrumGroove = Math.exp(-Math.pow(ax / 0.0042, 2)) * philtrumEnv;
        const philtrumPillar = Math.exp(-Math.pow((ax - 0.0052) / 0.0034, 2)) * philtrumEnv;
        z += -0.0007 * philtrumGroove + 0.00055 * philtrumPillar;

        const mouthSpanMask =
          Math.exp(-Math.pow(ax / 0.0175, 2)) *
          smoothstep(0.025, 0.012, ax) *
          smoothstep(0.04, 0.074, z);
        const bowCurve = 0.0006 * Math.exp(-Math.pow((ax - 0.0055) / 0.005, 2));
        const upperLipY = -0.0362 + bowCurve;
        const upperLipMask = Math.exp(-Math.pow((y - upperLipY) / 0.0056, 2)) * mouthSpanMask;
        z += 0.0018 * p.lipFullness * upperLipMask;

        const mouthCreaseMask =
          Math.exp(-Math.pow((y + 0.0414) / 0.0038, 2)) *
          Math.exp(-Math.pow(ax / 0.0175, 2)) *
          smoothstep(0.0245, 0.013, ax) *
          smoothstep(0.04, 0.074, z);
        z -= 0.0011 * mouthCreaseMask;

        const lowerSpanMask =
          Math.exp(-Math.pow(ax / 0.0148, 2)) *
          smoothstep(0.022, 0.011, ax) *
          smoothstep(0.04, 0.074, z);
        const lowerLipMask = Math.exp(-Math.pow((y + 0.0468) / 0.0058, 2)) * lowerSpanMask;
        z += 0.0020 * p.lipFullness * lowerLipMask;

        const mentolabialMask =
          Math.exp(-Math.pow(ax / 0.022, 2) - Math.pow((y + 0.0585) / 0.0082, 2)) *
          smoothstep(0.035, 0.07, z);
        z -= 0.0015 * mentolabialMask;
      }

      const chinFlat = Math.exp(-Math.pow(ax / (0.019 * p.chinWidthScale), 2.4));
      const chinMask =
        chinFlat *
        Math.exp(-Math.pow((y + 0.079) / 0.0135, 2)) *
        smoothstep(0.026, 0.068, z);
      z += p.chinForward * chinMask;
      y -= p.chinDrop * chinMask;

      const jawEdgeZ = 0.072 - ax * 1.12;
      const jawEdgeY = -0.086 + ax * 0.56;
      const behindJaw01 = smoothstep(jawEdgeZ + 0.01, jawEdgeZ - 0.024, z);
      const belowJaw01 = smoothstep(jawEdgeY + 0.008, jawEdgeY - 0.024, y);
      const lowerBack01 = smoothstep(-0.025, -0.068, y) * smoothstep(0.032, -0.03, z);
      const neckPull = clamp(Math.max(behindJaw01 * belowJaw01, lowerBack01 * 0.92), 0, 1);
      if (neckPull > 0.001) {
        const dxN = x;
        const dzN = z - p.neckCenterZ;
        const horizLen = Math.hypot(dxN, dzN);
        const targetR = p.neckBlendRadius;
        const targetX = horizLen > 0.0001 ? (dxN / horizLen) * targetR : 0;
        const targetZ = horizLen > 0.0001 ? p.neckCenterZ + (dzN / horizLen) * targetR : p.neckCenterZ;
        const targetY = Math.min(y, p.neckCenterY - 0.006);
        x = THREE.MathUtils.lerp(x, targetX, neckPull * 0.86);
        z = THREE.MathUtils.lerp(z, targetZ, neckPull * 0.86);
        y = THREE.MathUtils.lerp(y, targetY, neckPull * 0.42);
      }

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
    }
  }

  const indices: number[] = [];
  for (let r = 0; r < segsV; r++) {
    for (let c = 0; c < segsU; c++) {
      const a = r * cols + c;
      const b = r * cols + (c + 1);
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + (c + 1);
      if (r > 0) indices.push(a, d, b);
      if (r < segsV - 1) indices.push(b, d, e);
    }
  }

  const scratch = new Float32Array(positions.length);
  const laplaceStep = (src: Float32Array, dst: Float32Array, weight: number) => {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const o = idx * 3;
        if (r === 0 || r === segsV) {
          dst[o] = src[o];
          dst[o + 1] = src[o + 1];
          dst[o + 2] = src[o + 2];
          continue;
        }
        const cLeft = c === 0 ? segsU - 1 : c - 1;
        const cRight = c === segsU ? 1 : c + 1;
        const nUp = (r - 1) * cols + c;
        const nDn = (r + 1) * cols + c;
        const nL = r * cols + cLeft;
        const nR = r * cols + cRight;
        const avgX = 0.25 * (src[nUp * 3] + src[nDn * 3] + src[nL * 3] + src[nR * 3]);
        const avgY = 0.25 * (src[nUp * 3 + 1] + src[nDn * 3 + 1] + src[nL * 3 + 1] + src[nR * 3 + 1]);
        const avgZ = 0.25 * (src[nUp * 3 + 2] + src[nDn * 3 + 2] + src[nL * 3 + 2] + src[nR * 3 + 2]);
        dst[o] = src[o] + weight * (avgX - src[o]);
        dst[o + 1] = src[o + 1] + weight * (avgY - src[o + 1]);
        dst[o + 2] = src[o + 2] + weight * (avgZ - src[o + 2]);
      }
    }
  };

  for (let pass = 0; pass < p.smoothPasses; pass++) {
    laplaceStep(positions, scratch, p.smoothLambda);
    laplaceStep(scratch, positions, p.smoothMu);
  }

  for (let r = 0; r < rows; r++) {
    const a = r * cols * 3;
    const b = (r * cols + segsU) * 3;
    const mx = 0.5 * (positions[a] + positions[b]);
    const my = 0.5 * (positions[a + 1] + positions[b + 1]);
    const mz = 0.5 * (positions[a + 2] + positions[b + 2]);
    positions[a] = positions[b] = mx;
    positions[a + 1] = positions[b + 1] = my;
    positions[a + 2] = positions[b + 2] = mz;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const normAttr = geo.attributes.normal;
  for (let r = 0; r < rows; r++) {
    const i0 = r * cols;
    const i1 = r * cols + segsU;
    let nx = normAttr.getX(i0) + normAttr.getX(i1);
    let ny = normAttr.getY(i0) + normAttr.getY(i1);
    let nz = normAttr.getZ(i0) + normAttr.getZ(i1);
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    normAttr.setXYZ(i0, nx, ny, nz);
    normAttr.setXYZ(i1, nx, ny, nz);
  }
  normAttr.needsUpdate = true;
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export function createRoundedBox(w: number, h: number, d: number, radius?: number, segs = 2): THREE.BufferGeometry {
  const maxR = Math.min(w, h, d) * 0.46;
  const r = Math.min(maxR, radius ?? Math.min(w, h, d) * 0.28);
  const geo = new THREE.BoxGeometry(w, h, d, segs * 2, segs * 2, segs * 2);
  const pos = geo.attributes.position;
  const ix = Math.max(0.001, w * 0.5 - r);
  const iy = Math.max(0.001, h * 0.5 - r);
  const iz = Math.max(0.001, d * 0.5 - r);
  const v = new THREE.Vector3();
  const c = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    c.set(
      THREE.MathUtils.clamp(v.x, -ix, ix),
      THREE.MathUtils.clamp(v.y, -iy, iy),
      THREE.MathUtils.clamp(v.z, -iz, iz)
    );
    v.sub(c);
    const len = v.length();
    if (len > 1e-5) {
      v.multiplyScalar(r / len);
    }
    v.add(c);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createTaperedLimb(rTop: number, rMid: number, rBot: number, length: number, segs = 14): THREE.BufferGeometry {
  const half = length * 0.5;
  const pts = [
    new THREE.Vector2(0.0001, -half),
    new THREE.Vector2(rBot * 0.72, -half + length * 0.05),
    new THREE.Vector2(rBot, -half + length * 0.16),
    new THREE.Vector2(rMid, 0),
    new THREE.Vector2(rTop, half - length * 0.16),
    new THREE.Vector2(rTop * 0.74, half - length * 0.05),
    new THREE.Vector2(0.0001, half),
  ];
  const g = new THREE.LatheGeometry(pts, segs);
  g.computeVertexNormals();
  return g;
}

export function createRipstopCanvasTexture(baseHex: number, accentHex: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const c0 = new THREE.Color(baseHex);
  const c1 = new THREE.Color(accentHex);

  ctx.fillStyle = `#${c0.getHexString()}`;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle tactical ripstop grid & micro weave
  ctx.strokeStyle = `rgba(${Math.round(c1.r * 255)}, ${Math.round(c1.g * 255)}, ${Math.round(c1.b * 255)}, 0.16)`;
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
  for (let y = 0; y < 128; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const h = ((x * 37 + y * 91) ^ (x * y)) & 15;
      ctx.fillStyle = h > 8 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createKevlarWeaveTexture(baseHex: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const c0 = new THREE.Color(baseHex);
  ctx.fillStyle = `#${c0.getHexString()}`;
  ctx.fillRect(0, 0, 128, 128);

  const cell = 8;
  for (let y = 0; y < 128; y += cell) {
    for (let x = 0; x < 128; x += cell) {
      const alt = ((x / cell + y / cell) & 1) === 0;
      ctx.fillStyle = alt ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
      ctx.fillRect(x, y, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Helper to build a closed lofted anatomical cylinder along Y (-length/2 distal .. +length/2 proximal)
 * with welded seam normals and arbitrary directional cross-section modulation.
 */
function buildSculptedLoftY(
  length: number,
  radialSegs: number,
  heightSegs: number,
  evalRing: (
    t: number,
    theta: number,
    lat: number,
    ant: number
  ) => { rx: number; rz: number; offX?: number; offZ?: number }
): THREE.BufferGeometry {
  const cols = radialSegs + 1;
  const rows = heightSegs + 1;
  const ringVerts = cols * rows;
  // +2 pole vertices (bottom cap center, top cap center)
  const positions = new Float32Array((ringVerts + 2) * 3);
  const uvs = new Float32Array((ringVerts + 2) * 2);

  for (let r = 0; r < rows; r++) {
    const t = r / heightSegs;
    const y = (t - 0.5) * length;
    // Smooth end taper over first/last 6% so joints nestle organically without sharp cylinder rims
    const endTaper = smoothstep(0, 0.08, t) * smoothstep(1, 0.92, t);
    const capScale = 0.72 + 0.28 * endTaper;
    for (let c = 0; c < cols; c++) {
      const u = c / radialSegs;
      const theta = u * Math.PI * 2;
      const lat = Math.cos(theta); // +1 = +X, -1 = -X
      const ant = Math.sin(theta); // +1 = +Z (anterior), -1 = -Z (posterior)
      const { rx, rz, offX = 0, offZ = 0 } = evalRing(t, theta, lat, ant);
      const idx = r * cols + c;
      positions[idx * 3] = lat * rx * capScale + offX;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = ant * rz * capScale + offZ;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = t;
    }
  }

  const botPole = ringVerts;
  const topPole = ringVerts + 1;
  const botCenter = evalRing(0, 0, 0, 0);
  const topCenter = evalRing(1, 0, 0, 0);
  positions[botPole * 3] = botCenter.offX || 0;
  positions[botPole * 3 + 1] = -length * 0.5;
  positions[botPole * 3 + 2] = botCenter.offZ || 0;
  uvs[botPole * 2] = 0.5;
  uvs[botPole * 2 + 1] = 0;

  positions[topPole * 3] = topCenter.offX || 0;
  positions[topPole * 3 + 1] = length * 0.5;
  positions[topPole * 3 + 2] = topCenter.offZ || 0;
  uvs[topPole * 2] = 0.5;
  uvs[topPole * 2 + 1] = 1;

  const indices: number[] = [];
  for (let r = 0; r < heightSegs; r++) {
    for (let c = 0; c < radialSegs; c++) {
      const a = r * cols + c;
      const b = r * cols + (c + 1);
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + (c + 1);
      indices.push(a, b, d, b, e, d);
    }
  }
  // Bottom cap (normals pointing -Y)
  for (let c = 0; c < radialSegs; c++) {
    indices.push(botPole, c + 1, c);
  }
  // Top cap (normals pointing +Y)
  const topRow = heightSegs * cols;
  for (let c = 0; c < radialSegs; c++) {
    indices.push(topPole, topRow + c, topRow + c + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Weld seam normals (c = 0 and c = radialSegs) so lighting wraps without a vertical crease
  const norm = geo.attributes.normal;
  for (let r = 0; r < rows; r++) {
    const i0 = r * cols;
    const i1 = r * cols + radialSegs;
    let nx = norm.getX(i0) + norm.getX(i1);
    let ny = norm.getY(i0) + norm.getY(i1);
    let nz = norm.getZ(i0) + norm.getZ(i1);
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    norm.setXYZ(i0, nx, ny, nz);
    norm.setXYZ(i1, nx, ny, nz);
  }
  norm.needsUpdate = true;
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Anatomical thigh (+Y hip .. -Y knee, +Z anterior, +sideSign*X lateral):
 * Features vastus lateralis sweep, rectus femoris crest, low VMO teardrop above knee, and hamstring bulk.
 */
export function createSculptedThighGeo(length: number, sideSign: number): THREE.BufferGeometry {
  return buildSculptedLoftY(length, 18, 16, (t, _theta, lat, ant) => {
    const out = lat * sideSign; // +1 outer/lateral, -1 inner/medial
    // t=0 knee .. t~0.80 hip pivot .. t=1.0 proximal pelvis socket insertion
    const limbT = clamp(t / 0.84, 0, 1);
    const baseR = 0.068 + 0.023 * Math.pow(limbT, 0.85) + 0.005 * Math.sin(limbT * Math.PI);
    const vastusLat = Math.max(0, out) * Math.exp(-Math.pow((limbT - 0.56) / 0.28, 2)) * 0.010;
    const rectusFem = Math.max(0, ant) * Math.exp(-Math.pow((limbT - 0.50) / 0.26, 2)) * 0.007;
    const vmoTeardrop =
      Math.max(0, -out * 0.7 + ant * 0.55) * Math.exp(-Math.pow((limbT - 0.20) / 0.14, 2)) * 0.009;
    const hamstring = Math.max(0, -ant) * Math.exp(-Math.pow((limbT - 0.58) / 0.27, 2)) * 0.011;
    const gluteBack = Math.max(0, -ant) * smoothstep(0.68, 0.96, limbT) * 0.012;
    const kneeTaper = 1 - Math.exp(-Math.pow(limbT / 0.16, 2)) * 0.06;
    const socketFit = 1 - 0.14 * smoothstep(0.84, 1.0, t);

    const rx = (baseR * 0.98 + vastusLat + vmoTeardrop * 0.7) * kneeTaper * socketFit;
    const rz = (baseR * 1.01 + rectusFem + hamstring + gluteBack + vmoTeardrop * 0.4) * kneeTaper * socketFit;
    const offX =
      sideSign *
      (0.005 * Math.sin(limbT * Math.PI * 0.85) -
        0.004 * smoothstep(0, 0.4, limbT) -
        0.016 * smoothstep(0.74, 1.0, t));
    const offZ =
      0.003 * Math.sin(limbT * Math.PI) -
      0.014 * smoothstep(0.40, 0.82, t) -
      0.014 * smoothstep(0.76, 1.0, t);
    return { rx, rz, offX, offZ };
  });
}

/**
 * Anatomical calf (+Y knee .. -Y ankle, +Z shin, -Z gastrocnemius, +sideSign*X lateral):
 * Twin gastrocnemius heads (medial fuller/lower, lateral higher), crisp tibial shin crest,
 * narrowed Achilles tendon above ankle, and medial/lateral malleolus ankle bone prominences.
 */
export function createSculptedCalfGeo(length: number, sideSign: number): THREE.BufferGeometry {
  return buildSculptedLoftY(length, 18, 16, (t, _theta, lat, ant) => {
    const out = lat * sideSign;
    const baseR = 0.056 + 0.025 * Math.pow(t, 0.78);
    // Lateral gastroc belly peaks higher (~t=0.68), medial belly slightly fuller and lower (~t=0.60)
    const gastrocLat =
      Math.max(0, -ant * 0.85 + out * 0.45) * Math.exp(-Math.pow((t - 0.68) / 0.18, 2)) * 0.020;
    const gastrocMed =
      Math.max(0, -ant * 0.85 - out * 0.45) * Math.exp(-Math.pow((t - 0.60) / 0.19, 2)) * 0.023;
    const soleus = Math.max(0, -ant * 0.6 + Math.abs(out) * 0.35) * Math.exp(-Math.pow((t - 0.42) / 0.22, 2)) * 0.008;
    // Crisp anterior tibial ridge running down front of lower leg
    const tibialCrest = Math.pow(Math.max(0, ant), 3) * (0.009 + 0.004 * t);
    // Concave Achilles hollow narrowing just above ankle (t = 0.08..0.28)
    const achillesPinch = Math.max(0, -ant * 0.7 + (1 - Math.abs(out)) * 0.3) * Math.exp(-Math.pow((t - 0.18) / 0.11, 2)) * 0.011;
    // Malleolus ankle bone prominences (medial slightly higher than lateral)
    const malleolusLat = Math.max(0, out) * Math.exp(-Math.pow((t - 0.075) / 0.055, 2)) * 0.0085;
    const malleolusMed = Math.max(0, -out) * Math.exp(-Math.pow((t - 0.105) / 0.055, 2)) * 0.0095;

    const rx = baseR * 0.93 + (gastrocLat + gastrocMed) * 0.34 + soleus + malleolusLat + malleolusMed;
    const rz = baseR * 1.04 + gastrocLat + gastrocMed + soleus + tibialCrest - achillesPinch;
    const offZ = -0.009 * Math.exp(-Math.pow((t - 0.64) / 0.22, 2)) + 0.004 * smoothstep(0.1, 0.9, t);
    return { rx, rz, offZ };
  });
}

/**
 * Anatomical knee joint cap: sculpted femoral condyles + anterior patella prominence.
 */
export function createSculptedKneeCapGeo(sideSign: number): THREE.BufferGeometry {
  return buildSculptedLoftY(0.155, 16, 10, (t, _theta, lat, ant) => {
    const out = lat * sideSign;
    const env = Math.sin(t * Math.PI);
    const patella = Math.pow(Math.max(0, ant), 2.2) * Math.exp(-Math.pow((t - 0.56) / 0.24, 2)) * 0.022;
    const condyles = Math.abs(out) * Math.exp(-Math.pow((t - 0.52) / 0.28, 2)) * 0.012;
    const backHollow = Math.max(0, -ant) * Math.exp(-Math.pow((t - 0.50) / 0.24, 2)) * 0.010;
    return {
      rx: (0.068 + 0.020 * env) + condyles,
      rz: (0.068 + 0.018 * env) + patella - backHollow,
      offZ: 0.005 * env,
    };
  });
}

/**
 * Multi-part anatomical tactical combat boot geometries (bottom of outsole strictly at y = -0.111).
 */
export function createSculptedBootParts(sideSign: number): {
  shaftGeo: THREE.BufferGeometry;
  heelGeo: THREE.BufferGeometry;
  vampGeo: THREE.BufferGeometry;
  toeGeo: THREE.BufferGeometry;
  soleGeo: THREE.BufferGeometry;
} {
  // 1. High ankle shaft with sculpted Achilles dip at back & padded collar
  const shaftGeo = buildSculptedLoftY(0.152, 16, 10, (t, _theta, lat, ant) => {
    const out = lat * sideSign;
    const collarRoll = Math.exp(-Math.pow((t - 0.88) / 0.11, 2)) * 0.006;
    const achillesDip = Math.max(0, -ant) * smoothstep(0.55, 1.0, t) * 0.009;
    const malleolusFit = Math.abs(out) * Math.exp(-Math.pow((t - 0.38) / 0.24, 2)) * 0.005;
    return {
      rx: 0.062 + 0.008 * t + collarRoll + malleolusFit,
      rz: 0.068 + 0.008 * t + collarRoll - achillesDip,
      offZ: ant > 0 ? 0.004 * (1 - t) : 0,
    };
  });

  // 2. Molded heel counter cradling calcaneus (-Z)
  const heelGeo = buildSculptedLoftY(0.088, 14, 8, (t, _theta, _lat, ant) => {
    const belly = Math.sin(t * Math.PI);
    return {
      rx: 0.056 + 0.006 * (1 - t) + 0.004 * belly,
      rz: 0.064 + 0.009 * (1 - t) + (ant < 0 ? 0.008 * (1 - t) : 0),
      offZ: -0.006 * (1 - t),
    };
  });

  // 3. Contoured vamp / midfoot instep sloping smoothly from ankle to forefoot
  const vampGeo = buildSculptedLoftY(0.145, 16, 10, (t, _theta, lat, ant) => {
    const out = lat * sideSign;
    // Vamp extends along Y locally before rotation into +Z foot axis
    const instep = Math.max(0, ant) * Math.pow(t, 0.7) * 0.016;
    const asymToe = out > 0 ? (1 - t) * 0.005 : -(1 - t) * 0.003;
    return {
      rx: 0.058 + 0.006 * Math.sin(t * Math.PI) + asymToe,
      rz: 0.036 + 0.018 * t + instep,
      offX: sideSign * 0.004 * (1 - t),
    };
  });

  // 4. Ballistic reinforced toe cap
  const toeGeo = createRoundedBox(0.112, 0.058, 0.092, 0.024, 2);

  // 5. Lugged sole profile with sculpted midfoot arch cutout (strictly bottom at local y = -0.016)
  const soleShape = new THREE.Shape();
  // Build side profile along X(z_forward) and Y(height): heel at -0.082, arch at +0.025, ball/toe at +0.175
  soleShape.moveTo(-0.082, 0.0);
  soleShape.lineTo(-0.015, 0.0); // heel block bottom
  soleShape.lineTo(0.008, 0.008); // arch recess
  soleShape.lineTo(0.058, 0.008);
  soleShape.lineTo(0.075, 0.0); // forefoot contact
  soleShape.lineTo(0.168, 0.0);
  soleShape.quadraticCurveTo(0.184, 0.006, 0.182, 0.024); // toe rocker curl
  soleShape.lineTo(0.162, 0.030);
  soleShape.lineTo(-0.068, 0.030);
  soleShape.quadraticCurveTo(-0.086, 0.026, -0.082, 0.0);
  const soleGeo = new THREE.ExtrudeGeometry(soleShape, {
    depth: 0.120,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  // Center extrusion depth around X=0 and align X_shape->+Z, Y_shape->+Y with sole bottom at y=-0.015
  soleGeo.translate(0, -0.010, -0.060);
  soleGeo.rotateY(-Math.PI / 2);
  soleGeo.computeVertexNormals();

  return { shaftGeo, heelGeo, vampGeo, toeGeo, soleGeo };
}

/**
 * Anatomical upper arm (+Y shoulder .. -Y elbow, +Z biceps/anterior, -Z triceps/posterior, +sideSign*X lateral deltoid).
 */
export function createSculptedUpperArmGeo(length: number, sideSign: number): THREE.BufferGeometry {
  return buildSculptedLoftY(length, 16, 12, (t, _theta, lat, ant) => {
    const out = lat * sideSign;
    const baseR = 0.066 + 0.018 * t;
    const deltoid = Math.max(0, out * 0.8 + ant * 0.2) * smoothstep(0.55, 0.96, t) * 0.017;
    const biceps = Math.max(0, ant) * Math.exp(-Math.pow((t - 0.46) / 0.24, 2)) * 0.016;
    const triceps = Math.max(0, -ant) * Math.exp(-Math.pow((t - 0.56) / 0.24, 2)) * 0.015;
    const elbowPinch = 1 - Math.exp(-Math.pow(t / 0.14, 2)) * 0.08;
    return {
      rx: (baseR * 0.94 + deltoid + triceps * 0.35) * elbowPinch,
      rz: (baseR * 1.02 + biceps + triceps + deltoid * 0.35) * elbowPinch,
      offZ: 0.004 * Math.sin(t * Math.PI),
    };
  });
}

/**
 * Anatomical forearm (+Y elbow .. -Y wrist, +Z flexor, +sideSign*X brachioradialis/ulna ridge).
 */
export function createSculptedForearmGeo(length: number, sideSign: number): THREE.BufferGeometry {
  return buildSculptedLoftY(length, 16, 12, (t, _theta, lat, ant) => {
    const out = lat * sideSign;
    const baseR = 0.044 + 0.025 * Math.pow(t, 0.82);
    const brachio = Math.max(0, out * 0.75 + ant * 0.55) * Math.exp(-Math.pow((t - 0.66) / 0.22, 2)) * 0.013;
    const flexor = Math.max(0, ant) * Math.exp(-Math.pow((t - 0.58) / 0.25, 2)) * 0.010;
    const ulnaRidge = Math.max(0, -ant * 0.5 + out * 0.65) * 0.0045;
    // Subtle wrist bone flare right at distal end (t ~ 0.06)
    const wristFlare = Math.exp(-Math.pow((t - 0.06) / 0.06, 2)) * 0.004;
    return {
      rx: baseR * 1.06 + brachio + ulnaRidge + wristFlare,
      rz: baseR * 0.90 + flexor + brachio * 0.4,
    };
  });
}

/**
 * Volumetric 3rd-person metacarpal palm with thumb thenar heel, outer hypothenar heel & diagonal knuckle arch.
 */
export function createSculptedPalm3PGeo(sideSign: number): THREE.BufferGeometry {
  const geo = buildSculptedLoftY(0.092, 16, 8, (t, _theta, lat, ant) => {
    // t=0 wrist end, t=1 knuckle end; local Y later rotated to +Z forward along palm
    const thumbSide = lat * sideSign; // +1 radial/thumb edge, -1 pinky edge
    const flare = 0.82 + 0.24 * Math.pow(t, 0.7);
    const thenar = Math.max(0, thumbSide * 0.7 - ant * 0.5) * Math.exp(-Math.pow((t - 0.36) / 0.26, 2)) * 0.009;
    const hypothenar = Math.max(0, -thumbSide * 0.75 - ant * 0.5) * Math.exp(-Math.pow((t - 0.42) / 0.3, 2)) * 0.007;
    const cup = Math.max(0, -ant) * Math.exp(-Math.pow((t - 0.65) / 0.24, 2)) * 0.004;
    return {
      rx: 0.043 * flare + thenar * 0.6 + hypothenar * 0.6,
      rz: 0.0185 * (1 + 0.1 * t) + thenar + hypothenar - cup,
    };
  });
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Anatomically sculpted D-profile phalanx extending along -Z (0 proximal .. -length distal):
 * - Flatter palmar underside (+grip cushion), curved dorsal arch
 * - Flared condyle knuckles at proximal/distal ends + pinched mid-shaft waist
 * - For distal phalanx (`isDistal = true`), contoured pulp pad + bevelled dorsal tip dome
 */
export function createSculptedPhalanxGeo(
  length: number,
  radius: number,
  isDistal = false
): THREE.BufferGeometry {
  const radialSegs = 14;
  const zSegs = 10;
  const cols = radialSegs + 1;
  const rows = zSegs + 1;
  const ringVerts = cols * rows;
  const positions = new Float32Array((ringVerts + 2) * 3);
  const uvs = new Float32Array((ringVerts + 2) * 2);

  for (let r = 0; r < rows; r++) {
    const t = r / zSegs;
    const z = -t * length;
    // Gentle, continuous gloved finger taper without harsh bony joint flares
    const proxCondyle = Math.exp(-Math.pow((t - 0.12) / 0.14, 2)) * 0.02;
    const shaftWaist = -Math.exp(-Math.pow((t - 0.50) / 0.24, 2)) * 0.02;
    const distCondyle = isDistal
      ? -Math.pow(Math.max(0, (t - 0.58) / 0.42), 1.65) * 0.24
      : Math.exp(-Math.pow((t - 0.88) / 0.14, 2)) * 0.02;
    const endSeal = smoothstep(0, 0.06, t) * (isDistal ? smoothstep(1.0, 0.86, t) : smoothstep(1.0, 0.94, t));
    const taper = (1 - t * (isDistal ? 0.14 : 0.09) + proxCondyle + shaftWaist + distCondyle) * (0.78 + 0.22 * endSeal);

    for (let c = 0; c < cols; c++) {
      const u = c / radialSegs;
      const theta = u * Math.PI * 2;
      const cx = Math.cos(theta);
      const sy = Math.sin(theta); // +Y dorsal, -Y palmar

      // D-profile cross section: wider side-to-side, arched dorsally, flatter & padded palmarly
      const rx = radius * 1.12 * taper;
      let ry = radius * (sy >= 0 ? 0.96 : 0.78) * taper;
      if (sy < -0.25) {
        // Volar pad bulge near distal pulp or slight proximal crease compression
        const pulp = isDistal ? Math.exp(-Math.pow((t - 0.62) / 0.24, 2)) * 0.14 : -Math.exp(-Math.pow((t - 0.45) / 0.22, 2)) * 0.06;
        ry *= 0.92 + pulp;
      }
      // Subtle angled nail-bed slope on dorsal distal fingertip
      let yOff = 0;
      if (isDistal && t > 0.45) {
        yOff = -((t - 0.45) / 0.55) * radius * 0.16;
      }

      const idx = r * cols + c;
      positions[idx * 3] = cx * rx;
      positions[idx * 3 + 1] = sy * ry + yOff;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = t;
    }
  }

  const proxPole = ringVerts;
  const distPole = ringVerts + 1;
  positions[proxPole * 3] = 0;
  positions[proxPole * 3 + 1] = 0;
  positions[proxPole * 3 + 2] = 0.001;
  uvs[proxPole * 2] = 0.5;
  uvs[proxPole * 2 + 1] = 0;

  positions[distPole * 3] = 0;
  positions[distPole * 3 + 1] = isDistal ? -radius * 0.18 : 0;
  positions[distPole * 3 + 2] = -length - radius * (isDistal ? 0.34 : 0.12);
  uvs[distPole * 2] = 0.5;
  uvs[distPole * 2 + 1] = 1;

  const indices: number[] = [];
  for (let r = 0; r < zSegs; r++) {
    for (let c = 0; c < radialSegs; c++) {
      const a = r * cols + c;
      const b = r * cols + (c + 1);
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + (c + 1);
      indices.push(a, d, b, b, d, e);
    }
  }
  for (let c = 0; c < radialSegs; c++) {
    indices.push(proxPole, c, c + 1);
  }
  const distRow = zSegs * cols;
  for (let c = 0; c < radialSegs; c++) {
    indices.push(distPole, distRow + c + 1, distRow + c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const norm = geo.attributes.normal;
  for (let r = 0; r < rows; r++) {
    const i0 = r * cols;
    const i1 = r * cols + radialSegs;
    let nx = norm.getX(i0) + norm.getX(i1);
    let ny = norm.getY(i0) + norm.getY(i1);
    let nz = norm.getZ(i0) + norm.getZ(i1);
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    norm.setXYZ(i0, nx, ny, nz);
    norm.setXYZ(i1, nx, ny, nz);
  }
  norm.needsUpdate = true;
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}
