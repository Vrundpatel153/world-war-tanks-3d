/**
 * Pro Mobile Landscape Touch Controls & Portrait Rotate Gate.
 * Supports 3 live-switchable driving layouts while aiming the 360 turret independently:
 *   1. 'dpad'    : 8-Way Tactical WASD Cross D-Pad (with diagonal thumb sliding)
 *   2. 'buttons' : Car Split Controls (LEFT / RIGHT steer paddles + GAS / REV pedals)
 *   3. 'stick'   : Car-tuned Pro Analog Joystick (straight corridor + progressive curve)
 * Action buttons handle both instant pointerdown (touch) and debounced click fallback
 * so emulated mouse clicks and accessibility activation work reliably too.
 */

export class MobileInputController {
  constructor(bridge, settingsStore) {
    this.bridge = bridge;
    this.settings = settingsStore;

    this._dpadPointerId = null;
    this._stickPointerId = null;
    this._stickOriginX = 0;
    this._stickOriginY = 0;
    this._lookPointerId = null;
    this._lookLastX = 0;
    this._lookLastY = 0;
    this._buttonPointers = new Map();
    this._fireInterval = null;
    this._lastActionPointerMs = new WeakMap();

    window.__useProMobileHUD = true;
    window.__mobileDriveState = {
      active: false,
      mode: this.settings.mobileMode,
      forward: false,
      backward: false,
      left: false,
      right: false,
      throttle: 0,
      steer: 0,
      boost: false
    };
  }

  mount() {
    this._bindLandscapeGate();
    this._bindModeBar();
    this._bindDpad();
    this._bindCarButtons();
    this._bindJoystick();
    this._bindLookZone();
    this._bindActionCluster();

    this.settings.subscribe(() => this._applyModeUI(this.settings.mobileMode));

    window.addEventListener('resize', () => this.syncLayout());
    window.addEventListener('orientationchange', () => setTimeout(() => this.syncLayout(), 80));
    screen?.orientation?.addEventListener?.('change', () => this.syncLayout());

    this._applyModeUI(this.settings.mobileMode);
    this.syncLayout();
  }

  setMode(mode) {
    this.clearDriveInputs();
    this.settings.setMobileMode(mode);
  }

  isTouchCapable() {
    if (window.matchMedia?.('(pointer: coarse)').matches) return true;
    if (navigator.maxTouchPoints > 0) return true;
    return /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry/i.test(navigator.userAgent || '');
  }

  isPortrait() {
    return window.innerHeight > window.innerWidth;
  }

  syncLayout() {
    const mobile = this.isTouchCapable();
    window.__mobileProControlsActive = mobile;
    document.body.classList.toggle('is-mobile-device', mobile);
    document.body.classList.toggle('mobile-controls-visible', mobile);
    this._applyModeUI(this.settings.mobileMode);

    const gate = document.getElementById('mobile-rotate-gate');
    if (gate) {
      gate.classList.toggle('active', mobile && this.isPortrait());
    }

    if (!mobile || this.isPortrait() || this.bridge.isMenuOpen) {
      this.clearDriveInputs();
      window.__mobileDriveState.boost = false;
      document.getElementById('mob-btn-boost')?.classList.remove('is-active');
    }
  }

  clearDriveInputs() {
    this._dpadPointerId = null;
    this._stickPointerId = null;
    this._buttonPointers.clear();

    const st = window.__mobileDriveState;
    st.active = false;
    st.forward = false;
    st.backward = false;
    st.left = false;
    st.right = false;
    st.throttle = 0;
    st.steer = 0;

    [
      'mob-dpad-up', 'mob-dpad-down', 'mob-dpad-left', 'mob-dpad-right',
      'mob-btn-left', 'mob-btn-right', 'mob-btn-gas', 'mob-btn-rev'
    ].forEach(id => document.getElementById(id)?.classList.remove('is-pressed'));

    const base = document.getElementById('mob-stick-base');
    const knob = document.getElementById('mob-stick-knob');
    if (base) {
      base.classList.remove('is-active');
      base.style.left = '';
      base.style.top = '';
      base.style.bottom = '';
    }
    if (knob) {
      knob.style.transform = 'translate3d(0px, 0px, 0px)';
    }
  }

