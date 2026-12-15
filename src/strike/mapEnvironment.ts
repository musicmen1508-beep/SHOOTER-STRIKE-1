import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LoadedStrikeAssets } from './types';

export interface Dust2Environment {
  worldMeshes: THREE.Mesh[];
  sun: THREE.DirectionalLight;
  sunTarget: THREE.Object3D;
  update: (dt: number, focusPos: THREE.Vector3) => void;
  groundAt: (x: number, y: number, z: number) => number | null;
  collide: (p: THREE.Vector3, r: number, feet: number) => void;
  probeWall: (x: number, z: number, feet: number, dirX: number, dirZ: number, maxDist: number, r: number) => number;
  los: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
  nodeAt: (p: THREE.Vector3) => number;
  rndCell: () => THREE.Vector3;
  astar: (a: THREE.Vector3, b: THREE.Vector3) => THREE.Vector3[] | null;
  dispose: () => void;
}

function createSurfaceDetailMaps(img: HTMLImageElement): {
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
      const gx = lum(x + 1, y) - lum(x - 1, y);
      const gy = lum(x, y + 1) - lum(x, y - 1);
      const edge = Math.min(45, Math.hypot(gx, gy) * 0.35);
      const bVal = Math.max(0, Math.min(255, Math.round(c * 0.85 + 25 - edge * 0.35)));
      // Roughness map modulates between ~0.68 (matte polished stone/metal) and ~0.95 (crevices/sand)
      const rVal = Math.max(170, Math.min(246, Math.round(234 - c * 0.22 + edge * 0.45)));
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

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.magFilter = THREE.LinearFilter;
  bumpMap.minFilter = THREE.LinearMipmapLinearFilter;
  bumpMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.needsUpdate = true;

  return { bumpMap, roughnessMap };
}

function createDesertSandTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#b99f77';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 2) {
    const ripple = Math.sin(y * 0.22) * 8;
    for (let x = 0; x < 256; x += 2) {
      const grain = (((x * 73 + y * 139) ^ (x * y)) & 31) - 15;
      const shade = Math.round(ripple + grain * 0.55);
      const r = Math.max(0, Math.min(255, 184 + shade));
      const g = Math.max(0, Math.min(255, 158 + shade));
      const b = Math.max(0, Math.min(255, 118 + Math.round(shade * 0.7)));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  return tex;
}

function createDesertSkyDome(sunDir: THREE.Vector3): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(180, 32, 18);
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
        col += vec3(1.0, 0.90, 0.72) * pow(sunAmt, 14.0) * 0.28;
        col += vec3(1.0, 0.96, 0.88) * smoothstep(0.9965, 0.9994, sunAmt) * 1.1;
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
  const count = 160;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 76;
    positions[i * 3 + 1] = 0.5 + Math.random() * 10;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 76;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  g.addColorStop(0, 'rgba(255,244,218,0.85)');
  g.addColorStop(1, 'rgba(255,244,218,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const sprite = new THREE.CanvasTexture(c);
  sprite.colorSpace = THREE.SRGBColorSpace;

  const mat = new THREE.PointsMaterial({
    map: sprite,
    size: 0.22,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    color: 0xf4dec0,
  });
  const points = new THREE.Points(geo, mat);
  points.raycast = () => {};
  points.frustumCulled = false;
  return { points, basePositions: new Float32Array(positions) };
}

