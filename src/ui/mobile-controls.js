/**
 * Pro Mobile Landscape Touch Controls & Portrait Rotate Gate
 * Supports 3 live-switchable AAA driving layouts while aiming the 360 turret independently:
 *   1. 'dpad'    : 8-Way Tactical WASD Cross D-Pad (with diagonal thumb sliding)
 *   2. 'buttons' : Car Split Controls (LEFT / RIGHT steer paddles + GAS / REV pedals)
 *   3. 'stick'   : Car-tuned Pro Analog Joystick (straight corridor + progressive curve)
 */
(function () {
  const MODE_STORAGE_KEY = 'ww_tanks_mob_drive_mode';
  const VALID_MODES = ['dpad', 'buttons', 'stick'];

  function loadSavedMode() {
    try {
      const m = localStorage.getItem(MODE_STORAGE_KEY);
      if (VALID_MODES.includes(m)) return m;
    } catch (e) {}
    return 'dpad';
  }

  window.__useProMobileHUD = true;
  window.__mobileDriveState = {
    active: false,
    mode: loadSavedMode(),
    forward: false,
    backward: false,
    left: false,
    right: false,
    throttle: 0,
    steer: 0,
    boost: false
  };

  function isTouchCapable() {
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true;
    if (navigator.maxTouchPoints && navigator.maxTouchPoints > 0) return true;
    if (/Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry/i.test(navigator.userAgent || '')) return true;
    return false;
  }

  function isPortrait() {
    return window.innerHeight > window.innerWidth;
  }

  function clearAllDriveInputs() {
    dpadPointerId = null;
    stickPointerId = null;
    buttonPointers.clear();

    const st = window.__mobileDriveState;
    st.active = false;
    st.forward = false;
    st.backward = false;
    st.left = false;
    st.right = false;
    st.throttle = 0;
    st.steer = 0;

    ['mob-dpad-up', 'mob-dpad-down', 'mob-dpad-left', 'mob-dpad-right',
     'mob-btn-left', 'mob-btn-right', 'mob-btn-gas', 'mob-btn-rev'].forEach(id => {
      document.getElementById(id)?.classList.remove('is-pressed');
    });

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

  function applyDriveModeUI(mode) {
    if (!VALID_MODES.includes(mode)) mode = 'dpad';
    window.__mobileDriveState.mode = mode;
    document.body.setAttribute('data-mob-mode', mode);

    document.querySelectorAll('.mob-mode-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-mob-mode') === mode);
    });

    const labelMap = {
      dpad: 'D-PAD (WASD)',
      buttons: 'L / R + PEDALS',
      stick: 'PRO JOYSTICK'
    };
    const txt = document.getElementById('txt-mob-mode-val');
    if (txt) txt.textContent = labelMap[mode] || mode.toUpperCase();

    VALID_MODES.forEach(m => {
      document.getElementById('btn-mob-mode-' + m)?.classList.toggle('active', m === mode);
    });
  }

  window.setMobileDriveMode = function (mode) {
    if (!VALID_MODES.includes(mode)) return;
    clearAllDriveInputs();
    try { localStorage.setItem(MODE_STORAGE_KEY, mode); } catch (e) {}
    applyDriveModeUI(mode);
  };

  function syncMobileLayoutState() {
    const mobile = isTouchCapable();
    window.__mobileProControlsActive = mobile;
    document.body.classList.toggle('is-mobile-device', mobile);
    document.body.classList.toggle('mobile-controls-visible', mobile);
    applyDriveModeUI(window.__mobileDriveState.mode);

    const gate = document.getElementById('mobile-rotate-gate');
    if (gate) {
      gate.classList.toggle('active', mobile && isPortrait());
    }

    if (!mobile || isPortrait() || window.isGameMenuOpen) {
      clearAllDriveInputs();
      window.__mobileDriveState.boost = false;
      document.getElementById('mob-btn-boost')?.classList.remove('is-active');
    }
  }

  // =========================================================================
  // 1. MODE A: 8-WAY TACTICAL WASD CROSS D-PAD
  // =========================================================================
  let dpadPointerId = null;

  function setDpadState(fwd, back, left, right) {
    const st = window.__mobileDriveState;
    st.forward = fwd;
    st.backward = back;
    st.left = left;
    st.right = right;
    st.throttle = (fwd ? 1 : 0) - (back ? 1 : 0);
    st.steer = (left ? 1 : 0) - (right ? 1 : 0);
    st.active = !!(fwd || back || left || right);

    document.getElementById('mob-dpad-up')?.classList.toggle('is-pressed', fwd);
    document.getElementById('mob-dpad-down')?.classList.toggle('is-pressed', back);
    document.getElementById('mob-dpad-left')?.classList.toggle('is-pressed', left);
    document.getElementById('mob-dpad-right')?.classList.toggle('is-pressed', right);
  }

  function updateDpadFromPoint(clientX, clientY) {
    const dpad = document.getElementById('mob-dpad');
    if (!dpad) return;
    const rect = dpad.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);

    if (dist < 14) {
      setDpadState(false, false, false, false);
      return;
    }

    // 8-way sector angles in degrees (-180..180, up = -90)
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    const fwd = deg >= -155 && deg <= -25;
    const back = deg >= 25 && deg <= 155;
    const left = deg <= -115 || deg >= 115;
    const right = deg >= -65 && deg <= 65;

    setDpadState(fwd, back, left, right);
  }

  // =========================================================================
  // 2. MODE B: DEDICATED CAR BUTTONS (LEFT/RIGHT PADDLES + GAS/REV PEDALS)
  // =========================================================================
  const buttonPointers = new Map(); // pointerId -> 'left' | 'right' | 'gas' | 'rev'

  function syncButtonDriveState() {
    let fwd = false, back = false, left = false, right = false;
    buttonPointers.forEach(act => {
      if (act === 'gas') fwd = true;
      else if (act === 'rev') back = true;
      else if (act === 'left') left = true;
      else if (act === 'right') right = true;
    });
    if (fwd && back) { fwd = false; } // Braking/Reverse takes priority
    if (left && right) { left = false; right = false; }

    const st = window.__mobileDriveState;
    st.forward = fwd;
    st.backward = back;
    st.left = left;
    st.right = right;
    st.throttle = (fwd ? 1 : 0) - (back ? 1 : 0);
    st.steer = (left ? 1 : 0) - (right ? 1 : 0);
    st.active = !!(fwd || back || left || right);

    document.getElementById('mob-btn-gas')?.classList.toggle('is-pressed', fwd);
    document.getElementById('mob-btn-rev')?.classList.toggle('is-pressed', back);
    document.getElementById('mob-btn-left')?.classList.toggle('is-pressed', left);
    document.getElementById('mob-btn-right')?.classList.toggle('is-pressed', right);
  }

  function resolvePairAction(clientX, clientY, btnA, actA, btnB, actB) {
    if (!btnA || !btnB) return null;
    const rA = btnA.getBoundingClientRect();
    const rB = btnB.getBoundingClientRect();
    const dA = Math.hypot(clientX - (rA.left + rA.width * 0.5), clientY - (rA.top + rA.height * 0.5));
    const dB = Math.hypot(clientX - (rB.left + rB.width * 0.5), clientY - (rB.top + rB.height * 0.5));
    return dA <= dB ? actA : actB;
  }

  // =========================================================================
  // 3. MODE C: PRO CAR ANALOG JOYSTICK
  // =========================================================================
  const MAX_RADIUS = 46;
  const DEADZONE = 0.12;
  let stickPointerId = null;
  let stickOriginX = 0;
  let stickOriginY = 0;

  function updateMoveStick(clientX, clientY) {
    const knob = document.getElementById('mob-stick-knob');
    let dx = clientX - stickOriginX;
    let dy = clientY - stickOriginY;
    const dist = Math.hypot(dx, dy);

    if (dist > MAX_RADIUS) {
      dx = (dx / dist) * MAX_RADIUS;
      dy = (dy / dist) * MAX_RADIUS;
    }

    if (knob) {
      knob.style.transform = 'translate3d(' + dx.toFixed(1) + 'px, ' + dy.toFixed(1) + 'px, 0px)';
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
    const cosY = -dy / dist; // +1 up, -1 down
    const absSin = Math.abs(dx / dist);

    let throttle = 0;
    let steer = 0;

    if (Math.abs(cosY) > 0.32) {
      // Forward / Reverse driving zone with straight-ahead corridor assist (+/-17.5 deg)
      throttle = Math.sign(cosY) * Math.max(mag * 0.88, Math.abs(cosY) * mag);
      if (absSin < 0.30) {
        steer = 0;
      } else {
        steer = -Math.sign(dx) * Math.min(1, ((absSin - 0.30) / 0.65)) * mag;
      }
    } else {
      // Sideways pivot zone
      throttle = 0;
      steer = -Math.sign(dx) * mag;
    }

    st.active = true;
    st.throttle = Math.max(-1, Math.min(1, throttle));
    st.steer = Math.max(-1, Math.min(1, steer));
  }

  // =========================================================================
  // 4. RIGHT-SIDE 360 LOOK + TURRET ALIGN + FIRE / SCOPE / BOOST
  // =========================================================================
  let lookPointerId = null;
  let lookLastX = 0;
  let lookLastY = 0;

  function alignTurretToHull() {
    const app = window._app;
    const cam = app && (app.camera || (app.world && app.world.camera));
    const rc = app && app.world && app.world.robotControl;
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

  function initMobileControls() {
    const dpadZone = document.getElementById('mob-dpad-zone');
    const moveZone = document.getElementById('mob-move-zone');
    const stickBase = document.getElementById('mob-stick-base');
    const leftBtn = document.getElementById('mob-btn-left');
    const rightBtn = document.getElementById('mob-btn-right');
    const gasBtn = document.getElementById('mob-btn-gas');
    const revBtn = document.getElementById('mob-btn-rev');
    const lookZone = document.getElementById('mob-look-zone');
    const fireBtn = document.getElementById('mob-btn-fire');
    const scopeBtn = document.getElementById('mob-btn-scope');
    const boostBtn = document.getElementById('mob-btn-boost');
    const alignBtn = document.getElementById('mob-btn-center-turret');
    const lockLandscapeBtn = document.getElementById('btn-lock-landscape');

    if (lockLandscapeBtn) {
      lockLandscapeBtn.addEventListener('click', function () {
        if (document.documentElement.requestFullscreen) {
          document.documentElement.requestFullscreen().then(() => {
            if (screen.orientation && screen.orientation.lock) {
              screen.orientation.lock('landscape').catch(() => {});
            }
          }).catch(() => {});
        } else if (screen.orientation && screen.orientation.lock) {
          screen.orientation.lock('landscape').catch(() => {});
        }
      });
    }

    // Mode A: 8-Way D-Pad
    if (dpadZone) {
      dpadZone.addEventListener('pointerdown', function (e) {
        if (window.isGameMenuOpen || window.__mobileDriveState.mode !== 'dpad' || dpadPointerId !== null) return;
        e.preventDefault();
        e.stopPropagation();
        dpadPointerId = e.pointerId;
        try { dpadZone.setPointerCapture(e.pointerId); } catch (err) {}
        updateDpadFromPoint(e.clientX, e.clientY);
      }, { passive: false });

      dpadZone.addEventListener('pointermove', function (e) {
        if (dpadPointerId !== e.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        updateDpadFromPoint(e.clientX, e.clientY);
      }, { passive: false });

      const onDpadUp = function (e) {
        if (dpadPointerId !== e.pointerId) return;
        try { dpadZone.releasePointerCapture(e.pointerId); } catch (err) {}
        dpadPointerId = null;
        setDpadState(false, false, false, false);
      };
      dpadZone.addEventListener('pointerup', onDpadUp);
      dpadZone.addEventListener('pointercancel', onDpadUp);
      dpadZone.addEventListener('lostpointercapture', onDpadUp);
    }

    // Mode B: Car Buttons (Left/Right Paddles + Gas/Rev Pedals with slide switching)
    function bindButtonPair(btnA, actA, btnB, actB) {
      if (!btnA || !btnB) return;
      [btnA, btnB].forEach(btn => {
        btn.addEventListener('pointerdown', function (e) {
          if (window.isGameMenuOpen || window.__mobileDriveState.mode !== 'buttons') return;
          e.preventDefault();
          e.stopPropagation();
          try { btn.setPointerCapture(e.pointerId); } catch (err) {}
          const chosen = (btn === btnA) ? actA : actB;
          buttonPointers.set(e.pointerId, chosen);
          syncButtonDriveState();
        }, { passive: false });

        btn.addEventListener('pointermove', function (e) {
          if (!buttonPointers.has(e.pointerId)) return;
          e.preventDefault();
          e.stopPropagation();
          const chosen = resolvePairAction(e.clientX, e.clientY, btnA, actA, btnB, actB);
          if (chosen && buttonPointers.get(e.pointerId) !== chosen) {
            buttonPointers.set(e.pointerId, chosen);
            syncButtonDriveState();
          }
        }, { passive: false });

        const releaseFn = function (e) {
          if (!buttonPointers.has(e.pointerId)) return;
          try { btn.releasePointerCapture(e.pointerId); } catch (err) {}
          buttonPointers.delete(e.pointerId);
          syncButtonDriveState();
        };
        btn.addEventListener('pointerup', releaseFn);
        btn.addEventListener('pointercancel', releaseFn);
        btn.addEventListener('lostpointercapture', releaseFn);
      });
    }
    bindButtonPair(leftBtn, 'left', rightBtn, 'right');
    bindButtonPair(gasBtn, 'gas', revBtn, 'rev');

    // Mode C: Pro Car Joystick
    if (moveZone && stickBase) {
      moveZone.addEventListener('pointerdown', function (e) {
        if (window.isGameMenuOpen || window.__mobileDriveState.mode !== 'stick' || stickPointerId !== null) return;
        e.preventDefault();
        e.stopPropagation();
        stickPointerId = e.pointerId;
        try { moveZone.setPointerCapture(e.pointerId); } catch (err) {}

        const rect = stickBase.getBoundingClientRect();
        const defaultCx = rect.left + rect.width * 0.5;
        const defaultCy = rect.top + rect.height * 0.5;
        const distFromRest = Math.hypot(e.clientX - defaultCx, e.clientY - defaultCy);

        if (distFromRest <= 82) {
          stickOriginX = defaultCx;
          stickOriginY = defaultCy;
        } else {
          const pad = 86;
          stickOriginX = Math.max(pad, Math.min(window.innerWidth * 0.35, e.clientX));
          stickOriginY = Math.max(96, Math.min(window.innerHeight - pad, e.clientY));
          stickBase.style.left = (stickOriginX - rect.width * 0.5) + 'px';
          stickBase.style.top = (stickOriginY - rect.height * 0.5) + 'px';
          stickBase.style.bottom = 'auto';
        }

        stickBase.classList.add('is-active');
        updateMoveStick(e.clientX, e.clientY);
      }, { passive: false });

      moveZone.addEventListener('pointermove', function (e) {
        if (stickPointerId !== e.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        updateMoveStick(e.clientX, e.clientY);
      }, { passive: false });

      const onStickUp = function (e) {
        if (stickPointerId !== e.pointerId) return;
        try { moveZone.releasePointerCapture(e.pointerId); } catch (err) {}
        clearAllDriveInputs();
      };
      moveZone.addEventListener('pointerup', onStickUp);
      moveZone.addEventListener('pointercancel', onStickUp);
      moveZone.addEventListener('lostpointercapture', onStickUp);
    }

    // 360 Turret Look Pad
    if (lookZone) {
      lookZone.addEventListener('pointerdown', function (e) {
        if (window.isGameMenuOpen) return;
        if (e.target && e.target.closest && e.target.closest('.mob-btn, .mob-pedal-btn, .mob-mode-btn, .mob-steer-btn')) return;
        if (lookPointerId !== null) return;
        e.preventDefault();
        e.stopPropagation();
        lookPointerId = e.pointerId;
        lookLastX = e.clientX;
        lookLastY = e.clientY;
        try { lookZone.setPointerCapture(e.pointerId); } catch (err) {}
      }, { passive: false });

      lookZone.addEventListener('pointermove', function (e) {
        if (lookPointerId !== e.pointerId || window.isGameMenuOpen) return;
        e.preventDefault();
        e.stopPropagation();
        const dx = e.clientX - lookLastX;
        const dy = e.clientY - lookLastY;
        lookLastX = e.clientX;
        lookLastY = e.clientY;

        const cam = window._app && (window._app.camera || (window._app.world && window._app.world.camera));
        if (cam) {
          const isAim = cam.isAiming || cam.isAimFixed;
          const sens = (isAim ? 0.0020 : 0.0038) * (window.gameMouseSensMultiplier || 1.0);
          const inv = window.gameInvertY ? -1 : 1;
          cam._targetOrbitYaw -= dx * sens;
          cam._targetOrbitPitch = Math.max(0.04, Math.min(0.44, (cam._targetOrbitPitch || 0.16) + inv * dy * sens));
          cam._userLookTimer = 5.0;
        }
      }, { passive: false });

      const onLookUp = function (e) {
        if (lookPointerId !== e.pointerId) return;
        try { lookZone.releasePointerCapture(e.pointerId); } catch (err) {}
        lookPointerId = null;
      };
      lookZone.addEventListener('pointerup', onLookUp);
      lookZone.addEventListener('pointercancel', onLookUp);
      lookZone.addEventListener('lostpointercapture', onLookUp);
    }

    // Align Turret Straight Forward With Hull Heading
    if (alignBtn) {
      alignBtn.addEventListener('pointerdown', function (e) {
        if (window.isGameMenuOpen) return;
        e.preventDefault();
        e.stopPropagation();
        alignBtn.classList.add('is-pressed');
        alignTurretToHull();
      }, { passive: false });
      const upAlign = () => alignBtn.classList.remove('is-pressed');
      alignBtn.addEventListener('pointerup', upAlign);
      alignBtn.addEventListener('pointercancel', upAlign);
      alignBtn.addEventListener('pointerleave', upAlign);
    }

    // Fire Button
    let fireHoldInterval = null;
    if (fireBtn) {
      const startFire = function (e) {
        if (window.isGameMenuOpen) return;
        e.preventDefault();
        e.stopPropagation();
        fireBtn.classList.add('is-pressed');
        if (typeof window.triggerTankFire === 'function') window.triggerTankFire();
        clearInterval(fireHoldInterval);
        fireHoldInterval = setInterval(() => {
          if (!window.isGameMenuOpen && typeof window.triggerTankFire === 'function') {
            window.triggerTankFire();
          }
        }, 120);
      };
      const stopFire = function (e) {
        if (e) e.stopPropagation();
        fireBtn.classList.remove('is-pressed');
        clearInterval(fireHoldInterval);
        fireHoldInterval = null;
      };
      fireBtn.addEventListener('pointerdown', startFire, { passive: false });
      fireBtn.addEventListener('pointerup', stopFire);
      fireBtn.addEventListener('pointercancel', stopFire);
      fireBtn.addEventListener('pointerleave', stopFire);
    }

    // Scope / Optical Zoom Toggle
    if (scopeBtn) {
      scopeBtn.addEventListener('pointerdown', function (e) {
        if (window.isGameMenuOpen) return;
        e.preventDefault();
        e.stopPropagation();
        if (typeof window.toggleCombatAim === 'function') {
          window.toggleCombatAim();
        }
        const cam = window._app && (window._app.camera || (window._app.world && window._app.world.camera));
        const active = !!(cam && (cam.isAimFixed || cam.isAiming));
        scopeBtn.classList.toggle('is-active', active);
      }, { passive: false });
    }

    // Turbo Boost Toggle
    if (boostBtn) {
      boostBtn.addEventListener('pointerdown', function (e) {
        if (window.isGameMenuOpen) return;
        e.preventDefault();
        e.stopPropagation();
        window.__mobileDriveState.boost = !window.__mobileDriveState.boost;
        boostBtn.classList.toggle('is-active', window.__mobileDriveState.boost);
      }, { passive: false });
    }

    window.addEventListener('resize', syncMobileLayoutState);
    window.addEventListener('orientationchange', () => setTimeout(syncMobileLayoutState, 80));
    if (screen && screen.orientation && screen.orientation.addEventListener) {
      screen.orientation.addEventListener('change', syncMobileLayoutState);
    }
    window.syncMobileLayoutState = syncMobileLayoutState;
    syncMobileLayoutState();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMobileControls);
  } else {
    initMobileControls();
  }
})();
