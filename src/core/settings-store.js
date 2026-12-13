/**
 * Persistent validated user settings store for World War Tanks 3D.
 * Manages graphics, audio, input, and mobile control preferences cleanly.
 */

const SETTINGS_KEY = 'world_war_tanks_settings_v2';
const MOBILE_MODE_KEY = 'ww_tanks_mob_drive_mode';

export const VALID_MOBILE_MODES = Object.freeze(['dpad', 'buttons', 'stick']);
export const VALID_PRESETS = Object.freeze(['low', 'med', 'high', 'ultra', 'custom']);
export const VALID_STYLES = Object.freeze(['realistic', 'comic']);
export const VALID_FOLIAGE_LEVELS = Object.freeze(['low', 'med', 'high']);

const DEFAULTS = Object.freeze({
  preset: 'med',
  renderScale: 1.0,
  anisotropy: 4,
  chromaticAberration: 0.0,
  foliageDensity: 'med',
  showFps: true,
  mouseSens: 1.0,
  invertY: false,
  audioMuted: false,
  masterVolume: 100,
  musicEnabled: true,
  musicVolume: 55,
  sfxEnabled: true,
  sfxVolume: 100,
  shadingStyle: 'realistic'
});

const PRESET_PROFILES = Object.freeze({
  low: Object.freeze({ renderScale: 0.85, anisotropy: 2, chromaticAberration: 0.0, foliageDensity: 'low' }),
  med: Object.freeze({ renderScale: 1.0, anisotropy: 4, chromaticAberration: 0.0, foliageDensity: 'med' }),
  high: Object.freeze({ renderScale: 1.15, anisotropy: 8, chromaticAberration: 0.0015, foliageDensity: 'high' }),
  ultra: Object.freeze({ renderScale: 1.35, anisotropy: 16, chromaticAberration: 0.0028, foliageDensity: 'high' })
});

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    preset: VALID_PRESETS.includes(src.preset) ? src.preset : DEFAULTS.preset,
    renderScale: Number.isFinite(Number(src.renderScale)) ? clamp(Number(src.renderScale), 0.75, 1.5) : DEFAULTS.renderScale,
    anisotropy: Number.isFinite(Number(src.anisotropy)) ? clamp(Number(src.anisotropy), 1, 16) : DEFAULTS.anisotropy,
    chromaticAberration: Number.isFinite(Number(src.chromaticAberration)) ? clamp(Number(src.chromaticAberration), 0, 0.01) : DEFAULTS.chromaticAberration,
    foliageDensity: VALID_FOLIAGE_LEVELS.includes(src.foliageDensity) ? src.foliageDensity : DEFAULTS.foliageDensity,
    showFps: typeof src.showFps === 'boolean' ? src.showFps : DEFAULTS.showFps,
    mouseSens: Number.isFinite(Number(src.mouseSens)) ? clamp(Number(src.mouseSens), 0.25, 3.0) : DEFAULTS.mouseSens,
    invertY: Boolean(src.invertY),
    audioMuted: Boolean(src.audioMuted),
    masterVolume: Number.isFinite(Number(src.masterVolume)) ? clamp(Math.round(Number(src.masterVolume)), 0, 100) : DEFAULTS.masterVolume,
    musicEnabled: typeof src.musicEnabled === 'boolean' ? src.musicEnabled : DEFAULTS.musicEnabled,
    musicVolume: Number.isFinite(Number(src.musicVolume)) ? clamp(Math.round(Number(src.musicVolume)), 0, 100) : DEFAULTS.musicVolume,
    sfxEnabled: typeof src.sfxEnabled === 'boolean' ? src.sfxEnabled : DEFAULTS.sfxEnabled,
    sfxVolume: Number.isFinite(Number(src.sfxVolume)) ? clamp(Math.round(Number(src.sfxVolume)), 0, 100) : DEFAULTS.sfxVolume,
    shadingStyle: VALID_STYLES.includes(src.shadingStyle) ? src.shadingStyle : DEFAULTS.shadingStyle
  };
}

export class SettingsStore {
  constructor() {
    this._listeners = new Set();
    this._state = this._load();
    this._mobileMode = this._loadMobileMode();
    window._gameSettings = this._state;
    window.gameMouseSensMultiplier = this._state.mouseSens;
    window.gameInvertY = this._state.invertY;
  }

  _load() {
    try {
      const saved = localStorage.getItem(SETTINGS_KEY);
      return sanitizeSettings(saved ? JSON.parse(saved) : null);
    } catch {
      return { ...DEFAULTS };
    }
  }

  _loadMobileMode() {
    try {
      const m = localStorage.getItem(MOBILE_MODE_KEY);
      return VALID_MOBILE_MODES.includes(m) ? m : 'dpad';
    } catch {
      return 'dpad';
    }
  }

  _persist() {
    window._gameSettings = this._state;
    window.gameMouseSensMultiplier = this._state.mouseSens;
    window.gameInvertY = this._state.invertY;
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this._state));
    } catch {}
    this._notify();
  }

  _notify() {
    for (const fn of this._listeners) {
      try {
        fn(this._state, this._mobileMode);
      } catch (err) {
        console.error('[SettingsStore] subscriber error:', err);
      }
    }
  }

  get state() {
    return this._state;
  }

  get mobileMode() {
    return this._mobileMode;
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  applyPreset(preset) {
    const profile = PRESET_PROFILES[preset];
    if (!profile) return;
    this._state = sanitizeSettings({ ...this._state, ...profile, preset });
    this._persist();
  }

  update(patch) {
    this._state = sanitizeSettings({ ...this._state, ...patch });
    this._persist();
  }

  setMobileMode(mode) {
    if (!VALID_MOBILE_MODES.includes(mode)) return;
    this._mobileMode = mode;
    try {
      localStorage.setItem(MOBILE_MODE_KEY, mode);
    } catch {}
    this._notify();
  }
}