export function buildDust2Environment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  assets: LoadedStrikeAssets,
  isSoftwareGl: boolean
): Dust2Environment {
  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Desert lighting, atmospheric fog, IBL, and Sky Dome
  scene.background = new THREE.Color(0xdcc6a4);
  scene.fog = new THREE.FogExp2(0xd8c3a5, 0.0085);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envTarget = pmrem.fromScene(roomEnv, 0.04);
  scene.environment = envTarget.texture;
  roomEnv.dispose();
  pmrem.dispose();
  disposables.push(envTarget);

  const sunDir = new THREE.Vector3(24, 42, 16).normalize();
  const skyDome = createDesertSkyDome(sunDir);
  scene.add(skyDome);
  disposables.push(skyDome.geometry, skyDome.material as THREE.Material);

  const hemi = new THREE.HemisphereLight(0xbcd8f8, 0x9b7c56, 0.85);
  scene.add(hemi);

  const sunTarget = new THREE.Object3D();
  scene.add(sunTarget);

  const sun = new THREE.DirectionalLight(0xfff0d4, 2.25);
  sun.position.copy(sunDir).multiplyScalar(64);
  sun.target = sunTarget;
  sun.castShadow = !isSoftwareGl;
  const shadowSize = isSoftwareGl ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.near = 6;
  sun.shadow.camera.far = 135;
  sun.shadow.camera.left = -36;
  sun.shadow.camera.right = 36;
  sun.shadow.camera.top = 36;
  sun.shadow.camera.bottom = -36;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.025;
  scene.add(sun);

  // Subtle desert bounce fill from opposite azimuth
  const bounceLight = new THREE.DirectionalLight(0xdfbc8c, 0.42);
  bounceLight.position.set(-28, 18, -22);
  scene.add(bounceLight);

  // 2. Dust 2 geometry + upgraded PBR materials + procedural bump & roughness maps
  const worldMeshes: THREE.Mesh[] = [];
  const md = assets.dust2Meta;
  const mapBuf = assets.dust2Buf;
  const maxAniso = Math.min(isSoftwareGl ? 2 : 8, renderer.capabilities.getMaxAnisotropy());

  for (const mt of Object.keys(md.groups)) {
    const g = md.groups[mt];
    const n = g.nv;
    const P = new Float32Array(mapBuf, g.off, n * 3);
    const U = new Float32Array(mapBuf, g.off + n * 12, n * 2);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    geo.computeVertexNormals();

    const img = assets.dtexImages[mt];
    const colorTex = new THREE.Texture(img);
    colorTex.colorSpace = THREE.SRGBColorSpace;
    colorTex.wrapS = THREE.RepeatWrapping;
    colorTex.wrapT = THREE.RepeatWrapping;
    colorTex.magFilter = THREE.LinearFilter;
    colorTex.minFilter = THREE.LinearMipmapLinearFilter;
    colorTex.anisotropy = maxAniso;
    colorTex.needsUpdate = true;

    const detail = img ? createSurfaceDetailMaps(img) : null;
    if (detail) {
      detail.bumpMap.anisotropy = maxAniso;
      detail.roughnessMap.anisotropy = maxAniso;
      disposables.push(detail.bumpMap, detail.roughnessMap);
    }

    const mat = new THREE.MeshStandardMaterial({
      map: colorTex,
      bumpMap: detail?.bumpMap ?? null,
      bumpScale: 0.038,
      roughnessMap: detail?.roughnessMap ?? null,
      roughness: detail ? 1.0 : 0.84,
      metalness: 0.04,
      envMapIntensity: 0.44,
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = !isSoftwareGl;
    mesh.receiveShadow = !isSoftwareGl;
    scene.add(mesh);
    worldMeshes.push(mesh);
    disposables.push(geo, colorTex, mat);
  }

  // Outer desert terrain skirt below Dust 2's lowest geometry (-13.005) blending seamlessly into desert fog
  const desertSandTex = createDesertSandTexture();
  desertSandTex.anisotropy = maxAniso;
  const desertFloorGeo = new THREE.PlaneGeometry(420, 420);
  const desertFloorMat = new THREE.MeshStandardMaterial({
    map: desertSandTex,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.25,
  });
  const desertFloor = new THREE.Mesh(desertFloorGeo, desertFloorMat);
  desertFloor.rotation.x = -Math.PI / 2;
  desertFloor.position.y = -15.5;
  desertFloor.receiveShadow = !isSoftwareGl;
  desertFloor.raycast = () => {};
  scene.add(desertFloor);
  disposables.push(desertSandTex, desertFloorGeo, desertFloorMat);

  // Subtle floating dust particles in sunlight
  const dust = createDustParticles();
  if (!isSoftwareGl) {
    scene.add(dust.points);
  }
  disposables.push(dust.points.geometry, dust.points.material as THREE.Material);

  // 3. Spatial-hash 4m wall collision grid (identical physics to Strike_Mobile_FPS_v14)
  const SG: Record<string, number[][]> = {};
  const CZ = 4;
  for (const s of md.segs) {
    const x0 = Math.floor(Math.min(s[0], s[2]) / CZ) - 1;
    const x1 = Math.floor(Math.max(s[0], s[2]) / CZ) + 1;
    const z0 = Math.floor(Math.min(s[1], s[3]) / CZ) - 1;
    const z1 = Math.floor(Math.max(s[1], s[3]) / CZ) + 1;
    for (let i = x0; i <= x1; i++) {
      for (let j = z0; j <= z1; j++) {
        const k = `${i},${j}`;
        (SG[k] || (SG[k] = [])).push(s);
      }
    }
  }

  function collide(p: THREE.Vector3, r: number, feet: number) {
    const gx = Math.floor(p.x / CZ);
    const gz = Math.floor(p.z / CZ);
    for (let i = gx - 1; i <= gx + 1; i++) {
      for (let j = gz - 1; j <= gz + 1; j++) {
        const L = SG[`${i},${j}`];
        if (!L) continue;
        for (const s of L) {
          if (s[5] < feet + 0.62 || s[4] > feet + 1.6) continue;
          const ex = s[2] - s[0];
          const ez = s[3] - s[1];
          const L2 = ex * ex + ez * ez || 1e-6;
          let t = ((p.x - s[0]) * ex + (p.z - s[1]) * ez) / L2;
          t = Math.max(0, Math.min(1, t));
          const dx = p.x - (s[0] + ex * t);
          const dz = p.z - (s[1] + ez * t);
          const d = Math.hypot(dx, dz);
          if (d < 1e-6) {
            p.x += r;
          } else if (d < r) {
            const k = (r - d) / d;
            p.x += dx * k;
            p.z += dz * k;
          }
        }
      }
    }
  }

  function probeWall(
    x: number,
    z: number,
    feet: number,
    dirX: number,
    dirZ: number,
    maxDist: number,
    r: number
  ): number {
    const r2 = r * r;
    const steps = 6;
    for (let step = 1; step <= steps; step++) {
      const dist = (maxDist * step) / steps;
      const px = x + dirX * dist;
      const pz = z + dirZ * dist;
      const gx = Math.floor(px / CZ);
      const gz = Math.floor(pz / CZ);
      for (let i = gx - 1; i <= gx + 1; i++) {
        for (let j = gz - 1; j <= gz + 1; j++) {
          const L = SG[`${i},${j}`];
          if (!L) continue;
          for (const s of L) {
            if (s[5] < feet + 0.62 || s[4] > feet + 1.6) continue;
            const ex = s[2] - s[0];
            const ez = s[3] - s[1];
            const L2 = ex * ex + ez * ez || 1e-6;
            let t = ((px - s[0]) * ex + (pz - s[1]) * ez) / L2;
            t = Math.max(0, Math.min(1, t));
            const dx = px - (s[0] + ex * t);
            const dz = pz - (s[1] + ez * t);
            if (dx * dx + dz * dz < r2) {
              return Math.max(0, dist - r * 0.45);
            }
          }
        }
      }
    }
    return maxDist;
  }

  // 4. Raycast ground height & line-of-sight
  const gray = new THREE.Raycaster();
  const gdn = new THREE.Vector3(0, -1, 0);
  const gOrigin = new THREE.Vector3();

  function groundAt(x: number, y: number, z: number): number | null {
    gOrigin.set(x, y, z);
    gray.set(gOrigin, gdn);
    gray.far = 8;
    const h = gray.intersectObjects(worldMeshes, false)[0];
    return h ? h.point.y : null;
  }

  const rc = new THREE.Raycaster();
  const losDir = new THREE.Vector3();

  function los(a: THREE.Vector3, b: THREE.Vector3): boolean {
    losDir.copy(b).sub(a);
    const L = losDir.length();
    if (L < 1e-4) return true;
    losDir.divideScalar(L);
    rc.set(a, losDir);
    rc.far = L;
    return rc.intersectObjects(worldMeshes, false).length === 0;
  }

  // 5. NavMesh A* pathfinder
  const NM = assets.navMeta;
  const NB = assets.navBuf;
  const NN = NM.n;
  const NXs = new Float32Array(NB, 0, NN);
  const NZs = new Float32Array(NB, NN * 4, NN);
  const NYs = new Float32Array(NB, NN * 8, NN);
  const NOF = new Uint32Array(NB, NN * 12, NN + 1);
  const NED = new Uint16Array(NB, NN * 12 + (NN + 1) * 4, NM.ne);
  const NG: Record<string, number[]> = {};
  for (let i = 0; i < NN; i++) {
    const k = `${Math.floor(NXs[i])},${Math.floor(NZs[i])}`;
    (NG[k] || (NG[k] = [])).push(i);
  }

  const nodeV = (n: number) => new THREE.Vector3(NXs[n], NYs[n], NZs[n]);

  function nodeAt(p: THREE.Vector3): number {
    const gx = Math.floor(p.x);
    const gz = Math.floor(p.z);
    let best = -1;
    let bd = 1e9;
    for (let r = 1; r <= 4 && best < 0; r++) {
      for (let i = gx - r; i <= gx + r; i++) {
        for (let j = gz - r; j <= gz + r; j++) {
          const L = NG[`${i},${j}`];
          if (!L) continue;
          for (const n of L) {
            const d = Math.hypot(NXs[n] - p.x, NZs[n] - p.z) + Math.abs(NYs[n] - p.y) * 0.6;
            if (d < bd) {
              bd = d;
              best = n;
            }
          }
        }
      }
    }
    return best;
  }

  function rndCell(): THREE.Vector3 {
    return nodeV((Math.random() * NN) | 0);
  }

  const hp: Array<[number, number]> = [];
  function hpush(f: number, n: number) {
    hp.push([f, n]);
    let i = hp.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hp[p][0] <= hp[i][0]) break;
      const t = hp[p];
      hp[p] = hp[i];
      hp[i] = t;
      i = p;
    }
  }

  function hpop(): [number, number] {
    const top = hp[0];
    const last = hp.pop()!;
    if (hp.length) {
      hp[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < hp.length && hp[l][0] < hp[m][0]) m = l;
        if (r < hp.length && hp[r][0] < hp[m][0]) m = r;
        if (m === i) break;
        const t = hp[m];
        hp[m] = hp[i];
        hp[i] = t;
        i = m;
      }
    }
    return top;
  }

  const gScore = new Float32Array(NN);
  const cameFrom = new Int32Array(NN);
  const closed = new Uint8Array(NN);

  function astar(a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3[] | null {
    const s = nodeAt(a);
    const t = nodeAt(b);
    if (s < 0 || t < 0) return null;
    if (s === t) return [];
    gScore.fill(1e9);
    cameFrom.fill(-1);
    closed.fill(0);
    hp.length = 0;
    gScore[s] = 0;
    hpush(0, s);
    let it = 0;
    while (hp.length && it++ < 6000) {
      const [, c] = hpop();
      if (closed[c]) continue;
      closed[c] = 1;
      if (c === t) {
        const p: THREE.Vector3[] = [];
        let k = c;
        while (k !== s && k >= 0) {
          p.push(nodeV(k));
          k = cameFrom[k];
        }
        return p.reverse();
      }
      for (let e = NOF[c]; e < NOF[c + 1]; e++) {
        const n = NED[e];
        if (closed[n]) continue;
        const ng = gScore[c] + Math.hypot(NXs[c] - NXs[n], NZs[c] - NZs[n]) + Math.abs(NYs[c] - NYs[n]) * 0.5;
        if (ng < gScore[n]) {
          gScore[n] = ng;
          cameFrom[n] = c;
          hpush(ng + Math.hypot(NXs[n] - NXs[t], NZs[n] - NZs[t]), n);
        }
      }
    }
    return null;
  }

  let dustTime = 0;
  function update(dt: number, focusPos: THREE.Vector3) {
    // Keep shadow map centered around active player so shadows stay crisp
    const snap = 0.5;
    const tx = Math.round(focusPos.x / snap) * snap;
    const tz = Math.round(focusPos.z / snap) * snap;
    sunTarget.position.set(tx, focusPos.y * 0.5, tz);
    sunTarget.updateMatrixWorld();
    sun.position.set(tx + sunDir.x * 64, sunDir.y * 64, tz + sunDir.z * 64);

    if (!isSoftwareGl) {
      dustTime += dt;
      const posAttr = dust.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] = dust.basePositions[i] + Math.sin(dustTime * 0.35 + i) * 0.8;
        arr[i + 1] = dust.basePositions[i + 1] + Math.cos(dustTime * 0.25 + i * 0.3) * 0.4;
      }
      posAttr.needsUpdate = true;
    }
  }

  function dispose() {
    scene.remove(skyDome, desertFloor, hemi, sun, sunTarget, bounceLight, dust.points);
    for (const m of worldMeshes) scene.remove(m);
    for (const d of disposables) d.dispose();
  }

  return {
    worldMeshes,
    sun,
    sunTarget,
    update,
    groundAt,
    collide,
    probeWall,
    los,
    nodeAt,
    rndCell,
    astar,
    dispose,
  };
}
