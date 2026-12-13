/**
 * Procedural WebAudio Engine Sound & Combat SFX Synthesizer.
 * Ties live drivetrain RPM, gear shifts, and boost state into subtle synthesized audio
 * while providing zero-latency combat hit-markers, kill chimes, collisions, and pickup SFX.
 */

export class TankAudioEngine {
  constructor(settingsStore) {
    this.settings = settingsStore;
    this._ctx = null;
    this._masterGain = null;
    this._idleOsc = null;
    this._harmOsc = null;
    this._turboOsc = null;
    this._engineFilter = null;
    this._engineGain = null;
    this._turboGain = null;
    this._started = false;
    this._unlocked = false;
    this._lastGear = 'NEUT';
    this._lastCollideMs = 0;

    this._bgm = null;
    this._bindUnlock();
    this.settings?.subscribe?.(() => this.syncMusic());
  }

  _bindUnlock() {
    const unlock = () => {
      this._unlocked = true;
      this._ensureContext();
      if (this._ctx && this._ctx.state === 'suspended') {
        this._ctx.resume().catch(() => {});
      }
      if (!this._started) this._startEngineSynth();
      this.syncMusic();
    };
    window.addEventListener('pointerdown', unlock, { passive: true, once: false });
    window.addEventListener('keydown', unlock, { passive: true, once: false });
  }

  _ensureMusic() {
    if (this._bgm) return this._bgm;
    try {
      const a = new Audio('/assets/audio/music/steel-plated-swagger.mp3');
      a.loop = true;
      a.preload = 'auto';
      this._bgm = a;
    } catch {
      this._bgm = null;
    }
    return this._bgm;
  }

  _effectiveMusicVolume() {
    const cfg = this.settings?.state;
    if (!cfg || cfg.audioMuted || cfg.musicEnabled === false) return 0;
    const master = Math.max(0, Math.min(1, (cfg.masterVolume ?? 100) / 100));
    const music = Math.max(0, Math.min(1, (cfg.musicVolume ?? 55) / 100));
    return master * music;
  }

  syncMusic() {
    const bgm = this._ensureMusic();
    if (!bgm) return;
    const vol = this._effectiveMusicVolume();
    bgm.volume = Math.max(0, Math.min(1, vol));
    if (vol <= 0.001) {
      if (!bgm.paused) bgm.pause();
    } else if (this._unlocked && bgm.paused) {
      bgm.play().catch(() => {});
    }
  }

