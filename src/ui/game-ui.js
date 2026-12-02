/**
 * World War Tanks 3D - Clean AAA Game UI, Initialization & Lobby Coordinator
 */
(function () {
  window.isGameMenuOpen = true;
  window._hasStartedGame = false;
  window._hasEngineInitialized = false;
  window._hasDismissedLoader = false;
  document.body.classList.add('in-menu-mode');

  // =========================================================================
  // 1. PERSISTENT SETTINGS STORE
  // =========================================================================
  const SETTINGS_STORAGE_KEY = 'world_war_tanks_settings_v2';
  const defaultSettings = {
    preset: 'med',
    renderScale: 1.0,
    shadowQuality: 'off',
    bloomStrength: 0.0,
    chromaticAberration: 0.0,
    anisotropy: 4,
    showFps: true,
    mouseSens: 1.0,
    invertY: false,
    audioMuted: false,
    masterVolume: 100,
    shadingStyle: 'realistic',
    v60fps: 'v4.0'
  };

  let currentSettings = { ...defaultSettings };
  try {
    const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        currentSettings = {
          ...defaultSettings,
          ...parsed,
          shadowQuality: 'off',
          bloomStrength: 0.0,
          v60fps: 'v4.0'
        };
      }
    }
  } catch (e) {}

  window._gameSettings = currentSettings;
  window.gameMouseSensMultiplier = currentSettings.mouseSens;
  window.gameInvertY = currentSettings.invertY;

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(currentSettings));
    } catch (e) {}
  }

  // =========================================================================
  // 2. ENGINE BOOT & INITIALIZATION SEQUENCE (NEVER DISMISS PREMATURELY)
  // =========================================================================
  function isEngineFullyReady() {
    const app = window._app;
    if (!app) return false;
    if (!app.startup || !app.startup.isReady) return false;
    if (!app.world || !app.world.robot || !app.world.robotControl || !app.world.camera) return false;
    const info = app.renderer ? app.renderer.info : null;
    if (!info || info.render.calls === 0) return false;
    return true;
  }

  function updateBootProgressUI() {
    const bar = document.getElementById('ww-boot-bar-fill');
    const pctEl = document.getElementById('ww-boot-pct');
    const txtEl = document.getElementById('ww-boot-status-text');
    if (!bar || !pctEl || !txtEl) return;

    const app = window._app;
    let pct = 10;
    let label = 'INITIALIZING RENDERER...';

    if (app) {
      if (app.world && !app.startup?.isReady) {
        pct = 55;
        label = 'BUILDING BATTLEGROUND & PHYSICS...';
      }
      if (app.startup && typeof app.startup.progress === 'number') {
        pct = Math.max(pct, Math.min(96, Math.round(app.startup.progress * 100)));
      }
      if (app.startup?.isReady) {
        pct = 98;
        label = 'FINALIZING HANGAR VIEW...';
      }
      if (isEngineFullyReady()) {
        pct = 100;
        label = 'COMBAT READY';
      }
    }

    bar.style.width = pct + '%';
    pctEl.textContent = pct + '%';
    txtEl.textContent = label;
  }

  function finishEngineStartup() {
    if (window._hasEngineInitialized) return;
    window._hasEngineInitialized = true;
    clearInterval(_bootPollTimer);

    updateBootProgressUI();

    const canvas = document.querySelector('#webgl');
    if (canvas) {
      canvas.style.opacity = '1';
      canvas.style.visibility = 'visible';
    }

    // Ensure aiming reticle exists on both Desktop & Mobile touch devices
    if (!document.getElementById('aim-circle')) {
      const aim = document.createElement('div');
      aim.id = 'aim-circle';
      aim.className = 'aim-circle aim-tone-dark';
      aim.setAttribute('aria-hidden', 'true');
      aim.innerHTML = '<div class="aim-visual"><div class="aim-dot"></div><div class="aim-part aim-top"></div><div class="aim-part aim-bottom"></div><div class="aim-part aim-left"></div><div class="aim-part aim-right"></div></div>';
      document.body.appendChild(aim);
    }

    window.applyAllSettings();

    // Neutralize intro auto-shooting permanently
    if (window._app && window._app.intro) {
      try {
        window._app.intro.stopIntroShooting?.();
        if (window._app.intro.introShootTimer) {
          window._app.intro.introShootTimer.kill?.();
          window._app.intro.introShootTimer = null;
        }
        window._app.intro.state = 'done';
      } catch (e) {}
    }

    if (window._app && window._app.controller) {
      window._app.controller.inputEnabled = false;
    }

    // Dismiss boot splash cleanly and reveal Live 3D Hangar Lobby
    if (!window._hasDismissedLoader) {
      window._hasDismissedLoader = true;
      const intro = document.getElementById('startup-intro');
      if (intro) {
        intro.classList.add('loading-dismissed');
        setTimeout(() => { intro.style.display = 'none'; }, 360);
      }
      if (!window._hasStartedGame) {
        window.openGameMenu();
      }
    }
    if (typeof window.syncMobileLayoutState === 'function') {
      window.syncMobileLayoutState();
    }
  }

  const _bootPollTimer = setInterval(function () {
    updateBootProgressUI();
    if (isEngineFullyReady()) {
      finishEngineStartup();
    }
  }, 60);

  // =========================================================================
  // 3. SAFE POINTER LOCK HELPER & DESKTOP INPUT LISTENERS
  // =========================================================================
  window.safeRequestPointerLock = function (el) {
    if (!el || document.pointerLockElement === el) return;
    if (window.__mobileProControlsActive) return;
    try {
      const p = el.requestPointerLock && el.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (err) {}
  };

  let reloadTimer = 0;
  let isBoosting = false;

  window.triggerTankFire = function () {
    if (window.isGameMenuOpen || reloadTimer > 0) return;
    reloadTimer = 0.25;

    try {
      const bs = window._app && window._app.world ? window._app.world.bulletSystem : null;
      if (bs && typeof bs.handleBurstShot === 'function') {
        bs.handleBurstShot();
      }
    } catch (e) {}

    const tankReloadEl = document.querySelector('#tank-reload-status');
    if (tankReloadEl) {
      tankReloadEl.textContent = '○ RELOADING...';
      tankReloadEl.style.color = '#fbbf24';
    }

    const apEl = document.querySelector('#tank-ap-count');
    if (apEl) {
      const cur = parseInt(apEl.textContent, 10);
      if (!isNaN(cur) && cur > 0) apEl.textContent = cur - 1;
    }

    const ch = document.querySelector('#aim-circle');
    if (ch) {
      ch.style.transform = 'translate(-50%, -54%) scale(1.18)';
      setTimeout(() => {
        ch.style.transform = 'translate(-50%, -50%) scale(1.0)';
      }, 95);
    }
  };

  window.addEventListener('keydown', function (e) {
    if (window.isGameMenuOpen) return;
    if (e.code === 'Space') {
      window.triggerTankFire();
    }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      isBoosting = true;
    }
  });

  window.addEventListener('keyup', function (e) {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      isBoosting = false;
    }
  });

  window.addEventListener('pointerdown', function (e) {
    if (window.isGameMenuOpen || window.__mobileProControlsActive) return;
    if (!e.target || e.target.closest('button, a, input, textarea, select, #game-home-screen, #map-select-screen, .menu-modal-overlay, #mobile-controls, #mobile-rotate-gate')) return;
    const canvas = document.querySelector('#webgl');
    window.safeRequestPointerLock(canvas);
  }, true);

  window.addEventListener('mousedown', function (e) {
    if (window.isGameMenuOpen || window.__mobileProControlsActive) return;
    if (e.target && e.target.closest('button, a, input, select, textarea, #game-home-screen, #map-select-screen, .menu-modal-overlay, #mobile-controls, #mobile-rotate-gate')) return;
    if (e.button === 0) {
      window.triggerTankFire();
    }
  });

  document.addEventListener('pointerlockchange', function () {
    if (window.isGameMenuOpen && document.pointerLockElement) {
      try { document.exitPointerLock?.(); } catch (err) {}
    }
  });

  // =========================================================================
  // 4. MENU -> PLAY -> MAP SELECTION -> DEPLOY FLOW
  // =========================================================================
  window.selectedMapId = 'alpha';
  let _mapToastTimer = null;

  window.openMapSelection = function () {
    const mapEl = document.getElementById('map-select-screen');
    if (mapEl) mapEl.classList.add('active');
    updateSettingsUI();
  };

  window.closeMapSelection = function () {
    const mapEl = document.getElementById('map-select-screen');
    if (mapEl) mapEl.classList.remove('active');
  };

  window.handlePlayAction = function () {
    if (window._hasStartedGame) {
      window.startGameFromMenu();
    } else {
      window.openMapSelection();
    }
  };

  window.selectComingSoonMap = function (mapName) {
    const toast = document.getElementById('map-select-toast');
    if (!toast) return;
    toast.textContent = mapName + ' — COMING SOON! SELECT MAP 01 (COMBAT ZONE ALPHA) TO DEPLOY.';
    toast.classList.add('visible');
    clearTimeout(_mapToastTimer);
    _mapToastTimer = setTimeout(() => toast.classList.remove('visible'), 2800);
  };

  window.deployToMap = function (mapId) {
    window.selectedMapId = mapId || 'alpha';
    window.closeMapSelection();
    window.startGameFromMenu();
  };

  function activateGameplaySystems() {
    const app = window._app;
    if (!app || !app.world) return;

    if (app.controller) app.controller.inputEnabled = true;
    if (app.world.controller) app.world.controller.inputEnabled = true;

    const pw = app.world.physicsWorld;
    if (pw) {
      pw.enabled = true;
      if (pw.robotRigidBody) {
        if (pw.robotRigidBody.bodyType && pw.robotRigidBody.bodyType() !== 0) {
          pw.robotRigidBody.setBodyType(0, true);
        }
        pw.robotRigidBody.wakeUp();
      }
    }

    const cam = app.camera || app.world.camera;
    if (cam) {
      if (cam.introCamera) {
        cam.introCamera.active = false;
        cam.introCamera.zoomScale = 1;
        cam.introCamera.targetZoomScale = 1;
      }
      cam.introCenterOffset?.set?.(0, 0, 0);
      cam.introPan?.set?.(0, 0, 0);
      cam.canFollowMouse = true;
    }
  }

  window.startGameFromMenu = function () {
    if (!isEngineFullyReady()) return;

    window.isGameMenuOpen = false;
    window._hasStartedGame = true;
    document.body.classList.remove('in-menu-mode');

    window.closeMapSelection();
    const menuEl = document.getElementById('game-home-screen');
    if (menuEl) menuEl.classList.add('menu-hidden');
    document.querySelectorAll('.menu-modal-overlay.active').forEach(m => m.classList.remove('active'));

    const btnReturn = document.getElementById('btn-return-menu');
    if (btnReturn) btnReturn.style.display = 'flex';

    try {
      const audio = new Audio('/assets/audio/ui/cta-button-click.mp3');
      audio.volume = currentSettings.audioMuted ? 0 : 0.4;
      audio.play().catch(() => {});
    } catch (e) {}

    if (window._app) {
      window._app.time?.resetFrameDelta?.();
      window._app.time?.setTimeScale?.(1);
      window._app.world?.time?.setTimeScale?.(1);
      if (window._app.world?.audio?.masterGain) {
        const vol = currentSettings.audioMuted ? 0 : (currentSettings.masterVolume / 100);
        try { window._app.world.audio.masterGain.gain.setValueAtTime(vol, 0); } catch (e) {}
      }
    }

    activateGameplaySystems();

    const cam = window._app && (window._app.camera || window._app.world?.camera);
    if (cam) {
      cam._lastPointerX = 0;
      cam._lastPointerY = 0;
      cam._targetOrbitPitch = 0.16;
      cam._targetOrbitDistance = 6.8;
      // Orient camera smoothly behind tank hull on initial deploy
      if (!cam._deployedOnce && window._app.world?.robotControl) {
        cam._deployedOnce = true;
        const dir = window._app.world.robotControl.getDirection();
        if (dir) {
          const yawBehind = Math.atan2(-dir.x, -dir.z);
          cam._targetOrbitYaw = yawBehind;
          cam._orbitYaw = yawBehind;
        }
      }
    }

    if (typeof window.syncMobileLayoutState === 'function') {
      window.syncMobileLayoutState();
    }

    const canvas = document.querySelector('#webgl');
    window.safeRequestPointerLock(canvas);
  };

  window.openGameMenu = function () {
    window.isGameMenuOpen = true;
    document.body.classList.add('in-menu-mode');

    try {
      if (document.exitPointerLock) document.exitPointerLock();
    } catch (e) {}

    // Keep live 3D Hangar rendering at 60 FPS, pause vehicle physics & input
    if (window._app) {
      window._app.time?.setTimeScale?.(1);
      if (window._app.controller) window._app.controller.inputEnabled = false;
      if (window._app.world) {
        window._app.world.time?.setTimeScale?.(1);
        if (window._app.world.controller) window._app.world.controller.inputEnabled = false;
        if (window._app.world.physicsWorld) window._app.world.physicsWorld.enabled = false;
        if (window._app.world.audio?.masterGain) {
          try { window._app.world.audio.masterGain.gain.setValueAtTime(0.05, 0); } catch (e) {}
        }
      }
    }

    window.closeMapSelection();
    const menuEl = document.getElementById('game-home-screen');
    if (menuEl) menuEl.classList.remove('menu-hidden');

    const playTitle = document.getElementById('btn-deck-play-txt');
    const playSub = document.getElementById('btn-deck-play-sub');
    const statusLabel = document.getElementById('deck-simulation-status');

    if (window._hasStartedGame) {
      if (playTitle) playTitle.textContent = 'RESUME';
      if (playSub) playSub.textContent = 'RETURN TO COMBAT ZONE ALPHA';
      if (statusLabel) statusLabel.textContent = 'PAUSED';
    } else {
      if (playTitle) playTitle.textContent = 'PLAY';
      if (playSub) playSub.textContent = 'SELECT ARENA & DEPLOY';
      if (statusLabel) statusLabel.textContent = 'READY';
    }

    const btnReturn = document.getElementById('btn-return-menu');
    if (btnReturn) btnReturn.style.display = 'none';

    if (typeof window.syncMobileLayoutState === 'function') {
      window.syncMobileLayoutState();
    }
  };

  // =========================================================================
  // 5. MODALS & KEYBOARD NAVIGATION
  // =========================================================================
  window.openMenuModal = function (modalId) {
    if (modalId === 'modal-controls') {
      modalId = 'modal-options';
      window.switchSettingsTab('tab-controls');
    } else if (modalId === 'modal-options') {
      window.switchSettingsTab('tab-graphics');
    }
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add('active');
  };

  window.closeMenuModal = function (modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.remove('active');
  };

  document.querySelectorAll('.menu-modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', function (e) {
      if (e.target === this) this.classList.remove('active');
    });
  });

  window.switchSettingsTab = function (tabId) {
    document.querySelectorAll('.settings-tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.settings-tab-pane').forEach(p => p.classList.remove('active'));
    const pane = document.getElementById(tabId);
    if (pane) pane.classList.add('active');
    const btn = document.getElementById(tabId.replace('tab-', 'tabbtn-'));
    if (btn) btn.classList.add('active');
  };

  window.addEventListener('keydown', function (e) {
    const mapScreen = document.getElementById('map-select-screen');
    const isMapOpen = mapScreen && mapScreen.classList.contains('active');
    if (e.code === 'Escape') {
      const openModal = document.querySelector('.menu-modal-overlay.active');
      if (openModal) { openModal.classList.remove('active'); return; }
      if (isMapOpen) { window.closeMapSelection(); return; }
      if (window.isGameMenuOpen) {
        if (window._hasStartedGame) window.startGameFromMenu();
      } else {
        window.openGameMenu();
      }
    }
    if (window.isGameMenuOpen && (e.code === 'Enter' || e.code === 'Space')) {
      const openModal = document.querySelector('.menu-modal-overlay.active');
      if (!openModal) {
        e.preventDefault();
        if (isMapOpen) window.deployToMap('alpha');
        else window.handlePlayAction();
      }
    }
  });

  // =========================================================================
  // 6. SETTINGS CONTROLLERS & UI SYNC
  // =========================================================================
  window.applyPreset = function (preset) {
    currentSettings.preset = preset;
    if (preset === 'low') {
      currentSettings.renderScale = 0.85;
      currentSettings.anisotropy = 2;
      currentSettings.chromaticAberration = 0.0;
    } else if (preset === 'med') {
      currentSettings.renderScale = 1.0;
      currentSettings.anisotropy = 4;
      currentSettings.chromaticAberration = 0.0;
    } else if (preset === 'high') {
      currentSettings.renderScale = 1.25;
      currentSettings.anisotropy = 8;
      currentSettings.chromaticAberration = 0.0015;
    } else if (preset === 'ultra') {
      currentSettings.renderScale = 1.5;
      currentSettings.anisotropy = 16;
      currentSettings.chromaticAberration = 0.0028;
    }
    currentSettings.shadowQuality = 'off';
    currentSettings.bloomStrength = 0.0;
    saveSettings();
    window.applyAllSettings();
    updateSettingsUI();
  };

  window.setResolutionScale = function (scale) {
    currentSettings.renderScale = scale;
    currentSettings.preset = 'custom';
    saveSettings();
    window.applyAllSettings();
    updateSettingsUI();
  };

  window.setShadowQuality = function (quality) {
    currentSettings.shadowQuality = 'off';
    saveSettings();
    window.applyAllSettings();
    updateSettingsUI();
  };

  window.setBloom = function () {
    currentSettings.bloomStrength = 0.0;
    saveSettings();
    window.applyAllSettings();
    updateSettingsUI();
  };

  window.setChromaticAberration = function (val) {
    currentSettings.chromaticAberration = val;
    currentSettings.preset = 'custom';
    saveSettings();
    window.applyAllSettings();
    updateSettingsUI();
  };

  window.setAnisotropy = function (val) {
    currentSettings.anisotropy = val;
    currentSettings.preset = 'custom';
    saveSettings();
    window.applyAllSettings();
    updateSettingsUI();
  };

  window.toggleFpsCounter = function (enable) {
    currentSettings.showFps = enable;
    saveSettings();
    updateSettingsUI();
  };

  window.setMouseSensitivity = function (multiplier) {
    currentSettings.mouseSens = multiplier;
    window.gameMouseSensMultiplier = multiplier;
    saveSettings();
    updateSettingsUI();
  };

  window.setInvertPitch = function (invert) {
    currentSettings.invertY = invert;
    window.gameInvertY = invert;
    saveSettings();
    updateSettingsUI();
  };

  window.setAudioMuted = function (isMuted) {
    currentSettings.audioMuted = isMuted;
    saveSettings();
    window.applyAllSettings();
    updateSettingsUI();
  };

  window.toggleMenuAudio = function () {
    window.setAudioMuted(!currentSettings.audioMuted);
  };

  window.setMasterVolume = function (val) {
    currentSettings.masterVolume = parseInt(val, 10);
    saveSettings();
    window.applyAllSettings();
    updateSettingsUI();
  };

  window.toggleFullscreen = function () {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  window.setVisualStyle = function (style) {
    currentSettings.shadingStyle = style;
    saveSettings();
    window.applyAllSettings();
    updateSettingsUI();
  };

  window.applyAllSettings = function () {
    const app = window._app;
    if (!app) return;

    const isComic = currentSettings.shadingStyle === 'comic';
    if (app.world) {
      if (typeof app.world.setComicShading === 'function') {
        app.world.setComicShading(isComic);
      } else if (app.world.environmentController?.lightingManager) {
        app.world.environmentController.lightingManager.hatchingEnabled = isComic;
      }
    }

    if (app.renderer) {
      try {
        const safeRatio = Math.min(window.devicePixelRatio || 1, Math.min(1.0, currentSettings.renderScale || 1.0));
        app.maxRenderPixelRatio = safeRatio;
        app.renderer.setPixelRatio(safeRatio);
        app.renderer.setSize(window.innerWidth, window.innerHeight);
        if (app.renderer.shadowMap) {
          app.renderer.shadowMap.enabled = false;
          app.renderer.shadowMap.autoUpdate = false;
        }
      } catch (e) {}
    }

    if (app.bloomPass) {
      try { app.bloomPass.strength = 0.0; } catch (e) {}
    }

    if (app.chromaticAberrationIntensity) {
      try { app.chromaticAberrationIntensity.value = currentSettings.chromaticAberration; } catch (e) {}
    }

    if (app.world?.audio?.masterGain) {
      try {
        if (window.isGameMenuOpen) {
          app.world.audio.masterGain.gain.setValueAtTime(0.05, 0);
        } else {
          const vol = currentSettings.audioMuted ? 0 : (currentSettings.masterVolume / 100);
          app.world.audio.masterGain.gain.setValueAtTime(vol, 0);
        }
      } catch (e) {}
    }

    window.gameMouseSensMultiplier = currentSettings.mouseSens;
    window.gameInvertY = currentSettings.invertY;
  };

  function updateSettingsUI() {
    const isComic = currentSettings.shadingStyle === 'comic';
    document.getElementById('btn-style-pbr')?.classList.toggle('active', !isComic);
    document.getElementById('btn-style-comic')?.classList.toggle('active', isComic);
    document.getElementById('map-style-pbr')?.classList.toggle('active', !isComic);
    document.getElementById('map-style-comic')?.classList.toggle('active', isComic);
    document.getElementById('lobby-style-pbr')?.classList.toggle('active', !isComic);
    document.getElementById('lobby-style-comic')?.classList.toggle('active', isComic);

    const txtStyle = document.getElementById('txt-style-val');
    if (txtStyle) txtStyle.textContent = isComic ? 'COMIC BOOK HD (MANGA NOIR)' : 'REALISTIC HD (SMOOTH PBR)';

    ['low', 'med', 'high', 'ultra'].forEach(p => {
      document.getElementById('preset-' + p)?.classList.toggle('active', currentSettings.preset === p);
    });
    const txtPreset = document.getElementById('txt-preset-val');
    if (txtPreset) txtPreset.textContent = currentSettings.preset.toUpperCase();

    const scaleMap = { 0.75: 'btn-scale-75', 1.0: 'btn-scale-100', 1.25: 'btn-scale-125', 1.5: 'btn-scale-150' };
    Object.entries(scaleMap).forEach(([k, id]) => {
      document.getElementById(id)?.classList.toggle('active', Math.abs(currentSettings.renderScale - parseFloat(k)) < 0.05);
    });
    const txtScale = document.getElementById('txt-scale-val');
    if (txtScale) txtScale.textContent = currentSettings.renderScale + 'x';

    const fpsBadge = document.getElementById('live-fps-badge');
    if (fpsBadge) fpsBadge.style.display = currentSettings.showFps ? 'inline-flex' : 'none';
    document.getElementById('btn-fps-on')?.classList.toggle('active', currentSettings.showFps);
    document.getElementById('btn-fps-off')?.classList.toggle('active', !currentSettings.showFps);

    const sensMap = { 0.5: 'btn-sens-50', 1.0: 'btn-sens-100', 1.5: 'btn-sens-150', 2.0: 'btn-sens-200' };
    Object.entries(sensMap).forEach(([k, id]) => {
      document.getElementById(id)?.classList.toggle('active', Math.abs(currentSettings.mouseSens - parseFloat(k)) < 0.1);
    });
    const txtSens = document.getElementById('txt-sens-val');
    if (txtSens) txtSens.textContent = currentSettings.mouseSens + 'x';

    document.getElementById('btn-invert-off')?.classList.toggle('active', !currentSettings.invertY);
    document.getElementById('btn-invert-on')?.classList.toggle('active', currentSettings.invertY);
    const txtInv = document.getElementById('txt-invert-val');
    if (txtInv) txtInv.textContent = currentSettings.invertY ? 'INVERTED (ON)' : 'NORMAL (OFF)';

    document.getElementById('btn-audio-on')?.classList.toggle('active', !currentSettings.audioMuted);
    document.getElementById('btn-audio-off')?.classList.toggle('active', currentSettings.audioMuted);
    const optTxtAud = document.getElementById('opt-txt-audio');
    if (optTxtAud) optTxtAud.textContent = currentSettings.audioMuted ? 'MUTED' : 'ENABLED';
    const homeAudBtn = document.getElementById('lobby-audio-btn');
    if (homeAudBtn) homeAudBtn.textContent = currentSettings.audioMuted ? 'SFX: MUTED' : 'SFX: ON';
    const sliderVol = document.getElementById('slider-volume');
    if (sliderVol) sliderVol.value = currentSettings.masterVolume;
    const txtVol = document.getElementById('txt-vol-val');
    if (txtVol) txtVol.textContent = currentSettings.masterVolume + '%';
  }

  // =========================================================================
  // 7. REAL-TIME HUD TELEMETRY & FPS COUNTER (PAUSED IN MENUS)
  // =========================================================================
  let _cachedSpeedEl = null, _cachedGearEl = null, _cachedHeadingEl = null, _cachedBarEl = null, _cachedArmorEl = null, _cachedReloadEl = null;
  let _lastKmh = -1, _lastGear = '', _lastDeg = -1, _lastPct = -1, _lastReloadReady = true;

  function updateHudTelemetry() {
    requestAnimationFrame(updateHudTelemetry);
    if (window.isGameMenuOpen) return;

    if (!_cachedReloadEl) _cachedReloadEl = document.querySelector('#tank-reload-status');
    if (!_cachedSpeedEl) _cachedSpeedEl = document.querySelector('#tank-speed-val');
    if (!_cachedGearEl) _cachedGearEl = document.querySelector('#tank-gear-val');
    if (!_cachedHeadingEl) _cachedHeadingEl = document.querySelector('#tank-heading-val');
    if (!_cachedBarEl) _cachedBarEl = document.querySelector('#tank-hp-bar');
    if (!_cachedArmorEl) _cachedArmorEl = document.querySelector('#tank-armor-txt');

    if (reloadTimer > 0) {
      reloadTimer -= 0.016;
      _lastReloadReady = false;
      if (reloadTimer <= 0) {
        reloadTimer = 0;
        if (_cachedReloadEl) {
          _cachedReloadEl.textContent = '● LOADED & READY';
          _cachedReloadEl.style.color = '#34d399';
          _lastReloadReady = true;
        }
      }
    }

    try {
      const app = window._app;
      const body = app?.world?.physicsWorld?.robotRigidBody;
      if (!body) return;

      const linvel = body.linvel();
      const kmh = Math.round(Math.hypot(linvel.x, linvel.z) * 3.6);
      if (kmh !== _lastKmh && _cachedSpeedEl) {
        _lastKmh = kmh;
        _cachedSpeedEl.textContent = kmh + ' ';
      }

      let gearText = '1ST', gearColor = '#34d399';
      if (kmh < 2) gearText = 'NEUT';
      else if (isBoosting || window.__mobileDriveState?.boost || kmh > 36) {
        gearText = 'BOOST';
        gearColor = '#fbbf24';
      } else if (kmh < 15) gearText = '1ST';
      else if (kmh < 26) gearText = '2ND';
      else gearText = '3RD';

      if (gearText !== _lastGear && _cachedGearEl) {
        _lastGear = gearText;
        _cachedGearEl.textContent = gearText;
        _cachedGearEl.style.color = gearColor;
      }

      const rot = body.rotation();
      const yaw = Math.atan2(2 * (rot.w * rot.y + rot.x * rot.z), 1 - 2 * (rot.y * rot.y + rot.z * rot.z));
      const deg = Math.round((yaw * 180 / Math.PI + 360) % 360);
      if (deg !== _lastDeg && _cachedHeadingEl) {
        _lastDeg = deg;
        _cachedHeadingEl.textContent = String(deg).padStart(3, '0') + '°';
      }

      const robot = app.world.robot;
      if (robot) {
        const hp = typeof robot.health === 'number' ? robot.health : 100;
        const maxHp = typeof robot.maxHealth === 'number' ? robot.maxHealth : 100;
        const pct = Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100)));
        if (pct !== _lastPct) {
          _lastPct = pct;
          if (_cachedBarEl) _cachedBarEl.style.width = pct + '%';
          if (_cachedArmorEl) _cachedArmorEl.textContent = 'ARMOR: ' + pct + '%';
        }
      }
    } catch (e) {}
  }

  let _fpsFrameCount = 0, _fpsLastTime = performance.now();
  function runFpsMonitorLoop() {
    requestAnimationFrame(runFpsMonitorLoop);
    if (window.isGameMenuOpen) {
      _fpsFrameCount = 0;
      _fpsLastTime = performance.now();
      return;
    }
    _fpsFrameCount++;
    const now = performance.now();
    if (now - _fpsLastTime >= 400) {
      const fps = Math.round((_fpsFrameCount * 1000) / (now - _fpsLastTime));
      const el = document.getElementById('live-fps-val');
      if (el) el.textContent = fps;
      _fpsFrameCount = 0;
      _fpsLastTime = now;
    }
  }

  requestAnimationFrame(updateHudTelemetry);
  requestAnimationFrame(runFpsMonitorLoop);
  setTimeout(updateSettingsUI, 50);
})();
