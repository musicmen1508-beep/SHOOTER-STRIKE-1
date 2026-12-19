import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  createFirstPersonArmsRig,
  FirstPersonArmsRig,
  LoadedWaveAssets,
  WEAPON_GRIP_PROFILES,
  WeaponGripProfile,
} from '../wave/assetLoader';
import {
  cloneHandLabConfig,
  copyWeaponGripToCategory,
  createDefaultFingerPose,
  createDefaultHandFistTuning,
  createDefaultHandLabConfig,
  exportHandLabJson,
  exportHandLabTypeScript,
  FINGER_LABELS,
  FINGER_ORDER,
  FingerKey,
  FingerPoseTuning,
  HandFistTuning,
  HandLabConfig,
  HandSide,
  loadHandLabConfig,
  resolveWeaponLabValues,
  saveHandLabConfig,
  WeaponLabOverride,
} from '../wave/handLabConfig';
import {
  CODE_SECTION_ANCHORS,
  generateFullWeaponHandCode,
} from '../wave/handCodeGenerator';
import { ARMORY_CATEGORIES, WEAPON_CONFIGS, WaveWeaponConfig, WeaponCategory } from '../wave/types';

type CameraViewMode = 'fps' | 'orbit';
type StudioTab = 'grip' | 'fingers' | 'code' | 'export';
type FingerScope = 'global' | 'weapon';
type AnimMode = 'idle' | 'fire' | 'reload' | 'sprint' | 'inspect' | 'draw';
type OrbitPresetId = 'right34' | 'leftWatch' | 'top' | 'trigger';

interface HandLabStudioProps {
  assets: LoadedWaveAssets;
  initialWeaponKey?: string;
  onConfigChange: (cfg: HandLabConfig) => void;
  onBackToMenu: () => void;
  onNotify: (msg: string) => void;
}

const ANIM_MODES: Array<{ id: AnimMode; label: string }> = [
  { id: 'idle', label: 'Покой' },
  { id: 'fire', label: 'Выстрел' },
  { id: 'reload', label: 'Перезарядка' },
  { id: 'sprint', label: 'Спринт' },
  { id: 'inspect', label: 'Осмотр' },
  { id: 'draw', label: 'Доставание' },
];

const ORBIT_PRESETS: Array<{
  id: OrbitPresetId;
  label: string;
  pos: [number, number, number];
  target: [number, number, number];
}> = [
  { id: 'right34', label: '3/4 Справа', pos: [0.36, 0.14, 0.34], target: [0.0, -0.02, 0.02] },
  { id: 'leftWatch', label: 'Слева (часы)', pos: [-0.36, 0.10, 0.24], target: [-0.02, -0.02, 0.0] },
  { id: 'top', label: 'Сверху', pos: [0.02, 0.44, 0.12], target: [0.0, -0.02, 0.0] },
  { id: 'trigger', label: 'Курок', pos: [0.16, -0.03, 0.18], target: [0.01, -0.04, 0.04] },
];

function detectSoftwareGlLocal(): boolean {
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

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue?: number;
  digits?: number;
  suffix?: string;
  onChange: (val: number) => void;
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  defaultValue,
  digits = 3,
  suffix = '',
  onChange,
}: SliderRowProps) {
  const isModified = defaultValue !== undefined && Math.abs(value - defaultValue) > step * 0.4;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-[#b8c4d0] truncate">{label}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          {isModified && defaultValue !== undefined && (
            <button
              type="button"
              title="Сбросить параметр"
              onClick={() => onChange(defaultValue)}
              className="px-1.5 py-0.5 rounded bg-[#18222e] border border-white/10 text-[10px] text-[#ffb340] hover:border-[#ffb340]/60 cursor-pointer leading-none"
            >
              ↺
            </button>
          )}
          <span
            className={`font-mono tabular-nums text-[11px] min-w-[54px] text-right ${
              isModified ? 'text-[#ffb340] font-semibold' : 'text-[#8ea0b2]'
            }`}
          >
            {value.toFixed(digits)}
            {suffix}
          </span>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full h-1.5 bg-[#192330] rounded-lg appearance-none cursor-pointer accent-[#ffb340]"
      />
    </div>
  );
}

function TupleSliders({
  title,
  values,
  defaults,
  min,
  max,
  step,
  digits = 3,
  axisLabels = ['X', 'Y', 'Z'],
  onChange,
}: {
  title: string;
  values: [number, number, number];
  defaults: [number, number, number];
  min: number;
  max: number;
  step: number;
  digits?: number;
  axisLabels?: [string, string, string];
  onChange: (idx: 0 | 1 | 2, next: number) => void;
}) {
  return (
    <div className="bg-[#111924] border border-white/10 rounded p-2.5 space-y-2">
      <div className="text-[11px] font-semibold tracking-[1px] text-[#d9e2ec] uppercase">{title}</div>
      {([0, 1, 2] as const).map((idx) => (
        <SliderRow
          key={idx}
          label={axisLabels[idx]}
          value={values[idx]}
          defaultValue={defaults[idx]}
          min={min}
          max={max}
          step={step}
          digits={digits}
          onChange={(v) => onChange(idx, v)}
        />
      ))}
    </div>
  );
}

