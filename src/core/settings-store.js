/**
 * Persistent validated user settings store for World War Tanks 3D.
 * Manages graphics, audio, input, and mobile control preferences cleanly.
 */

const SETTINGS_KEY = 'world_war_tanks_settings_v2';
const MOBILE_MODE_KEY = 'ww_tanks_mob_drive_mode';

export const VALID_MOBILE_MODES = Object.freeze(['dpad', 'buttons', 'stick']);
export const VALID_PRESETS = Object.freeze(['potato', 'low', 'med', 'high', 'ultra', 'custom']);
export const VALID_STYLES = Object.freeze(['realistic', 'comic']);
export const VALID_FOLIAGE_LEVELS = Object.freeze(['off', 'low', 'med', 'high']);

const PRESET_PROFILES = Object.freeze({
  potato: Object.freeze({ renderScale: 0.50, antialias: false, shadows: false, bloom: false, anisotropy: 1, chromaticAberration: 0.0, foliageDensity: 'off' }),
  low:    Object.freeze({ renderScale: 0.65, antialias: false, shadows: false, bloom: false, anisotropy: 2, chromaticAberration: 0.0, foliageDensity: 'low' }),
  med:    Object.freeze({ renderScale: 1.00, antialias: true,  shadows: false, bloom: false, anisotropy: 4, chromaticAberration: 0.0, foliageDensity: 'med' }),
  high:   Object.freeze({ renderScale: 1.15, antialias: true,  shadows: true,  bloom: true,  anisotropy: 8, chromaticAberration: 0.0015, foliageDensity: 'high' }),
  ultra:  Object.freeze({ renderScale: 1.35, antialias: true,  shadows: true,  bloom: true,  anisotropy: 16, chromaticAberration: 0.0028, foliageDensity: 'high' })
});

export function getAutoGpuInfo() {
  if (window.__wwtGpuInfo) return window.__wwtGpuInfo;
  let renderer = 'Unknown GPU';
  let tier = 'med';
  let isIntegrated = false;
  try {
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || renderer);
      } else {
        renderer = String(gl.getParameter(gl.RENDERER) || renderer);
      }
      gl.getExtension('WEBGL_lose_context')?.loseContext?.();
    } else {
      tier = 'potato';
      isIntegrated = true;
    }
  } catch {
    tier = 'low';
    isIntegrated = true;
  }

  const mem = Number(navigator.deviceMemory || 0);
  const cores = Number(navigator.hardwareConcurrency || 0);
  if (/swiftshader|llvmpipe|softpipe|microsoft basic|warp/i.test(renderer) || (mem > 0 && mem <= 2)) {
    tier = 'potato';
    isIntegrated = true;
  } else if (/intel.*(uhd|hd graphics|iris|gma)|mesa intel|radeon\(tm\) graphics|vega [3-8]|mali|adreno|powervr/i.test(renderer) || (mem > 0 && mem <= 4) || (cores > 0 && cores <= 4)) {
    tier = 'low';
    isIntegrated = true;
  }
  window.__wwtGpuInfo = { renderer, tier, isIntegrated };
  return window.__wwtGpuInfo;
}

const DEFAULTS = Object.freeze({
  preset: 'med',
  renderScale: 1.0,
  antialias: true,
  shadows: false,
  bloom: false,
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

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const preset = VALID_PRESETS.includes(src.preset) ? src.preset : DEFAULTS.preset;
  const prof = PRESET_PROFILES[preset] || PRESET_PROFILES.med;
  return {
    preset,
    renderScale: Number.isFinite(Number(src.renderScale)) ? clamp(Number(src.renderScale), 0.45, 1.5) : prof.renderScale,
    antialias: typeof src.antialias === 'boolean' ? src.antialias : prof.antialias,
    shadows: typeof src.shadows === 'boolean' ? src.shadows : prof.shadows,
    bloom: typeof src.bloom === 'boolean' ? src.bloom : prof.bloom,
    anisotropy: Number.isFinite(Number(src.anisotropy)) ? clamp(Number(src.anisotropy), 1, 16) : prof.anisotropy,
    chromaticAberration: Number.isFinite(Number(src.chromaticAberration)) ? clamp(Number(src.chromaticAberration), 0, 0.01) : prof.chromaticAberration,
    foliageDensity: VALID_FOLIAGE_LEVELS.includes(src.foliageDensity) ? src.foliageDensity : prof.foliageDensity,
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
    this._autoAppliedTier = null;
    this._state = this._load();
    this._mobileMode = this._loadMobileMode();
    window._gameSettings = this._state;
    window.__wwtInitialGpuCfg = this._state;
    window.gameMouseSensMultiplier = this._state.mouseSens;
    window.gameInvertY = this._state.invertY;
  }

  _load() {
    try {
      const saved = localStorage.getItem(SETTINGS_KEY);
      if (saved) {
        return sanitizeSettings(JSON.parse(saved));
      }
      const gpu = getAutoGpuInfo();
      const tierPreset = gpu.tier === 'potato' ? 'potato' : (gpu.tier === 'low' ? 'low' : 'med');
      if (tierPreset !== 'med') this._autoAppliedTier = tierPreset;
      const prof = PRESET_PROFILES[tierPreset] || PRESET_PROFILES.med;
      return sanitizeSettings({ ...DEFAULTS, ...prof, preset: tierPreset });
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