  _applyModeUI(mode) {
    window.__mobileDriveState.mode = mode;
    document.body.setAttribute('data-mob-mode', mode);

    document.querySelectorAll('.mob-mode-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-mob-mode') === mode);
    });

    const labelMap = { dpad: 'D-PAD (WASD)', buttons: 'L / R + PEDALS', stick: 'PRO JOYSTICK' };
    const txt = document.getElementById('txt-mob-mode-val');
    if (txt) txt.textContent = labelMap[mode] || mode.toUpperCase();

    ['dpad', 'buttons', 'stick'].forEach(m => {
      document.getElementById('btn-mob-mode-' + m)?.classList.toggle('active', m === mode);
    });
  }

  _bindLandscapeGate() {
    const lockBtn = document.getElementById('btn-lock-landscape');
    if (!lockBtn) return;
    lockBtn.addEventListener('click', () => {
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().then(() => {
          screen.orientation?.lock?.('landscape').catch(() => {});
        }).catch(() => {});
      } else {
        screen.orientation?.lock?.('landscape').catch(() => {});
      }
    });
  }

  _bindModeBar() {
    document.querySelectorAll('#mob-drive-mode-bar .mob-mode-btn').forEach(btn => {
      const mode = btn.getAttribute('data-mob-mode');
      if (!mode) return;
      this._bindTapAction(btn, () => this.setMode(mode));
    });
  }

  _setDpadState(fwd, back, left, right) {
    const st = window.__mobileDriveState;
    st.forward = fwd;
    st.backward = back;
    st.left = left;
    st.right = right;
    st.throttle = (fwd ? 1 : 0) - (back ? 1 : 0);
    st.steer = (left ? 1 : 0) - (right ? 1 : 0);
    st.active = Boolean(fwd || back || left || right);

    document.getElementById('mob-dpad-up')?.classList.toggle('is-pressed', fwd);
    document.getElementById('mob-dpad-down')?.classList.toggle('is-pressed', back);
    document.getElementById('mob-dpad-left')?.classList.toggle('is-pressed', left);
    document.getElementById('mob-dpad-right')?.classList.toggle('is-pressed', right);
  }

  _updateDpadFromPoint(clientX, clientY) {
    const dpad = document.getElementById('mob-dpad');
    if (!dpad) return;
    const rect = dpad.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width * 0.5);
    const dy = clientY - (rect.top + rect.height * 0.5);
    if (Math.hypot(dx, dy) < 14) {
      this._setDpadState(false, false, false, false);
      return;
    }

    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    this._setDpadState(
      deg >= -155 && deg <= -25,
      deg >= 25 && deg <= 155,
      deg <= -115 || deg >= 115,
      deg >= -65 && deg <= 65
    );
  }

  _bindDpad() {
    const zone = document.getElementById('mob-dpad-zone');
    if (!zone) return;

    zone.addEventListener('pointerdown', e => {
      if (this.bridge.isMenuOpen || window.__mobileDriveState.mode !== 'dpad' || this._dpadPointerId !== null) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t && t.closest('#equip-dock, .equip-slot, #btn-return-menu, #mp-btn-scoreboard')) return;
      e.preventDefault();
      e.stopPropagation();
      this._dpadPointerId = e.pointerId;
      try { zone.setPointerCapture(e.pointerId); } catch {}
      this._updateDpadFromPoint(e.clientX, e.clientY);
    }, { passive: false });

    zone.addEventListener('pointermove', e => {
      if (this._dpadPointerId !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      this._updateDpadFromPoint(e.clientX, e.clientY);
    }, { passive: false });

    const release = e => {
      if (this._dpadPointerId !== e.pointerId) return;
      try { zone.releasePointerCapture(e.pointerId); } catch {}
      this._dpadPointerId = null;
      this._setDpadState(false, false, false, false);
    };
    zone.addEventListener('pointerup', release);
    zone.addEventListener('pointercancel', release);
    zone.addEventListener('lostpointercapture', release);
  }

  _syncButtonDriveState() {
    let fwd = false, back = false, left = false, right = false;
    this._buttonPointers.forEach(act => {
      if (act === 'gas') fwd = true;
      else if (act === 'rev') back = true;
      else if (act === 'left') left = true;
      else if (act === 'right') right = true;
    });
    if (fwd && back) fwd = false;
    if (left && right) { left = false; right = false; }

    const st = window.__mobileDriveState;
    st.forward = fwd;
    st.backward = back;
    st.left = left;
    st.right = right;
    st.throttle = (fwd ? 1 : 0) - (back ? 1 : 0);
    st.steer = (left ? 1 : 0) - (right ? 1 : 0);
    st.active = Boolean(fwd || back || left || right);

    document.getElementById('mob-btn-gas')?.classList.toggle('is-pressed', fwd);
    document.getElementById('mob-btn-rev')?.classList.toggle('is-pressed', back);
    document.getElementById('mob-btn-left')?.classList.toggle('is-pressed', left);
    document.getElementById('mob-btn-right')?.classList.toggle('is-pressed', right);
  }

  _bindCarButtons() {
    const leftBtn = document.getElementById('mob-btn-left');
    const rightBtn = document.getElementById('mob-btn-right');
    const gasBtn = document.getElementById('mob-btn-gas');
    const revBtn = document.getElementById('mob-btn-rev');

    const bindPair = (btnA, actA, btnB, actB) => {
      if (!btnA || !btnB) return;
      const resolveCloser = (x, y) => {
        const rA = btnA.getBoundingClientRect();
        const rB = btnB.getBoundingClientRect();
        const dA = Math.hypot(x - (rA.left + rA.width * 0.5), y - (rA.top + rA.height * 0.5));
        const dB = Math.hypot(x - (rB.left + rB.width * 0.5), y - (rB.top + rB.height * 0.5));
        return dA <= dB ? actA : actB;
      };

      [btnA, btnB].forEach(btn => {
        btn.addEventListener('pointerdown', e => {
          if (this.bridge.isMenuOpen || window.__mobileDriveState.mode !== 'buttons') return;
          e.preventDefault();
          e.stopPropagation();
          try { btn.setPointerCapture(e.pointerId); } catch {}
          this._buttonPointers.set(e.pointerId, btn === btnA ? actA : actB);
          this._syncButtonDriveState();
        }, { passive: false });

        btn.addEventListener('pointermove', e => {
          if (!this._buttonPointers.has(e.pointerId)) return;
          e.preventDefault();
          e.stopPropagation();
          const chosen = resolveCloser(e.clientX, e.clientY);
          if (chosen && this._buttonPointers.get(e.pointerId) !== chosen) {
            this._buttonPointers.set(e.pointerId, chosen);
            this._syncButtonDriveState();
          }
        }, { passive: false });

        const release = e => {
          if (!this._buttonPointers.has(e.pointerId)) return;
          try { btn.releasePointerCapture(e.pointerId); } catch {}
          this._buttonPointers.delete(e.pointerId);
          this._syncButtonDriveState();
        };
        btn.addEventListener('pointerup', release);
        btn.addEventListener('pointercancel', release);
        btn.addEventListener('lostpointercapture', release);
      });
    };

    bindPair(leftBtn, 'left', rightBtn, 'right');
    bindPair(gasBtn, 'gas', revBtn, 'rev');
  }

  _updateStickFromPoint(clientX, clientY) {
    const MAX_RADIUS = 46;
    const DEADZONE = 0.12;
    const knob = document.getElementById('mob-stick-knob');

    let dx = clientX - this._stickOriginX;
    let dy = clientY - this._stickOriginY;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_RADIUS) {
      dx = (dx / dist) * MAX_RADIUS;
      dy = (dy / dist) * MAX_RADIUS;
    }

    if (knob) {
      knob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0px)`;
    }

    const rawR = Math.min(1, dist / MAX_RADIUS);
    const st = window.__mobileDriveState;
    st.forward = false;
    st.backward = false;
    st.left = false;
    st.right = false;

    if (rawR < DEADZONE || dist < 1) {
      st.active = true;
      st.throttle = 0;
      st.steer = 0;
      return;
    }

    const mag = (rawR - DEADZONE) / (1 - DEADZONE);
    const cosY = -dy / dist;
    const absSin = Math.abs(dx / dist);

    let throttle = 0;
    let steer = 0;
    if (Math.abs(cosY) > 0.32) {
      throttle = Math.sign(cosY) * Math.max(mag * 0.88, Math.abs(cosY) * mag);
      steer = absSin < 0.30 ? 0 : -Math.sign(dx) * Math.min(1, (absSin - 0.30) / 0.65) * mag;
    } else {
      throttle = 0;
      steer = -Math.sign(dx) * mag;
    }

    st.active = true;
    st.throttle = Math.max(-1, Math.min(1, throttle));
    st.steer = Math.max(-1, Math.min(1, steer));
  }

  _bindJoystick() {
    const zone = document.getElementById('mob-move-zone');
    const base = document.getElementById('mob-stick-base');
    if (!zone || !base) return;

    zone.addEventListener('pointerdown', e => {
      if (this.bridge.isMenuOpen || window.__mobileDriveState.mode !== 'stick' || this._stickPointerId !== null) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t && t.closest('#equip-dock, .equip-slot, #btn-return-menu, #mp-btn-scoreboard')) return;
      e.preventDefault();
      e.stopPropagation();
      this._stickPointerId = e.pointerId;
      try { zone.setPointerCapture(e.pointerId); } catch {}

      const rect = base.getBoundingClientRect();
      const defaultCx = rect.left + rect.width * 0.5;
      const defaultCy = rect.top + rect.height * 0.5;
      if (Math.hypot(e.clientX - defaultCx, e.clientY - defaultCy) <= 82) {
        this._stickOriginX = defaultCx;
        this._stickOriginY = defaultCy;
      } else {
        const pad = 86;
        this._stickOriginX = Math.max(pad, Math.min(window.innerWidth * 0.35, e.clientX));
        this._stickOriginY = Math.max(96, Math.min(window.innerHeight - pad, e.clientY));
        base.style.left = (this._stickOriginX - rect.width * 0.5) + 'px';
        base.style.top = (this._stickOriginY - rect.height * 0.5) + 'px';
        base.style.bottom = 'auto';
      }

      base.classList.add('is-active');
      this._updateStickFromPoint(e.clientX, e.clientY);
    }, { passive: false });

    zone.addEventListener('pointermove', e => {
      if (this._stickPointerId !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      this._updateStickFromPoint(e.clientX, e.clientY);
    }, { passive: false });

    const release = e => {
      if (this._stickPointerId !== e.pointerId) return;
      try { zone.releasePointerCapture(e.pointerId); } catch {}
      this.clearDriveInputs();
    };
    zone.addEventListener('pointerup', release);
    zone.addEventListener('pointercancel', release);
    zone.addEventListener('lostpointercapture', release);
  }

  _bindLookZone() {
    const zone = document.getElementById('mob-look-zone');
    if (!zone) return;

    zone.addEventListener('pointerdown', e => {
      if (this.bridge.isMenuOpen) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t && t.closest('#equip-dock, .equip-slot, #btn-return-menu, #mp-btn-scoreboard, .mob-btn, .mob-pedal-btn, .mob-mode-btn, .mob-steer-btn, .mob-aim-arm')) return;
      if (this._lookPointerId !== null) return;
      e.preventDefault();
      e.stopPropagation();
      this._lookPointerId = e.pointerId;
      this._lookLastX = e.clientX;
      this._lookLastY = e.clientY;
      try { zone.setPointerCapture(e.pointerId); } catch {}
    }, { passive: false });

    zone.addEventListener('pointermove', e => {
      if (this._lookPointerId !== e.pointerId || this.bridge.isMenuOpen) return;
      e.preventDefault();
      e.stopPropagation();
      const dx = e.clientX - this._lookLastX;
      const dy = e.clientY - this._lookLastY;
      this._lookLastX = e.clientX;
      this._lookLastY = e.clientY;

      const cam = this.bridge.app && (this.bridge.app.camera || this.bridge.app.world?.camera);
      if (cam) {
        const isAim = cam.isAiming || cam.isAimFixed;
        const sens = (isAim ? 0.0020 : 0.0038) * (window.gameMouseSensMultiplier || 1.0);
        const inv = window.gameInvertY ? -1 : 1;
        cam._targetOrbitYaw -= dx * sens;
        cam._targetOrbitPitch = Math.max(0.04, Math.min(0.44, (cam._targetOrbitPitch || 0.16) + inv * dy * sens));
        cam._userLookTimer = 5.0;
      }
    }, { passive: false });

    const release = e => {
      if (this._lookPointerId !== e.pointerId) return;
      try { zone.releasePointerCapture(e.pointerId); } catch {}
      this._lookPointerId = null;
    };
    zone.addEventListener('pointerup', release);
    zone.addEventListener('pointercancel', release);
    zone.addEventListener('lostpointercapture', release);
  }

  /** Helper binding both instant touch pointerdown and debounced accessibility/mouse click. */
  _bindTapAction(el, fn) {
    if (!el) return;
    el.addEventListener('pointerdown', e => {
      if (this.bridge.isMenuOpen) return;
      e.preventDefault();
      e.stopPropagation();
      this._lastActionPointerMs.set(el, performance.now());
      fn();
    }, { passive: false });

    el.addEventListener('click', e => {
      if (this.bridge.isMenuOpen) return;
      const last = this._lastActionPointerMs.get(el) || 0;
      if (performance.now() - last < 380) return;
      e.preventDefault();
      e.stopPropagation();
      fn();
    });
  }

  _bindActionCluster() {
    const fireBtn = document.getElementById('mob-btn-fire');
    const scopeBtn = document.getElementById('mob-btn-scope');
    const boostBtn = document.getElementById('mob-btn-boost');
    const alignBtn = document.getElementById('mob-btn-center-turret');
    const reloadBtn = document.getElementById('mob-btn-reload');
    const autoHullBtn = document.getElementById('mob-btn-autohull');
    const magBtn = document.getElementById('mob-btn-sniper-mag');

    this._bindTapAction(alignBtn, () => {
      alignBtn.classList.add('is-pressed');
      this.bridge.alignTurretToHull();
      setTimeout(() => alignBtn.classList.remove('is-pressed'), 120);
    });

    this._bindTapAction(reloadBtn, () => {
      reloadBtn.classList.add('is-pressed');
      this.bridge.startMagazineReload?.();
      setTimeout(() => reloadBtn.classList.remove('is-pressed'), 150);
    });

    this._bindTapAction(autoHullBtn, () => {
      const on = this.bridge.toggleAutoHullAlign?.();
      autoHullBtn.classList.toggle('is-active', Boolean(on));
      const span = autoHullBtn.querySelector('span');
      if (span) span.textContent = on ? 'HULL: ON' : 'HULL: OFF';
    });

    this._bindTapAction(magBtn, () => {
      const cam = this.bridge.app?.world?.camera || this.bridge.app?.camera;
      if (!cam) return;
      const steps = [2, 4, 6, 8];
      const cur = cam._sniperZoom || 4;
      const next = steps[(steps.indexOf(Math.round(cur)) + 1) % steps.length];
      cam._sniperZoom = next;
      cam._sniperFov = 35 / next;
      if (!cam.isAimFixed && typeof window.toggleCombatAim === 'function') window.toggleCombatAim();
      scopeBtn?.classList.add('is-active');
      const span = magBtn.querySelector('span');
      if (span) span.textContent = `${next}× ZOOM`;
    });

    this._bindTapAction(scopeBtn, () => {
      if (typeof window.toggleCombatAim === 'function') window.toggleCombatAim();
      const cam = this.bridge.app && (this.bridge.app.camera || this.bridge.app.world?.camera);
      scopeBtn.classList.toggle('is-active', Boolean(cam && (cam.isAimFixed || cam.isAiming)));
    });

    this._bindTapAction(boostBtn, () => {
      window.__mobileDriveState.boost = !window.__mobileDriveState.boost;
      boostBtn.classList.toggle('is-active', window.__mobileDriveState.boost);
    });

    if (fireBtn) {
      const startFire = e => {
        if (this.bridge.isMenuOpen) return;
        e.preventDefault();
        e.stopPropagation();
        this._lastActionPointerMs.set(fireBtn, performance.now());
        fireBtn.classList.add('is-pressed');
        this.bridge.fireCannon();
        clearInterval(this._fireInterval);
        this._fireInterval = setInterval(() => {
          if (!this.bridge.isMenuOpen) this.bridge.fireCannon();
        }, 120);
      };
      const stopFire = e => {
        if (e) e.stopPropagation();
        fireBtn.classList.remove('is-pressed');
        clearInterval(this._fireInterval);
        this._fireInterval = null;
      };
      fireBtn.addEventListener('pointerdown', startFire, { passive: false });
      fireBtn.addEventListener('pointerup', stopFire);
      fireBtn.addEventListener('pointercancel', stopFire);
      fireBtn.addEventListener('pointerleave', stopFire);
      fireBtn.addEventListener('click', e => {
        if (this.bridge.isMenuOpen) return;
        const last = this._lastActionPointerMs.get(fireBtn) || 0;
        if (performance.now() - last < 380) return;
        e.preventDefault();
        e.stopPropagation();
        this.bridge.fireCannon();
      });
    }
  }
}
