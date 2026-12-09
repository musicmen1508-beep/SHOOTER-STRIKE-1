import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  buildIsolatedLeftArmRig,
  buildMp5HandguardProp,
  DEFAULT_LEFT_ARM_PARAMS,
  type IsolatedLeftArmInstance,
  type LeftArmPreviewParams,
  loadActualMp5Fbx,
} from '../wave/leftArmPreview';

type DockTab = 'hand' | 'fingers' | 'framing' | 'materials';
type CameraPreset = 'fps' | 'side' | 'underside' | 'cuff';
type PropKind = 'procedural' | 'fbx';
type BackdropKind = 'dust' | 'studio';

interface SliderDef {
  key: keyof LeftArmPreviewParams;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

const HAND_SLIDERS: SliderDef[] = [
  { key: 'handPosX', label: 'Hand X (L/R)', min: -0.1, max: 0.1, step: 0.001, unit: 'm' },
  { key: 'handPosY', label: 'Hand Y (Up/Dn)', min: -0.12, max: 0.06, step: 0.001, unit: 'm' },
  { key: 'handPosZ', label: 'Hand Z (Fwd/Bk)', min: -0.32, max: 0.02, step: 0.001, unit: 'm' },
  { key: 'handRotX', label: 'Wrist Pitch', min: -0.8, max: 0.8, step: 0.01, unit: 'rad' },
  { key: 'handRotY', label: 'Wrist Yaw', min: -0.8, max: 0.8, step: 0.01, unit: 'rad' },
  { key: 'handRotZ', label: 'Wrist Roll', min: -0.8, max: 0.8, step: 0.01, unit: 'rad' },
  { key: 'armScale', label: 'Arm Scale', min: 0.75, max: 1.3, step: 0.01, unit: 'x' },
  { key: 'elbowX', label: 'Elbow X', min: -0.45, max: 0.05, step: 0.005, unit: 'm' },
  { key: 'elbowY', label: 'Elbow Y', min: -0.35, max: 0.05, step: 0.005, unit: 'm' },
  { key: 'elbowZ', label: 'Elbow Z', min: 0.08, max: 0.48, step: 0.005, unit: 'm' },
];

const FINGER_SLIDERS: SliderDef[] = [
  { key: 'fingerCurl', label: 'Finger Curl', min: 0.45, max: 1.35, step: 0.01, unit: 'x' },
  { key: 'thumbPitch', label: 'Thumb Pitch', min: -0.4, max: 1.3, step: 0.01, unit: 'rad' },
  { key: 'thumbYaw', label: 'Thumb Yaw', min: -0.8, max: 0.6, step: 0.01, unit: 'rad' },
  { key: 'cuffGap', label: 'Cuff Wrist Gap', min: 0.0, max: 0.04, step: 0.001, unit: 'm' },
];

const FRAMING_SLIDERS: SliderDef[] = [
  { key: 'gunPosX', label: 'Weapon X', min: -0.05, max: 0.3, step: 0.002, unit: 'm' },
  { key: 'gunPosY', label: 'Weapon Y', min: -0.32, max: -0.02, step: 0.002, unit: 'm' },
  { key: 'gunPosZ', label: 'Weapon Z (Depth)', min: -0.75, max: -0.22, step: 0.005, unit: 'm' },
  { key: 'gunRotX', label: 'Weapon Pitch', min: -0.35, max: 0.35, step: 0.005, unit: 'rad' },
  { key: 'gunRotY', label: 'Weapon Yaw', min: -0.5, max: 0.3, step: 0.005, unit: 'rad' },
  { key: 'gunRotZ', label: 'Weapon Roll', min: -0.35, max: 0.35, step: 0.005, unit: 'rad' },
  { key: 'camFov', label: 'Camera FOV', min: 45, max: 90, step: 1, unit: '°' },
];

const _inspectCenter = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

function makeSandTileTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c8aa82';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1800; i++) {
    const x = (i * 73) % size;
    const y = (i * 137) % size;
    const shade = (i % 5) - 2;
    ctx.fillStyle = shade > 0 ? 'rgba(255,244,225,0.12)' : 'rgba(92,70,44,0.14)';
    ctx.fillRect(x, y, 2 + (i % 3), 2 + ((i >> 1) % 3));
  }

  ctx.strokeStyle = 'rgba(110, 84, 55, 0.22)';
  ctx.lineWidth = 2;
  for (let g = 0; g <= size; g += 64) {
    ctx.beginPath();
    ctx.moveTo(0, g);
    ctx.lineTo(size, g);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(g, 0);
    ctx.lineTo(g, size);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export default function LeftArmPreviewStudio() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [params, setParams] = useState<LeftArmPreviewParams>(() => ({ ...DEFAULT_LEFT_ARM_PARAMS }));
  const [tab, setTab] = useState<DockTab>('hand');
  const [preset, setPreset] = useState<CameraPreset>('fps');
  const [propKind, setPropKind] = useState<PropKind>('procedural');
  const [backdrop, setBackdrop] = useState<BackdropKind>('dust');
  const [dockOpen, setDockOpen] = useState(true);
  const [showCrosshair, setShowCrosshair] = useState(true);
  const [copiedMode, setCopiedMode] = useState<'none' | 'json' | 'ts'>('none');
  const [fbxStatus, setFbxStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');

  const paramsRef = useRef(params);
  paramsRef.current = params;
  const presetRef = useRef<CameraPreset>(preset);
  presetRef.current = preset;

  const sceneApiRef = useRef<{
    applyParams: (p: LeftArmPreviewParams) => void;
    setPreset: (next: CameraPreset) => void;
    setProp: (kind: PropKind) => void;
    setBackdrop: (kind: BackdropKind) => void;
  } | null>(null);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(host.clientWidth || window.innerWidth, host.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      paramsRef.current.camFov,
      (host.clientWidth || window.innerWidth) / Math.max(1, host.clientHeight || window.innerHeight),
      0.03,
      80
    );
    camera.position.set(0, 0, 0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enabled = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.14;
    controls.maxDistance = 1.25;

    // Warm sun + cool sky/sand bounce
    const hemiLight = new THREE.HemisphereLight(0xd9e8ff, 0x8c704e, 1.05);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.15);
    keyLight.position.set(1.6, 2.8, 1.4);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.2;
    keyLight.shadow.camera.far = 8;
    keyLight.shadow.camera.left = -1;
    keyLight.shadow.camera.right = 1;
    keyLight.shadow.camera.top = 1;
    keyLight.shadow.camera.bottom = -1;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xb2d2ff, 0.72);
    rimLight.position.set(-1.8, 1.4, -2.0);
    scene.add(rimLight);

    // Subtle ground context below camera so FPS view reads like the Dust screenshot
    const sandTex = makeSandTileTexture();
    sandTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const groundMat = new THREE.MeshStandardMaterial({
      map: sandTex,
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.18,
    });
    const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.set(0, -1.35, -4);
    groundMesh.receiveShadow = !isSoftwareGl;
    scene.add(groundMesh);

    const rig: IsolatedLeftArmInstance = buildIsolatedLeftArmRig(paramsRef.current);
    rig.viewmodelGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = !isSoftwareGl;
        obj.receiveShadow = !isSoftwareGl;
      }
    });
    scene.add(rig.viewmodelGroup);

    const proceduralProp = buildMp5HandguardProp();
    let fbxProp: THREE.Group | null = null;
    rig.gunSlot.add(proceduralProp);

    const applyBackdrop = (kind: BackdropKind) => {
      if (kind === 'dust') {
        scene.background = new THREE.Color(0xcfb89a);
        scene.fog = new THREE.Fog(0xcfb89a, 8, 28);
        groundMesh.visible = true;
        hemiLight.intensity = 1.05;
      } else {
        scene.background = new THREE.Color(0x161920);
        scene.fog = new THREE.Fog(0x161920, 4, 16);
        groundMesh.visible = false;
        hemiLight.intensity = 0.95;
      }
    };
    applyBackdrop('dust');

    // On-demand render & smooth preset damping loop
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let transitioning = false;
    let lastTime = performance.now();

    const computeHandguardWorldCenter = (out: THREE.Vector3) => {
      rig.viewmodelGroup.updateMatrixWorld(true);
      out.set(0, -0.015, -0.145).applyMatrix4(rig.viewmodelGroup.matrixWorld);
      return out;
    };

    const setPresetImmediateOrSmooth = (next: CameraPreset, instant = false) => {
      computeHandguardWorldCenter(_inspectCenter);
      if (next === 'fps') {
        controls.enabled = false;
        _targetCamPos.set(0, 0, 0);
        _targetLook.set(0, 0, -1);
      } else if (next === 'side') {
        controls.enabled = true;
        _targetCamPos.copy(_inspectCenter).add(new THREE.Vector3(-0.34, 0.08, 0.22));
        _targetLook.copy(_inspectCenter);
      } else if (next === 'underside') {
        controls.enabled = true;
        _targetCamPos.copy(_inspectCenter).add(new THREE.Vector3(0.24, -0.18, 0.14));
        _targetLook.copy(_inspectCenter);
      } else {
        controls.enabled = true;
        _targetCamPos.copy(_inspectCenter).add(new THREE.Vector3(-0.22, -0.04, 0.34));
        _targetLook.copy(_inspectCenter).add(new THREE.Vector3(-0.04, -0.03, 0.08));
      }

      if (instant) {
        camera.position.copy(_targetCamPos);
        controls.target.copy(_targetLook);
        camera.lookAt(_targetLook);
        transitioning = false;
      } else {
        transitioning = true;
      }
      requestRender();
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        renderDirty = false;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        if (transitioning) {
          const lambda = 10;
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, lambda, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, lambda, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, lambda, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLook.x, lambda, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLook.y, lambda, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLook.z, lambda, dt);
          camera.lookAt(controls.target);

          const distErr = camera.position.distanceTo(_targetCamPos) + controls.target.distanceTo(_targetLook);
          if (distErr < 0.0012) {
            camera.position.copy(_targetCamPos);
            controls.target.copy(_targetLook);
            camera.lookAt(controls.target);
            transitioning = false;
          } else {
            renderDirty = true;
          }
        } else if (controls.enabled) {
          const changed = controls.update();
          if (changed && controls.enableDamping) renderDirty = true;
        }

        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const onControlsStart = () => {
      transitioning = false;
    };
    const onControlsChange = () => {
      if (controls.enabled) requestRender();
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    const onResize = () => {
      const w = host.clientWidth || window.innerWidth;
      const h = Math.max(1, host.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      requestRender();
    };
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    sceneApiRef.current = {
      applyParams: (p: LeftArmPreviewParams) => {
        rig.applyParams(p);
        if (Math.abs(camera.fov - p.camFov) > 0.05) {
          camera.fov = p.camFov;
          camera.updateProjectionMatrix();
        }
        if (presetRef.current !== 'fps' && !transitioning) {
          computeHandguardWorldCenter(_inspectCenter);
        }
        requestRender();
      },
      setPreset: (next: CameraPreset) => {
        setPresetImmediateOrSmooth(next, false);
      },
      setProp: async (kind: PropKind) => {
        rig.gunSlot.clear();
        if (kind === 'procedural') {
          rig.gunSlot.add(proceduralProp);
          requestRender();
          return;
        }
        if (!fbxProp) {
          setFbxStatus('loading');
          fbxProp = await loadActualMp5Fbx();
          if (fbxProp) {
            setFbxStatus('ready');
          } else {
            setFbxStatus('error');
            rig.gunSlot.add(proceduralProp);
            requestRender();
            return;
          }
        }
        rig.gunSlot.add(fbxProp);
        requestRender();
      },
      setBackdrop: (kind: BackdropKind) => {
        applyBackdrop(kind);
        requestRender();
      },
    };

    setPresetImmediateOrSmooth('fps', true);

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      rig.dispose();
      proceduralProp.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
      if (fbxProp) {
        fbxProp.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.geometry.dispose();
            if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
            else o.material.dispose();
          }
        });
      }
      sandTex.dispose();
      groundMat.dispose();
      groundMesh.geometry.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
      sceneApiRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'h') setDockOpen((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const updateParam = <K extends keyof LeftArmPreviewParams>(key: K, val: LeftArmPreviewParams[K]) => {
    setParams((prev) => {
      const next = { ...prev, [key]: val };
      sceneApiRef.current?.applyParams(next);
      return next;
    });
  };

  const handlePreset = (next: CameraPreset) => {
    setPreset(next);
    sceneApiRef.current?.setPreset(next);
  };

  const handleProp = (kind: PropKind) => {
    setPropKind(kind);
    sceneApiRef.current?.setProp(kind);
  };

  const handleBackdrop = (kind: BackdropKind) => {
    setBackdrop(kind);
    sceneApiRef.current?.setBackdrop(kind);
  };

  const handleReset = () => {
    const fresh = { ...DEFAULT_LEFT_ARM_PARAMS };
    setParams(fresh);
    sceneApiRef.current?.applyParams(fresh);
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(params, null, 2));
      setCopiedMode('json');
      window.setTimeout(() => setCopiedMode('none'), 1600);
    } catch {
      // Fallback ignored in sandboxed iframes without clipboard permission
    }
  };

  const handleCopyTs = async () => {
    const snippet = [
      `export const LEFT_ARM_TRANSFORM = {`,
      `  handPosX: ${params.handPosX},`,
      `  handPosY: ${params.handPosY},`,
      `  handPosZ: ${params.handPosZ},`,
      `  handRotX: ${params.handRotX},`,
      `  handRotY: ${params.handRotY},`,
      `  handRotZ: ${params.handRotZ},`,
      `  armScale: ${params.armScale},`,
      `  elbowX: ${params.elbowX},`,
      `  elbowY: ${params.elbowY},`,
      `  elbowZ: ${params.elbowZ},`,
      `} as const;`,
      ``,
      `export const LEFT_ARM_GRIP = {`,
      `  fingerCurl: ${params.fingerCurl},`,
      `  thumbPitch: ${params.thumbPitch},`,
      `  thumbYaw: ${params.thumbYaw},`,
      `  cuffGap: ${params.cuffGap},`,
      `} as const;`,
      ``,
      `export const LEFT_ARM_FRAMING = {`,
      `  gunPosX: ${params.gunPosX},`,
      `  gunPosY: ${params.gunPosY},`,
      `  gunPosZ: ${params.gunPosZ},`,
      `  gunRotX: ${params.gunRotX},`,
      `  gunRotY: ${params.gunRotY},`,
      `  gunRotZ: ${params.gunRotZ},`,
      `  camFov: ${params.camFov},`,
      `} as const;`,
      ``,
      `export const LEFT_ARM_MATERIALS = {`,
      `  sleeveColor: '${params.sleeveColor}',`,
      `  sleeveRoughness: ${params.sleeveRoughness},`,
      `  gloveColor: '${params.gloveColor}',`,
      `  gloveRoughness: ${params.gloveRoughness},`,
      `  knuckleColor: '${params.knuckleColor}',`,
      `} as const;`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(snippet);
      setCopiedMode('ts');
      window.setTimeout(() => setCopiedMode('none'), 1600);
    } catch {
      // Fallback ignored in sandboxed iframes without clipboard permission
    }
  };

  const activeSliders = tab === 'hand' ? HAND_SLIDERS : tab === 'fingers' ? FINGER_SLIDERS : FRAMING_SLIDERS;

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#161920] text-[#e8ecf2]">
      {/* Dedicated WebGL Mount Container */}
      <div ref={mountRef} className="absolute inset-0" />

      {/* Reference-style Crosshair (FPS mode only) */}
      {preset === 'fps' && showCrosshair && (
        <div className="pointer-events-none ws-crosshair">
          <div className="ws-ch ws-ch-t" />
          <div className="ws-ch ws-ch-b" />
          <div className="ws-ch ws-ch-l" />
          <div className="ws-ch ws-ch-r" />
          <div className="ws-ch-dot" />
        </div>
      )}

      {/* Minimal Top-Left Header Badge */}
      <div
        className="pointer-events-auto absolute left-4 top-4 flex items-center gap-3 border border-white/15 px-3.5 py-2 text-xs"
        style={{ background: 'rgba(13, 16, 22, 0.88)' }}
      >
        <div>
          <div className="font-semibold tracking-wide text-white">LEFT ARM + HANDGUARD ISOLATION PREVIEW</div>
          <div className="text-[11px] text-white/60">
            {preset === 'fps'
              ? 'FPS Camera View · Matte Sleeve + Tactical Glove'
              : 'Orbit Inspect · Drag to rotate, Scroll to zoom'}
          </div>
        </div>
        <a
          href="/"
          className="border border-white/20 px-2.5 py-1 text-[11px] font-medium text-white/85 transition hover:border-amber-400/70 hover:text-amber-200"
          style={{ background: 'rgba(255,255,255,0.06)' }}
        >
          Back to Game
        </a>
      </div>

      {/* Collapsible Bottom Control Dock */}
      <div
        className="pointer-events-none fixed bottom-4 left-1/2 z-20 w-[min(940px,94vw)] -translate-x-1/2 transition-transform duration-200"
        style={{
          transform: dockOpen ? 'translate(-50%, 0)' : 'translate(-50%, calc(100% - 34px))',
        }}
      >
        <div className="pointer-events-auto flex justify-center">
          <button
            type="button"
            onClick={() => setDockOpen((v) => !v)}
            className="border border-b-0 border-white/15 px-4 py-1 text-[11px] font-medium tracking-wide text-white/85 hover:text-white"
            style={{ background: 'rgba(13, 16, 22, 0.92)' }}
          >
            {dockOpen ? '▾ Hide Controls (H)' : '▴ Show Controls (H)'}
          </button>
        </div>

        <div
          className="pointer-events-auto border border-white/15 p-3 shadow-2xl"
          style={{ background: 'rgba(13, 16, 22, 0.92)' }}
        >
          {/* Top Bar: Presets, Model Toggle, Backdrop, Actions */}
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5 text-[11px]">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ['fps', 'FPS Frame'],
                  ['side', 'Left Side'],
                  ['underside', 'Right Fingers'],
                  ['cuff', 'Wrist & Cuff'],
                ] as [CameraPreset, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => handlePreset(id)}
                  className={`border px-2.5 py-1 font-medium transition ${
                    preset === id
                      ? 'border-amber-400/80 text-amber-200'
                      : 'border-white/15 text-white/75 hover:border-white/35'
                  }`}
                  style={{ background: preset === id ? 'rgba(245, 158, 11, 0.16)' : 'rgba(255,255,255,0.04)' }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleProp(propKind === 'procedural' ? 'fbx' : 'procedural')}
                className="border border-white/15 px-2.5 py-1 text-white/85 hover:border-white/35"
                style={{ background: 'rgba(255,255,255,0.05)' }}
              >
                Gun: {propKind === 'procedural' ? 'MP5 Handguard' : fbxStatus === 'loading' ? 'Loading FBX…' : 'Actual MP5 FBX'}
              </button>
              <button
                type="button"
                onClick={() => handleBackdrop(backdrop === 'dust' ? 'studio' : 'dust')}
                className="border border-white/15 px-2.5 py-1 text-white/85 hover:border-white/35"
                style={{ background: 'rgba(255,255,255,0.05)' }}
              >
                Bg: {backdrop === 'dust' ? 'Dust Sand' : 'Dark Studio'}
              </button>
              {preset === 'fps' && (
                <button
                  type="button"
                  onClick={() => setShowCrosshair((v) => !v)}
                  className="border border-white/15 px-2.5 py-1 text-white/85 hover:border-white/35"
                  style={{ background: 'rgba(255,255,255,0.05)' }}
                >
                  Crosshair: {showCrosshair ? 'On' : 'Off'}
                </button>
              )}
              <button
                type="button"
                onClick={handleReset}
                className="border border-white/15 px-2.5 py-1 text-white/80 hover:border-white/35"
                style={{ background: 'rgba(255,255,255,0.05)' }}
              >
                Reset
              </button>
              <button
                type="button"
                onClick={handleCopyTs}
                className="border border-sky-400/50 px-2.5 py-1 font-medium text-sky-200 hover:border-sky-300"
                style={{ background: 'rgba(56, 189, 248, 0.14)' }}
              >
                {copiedMode === 'ts' ? 'Copied TS!' : 'Copy TS'}
              </button>
              <button
                type="button"
                onClick={handleCopyJson}
                className="border border-emerald-400/50 px-2.5 py-1 font-medium text-emerald-200 hover:border-emerald-300"
                style={{ background: 'rgba(16, 185, 129, 0.14)' }}
              >
                {copiedMode === 'json' ? 'Copied JSON!' : 'Copy JSON'}
              </button>
            </div>
          </div>

          {/* Parameter Tabs */}
          <div className="mb-2.5 flex gap-1 text-xs">
            {(
              [
                ['hand', 'Hand & Elbow'],
                ['fingers', 'Fingers & Cuff'],
                ['framing', 'Weapon Framing'],
                ['materials', 'Materials'],
              ] as [DockTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`border px-3 py-1 font-medium transition ${
                  tab === id
                    ? 'border-sky-400/70 text-sky-200'
                    : 'border-transparent text-white/65 hover:text-white'
                }`}
                style={{ background: tab === id ? 'rgba(56, 189, 248, 0.14)' : 'rgba(255,255,255,0.04)' }}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Active Tab Controls */}
          {tab !== 'materials' ? (
            <div className="grid grid-cols-1 gap-x-5 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
              {activeSliders.map((s) => {
                const value = params[s.key] as number;
                return (
                  <label key={s.key} className="flex flex-col gap-0.5 text-[11px]">
                    <div className="flex items-center justify-between text-white/80">
                      <span>{s.label}</span>
                      <span className="font-mono text-white/60">
                        {value.toFixed(s.step < 0.01 ? 3 : s.step < 1 ? 2 : 0)}
                        {s.unit ?? ''}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={s.min}
                      max={s.max}
                      step={s.step}
                      value={value}
                      onChange={(e) => updateParam(s.key, Number(e.target.value) as never)}
                      className="h-1.5 w-full cursor-pointer accent-amber-400"
                    />
                  </label>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <label className="flex items-center justify-between gap-2 border border-white/10 px-2.5 py-2 text-[11px]">
                <span className="text-white/80">Sleeve Fabric</span>
                <input
                  type="color"
                  value={params.sleeveColor}
                  onChange={(e) => updateParam('sleeveColor', e.target.value)}
                  className="h-6 w-9 cursor-pointer bg-transparent"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px]">
                <div className="flex justify-between text-white/80">
                  <span>Sleeve Matte</span>
                  <span className="font-mono text-white/60">{params.sleeveRoughness.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.55}
                  max={1.0}
                  step={0.01}
                  value={params.sleeveRoughness}
                  onChange={(e) => updateParam('sleeveRoughness', Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-amber-400"
                />
              </label>
              <label className="flex items-center justify-between gap-2 border border-white/10 px-2.5 py-2 text-[11px]">
                <span className="text-white/80">Glove Mesh</span>
                <input
                  type="color"
                  value={params.gloveColor}
                  onChange={(e) => updateParam('gloveColor', e.target.value)}
                  className="h-6 w-9 cursor-pointer bg-transparent"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px]">
                <div className="flex justify-between text-white/80">
                  <span>Glove Roughness</span>
                  <span className="font-mono text-white/60">{params.gloveRoughness.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={0.95}
                  step={0.01}
                  value={params.gloveRoughness}
                  onChange={(e) => updateParam('gloveRoughness', Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-amber-400"
                />
              </label>
              <label className="flex items-center justify-between gap-2 border border-white/10 px-2.5 py-2 text-[11px]">
                <span className="text-white/80">Knuckle Guard</span>
                <input
                  type="color"
                  value={params.knuckleColor}
                  onChange={(e) => updateParam('knuckleColor', e.target.value)}
                  className="h-6 w-9 cursor-pointer bg-transparent"
                />
              </label>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
