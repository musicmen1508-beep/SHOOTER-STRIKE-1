import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LoadedWaveAssets, loadWaveAssets } from './wave/assetLoader';
import {
  ACTION_LABELS,
  ARMORY_CATEGORIES,
  BindingsMap,
  DEFAULT_BINDINGS,
  formatKey,
  KeyAction,
  KillFeedItem,
  MENU_SHOP_ITEMS,
  SaveProfile,
  WaveHudSnapshot,
  WEAPON_CONFIGS,
  WeaponCategory,
} from './wave/types';
import { WaveShooterEngine } from './wave/WaveShooterEngine';
import { HandLabConfig } from './wave/handLabConfig';
import { HandLabStudio } from './components/HandLabStudio';

type MenuTab = 'play' | 'shop' | 'controls' | 'saves' | 'bonus' | 'hands';

const INITIAL_HUD: WaveHudSnapshot = {
  state: 'menu',
  paused: false,
  armoryOpen: false,
  wave: 0,
  score: 0,
  coins: 0,
  xp: 0,
  level: 1,
  hp: 100,
  maxHealth: 100,
  armor: 0,
  maxArmor: 200,
  regen: false,
  medkits: 0,
  maxMedkits: 3,
  ammo: 12,
  mag: 12,
  reloading: false,
  weaponName: 'USP-S',
  weaponKey: 'pistol',
  isScoped: false,
  isAds: false,
  crosshairGap: 8,
  grenadeName: 'HE',
  grenadeColor: '#88ff66',
  grenadeCount: 2,
  alliesAlive: 2,
  alliesTotal: 2,
  enemiesAlive: 3,
  enemiesTotal: 3,
  bossHpPct: null,
  intermissionLeft: 0,
  upgradesSpeed: 0,
  upgradesDamage: 0,
  hurtOpacity: 0,
  flashOpacity: 0,
  stanceText: '',
  ladderHint: false,
  interactHint: null,
  killStreak: 0,
};

function readStoredBindings(): BindingsMap {
  try {
    const raw = localStorage.getItem('ws_bindings');
    if (raw) return { ...DEFAULT_BINDINGS, ...(JSON.parse(raw) as Partial<BindingsMap>) };
  } catch {
    // ignore storage read error
  }
  return { ...DEFAULT_BINDINGS };
}

function readStoredVolume(): number {
  try {
    const raw = localStorage.getItem('ws_volume');
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return Math.max(0, Math.min(1, parsed));
    }
  } catch {
    // ignore
  }
  return 0.9;
}

function readStoredCoins(): number {
  try {
    return parseInt(localStorage.getItem('ws_coins') || '0', 10) || 0;
  } catch {
    return 0;
  }
}

function readStoredPurchases(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem('ws_menu_purchases');
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function readSaveProfiles(): SaveProfile[] {
  const list: SaveProfile[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('ws_save_')) {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const data = JSON.parse(raw) as SaveProfile;
        if (data && data.nickname) list.push(data);
      }
    }
  } catch {
    // ignore
  }
  return list.sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());
}

class WaveErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Ошибка инициализации интерфейса' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 flex items-center justify-center bg-[#06090e] px-4 text-white">
          <div className="w-full max-w-md border border-[#ffb340]/40 bg-[#0d141d] rounded-md p-6 text-center shadow-[0_0_50px_rgba(0,0,0,0.85)]">
            <h1 className="text-2xl font-bold tracking-[6px] text-[#ffb340] mb-2">WAVE SHOOTER</h1>
            <div className="text-sm text-[#ff8888] bg-[#2a0f12] border border-[#ff4444]/40 rounded p-3 mb-4">
              {this.state.message}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 bg-[#ffb340] hover:bg-[#ffc466] text-[#0b1016] font-bold tracking-[2px] text-xs uppercase rounded cursor-pointer transition-colors"
            >
              Перезагрузить игру
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function WaveShooterApp() {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const radarRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<WaveShooterEngine | null>(null);
  const pvDragRef = useRef<{ active: boolean; lastX: number }>({ active: false, lastX: 0 });

  const [loadPct, setLoadPct] = useState(0);
  const [loadLabel, setLoadLabel] = useState('Загрузка 3D-моделей и звуков...');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [ready, setReady] = useState(false);
  const [loadedAssets, setLoadedAssets] = useState<LoadedWaveAssets | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const [hud, setHud] = useState<WaveHudSnapshot>(INITIAL_HUD);
  const [activeTab, setActiveTab] = useState<MenuTab>('play');
  const [menuArmoryOpen, setMenuArmoryOpen] = useState(false);

  const [coins, setCoins] = useState<number>(readStoredCoins);
  const [xp, setXp] = useState<number>(0);
  const [purchases, setPurchases] = useState<Record<string, boolean>>(readStoredPurchases);
  const [startWeaponKey, setStartWeaponKey] = useState<string>(() => {
    try {
      return localStorage.getItem('ws_start_weapon') || 'pistol';
    } catch {
      return 'pistol';
    }
  });
  const [armoryCat, setArmoryCat] = useState<'all' | WeaponCategory>('all');
  const [previewWeaponKey, setPreviewWeaponKey] = useState<string>('rifle');
  const [bindings, setBindings] = useState<BindingsMap>(readStoredBindings);
  const [volume, setVolume] = useState<number>(readStoredVolume);
  const [pendingBind, setPendingBind] = useState<KeyAction | null>(null);

  const [nickInput, setNickInput] = useState('');
  const [saveNickInput, setSaveNickInput] = useState('');
  const [saves, setSaves] = useState<SaveProfile[]>(readSaveProfiles);

  const [banner, setBanner] = useState<{ text: string; color: string; visible: boolean }>({
    text: '',
    color: '#ffb340',
    visible: false,
  });
  const [toast, setToast] = useState<{ text: string; visible: boolean }>({ text: '', visible: false });
  const [killFeed, setKillFeed] = useState<KillFeedItem[]>([]);
  const [hitMarker, setHitMarker] = useState<{ key: number; kill: boolean; headshot: boolean } | null>(null);
  const [streakAlert, setStreakAlert] = useState<{ key: number; title: string; sub: string; color: string } | null>(
    null
  );
  const [showGameOver, setShowGameOver] = useState(false);

  const [adActive, setAdActive] = useState(false);
  const [adTimer, setAdTimer] = useState(5);

  const bannerTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const hitTimerRef = useRef<number | null>(null);
  const streakTimerRef = useRef<number | null>(null);
  const gameOverDelayRef = useRef<number | null>(null);
  const adIntervalRef = useRef<number | null>(null);
  const coinsRef = useRef(coins);
  coinsRef.current = coins;

  const showToast = useCallback((text: string) => {
    setToast({ text, visible: true });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => ({ ...prev, visible: false }));
    }, 2200);
  }, []);

  const persistCoins = useCallback((nextCoins: number) => {
    setCoins(nextCoins);
    try {
      localStorage.setItem('ws_coins', String(nextCoins));
    } catch {
      // ignore
    }
  }, []);

  // Initialize Wave Shooter 3D Engine
  useEffect(() => {
    let cancelled = false;
    let engine: WaveShooterEngine | null = null;
    setLoadError(null);
    setReady(false);
    setLoadPct(0);
    setLoadLabel('Загрузка 3D-моделей и звуков...');

    loadWaveAssets((pct, label) => {
      if (cancelled) return;
      setLoadPct(pct);
      setLoadLabel(label);
    })
      .then((assets) => {
        if (cancelled || !viewportRef.current) return;
        viewportRef.current.innerHTML = '';
        engine = new WaveShooterEngine(
          viewportRef.current,
          assets,
          {
            onHud: (next) => {
              setHud(next);
              setXp(next.xp);
            },
            onMessage: (text, durationSec, color) => {
              setBanner({ text, color, visible: true });
              if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
              bannerTimerRef.current = window.setTimeout(() => {
                setBanner((prev) => ({ ...prev, visible: false }));
              }, durationSec * 1000);
            },
            onStreakAlert: (title, sub, color) => {
              setStreakAlert({ key: Date.now() + Math.random(), title, sub, color });
              if (streakTimerRef.current) clearTimeout(streakTimerRef.current);
              streakTimerRef.current = window.setTimeout(() => setStreakAlert(null), 1800);
            },
            onToast: showToast,
            onKillFeed: (item) => {
              setKillFeed((prev) => [item, ...prev].slice(0, 6));
              window.setTimeout(() => {
                setKillFeed((prev) => prev.filter((k) => k.id !== item.id));
              }, 2600);
            },
            onHitMarker: ({ kill, headshot }) => {
              setHitMarker({ key: Date.now() + Math.random(), kill, headshot });
              if (hitTimerRef.current) clearTimeout(hitTimerRef.current);
              hitTimerRef.current = window.setTimeout(() => setHitMarker(null), headshot || kill ? 230 : 180);
            },
            onCoinsChange: persistCoins,
            onPointerLockLost: () => {
              // handled by hud.paused state
            },
            onContextLost: (lost) => setContextLost(lost),
          },
          readStoredVolume()
        );
        engine.setBindings(readStoredBindings());
        engine.syncExternalMeta(readStoredCoins(), 0, readStoredPurchases());
        if (radarRef.current) engine.setRadarCanvas(radarRef.current);
        engineRef.current = engine;
        setLoadedAssets(assets);
        setReady(true);

        // Daily bonus check on load (matches index_14552113.html)
        try {
          const today = new Date().toDateString();
          const last = localStorage.getItem('ws_daily');
          if (last !== today) {
            const nextC = coinsRef.current + 100;
            persistCoins(nextC);
            localStorage.setItem('ws_daily', today);
            engine.syncExternalMeta(nextC, 0, readStoredPurchases());
            window.setTimeout(() => showToast('🎁 ЕЖЕДНЕВНЫЙ БОНУС: +100 💰'), 500);
          }
        } catch {
          // ignore
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Ошибка загрузки 3D-ресурсов');
        }
      });

    return () => {
      cancelled = true;
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (hitTimerRef.current) clearTimeout(hitTimerRef.current);
      if (streakTimerRef.current) clearTimeout(streakTimerRef.current);
      if (gameOverDelayRef.current) clearTimeout(gameOverDelayRef.current);
      if (adIntervalRef.current) clearInterval(adIntervalRef.current);
      engine?.dispose();
      engineRef.current = null;
    };
  }, [persistCoins, showToast, retryNonce]);

  // Keep radar canvas linked whenever HUD appears
  useEffect(() => {
    if (engineRef.current && radarRef.current) {
      engineRef.current.setRadarCanvas(radarRef.current);
    }
  }, [ready, hud.state]);

  // Sync preview weapon to active weapon when opening in-match Armory
  useEffect(() => {
    if (hud.armoryOpen && hud.weaponKey) {
      setPreviewWeaponKey(hud.weaponKey);
    }
  }, [hud.armoryOpen, hud.weaponKey]);

  // Attach/update 3D Weapon Armory preview canvas (#pvc)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !ready) return;
    const armoryVisible =
      (hud.state === 'menu' && (menuArmoryOpen || activeTab === 'play')) ||
      ((hud.state === 'playing' || hud.state === 'intermission') && hud.armoryOpen);
    engine.attachPreviewCanvas(armoryVisible ? previewCanvasRef.current : null, previewWeaponKey, armoryVisible);
    return () => {
      engine.attachPreviewCanvas(null, previewWeaponKey, false);
    };
  }, [ready, hud.state, activeTab, menuArmoryOpen, hud.armoryOpen, previewWeaponKey]);

  // Close Menu 3D Armory modal on Escape
  useEffect(() => {
    if (!menuArmoryOpen || hud.state !== 'menu') return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        setMenuArmoryOpen(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [menuArmoryOpen, hud.state]);

  // Block engine keyboard input while typing or rebinding keys or watching ad
  useEffect(() => {
    engineRef.current?.setInputBlocked(pendingBind !== null || adActive || hud.state === 'menu');
  }, [pendingBind, adActive, hud.state]);

  const handleHandLabConfigChange = useCallback((cfg: HandLabConfig) => {
    engineRef.current?.reloadHandLabConfig(cfg);
  }, []);

  const handleBackFromHandLab = useCallback(() => {
    setActiveTab('play');
  }, []);

  // Delayed Game Over panel (matches original 1400ms dramatic reveal)
  useEffect(() => {
    if (hud.state === 'dead') {
      if (gameOverDelayRef.current) clearTimeout(gameOverDelayRef.current);
      gameOverDelayRef.current = window.setTimeout(() => {
        setShowGameOver(true);
      }, 1400);
    } else {
      if (gameOverDelayRef.current) clearTimeout(gameOverDelayRef.current);
      setShowGameOver(false);
    }
  }, [hud.state]);

  // Key rebinding capture listener
  useEffect(() => {
    if (!pendingBind) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setPendingBind(null);
        return;
      }
      setBindings((prev) => {
        const next = { ...prev, [pendingBind]: e.code };
        try {
          localStorage.setItem('ws_bindings', JSON.stringify(next));
        } catch {
          // ignore
        }
        engineRef.current?.setBindings(next);
        return next;
      });
      setPendingBind(null);
      showToast(`Клавиша изменена: ${formatKey(e.code)}`);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [pendingBind, showToast]);

  const selectStartWeapon = (weaponKey: string) => {
    setStartWeaponKey(weaponKey);
    try {
      localStorage.setItem('ws_start_weapon', weaponKey);
    } catch {
      // ignore
    }
    const found = WEAPON_CONFIGS.find((w) => w.key === weaponKey);
    if (found) showToast(`Стартовое оружие: ${found.name}`);
  };

  const startBattle = () => {
    setKillFeed([]);
    setShowGameOver(false);
    setMenuArmoryOpen(false);
    engineRef.current?.startGame({
      coins,
      xp,
      purchases,
      startWeaponKey,
    });
  };

  const handleBuyMenuShop = (itemId: string, price: number, title: string) => {
    if (purchases[itemId]) return;
    if (coins < price) {
      engineRef.current?.audio.sfxBeep(200, 0.1, 0.1, 'square');
      showToast('Недостаточно монет 💰');
      return;
    }
    const nextCoins = coins - price;
    const nextPurchases = { ...purchases, [itemId]: true };
    persistCoins(nextCoins);
    setPurchases(nextPurchases);
    try {
      localStorage.setItem('ws_menu_purchases', JSON.stringify(nextPurchases));
    } catch {
      // ignore
    }
    if (itemId === 'start_awp') selectStartWeapon('sniper');
    if (itemId === 'start_negev') selectStartWeapon('negev');
    engineRef.current?.syncExternalMeta(nextCoins, xp, nextPurchases);
    engineRef.current?.audio.sfxBeep(1100, 0.1, 0.15, 'sine');
    window.setTimeout(() => engineRef.current?.audio.sfxBeep(1500, 0.12, 0.12, 'sine'), 60);
    showToast(`Куплено: ${title}`);
  };

  const handleSaveGame = () => {
    const nick = (saveNickInput || nickInput || '').trim() || 'Player';
    const data: SaveProfile = {
      nickname: nick,
      coins,
      xp,
      level: hud.level,
      wave: hud.wave,
      score: hud.score,
      savedAt: new Date().toISOString(),
      purchases,
    };
    try {
      localStorage.setItem(`ws_save_${nick}`, JSON.stringify(data));
      setSaves(readSaveProfiles());
      showToast(`💾 СОХРАНЕНО: ${nick}`);
    } catch {
      showToast('Ошибка сохранения');
    }
  };

  const handleLoadGame = (nick: string) => {
    try {
      const raw = localStorage.getItem(`ws_save_${nick}`);
      if (!raw) {
        showToast('Сохранение не найдено');
        return;
      }
      const data = JSON.parse(raw) as SaveProfile;
      const nextCoins = data.coins || 0;
      const nextXp = data.xp || 0;
      const nextPurchases = data.purchases || {};
      persistCoins(nextCoins);
      setXp(nextXp);
      setPurchases(nextPurchases);
      localStorage.setItem('ws_menu_purchases', JSON.stringify(nextPurchases));
      setNickInput(nick);
      setSaveNickInput(nick);
      engineRef.current?.syncExternalMeta(nextCoins, nextXp, nextPurchases);
      showToast(`📂 ЗАГРУЖЕНО: ${nick}`);
    } catch {
      showToast('Ошибка загрузки');
    }
  };

  const handleDeleteSave = (nick: string) => {
    try {
      localStorage.removeItem(`ws_save_${nick}`);
      setSaves(readSaveProfiles());
      showToast(`Удалено: ${nick}`);
    } catch {
      // ignore
    }
  };

  const handleDailyBonus = () => {
    try {
      const today = new Date().toDateString();
      if (localStorage.getItem('ws_daily') === today) {
        showToast('Уже получено сегодня!');
        return;
      }
      const nextCoins = coins + 100;
      persistCoins(nextCoins);
      localStorage.setItem('ws_daily', today);
      engineRef.current?.syncExternalMeta(nextCoins, xp, purchases);
      showToast('🎁 +100 💰');
    } catch {
      // ignore
    }
  };

  const handleAdBonus = () => {
    if (adActive) return;
    setAdActive(true);
    setAdTimer(5);
    let t = 5;
    if (adIntervalRef.current) clearInterval(adIntervalRef.current);
    adIntervalRef.current = window.setInterval(() => {
      t--;
      setAdTimer(t);
      if (t <= 0) {
        if (adIntervalRef.current) clearInterval(adIntervalRef.current);
        setAdActive(false);
        const bonus = Math.max(50, coinsRef.current);
        const nextCoins = coinsRef.current + bonus;
        persistCoins(nextCoins);
        engineRef.current?.syncExternalMeta(nextCoins, xp, purchases);
        showToast(`💰 +${bonus} 💰`);
      }
    }, 1000);
  };

  const handleVolumeChange = (valPct: number) => {
    const v = Math.max(0, Math.min(1, valPct / 100));
    setVolume(v);
    engineRef.current?.setVolume(v);
    try {
      localStorage.setItem('ws_volume', String(v));
    } catch {
      // ignore
    }
  };

  const handleResetBindings = () => {
    const reset = { ...DEFAULT_BINDINGS };
    setBindings(reset);
    setPendingBind(null);
    engineRef.current?.setBindings(reset);
    try {
      localStorage.setItem('ws_bindings', JSON.stringify(reset));
    } catch {
      // ignore
    }
    showToast('Клавиши сброшены');
  };

  const inBattle = ready && hud.state !== 'menu';
  const armorSteps = Math.floor(hud.armor / 50);
  const maxHpSteps = Math.floor((hud.maxHealth - 100) / 20);

  const armoryWeapons =
    armoryCat === 'all' ? WEAPON_CONFIGS : WEAPON_CONFIGS.filter((w) => w.category === armoryCat);
  const selectedWeapon = WEAPON_CONFIGS.find((w) => w.key === previewWeaponKey) || WEAPON_CONFIGS[0];
  const startWeaponCfg = WEAPON_CONFIGS.find((w) => w.key === startWeaponKey) || WEAPON_CONFIGS[0];

  const cyclePreviewWeapon = (dir: -1 | 1, allWeapons = false) => {
    const list = allWeapons || armoryWeapons.length === 0 ? WEAPON_CONFIGS : armoryWeapons;
    const idx = Math.max(0, list.findIndex((w) => w.key === selectedWeapon.key));
    const next = list[(idx + dir + list.length) % list.length];
    setPreviewWeaponKey(next.key);
  };

  const previewCanvasHandlers = {
    onMouseDown: (e: React.MouseEvent<HTMLCanvasElement>) => {
      pvDragRef.current = { active: true, lastX: e.clientX };
      engineRef.current?.setPreviewDragging(true, 0);
    },
    onMouseMove: (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!pvDragRef.current.active) return;
      const dx = e.clientX - pvDragRef.current.lastX;
      pvDragRef.current.lastX = e.clientX;
      engineRef.current?.setPreviewDragging(true, dx);
    },
    onMouseUp: () => {
      pvDragRef.current.active = false;
      engineRef.current?.setPreviewDragging(false, 0);
    },
    onMouseLeave: () => {
      pvDragRef.current.active = false;
      engineRef.current?.setPreviewDragging(false, 0);
    },
    onTouchStart: (e: React.TouchEvent<HTMLCanvasElement>) => {
      const t = e.touches[0];
      if (!t) return;
      pvDragRef.current = { active: true, lastX: t.clientX };
      engineRef.current?.setPreviewDragging(true, 0);
    },
    onTouchMove: (e: React.TouchEvent<HTMLCanvasElement>) => {
      const t = e.touches[0];
      if (!t || !pvDragRef.current.active) return;
      const dx = t.clientX - pvDragRef.current.lastX;
      pvDragRef.current.lastX = t.clientX;
      engineRef.current?.setPreviewDragging(true, dx);
    },
    onTouchEnd: () => {
      pvDragRef.current.active = false;
      engineRef.current?.setPreviewDragging(false, 0);
    },
  };

  const renderArmoryShowcase = (mode: 'menu' | 'battle') => {
    const w = selectedWeapon;
    const lockedInMenu = mode === 'menu' && !!w.purchaseId && !purchases[w.purchaseId];
    const dmgPct = Math.min(100, Math.round(((w.dmg * w.pellets) / 165) * 100));
    const rpmPct = Math.min(100, Math.round((w.rpm / 1000) * 100));
    const accPct = Math.min(100, Math.max(18, Math.round((1 - w.spread / 0.06) * 100)));
    const magPct = Math.min(100, Math.round((w.mag / 100) * 100));
    const catLabel = ARMORY_CATEGORIES.find((c) => c.id === w.category)?.label || '';

    return (
      <div className="flex flex-col gap-3">
        {/* Category Filter Strip */}
        <div className="flex flex-wrap gap-1.5 pb-2 border-b border-[#ffb440]/20">
          {ARMORY_CATEGORIES.map((cat) => {
            const active = armoryCat === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setArmoryCat(cat.id);
                  const first = cat.id === 'all' ? WEAPON_CONFIGS[0] : WEAPON_CONFIGS.find((x) => x.category === cat.id);
                  if (first && cat.id !== 'all' && w.category !== cat.id) setPreviewWeaponKey(first.key);
                }}
                className={`px-3 py-1.5 text-[11px] font-bold tracking-[1.5px] rounded border cursor-pointer transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#ffb340] text-[#0b0f14] border-[#ffb340]'
                    : 'bg-[#141c26]/90 text-[#9fb0c0] border-white/10 hover:text-white hover:border-[#ffb440]/40'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[245px_1fr] gap-4 items-stretch">
          {/* Left Weapon List */}
          <div className="max-h-[340px] overflow-y-auto pr-1 flex flex-col gap-1.5">
            {armoryWeapons.map((item) => {
              const isSelected = item.key === w.key;
              const isLocked = mode === 'menu' && !!item.purchaseId && !purchases[item.purchaseId];
              const isEquipped = mode === 'menu' ? startWeaponKey === item.key : hud.weaponKey === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setPreviewWeaponKey(item.key)}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded border text-left cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#1e2c3c] border-[#ffb340] text-white'
                      : 'bg-[#121922]/85 border-white/10 text-[#b7c4d1] hover:border-[#ffb440]/40 hover:text-white'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-display text-lg font-bold tracking-[1.5px] leading-tight truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-[#7c8a99] tabular-nums">
                      Урон {item.dmg * item.pellets} · {item.mag} патр.
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {isLocked ? (
                      <span className="text-[11px] font-bold text-[#ffd700] tabular-nums">🔒 {item.coinUnlock}</span>
                    ) : isEquipped ? (
                      <span className="text-[11px] font-bold text-[#50ff78]">
                        {mode === 'menu' ? '★ СТАРТ' : '✓ В РУКАХ'}
                      </span>
                    ) : (
                      <span className="text-[11px] text-[#7c8a99] tabular-nums">
                        {item.pellets > 1 ? `${item.dmg}×${item.pellets}` : `${item.rpm} RPM`}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right 3D Stage + Stats */}
          <div className="flex flex-col justify-between bg-[#0a1017] border border-white/10 rounded-md p-3.5">
            <div className="relative w-full h-[205px] rounded bg-[radial-gradient(ellipse_at_center,#1b2634_0%,#080c12_100%)] border border-white/10 overflow-hidden">
              <canvas
                id="pvc"
                ref={previewCanvasRef}
                {...previewCanvasHandlers}
                className="w-full h-full cursor-grab active:cursor-grabbing"
              />
              <button
                type="button"
                aria-label="Предыдущее оружие"
                onClick={() => cyclePreviewWeapon(-1)}
                className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded bg-black/55 border border-white/15 text-white hover:border-[#ffb340] hover:text-[#ffb340] cursor-pointer font-bold"
              >
                ‹
              </button>
              <button
                type="button"
                aria-label="Следующее оружие"
                onClick={() => cyclePreviewWeapon(1)}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded bg-black/55 border border-white/15 text-white hover:border-[#ffb340] hover:text-[#ffb340] cursor-pointer font-bold"
              >
                ›
              </button>
              <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[10px] tracking-[1.5px] text-[#7c8a99] pointer-events-none whitespace-nowrap">
                ПЕРЕТАЩИТЕ МЫШЬЮ ДЛЯ ВРАЩЕНИЯ 360°
              </div>
            </div>

            <div className="mt-3">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-display text-2xl font-bold tracking-[2px] text-[#ffb340]">{w.name}</h3>
                <span className="text-[11px] tracking-[1.5px] text-[#8fa1b3]">
                  {catLabel} · {w.zoom ? 'ОПТИКА ПКМ' : w.auto ? 'АВТО · ПКМ' : 'ОДИНОЧНЫЙ · ПКМ'}
                </span>
              </div>
              <p className="text-xs text-[#9fb0c0] mt-1 leading-snug">{w.desc}</p>

              {/* 4 Stat Bars */}
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-3 text-[11px]">
                {[
                  { label: 'Урон', val: w.pellets > 1 ? `${w.dmg}×${w.pellets}` : `${w.dmg}`, pct: dmgPct },
                  { label: 'Темп', val: `${w.rpm}`, pct: rpmPct },
                  { label: 'Точность', val: `${accPct}%`, pct: accPct },
                  { label: 'Магазин', val: `${w.mag}`, pct: magPct },
                ].map((st) => (
                  <div key={st.label}>
                    <div className="flex justify-between text-[#9fb0c0] mb-0.5">
                      <span>{st.label}</span>
                      <span className="text-white font-semibold tabular-nums">{st.val}</span>
                    </div>
                    <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                      <div className="h-full bg-[#ffb340]" style={{ width: `${st.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>

              {/* Action Button */}
              <div className="mt-3.5 flex items-center gap-2.5">
                {mode === 'menu' ? (
                  lockedInMenu ? (
                    <button
                      type="button"
                      disabled={coins < (w.coinUnlock || 0)}
                      onClick={() => handleBuyMenuShop(w.purchaseId!, w.coinUnlock || 0, w.name)}
                      className="flex-1 py-2.5 px-4 text-xs font-bold tracking-[2px] rounded bg-[#ffd700]/15 border border-[#ffd700]/60 text-[#ffd700] hover:bg-[#ffd700]/25 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                    >
                      🔓 РАЗБЛОКИРОВАТЬ ЗА {w.coinUnlock} 💰
                    </button>
                  ) : startWeaponKey === w.key ? (
                    <button
                      type="button"
                      disabled
                      className="flex-1 py-2.5 px-4 text-xs font-bold tracking-[2px] rounded bg-[#50ff78]/15 border border-[#50ff78]/50 text-[#66ff99] whitespace-nowrap"
                    >
                      ✓ ВЫБРАНО СТАРТОВЫМ ОРУЖИЕМ
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => selectStartWeapon(w.key)}
                      className="flex-1 py-2.5 px-4 text-xs font-bold tracking-[2px] rounded bg-[#ffb340] text-[#0b0f14] hover:bg-[#ffc460] cursor-pointer whitespace-nowrap"
                    >
                      ⚔ ВЫБРАТЬ СТАРТОВЫМ
                    </button>
                  )
                ) : hud.weaponKey === w.key ? (
                  hud.ammo < w.mag && hud.state === 'playing' ? (
                    <button
                      type="button"
                      disabled={hud.score < 100}
                      onClick={() => {
                        engineRef.current?.equipArmoryWeapon(w.key, true);
                        engineRef.current?.toggleArmory(false);
                      }}
                      className="flex-1 py-2.5 px-4 text-xs font-bold tracking-[2px] rounded bg-[#ffb340] text-[#0b0f14] hover:bg-[#ffc460] disabled:opacity-45 cursor-pointer whitespace-nowrap"
                    >
                      🔄 ПОПОЛНИТЬ МАГАЗИН ($100)
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => engineRef.current?.toggleArmory(false)}
                      className="flex-1 py-2.5 px-4 text-xs font-bold tracking-[2px] rounded bg-[#50ff78]/15 border border-[#50ff78]/50 text-[#66ff99] cursor-pointer whitespace-nowrap"
                    >
                      ✓ В РУКАХ — ВЕРНУТЬСЯ В БОЙ
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      engineRef.current?.equipArmoryWeapon(w.key, false);
                      engineRef.current?.toggleArmory(false);
                    }}
                    className="flex-1 py-2.5 px-4 text-xs font-bold tracking-[2px] rounded bg-[#ffb340] text-[#0b0f14] hover:bg-[#ffc460] cursor-pointer whitespace-nowrap"
                  >
                    🔫 ВЗЯТЬ В БОЙ
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const intermissionItems = [
    { key: 1, name: 'Аптечка +50 HP', lvl: '', cost: 150, maxed: false },
    { key: 2, name: 'Патроны', lvl: '', cost: 100, maxed: false },
    { key: 3, name: 'Скорость +8%', lvl: ` [${hud.upgradesSpeed}/3]`, cost: 250, maxed: hud.upgradesSpeed >= 3 },
    { key: 4, name: 'Урон +12%', lvl: ` [${hud.upgradesDamage}/3]`, cost: 300, maxed: hud.upgradesDamage >= 3 },
    { key: 5, name: 'Броня +50', lvl: ` [${hud.armor}/200]`, cost: 200, maxed: armorSteps >= 4 },
    { key: 6, name: 'Макс. HP +20', lvl: ` [${hud.maxHealth}/200]`, cost: 400, maxed: maxHpSteps >= 5 },
  ];

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#05070a] select-none">
      {/* 3D WebGL Arena Viewport */}
      <div ref={viewportRef} className="absolute inset-0 w-full h-full" />

      {/* WebGL Context Lost Notice */}
      {contextLost && (
        <div className="fixed inset-0 z-[260] flex items-center justify-center bg-black/90 text-center px-6">
          <div className="max-w-md border border-[#ffb340]/50 bg-[#0d141d] p-6 rounded-md">
            <h2 className="text-xl font-bold tracking-[4px] text-[#ffb340] mb-2">КОНТЕКСТ WEBGL ПОТЕРЯН</h2>
            <p className="text-sm text-[#9fb0c0]">Восстановление графического рендера... Пожалуйста, подождите.</p>
          </div>
        </div>
      )}

      {/* Loading Screen */}
      {!ready && (
        <div className="fixed inset-0 z-[250] flex items-center justify-center bg-[#06090e] px-4">
          <div className="w-full max-w-md border border-[#ffb340]/40 bg-[#0d141d] rounded-md p-6 text-center shadow-[0_0_50px_rgba(0,0,0,0.85)]">
            <h1 className="text-3xl font-bold tracking-[8px] text-[#ffb340] drop-shadow-[0_0_20px_rgba(255,150,0,0.5)]">
              WAVE SHOOTER
            </h1>
            <div className="text-xs tracking-[5px] text-[#7c8a99] mt-1 mb-6">TACTICAL ARENA</div>
            {loadError ? (
              <div className="space-y-3">
                <div className="text-sm text-[#ff8888] bg-[#2a0f12] border border-[#ff4444]/40 rounded p-3">
                  {loadError}
                </div>
                <button
                  type="button"
                  onClick={() => setRetryNonce((n) => n + 1)}
                  className="px-5 py-2.5 bg-[#ffb340] hover:bg-[#ffc466] text-[#0b1016] font-bold tracking-[2px] text-xs uppercase rounded cursor-pointer transition-colors"
                >
                  Повторить загрузку
                </button>
              </div>
            ) : (
              <>
                <div className="w-full h-2.5 bg-[#15202c] border border-white/15 rounded overflow-hidden mb-2.5">
                  <div
                    className="h-full bg-gradient-to-r from-[#e8931a] to-[#ffd76e] transition-[width] duration-200"
                    style={{ width: `${loadPct}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs text-[#9fb0c0] tracking-wider">
                  <span>{loadLabel}</span>
                  <span className="font-bold text-[#ffb340] tabular-nums">{loadPct}%</span>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Battle HUD (#hud) */}
      <div
        id="hud"
        className={`fixed inset-0 pointer-events-none z-10 ${inBattle ? 'block' : 'hidden'}`}
      >
        {/* Crosshair (Static Shooter Strike cross + center dot; hides outer bars during 3D ADS) */}
        {!hud.isScoped && hud.state !== 'dead' && !hud.paused && !hud.armoryOpen && (
          <div className="ws-crosshair">
            {!hud.isAds && (
              <>
                <div className="ws-ch ws-ch-t" />
                <div className="ws-ch ws-ch-b" />
                <div className="ws-ch ws-ch-l" />
                <div className="ws-ch ws-ch-r" />
              </>
            )}
            <div className={`ws-ch-dot ${hud.isAds ? '!opacity-45' : ''}`} />
          </div>
        )}

        {/* Sniper Scope Overlay */}
        {hud.isScoped && (
          <div className="absolute inset-0 pointer-events-none z-[5]">
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at center,rgba(0,0,0,0) 0%,rgba(0,0,0,0) 36vmin,rgba(0,0,0,0.15) 37vmin,rgba(0,0,0,0.75) 38.5vmin,rgba(0,0,0,0.97) 39.5vmin,#000 40vmin,#000 100%)',
              }}
            />
            <div
              className="absolute left-1/2 top-1/2 w-[80vmin] h-[80vmin] -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none z-[1]"
              style={{
                boxShadow:
                  'inset 0 0 60px 12px rgba(0,0,0,0.55),inset 0 0 0 2px rgba(15,15,15,0.95),inset 0 0 0 6px rgba(0,0,0,0.85),inset 0 0 0 8px rgba(8,8,8,0.6)',
              }}
            />
            <div className="absolute left-1/2 top-1/2 w-[78vmin] h-[78vmin] -translate-x-1/2 -translate-y-1/2 pointer-events-none z-[2]">
              <svg viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid meet" className="w-full h-full block">
                <line x1="-46" y1="0" x2="-38" y2="0" stroke="#0a0a0a" strokeWidth="1.8" strokeLinecap="round" />
                <line x1="38" y1="0" x2="46" y2="0" stroke="#0a0a0a" strokeWidth="1.8" strokeLinecap="round" />
                <line x1="0" y1="-46" x2="0" y2="-38" stroke="#0a0a0a" strokeWidth="1.8" strokeLinecap="round" />
                <line x1="0" y1="38" x2="0" y2="46" stroke="#0a0a0a" strokeWidth="1.8" strokeLinecap="round" />
                <line x1="-38" y1="0" x2="-2.5" y2="0" stroke="#0a0a0a" strokeWidth="0.9" />
                <line x1="2.5" y1="0" x2="38" y2="0" stroke="#0a0a0a" strokeWidth="0.9" />
                <line x1="0" y1="-38" x2="0" y2="-2.5" stroke="#0a0a0a" strokeWidth="0.9" />
                <line x1="0" y1="2.5" x2="0" y2="38" stroke="#0a0a0a" strokeWidth="0.9" />
                <circle cx="0" cy="0" r="0.55" fill="#0a0a0a" />
                <circle cx="0" cy="-8" r="0.85" fill="#0a0a0a" />
                <circle cx="0" cy="-16" r="0.85" fill="#0a0a0a" />
                <circle cx="0" cy="-24" r="0.85" fill="#0a0a0a" />
                <circle cx="0" cy="-32" r="0.85" fill="#0a0a0a" />
                <circle cx="0" cy="8" r="0.85" fill="#0a0a0a" />
                <circle cx="0" cy="16" r="0.85" fill="#0a0a0a" />
                <circle cx="0" cy="24" r="0.85" fill="#0a0a0a" />
                <circle cx="0" cy="32" r="0.85" fill="#0a0a0a" />
                <circle cx="-8" cy="0" r="0.85" fill="#0a0a0a" />
                <circle cx="-16" cy="0" r="0.85" fill="#0a0a0a" />
                <circle cx="-24" cy="0" r="0.85" fill="#0a0a0a" />
                <circle cx="-32" cy="0" r="0.85" fill="#0a0a0a" />
                <circle cx="8" cy="0" r="0.85" fill="#0a0a0a" />
                <circle cx="16" cy="0" r="0.85" fill="#0a0a0a" />
                <circle cx="24" cy="0" r="0.85" fill="#0a0a0a" />
                <circle cx="32" cy="0" r="0.85" fill="#0a0a0a" />
                <text x="2.5" y="-29" fontSize="3" fill="#1a1a1a" fontFamily="monospace" fontWeight="bold">
                  2
                </text>
                <text x="2.5" y="-21" fontSize="3" fill="#1a1a1a" fontFamily="monospace" fontWeight="bold">
                  4
                </text>
                <text x="2.5" y="-13" fontSize="3" fill="#1a1a1a" fontFamily="monospace" fontWeight="bold">
                  6
                </text>
                <text x="2.5" y="-5" fontSize="3" fill="#1a1a1a" fontFamily="monospace" fontWeight="bold">
                  8
                </text>
              </svg>
            </div>
          </div>
        )}

        {/* Hitmarker (Cryzen style: white hit, red kill, gold headshot ring) */}
        {hitMarker && (
          <div
            key={hitMarker.key}
            className="ws-hitmarker-anim absolute left-1/2 top-1/2 pointer-events-none flex items-center justify-center"
          >
            {hitMarker.headshot && (
              <span className="absolute w-9 h-9 rounded-full border-2 border-[#ffd700] shadow-[0_0_12px_rgba(255,215,0,0.9)]" />
            )}
            <span
              className={`font-bold leading-none select-none ${
                hitMarker.headshot
                  ? 'text-[30px] text-[#ffd700] drop-shadow-[0_0_10px_rgba(255,215,0,0.95)]'
                  : hitMarker.kill
                    ? 'text-[28px] text-[#ff3b3b] drop-shadow-[0_0_8px_rgba(255,40,40,0.9)]'
                    : 'text-[24px] text-white drop-shadow-[0_0_6px_#000]'
              }`}
            >
              ✕
            </span>
            {hitMarker.headshot && (
              <span className="absolute top-6 text-[10px] font-bold tracking-[2px] text-[#ffd700] drop-shadow-[0_1px_4px_#000] whitespace-nowrap">
                ХЭДШОТ
              </span>
            )}
          </div>
        )}

        {/* Top Left: HP, Armor & Medkits (Shooter Strike layout) */}
        <div className="absolute top-4 left-5">
          <div className="flex items-baseline gap-2.5">
            <div
              className={`text-[40px] font-bold leading-none tabular-nums ${
                hud.hp <= 25
                  ? 'text-[#ff4040]'
                  : hud.regen
                    ? 'text-[#66ff99] drop-shadow-[0_0_14px_rgba(100,255,150,0.7)]'
                    : 'text-white'
              } drop-shadow-[0_3px_8px_#000]`}
            >
              {hud.hp}
            </div>
            <span className="text-[11px] font-bold tracking-[2px] text-[#9fb0c0] drop-shadow-[0_2px_4px_#000]">
              HP
            </span>
          </div>
          <div className="mt-1.5 w-[196px] h-[9px] bg-black/55 border border-white/25">
            <div
              className="h-full transition-[width] duration-150"
              style={{
                width: `${Math.max(0, Math.min(100, (hud.hp / hud.maxHealth) * 100))}%`,
                background:
                  hud.hp <= 25
                    ? 'linear-gradient(90deg,#ff5555,#cc2222)'
                    : 'linear-gradient(90deg,#4dff88,#22cc55)',
              }}
            />
          </div>
          <div className="mt-[3px] w-[196px] h-1.5 bg-black/55 border border-[#78b4ff]/40">
            <div
              className="h-full transition-[width] duration-150 bg-gradient-to-r from-[#66b3ff] to-[#3388dd]"
              style={{ width: `${Math.max(0, Math.min(100, (hud.armor / hud.maxArmor) * 100))}%` }}
            />
          </div>
          <div className="mt-2 text-xs tracking-[1.5px] text-[#ffaaaa] drop-shadow-[0_2px_6px_#000] font-bold flex items-center gap-1.5">
            <span>💊 Аптечки:</span>
            <span className="inline-flex gap-[3px]">
              {Array.from({ length: hud.maxMedkits }).map((_, idx) => {
                const full = idx < hud.medkits;
                return (
                  <span
                    key={idx}
                    className={`w-4 h-4 rounded-[3px] flex items-center justify-center text-[11px] border ${
                      full
                        ? 'bg-gradient-to-b from-[#ff4444] to-[#aa1111] text-white border-[#ff8888] shadow-[0_0_8px_rgba(255,80,80,0.6)]'
                        : 'bg-[#501414]/60 border-[#ff6464]/50 text-[#ff7777]'
                    }`}
                  >
                    +
                  </span>
                );
              })}
            </span>
            <span className="text-[#88ccff] text-[11px] ml-1 opacity-80">({formatKey(bindings.heal)})</span>
          </div>
        </div>

        {/* Top Center: Shooter Strike Team & Wave Scoreboard */}
        <div className="absolute top-3.5 left-1/2 -translate-x-1/2 flex flex-col items-center">
          <div className="flex items-center gap-2.5 bg-[#0a1018]/85 border border-[#ffb440]/35 rounded-sm px-3.5 py-1.5 shadow-[0_4px_18px_rgba(0,0,0,0.55)]">
            <div className="flex items-center gap-2 text-xs tracking-[1.5px] text-[#e8e8e8] pr-2.5 border-r border-white/15">
              <span className="w-1.5 h-3.5 rounded-[1px] bg-[#38d0ff] shadow-[0_0_8px_rgba(56,208,255,0.75)]" />
              <span className="text-[#9fb0c0] hidden sm:inline">АВАНГАРД</span>
              <span className="text-white font-bold tabular-nums">
                {hud.alliesAlive}/{hud.alliesTotal}
              </span>
            </div>
            <div className="text-center px-1.5">
              <div className="text-[#ffb340] text-lg leading-none tracking-[3px] font-bold drop-shadow-[0_2px_6px_#000]">
                ВОЛНА {hud.wave || 1}
              </div>
              <div className="text-[#e8e8e8] text-[11px] tracking-[2px] opacity-85 tabular-nums mt-0.5">
                {hud.state === 'intermission' ? `ПЕРЕРЫВ: ${hud.intermissionLeft}с · ` : ''}ОЧКИ: {hud.score}
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs tracking-[1.5px] text-[#e8e8e8] pl-2.5 border-l border-white/15">
              <span className="text-white font-bold tabular-nums">
                {hud.enemiesAlive}/{hud.enemiesTotal}
              </span>
              <span className="text-[#9fb0c0] hidden sm:inline">СИНДИКАТ</span>
              <span className="w-1.5 h-3.5 rounded-[1px] bg-[#ff4824] shadow-[0_0_8px_rgba(255,72,36,0.75)]" />
            </div>
          </div>
          {hud.killStreak >= 2 && (
            <div className="mt-1.5 px-2.5 py-0.5 bg-black/65 border border-[#ffb340]/60 rounded text-[#ffd700] text-[11px] font-bold tracking-[2px] tabular-nums shadow-[0_2px_10px_rgba(0,0,0,0.6)]">
              СЕРИЯ ×{hud.killStreak}
            </div>
          )}
        </div>

        {/* Boss HP Bar */}
        {hud.bossHpPct !== null && (
          <div className="absolute top-[94px] left-1/2 -translate-x-1/2 w-[min(560px,70vw)] h-5 bg-black/60 border-2 border-[#ff5050]/60">
            <div
              className="h-full bg-gradient-to-r from-[#ff3333] to-[#ff8800] transition-[width] duration-120"
              style={{ width: `${hud.bossHpPct}%` }}
            />
            <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-[11px] tracking-[4px] text-white drop-shadow-[0_1px_3px_#000]">
              БОСС
            </span>
          </div>
        )}

        {/* Top Right: Coins & Level/XP */}
        <div className="absolute top-4 right-5 text-right">
          <div className="text-[#ffd700] text-lg tracking-[2px] font-bold drop-shadow-[0_2px_6px_#000] tabular-nums">
            💰 {hud.coins}
          </div>
          <div className="mt-0.5 text-[#88ff88] text-[13px] tracking-[2px] drop-shadow-[0_2px_6px_#000] tabular-nums">
            УР. {hud.level} | XP {hud.xp}
          </div>
        </div>

        {/* Killfeed (below Top-Right Coins/XP) */}
        <div className="absolute top-[74px] right-5 text-right flex flex-col items-end">
          {killFeed.map((kf) => (
            <div
              key={kf.id}
              className="ws-kf text-white text-[13px] bg-black/45 px-[9px] py-[3px] mb-[3px] border-r-[3px]"
              style={{ borderRightColor: kf.color }}
            >
              {kf.text}
            </div>
          ))}
        </div>

        {/* Bottom Left: Radar Canvas */}
        <canvas
          ref={radarRef}
          width={160}
          height={160}
          className="absolute bottom-5 left-5 w-[156px] h-[156px] rounded-full border-2 border-[#78c878]/35 shadow-[0_0_18px_rgba(0,0,0,0.7),inset_0_0_22px_rgba(0,0,0,0.6)]"
        />

        {/* Bottom Right: Grenade HUD, Ammo, Weapon Name & Hints */}
        <div className="absolute bottom-5 right-6 text-right flex flex-col items-end">
          <div
            className="mb-2.5 text-right bg-black/50 px-3 py-1.5 rounded border-r-[3px]"
            style={{ borderRightColor: hud.grenadeColor }}
          >
            <div className="flex items-center justify-end gap-2">
              <span className="text-xs tracking-[2px] font-bold" style={{ color: hud.grenadeColor }}>
                {hud.grenadeName}
              </span>
              <span className="text-white text-base font-bold tabular-nums">×{hud.grenadeCount}</span>
            </div>
            <div className="text-[#9fb0c0] text-[10px] tracking-[1px] mt-0.5">
              {formatKey(bindings.grenadeCycle)} — сменить | {formatKey(bindings.grenadeThrow)} — бросить
            </div>
          </div>
          <div
            className={`text-[40px] font-bold leading-none tabular-nums drop-shadow-[0_3px_8px_#000] ${
              hud.reloading ? 'text-[#ffb340] text-[24px] py-1.5' : 'text-white'
            }`}
          >
            {hud.reloading ? (
              'ПЕРЕЗАРЯДКА'
            ) : hud.mag === 0 ? (
              <span className="text-[34px] text-[#ffd480]">∞</span>
            ) : (
              <>
                {hud.ammo}
                <span className="text-[20px] text-[#aaaaaa]">/∞</span>
              </>
            )}
          </div>
          <div className="mt-1 text-[#ffb340] text-[15px] font-bold tracking-[3px] drop-shadow-[0_2px_6px_#000]">
            {hud.weaponName}
          </div>
          <div className="mt-1 text-[11px] tracking-[1.5px] text-[#9fb0c0] drop-shadow-[0_2px_4px_#000]">
            [{formatKey(bindings.inspect)}] Осмотр · [Q] Смена · [B] Оружейная
          </div>
        </div>

        {/* Vignette (hurt) & Flashbang overlay */}
        <div
          className="absolute inset-0 transition-opacity duration-200 pointer-events-none"
          style={{
            opacity: hud.hurtOpacity,
            background: 'radial-gradient(ellipse at center,rgba(255,0,0,0) 35%,rgba(255,0,0,0.75) 100%)',
          }}
        />
        <div
          className="absolute inset-0 bg-white pointer-events-none transition-opacity duration-100"
          style={{ opacity: hud.flashOpacity }}
        />

        {/* Killstreak / Multi-Kill Alert */}
        {streakAlert && (
          <div
            key={streakAlert.key}
            className="ws-streak-anim absolute left-1/2 top-[24%] text-center pointer-events-none whitespace-nowrap"
          >
            <div
              className="font-display text-[36px] font-extrabold tracking-[5px] uppercase"
              style={{
                color: streakAlert.color,
                textShadow: '0 3px 16px rgba(0,0,0,0.95), 0 0 26px rgba(255,180,64,0.45)',
              }}
            >
              {streakAlert.title}
            </div>
            {streakAlert.sub && (
              <div className="text-xs font-bold tracking-[3px] text-white/95 uppercase drop-shadow-[0_2px_6px_#000] mt-0.5">
                {streakAlert.sub}
              </div>
            )}
          </div>
        )}

        {/* Center Wave / Boss / Death Banner */}
        <div
          className="absolute left-1/2 top-[38%] -translate-x-1/2 -translate-y-1/2 text-[52px] font-bold tracking-[8px] whitespace-nowrap pointer-events-none transition-opacity duration-500"
          style={{
            color: banner.color,
            opacity: banner.visible ? 1 : 0,
            textShadow: '0 4px 20px #000,0 0 40px rgba(255,150,0,0.5)',
          }}
        >
          {banner.text}
        </div>

        {/* Stance / Interact / Ladder Hints */}
        {hud.stanceText && (
          <div className="absolute left-1/2 bottom-[26px] -translate-x-1/2 text-xs tracking-[4px] text-[#ffb340] opacity-90 drop-shadow-[0_2px_6px_#000]">
            {hud.stanceText}
          </div>
        )}
        {hud.interactHint && (
          <div className="absolute left-1/2 top-[68%] -translate-x-1/2 text-sm text-[#ffb340] bg-black/60 px-3 py-1 rounded tracking-[2px] border border-[#ffb440]/40">
            {hud.interactHint}
          </div>
        )}
        {hud.ladderHint && (
          <div className="absolute left-1/2 top-[74%] -translate-x-1/2 text-[13px] text-[#88ccff] bg-black/70 px-3.5 py-1 rounded tracking-[2px] border border-[#78c8ff]/50">
            {formatKey(bindings.forward)} — взобраться | {formatKey(bindings.backward)} — спуститься |{' '}
            {formatKey(bindings.jump)} — спрыгнуть
          </div>
        )}

        {/* Intermission Shop (#shop) */}
        {hud.state === 'intermission' && !hud.paused && !hud.armoryOpen && (
          <div className="pointer-events-auto absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center bg-[#080e14]/95 border-2 border-[#ffb440]/50 rounded-md px-8 py-[22px] min-w-[460px] shadow-[0_0_40px_rgba(0,0,0,0.85),inset_0_0_30px_rgba(255,180,64,0.05)]">
            <h2 className="text-[#ffb340] text-xl tracking-[6px] mb-1.5 font-bold">МАГАЗИН</h2>
            <div className="text-white/70 text-[13px] tracking-[3px] mb-2">
              До следующей волны: {hud.intermissionLeft}
            </div>
            <div className="text-[#4dff88] text-[15px] tracking-[3px] mb-3.5 font-bold tabular-nums">
              $ {hud.score}
            </div>
            {intermissionItems.map((it, idx) => {
              const canAfford = !it.maxed && hud.score >= it.cost;
              return (
                <button
                  key={it.key}
                  type="button"
                  onClick={() => engineRef.current?.buyIntermissionItem(idx)}
                  className={`flex items-center gap-3.5 w-full px-3 py-2 mb-1.5 bg-[#1e2834]/75 rounded text-left text-sm tracking-[1px] cursor-pointer transition-colors border ${
                    it.maxed
                      ? 'opacity-35 border-[#ffb440]/20'
                      : canAfford
                        ? 'border-[#ffb440]/55 hover:bg-[#2a3849]'
                        : 'opacity-45 border-[#ffb440]/20'
                  }`}
                >
                  <span className="inline-block min-w-[26px] text-center bg-[#ffb440]/20 text-[#ffb340] font-bold px-1.5 py-0.5 rounded">
                    {it.key}
                  </span>
                  <span className="flex-1 text-[#e8e8e8]">
                    {it.name}
                    {it.lvl && <span className="text-[11px] text-[#7c8a99] ml-1.5">{it.lvl}</span>}
                  </span>
                  <span className="text-[#ffb340] font-bold tabular-nums">${it.cost}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => engineRef.current?.toggleArmory(true)}
              className="mt-2.5 w-full py-2 px-4 text-xs font-bold tracking-[2px] text-[#ffb340] bg-[#1e2834] border border-[#ffb440]/45 rounded cursor-pointer hover:bg-[#ffb440]/15 whitespace-nowrap"
            >
              🔫 ОТКРЫТЬ 3D-ОРУЖЕЙНУЮ (B)
            </button>
            <div className="text-[11px] text-[#7c8a99] tracking-[2px] mt-2">
              Клавиши 1–6 или клик по предмету
            </div>
          </div>
        )}
      </div>

      {/* In-Match 3D Weapon Armory Modal (B key) */}
      {inBattle && hud.armoryOpen && hud.state !== 'dead' && (
        <div
          className="fixed inset-0 z-[115] flex items-center justify-center px-4 py-6"
          style={{ background: 'radial-gradient(ellipse at center,rgba(10,16,24,0.90) 0%,rgba(4,7,11,0.95) 100%)' }}
        >
          <div className="w-full max-w-[860px] bg-[#0d141d] border-2 border-[#ffb440]/45 rounded-md px-6 py-5 shadow-[0_0_50px_rgba(0,0,0,0.85)]">
            <div className="flex items-center justify-between gap-4 pb-3 mb-3 border-b border-[#ffb440]/20">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-[3px] text-[#ffb340]">3D-ОРУЖЕЙНАЯ</h2>
                <div className="text-xs text-[#8fa1b3] tabular-nums">
                  Волна {hud.wave || 1} · Очки ${hud.score} · В руках: {hud.weaponName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => engineRef.current?.toggleArmory(false)}
                className="px-4 py-2 text-xs font-bold tracking-[2px] text-[#cfd8e0] bg-[#1a2430] border border-white/15 rounded hover:border-[#ffb340] hover:text-white cursor-pointer whitespace-nowrap"
              >
                ✕ ЗАКРЫТЬ [B / ESC]
              </button>
            </div>
            {renderArmoryShowcase('battle')}
          </div>
        </div>
      )}

      {/* Pause Overlay (#pause) — solid radial gradient, NO backdrop-filter over WebGL */}
      {inBattle && hud.paused && !hud.armoryOpen && hud.state !== 'dead' && (
        <div
          className="fixed inset-0 z-[120] flex flex-col items-center justify-center text-[#ddd]"
          style={{
            background:
              'radial-gradient(ellipse at center,rgba(10,16,24,0.92) 0%,rgba(2,4,8,0.96) 100%)',
          }}
        >
          <h1 className="text-[48px] tracking-[14px] text-[#ffb340] font-bold drop-shadow-[0_0_30px_rgba(255,150,0,0.6)] mb-2">
            ПАУЗА
          </h1>
          <div className="text-[13px] tracking-[5px] text-[#7c8a99] mb-9">БОЙ ПРИОСТАНОВЛЕН</div>
          <button
            type="button"
            onClick={() => engineRef.current?.resumeGame()}
            className="my-2 px-12 py-3.5 min-w-[280px] text-base tracking-[3px] font-bold text-[#e8e8e8] cursor-pointer bg-[#1e2834]/95 border-2 border-[#ffb440]/35 rounded hover:scale-[1.04] hover:border-[#ffb340] hover:bg-[#ffb440]/15 transition-all"
          >
            ▶ ПРОДОЛЖИТЬ
          </button>
          <button
            type="button"
            onClick={startBattle}
            className="my-2 px-12 py-3.5 min-w-[280px] text-base tracking-[3px] font-bold text-[#e8e8e8] cursor-pointer bg-[#1e2834]/95 border-2 border-[#ffb440]/35 rounded hover:scale-[1.04] hover:border-[#ffb340] hover:bg-[#ffb440]/15 transition-all"
          >
            ⟲ НАЧАТЬ ЗАНОВО
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.goToMainMenu()}
            className="my-2 px-12 py-3.5 min-w-[280px] text-base tracking-[3px] font-bold text-[#e8e8e8] cursor-pointer bg-[#1e2834]/95 border-2 border-[#ff5050]/50 rounded hover:scale-[1.04] hover:border-[#ff4444] hover:bg-[#ff3c3c]/15 transition-all"
          >
            ⌂ ГЛАВНОЕ МЕНЮ
          </button>
        </div>
      )}

      {/* Game Over Overlay */}
      {showGameOver && hud.state === 'dead' && (
        <div
          className="fixed inset-0 z-[130] flex flex-col items-center justify-center px-4"
          style={{ background: 'radial-gradient(ellipse at center,#1b2430 0%,#05070a 100%)' }}
        >
          <h1 className="text-[52px] sm:text-[64px] tracking-[12px] text-[#ff3b3b] font-black text-center drop-shadow-[0_0_40px_rgba(255,0,0,0.9)]">
            ВЫ ПОГИБЛИ
          </h1>
          <div className="text-lg tracking-[4px] text-[#e8e8e8] mt-3.5 text-center tabular-nums">
            ВОЛНА {hud.wave} · ОЧКИ {hud.score} · 💰 {coins}
          </div>
          <div className="text-[15px] tracking-[3px] text-[#88ff88] mt-2 text-center">
            Уровень {hud.level} · XP {xp}
          </div>
          <button
            type="button"
            onClick={startBattle}
            className="mt-8 px-20 py-5 text-2xl tracking-[8px] font-bold text-[#0b0f14] cursor-pointer rounded-md border-0 shadow-[0_0_40px_rgba(255,150,0,0.7),0_6px_0_rgba(120,60,0,0.6)] hover:scale-[1.06] hover:-translate-y-0.5 transition-all"
            style={{ background: 'linear-gradient(180deg,#ffd76e,#e8931a)' }}
          >
            ЗАНОВО
          </button>
          <button
            type="button"
            onClick={() => {
              setShowGameOver(false);
              engineRef.current?.goToMainMenu();
            }}
            className="mt-5 px-8 py-2.5 text-xs tracking-[3px] font-bold text-[#9fb0c0] hover:text-white border border-white/20 rounded bg-[#141c26]/80 cursor-pointer"
          >
            ⌂ ГЛАВНОЕ МЕНЮ
          </button>
        </div>
      )}

      {/* Mobile FPS + Shooter Strike Menu Hub (#menu) */}
      {ready && hud.state === 'menu' && activeTab !== 'hands' && (
        <div
          onPointerDown={() => engineRef.current?.audio.init()}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-start sm:justify-center overflow-y-auto px-4 py-5 text-[#ddd]"
          style={{ background: 'radial-gradient(ellipse at top,#1b2634 0%,#06090e 78%)' }}
        >
          <div className="w-full max-w-[1040px] flex flex-col">
            {/* Compact Top Header Bar (Neon-Drive Launcher + Mobile FPS Clarity) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#ffb440]/20">
              <div>
                <h1 className="font-display text-[38px] sm:text-[46px] tracking-[8px] sm:tracking-[10px] text-[#ffb340] font-bold drop-shadow-[0_0_24px_rgba(255,150,0,0.45)] leading-none">
                  WAVE SHOOTER
                </h1>
                <div className="text-[11px] tracking-[4px] text-[#8fa1b3] mt-1">
                  MOBILE FPS ARENA · УР. {hud.level} · XP {xp}
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="px-3.5 py-2 rounded bg-[#101822] border border-[#ffd700]/30 text-sm font-bold text-[#ffd700] tracking-[1px] tabular-nums whitespace-nowrap">
                  💰 {coins}
                </div>
                <button
                  type="button"
                  title={volume === 0 ? 'Включить звук' : 'Выключить звук'}
                  onClick={() => handleVolumeChange(volume === 0 ? 90 : 0)}
                  className="px-3 py-2 rounded bg-[#101822] border border-white/15 text-sm text-[#cfd8e0] hover:border-[#ffb340] hover:text-white cursor-pointer whitespace-nowrap"
                >
                  {volume === 0 ? '🔇' : '🔊'}
                </button>
              </div>
            </div>

            {/* 5 Single-Line Navigation Tabs */}
            <div className="flex gap-1.5 mt-4 overflow-x-auto pb-0">
              {(
                [
                  ['play', '🎮 ИГРАТЬ'],
                  ['shop', '🛒 МАГАЗИН'],
                  ['controls', '⌨ УПРАВЛЕНИЕ'],
                  ['saves', '💾 СОХРАНЕНИЯ'],
                  ['bonus', '🎁 БОНУСЫ'],
                  ['hands', '✋ ЛАБОРАТОРИЯ РУК'],
                ] as Array<[MenuTab, string]>
              ).map(([tab, label]) => {
                const active = activeTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    className={`px-4 sm:px-5 py-2.5 text-xs sm:text-sm tracking-[1.5px] font-bold rounded-t border-2 border-b-0 cursor-pointer transition-all whitespace-nowrap ${
                      active
                        ? 'text-[#ffb340] bg-[#141d28] border-[#ffb440]/60 shadow-[0_-4px_18px_rgba(255,150,0,0.12)]'
                        : 'text-[#8fa1b3] bg-[#0d141d]/90 border-white/10 hover:text-white hover:border-white/25'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Main Panel Surface */}
            <div className="w-full bg-[#0e151f]/95 border-2 border-[#ffb440]/35 rounded-b-md rounded-tr-md p-4 sm:p-6 shadow-[0_20px_50px_rgba(0,0,0,0.7)]">
              {activeTab === 'play' && (
                <div className="grid grid-cols-1 lg:grid-cols-[345px_1fr] gap-5 items-stretch">
                  {/* Left Column: Player Profile, Active Perks & Start Battle CTA */}
                  <div className="flex flex-col justify-between gap-4 bg-[#121a24] border border-white/10 rounded-md p-4">
                    <div>
                      <div className="text-[#ffb340] text-xs tracking-[3px] font-bold mb-3 pb-1.5 border-b border-[#ffb440]/20">
                        ПРОФИЛЬ БОЙЦА
                      </div>

                      <label className="block text-[11px] tracking-[1.5px] text-[#8fa1b3] mb-1.5">
                        НИКНЕЙМ (ДЛЯ СОХРАНЕНИЙ)
                      </label>
                      <input
                        type="text"
                        value={nickInput}
                        onChange={(e) => setNickInput(e.target.value)}
                        placeholder="Введи позывной..."
                        maxLength={16}
                        className="px-3.5 py-2.5 text-sm bg-[#0a1017] border border-[#78b4ff]/30 rounded text-white tracking-[1.5px] w-full outline-none focus:border-[#ffb340]"
                      />

                      <div className="mt-4 pt-3 border-t border-white/10 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[#8fa1b3]">Стартовое оружие</span>
                          <span className="font-bold text-[#ffb340]">{startWeaponCfg.name}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[#8fa1b3]">Купленные перки</span>
                          <span className="font-bold text-white tabular-nums">
                            {MENU_SHOP_ITEMS.filter((it) => purchases[it.id]).length} / {MENU_SHOP_ITEMS.length}
                          </span>
                        </div>
                      </div>

                      {MENU_SHOP_ITEMS.some((it) => purchases[it.id]) && (
                        <div className="mt-2.5 text-[11px] text-[#88ff88] leading-relaxed bg-[#14321e]/35 border border-[#50ff78]/25 rounded px-2.5 py-1.5">
                          Активно:{' '}
                          {MENU_SHOP_ITEMS.filter((it) => purchases[it.id])
                            .map((it) => it.title)
                            .join(' · ')}
                        </div>
                      )}

                      <div className="mt-3 text-[11px] text-[#7c8a99] leading-relaxed">
                        WASD — движение · ЛКМ — огонь · ПКМ — прицел · Q — смена · B — 3D-оружейная · G — граната
                      </div>
                    </div>

                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={startBattle}
                        className="w-full py-4 px-6 text-xl tracking-[4px] font-bold text-[#0b0f14] rounded cursor-pointer shadow-[0_0_26px_rgba(255,150,0,0.45)] hover:scale-[1.02] hover:shadow-[0_0_38px_rgba(255,150,0,0.8)] transition-all whitespace-nowrap"
                        style={{ background: 'linear-gradient(180deg,#ffd166,#e8931a)' }}
                      >
                        ⚔ НАЧАТЬ БОЙ
                      </button>
                    </div>
                  </div>

                  {/* Right Column: Embedded Interactive 3D Weapon Shop (#pvc) */}
                  {(() => {
                    const w = selectedWeapon;
                    const locked = !!w.purchaseId && !purchases[w.purchaseId];
                    const dmgPct = Math.min(100, Math.round(((w.dmg * w.pellets) / 165) * 100));
                    const rpmPct = Math.min(100, Math.round((w.rpm / 1000) * 100));
                    const accPct = Math.min(100, Math.max(18, Math.round((1 - w.spread / 0.06) * 100)));
                    const magPct = Math.min(100, Math.round((w.mag / 100) * 100));
                    const catLabel = ARMORY_CATEGORIES.find((c) => c.id === w.category)?.label || '';

                    return (
                      <div className="flex flex-col justify-between bg-[#0a1017] border border-white/10 rounded-md p-4">
                        <div className="flex items-center justify-between gap-2 mb-2.5">
                          <div className="min-w-0">
                            <div className="flex items-baseline gap-2.5">
                              <span className="font-display text-2xl font-bold tracking-[2px] text-[#ffb340] truncate">
                                {w.name}
                              </span>
                              <span className="text-[11px] tracking-[1.5px] text-[#8fa1b3] whitespace-nowrap">
                                {catLabel} · {w.zoom ? 'ОПТИКА ПКМ' : 'ПРИЦЕЛ ПКМ'}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setMenuArmoryOpen(true)}
                            className="px-3 py-1.5 text-[11px] font-bold tracking-[1.5px] bg-[#16212e] border border-[#ffb440]/45 rounded text-[#ffd76e] hover:border-[#ffb340] hover:text-white cursor-pointer whitespace-nowrap"
                          >
                            🔫 Все {WEAPON_CONFIGS.length} пушек ↗
                          </button>
                        </div>

                        {/* Interactive 360° 3D Stage */}
                        <div className="relative w-full h-[196px] rounded bg-[radial-gradient(ellipse_at_center,#1b2634_0%,#080c12_100%)] border border-white/10 overflow-hidden">
                          {!menuArmoryOpen && (
                            <canvas
                              id="pvc"
                              ref={previewCanvasRef}
                              {...previewCanvasHandlers}
                              className="w-full h-full cursor-grab active:cursor-grabbing"
                            />
                          )}
                          <button
                            type="button"
                            aria-label="Предыдущее оружие"
                            onClick={() => cyclePreviewWeapon(-1, true)}
                            className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded bg-black/60 border border-white/15 text-white hover:border-[#ffb340] hover:text-[#ffb340] cursor-pointer font-bold"
                          >
                            ‹
                          </button>
                          <button
                            type="button"
                            aria-label="Следующее оружие"
                            onClick={() => cyclePreviewWeapon(1, true)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded bg-black/60 border border-white/15 text-white hover:border-[#ffb340] hover:text-[#ffb340] cursor-pointer font-bold"
                          >
                            ›
                          </button>
                          <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[10px] tracking-[1.5px] text-[#7c8a99] pointer-events-none whitespace-nowrap">
                            ПЕРЕТАЩИТЕ ДЛЯ ВРАЩЕНИЯ 360°
                          </div>
                        </div>

                        <p className="text-xs text-[#9fb0c0] mt-2.5 leading-snug">{w.desc}</p>

                        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-2.5 text-[11px]">
                          {[
                            { label: 'Урон', val: w.pellets > 1 ? `${w.dmg}×${w.pellets}` : `${w.dmg}`, pct: dmgPct },
                            { label: 'Темп', val: `${w.rpm}`, pct: rpmPct },
                            { label: 'Точность', val: `${accPct}%`, pct: accPct },
                            { label: 'Магазин', val: `${w.mag}`, pct: magPct },
                          ].map((st) => (
                            <div key={st.label}>
                              <div className="flex justify-between text-[#9fb0c0] mb-0.5">
                                <span>{st.label}</span>
                                <span className="text-white font-semibold tabular-nums">{st.val}</span>
                              </div>
                              <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                                <div className="h-full bg-[#ffb340]" style={{ width: `${st.pct}%` }} />
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="mt-3 flex items-center gap-2.5">
                          {locked ? (
                            <button
                              type="button"
                              disabled={coins < (w.coinUnlock || 0)}
                              onClick={() => handleBuyMenuShop(w.purchaseId!, w.coinUnlock || 0, w.name)}
                              className="flex-1 py-2.5 px-4 text-xs font-bold tracking-[2px] rounded bg-[#ffd700]/15 border border-[#ffd700]/60 text-[#ffd700] hover:bg-[#ffd700]/25 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                            >
                              🔓 КУПИТЬ ЗА {w.coinUnlock} 💰
                            </button>
                          ) : startWeaponKey === w.key ? (
                            <button
                              type="button"
                              disabled
                              className="flex-1 py-2.5 px-4 text-xs font-bold tracking-[2px] rounded bg-[#50ff78]/15 border border-[#50ff78]/50 text-[#66ff99] whitespace-nowrap"
                            >
                              ✓ В СНАРЯЖЕНИИ (СТАРТ)
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => selectStartWeapon(w.key)}
                              className="flex-1 py-2.5 px-4 text-xs font-bold tracking-[2px] rounded bg-[#ffb340] text-[#0b0f14] hover:bg-[#ffc460] cursor-pointer whitespace-nowrap"
                            >
                              ⚔ ВЫБРАТЬ ДЛЯ БОЯ
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {activeTab === 'shop' && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2 border-b border-[#ffb440]/25">
                    <div className="text-[#ffb340] text-[15px] tracking-[3px] font-bold">
                      🛒 МАГАЗИН УЛУЧШЕНИЙ
                    </div>
                    <button
                      type="button"
                      onClick={() => setMenuArmoryOpen(true)}
                      className="px-3.5 py-1.5 text-xs font-bold tracking-[1.5px] bg-[#16212e] border border-[#ffb440]/45 rounded text-[#ffd76e] hover:border-[#ffb340] hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      🔫 3D-МАГАЗИН ОРУЖИЯ
                    </button>
                  </div>
                  <div className="text-[#7c8a99] text-xs leading-relaxed mb-3.5">
                    Покупай стартовые улучшения за <b className="text-[#ffd700]">монеты 💰</b>. Бонусы применяются к каждому бою.
                  </div>
                  <div className="max-h-[340px] overflow-y-auto pr-1">
                    {MENU_SHOP_ITEMS.map((item) => {
                      const owned = !!purchases[item.id];
                      const canAfford = coins >= item.price;
                      return (
                        <div
                          key={item.id}
                          className={`flex items-center gap-3.5 px-3.5 py-3 mb-2 rounded border text-sm tracking-[1px] ${
                            owned
                              ? 'border-[#50ff78]/50 bg-[#14321e]/50'
                              : 'border-[#ffd700]/25 bg-[#1e2834]/70'
                          }`}
                        >
                          <div className="text-2xl w-9 text-center">{item.icon}</div>
                          <div className="flex-1">
                            <div className="font-bold text-[#ffd700]">{item.title}</div>
                            <div className="text-[11px] text-[#7c8a99] mt-0.5">{item.desc}</div>
                          </div>
                          <div className="text-[#ffd700] font-bold text-[15px] min-w-[76px] text-right tabular-nums whitespace-nowrap">
                            {owned ? '✓ КУПЛЕНО' : `${item.price} 💰`}
                          </div>
                          <button
                            type="button"
                            disabled={owned || !canAfford}
                            onClick={() => handleBuyMenuShop(item.id, item.price, item.title)}
                            className="px-4 py-2 text-xs tracking-[2px] font-bold bg-[#ffd700]/15 border border-[#ffd700]/50 text-[#ffd700] rounded cursor-pointer hover:bg-[#ffd700]/30 hover:scale-[1.03] disabled:opacity-40 disabled:cursor-not-allowed disabled:transform-none transition-all whitespace-nowrap"
                          >
                            {owned ? 'ЕСТЬ' : 'КУПИТЬ'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeTab === 'controls' && (
                <div>
                  <div className="text-[#ffb340] text-[15px] tracking-[3px] font-bold mb-3 pb-1.5 border-b border-[#ffb440]/25">
                    ⌨ УПРАВЛЕНИЕ И ЗВУК
                  </div>
                  <div className="text-[#7c8a99] text-xs leading-relaxed mb-3.5">
                    Нажми на клавишу, чтобы переназначить. ESC — отмена.
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-[250px] overflow-y-auto pr-1">
                    {(Object.keys(ACTION_LABELS) as KeyAction[]).map((act) => {
                      const waiting = pendingBind === act;
                      return (
                        <div
                          key={act}
                          className="flex items-center gap-3 px-3 py-2 bg-[#141c26]/70 border border-[#78b4ff]/20 rounded hover:border-[#78b4ff]/50"
                        >
                          <div className="flex-1 text-[13px] tracking-[1px] text-[#cfd8e0]">{ACTION_LABELS[act]}</div>
                          <button
                            type="button"
                            onClick={() => setPendingBind(act)}
                            className={`px-3.5 py-1.5 text-[12px] font-bold tracking-[1.5px] rounded min-w-[110px] text-center cursor-pointer transition-all border whitespace-nowrap ${
                              waiting
                                ? 'ws-bind-wait text-white border-[#66bbff] bg-[#50a0ff]/25'
                                : 'text-[#ffb340] border-[#ffb440]/45 bg-[#ffb440]/10 hover:bg-[#ffb440]/25 hover:text-white'
                            }`}
                          >
                            {waiting ? 'Нажмите...' : formatKey(bindings[act])}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-4 mt-4 pt-3 border-t border-[#ffb440]/20">
                    <div className="flex items-center gap-3 flex-1 min-w-[240px]">
                      <span className="text-[#ffb340] text-xs tracking-[2px] font-bold whitespace-nowrap">
                        🔊 ГРОМКОСТЬ
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(volume * 100)}
                        onChange={(e) => handleVolumeChange(Number(e.target.value))}
                        className="ws-vol flex-1 max-w-[320px]"
                      />
                      <span className="text-[#ffd700] font-bold text-sm tracking-[1px] min-w-[46px] text-right tabular-nums">
                        {Math.round(volume * 100)}%
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleResetBindings}
                      className="px-4 py-2 text-xs tracking-[2px] font-bold text-[#e8e8e8] bg-[#1e2834]/90 border border-[#ffb440]/35 rounded cursor-pointer hover:border-[#ffb340] hover:bg-[#ffb440]/15 whitespace-nowrap"
                    >
                      ⟲ СБРОСИТЬ КЛАВИШИ
                    </button>
                  </div>
                </div>
              )}

              {activeTab === 'saves' && (
                <div>
                  <div className="text-[#ffb340] text-[15px] tracking-[3px] font-bold mb-3 pb-1.5 border-b border-[#ffb440]/25">
                    💾 СОХРАНЕНИЯ
                  </div>
                  <div className="text-[#7c8a99] text-xs leading-relaxed mb-3.5">
                    Сохранение привязано к никнейму и хранит монеты, XP, уровень, покупки и волну.
                  </div>
                  <div className="flex gap-2.5 flex-wrap items-center mb-3">
                    <input
                      type="text"
                      value={saveNickInput}
                      onChange={(e) => setSaveNickInput(e.target.value)}
                      placeholder="Никнейм"
                      maxLength={16}
                      className="px-4 py-2.5 text-sm bg-[#141c26]/90 border-2 border-[#78b4ff]/30 rounded text-white tracking-[2px] flex-1 min-w-[180px] outline-none focus:border-[#ffb340]"
                    />
                    <button
                      type="button"
                      onClick={handleSaveGame}
                      className="px-5 py-2.5 text-[13px] tracking-[2px] font-bold text-[#e8e8e8] bg-[#1e2834]/90 border-2 border-[#ffb440]/35 rounded cursor-pointer hover:border-[#ffb340] hover:bg-[#ffb440]/15 whitespace-nowrap"
                    >
                      💾 СОХРАНИТЬ
                    </button>
                  </div>
                  <div className="mt-3 max-h-[240px] overflow-y-auto">
                    {saves.length === 0 ? (
                      <div className="text-[#7c8a99] text-xs tracking-[1px] py-4 text-center">
                        Пока нет сохранений
                      </div>
                    ) : (
                      saves.map((s) => {
                        const d = new Date(s.savedAt);
                        const dstr = `${d.toLocaleDateString()} ${d.toLocaleTimeString()}`;
                        return (
                          <div
                            key={s.nickname}
                            className="bg-[#141e28]/85 border border-[#78b4ff]/25 px-3.5 py-2.5 mb-1.5 rounded text-xs tracking-[1px] text-[#cfd8e0] flex justify-between items-center gap-2.5"
                          >
                            <div className="flex-1">
                              <div>
                                <b className="text-[#ffb340] text-sm">{s.nickname}</b> · УР. {s.level || 1} · 💰{' '}
                                {s.coins || 0} · ВОЛНА {s.wave || 0}
                              </div>
                              <div className="text-[#7c8a99] text-[11px] mt-0.5">
                                {dstr} · XP {s.xp || 0}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleLoadGame(s.nickname)}
                              className="px-3 py-1.5 text-[11px] rounded cursor-pointer bg-[#3cb450]/15 border border-[#50ff78]/50 text-[#88ff88] hover:bg-[#3cb450]/30"
                            >
                              📂
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSave(s.nickname)}
                              className="px-3 py-1.5 text-[11px] rounded cursor-pointer bg-[#ff3c3c]/15 border border-[#ff5050]/50 text-[#ff8888] hover:bg-[#ff3c3c]/30"
                            >
                              🗑
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'bonus' && (
                <div>
                  <div className="text-[#ffb340] text-[15px] tracking-[3px] font-bold mb-3 pb-1.5 border-b border-[#ffb440]/25">
                    🎁 ЕЖЕДНЕВНЫЕ БОНУСЫ И НАГРАДЫ
                  </div>
                  <div className="text-[#7c8a99] text-xs leading-relaxed mb-4">
                    Забирай <b className="text-[#ffd700]">+100 💰</b> каждый день или удваивай баланс за короткий ролик.
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={handleDailyBonus}
                      className="py-4 px-5 text-[13px] tracking-[2px] font-bold text-[#ffd700] bg-[#1e2834]/90 border-2 border-[#ffd700]/50 rounded cursor-pointer hover:border-[#ffd700] hover:bg-[#ffd700]/15 whitespace-nowrap"
                    >
                      🎁 ЕЖЕДНЕВНЫЙ БОНУС +100 💰
                    </button>
                    <button
                      type="button"
                      onClick={handleAdBonus}
                      className="py-4 px-5 text-[13px] tracking-[2px] font-bold text-[#ffd700] bg-[#1e2834]/90 border-2 border-[#ffd700]/50 rounded cursor-pointer hover:border-[#ffd700] hover:bg-[#ffd700]/15 whitespace-nowrap"
                    >
                      📺 БОНУС ×2 (РЕКЛАМА)
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Hand & Grip Lab Studio (Main Menu Tab) */}
      {ready && hud.state === 'menu' && activeTab === 'hands' && loadedAssets && (
        <HandLabStudio
          assets={loadedAssets}
          initialWeaponKey={previewWeaponKey}
          onConfigChange={handleHandLabConfigChange}
          onBackToMenu={handleBackFromHandLab}
          onNotify={showToast}
        />
      )}

      {/* Main Menu 3D-Armory Modal */}
      {ready && hud.state === 'menu' && menuArmoryOpen && (
        <div
          onPointerDown={() => engineRef.current?.audio.init()}
          className="fixed inset-0 z-[115] flex items-center justify-center px-4 py-6"
          style={{ background: 'radial-gradient(ellipse at center,rgba(10,16,24,0.92) 0%,rgba(4,7,11,0.96) 100%)' }}
        >
          <div className="w-full max-w-[860px] bg-[#0d141d] border-2 border-[#ffb440]/45 rounded-md px-6 py-5 shadow-[0_0_50px_rgba(0,0,0,0.85)]">
            <div className="flex items-center justify-between gap-4 pb-3 mb-3 border-b border-[#ffb440]/20">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-[3px] text-[#ffb340]">
                  3D-ОРУЖЕЙНАЯ ({WEAPON_CONFIGS.length} СТВОЛОВ)
                </h2>
                <div className="text-xs text-[#8fa1b3] tabular-nums">
                  Баланс 💰 {coins} · Стартовое: {startWeaponCfg.name}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMenuArmoryOpen(false)}
                className="px-4 py-2 text-xs font-bold tracking-[2px] text-[#cfd8e0] bg-[#1a2430] border border-white/15 rounded hover:border-[#ffb340] hover:text-white cursor-pointer whitespace-nowrap"
              >
                ✕ ЗАКРЫТЬ [ESC]
              </button>
            </div>
            {renderArmoryShowcase('menu')}
          </div>
        </div>
      )}

      {/* Toast Notification */}
      <div
        className={`fixed top-20 left-1/2 -translate-x-1/2 bg-black/85 text-[#ffd700] px-[26px] py-3 rounded text-[15px] tracking-[2px] border-2 border-[#ffd700]/50 z-[200] transition-opacity duration-300 pointer-events-none ${
          toast.visible ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {toast.text}
      </div>

      {/* Ad Overlay (#adOverlay) */}
      {adActive && (
        <div className="fixed inset-0 bg-black/95 z-[300] flex flex-col items-center justify-center text-white px-4">
          <h2 className="text-[#ffd700] text-[28px] tracking-[6px] mb-5 font-bold">📺 РЕКЛАМА</h2>
          <div
            className="w-[min(420px,90vw)] h-[220px] border-2 border-dashed border-[#888] flex items-center justify-center text-xl text-[#aaa] tracking-[3px] mb-5 rounded-lg"
            style={{ background: 'linear-gradient(135deg,#333,#555)' }}
          >
            ████ СМОТРИМ РЕКЛАМУ ████
          </div>
          <div className="text-[22px] text-[#ffb340] tracking-[4px] tabular-nums">Осталось: {adTimer} сек</div>
          <div className="mt-5 text-sm text-[#666]">После окончания вы получите бонус</div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <WaveErrorBoundary>
      <WaveShooterApp />
    </WaveErrorBoundary>
  );
}
