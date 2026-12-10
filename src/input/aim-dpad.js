/**
 * Four-Directional Turret & Camera Aim Controller.
 * Combines Desktop Keyboard Arrow keys (ArrowUp / ArrowDown / ArrowLeft / ArrowRight)
 * and the Mobile 4-Directional Aim D-Pad into one shared frame-synced `window.__aimDpadState`.
 */
export class AimDpadController {
  constructor(bridge) {
    this.bridge = bridge;
    this.state = {
      arrowUp: false,
      arrowDown: false,
      arrowLeft: false,
      arrowRight: false,
      padUp: false,
      padDown: false,
      padLeft: false,
      padRight: false,
      getAxes() {
        const up = this.arrowUp || this.padUp;
        const down = this.arrowDown || this.padDown;
        const left = this.arrowLeft || this.padLeft;
        const right = this.arrowRight || this.padRight;
        let x = (right ? 1 : 0) - (left ? 1 : 0);
        let y = (down ? 1 : 0) - (up ? 1 : 0);
        if (x !== 0 && y !== 0) {
          const inv = Math.SQRT1_2;
          x *= inv;
          y *= inv;
        }
        return { x, y, active: x !== 0 || y !== 0 };
      }
    };
    this._padPointerId = null;
    this._btns = {};
    window.__aimDpadState = this.state;
  }

  mount() {
    this._bindKeyboardArrows();
    this._bindMobileAimPad();
  }

  _clearAll() {
    this.state.arrowUp = false;
    this.state.arrowDown = false;
    this.state.arrowLeft = false;
    this.state.arrowRight = false;
    this._clearPad();
  }

  _clearPad() {
    this.state.padUp = false;
    this.state.padDown = false;
    this.state.padLeft = false;
    this.state.padRight = false;
    this._syncButtonVisuals();
  }

  _syncButtonVisuals() {
    this._btns.up?.classList.toggle('is-pressed', this.state.padUp);
    this._btns.down?.classList.toggle('is-pressed', this.state.padDown);
    this._btns.left?.classList.toggle('is-pressed', this.state.padLeft);
    this._btns.right?.classList.toggle('is-pressed', this.state.padRight);
  }

  _bindKeyboardArrows() {
    const arrowMap = {
      ArrowUp: 'arrowUp',
      ArrowDown: 'arrowDown',
      ArrowLeft: 'arrowLeft',
      ArrowRight: 'arrowRight',
      KeyQ: 'arrowLeft',
      KeyE: 'arrowRight'
    };

    window.addEventListener('keydown', e => {
      const prop = arrowMap[e.code];
      if (!prop) return;
      const target = e.target;
      if (window.__wwtChatOpen || (target instanceof Element && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)))) {
        return;
      }
      if (!this.bridge.isMenuOpen) {
        e.preventDefault();
        this.state[prop] = true;
      }
    }, true);

    window.addEventListener('keyup', e => {
      const prop = arrowMap[e.code];
      if (!prop) return;
      this.state[prop] = false;
    });

    window.addEventListener('blur', () => this._clearAll());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this._clearAll();
    });
  }

  _bindMobileAimPad() {
    const pad = document.getElementById('mob-aim-dpad');
    if (!pad) return;

    this._btns = {
      up: document.getElementById('mob-aim-up'),
      down: document.getElementById('mob-aim-down'),
      left: document.getElementById('mob-aim-left'),
      right: document.getElementById('mob-aim-right')
    };

    const resolveFromPoint = (clientX, clientY) => {
      const rect = pad.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const dead = 7;

      const el = document.elementFromPoint(clientX, clientY)?.closest?.('[data-aim-dir]');
      const explicitDir = el ? el.getAttribute('data-aim-dir') : null;

      this.state.padUp = explicitDir === 'up' || dy < -dead;
      this.state.padDown = explicitDir === 'down' || dy > dead;
      this.state.padLeft = explicitDir === 'left' || dx < -dead;
      this.state.padRight = explicitDir === 'right' || dx > dead;

      if (this.state.padUp && this.state.padDown) {
        this.state.padUp = dy < 0;
        this.state.padDown = dy >= 0;
      }
      if (this.state.padLeft && this.state.padRight) {
        this.state.padLeft = dx < 0;
        this.state.padRight = dx >= 0;
      }
      this._syncButtonVisuals();
    };

    const onDown = e => {
      if (this.bridge.isMenuOpen) return;
      e.preventDefault();
      e.stopPropagation();
      this._padPointerId = e.pointerId;
      try { pad.setPointerCapture?.(e.pointerId); } catch {}
      resolveFromPoint(e.clientX, e.clientY);
    };

    const onMove = e => {
      if (e.pointerId !== this._padPointerId) return;
      e.preventDefault();
      resolveFromPoint(e.clientX, e.clientY);
    };

    const onEnd = e => {
      if (e.pointerId !== this._padPointerId) return;
      e.stopPropagation();
      this._padPointerId = null;
      this._clearPad();
    };

    pad.addEventListener('pointerdown', onDown, { passive: false });
    pad.addEventListener('pointermove', onMove, { passive: false });
    pad.addEventListener('pointerup', onEnd);
    pad.addEventListener('pointercancel', onEnd);
    pad.addEventListener('lostpointercapture', () => {
      this._padPointerId = null;
      this._clearPad();
    });
  }
}
