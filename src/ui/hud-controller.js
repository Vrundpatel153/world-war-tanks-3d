/**
 * Unified Frame Coordinator, HUD Telemetry, Boost Capacitor & FPS Monitor.
 * Runs a single rAF tick across HUD, Multiplayer, and Solo AI systems to minimize scheduling overhead.
 */

export class HudController {
  constructor(bridge, settingsStore, { mpArena = null, soloPatrol = null } = {}) {
    this.bridge = bridge;
    this.settings = settingsStore;
    this.mpArena = mpArena;
    this.soloPatrol = soloPatrol;

    this._lastTimeMs = performance.now();
    this._fpsFrames = 0;
    this._fpsWindowStart = this._lastTimeMs;

    this._lastKmh = -1;
    this._lastGear = '';
    this._lastDeg = -1;
    this._lastPct = -1;
    this._lastBoostPct = -1;
    this._lastBoostOverheat = false;
    this._lastReloadReady = true;
    this._lastMagAmmo = -1;
    this._lastReserveAmmo = -1;
    this._lastFps = -1;

    this._el = {};
  }

  start() {
    this._cacheElements();
    this.bridge.onFire(() => this._onCannonFired());
    requestAnimationFrame(now => this._tick(now));
  }

  _cacheElements() {
    this._el = {
      speed: document.getElementById('tank-speed-val'),
      gear: document.getElementById('tank-gear-val'),
      heading: document.getElementById('tank-heading-val'),
      hpBar: document.getElementById('tank-hp-bar'),
      armor: document.getElementById('tank-armor-txt'),
      boostBar: document.getElementById('tank-boost-bar'),
      boostTxt: document.getElementById('tank-boost-txt'),
      reload: document.getElementById('tank-reload-status'),
      weaponName: document.querySelector('.tank-weapon-name'),
      apCount: document.getElementById('tank-ap-count'),
      heCount: document.getElementById('tank-he-count'),
      fpsBadge: document.getElementById('live-fps-badge'),
      fpsVal: document.getElementById('live-fps-val'),
      crosshair: document.getElementById('aim-circle')
    };
  }

  _onCannonFired() {
    if (!this._el.reload) this._cacheElements();
    this._lastReloadReady = false;

    if (this._el.crosshair) {
      const ch = this._el.crosshair;
      ch.style.transform = 'translate(-50%, -54%) scale(1.18)';
      setTimeout(() => {
        ch.style.transform = 'translate(-50%, -50%) scale(1.0)';
      }, 95);
    }
  }

