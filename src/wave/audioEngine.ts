import * as THREE from 'three';

export class WaveAudioEngine {
  private actx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private musicCombatGain: GainNode | null = null;
  private musicMenuGain: GainNode | null = null;
  private masterVolume = 0.9;

  private audioNodesThisSecond = 0;
  private audioSecondTimer = 0;
  private lastVoiceTime = 0;
  private voiceSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  private nextBeatTime = 0;
  private beatCount = 0;
  private nextMenuBeatTime = 0;
  private menuBeatCount = 0;
  public combatMusicActive = false;
  public menuMusicActive = true;
  private musicInterval: number | null = null;

  constructor(initialVolume = 0.9) {
    this.masterVolume = initialVolume;
    this.musicInterval = window.setInterval(() => this.musicTick(), 50);
  }

  init() {
    if (this.actx) {
      if (this.actx.state === 'suspended') {
        this.actx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.actx = new AC();
      const len = Math.floor(this.actx.sampleRate * 0.5);
      this.noiseBuf = this.actx.createBuffer(1, len, this.actx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.masterGain = this.actx.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.masterGain.connect(this.actx.destination);

      const L = this.actx.listener;
      if (L.forwardX) {
        L.forwardX.value = 0;
        L.forwardY.value = 0;
        L.forwardZ.value = -1;
        L.upX.value = 0;
        L.upY.value = 1;
        L.upZ.value = 0;
      } else {
        L.setOrientation(0, 0, -1, 0, 1, 0);
      }

      this.musicCombatGain = this.actx.createGain();
      this.musicCombatGain.gain.value = 0;
      this.musicCombatGain.connect(this.masterGain);

      this.musicMenuGain = this.actx.createGain();
      this.musicMenuGain.gain.value = 0;
      this.musicMenuGain.connect(this.masterGain);
    } catch {
      this.actx = null;
    }
  }

  setVolume(vol: number) {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain) {
      this.masterGain.gain.value = this.masterVolume;
    }
  }

  isReady(): boolean {
    return !!this.actx;
  }

  private canCreateAudioNode(): boolean {
    const now = performance.now();
    if (now - this.audioSecondTimer > 1000) {
      this.audioSecondTimer = now;
      this.audioNodesThisSecond = 0;
    }
    if (this.audioNodesThisSecond > 140) return false;
    this.audioNodesThisSecond++;
    return true;
  }

  private safeDisconnect(...nodes: Array<AudioNode | null | undefined>) {
    for (const n of nodes) {
      if (!n) continue;
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
  }

  updateListener(camera: THREE.Camera) {
    if (!this.actx) return;
    const L = this.actx.listener;
    const p = camera.position;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    try {
      if (L.positionX) {
        L.positionX.value = p.x;
        L.positionY.value = p.y;
        L.positionZ.value = p.z;
        L.forwardX.value = fwd.x;
        L.forwardY.value = fwd.y;
        L.forwardZ.value = fwd.z;
        L.upX.value = up.x;
        L.upY.value = up.y;
        L.upZ.value = up.z;
      } else {
        L.setPosition(p.x, p.y, p.z);
        L.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
      }
    } catch {
      // ignore
    }
  }

  private makePanner(pos: THREE.Vector3): PannerNode | null {
    if (!this.actx) return null;
    try {
      const p = this.actx.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'exponential';
      p.refDistance = 3;
      p.maxDistance = 70;
      p.rolloffFactor = 1.4;
      if (p.positionX) {
        p.positionX.value = pos.x;
        p.positionY.value = pos.y;
        p.positionZ.value = pos.z;
      } else {
        p.setPosition(pos.x, pos.y, pos.z);
      }
      return p;
    } catch {
      return null;
    }
  }

  sfxShot(vol = 0.25, freq = 900, thump = 90, pos: THREE.Vector3 | null = null) {
    if (!this.actx || !this.noiseBuf || !this.masterGain || !this.canCreateAudioNode()) return;
    try {
      const t = this.actx.currentTime;
      const panner = pos ? this.makePanner(pos) : null;
      const out: AudioNode = panner ? panner : this.masterGain;
      if (panner) panner.connect(this.masterGain);

      // Sharp crack & gunpowder air burst (Shooter Strike core)
      const src = this.actx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filt = this.actx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = freq;
      const g = this.actx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.13);
      src.connect(filt);
      filt.connect(g);
      g.connect(out);
      src.start(t);
      src.stop(t + 0.15);
      src.onended = () => this.safeDisconnect(src, filt, g, panner);

      // Mid chest punch (Shooter Strike body)
      const o = this.actx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(thump, t);
      o.frequency.exponentialRampToValueAtTime(35, t + 0.11);
      const og = this.actx.createGain();
      og.gain.setValueAtTime(vol * 0.95, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      o.connect(og);
      og.connect(out);
      o.start(t);
      o.stop(t + 0.14);
      o.onended = () => this.safeDisconnect(o, og);

      // Deep sub-bass low-end impact layer (visceral thump without clipping)
      const sub = this.actx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(Math.max(54, thump * 0.72), t);
      sub.frequency.exponentialRampToValueAtTime(26, t + 0.16);
      const subGain = this.actx.createGain();
      subGain.gain.setValueAtTime(Math.min(0.65, vol * 1.1), t);
      subGain.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
      sub.connect(subGain);
      subGain.connect(out);
      sub.start(t);
      sub.stop(t + 0.18);
      sub.onended = () => this.safeDisconnect(sub, subGain);
    } catch {
      // ignore
    }
  }

  sfxBeep(freq = 800, dur = 0.07, vol = 0.12, type: OscillatorType = 'square') {
    if (!this.actx || !this.masterGain || !this.canCreateAudioNode()) return;
    try {
      const t = this.actx.currentTime;
      const o = this.actx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      const g = this.actx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g);
      g.connect(this.masterGain);
      o.start(t);
      o.stop(t + dur + 0.01);
      o.onended = () => this.safeDisconnect(o, g);
    } catch {
      // ignore
    }
  }

  sfxBigBoom() {
    if (!this.actx || !this.noiseBuf || !this.masterGain || !this.canCreateAudioNode()) return;
    try {
      const t = this.actx.currentTime;
      const src = this.actx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filt = this.actx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 400;
      const g = this.actx.createGain();
      g.gain.setValueAtTime(0.7, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
      src.connect(filt);
      filt.connect(g);
      g.connect(this.masterGain);
      src.start(t);
      src.stop(t + 1.0);
      src.onended = () => this.safeDisconnect(src, filt, g);

      const o = this.actx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(90, t);
      o.frequency.exponentialRampToValueAtTime(28, t + 0.5);
      const og = this.actx.createGain();
      og.gain.setValueAtTime(0.55, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
      o.connect(og);
      og.connect(this.masterGain);
      o.start(t);
      o.stop(t + 0.75);
      o.onended = () => this.safeDisconnect(o, og);
    } catch {
      // ignore
    }
  }

  sfxFootstep(running: boolean, crouching: boolean) {
    if (!this.actx || !this.noiseBuf || !this.masterGain || !this.canCreateAudioNode()) return;
    try {
      const t = this.actx.currentTime;
      const src = this.actx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filt = this.actx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = crouching ? 260 : running ? 900 : 550;
      const g = this.actx.createGain();
      const vol = crouching ? 0.03 : running ? 0.09 : 0.06;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      src.connect(filt);
      filt.connect(g);
      g.connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.1);
      src.onended = () => this.safeDisconnect(src, filt, g);
    } catch {
      // ignore
    }
  }

  sfxCreak() {
    if (!this.actx || !this.masterGain || !this.canCreateAudioNode()) return;
    try {
      const t = this.actx.currentTime;
      const o = this.actx.createOscillator();
      o.type = 'sawtooth';
      const bf = 120 + Math.random() * 80;
      o.frequency.setValueAtTime(bf, t);
      o.frequency.linearRampToValueAtTime(bf + 40 + Math.random() * 60, t + 0.35);
      const g = this.actx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.05);
      g.gain.linearRampToValueAtTime(0, t + 0.4);
      const f = this.actx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 800;
      f.Q.value = 4;
      o.connect(f);
      f.connect(g);
      g.connect(this.masterGain);
      o.start(t);
      o.stop(t + 0.45);
      o.onended = () => this.safeDisconnect(o, g, f);
    } catch {
      // ignore
    }
  }

  sfxJump() {
    this.sfxBeep(500, 0.15, 0.15, 'sine');
    window.setTimeout(() => this.sfxBeep(900, 0.12, 0.12, 'sine'), 60);
  }

  sfxCoin() {
    this.sfxBeep(1400, 0.06, 0.1, 'sine');
    window.setTimeout(() => this.sfxBeep(2100, 0.08, 0.09, 'sine'), 50);
  }

  sfxHit() {
    if (!this.actx || !this.masterGain || !this.canCreateAudioNode()) return;
    try {
      const t = this.actx.currentTime;
      const o = this.actx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(1450, t);
      o.frequency.exponentialRampToValueAtTime(640, t + 0.045);
      const g = this.actx.createGain();
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      o.connect(g);
      g.connect(this.masterGain);
      o.start(t);
      o.stop(t + 0.055);
      o.onended = () => this.safeDisconnect(o, g);
    } catch {
      // ignore
    }
  }

  sfxHeadshot() {
    if (!this.actx || !this.masterGain || !this.canCreateAudioNode()) return;
    try {
      const t = this.actx.currentTime;
      // Classic Shooter Strike / CS metallic helmet "dink"
      const ping1 = this.actx.createOscillator();
      ping1.type = 'triangle';
      ping1.frequency.setValueAtTime(2650, t);
      ping1.frequency.exponentialRampToValueAtTime(1480, t + 0.14);
      const g1 = this.actx.createGain();
      g1.gain.setValueAtTime(0.24, t);
      g1.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      ping1.connect(g1);
      g1.connect(this.masterGain);
      ping1.start(t);
      ping1.stop(t + 0.16);
      ping1.onended = () => this.safeDisconnect(ping1, g1);

      const ping2 = this.actx.createOscillator();
      ping2.type = 'sine';
      ping2.frequency.setValueAtTime(3400, t);
      ping2.frequency.exponentialRampToValueAtTime(1920, t + 0.11);
      const g2 = this.actx.createGain();
      g2.gain.setValueAtTime(0.16, t);
      g2.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      ping2.connect(g2);
      g2.connect(this.masterGain);
      ping2.start(t);
      ping2.stop(t + 0.13);
      ping2.onended = () => this.safeDisconnect(ping2, g2);

      if (this.noiseBuf) {
        const src = this.actx.createBufferSource();
        src.buffer = this.noiseBuf;
        const filt = this.actx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.frequency.value = 3200;
        filt.Q.value = 2.0;
        const gn = this.actx.createGain();
        gn.gain.setValueAtTime(0.22, t);
        gn.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
        src.connect(filt);
        filt.connect(gn);
        gn.connect(this.masterGain);
        src.start(t);
        src.stop(t + 0.065);
        src.onended = () => this.safeDisconnect(src, filt, gn);
      }
    } catch {
      // ignore
    }
  }

  sfxAmmo() {
    this.sfxBeep(880, 0.05, 0.11, 'triangle');
    window.setTimeout(() => this.sfxBeep(1320, 0.055, 0.11, 'triangle'), 45);
    window.setTimeout(() => this.sfxBeep(1760, 0.07, 0.1, 'sine'), 95);
  }

  sfxKill() {
    this.sfxBeep(1800, 0.06, 0.1, 'sawtooth');
    window.setTimeout(() => this.sfxBeep(2400, 0.07, 0.09, 'sawtooth'), 55);
  }

  sfxHurt() {
    this.sfxBeep(160, 0.16, 0.16, 'sawtooth');
  }

  sfxReload() {
    this.sfxBeep(420, 0.05, 0.08, 'square');
    window.setTimeout(() => this.sfxBeep(300, 0.06, 0.08, 'square'), 160);
  }

  sfxEmpty() {
    this.sfxBeep(1100, 0.03, 0.06, 'square');
  }

  sfxKnifeSwing(heavy = false) {
    if (!this.actx || !this.noiseBuf || !this.masterGain || !this.canCreateAudioNode()) return;
    try {
      const t = this.actx.currentTime;
      const src = this.actx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filt = this.actx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = heavy ? 2.4 : 3.2;
      filt.frequency.setValueAtTime(heavy ? 1150 : 1850, t);
      filt.frequency.exponentialRampToValueAtTime(heavy ? 420 : 680, t + (heavy ? 0.19 : 0.13));
      const g = this.actx.createGain();
      g.gain.setValueAtTime(0.01, t);
      g.gain.linearRampToValueAtTime(heavy ? 0.22 : 0.16, t + 0.035);
      g.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.21 : 0.14));
      src.connect(filt);
      filt.connect(g);
      g.connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.24);
      src.onended = () => this.safeDisconnect(src, filt, g);
    } catch {
      // ignore
    }
  }

  sfxKnifeImpact(flesh: boolean) {
    if (!this.actx || !this.noiseBuf || !this.masterGain || !this.canCreateAudioNode()) return;
    try {
      const t = this.actx.currentTime;
      const o = this.actx.createOscillator();
      o.type = flesh ? 'triangle' : 'square';
      o.frequency.setValueAtTime(flesh ? 240 : 1950, t);
      o.frequency.exponentialRampToValueAtTime(flesh ? 68 : 620, t + 0.09);
      const g = this.actx.createGain();
      g.gain.setValueAtTime(flesh ? 0.24 : 0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      o.connect(g);
      g.connect(this.masterGain);
      o.start(t);
      o.stop(t + 0.11);
      o.onended = () => this.safeDisconnect(o, g);
    } catch {
      // ignore
    }
  }

  sfxGrenadePin(isMolotov = false) {
    if (!this.actx || !this.masterGain || !this.canCreateAudioNode()) return;
    try {
      const t = this.actx.currentTime;
      if (isMolotov) {
        // Lighter flint strike + flame whoosh
        this.sfxBeep(2400, 0.035, 0.14, 'square');
        if (this.noiseBuf) {
          const src = this.actx.createBufferSource();
          src.buffer = this.noiseBuf;
          const f = this.actx.createBiquadFilter();
          f.type = 'bandpass';
          f.frequency.value = 1100;
          const g = this.actx.createGain();
          g.gain.setValueAtTime(0.01, t + 0.04);
          g.gain.linearRampToValueAtTime(0.18, t + 0.09);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
          src.connect(f);
          f.connect(g);
          g.connect(this.masterGain);
          src.start(t + 0.04);
          src.stop(t + 0.26);
          src.onended = () => this.safeDisconnect(src, f, g);
        }
        return;
      }
      // Crisp metallic ring-pull + safety spoon release ping
      const o = this.actx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(2950, t);
      o.frequency.exponentialRampToValueAtTime(1650, t + 0.06);
      const g = this.actx.createGain();
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
      o.connect(g);
      g.connect(this.masterGain);
      o.start(t);
      o.stop(t + 0.085);
      o.onended = () => this.safeDisconnect(o, g);

      window.setTimeout(() => this.sfxBeep(3800, 0.04, 0.11, 'sine'), 110);
    } catch {
      // ignore
    }
  }

  sfxGrenadeBounce(pos: THREE.Vector3, speed: number, isGlass = false) {
    if (!this.actx || !this.masterGain || !this.canCreateAudioNode()) return;
    try {
      const t = this.actx.currentTime;
      const panner = this.makePanner(pos);
      const out: AudioNode = panner ? panner : this.masterGain;
      if (panner) panner.connect(this.masterGain);
      const vol = Math.min(0.28, Math.max(0.05, speed * 0.022));

      if (isGlass) {
        if (this.noiseBuf) {
          const src = this.actx.createBufferSource();
          src.buffer = this.noiseBuf;
          const f = this.actx.createBiquadFilter();
          f.type = 'highpass';
          f.frequency.value = 3400;
          const g = this.actx.createGain();
          g.gain.setValueAtTime(0.32, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
          src.connect(f);
          f.connect(g);
          g.connect(out);
          src.start(t);
          src.stop(t + 0.26);
          src.onended = () => this.safeDisconnect(src, f, g, panner);
        }
        return;
      }

      const o = this.actx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(1320 + Math.random() * 260, t);
      o.frequency.exponentialRampToValueAtTime(420, t + 0.065);
      const g = this.actx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
      o.connect(g);
      g.connect(out);
      o.start(t);
      o.stop(t + 0.085);
      o.onended = () => this.safeDisconnect(o, g, panner);
    } catch {
      // ignore
    }
  }

  sfxPickup() {
    this.sfxBeep(1400, 0.08, 0.12, 'sine');
    window.setTimeout(() => this.sfxBeep(1900, 0.08, 0.1, 'sine'), 55);
  }

  sfxHeal() {
    this.sfxBeep(700, 0.15, 0.12, 'sine');
    window.setTimeout(() => this.sfxBeep(1100, 0.18, 0.13, 'sine'), 80);
    window.setTimeout(() => this.sfxBeep(1500, 0.15, 0.11, 'sine'), 160);
  }

  say(text: string, priority = false) {
    if (!this.voiceSupported) return;
    try {
      const now = performance.now();
      if (!priority) {
        if (speechSynthesis.speaking || speechSynthesis.pending) return;
        if (now - this.lastVoiceTime < 2600) return;
      } else {
        if (now - this.lastVoiceTime < 900) return;
        speechSynthesis.cancel();
      }
      this.lastVoiceTime = now;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = 1.15;
      u.pitch = 0.85;
      u.volume = 0.78 * this.masterVolume;
      speechSynthesis.speak(u);
    } catch {
      this.voiceSupported = false;
    }
  }

  private playKick(t: number) {
    if (!this.actx || !this.musicCombatGain || !this.canCreateAudioNode()) return;
    try {
      const o = this.actx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(124, t);
      o.frequency.exponentialRampToValueAtTime(36, t + 0.15);
      const g = this.actx.createGain();
      g.gain.setValueAtTime(0.56, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
      o.connect(g);
      g.connect(this.musicCombatGain);
      o.start(t);
      o.stop(t + 0.21);
      o.onended = () => this.safeDisconnect(o, g);
    } catch {
      // ignore
    }
  }

  private playSnare(t: number) {
    if (!this.actx || !this.noiseBuf || !this.musicCombatGain || !this.canCreateAudioNode()) return;
    try {
      const src = this.actx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = this.actx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 1400;
      const g = this.actx.createGain();
      g.gain.setValueAtTime(0.32, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      src.connect(f);
      f.connect(g);
      g.connect(this.musicCombatGain);
      src.start(t);
      src.stop(t + 0.14);
      src.onended = () => this.safeDisconnect(src, f, g);
    } catch {
      // ignore
    }
  }

  private playHat(t: number, open: boolean) {
    if (!this.actx || !this.noiseBuf || !this.musicCombatGain || !this.canCreateAudioNode()) return;
    try {
      const src = this.actx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = this.actx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 6500;
      const g = this.actx.createGain();
      const dur = open ? 0.11 : 0.045;
      g.gain.setValueAtTime(open ? 0.14 : 0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f);
      f.connect(g);
      g.connect(this.musicCombatGain);
      src.start(t);
      src.stop(t + dur + 0.02);
      src.onended = () => this.safeDisconnect(src, f, g);
    } catch {
      // ignore
    }
  }

  private playMenuPulse(t: number, step: number) {
    if (!this.actx || !this.musicMenuGain || !this.canCreateAudioNode()) return;
    try {
      // Soft atmospheric low-pass sub-pulse matching Shooter Strike lobby mood (zero harsh square synths)
      const freqs = [55.0, 55.0, 65.41, 61.74];
      const o = this.actx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(freqs[step % freqs.length], t);
      const g = this.actx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
      o.connect(g);
      g.connect(this.musicMenuGain);
      o.start(t);
      o.stop(t + 0.55);
      o.onended = () => this.safeDisconnect(o, g);

      if (step % 2 === 0 && this.noiseBuf) {
        const src = this.actx.createBufferSource();
        src.buffer = this.noiseBuf;
        const f = this.actx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = 4200;
        f.Q.value = 2.5;
        const hg = this.actx.createGain();
        hg.gain.setValueAtTime(0.035, t);
        hg.gain.exponentialRampToValueAtTime(0.0008, t + 0.05);
        src.connect(f);
        f.connect(hg);
        hg.connect(this.musicMenuGain);
        src.start(t);
        src.stop(t + 0.06);
        src.onended = () => this.safeDisconnect(src, f, hg);
      }
    } catch {
      // ignore
    }
  }

  private musicTick() {
    try {
      if (!this.actx || !this.musicCombatGain || !this.musicMenuGain || this.actx.state === 'closed') return;
      const combatTarget = this.combatMusicActive ? 0.24 : 0.0;
      const menuTarget = !this.combatMusicActive && this.menuMusicActive ? 0.14 : 0.0;
      this.musicCombatGain.gain.value += (combatTarget - this.musicCombatGain.gain.value) * 0.08;
      this.musicMenuGain.gain.value += (menuTarget - this.musicMenuGain.gain.value) * 0.08;

      const now = this.actx.currentTime;

      // Exact Shooter Strike 140 BPM tactical drum rhythm (Kick / Snare / 8th Hats)
      if (this.combatMusicActive) {
        const bpm = 140;
        const beatDur = 60 / bpm;
        let safety = 0;
        while (this.nextBeatTime < now + 0.15 && safety < 20) {
          const b = this.beatCount % 4;
          if (b === 0 || b === 2) this.playKick(this.nextBeatTime);
          if (b === 1 || b === 3) this.playSnare(this.nextBeatTime);
          this.playHat(this.nextBeatTime, b === 2);
          this.playHat(this.nextBeatTime + beatDur * 0.5, false);

          this.nextBeatTime += beatDur;
          this.beatCount++;
          safety++;
        }
        if (this.nextBeatTime < now - 1) this.nextBeatTime = now;
      } else {
        this.nextBeatTime = now;
      }

      if (!this.combatMusicActive && this.menuMusicActive) {
        const menuBpm = 96;
        const mBeat = 60 / menuBpm;
        let safety = 0;
        while (this.nextMenuBeatTime < now + 0.18 && safety < 16) {
          this.playMenuPulse(this.nextMenuBeatTime, this.menuBeatCount);
          this.nextMenuBeatTime += mBeat;
          this.menuBeatCount++;
          safety++;
        }
        if (this.nextMenuBeatTime < now - 1) this.nextMenuBeatTime = now;
      } else {
        this.nextMenuBeatTime = now;
      }
    } catch {
      // ignore
    }
  }

  dispose() {
    if (this.musicInterval !== null) {
      clearInterval(this.musicInterval);
      this.musicInterval = null;
    }
    try {
      this.actx?.close();
    } catch {
      // ignore
    }
    this.actx = null;
  }
}
