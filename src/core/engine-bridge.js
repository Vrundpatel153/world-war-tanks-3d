import { a as engineEvents } from '../../assets/BW6YWG0R.js';

/**
 * Clean facade bridging the prebuilt Three.js / Rapier simulation bundle
 * with the game UI, audio, camera, mobile controls, and environment dresser.
 */

export class EngineBridge {
  constructor(settingsStore, foliageManager = null) {
    this.settings = settingsStore;
    this.foliage = foliageManager;
    this.hasInitialized = false;
    this.hasStartedGame = false;
    this.selectedMapId = 'alpha';
    this.selectedArenaTheme = 'alpha'; // 'alpha' | 'nightfall'
    this.isMenuOpen = true;
    this.isBoosting = false;
    this.autoHullAlign = true;
    window.__wwtAutoHullAlign = true;

    this._baseReloadSec = 0.25;
    this._overdriveUntilMs = 0;
    this._reloadSeconds = 0;
    this.magSize = 6;
    this.magAmmo = 6;
    this.reserveAmmo = Infinity;
    this.magReloadDuration = 1.65;
    this.magReloadRemaining = 0;
    this.isReloadingMag = false;
    this._readyCallbacks = new Set();
    this._menuCallbacks = new Set();
    this._fireCallbacks = new Set();
    this._bootRafId = null;
    this._clickAudio = null;
    this._contextBound = false;

    window.isGameMenuOpen = true;
    window._hasStartedGame = false;
    window._hasEngineInitialized = false;
    window._hasDismissedLoader = false;
    document.body.classList.add('in-menu-mode');

    this.settings.subscribe(() => this.applySettings());
    window.addEventListener('keydown', ev => {
      if (ev.code === 'KeyR' && !ev.repeat && !this.isMenuOpen && !window.__wwtChatOpen) {
        const t = ev.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
        this.startMagazineReload();
      } else if (ev.code === 'KeyC' && !ev.repeat && !this.isMenuOpen && !window.__wwtChatOpen) {
        const t = ev.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
        this.toggleAutoHullAlign();
      }
    });
    this._bindLifecycleGuards();
  }