  _tick(now) {
    requestAnimationFrame(t => this._tick(t));

    const dt = Math.min(0.1, Math.max(0.001, (now - this._lastTimeMs) / 1000));
    this._lastTimeMs = now;

    if (this.bridge.isMenuOpen) {
      this._fpsFrames = 0;
      this._fpsWindowStart = now;
      window.__wwt?.audio?.updateEngine?.(null, true);
      return;
    }

    const app = this.bridge.app;
    const world = app?.world;

    // Step active gameplay simulation cleanly inside the single unified tick
    if (this.mpArena?.isMultiplayer && world) {
      this.mpArena.step(now, world);
    } else if (this.soloPatrol?.enabled && world) {
      this.soloPatrol.step(now, world);
    }
    window.__wwt?.equipment?.step?.(dt, world);

    // Real-time chamber, special 6-shot equipment ammo, and infinite normal 6-round reload
    const rem = this.bridge.stepReload(dt);
    const eq = window.__wwt?.equipment;
    const activeWep = eq?.activeWeapon || 'normal';
    const isSpecial = (activeWep === 'sniper' || activeWep === 'shotgun') && (eq?.weaponAmmo || 0) > 0;
    const mag = isSpecial ? eq.weaponAmmo : (this.bridge.magAmmo ?? 6);
    const magSize = isSpecial ? 6 : (this.bridge.magSize ?? 6);
    const resLabel = isSpecial ? '6 LIMIT' : '∞';
    const wepTitle = activeWep === 'sniper' ? '120MM SNIPER KIT' : (activeWep === 'shotgun' ? 'TWIN DOUBLE SHOTGUN' : '88mm KwK CANNON');
    const wepColor = activeWep === 'sniper' ? '#a78bfa' : (activeWep === 'shotgun' ? '#f97316' : '#f8fafc');

    if (this._el.weaponName && this._lastWeaponTitle !== wepTitle) {
      this._lastWeaponTitle = wepTitle;
      this._el.weaponName.textContent = wepTitle;
      this._el.weaponName.style.color = wepColor;
    }

    if (mag !== this._lastMagAmmo && this._el.apCount) {
      this._lastMagAmmo = mag;
      this._el.apCount.textContent = `${mag} / ${magSize}`;
      this._el.apCount.style.color = isSpecial ? wepColor : (mag === 0 ? '#f87171' : (mag <= 2 ? '#fbbf24' : '#ffffff'));
    }
    if (resLabel !== this._lastReserveAmmo && this._el.heCount) {
      this._lastReserveAmmo = resLabel;
      this._el.heCount.textContent = resLabel;
      this._el.heCount.style.color = isSpecial ? '#fbbf24' : '#a3e635';
    }
    if (this._el.reload) {
      if (isSpecial) {
        this._lastReloadReady = rem <= 0;
        this._el.reload.textContent = rem > 0
          ? '○ CYCLING...'
          : (activeWep === 'sniper' ? '● OPTICAL SCOPE · NO FALLOFF' : '● DUAL-BARREL LOADED');
        this._el.reload.style.color = rem > 0 ? '#fbbf24' : wepColor;
      } else if (this.bridge.isReloadingMag) {
        this._lastReloadReady = false;
        this._el.reload.textContent = `↻ RELOADING MAG (${this.bridge.magReloadRemaining.toFixed(1)}s)...`;
        this._el.reload.style.color = '#fbbf24';
      } else if (rem > 0) {
        this._lastReloadReady = false;
        this._el.reload.textContent = '○ CHAMBERING...';
        this._el.reload.style.color = '#fbbf24';
      } else {
        this._lastReloadReady = true;
        this._el.reload.textContent = mag <= 2 ? `● LOW (${mag}/${magSize}) [R]` : '● LOADED & READY';
        this._el.reload.style.color = mag <= 2 ? '#fbbf24' : '#a3e635';
      }
    }

    // FPS monitor (skip transient >1500ms stalls so FPS never flashes 0 after heavy load/screenshots)
    if (this.settings.state.showFps) {
      this._fpsFrames++;
      const elapsed = now - this._fpsWindowStart;
      if (elapsed >= 400) {
        if (elapsed <= 1500 && this._fpsFrames > 0) {
          const fps = Math.max(1, Math.min(240, Math.round((this._fpsFrames * 1000) / elapsed)));
          if (fps !== this._lastFps && this._el.fpsVal) {
            this._lastFps = fps;
            this._el.fpsVal.textContent = String(fps);
          }
        }
        this._fpsFrames = 0;
        this._fpsWindowStart = now;
      }
    }

    const body = world?.physicsWorld?.robotRigidBody;
    if (!body) return;

    const phys = window.__wwtPhysicsState;
    const linvel = body.linvel();
    const kmh = phys ? phys.speedKmh : Math.round(Math.hypot(linvel.x, linvel.z) * 3.6);
    if (kmh !== this._lastKmh && this._el.speed) {
      this._lastKmh = kmh;
      this._el.speed.textContent = kmh + ' ';
    }

    let gearText = '1ST';
    let gearColor = '#a3e635';
    if (phys && phys.gear) {
      gearText = phys.gear;
      if (gearText === 'BRK') gearColor = '#f87171';
      else if (gearText === 'REV') gearColor = '#fb923c';
      else if (gearText === 'BOOST') gearColor = '#fbbf24';
      else gearColor = '#a3e635';
    } else if (kmh < 2) {
      gearText = 'NEUT';
    } else if (this.bridge.isBoosting || window.__mobileDriveState?.boost || kmh > 36) {
      gearText = 'BOOST';
      gearColor = '#fbbf24';
    } else if (kmh < 15) {
      gearText = '1ST';
    } else if (kmh < 26) {
      gearText = '2ND';
    } else {
      gearText = '3RD';
    }

    if (gearText !== this._lastGear && this._el.gear) {
      this._lastGear = gearText;
      this._el.gear.textContent = gearText;
      this._el.gear.style.color = gearColor;
    }

    // Dirty-checked Boost Capacitor gauge
    if (phys && Number.isFinite(phys.boostEnergy)) {
      const bp = Math.max(0, Math.min(100, phys.boostEnergy));
      const overheated = Boolean(phys.boostOverheated);
      if (bp !== this._lastBoostPct || overheated !== this._lastBoostOverheat) {
        this._lastBoostPct = bp;
        this._lastBoostOverheat = overheated;
        if (this._el.boostBar) {
          this._el.boostBar.style.width = bp + '%';
          this._el.boostBar.style.background = overheated ? '#ef4444' : (bp < 25 ? '#fb923c' : '#fbbf24');
        }
        if (this._el.boostTxt) {
          this._el.boostTxt.textContent = overheated ? 'RECHARGING' : `TURBO ${bp}%`;
        }
      }
    }

    const rot = body.rotation();
    const yaw = Math.atan2(2 * (rot.w * rot.y + rot.x * rot.z), 1 - 2 * (rot.y * rot.y + rot.z * rot.z));
    const deg = Math.round((yaw * 180 / Math.PI + 360) % 360);
    if (deg !== this._lastDeg && this._el.heading) {
      this._lastDeg = deg;
      this._el.heading.textContent = String(deg).padStart(3, '0') + '°';
    }

    const robot = world.robot;
    if (robot) {
      const hp = typeof robot.health === 'number' ? robot.health : 100;
      const maxHp = typeof robot.maxHealth === 'number' ? robot.maxHealth : 100;
      const pct = Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100)));
      if (pct !== this._lastPct) {
        this._lastPct = pct;
        if (this._el.hpBar) this._el.hpBar.style.width = pct + '%';
        if (this._el.armor) this._el.armor.textContent = 'ARMOR: ' + pct + '%';
      }
    }
  }
}