  _ensureContext() {
    if (this._ctx) return this._ctx;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this._ctx = new AC();
      this._masterGain = this._ctx.createGain();
      this._masterGain.gain.value = 0;
      this._masterGain.connect(this._ctx.destination);
    } catch {
      this._ctx = null;
    }
    return this._ctx;
  }

  _startEngineSynth() {
    const ctx = this._ensureContext();
    if (!ctx || this._started) return;
    try {
      this._engineFilter = ctx.createBiquadFilter();
      this._engineFilter.type = 'lowpass';
      this._engineFilter.frequency.value = 180;
      this._engineFilter.Q.value = 2.2;

      this._engineGain = ctx.createGain();
      this._engineGain.gain.value = 0.0;

      this._idleOsc = ctx.createOscillator();
      this._idleOsc.type = 'sawtooth';
      this._idleOsc.frequency.value = 38;

      this._harmOsc = ctx.createOscillator();
      this._harmOsc.type = 'triangle';
      this._harmOsc.frequency.value = 76;

      this._idleOsc.connect(this._engineFilter);
      this._harmOsc.connect(this._engineFilter);
      this._engineFilter.connect(this._engineGain);
      this._engineGain.connect(this._masterGain);

      this._turboGain = ctx.createGain();
      this._turboGain.gain.value = 0.0;
      this._turboOsc = ctx.createOscillator();
      this._turboOsc.type = 'sine';
      this._turboOsc.frequency.value = 420;
      this._turboOsc.connect(this._turboGain);
      this._turboGain.connect(this._masterGain);

      this._idleOsc.start();
      this._harmOsc.start();
      this._turboOsc.start();
      this._started = true;
    } catch {
      this._started = false;
    }
  }

  _effectiveVolume() {
    const cfg = this.settings?.state;
    if (!cfg || cfg.audioMuted || cfg.sfxEnabled === false) return 0;
    const master = Math.max(0, Math.min(1, (cfg.masterVolume ?? 100) / 100));
    const sfx = Math.max(0, Math.min(1, (cfg.sfxVolume ?? 100) / 100));
    return master * sfx;
  }

  /**
   * Called every animation frame with live VehiclePhysics telemetry.
   */
  updateEngine(physState, isMenuOpen) {
    if (!this._ctx || !this._masterGain) return;
    if (!this._started && this._unlocked) this._startEngineSynth();
    if (!this._started) return;

    const vol = isMenuOpen ? 0 : this._effectiveVolume();
    const t = this._ctx.currentTime;
    this._masterGain.gain.setTargetAtTime(vol, t, 0.04);

    if (vol <= 0.001 || !physState) {
      this._engineGain.gain.setTargetAtTime(0, t, 0.05);
      this._turboGain.gain.setTargetAtTime(0, t, 0.05);
      return;
    }

    const rpm = Number(physState.rpm) || 780;
    const normRpm = Math.max(0, Math.min(1.4, (rpm - 750) / 2800));
    const thr = Math.min(1, Math.abs(Number(physState.throttle) || 0));
    const boosting = Boolean(physState.isBoosting);

    const baseFreq = 34 + normRpm * 52;
    this._idleOsc.frequency.setTargetAtTime(baseFreq, t, 0.04);
    this._harmOsc.frequency.setTargetAtTime(baseFreq * 1.98, t, 0.04);
    this._engineFilter.frequency.setTargetAtTime(140 + normRpm * 320 + thr * 110, t, 0.05);

    const driveLevel = 0.032 + normRpm * 0.038 + thr * 0.018;
    this._engineGain.gain.setTargetAtTime(driveLevel, t, 0.05);

    if (boosting) {
      this._turboOsc.frequency.setTargetAtTime(520 + normRpm * 420, t, 0.06);
      this._turboGain.gain.setTargetAtTime(0.036, t, 0.05);
    } else {
      this._turboGain.gain.setTargetAtTime(0.0, t, 0.08);
    }

    // Subtle mechanical clunk on active gear change
    if (physState.gear && physState.gear !== this._lastGear) {
      if (this._lastGear !== 'NEUT' && physState.gear !== 'NEUT') {
        this._playTone(135, 82, 0.045, 'triangle', 0.045);
      }
      this._lastGear = physState.gear;
    }
  }

  _playTone(freqStart, freqEnd, durationSec, type = 'sine', gainPeak = 0.14, delaySec = 0) {
    const vol = this._effectiveVolume();
    if (vol <= 0.001 || !this._unlocked) return;
    const ctx = this._ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    try {
      const start = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, start);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), start + durationSec);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(gainPeak * vol, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + durationSec + 0.02);
    } catch {}
  }

  playHitMarker(isCrit = false, isKill = false) {
    if (isKill) {
      this._playTone(720, 1180, 0.09, 'triangle', 0.18, 0);
      this._playTone(960, 1420, 0.14, 'sine', 0.2, 0.07);
    } else if (isCrit) {
      this._playTone(920, 640, 0.07, 'square', 0.14, 0);
      this._playTone(1240, 880, 0.08, 'triangle', 0.12, 0.02);
    } else {
      this._playTone(840, 520, 0.055, 'triangle', 0.14, 0);
    }
  }

  playPickup(kind = 'repair') {
    if (kind === 'boost') {
      this._playTone(440, 980, 0.16, 'sine', 0.18, 0);
      this._playTone(660, 1320, 0.18, 'triangle', 0.14, 0.06);
    } else if (kind === 'damage' || kind === 'overdrive') {
      this._playTone(330, 740, 0.14, 'sawtooth', 0.11, 0);
      this._playTone(550, 1100, 0.16, 'triangle', 0.15, 0.07);
    } else {
      this._playTone(523, 784, 0.11, 'sine', 0.16, 0);
      this._playTone(784, 1046, 0.14, 'sine', 0.15, 0.07);
    }
  }

  playStreak(count = 2) {
    const base = 440 + Math.min(5, count) * 55;
    this._playTone(base, base * 1.25, 0.11, 'triangle', 0.16, 0);
    this._playTone(base * 1.25, base * 1.5, 0.15, 'triangle', 0.17, 0.09);
    this._playTone(base * 1.5, base * 2.0, 0.22, 'sine', 0.19, 0.18);
  }

  playTankCollide(impactSpeed = 4) {
    const now = performance.now();
    if (now - this._lastCollideMs < 220) return;
    this._lastCollideMs = now;
    const strength = Math.max(0.06, Math.min(0.24, impactSpeed * 0.022));
    this._playTone(115, 42, 0.14, 'sawtooth', strength, 0);
  }
}