  _bindLifecycleGuards() {
    const clearTransientInputs = () => {
      this.isBoosting = false;
    this.autoHullAlign = true;
    window.__wwtAutoHullAlign = true;
      document.body.classList.remove('is-boosting');
      if (this.app?.controller?.keyPressed) {
        this.app.controller.keyPressed.clear();
        this.app.controller.isInputDirty = true;
      }
      if (window.__mobileDriveState) {
        window.__mobileDriveState.forward = false;
        window.__mobileDriveState.backward = false;
        window.__mobileDriveState.left = false;
        window.__mobileDriveState.right = false;
        window.__mobileDriveState.boost = false;
        window.__mobileDriveState.throttle = 0;
        window.__mobileDriveState.steer = 0;
      }
    };

    window.addEventListener('blur', clearTransientInputs);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        clearTransientInputs();
      } else {
        this.app?.time?.resetFrameDelta?.();
      }
    });
  }

  warmActiveScene(includePools = true) {
    try {
      const cfg = this.settings.state;
      const isUltraLow = cfg.preset === 'potato' || cfg.preset === 'low';
      const sc = this.app?.world?.scene || this.app?.scene;
      if (!sc) return;
      if (includePools) {
        window.__wwt?.vfxPool?.ensureScene?.(sc);
        if (this.app?.world?.robot) {
          window.__wwtSurfaceSolver?.ensureAreaIndex?.(this.app.world.robot);
        }
      }
      if (isUltraLow) return; // Defer multi-pass burst shader compilation on Intel UHD / low-end GPUs so startup never stalls!
      const rdr = this.app?.renderer?.instance || this.app?.renderer;
      const cam = this.app?.camera?.activeInstance || this.app?.camera?.instance;
      if (!rdr || !cam || (typeof rdr.compile !== 'function' && typeof rdr.compileAsync !== 'function')) return;

      const fwd = cam.getWorldDirection ? cam.getWorldDirection(new cam.position.constructor()) : null;
      const warmX = cam.position.x + (fwd ? fwd.x * 6 : 0);
      const warmY = cam.position.y + (fwd ? fwd.y * 6 : 0);
      const warmZ = cam.position.z + (fwd ? fwd.z * 6 : -6);

      const restoreVis = [];
      const tempShow = (obj, moveToFrustum = true) => {
        if (!obj) return;
        restoreVis.push({
          obj,
          vis: obj.visible,
          pos: moveToFrustum && obj.position ? obj.position.clone() : null,
          scl: moveToFrustum && obj.scale ? obj.scale.clone() : null
        });
        if (moveToFrustum && obj.position) obj.position.set(warmX, warmY, warmZ);
        if (moveToFrustum && obj.scale) obj.scale.setScalar(0.0001);
        obj.visible = true;
      };

      const restoreOpacities = [];
      if (includePools) {
        const bm = this.app?.world?.bulletSystem;
        const vfx = window.__wwt?.vfxPool;
        tempShow(this.app?.world?.boostEngine?.mesh);
        for (const key of ['DEFAULT', 'FODDER', 'BOSS']) {
          const b0 = bm?.pools?.[key]?.[0];
          if (b0) {
            tempShow(b0.mesh);
            if (b0.mesh?.traverse) b0.mesh.traverse(ch => tempShow(ch, false));
            tempShow(b0.trailMesh || b0.trail);
          }
        }
        tempShow(bm?.particlePool?.[0]?.sprite);
        for (const mf of [bm?.muzzleFlash, bm?.fodderMuzzleFlash, bm?.bossMuzzleFlash]) {
          if (mf?.mesh) {
            tempShow(mf.mesh);
            if (mf.slots?.[0]?.group) tempShow(mf.slots[0].group, false);
            if (mf.slots?.[0]?.states) {
              for (const st of mf.slots[0].states) {
                tempShow(st?.mesh, false);
                if (st?.material && st.material.opacity === 0) {
                  restoreOpacities.push({ mat: st.material, op: 0 });
                  st.material.opacity = 0.01;
                }
              }
            }
          }
        }
        const exSys = this.app?.world?.explosionSystem;
        if (exSys?.effects) {
          for (const ef of exSys.effects) {
            if (ef?.mesh) tempShow(ef.mesh);
            if (ef?.group) tempShow(ef.group);
            if (ef?.pyramidPools) {
              ef.pyramidPools.forEach(p => p?.meshes?.forEach(m => tempShow(m)));
            }
            if (ef?.batches) {
              ef.batches.forEach(b => tempShow(b?.mesh, false));
            }
          }
        }
        const smSys = this.app?.world?.smokeSystem;
        if (smSys?.mesh) tempShow(smSys.mesh);
        if (smSys?.group) tempShow(smSys.group);
        tempShow(vfx?._tracerPool?.[0]?.mesh);
        tempShow(vfx?._explosionPool?.[0]?.mesh);
        tempShow(vfx?._dustPool?.[0]?.mesh);
        const sp = window.__wwt?.soloPatrol;
        if (sp?.enemies?.length) {
          for (const en of sp.enemies) tempShow(en.root);
        }
      }

      if (typeof rdr.compile === 'function') {
        rdr.compile(sc, cam);
      }
      if (typeof rdr.render === 'function') {
        rdr.render(sc, cam);
      }

      for (const it of restoreOpacities) {
        it.mat.opacity = it.op;
      }

      for (const it of restoreVis) {
        it.obj.visible = it.vis;
        if (it.pos && it.obj.position) it.obj.position.copy(it.pos);
        if (it.scl && it.obj.scale) it.obj.scale.copy(it.scl);
      }
    } catch {}
  }

  _bindCanvasContextHandlers() {
    if (this._contextBound) return;
    const canvas = document.getElementById('webgl');
    if (!canvas) return;
    this._contextBound = true;

    canvas.addEventListener('webglcontextlost', ev => {
      ev.preventDefault();
      this.isBoosting = false;
    this.autoHullAlign = true;
    window.__wwtAutoHullAlign = true;
      console.warn('[WebGL] Context lost — pausing until GPU restores context');
      let banner = document.getElementById('ww-context-lost-banner');
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'ww-context-lost-banner';
        banner.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(8,12,18,0.88);color:#f8fafc;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif;gap:10px;text-align:center;padding:24px;';
        banner.innerHTML = '<div style="font-size:18px;font-weight:800;color:#fbbf24;letter-spacing:0.08em">GRAPHICS CONTEXT INTERRUPTED</div><div style="font-size:13px;color:#cbd5e1;max-width:360px">Recovering GPU WebGL pipeline automatically...</div>';
        document.body.appendChild(banner);
      }
      banner.style.display = 'flex';
    }, false);

    canvas.addEventListener('webglcontextrestored', () => {
      console.info('[WebGL] Context restored — reapplying settings');
      const banner = document.getElementById('ww-context-lost-banner');
      if (banner) banner.style.display = 'none';
      this.app?.time?.resetFrameDelta?.();
      this.applySettings();
      this.setArenaTheme(this.selectedArenaTheme);
    }, false);
  }

  get app() {
    return window._app || null;
  }

  get isReady() {
    const app = this.app;
    return Boolean(
      app &&
      app.startup &&
      app.startup.isReady &&
      app.world &&
      app.world.robot &&
      app.world.robotControl &&
      app.world.camera &&
      app.renderer?.info?.render?.calls > 0
    );
  }

  onReady(fn) {
    this._readyCallbacks.add(fn);
    if (this.hasInitialized) fn();
    return () => this._readyCallbacks.delete(fn);
  }

  onMenuChange(fn) {
    this._menuCallbacks.add(fn);
    return () => this._menuCallbacks.delete(fn);
  }

  onFire(fn) {
    this._fireCallbacks.add(fn);
    return () => this._fireCallbacks.delete(fn);
  }

  startBootWatch(onProgress) {
    const tick = () => {
      if (this.hasInitialized) return;
      if (typeof onProgress === 'function') {
        onProgress(this._readBootProgress());
      }
      if (this.isReady) {
        this._completeStartup();
        return;
      }
      this._bootRafId = requestAnimationFrame(tick);
    };
    this._bootRafId = requestAnimationFrame(tick);
  }

  _readBootProgress() {
    const app = this.app;
    if (!app) return { pct: 10, label: 'INITIALIZING RENDERER...' };
    let pct = 15;
    let label = 'INITIALIZING RENDERER...';
    if (app.world && !app.startup?.isReady) {
      pct = 55;
      label = 'BUILDING BATTLEGROUND & PHYSICS...';
    }
    if (app.startup && typeof app.startup.currentProgress === 'number') {
      pct = Math.max(pct, Math.min(96, Math.round(app.startup.currentProgress * 100)));
    }
    if (app.startup?.isReady) {
      pct = 98;
      label = 'FINALIZING HANGAR VIEW...';
    }
    if (this.isReady) {
      pct = 100;
      label = 'COMBAT READY';
    }
    return { pct, label };
  }

  _completeStartup() {
    if (this.hasInitialized) return;
    this.hasInitialized = true;
    window._hasEngineInitialized = true;
    if (this._bootRafId) cancelAnimationFrame(this._bootRafId);

    const canvas = document.getElementById('webgl');
    if (canvas) {
      canvas.style.opacity = '1';
      canvas.style.visibility = 'visible';
    }

    this._ensureCrosshairElement();
    this._neutralizeIntroAutoFire();
    this._bindCanvasContextHandlers();

    if (this.app?.controller) {
      this.app.controller.inputEnabled = false;
    }

    // Build scaled terrain-grounded boulders & wildflowers before hangar opens
    if (this.foliage && this.app?.world) {
      this.foliage.mount(this.app.world, this.settings.state.foliageDensity).catch(err => {
        console.warn('[StylizedFoliage] non-fatal mount skip:', err);
      });
    }

    this.applySettings();
    this.warmActiveScene(true);

    if (!this.hasStartedGame) {
      this.openMenu();
      // Frame Hangar camera on the 3D tank and play its signature jump-flip once loader clears
      const cam = this.app?.camera;
      if (cam) {
        cam._orbitYaw = 5.15;
        cam._targetOrbitYaw = 5.15;
        cam._orbitPitch = 0.20;
        cam._targetOrbitPitch = 0.20;
        cam._orbitDistance = 5.4;
        cam._targetOrbitDistance = 5.4;
      }
      // Let native initSpawnAnimation() play its smooth signature jump-flip undisturbed;
      // only restore scale cleanly after 2.6s if startup:ready was somehow skipped.
      setTimeout(() => {
        if (!this.hasStartedGame && this.isMenuOpen) {
          const r = this.app?.world?.robot;
          if (r?.model?.default && !r.isJoyActive && !r.spawnTween?.isActive?.() && r.model.default.scale.x < 0.05) {
            r.model.default.visible = true;
            r.model.default.scale.setScalar(0.9);
            r.model.default.position.set(0, r.modelGroundOffsetY || 0, 0);
            r.model.default.quaternion.identity();
          }
        }
      }, 2600);
    }

    for (const fn of this._readyCallbacks) {
      try { fn(); } catch (err) { console.error(err); }
    }
  }

  _ensureCrosshairElement() {
    if (document.getElementById('aim-circle')) return;
    const aim = document.createElement('div');
    aim.id = 'aim-circle';
    aim.className = 'aim-circle aim-tone-dark';
    aim.setAttribute('aria-hidden', 'true');
    aim.innerHTML =
      '<div class="aim-visual">' +
      '<div class="aim-dot"></div>' +
      '<div class="aim-part aim-top"></div>' +
      '<div class="aim-part aim-bottom"></div>' +
      '<div class="aim-part aim-left"></div>' +
      '<div class="aim-part aim-right"></div>' +
      '</div>';
    document.body.appendChild(aim);
  }

  _neutralizeIntroAutoFire() {
    const intro = this.app?.intro;
    if (!intro) return;
    try {
      intro.stopIntroShooting?.();
      if (intro.introShootTimer) {
        intro.introShootTimer.kill?.();
        intro.introShootTimer = null;
      }
      intro.state = 'done';
    } catch {}
  }

  applySettings() {
    const app = this.app;
    if (!app) return;
    const cfg = this.settings.state;
    const isComic = cfg.shadingStyle === 'comic';

    if (app.world) {
      if (typeof app.world.setComicShading === 'function') {
        app.world.setComicShading(isComic);
      } else if (app.world.environmentController?.lightingManager) {
        app.world.environmentController.lightingManager.hatchingEnabled = isComic;
      }
    }

    if (this.foliage) {
      this.foliage.applyConfig(cfg.foliageDensity, cfg.shadingStyle);
    }

    if (app.world?.grass?.setGrassMode) {
      try { app.world.grass.setGrassMode(cfg.foliageDensity); } catch {}
    }

    // Optimize expensive environmental extras on Potato/Low GPUs
    const isPotato = cfg.preset === 'potato';
    const isLowTier = isPotato || cfg.preset === 'low';
    try {
      if (app.world?.windLeaves?.mesh) app.world.windLeaves.mesh.visible = !isPotato;
      if (app.world?.chimney?.batch?.mesh) app.world.chimney.batch.mesh.visible = !isPotato;
      const cam = app.camera?.instance || app.world?.camera?.instance;
      if (cam && cam.isPerspectiveCamera) {
        const wantFar = isPotato ? 155 : (isLowTier ? 215 : 340);
        if (Math.abs(cam.far - wantFar) > 5) {
          cam.far = wantFar;
          cam.updateProjectionMatrix();
        }
      }
    } catch {}

    if (app.renderer) {
      try {
        const scale = Math.max(0.45, Math.min(1.5, Number(cfg.renderScale) || 1.0));
        const dpr = scale <= 1.0 ? scale : Math.min(window.devicePixelRatio || 1, scale);
        app.maxRenderPixelRatio = scale;
        app.renderer.setPixelRatio(dpr);
        app.renderer.setSize(window.innerWidth, window.innerHeight);
        const enableShadows = typeof cfg.shadows === 'boolean' ? cfg.shadows : (cfg.preset === 'high' || cfg.preset === 'ultra');
        if (app.renderer.shadowMap) {
          app.renderer.shadowMap.enabled = enableShadows;
          app.renderer.shadowMap.autoUpdate = false;
          if (enableShadows) app.renderer.shadowMap.needsUpdate = true;
        }
        engineEvents.emit('settings:quality-changed', { highQuality: enableShadows });
      } catch {}
    }

    if (app.bloomPass) {
      try {
        const wantBloom = Boolean(cfg.bloom) || cfg.preset === 'high' || cfg.preset === 'ultra';
        const val = wantBloom ? (cfg.preset === 'ultra' ? 0.22 : 0.14) : 0.0;
        if (typeof app.bloomPass.strength === 'object' && app.bloomPass.strength !== null) {
          app.bloomPass.strength.value = val;
        }
      } catch {}
    }
    if (app.chromaticAberrationIntensity) {
      try { app.chromaticAberrationIntensity.value = cfg.chromaticAberration; } catch {}
    }

    this._syncAudioGain();
  }

  setArenaTheme(themeId = 'alpha') {
    this.selectedArenaTheme = themeId === 'nightfall' ? 'nightfall' : 'alpha';
    const label = this.selectedArenaTheme === 'nightfall' ? 'REFINERY NIGHTFALL' : 'COMBAT ZONE ALPHA';
    const hudArena = document.getElementById('hud-arena-name');
    if (hudArena) hudArena.textContent = label;
    const lobbyArena = document.getElementById('lobby-arena-name');
    if (lobbyArena) lobbyArena.textContent = label;

    const env = this.app?.world?.environmentController;
    if (!env?.cycle) return;
    try {
      env.dayNightCyclesEnabled = false;
      env.cycle.isPlaying = false;
      env.cycle.progress = this.selectedArenaTheme === 'nightfall' ? 0.56 : 0.08;
      env.cycle.absoluteProgress = env.cycle.progress;
      env.update(0);
    } catch {}
  }

  setWeaponProfile({ reloadSec = 0.25 } = {}) {
    this._baseReloadSec = Math.max(0.12, Math.min(1.0, Number(reloadSec) || 0.25));
    const bm = this.app?.world?.bulletSystem;
    if (bm) bm.fireRate = this._baseReloadSec;
  }

  triggerOverdrive(durationMs = 8000) {
    this._overdriveUntilMs = Math.max(this._overdriveUntilMs, performance.now() + durationMs);
  }

  _syncAudioGain() {
    const gain = this.app?.world?.audio?.masterGain;
    if (!gain) return;
    const cfg = this.settings.state;
    try {
      const targetVol = this.isMenuOpen ? 0.05 : (cfg.audioMuted ? 0 : cfg.masterVolume / 100);
      gain.gain.setValueAtTime(targetVol, 0);
    } catch {}
  }

  requestPointerLock() {
    const el = document.getElementById('webgl');
    if (!el || document.pointerLockElement === el || window.__mobileProControlsActive) return;
    try {
      const p = el.requestPointerLock?.();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
  }

  startGame(mapId = this.selectedMapId) {
    if (!this.isReady) return;
    this.selectedMapId = mapId || 'alpha';
    window.selectedMapId = this.selectedMapId;
    this.setArenaTheme(this.selectedMapId);
    const isFirstDeploy = !this.hasStartedGame;
    this.isMenuOpen = false;
    this.hasStartedGame = true;
    window.isGameMenuOpen = false;
    window._hasStartedGame = true;
    document.body.classList.remove('in-menu-mode');

    this._playUiClick();

    const app = this.app;
    if (app) {
      window.__wwtSurfaceSolver?.resetSmoothing?.();
      app.time?.resetFrameDelta?.();
      app.time?.setTimeScale?.(1);
      app.world?.time?.setTimeScale?.(1);
      if (app.controller) app.controller.inputEnabled = true;
      if (app.world?.controller) app.world.controller.inputEnabled = true;
      if (isFirstDeploy) {
        this.resetAmmo();
        window.__wwt?.equipment?.resetForMatch?.();
      }

      const pw = app.world?.physicsWorld;
      if (pw) {
        pw.enabled = true;
        if (pw.robotRigidBody) {
          if (pw.robotRigidBody.bodyType && pw.robotRigidBody.bodyType() !== 0) {
            pw.robotRigidBody.setBodyType(0, true);
          }
          pw.robotRigidBody.wakeUp();
        }
      }

      const cam = app.camera || app.world?.camera;
      if (cam) {
        if (cam.introCamera) {
          cam.introCamera.active = false;
          cam.introCamera.zoomScale = 1;
          cam.introCamera.targetZoomScale = 1;
        }
        cam.introCenterOffset?.set?.(0, 0, 0);
        cam.introPan?.set?.(0, 0, 0);
        cam.canFollowMouse = true;
        cam._lastPointerX = 0;
        cam._lastPointerY = 0;
        cam._targetOrbitPitch = 0.16;
        cam._targetOrbitDistance = 6.8;

        if (!cam._deployedOnce && app.world?.robotControl) {
          cam._deployedOnce = true;
          const dir = app.world.robotControl.getDirection();
          if (dir) {
            const yawBehind = Math.atan2(-dir.x, -dir.z);
            cam._targetOrbitYaw = yawBehind;
            cam._orbitYaw = yawBehind;
          }
        }
      }
    }

    this._syncAudioGain();
    this._notifyMenuState();
    this.warmActiveScene(true);
    this.requestPointerLock();
  }

  openMenu() {
    this.isMenuOpen = true;
    window.isGameMenuOpen = true;
    document.body.classList.add('in-menu-mode');

    try { document.exitPointerLock?.(); } catch {}

    const app = this.app;
    if (app) {
      app.time?.setTimeScale?.(1);
      if (app.controller) app.controller.inputEnabled = false;
      if (app.world) {
        app.world.time?.setTimeScale?.(1);
        if (app.world.controller) app.world.controller.inputEnabled = false;
        if (app.world.physicsWorld) app.world.physicsWorld.enabled = false;
      }
    }

    this._syncAudioGain();
    this._notifyMenuState();
  }

  _notifyMenuState() {
    for (const fn of this._menuCallbacks) {
      try { fn(this.isMenuOpen, this.hasStartedGame); } catch (err) { console.error(err); }
    }
  }

  _playUiClick() {
    const s = this.settings.state;
    if (s.audioMuted || s.sfxEnabled === false) return;
    try {
      if (!this._clickAudio) {
        this._clickAudio = new Audio('/assets/audio/ui/cta-button-click.mp3');
      }
      const vol = ((s.masterVolume ?? 100) / 100) * ((s.sfxVolume ?? 100) / 100);
      this._clickAudio.volume = Math.max(0, Math.min(1, 0.4 * vol));
      this._clickAudio.currentTime = 0;
      this._clickAudio.play().catch(() => {});
    } catch {}
  }

  toggleAutoHullAlign() {
    this.autoHullAlign = !this.autoHullAlign;
    window.__wwtAutoHullAlign = this.autoHullAlign;
    this._playUiClick();
    const btn = document.getElementById('btn-auto-hull');
    if (btn) {
      btn.textContent = `AUTO-HULL [C]: ${this.autoHullAlign ? 'ON' : 'OFF'}`;
      btn.style.color = this.autoHullAlign ? '#a3e635' : '#94a3b8';
      btn.style.borderColor = this.autoHullAlign ? 'rgba(163,230,53,0.45)' : 'rgba(148,163,184,0.3)';
    }
    return this.autoHullAlign;
  }

  resetAmmo() {
    this.magAmmo = this.magSize;
    this.reserveAmmo = Infinity;
    this.isReloadingMag = false;
    this.magReloadRemaining = 0;
    this._reloadSeconds = 0;
  }

  addReserveAmmo(amount = 6) {
    if (!Number.isFinite(this.reserveAmmo)) return;
    this.reserveAmmo = Math.min(60, this.reserveAmmo + Math.max(0, Number(amount) || 0));
  }

  startMagazineReload() {
    if (this.isMenuOpen || this.isReloadingMag) return false;
    const eq = window.__wwt?.equipment;
    if (eq && eq.activeWeapon !== 'normal' && eq.weaponAmmo > 0) return false;
    if (this.magAmmo >= this.magSize) return false;
    const isOverdrive = performance.now() < this._overdriveUntilMs;
    this.isReloadingMag = true;
    this.magReloadRemaining = isOverdrive ? 0.95 : this.magReloadDuration;
    this._playUiClick();
    return true;
  }

  consumeShotFromEngine() {
    if (this.isMenuOpen || this._reloadSeconds > 0) return false;
    const eq = window.__wwt?.equipment;
    const activeWep = eq?.activeWeapon || 'normal';
    const isSpecialWeapon = (activeWep === 'sniper' || activeWep === 'shotgun') && (eq?.weaponAmmo || 0) > 0;

    if (!isSpecialWeapon) {
      if (this.isReloadingMag) return false;
      if (this.magAmmo <= 0) {
        this.startMagazineReload();
        return false;
      }
    }

    const isOverdrive = performance.now() < this._overdriveUntilMs;
    const baseSec = activeWep === 'sniper' ? 0.55 : (activeWep === 'shotgun' ? 0.42 : this._baseReloadSec);
    const effectiveReload = isOverdrive ? Math.max(0.11, baseSec * 0.5) : baseSec;
    this._reloadSeconds = effectiveReload;

    if (!isSpecialWeapon) {
      this.magAmmo = Math.max(0, this.magAmmo - 1);
      if (this.magAmmo === 0) {
        this.startMagazineReload();
      }
    }

    try {
      const bm = this.app?.world?.bulletSystem;
      if (bm) bm.fireRate = effectiveReload;
      const turret = this.app?.world?.robot?.model?.turret;
      if (turret) {
        const wp = turret.getWorldPosition(this._tmpLightPos ||= new turret.position.constructor());
        window.__wwt?.vfxPool?.pulseMuzzleLight?.(wp, isOverdrive ? 8.5 : 5.5);
      }
    } catch {}

    for (const fn of this._fireCallbacks) {
      try { fn(this._reloadSeconds); } catch {}
    }
    return true;
  }

  fireCannon() {
    if (this.isMenuOpen || this._reloadSeconds > 0) return false;
    const eq = window.__wwt?.equipment;
    const isSpecialWeapon = eq && (eq.activeWeapon === 'sniper' || eq.activeWeapon === 'shotgun') && eq.weaponAmmo > 0;
    if (!isSpecialWeapon) {
      if (this.isReloadingMag) return false;
      if (this.magAmmo <= 0) {
        this.startMagazineReload();
        return false;
      }
    }
    try {
      const bm = this.app?.world?.bulletSystem;
      if (bm) {
        bm.shootCooldown = 0;
        bm.sequenceState.isShooting = false;
        bm.handleBurstShot?.();
        return true;
      }
    } catch {}
    return this.consumeShotFromEngine();
  }

  stepReload(deltaSec) {
    if (this._reloadSeconds > 0) {
      this._reloadSeconds = Math.max(0, this._reloadSeconds - deltaSec);
    }
    if (this.isReloadingMag) {
      this.magReloadRemaining = Math.max(0, this.magReloadRemaining - deltaSec);
      if (this.magReloadRemaining <= 0) {
        this.magAmmo = this.magSize;
        this.isReloadingMag = false;
      }
    }
    return this._reloadSeconds;
  }

  get reloadSeconds() {
    return this._reloadSeconds;
  }

  alignTurretToHull() {
    const cam = this.app && (this.app.camera || this.app.world?.camera);
    const rc = this.app?.world?.robotControl;
    if (!cam || !rc || typeof rc.getDirection !== 'function') return;

    const dir = rc.getDirection();
    const hullYaw = Math.atan2(-dir.x, -dir.z);
    const curYaw = cam._targetOrbitYaw || 0;
    let diff = hullYaw - curYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    cam._targetOrbitYaw = curYaw + diff;
    cam._targetOrbitPitch = 0.16;
    cam._userLookTimer = 4.0;
  }
}