export const HandLabStudio: React.FC<HandLabStudioProps> = ({
  assets,
  initialWeaponKey,
  onConfigChange,
  onBackToMenu,
  onNotify,
}) => {
  const [config, setConfig] = useState<HandLabConfig>(() => loadHandLabConfig());
  const [categoryFilter, setCategoryFilter] = useState<'all' | WeaponCategory>('all');
  const [weaponKey, setWeaponKey] = useState<string>(() => {
    if (initialWeaponKey && WEAPON_CONFIGS.some((w) => w.key === initialWeaponKey)) {
      return initialWeaponKey;
    }
    return WEAPON_CONFIGS[0].key;
  });

  const [cameraMode, setCameraMode] = useState<CameraViewMode>('orbit');
  const [adsActive, setAdsActive] = useState(false);
  const [studioTab, setStudioTab] = useState<StudioTab>('grip');

  const [fingerScope, setFingerScope] = useState<FingerScope>('global');
  const [activeHand, setActiveHand] = useState<HandSide>('right');
  const [activeFinger, setActiveFinger] = useState<FingerKey>('index');
  const [highlightFingerIn3d, setHighlightFingerIn3d] = useState(true);

  const [animDockOpen, setAnimDockOpen] = useState(true);
  const [animMode, setAnimMode] = useState<AnimMode>('idle');
  const [animPlaying, setAnimPlaying] = useState(true);
  const [animPhase, setAnimPhase] = useState(0);

  const [exportFormat, setExportFormat] = useState<'ts' | 'json'>('ts');
  const [codeWide, setCodeWide] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [confirmApplyAll, setConfirmApplyAll] = useState(false);
  const codePreRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    setConfirmResetAll(false);
    setConfirmApplyAll(false);
  }, [weaponKey, studioTab]);

  const filteredWeapons = useMemo(() => {
    if (categoryFilter === 'all') return WEAPON_CONFIGS;
    return WEAPON_CONFIGS.filter((w) => w.category === categoryFilter);
  }, [categoryFilter]);

  useEffect(() => {
    if (!filteredWeapons.some((w) => w.key === weaponKey) && filteredWeapons.length > 0) {
      setWeaponKey(filteredWeapons[0].key);
    }
  }, [filteredWeapons, weaponKey]);

  const currentWeapon: WaveWeaponConfig = useMemo(
    () => WEAPON_CONFIGS.find((w) => w.key === weaponKey) || WEAPON_CONFIGS[0],
    [weaponKey]
  );

  const baseProfile: WeaponGripProfile = useMemo(() => {
    return (
      WEAPON_GRIP_PROFILES[currentWeapon.key] || {
        rightPos: [0.018, -0.04, 0.06],
        rightRot: [-0.03, 0.03, -0.04],
        leftPos: [-0.021, -0.041, -0.14],
        leftRot: [0.03, 0.05, -0.04],
        gripStyle: currentWeapon.category === 'pistol' ? 'pistol' : 'cclamp',
        gripWidth: 0.026,
        magType: 'stanag',
        magWell: [-0.004, -0.085, 0.04],
        boltPos: [-0.024, 0.028, 0.09],
      }
    );
  }, [currentWeapon]);

  const defaultResolved = useMemo(
    () => resolveWeaponLabValues(currentWeapon, baseProfile, createDefaultHandLabConfig()),
    [currentWeapon, baseProfile]
  );

  const resolvedValues = useMemo(
    () => resolveWeaponLabValues(currentWeapon, baseProfile, config),
    [currentWeapon, baseProfile, config]
  );

  const currentCategoryLabel = useMemo(() => {
    return ARMORY_CATEGORIES.find((c) => c.id === currentWeapon.category)?.label || currentWeapon.category;
  }, [currentWeapon.category]);

  const fullWeaponCode = useMemo(() => {
    if (studioTab !== 'code') return '';
    return generateFullWeaponHandCode(currentWeapon, baseProfile, config);
  }, [studioTab, currentWeapon, baseProfile, config]);

  const scrollToCodeMarker = useCallback(
    (marker: string) => {
      const pre = codePreRef.current;
      if (!pre || !fullWeaponCode) return;
      const lines = fullWeaponCode.split('\n');
      const idx = lines.findIndex((line) => line.includes(marker));
      if (idx < 0) return;
      const ratio = idx / Math.max(1, lines.length);
      const maxScroll = Math.max(0, pre.scrollHeight - pre.clientHeight);
      pre.scrollTo({ top: Math.round(ratio * pre.scrollHeight - 8), behavior: 'smooth' });
      if (maxScroll <= 0) pre.scrollTop = 0;
    },
    [fullWeaponCode]
  );

  const copyFullWeaponCode = useCallback(async () => {
    const code = fullWeaponCode || generateFullWeaponHandCode(currentWeapon, baseProfile, config);
    try {
      await navigator.clipboard.writeText(code);
      onNotify(`Полный код держания ${currentWeapon.name} скопирован`);
    } catch {
      onNotify('Не удалось скопировать — выделите код вручную');
    }
  }, [fullWeaponCode, currentWeapon, baseProfile, config, onNotify]);

  const downloadWeaponCodeTs = useCallback(() => {
    const code = fullWeaponCode || generateFullWeaponHandCode(currentWeapon, baseProfile, config);
    const blob = new Blob([code], { type: 'text/typescript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentWeapon.key}-hand-rig.ts`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Файл ${currentWeapon.key}-hand-rig.ts скачан`);
  }, [fullWeaponCode, currentWeapon, baseProfile, config, onNotify]);

  // Debounced persist + live sync into WaveShooterEngine
  const latestConfigRef = useRef(config);
  latestConfigRef.current = config;
  const syncTimerRef = useRef<number | null>(null);

  const flushSyncNow = useCallback(
    (cfg: HandLabConfig) => {
      if (syncTimerRef.current !== null) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      saveHandLabConfig(cfg);
      onConfigChange(cfg);
    },
    [onConfigChange]
  );

  useEffect(() => {
    if (syncTimerRef.current !== null) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      saveHandLabConfig(config);
      onConfigChange(config);
    }, 90);
    return () => {
      if (syncTimerRef.current !== null) {
        clearTimeout(syncTimerRef.current);
      }
    };
  }, [config, onConfigChange]);

  // Flush final state on unmount
  useEffect(() => {
    return () => {
      saveHandLabConfig(latestConfigRef.current);
      onConfigChange(latestConfigRef.current);
    };
  }, [onConfigChange]);

  const handleBack = useCallback(() => {
    flushSyncNow(latestConfigRef.current);
    onBackToMenu();
  }, [flushSyncNow, onBackToMenu]);

  // Three.js viewport refs
  const viewportWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const threeStateRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    vmGroup: THREE.Group;
    holder: THREE.Group;
    rig: FirstPersonArmsRig | null;
    gridHelper: THREE.GridHelper;
    adsTarget: THREE.Vector3;
    adsBlend: number;
    animTime: number;
    goalCamPos: THREE.Vector3 | null;
    goalTarget: THREE.Vector3 | null;
    disposed: boolean;
    isSoftwareGl: boolean;
  } | null>(null);

  // Sync reactive UI states into render loop refs so Three.js loop stays uninterrupted
  const loopRefs = useRef({
    cameraMode,
    adsActive,
    animMode,
    animPlaying,
    animPhase,
    resolvedValues,
    studioTab,
    highlightFingerIn3d,
    activeHand,
    activeFinger,
  });
  loopRefs.current = {
    cameraMode,
    adsActive,
    animMode,
    animPlaying,
    animPhase,
    resolvedValues,
    studioTab,
    highlightFingerIn3d,
    activeHand,
    activeFinger,
  };

  // Initialize Three.js Studio Viewport ONCE
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = viewportWrapRef.current;
    if (!canvas || !wrap) return;

    const isSoftwareGl = detectSoftwareGlLocal();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        powerPreference: 'default',
        failIfMajorPerformanceCaveat: false,
      });
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));

    const wInit = Math.max(320, wrap.clientWidth);
    const hInit = Math.max(240, wrap.clientHeight);
    renderer.setSize(wInit, hInit, false);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0c121a);

    // 3-point studio lighting matching combat viewmodel lighting + clean rim edge
    scene.add(new THREE.HemisphereLight(0xd4e2f4, 0x3b4450, 0.85));
    const keyLight = new THREE.DirectionalLight(0xfff2dc, 1.48);
    keyLight.position.set(1.2, 1.8, 1.15);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0x7ba4dc, 0.48);
    fillLight.position.set(-1.45, 0.85, -0.5);
    scene.add(fillLight);
    const rimLight = new THREE.DirectionalLight(0xffcb8a, 0.42);
    rimLight.position.set(0.2, 0.9, -1.6);
    scene.add(rimLight);

    let envTex: THREE.Texture | null = null;
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envTex = pmrem.fromScene(roomEnv, 0.04).texture;
      roomEnv.dispose();
      pmrem.dispose();
      scene.environment = envTex;
    } catch {
      // ignore on constrained WebGL
    }

    const gridHelper = new THREE.GridHelper(1.2, 16, 0x3a4a5e, 0x1b2430);
    gridHelper.position.set(0, -0.22, 0);
    scene.add(gridHelper);

    const camera = new THREE.PerspectiveCamera(42, wInit / hInit, 0.02, 24);
    camera.position.set(0.36, 0.14, 0.34);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.09;
    controls.minDistance = 0.14;
    controls.maxDistance = 1.45;
    controls.target.set(0, -0.02, 0.02);
    controls.update();

    const vmGroup = new THREE.Group();
    scene.add(vmGroup);
    const holder = new THREE.Group();
    vmGroup.add(holder);

    const state = {
      renderer,
      scene,
      camera,
      controls,
      vmGroup,
      holder,
      rig: null as FirstPersonArmsRig | null,
      gridHelper,
      adsTarget: new THREE.Vector3(0, -0.08, -0.22),
      adsBlend: 0,
      animTime: 0,
      goalCamPos: null as THREE.Vector3 | null,
      goalTarget: null as THREE.Vector3 | null,
      disposed: false,
      isSoftwareGl,
    };
    threeStateRef.current = state;

    const onControlStart = () => {
      state.goalCamPos = null;
      state.goalTarget = null;
    };
    controls.addEventListener('start', onControlStart);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    const ro = new ResizeObserver((entries) => {
      if (state.disposed) return;
      for (const entry of entries) {
        const cw = Math.max(100, Math.round(entry.contentRect.width));
        const ch = Math.max(100, Math.round(entry.contentRect.height));
        camera.aspect = cw / ch;
        camera.updateProjectionMatrix();
        renderer.setSize(cw, ch, false);
      }
    });
    ro.observe(wrap);

    let lastNow = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      if (state.disposed) return;
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      const lr = loopRefs.current;
      const isFps = lr.cameraMode === 'fps';
      state.gridHelper.visible = !isFps;
      state.controls.enabled = !isFps;

      // Update animation phase
      if (lr.animMode !== 'idle' && lr.animPlaying) {
        state.animTime = (state.animTime + dt * (lr.animMode === 'reload' ? 0.45 : lr.animMode === 'fire' ? 1.8 : 0.72)) % 1;
      }

      const phase = lr.animPlaying ? state.animTime : lr.animPhase;
      let reload = 0;
      let draw = 0;
      let inspect = 0;
      let kick = 0;
      let sprint = 0;

      if (lr.animMode === 'fire') {
        kick = Math.sin(phase * Math.PI) * 0.92;
      } else if (lr.animMode === 'reload') {
        reload = phase;
      } else if (lr.animMode === 'sprint') {
        sprint = 0.5 + Math.sin(phase * Math.PI * 2) * 0.5;
      } else if (lr.animMode === 'inspect') {
        inspect = phase;
      } else if (lr.animMode === 'draw') {
        draw = 1 - phase;
      }

      state.rig?.applyAnim({ reload, draw, inspect, kick, sprint });

      if (isFps) {
        if (Math.abs(camera.fov - 56) > 0.05) {
          camera.fov = 56;
          camera.near = 0.03;
          camera.far = 16;
          camera.updateProjectionMatrix();
        }
        camera.position.set(0, 0, 0);
        camera.rotation.set(0, 0, 0);

        const targetAds = lr.adsActive ? 1 : 0;
        state.adsBlend = THREE.MathUtils.damp(state.adsBlend, targetAds, 14, dt);

        const hipPos = lr.resolvedValues.hipPos;
        const hipRot = lr.resolvedValues.hipRot;
        const inspEnvelope = inspect > 0 ? Math.sin(inspect * Math.PI) : 0;
        const reloadDip = reload > 0 ? Math.sin(Math.min(1, reload / 0.85) * Math.PI) * 0.042 : 0;
        const drawDip = draw > 0 ? Math.sin(draw * Math.PI * 0.5) * 0.13 : 0;

        state.vmGroup.position.set(
          THREE.MathUtils.lerp(hipPos[0], state.adsTarget.x, state.adsBlend) - inspEnvelope * 0.06,
          THREE.MathUtils.lerp(hipPos[1], state.adsTarget.y, state.adsBlend) - reloadDip - drawDip + inspEnvelope * 0.035 - sprint * 0.016,
          THREE.MathUtils.lerp(hipPos[2], state.adsTarget.z, state.adsBlend) + kick * 0.038 - inspEnvelope * 0.028
        );

        const reloadRotX = reload > 0 ? Math.sin(reload * Math.PI) * 0.08 : 0;
        const reloadRotZ = reload > 0 ? Math.sin(Math.min(1, reload / 0.95) * Math.PI) * 0.34 : 0;
        state.vmGroup.rotation.set(
          THREE.MathUtils.lerp(hipRot[0], 0, state.adsBlend) + kick * 0.055 + inspEnvelope * 0.14 - draw * 0.35 - sprint * 0.05 + reloadRotX,
          THREE.MathUtils.lerp(hipRot[1], 0, state.adsBlend) + inspEnvelope * 0.62 + sprint * 0.16,
          THREE.MathUtils.lerp(hipRot[2], 0, state.adsBlend) + reloadRotZ + sprint * 0.11
        );
      } else {
        if (Math.abs(camera.fov - 42) > 0.05) {
          camera.fov = 42;
          camera.near = 0.02;
          camera.far = 24;
          camera.updateProjectionMatrix();
        }
        state.adsBlend = 0;
        state.vmGroup.position.set(0, 0, 0);
        state.vmGroup.rotation.set(0, 0, 0);

        if (state.goalCamPos && state.goalTarget) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, state.goalCamPos.x, 9, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, state.goalCamPos.y, 9, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, state.goalCamPos.z, 9, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, state.goalTarget.x, 9, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, state.goalTarget.y, 9, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, state.goalTarget.z, 9, dt);
          if (camera.position.distanceTo(state.goalCamPos) < 0.002) {
            state.goalCamPos = null;
            state.goalTarget = null;
          }
        }
        controls.update();
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      state.disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      if (state.rig) {
        state.rig.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.geometry) obj.geometry.dispose();
        });
      }
      envTex?.dispose();
      gridHelper.geometry.dispose();
      (gridHelper.material as THREE.Material).dispose();
      renderer.dispose();
      threeStateRef.current = null;
    };
  }, []);

  // Rebuild gun + hands rig smoothly inside holder whenever weaponKey or config changes
  useEffect(() => {
    const st = threeStateRef.current;
    if (!st || st.disposed) return;

    // Remove previous rig/weapon
    while (st.holder.children.length > 0) {
      const child = st.holder.children[0];
      st.holder.remove(child);
    }
    if (st.rig) {
      st.rig.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.geometry) {
          obj.geometry.dispose();
        }
      });
      st.rig = null;
    }

    const srcModel = assets.waveWeapons[currentWeapon.key];
    const gunPivot = new THREE.Group();
    const inner = srcModel ? srcModel.clone(true) : new THREE.Group();
    gunPivot.add(inner);
    gunPivot.rotation.y = Math.PI;
    st.holder.add(gunPivot);

    const rig = createFirstPersonArmsRig(currentWeapon, { labConfig: config });
    st.holder.add(rig.root);
    st.rig = rig;

    const vmScale = resolvedValues.vmScale;
    st.holder.scale.setScalar(vmScale);

    const sOff = srcModel?.userData?.sightOffset as THREE.Vector3 | undefined;
    const sx = (sOff ? sOff.x : 0) * vmScale;
    const sy = (sOff ? sOff.y : 0.08) * vmScale;
    const sz = (sOff ? sOff.z : 0) * vmScale;
    st.adsTarget.set(sx, -sy, (currentWeapon.adsZ ?? -0.22) + sz);
  }, [assets, currentWeapon, config, resolvedValues.vmScale]);

  // Apply 3D finger highlight when editing fingers
  useEffect(() => {
    const rig = threeStateRef.current?.rig;
    if (!rig?.setFingerHighlight) return;
    if (studioTab === 'fingers' && highlightFingerIn3d) {
      rig.setFingerHighlight(activeHand, activeFinger);
    } else {
      rig.setFingerHighlight(null, null);
    }
  }, [studioTab, highlightFingerIn3d, activeHand, activeFinger, weaponKey, config]);

  // Sync camera preset when switching back to orbit mode
  const handleSwitchCamera = (nextMode: CameraViewMode) => {
    setCameraMode(nextMode);
    if (nextMode === 'orbit' && threeStateRef.current) {
      const p = ORBIT_PRESETS[0];
      threeStateRef.current.goalCamPos = new THREE.Vector3(...p.pos);
      threeStateRef.current.goalTarget = new THREE.Vector3(...p.target);
    }
  };

  const applyOrbitPreset = (presetId: OrbitPresetId) => {
    const st = threeStateRef.current;
    const preset = ORBIT_PRESETS.find((p) => p.id === presetId);
    if (!st || !preset) return;
    if (cameraMode !== 'orbit') setCameraMode('orbit');
    st.goalCamPos = new THREE.Vector3(...preset.pos);
    st.goalTarget = new THREE.Vector3(...preset.target);
  };

  // Config mutators
  const updateWeaponOverride = useCallback(
    (patch: Partial<WeaponLabOverride>) => {
      setConfig((prev) => {
        const next = cloneHandLabConfig(prev);
        next.weapons[weaponKey] = {
          ...(next.weapons[weaponKey] || {}),
          ...patch,
        };
        return next;
      });
    },
    [weaponKey]
  );

  const updateGlobalFistField = useCallback(
    <K extends Exclude<keyof HandFistTuning, 'fingers'>>(hand: HandSide, field: K, value: HandFistTuning[K]) => {
      setConfig((prev) => {
        const next = cloneHandLabConfig(prev);
        next.fist[hand][field] = value;
        return next;
      });
    },
    []
  );

  const updateFingerField = useCallback(
    <K extends keyof FingerPoseTuning>(field: K, value: number) => {
      setConfig((prev) => {
        const next = cloneHandLabConfig(prev);
        if (fingerScope === 'global') {
          next.fist[activeHand].fingers[activeFinger][field] = value;
        } else {
          const wOv = next.weapons[weaponKey] || {};
          const fGroup = wOv.fingers || {};
          const hMap = fGroup[activeHand] || {};
          const fOv = hMap[activeFinger] || {};
          hMap[activeFinger] = { ...fOv, [field]: value };
          fGroup[activeHand] = hMap;
          wOv.fingers = fGroup;
          next.weapons[weaponKey] = wOv;
        }
        return next;
      });
    },
    [fingerScope, activeHand, activeFinger, weaponKey]
  );

  const currentFingerValues: FingerPoseTuning = useMemo(() => {
    if (fingerScope === 'global') {
      return config.fist[activeHand].fingers[activeFinger];
    }
    const defDelta = createDefaultFingerPose();
    const ov = config.weapons[weaponKey]?.fingers?.[activeHand]?.[activeFinger];
    if (!ov) return defDelta;
    return { ...defDelta, ...ov };
  }, [fingerScope, config, activeHand, activeFinger, weaponKey]);

  const fingerDefaults = useMemo(() => createDefaultFingerPose(), []);

  const resetActiveFinger = () => {
    setConfig((prev) => {
      const next = cloneHandLabConfig(prev);
      if (fingerScope === 'global') {
        next.fist[activeHand].fingers[activeFinger] = createDefaultFingerPose();
      } else {
        const wOv = next.weapons[weaponKey];
        if (wOv?.fingers?.[activeHand]) {
          delete wOv.fingers[activeHand]![activeFinger];
          if (Object.keys(wOv.fingers[activeHand]!).length === 0) {
            delete wOv.fingers[activeHand];
          }
          if (Object.keys(wOv.fingers).length === 0) {
            delete wOv.fingers;
          }
          if (Object.keys(wOv).length === 0) {
            delete next.weapons[weaponKey];
          }
        }
      }
      return next;
    });
    onNotify(`Сброшен: ${FINGER_LABELS[activeFinger]}`);
  };

  const resetActiveHand = () => {
    setConfig((prev) => {
      const next = cloneHandLabConfig(prev);
      if (fingerScope === 'global') {
        next.fist[activeHand] = createDefaultHandFistTuning();
      } else {
        const wOv = next.weapons[weaponKey];
        if (wOv?.fingers) {
          delete wOv.fingers[activeHand];
          if (Object.keys(wOv.fingers).length === 0) delete wOv.fingers;
          if (Object.keys(wOv).length === 0) delete next.weapons[weaponKey];
        }
      }
      return next;
    });
    onNotify(activeHand === 'right' ? 'Правая рука сброшена' : 'Левая рука сброшена');
  };

  const resetCurrentWeapon = () => {
    setConfig((prev) => {
      const next = cloneHandLabConfig(prev);
      delete next.weapons[weaponKey];
      return next;
    });
    onNotify(`Сброшены настройки для ${currentWeapon.name}`);
  };

  const handleCopyCategory = () => {
    setConfig((prev) => copyWeaponGripToCategory(prev, weaponKey, WEAPON_GRIP_PROFILES, currentWeapon.category));
    onNotify(`Хват ${currentWeapon.name} применён ко всей категории «${currentCategoryLabel}»`);
  };

  const handleCopyAll = () => {
    if (!confirmApplyAll) {
      setConfirmApplyAll(true);
      return;
    }
    setConfirmApplyAll(false);
    setConfig((prev) => copyWeaponGripToCategory(prev, weaponKey, WEAPON_GRIP_PROFILES, 'all'));
    onNotify(`Хват ${currentWeapon.name} применён ко всем 20 пушкам`);
  };

  const handleResetAll = () => {
    if (!confirmResetAll) {
      setConfirmResetAll(true);
      return;
    }
    setConfirmResetAll(false);
    const fresh = createDefaultHandLabConfig();
    setConfig(fresh);
    flushSyncNow(fresh);
    onNotify('Все настройки Лаборатории рук сброшены по умолчанию');
  };

  const cycleWeapon = (dir: -1 | 1) => {
    if (filteredWeapons.length === 0) return;
    const idx = filteredWeapons.findIndex((w) => w.key === weaponKey);
    const nextIdx = idx < 0 ? 0 : (idx + dir + filteredWeapons.length) % filteredWeapons.length;
    setWeaponKey(filteredWeapons[nextIdx].key);
  };

  const exportText = useMemo(() => {
    return exportFormat === 'ts'
      ? exportHandLabTypeScript(config, WEAPON_GRIP_PROFILES)
      : exportHandLabJson(config);
  }, [config, exportFormat]);

  const copyExportToClipboard = async (mode: 'ts' | 'json') => {
    const txt = mode === 'ts' ? exportHandLabTypeScript(config, WEAPON_GRIP_PROFILES) : exportHandLabJson(config);
    try {
      await navigator.clipboard.writeText(txt);
      onNotify(mode === 'ts' ? 'TypeScript-код скопирован в буфер' : 'JSON скопирован в буфер');
    } catch {
      onNotify('Не удалось скопировать — выделите код в окне экспорта');
    }
  };

  const downloadJson = () => {
    const blob = new Blob([exportHandLabJson(config)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wave-hand-lab-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Файл JSON скачан');
  };

  const tunedWeaponKeys = useMemo(() => Object.keys(config.weapons), [config.weapons]);

  const handGlobalDefaults = useMemo(() => createDefaultHandFistTuning(), []);

  return (
    <div
      className="fixed inset-0 z-[105] flex flex-col bg-[#06090e] text-[#e8eef5] select-none overflow-hidden"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Top Studio Toolbar */}
      <header className="shrink-0 bg-[#0b1119] border-b border-white/10 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleBack}
            className="px-3 py-1.5 rounded bg-[#141d29] border border-white/15 text-xs font-bold tracking-[1px] text-[#cfd8e0] hover:border-[#ffb340] hover:text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            ← В МЕНЮ
          </button>
          <div className="min-w-0">
            <div className="font-display text-sm sm:text-base font-bold tracking-[2px] text-[#ffb340] leading-tight truncate">
              ЛАБОРАТОРИЯ РУК
            </div>
            <div className="text-[11px] text-[#8fa1b3] truncate">
              {currentWeapon.name} · {currentCategoryLabel} · Автосохранение в игру
            </div>
          </div>
        </div>

        {/* Weapon Selector Controls */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <select
            aria-label="Категория оружия"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | WeaponCategory)}
            className="px-2.5 py-1.5 rounded bg-[#111924] border border-white/15 text-xs text-[#d6e0ea] outline-none focus:border-[#ffb340] cursor-pointer"
          >
            {ARMORY_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            title="Предыдущее оружие"
            onClick={() => cycleWeapon(-1)}
            className="px-2.5 py-1.5 rounded bg-[#111924] border border-white/15 text-xs text-[#d6e0ea] hover:border-[#ffb340] cursor-pointer"
          >
            ◀
          </button>

          <select
            aria-label="Выбор оружия"
            value={weaponKey}
            onChange={(e) => setWeaponKey(e.target.value)}
            className="px-2.5 py-1.5 rounded bg-[#111924] border border-[#ffb440]/40 text-xs font-bold text-[#ffb340] outline-none focus:border-[#ffb340] cursor-pointer min-w-[140px]"
          >
            {filteredWeapons.map((w) => (
              <option key={w.key} value={w.key} className="bg-[#0d141d] text-white">
                {w.name} {config.weapons[w.key] ? '★' : ''}
              </option>
            ))}
          </select>

          <button
            type="button"
            title="Следующее оружие"
            onClick={() => cycleWeapon(1)}
            className="px-2.5 py-1.5 rounded bg-[#111924] border border-white/15 text-xs text-[#d6e0ea] hover:border-[#ffb340] cursor-pointer"
          >
            ▶
          </button>
        </div>

        {/* Camera Mode & Quick Presets */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex rounded bg-[#111924] border border-white/15 p-0.5">
            <button
              type="button"
              onClick={() => handleSwitchCamera('fps')}
              className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                cameraMode === 'fps'
                  ? 'bg-[#ffb340] text-[#080b10]'
                  : 'text-[#9fb0c2] hover:text-white'
              }`}
            >
              1-е лицо
            </button>
            <button
              type="button"
              onClick={() => handleSwitchCamera('orbit')}
              className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                cameraMode === 'orbit'
                  ? 'bg-[#ffb340] text-[#080b10]'
                  : 'text-[#9fb0c2] hover:text-white'
              }`}
            >
              360° Обзор
            </button>
          </div>

          {cameraMode === 'fps' ? (
            <button
              type="button"
              onClick={() => setAdsActive((v) => !v)}
              className={`px-2.5 py-1.5 rounded border text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                adsActive
                  ? 'bg-[#38d0ff]/20 border-[#38d0ff] text-[#7be4ff]'
                  : 'bg-[#111924] border-white/15 text-[#b8c4d0] hover:border-white/30'
              }`}
            >
              Прицел ПКМ
            </button>
          ) : (
            <div className="hidden sm:flex items-center gap-1">
              {ORBIT_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyOrbitPreset(p.id)}
                  className="px-2 py-1.5 rounded bg-[#111924] border border-white/10 text-[11px] text-[#aebbc9] hover:border-[#ffb340]/60 hover:text-white cursor-pointer whitespace-nowrap"
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {/* Left/Center 3D Viewport + Collapsible Animation Dock */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
          <div ref={viewportWrapRef} className="relative flex-1 min-h-0 bg-[#0c121a]">
            <canvas ref={canvasRef} className="w-full h-full block" />

            {/* Exact crosshair center reference in 1st-person mode */}
            {cameraMode === 'fps' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-1.5 h-1.5 rounded-full bg-[#4dff88]/85 shadow-[0_0_6px_rgba(77,255,136,0.75)]" />
              </div>
            )}

            {/* Non-intrusive corner navigation hint */}
            <div className="pointer-events-none absolute bottom-2.5 left-3 px-2.5 py-1 rounded bg-[#090e15]/90 border border-white/10 text-[11px] text-[#9fb0c2]">
              {cameraMode === 'orbit'
                ? 'ЛКМ — вращать 360° · Колесо — зум · ПКМ — панорама'
                : 'Боевой ракурс FOV 56° — точное совпадение с игрой'}
            </div>
          </div>

          {/* Collapsible Bottom Animation Bar */}
          <div className="shrink-0 bg-[#0b1119] border-t border-white/10 px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setAnimDockOpen((v) => !v)}
                  className="px-2 py-1 rounded bg-[#141d29] border border-white/10 text-[11px] text-[#9fb0c2] hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                >
                  {animDockOpen ? '▼ Анимации' : '▲ Анимации'}
                </button>
                {animDockOpen &&
                  ANIM_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setAnimMode(m.id)}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                        animMode === m.id
                          ? 'bg-[#ffb340] text-[#080b10]'
                          : 'bg-[#121a24] text-[#9fb0c2] border border-white/10 hover:text-white'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
              </div>

              {animDockOpen && animMode !== 'idle' && (
                <div className="flex items-center gap-2.5 min-w-[210px] flex-1 sm:flex-initial max-w-[340px]">
                  <button
                    type="button"
                    onClick={() => setAnimPlaying((p) => !p)}
                    className="px-2.5 py-1 rounded bg-[#141d29] border border-white/15 text-[11px] font-bold text-[#ffb340] hover:border-[#ffb340] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {animPlaying ? '⏸ Пауза' : '▶ Пуск'}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={animPlaying ? (threeStateRef.current?.animTime ?? animPhase) : animPhase}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setAnimPlaying(false);
                      setAnimPhase(val);
                      if (threeStateRef.current) threeStateRef.current.animTime = val;
                    }}
                    className="w-full h-1.5 bg-[#192330] rounded-lg appearance-none cursor-pointer accent-[#ffb340]"
                  />
                  <span className="font-mono tabular-nums text-[11px] text-[#9fb0c2] w-10 text-right shrink-0">
                    {animPlaying ? 'Цикл' : `${Math.round(animPhase * 100)}%`}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Docked Control Sidebar */}
        <aside
          className={`w-full ${
            studioTab === 'code' && codeWide
              ? 'lg:w-[560px] xl:w-[640px]'
              : 'lg:w-[396px] xl:w-[416px]'
          } h-[45vh] lg:h-auto shrink-0 flex flex-col bg-[#0d141d] border-t lg:border-t-0 lg:border-l border-white/10 transition-[width] duration-150`}
        >
          {/* 4 Single-Line Tabs */}
          <div className="shrink-0 grid grid-cols-4 border-b border-white/10 bg-[#090f17]">
            {(
              [
                ['grip', 'Хват пушки'],
                ['fingers', '5 пальцев'],
                ['code', 'Код'],
                ['export', 'Экспорт'],
              ] as Array<[StudioTab, string]>
            ).map(([tId, label]) => {
              const active = studioTab === tId;
              return (
                <button
                  key={tId}
                  type="button"
                  onClick={() => setStudioTab(tId)}
                  className={`py-2.5 px-1.5 text-xs font-bold tracking-[0.4px] border-b-2 cursor-pointer whitespace-nowrap truncate ${
                    active
                      ? 'border-[#ffb340] text-[#ffb340] bg-[#111924]'
                      : 'border-transparent text-[#8fa1b3] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Scrollable Panel Content */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3.5">
            {studioTab === 'grip' && (
              <>
                {baseProfile.gripStyle === 'pistol' && (
                  <label className="flex items-center justify-between gap-2 bg-[#111924] border border-[#ffb440]/25 rounded p-2.5 cursor-pointer">
                    <span className="text-xs text-[#d6e0ea]">Левая рука на пистолете (вне перезарядки)</span>
                    <input
                      type="checkbox"
                      checked={resolvedValues.showLeftOnPistol}
                      onChange={(e) => updateWeaponOverride({ showLeftOnPistol: e.target.checked })}
                      className="w-4 h-4 accent-[#ffb340] cursor-pointer"
                    />
                  </label>
                )}

                <TupleSliders
                  title="Правая рука — позиция (X / Y / Z)"
                  values={resolvedValues.rightPos}
                  defaults={defaultResolved.rightPos}
                  min={-0.5}
                  max={0.5}
                  step={0.002}
                  onChange={(i, val) => {
                    const next: [number, number, number] = [...resolvedValues.rightPos];
                    next[i] = val;
                    updateWeaponOverride({ rightPos: next });
                  }}
                />

                <TupleSliders
                  title="Правая рука — поворот (Pitch / Yaw / Roll)"
                  values={resolvedValues.rightRot}
                  defaults={defaultResolved.rightRot}
                  min={-1.8}
                  max={1.8}
                  step={0.01}
                  digits={2}
                  axisLabels={['Pitch (X)', 'Yaw (Y)', 'Roll (Z)']}
                  onChange={(i, val) => {
                    const next: [number, number, number] = [...resolvedValues.rightRot];
                    next[i] = val;
                    updateWeaponOverride({ rightRot: next });
                  }}
                />

                <div className="bg-[#111924] border border-white/10 rounded p-2.5 space-y-2">
                  <SliderRow
                    label="Масштаб правой руки"
                    value={resolvedValues.rightScale}
                    defaultValue={defaultResolved.rightScale}
                    min={0.65}
                    max={1.4}
                    step={0.01}
                    digits={2}
                    suffix="×"
                    onChange={(v) => updateWeaponOverride({ rightScale: v })}
                  />
                </div>

                <TupleSliders
                  title="Левая рука — позиция (X / Y / Z)"
                  values={resolvedValues.leftPos}
                  defaults={defaultResolved.leftPos}
                  min={-0.45}
                  max={0.45}
                  step={0.002}
                  onChange={(i, val) => {
                    const next: [number, number, number] = [...resolvedValues.leftPos];
                    next[i] = val;
                    updateWeaponOverride({ leftPos: next });
                  }}
                />

                <TupleSliders
                  title="Левая рука — поворот (Pitch / Yaw / Roll)"
                  values={resolvedValues.leftRot}
                  defaults={defaultResolved.leftRot}
                  min={-1.8}
                  max={1.8}
                  step={0.01}
                  digits={2}
                  axisLabels={['Pitch (X)', 'Yaw (Y)', 'Roll (Z)']}
                  onChange={(i, val) => {
                    const next: [number, number, number] = [...resolvedValues.leftRot];
                    next[i] = val;
                    updateWeaponOverride({ leftRot: next });
                  }}
                />

                <div className="bg-[#111924] border border-white/10 rounded p-2.5 space-y-2.5">
                  <SliderRow
                    label="Масштаб левой руки"
                    value={resolvedValues.leftScale}
                    defaultValue={defaultResolved.leftScale}
                    min={0.65}
                    max={1.4}
                    step={0.01}
                    digits={2}
                    suffix="×"
                    onChange={(v) => updateWeaponOverride({ leftScale: v })}
                  />
                  <SliderRow
                    label="Ширина обхвата цевья/рукояти"
                    value={resolvedValues.gripWidth}
                    defaultValue={defaultResolved.gripWidth}
                    min={0.012}
                    max={0.05}
                    step={0.001}
                    digits={3}
                    onChange={(v) => updateWeaponOverride({ gripWidth: v })}
                  />
                </div>

                <TupleSliders
                  title="Положение от 1-го лица (Hip Pos)"
                  values={resolvedValues.hipPos}
                  defaults={defaultResolved.hipPos}
                  min={-0.75}
                  max={0.55}
                  step={0.004}
                  onChange={(i, val) => {
                    const next: [number, number, number] = [...resolvedValues.hipPos];
                    next[i] = val;
                    updateWeaponOverride({ hipPos: next });
                  }}
                />

                <TupleSliders
                  title="Угол от 1-го лица (Hip Rot)"
                  values={resolvedValues.hipRot}
                  defaults={defaultResolved.hipRot}
                  min={-1.2}
                  max={1.2}
                  step={0.008}
                  digits={3}
                  axisLabels={['Pitch (X)', 'Yaw (Y)', 'Roll (Z)']}
                  onChange={(i, val) => {
                    const next: [number, number, number] = [...resolvedValues.hipRot];
                    next[i] = val;
                    updateWeaponOverride({ hipRot: next });
                  }}
                />

                <div className="bg-[#111924] border border-white/10 rounded p-2.5">
                  <SliderRow
                    label="Общий масштаб модели в руках (vmScale)"
                    value={resolvedValues.vmScale}
                    defaultValue={defaultResolved.vmScale}
                    min={0.6}
                    max={1.25}
                    step={0.01}
                    digits={2}
                    suffix="×"
                    onChange={(v) => updateWeaponOverride({ vmScale: v })}
                  />
                </div>

                {/* Batch / Reset Actions */}
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCopyCategory}
                    className="w-full py-2 px-3 rounded bg-[#162231] border border-[#38d0ff]/35 text-xs font-bold text-[#8ce0ff] hover:border-[#38d0ff] cursor-pointer"
                  >
                    Применить хват к категории ({currentCategoryLabel})
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyAll}
                    className={`w-full py-2 px-3 rounded border text-xs font-bold cursor-pointer ${
                      confirmApplyAll
                        ? 'bg-[#ffb340]/20 border-[#ffb340] text-[#ffd180]'
                        : 'bg-[#162231] border-white/15 text-[#cfd8e0] hover:border-[#ffb340]/60'
                    }`}
                  >
                    {confirmApplyAll
                      ? 'Подтвердить: скопировать хват на все 20 пушек?'
                      : 'Применить хват ко всем 20 пушкам'}
                  </button>

                  <button
                    type="button"
                    onClick={resetCurrentWeapon}
                    className="w-full py-2 px-3 rounded bg-[#231518] border border-[#ff5a5a]/35 text-xs font-bold text-[#ff9999] hover:border-[#ff5a5a] cursor-pointer"
                  >
                    Сбросить настройки этой пушки
                  </button>
                </div>
              </>
            )}

            {studioTab === 'fingers' && (
              <>
                {/* Scope & Hand Toggle */}
                <div className="grid grid-cols-2 gap-1.5 bg-[#0a1017] p-1 rounded border border-white/10">
                  <button
                    type="button"
                    onClick={() => setFingerScope('global')}
                    className={`py-1.5 px-2 rounded text-[11px] font-bold cursor-pointer ${
                      fingerScope === 'global'
                        ? 'bg-[#ffb340] text-[#080b10]'
                        : 'text-[#8fa1b3] hover:text-white'
                    }`}
                  >
                    Общий кулак
                  </button>
                  <button
                    type="button"
                    onClick={() => setFingerScope('weapon')}
                    className={`py-1.5 px-2 rounded text-[11px] font-bold cursor-pointer truncate ${
                      fingerScope === 'weapon'
                        ? 'bg-[#ffb340] text-[#080b10]'
                        : 'text-[#8fa1b3] hover:text-white'
                    }`}
                  >
                    Дельта: {currentWeapon.name}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5 bg-[#0a1017] p-1 rounded border border-white/10">
                  <button
                    type="button"
                    onClick={() => setActiveHand('right')}
                    className={`py-1.5 px-2 rounded text-[11px] font-bold cursor-pointer ${
                      activeHand === 'right'
                        ? 'bg-[#1c2939] border border-[#ffb340]/60 text-[#ffb340]'
                        : 'text-[#8fa1b3] hover:text-white'
                    }`}
                  >
                    Правая рука
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveHand('left')}
                    className={`py-1.5 px-2 rounded text-[11px] font-bold cursor-pointer ${
                      activeHand === 'left'
                        ? 'bg-[#1c2939] border border-[#ffb340]/60 text-[#ffb340]'
                        : 'text-[#8fa1b3] hover:text-white'
                    }`}
                  >
                    Левая рука
                  </button>
                </div>

                <label className="flex items-center justify-between gap-2 bg-[#111924] border border-white/10 rounded p-2 cursor-pointer">
                  <span className="text-[11px] text-[#cfd8e0]">Подсвечивать выбранный палец в 3D</span>
                  <input
                    type="checkbox"
                    checked={highlightFingerIn3d}
                    onChange={(e) => setHighlightFingerIn3d(e.target.checked)}
                    className="w-4 h-4 accent-[#ffb340] cursor-pointer"
                  />
                </label>

                {/* Palm & Wrist Proportions (Global Fist Mode) */}
                {fingerScope === 'global' ? (
                  <div className="bg-[#111924] border border-white/10 rounded p-2.5 space-y-2">
                    <div className="text-[11px] font-semibold tracking-[1px] text-[#ffb340] uppercase">
                      Ладонь и запястье ({activeHand === 'right' ? 'правая' : 'левая'})
                    </div>
                    <SliderRow
                      label="Размер кисти"
                      value={config.fist[activeHand].scale}
                      defaultValue={handGlobalDefaults.scale}
                      min={0.7}
                      max={1.35}
                      step={0.01}
                      digits={2}
                      suffix="×"
                      onChange={(v) => updateGlobalFistField(activeHand, 'scale', v)}
                    />
                    <SliderRow
                      label="Ширина ладони"
                      value={config.fist[activeHand].palmWidth}
                      defaultValue={handGlobalDefaults.palmWidth}
                      min={0.7}
                      max={1.35}
                      step={0.01}
                      digits={2}
                      suffix="×"
                      onChange={(v) => updateGlobalFistField(activeHand, 'palmWidth', v)}
                    />
                    <SliderRow
                      label="Толщина ладони"
                      value={config.fist[activeHand].palmThickness}
                      defaultValue={handGlobalDefaults.palmThickness}
                      min={0.7}
                      max={1.35}
                      step={0.01}
                      digits={2}
                      suffix="×"
                      onChange={(v) => updateGlobalFistField(activeHand, 'palmThickness', v)}
                    />
                    <SliderRow
                      label="Длина ладони"
                      value={config.fist[activeHand].palmLength}
                      defaultValue={handGlobalDefaults.palmLength}
                      min={0.7}
                      max={1.35}
                      step={0.01}
                      digits={2}
                      suffix="×"
                      onChange={(v) => updateGlobalFistField(activeHand, 'palmLength', v)}
                    />
                    <SliderRow
                      label="Наклон запястья (Pitch)"
                      value={config.fist[activeHand].palmPitch}
                      defaultValue={handGlobalDefaults.palmPitch}
                      min={-0.8}
                      max={0.8}
                      step={0.01}
                      digits={2}
                      onChange={(v) => updateGlobalFistField(activeHand, 'palmPitch', v)}
                    />
                    <SliderRow
                      label="Поворот запястья (Yaw)"
                      value={config.fist[activeHand].palmYaw}
                      defaultValue={handGlobalDefaults.palmYaw}
                      min={-0.8}
                      max={0.8}
                      step={0.01}
                      digits={2}
                      onChange={(v) => updateGlobalFistField(activeHand, 'palmYaw', v)}
                    />
                    <SliderRow
                      label="Крутка запястья (Roll)"
                      value={config.fist[activeHand].palmRoll}
                      defaultValue={handGlobalDefaults.palmRoll}
                      min={-0.8}
                      max={0.8}
                      step={0.01}
                      digits={2}
                      onChange={(v) => updateGlobalFistField(activeHand, 'palmRoll', v)}
                    />
                  </div>
                ) : (
                  <div className="bg-[#111924] border border-white/10 rounded p-2.5 text-[11px] text-[#9fb0c2] leading-snug">
                    Режим дельты для <b className="text-[#ffb340]">{currentWeapon.name}</b>: правки пальцев
                    прибавляются поверх общего шаблона кулака только для этого оружия.
                  </div>
                )}

                {/* All 5 Fingers Selector */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold tracking-[1px] text-[#d9e2ec] uppercase">
                    Выбор пальца (все 5)
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-3 gap-1.5">
                    {FINGER_ORDER.map((fk) => {
                      const selected = activeFinger === fk;
                      const hasWeaponDelta =
                        fingerScope === 'weapon' &&
                        Boolean(config.weapons[weaponKey]?.fingers?.[activeHand]?.[fk]);
                      return (
                        <button
                          key={fk}
                          type="button"
                          onClick={() => setActiveFinger(fk)}
                          className={`py-1.5 px-2 rounded border text-[11px] font-semibold cursor-pointer truncate ${
                            selected
                              ? 'bg-[#ffb340]/20 border-[#ffb340] text-[#ffb340]'
                              : hasWeaponDelta
                                ? 'bg-[#172230] border-[#38d0ff]/45 text-[#8ce0ff]'
                                : 'bg-[#111924] border-white/10 text-[#9fb0c2] hover:text-white'
                          }`}
                        >
                          {FINGER_LABELS[fk].replace(' палец', '')}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Joint Bends & Pose for Selected Finger */}
                <div className="bg-[#111924] border border-[#ffb440]/25 rounded p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#ffb340]">{FINGER_LABELS[activeFinger]}</span>
                    <button
                      type="button"
                      onClick={resetActiveFinger}
                      className="px-2 py-0.5 rounded bg-[#1d2735] border border-white/15 text-[10px] text-[#cfd8e0] hover:border-[#ffb340] cursor-pointer"
                    >
                      Сбросить палец
                    </button>
                  </div>

                  <SliderRow
                    label="Сустав 1 — основание (c1)"
                    value={currentFingerValues.c1}
                    defaultValue={fingerDefaults.c1}
                    min={-1.5}
                    max={1.5}
                    step={0.01}
                    digits={2}
                    onChange={(v) => updateFingerField('c1', v)}
                  />
                  <SliderRow
                    label="Сустав 2 — середина (c2)"
                    value={currentFingerValues.c2}
                    defaultValue={fingerDefaults.c2}
                    min={-1.5}
                    max={1.5}
                    step={0.01}
                    digits={2}
                    onChange={(v) => updateFingerField('c2', v)}
                  />
                  <SliderRow
                    label={activeFinger === 'thumb' ? 'Сустав 3 — наклон базы (c3)' : 'Сустав 3 — кончик (c3)'}
                    value={currentFingerValues.c3}
                    defaultValue={fingerDefaults.c3}
                    min={-1.5}
                    max={1.5}
                    step={0.01}
                    digits={2}
                    onChange={(v) => updateFingerField('c3', v)}
                  />
                  <SliderRow
                    label="Отведение / поворот (Yaw)"
                    value={currentFingerValues.yaw}
                    defaultValue={fingerDefaults.yaw}
                    min={-1.5}
                    max={1.5}
                    step={0.01}
                    digits={2}
                    onChange={(v) => updateFingerField('yaw', v)}
                  />
                  <SliderRow
                    label="Наклон оси (Roll)"
                    value={currentFingerValues.roll}
                    defaultValue={fingerDefaults.roll}
                    min={-1.5}
                    max={1.5}
                    step={0.01}
                    digits={2}
                    onChange={(v) => updateFingerField('roll', v)}
                  />
                  <SliderRow
                    label="Смещение по X"
                    value={currentFingerValues.offsetX}
                    defaultValue={fingerDefaults.offsetX}
                    min={-0.035}
                    max={0.035}
                    step={0.001}
                    digits={3}
                    onChange={(v) => updateFingerField('offsetX', v)}
                  />
                  <SliderRow
                    label="Смещение по Y"
                    value={currentFingerValues.offsetY}
                    defaultValue={fingerDefaults.offsetY}
                    min={-0.035}
                    max={0.035}
                    step={0.001}
                    digits={3}
                    onChange={(v) => updateFingerField('offsetY', v)}
                  />
                  <SliderRow
                    label="Смещение по Z"
                    value={currentFingerValues.offsetZ}
                    defaultValue={fingerDefaults.offsetZ}
                    min={-0.035}
                    max={0.035}
                    step={0.001}
                    digits={3}
                    onChange={(v) => updateFingerField('offsetZ', v)}
                  />
                  <SliderRow
                    label="Длина фаланг"
                    value={currentFingerValues.lengthScale}
                    defaultValue={fingerDefaults.lengthScale}
                    min={0.6}
                    max={1.5}
                    step={0.01}
                    digits={2}
                    suffix="×"
                    onChange={(v) => updateFingerField('lengthScale', v)}
                  />
                  <SliderRow
                    label="Толщина пальца"
                    value={currentFingerValues.thicknessScale}
                    defaultValue={fingerDefaults.thicknessScale}
                    min={0.65}
                    max={1.5}
                    step={0.01}
                    digits={2}
                    suffix="×"
                    onChange={(v) => updateFingerField('thicknessScale', v)}
                  />
                </div>

                <button
                  type="button"
                  onClick={resetActiveHand}
                  className="w-full py-2 px-3 rounded bg-[#231518] border border-[#ff5a5a]/35 text-xs font-bold text-[#ff9999] hover:border-[#ff5a5a] cursor-pointer"
                >
                  Сбросить всю {activeHand === 'right' ? 'правую' : 'левую'} руку
                </button>
              </>
            )}

            {studioTab === 'code' && (
              <div className="flex flex-col h-full min-h-[360px] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="text-xs font-bold text-[#ffb340]">
                    Код держания: {currentWeapon.name}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCodeWide((w) => !w)}
                      className="hidden lg:inline-flex px-2 py-1 rounded bg-[#141d29] border border-white/15 text-[11px] text-[#cfd8e0] hover:border-[#ffb340] cursor-pointer whitespace-nowrap"
                    >
                      {codeWide ? 'Уже' : 'Шире'}
                    </button>
                    <button
                      type="button"
                      onClick={copyFullWeaponCode}
                      className="px-2.5 py-1 rounded bg-[#182534] border border-[#ffb440]/50 text-[11px] font-bold text-[#ffb340] hover:bg-[#ffb340]/15 cursor-pointer whitespace-nowrap"
                    >
                      Копировать код
                    </button>
                    <button
                      type="button"
                      onClick={downloadWeaponCodeTs}
                      className="px-2 py-1 rounded bg-[#141d29] border border-white/15 text-[11px] font-semibold text-[#cfd8e0] hover:border-[#ffb340] cursor-pointer whitespace-nowrap"
                    >
                      .ts
                    </button>
                  </div>
                </div>

                {/* Section Quick Jump Bar */}
                <div className="flex flex-wrap gap-1">
                  {CODE_SECTION_ANCHORS.map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => scrollToCodeMarker(sec.marker)}
                      className="px-2 py-1 rounded bg-[#111924] border border-white/10 text-[11px] text-[#aebbc9] hover:border-[#ffb340]/60 hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      {sec.label}
                    </button>
                  ))}
                </div>

                <div className="text-[11px] text-[#8fa1b3]">
                  Показаны живые итоговые числа (с ползунков) и заводская база в комментариях.
                </div>

                <pre
                  ref={codePreRef}
                  className="flex-1 min-h-[260px] bg-[#080d14] border border-white/10 rounded p-3 font-mono tabular-nums text-[11px] leading-[1.55] text-[#d6e0ea] overflow-auto whitespace-pre select-text"
                >
                  {fullWeaponCode}
                </pre>
              </div>
            )}

            {studioTab === 'export' && (
              <>
                <div className="bg-[#111924] border border-white/10 rounded p-2.5 space-y-2">
                  <div className="text-xs font-bold text-[#ffb340]">
                    Изменённые пушки ({tunedWeaponKeys.length} / {WEAPON_CONFIGS.length})
                  </div>
                  {tunedWeaponKeys.length === 0 ? (
                    <div className="text-[11px] text-[#8fa1b3]">
                      Пока изменена только общая база кулака или используются заводские профили.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {tunedWeaponKeys.map((wk) => {
                        const name = WEAPON_CONFIGS.find((w) => w.key === wk)?.name || wk;
                        return (
                          <button
                            key={wk}
                            type="button"
                            onClick={() => setWeaponKey(wk)}
                            className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer border ${
                              wk === weaponKey
                                ? 'bg-[#ffb340]/20 border-[#ffb340] text-[#ffb340]'
                                : 'bg-[#172230] border-white/15 text-[#cfd8e0] hover:border-[#ffb340]/60'
                            }`}
                          >
                            {name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => copyExportToClipboard('ts')}
                    className="py-2 px-2.5 rounded bg-[#182534] border border-[#ffb440]/45 text-xs font-bold text-[#ffb340] hover:bg-[#ffb340]/15 cursor-pointer"
                  >
                    Копировать TS
                  </button>
                  <button
                    type="button"
                    onClick={() => copyExportToClipboard('json')}
                    className="py-2 px-2.5 rounded bg-[#182534] border border-[#38d0ff]/45 text-xs font-bold text-[#7be4ff] hover:bg-[#38d0ff]/15 cursor-pointer"
                  >
                    Копировать JSON
                  </button>
                </div>

                <button
                  type="button"
                  onClick={downloadJson}
                  className="w-full py-2 px-3 rounded bg-[#131d29] border border-white/15 text-xs font-bold text-[#d6e0ea] hover:border-[#ffb340] cursor-pointer"
                >
                  Скачать файл .json
                </button>

                <div className="bg-[#080d14] border border-white/10 rounded p-2 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[#8fa1b3]">Предпросмотр экспорта</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setExportFormat('ts')}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          exportFormat === 'ts' ? 'bg-[#ffb340] text-[#080b10]' : 'bg-[#141d29] text-[#8fa1b3]'
                        }`}
                      >
                        TS
                      </button>
                      <button
                        type="button"
                        onClick={() => setExportFormat('json')}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          exportFormat === 'json' ? 'bg-[#ffb340] text-[#080b10]' : 'bg-[#141d29] text-[#8fa1b3]'
                        }`}
                      >
                        JSON
                      </button>
                    </div>
                  </div>
                  <pre className="text-[10px] leading-relaxed font-mono text-[#a9bacb] max-h-[210px] overflow-auto whitespace-pre-wrap break-all select-text">
                    {exportText}
                  </pre>
                </div>

                <div className="space-y-2 pt-1 border-t border-white/10">
                  <button
                    type="button"
                    onClick={resetCurrentWeapon}
                    className="w-full py-2 px-3 rounded bg-[#1f161a] border border-white/15 text-xs font-bold text-[#cfd8e0] hover:border-[#ff5a5a] hover:text-[#ff9999] cursor-pointer"
                  >
                    Сбросить текущую пушку ({currentWeapon.name})
                  </button>

                  <button
                    type="button"
                    onClick={handleResetAll}
                    className={`w-full py-2 px-3 rounded border text-xs font-bold cursor-pointer ${
                      confirmResetAll
                        ? 'bg-[#ff3c3c]/25 border-[#ff5050] text-[#ffb3b3]'
                        : 'bg-[#231518] border-[#ff5a5a]/35 text-[#ff9999] hover:border-[#ff5a5a]'
                    }`}
                  >
                    {confirmResetAll
                      ? 'Нажмите ещё раз: сбросить ВСЕ настройки?'
                      : 'Полный сброс всех настроек'}
                  </button>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};

export default HandLabStudio;
