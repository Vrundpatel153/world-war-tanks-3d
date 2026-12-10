import {
  cn as Vector3,
  ct as BoxGeometry,
  Et as Group,
  gt as CylinderGeometry,
  ht as Color,
  Lt as Mesh,
  Rt as MeshBasicMaterial,
  tn as SphereGeometry,
  zt as MeshLambertMaterial
} from '../../assets/C2vT0KxV.js';
import { getModeDef, getTankClassById } from './game-modes.js';
import { getLiveryById } from '../net/tank-liveries.js';

const POWERUP_SLOTS = [
  { id: 0, kind: 'repair',    label: '+40 ARMOR',    color: '#34d399', x: -18.5, z: 0.5 },
  { id: 1, kind: 'boost',     label: 'TURBO 100%',   color: '#fbbf24', x: 18.5,  z: 0.5 },
  { id: 2, kind: 'overdrive', label: 'RAPID RELOAD', color: '#38bdf8', x: 0.0,   z: -14.5 },
  { id: 3, kind: 'damage',    label: '2X APCR DMG',  color: '#f43f5e', x: 0.0,   z: 14.5 },
  { id: 4, kind: 'repair',    label: '+40 ARMOR',    color: '#34d399', x: -46.0, z: -10.0 },
  { id: 5, kind: 'boost',     label: 'TURBO 100%',   color: '#fbbf24', x: 46.0,  z: 14.0 },
  { id: 6, kind: 'damage',    label: '2X APCR DMG',  color: '#f43f5e', x: -16.0, z: 42.0 },
  { id: 7, kind: 'overdrive', label: 'RAPID RELOAD', color: '#38bdf8', x: 32.0,  z: -32.0 }
];

const BARREL_SLOTS = [
  { id: 0, x: -7.5,  z: -8.5 },
  { id: 1, x: 9.0,   z: -9.0 },
  { id: 2, x: -11.0, z: 7.5 },
  { id: 3, x: 11.5,  z: 7.5 },
  { id: 4, x: 1.5,   z: 2.0 },
  { id: 5, x: -24.0, z: -4.0 },
  { id: 6, x: 24.0,  z: 3.5 },
  { id: 7, x: -38.0, z: 10.0 }
];

const STREAK_LABELS = [
  null,
  null,
  'DOUBLE KILL!',
  'TRIPLE KILL!',
  'MEGA KILL!!',
  'RAMPAGE!!',
  'UNSTOPPABLE!!',
  'GODLIKE!!'
];

/**
 * Goal 5 Full-Craze Arcade Mode Controller.
 * Activated ONLY when the player selects an Arcade Craze, Blitz, Survival, or TDM mode,
 * leaving Free Roam & Classic Skirmish completely clean.
 */
export class CrazeFeaturesController {
  constructor(bridge, network, careerTracker) {
    this.bridge = bridge;
    this.net = network;
    this.career = careerTracker;

    this.activeMode = getModeDef('solo_free_roam');
    this.activeClassId = 1;
    this.isActive = false;
    this.damageMultiplier = 1;
    this._damageBuffUntilMs = 0;

    this._streak = 0;
    this._lastKillMs = 0;
    this._kills = 0;
    this._deaths = 0;

    this.matchEnded = false;
    this.matchRemainingSec = 180;
    this._teamScores = { red: 0, blue: 0 };

    this._pickups = [];
    this._barrels = [];
    this._damageFloats = [];
    this._radarPings = [];

    this._radarCanvas = null;
    this._radarCtx = null;
    this._hitMarkerEl = null;
    this._dmgArrowEl = null;
    this._streakEl = null;
    this._matchBarEl = null;
    this._podiumEl = null;
    this._dmgNumsLayer = null;

    this._sharedPickupGeom = null;
    this._sharedBarrelGeom = null;
    this._tmpProj = new Vector3();
    this._lastTimerDrawSec = -1;
    this._onRematchCallback = null;
    this._onDamageRadiusCallback = null;
    this._localHitFlashTimeout = null;
  }

  mount({ onRematch = null, onBarrelSplash = null } = {}) {
    this._onRematchCallback = onRematch;
    this._onDamageRadiusCallback = onBarrelSplash;
    this._ensureDom();
  }

  setTankClass(classId) {
    this.activeClassId = Number.isFinite(Number(classId)) ? Number(classId) : 1;
    const cls = getTankClassById(this.activeClassId);
    window.__wwtVehiclePhysics?.setClassProfile?.(cls);
    this.bridge.setWeaponProfile({ reloadSec: cls.reloadSec });
    const robot = this.bridge.app?.world?.robot;
    if (robot) {
      robot.maxHealth = cls.maxHealth;
      robot.health = cls.maxHealth;
    }
    const nameEl = document.querySelector('.tank-status-title span');
    if (nameEl) nameEl.textContent = this.isActive ? cls.name : 'T-84 TANK';
    const wpnEl = document.querySelector('.tank-weapon-name');
    if (wpnEl) {
      if (!this.isActive || cls.id === 1) wpnEl.textContent = '88mm KwK CANNON';
      else if (cls.id === 0) wpnEl.textContent = '75mm AUTOLOADER';
      else wpnEl.textContent = '120mm IRONCLAD';
    }
    return cls;
  }

  syncRemoteTimer(remSec) {
    if (!this.isActive || !this.activeMode?.hasMatchTimer || !Number.isFinite(remSec)) return;
    if (Math.abs(this.matchRemainingSec - remSec) > 1.2) {
      this.matchRemainingSec = Math.max(0, remSec);
    }
  }

  getActiveShotDamage() {
    const cls = getTankClassById(this.activeClassId);
    const mult = performance.now() < this._damageBuffUntilMs ? 2 : 1;
    return cls.damage * mult;
  }

  activateMode(modeId, classId = this.activeClassId) {
    this.activeMode = getModeDef(modeId);
    this.isActive = Boolean(this.activeMode.isCraze);
    this.matchEnded = false;
    this.matchRemainingSec = this.activeMode.durationSec || 180;
    this._streak = 0;
    this._kills = 0;
    this._deaths = 0;
    this._teamScores = { red: 0, blue: 0 };
    this._damageBuffUntilMs = 0;
    this.damageMultiplier = 1;

    this.setTankClass(this.isActive ? classId : 1);
    document.body.classList.toggle('craze-mode-active', this.isActive);
    document.body.classList.toggle('craze-tdm-active', Boolean(this.isActive && this.activeMode.isTeamMode));

    if (this._podiumEl) this._podiumEl.classList.remove('active');

    if (this.isActive) {
      this._spawnPickupsAndBarrels();
      this._syncMatchHeader();
    } else {
      this._clearWorldProps();
      if (this._matchBarEl) this._matchBarEl.style.display = 'none';
    }
  }

  deactivate() {
    this.isActive = false;
    this.activeMode = getModeDef('solo_free_roam');
    document.body.classList.remove('craze-mode-active', 'craze-tdm-active');
    this.setTankClass(1);
    this._clearWorldProps();
    if (this._matchBarEl) this._matchBarEl.style.display = 'none';
    if (this._podiumEl) this._podiumEl.classList.remove('active');
    if (this._dmgNumsLayer) this._dmgNumsLayer.innerHTML = '';
  }

  _ensureDom() {
    if (!document.getElementById('craze-hud-match-bar')) {
      const mb = document.createElement('div');
      mb.id = 'craze-hud-match-bar';
      mb.innerHTML = `
        <span id="craze-mode-pill" class="craze-mode-pill">ARCADE CRAZE</span>
        <div id="craze-tdm-scores" class="craze-tdm-scores">
          <span class="team-red">RED <strong id="craze-score-red">0</strong></span>
          <span class="team-vs">VS</span>
          <span class="team-blue"><strong id="craze-score-blue">0</strong> BLUE</span>
        </div>
        <span id="craze-match-timer" class="craze-match-timer">03:00</span>
        <span id="craze-buff-pill" class="craze-buff-pill" style="display:none">2X APCR</span>
      `;
      document.body.appendChild(mb);
    }
    this._matchBarEl = document.getElementById('craze-hud-match-bar');

    if (!document.getElementById('craze-minimap-wrap')) {
      const mm = document.createElement('div');
      mm.id = 'craze-minimap-wrap';
      mm.innerHTML = `
        <div class="craze-radar-frame"></div>
        <canvas id="craze-minimap-canvas" width="164" height="164"></canvas>
        <div class="craze-minimap-label">TACTICAL SONAR</div>
      `;
      document.body.appendChild(mm);
    }
    this._radarCanvas = document.getElementById('craze-minimap-canvas');
    this._radarCtx = this._radarCanvas?.getContext('2d') || null;

    if (!document.getElementById('craze-hit-marker')) {
      const hm = document.createElement('div');
      hm.id = 'craze-hit-marker';
      hm.innerHTML = '<span></span><span></span><span></span><span></span>';
      document.body.appendChild(hm);
    }
    this._hitMarkerEl = document.getElementById('craze-hit-marker');

    if (!document.getElementById('craze-dmg-arrow')) {
      const da = document.createElement('div');
      da.id = 'craze-dmg-arrow';
      document.body.appendChild(da);
    }
    this._dmgArrowEl = document.getElementById('craze-dmg-arrow');

    if (!document.getElementById('craze-streak-banner')) {
      const sb = document.createElement('div');
      sb.id = 'craze-streak-banner';
      document.body.appendChild(sb);
    }
    this._streakEl = document.getElementById('craze-streak-banner');

    if (!document.getElementById('craze-dmg-numbers')) {
      const dn = document.createElement('div');
      dn.id = 'craze-dmg-numbers';
      document.body.appendChild(dn);
    }
    this._dmgNumsLayer = document.getElementById('craze-dmg-numbers');

    if (!document.getElementById('craze-podium-overlay')) {
      const pd = document.createElement('div');
      pd.id = 'craze-podium-overlay';
      pd.innerHTML = `
        <div class="craze-podium-card">
          <div class="craze-podium-kicker">MATCH COMPLETE</div>
          <h2 id="craze-podium-title" class="craze-podium-title">VICTORY!</h2>
          <p id="craze-podium-sub" class="craze-podium-sub"></p>
          <div id="craze-podium-rows" class="craze-podium-rows"></div>
          <div id="craze-career-summary" class="craze-career-summary"></div>
          <div class="craze-podium-actions">
            <button id="craze-btn-rematch" class="mp-deploy-squad-btn" type="button">PLAY AGAIN / REMATCH</button>
            <button id="craze-btn-exit" class="mp-action-btn mp-action-btn--ghost" type="button">RETURN TO MENU</button>
          </div>
        </div>
      `;
      document.body.appendChild(pd);
      pd.querySelector('#craze-btn-rematch')?.addEventListener('click', () => {
        this._podiumEl.classList.remove('active');
        this._onRematchCallback?.();
      });
      pd.querySelector('#craze-btn-exit')?.addEventListener('click', () => {
        this._podiumEl.classList.remove('active');
        this.bridge.openMenu();
      });
    }
    this._podiumEl = document.getElementById('craze-podium-overlay');
  }

  _clearWorldProps() {
    for (const pk of this._pickups) {
      pk.mesh?.parent?.remove(pk.mesh);
    }
    this._pickups = [];

    for (const br of this._barrels) {
      br.mesh?.parent?.remove(br.mesh);
    }
    this._barrels = [];
  }

  _spawnPickupsAndBarrels() {
    this._clearWorldProps();
    const world = this.bridge.app?.world;
    const scene = world?.scene;
    if (!scene) return;

    this._sharedPickupGeom ||= new BoxGeometry(0.62, 0.62, 0.62);
    this._sharedPickupRingGeom ||= new CylinderGeometry(0.82, 0.92, 0.08, 16);
    this._sharedBarrelGeom ||= new CylinderGeometry(0.38, 0.40, 1.08, 12);
    this._sharedBarrelBandGeom ||= new CylinderGeometry(0.41, 0.41, 0.24, 12);
    this._sharedBarrelRimGeom ||= new CylinderGeometry(0.42, 0.42, 0.08, 12);
    this._sharedPickupMats ||= new Map();
    this._sharedRingMats ||= new Map();
    this._sharedBarrelMats ||= null;

    for (const slot of POWERUP_SLOTS) {
      const y = this._sampleGroundY(world, slot.x, slot.z) + 0.72;
      const g = new Group();
      g.position.set(slot.x, y, slot.z);
      g.name = `CrazePickup_${slot.id}_${slot.kind}`;

      let mat = this._sharedPickupMats.get(slot.color);
      if (!mat) {
        mat = new MeshLambertMaterial({
          color: new Color(slot.color),
          emissive: new Color(slot.color),
          emissiveIntensity: 0.45
        });
        this._sharedPickupMats.set(slot.color, mat);
      }
      const crystal = new Mesh(this._sharedPickupGeom, mat);
      crystal.rotation.set(Math.PI * 0.25, Math.PI * 0.25, 0);
      g.add(crystal);

      let baseRingMat = this._sharedRingMats.get(slot.color);
      if (!baseRingMat) {
        baseRingMat = new MeshBasicMaterial({
          color: new Color(slot.color),
          transparent: true,
          opacity: 0.38
        });
        this._sharedRingMats.set(slot.color, baseRingMat);
      }
      const baseRing = new Mesh(this._sharedPickupRingGeom, baseRingMat);
      baseRing.position.y = -0.62;
      g.add(baseRing);

      scene.add(g);
      this._pickups.push({
        ...slot,
        baseY: y,
        mesh: g,
        mat,
        extraMat: baseRingMat,
        active: true,
        respawnAtMs: 0
      });
    }

    if (!this._sharedBarrelMats) {
      this._sharedBarrelMats = {
        bodyMat: new MeshLambertMaterial({ color: new Color('#b91c1c') }),
        bandMat: new MeshLambertMaterial({ color: new Color('#fbbf24') }),
        rimMat: new MeshLambertMaterial({ color: new Color('#1f2937') })
      };
    }
    const { bodyMat, bandMat, rimMat } = this._sharedBarrelMats;

    for (const bSlot of BARREL_SLOTS) {
      const y = this._sampleGroundY(world, bSlot.x, bSlot.z) + 0.54;
      const g = new Group();
      g.position.set(bSlot.x, y, bSlot.z);
      g.name = `CrazeExplosiveBarrel_${bSlot.id}`;

      const drum = new Mesh(this._sharedBarrelGeom, bodyMat);
      const band = new Mesh(this._sharedBarrelBandGeom, bandMat);
      const topRim = new Mesh(this._sharedBarrelRimGeom, rimMat);
      const botRim = new Mesh(this._sharedBarrelRimGeom, rimMat);
      topRim.position.y = 0.50;
      botRim.position.y = -0.50;

      g.add(drum, band, topRim, botRim);
      scene.add(g);
      this._barrels.push({
        ...bSlot,
        y,
        mesh: g,
        mat: bodyMat,
        extraMats: [bandMat, rimMat],
        alive: true,
        respawnAtMs: 0
      });
    }
  }

  _sampleGroundY(world, x, z) {
    const th = world?.terrain?.getHeightAt?.(x, z);
    const ty = (th && Number.isFinite(th.y)) ? th.y : 0.0;
    const distFromCenter = Math.hypot(x, z);
    // Compound plateau is around y=3.12 inside center compound, grasslands y~0 outside
    if (distFromCenter < 24) return Math.max(ty, 3.12);
    return ty;
  }

  onLocalHitConfirm({ targetId, worldPos, dmg = 25, isKill = false, isCrit = false } = {}) {
    if (!this.isActive) return;
    this.career?.recordHit();
    window.__wwt?.audio?.playHitMarker(isCrit || dmg >= 35, isKill);

    if (this._hitMarkerEl) {
      this._hitMarkerEl.classList.remove('active', 'is-kill');
      void this._hitMarkerEl.offsetWidth;
      this._hitMarkerEl.classList.add('active');
      if (isKill) this._hitMarkerEl.classList.add('is-kill');
      clearTimeout(this._localHitFlashTimeout);
      this._localHitFlashTimeout = setTimeout(() => {
        this._hitMarkerEl?.classList.remove('active', 'is-kill');
      }, 220);
    }

    if (worldPos) {
      this.spawnFloatingText(worldPos, isKill ? `DESTROYED!` : `-${Math.round(dmg)}`, isKill ? '#fbbf24' : '#ffffff');
    }

    if (isKill) {
      this._kills++;
      const now = performance.now();
      this._streak = (now - this._lastKillMs < 9500) ? this._streak + 1 : 1;
      this._lastKillMs = now;
      this.career?.recordKill(this._streak);

      if (this._streak >= 2) {
        const label = STREAK_LABELS[Math.min(STREAK_LABELS.length - 1, this._streak)] || `${this._streak}x STREAK!`;
        this._showStreakBanner(`${label} (${this._streak} STREAK)`);
        window.__wwt?.audio?.playStreak(this._streak);
      }
    }
  }

  onIncomingDamageDirection(attackerPos, playerPos, camYaw) {
    if (!this.isActive || !this._dmgArrowEl || !attackerPos || !playerPos) return;
    const dx = attackerPos.x - playerPos.x;
    const dz = attackerPos.z - playerPos.z;
    const worldAngle = Math.atan2(dx, dz);
    const rel = worldAngle - (camYaw || 0);
    const deg = (rel * 180) / Math.PI;
    this._dmgArrowEl.style.transform = `translate(-50%, -50%) rotate(${Math.round(deg)}deg)`;
    this._dmgArrowEl.classList.remove('flash');
    void this._dmgArrowEl.offsetWidth;
    this._dmgArrowEl.classList.add('flash');
  }

  onRadarFirePing(x, z) {
    if (!this.isActive) return;
    this._radarPings.push({ x, z, life: 0.9 });
  }

  spawnFloatingText(worldPos, text, color = '#fbbf24') {
    if (!this.isActive || !this._dmgNumsLayer) return;
    const cam = this.bridge.app?.world?.camera?.instance;
    if (!cam) return;
    this._tmpProj.set(worldPos.x, (worldPos.y || 3.5) + 1.4, worldPos.z).project(cam);
    if (this._tmpProj.z < -1 || this._tmpProj.z > 1) return;
    const sx = (this._tmpProj.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-this._tmpProj.y * 0.5 + 0.5) * window.innerHeight;

    const el = document.createElement('div');
    el.className = 'craze-dmg-float';
    el.textContent = text;
    el.style.color = color;
    el.style.left = `${Math.round(sx)}px`;
    el.style.top = `${Math.round(sy)}px`;
    this._dmgNumsLayer.appendChild(el);
    setTimeout(() => el.remove(), 780);
  }

  _showStreakBanner(text) {
    if (!this._streakEl) return;
    this._streakEl.textContent = text;
    this._streakEl.classList.remove('active');
    void this._streakEl.offsetWidth;
    this._streakEl.classList.add('active');
  }

  handleRemotePickupEvent(ev) {
    const pk = this._pickups.find(p => p.id === ev.idx);
    if (!pk) return;
    pk.active = Boolean(ev.active);
    pk.mesh.visible = pk.active;
    pk.respawnAtMs = performance.now() + 14000;
  }

  handleRemoteBarrelEvent(ev) {
    const br = this._barrels.find(b => b.id === ev.idx);
    if (!br) return;
    br.alive = Boolean(ev.alive);
    br.mesh.visible = br.alive;
    br.respawnAtMs = performance.now() + 16000;
    if (!br.alive) {
      window.__wwt?.vfxPool?.spawnExplosion?.(this.bridge.app?.world?.scene, br.mesh.position, '#ff521c', 3.4, 0.55);
    }
  }

  _applyPickupLocally(pk) {
    const robot = this.bridge.app?.world?.robot;
    if (pk.kind === 'repair' && robot) {
      robot.health = Math.min(robot.maxHealth || 100, (robot.health || 100) + 40);
    } else if (pk.kind === 'boost') {
      window.__wwtVehiclePhysics?.refillBoost?.(100);
    } else if (pk.kind === 'overdrive') {
      this.bridge.triggerOverdrive(9000);
    } else if (pk.kind === 'damage') {
      this._damageBuffUntilMs = performance.now() + 10000;
    }
    window.__wwt?.audio?.playPickup?.(pk.kind);
    this.spawnFloatingText(pk.mesh.position, pk.label, pk.color);
    this._showStreakBanner(pk.label);
  }

  checkProjectileAgainstBarrels(pos, shooterIsLocal = true) {
    if (!this.isActive || !pos) return false;
    const now = performance.now();
    for (const br of this._barrels) {
      if (!br.alive) continue;
      if (Math.hypot(pos.x - br.x, pos.z - br.z) < 1.35 && Math.abs(pos.y - br.y) < 1.4) {
        br.alive = false;
        br.mesh.visible = false;
        br.respawnAtMs = now + 16000;

        const scene = this.bridge.app?.world?.scene;
        window.__wwt?.vfxPool?.spawnExplosion?.(scene, br.mesh.position, '#ff4500', 3.8, 0.6);
        window.__wwt?.audio?.playTankCollide?.(10);

        if (shooterIsLocal) {
          this._onDamageRadiusCallback?.(br.mesh.position, 7.5, 45);
        }
        if (this.net?.role) {
          const pkt = { type: 'barrel_boom', idx: br.id, alive: false };
          if (this.net.role === 'host') this.net.broadcastEvent(pkt);
          else this.net.sendEventToHost(pkt);
        }
        return true;
      }
    }
    return false;
  }

  updateScores({ red = 0, blue = 0 } = {}) {
    this._teamScores.red = red;
    this._teamScores.blue = blue;
  }

  _syncMatchHeader() {
    if (!this._matchBarEl) return;
    this._matchBarEl.style.display = (this.isActive && !this.bridge.isMenuOpen) ? 'flex' : 'none';
    const modePill = document.getElementById('craze-mode-pill');
    if (modePill) modePill.textContent = this.activeMode.name;

    const tdmEl = document.getElementById('craze-tdm-scores');
    if (tdmEl) tdmEl.style.display = this.activeMode.isTeamMode ? 'inline-flex' : 'none';
    const rEl = document.getElementById('craze-score-red');
    const bEl = document.getElementById('craze-score-blue');
    if (rEl) rEl.textContent = String(this._teamScores.red);
    if (bEl) bEl.textContent = String(this._teamScores.blue);

    const timerEl = document.getElementById('craze-match-timer');
    if (timerEl) {
      if (this.activeMode.hasMatchTimer) {
        const sec = Math.max(0, Math.ceil(this.matchRemainingSec));
        if (sec !== this._lastTimerDrawSec) {
          this._lastTimerDrawSec = sec;
          const m = Math.floor(sec / 60);
          const s = sec % 60;
          timerEl.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        }
        timerEl.style.display = 'inline-block';
      } else {
        timerEl.style.display = 'none';
      }
    }

    const buffEl = document.getElementById('craze-buff-pill');
    if (buffEl) {
      const dmgBuff = performance.now() < this._damageBuffUntilMs;
      const ovBuff = performance.now() < (this.bridge._overdriveUntilMs || 0);
      if (dmgBuff || ovBuff) {
        buffEl.textContent = dmgBuff && ovBuff ? '2X DMG + RAPID' : (dmgBuff ? '2X APCR ACTIVE' : 'RAPID RELOAD');
        buffEl.style.display = 'inline-block';
      } else {
        buffEl.style.display = 'none';
      }
    }
  }

  showVictoryPodium({ winnerTitle, subtitle, standings = [], didLocalWin = false } = {}) {
    if (this.matchEnded) return;
    this.matchEnded = true;
    this.career?.recordMatchEnd(didLocalWin);
    window.__wwt?.audio?.playStreak?.(4);

    if (!this._podiumEl) return;
    const titleEl = document.getElementById('craze-podium-title');
    const subEl = document.getElementById('craze-podium-sub');
    const rowsEl = document.getElementById('craze-podium-rows');
    const careerEl = document.getElementById('craze-career-summary');

    if (titleEl) titleEl.textContent = winnerTitle || 'MATCH COMPLETE!';
    if (subEl) subEl.textContent = subtitle || '';
    if (rowsEl) {
      rowsEl.innerHTML = standings.slice(0, 6).map((row, idx) => {
        const liv = getLiveryById(row.colorId || 0);
        return `
          <div class="craze-pod-row ${row.isSelf ? 'is-self' : ''}">
            <span class="craze-pod-rank">#${idx + 1}</span>
            <span class="mp-sb-swatch" style="background:${liv.hex}"></span>
            <span class="craze-pod-name">${row.name}</span>
            <span class="craze-pod-score">${row.kills} KILLS</span>
          </div>
        `;
      }).join('');
    }
    if (careerEl && this.career) {
      const c = this.career.stats;
      careerEl.textContent = `CAREER RECORD: ${c.kills} KILLS · ${c.wins} WINS · ${this.career.getAccuracyPct()}% ACCURACY · BEST STREAK ${c.bestStreak}`;
    }
    this._podiumEl.classList.add('active');
  }

  step(dt, playerPos, playerYaw, radarEntities = [], standings = []) {
    if (!this.isActive || this.bridge.isMenuOpen) {
      if (this._matchBarEl) this._matchBarEl.style.display = 'none';
      return;
    }

    const now = performance.now();

    // Animate collectibles & check local pickup overlap
    for (const pk of this._pickups) {
      if (!pk.active) {
        if (now >= pk.respawnAtMs) {
          pk.active = true;
          pk.mesh.visible = true;
        }
        continue;
      }
      pk.mesh.rotation.y += 2.1 * dt;
      pk.mesh.position.y = pk.baseY + Math.sin(now * 0.004 + pk.id) * 0.16;

      if (playerPos && Math.hypot(playerPos.x - pk.x, playerPos.z - pk.z) < 1.85) {
        pk.active = false;
        pk.mesh.visible = false;
        pk.respawnAtMs = now + 14000;
        this._applyPickupLocally(pk);
        if (this.net?.role) {
          const pkt = { type: 'pickup_state', idx: pk.id, active: false };
          if (this.net.role === 'host') this.net.broadcastEvent(pkt);
          else this.net.sendEventToHost(pkt);
        }
      }
    }

    for (const br of this._barrels) {
      if (!br.alive && now >= br.respawnAtMs) {
        br.alive = true;
        br.mesh.visible = true;
      }
    }

    // Match Timer & End Check (Host/Solo authoritative)
    if (this.activeMode.hasMatchTimer && !this.matchEnded) {
      if (!this.net?.role || this.net.role === 'host' || this.activeMode.category === 'solo') {
        this.matchRemainingSec = Math.max(0, this.matchRemainingSec - dt);
        const hitKillTarget = this.activeMode.isTeamMode
          ? (this._teamScores.red >= this.activeMode.killTarget || this._teamScores.blue >= this.activeMode.killTarget)
          : standings.some(s => (s.kills || 0) >= this.activeMode.killTarget);

        if (this.matchRemainingSec <= 0 || hitKillTarget) {
          const sorted = [...standings].sort((a, b) => (b.kills || 0) - (a.kills || 0));
          const top = sorted[0];
          const winningTeam = this.activeMode.isTeamMode
            ? (this._teamScores.red >= this._teamScores.blue ? 1 : 2)
            : 0;
          const winnerTitle = this.activeMode.isTeamMode
            ? (winningTeam === 1 ? 'RED SQUAD VICTORY!' : 'BLUE SQUAD VICTORY!')
            : `${top?.name || 'COMMANDER'} WINS!`;
          const sub = this.activeMode.isTeamMode
            ? `FINAL SCORE · RED ${this._teamScores.red} - ${this._teamScores.blue} BLUE`
            : `TOP SCORE · ${top?.kills || 0} ELIMINATIONS`;
          const myTeamWin = this.activeMode.isTeamMode
            ? ((this.net?.localProfile?.team || 1) === winningTeam)
            : Boolean(top?.isSelf);

          if (this.net?.role === 'host') {
            this.net.broadcastEvent({ type: 'match_end', winnerTitle, subtitle: sub, winningTeam, standings: sorted });
          }
          this.showVictoryPodium({ winnerTitle, subtitle: sub, standings: sorted, didLocalWin: myTeamWin });
        }
      }
    }

    this._syncMatchHeader();
    this._renderRadar(dt, playerPos, playerYaw, radarEntities);
  }

  _renderRadar(dt, playerPos, playerYaw, entities) {
    const ctx = this._radarCtx;
    if (!ctx || !playerPos) return;
    const size = 164;
    const half = size * 0.5;
    const scale = 1.04;
    const maxR = half - 10;
    const nowSec = performance.now() * 0.001;

    ctx.clearRect(0, 0, size, size);

    // Circular clip inside precision scope
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, maxR + 4, 0, Math.PI * 2);
    ctx.clip();

    // Radial military scope background
    const bg = ctx.createRadialGradient(half, half, 4, half, half, maxR);
    bg.addColorStop(0, 'rgba(13, 30, 26, 0.94)');
    bg.addColorStop(0.75, 'rgba(8, 17, 20, 0.96)');
    bg.addColorStop(1, 'rgba(5, 10, 14, 0.98)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Rotating sonar sweep beam cone
    const sweepAngle = (nowSec * 1.9) % (Math.PI * 2);
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(sweepAngle);
    const sweepGrad = ctx.createLinearGradient(0, 0, maxR, 28);
    sweepGrad.addColorStop(0, 'rgba(16, 185, 129, 0.34)');
    sweepGrad.addColorStop(1, 'rgba(16, 185, 129, 0.0)');
    ctx.fillStyle = sweepGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, maxR, -0.45, 0.05);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.62)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(maxR, 0);
    ctx.stroke();
    ctx.restore();

    // Range rings & reticle ticks
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.18)';
    ctx.lineWidth = 1;
    for (const r of [24, 48, maxR]) {
      ctx.beginPath();
      ctx.arc(half, half, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.12)';
    ctx.beginPath();
    ctx.moveTo(half - maxR, half);
    ctx.lineTo(half + maxR, half);
    ctx.moveTo(half, half - maxR);
    ctx.lineTo(half, half + maxR);
    ctx.stroke();

    // Outer perimeter azimuth tick marks
    for (let deg = 0; deg < 360; deg += 15) {
      const a = (deg * Math.PI) / 180;
      const inner = deg % 45 === 0 ? maxR - 6 : maxR - 3;
      ctx.strokeStyle = deg % 90 === 0 ? 'rgba(251, 191, 36, 0.7)' : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = deg % 90 === 0 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(half + Math.cos(a) * inner, half + Math.sin(a) * inner);
      ctx.lineTo(half + Math.cos(a) * maxR, half + Math.sin(a) * maxR);
      ctx.stroke();
    }

    // Highway cross overlay shifted relative to player
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(half - playerPos.x * scale, 0);
    ctx.lineTo(half - playerPos.x * scale, size);
    ctx.moveTo(0, half - playerPos.z * scale);
    ctx.lineTo(size, half - playerPos.z * scale);
    ctx.stroke();
    ctx.lineWidth = 1;

    // Power-up supply diamonds
    for (const pk of this._pickups) {
      if (!pk.active) continue;
      const dx = (pk.x - playerPos.x) * scale;
      const dz = (pk.z - playerPos.z) * scale;
      const d = Math.hypot(dx, dz);
      const ratio = d > maxR - 8 ? (maxR - 8) / d : 1;
      const rx = half + dx * ratio;
      const rz = half + dz * ratio;
      ctx.save();
      ctx.translate(rx, rz);
      ctx.rotate(Math.PI * 0.25);
      ctx.fillStyle = pk.color;
      ctx.fillRect(-2.5, -2.5, 5, 5);
      ctx.restore();
    }

    // Gunfire ping waves
    for (let i = this._radarPings.length - 1; i >= 0; i--) {
      const pg = this._radarPings[i];
      pg.life -= dt;
      if (pg.life <= 0) {
        this._radarPings.splice(i, 1);
        continue;
      }
      const rx = half + (pg.x - playerPos.x) * scale;
      const rz = half + (pg.z - playerPos.z) * scale;
      ctx.strokeStyle = `rgba(251, 191, 36, ${pg.life.toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(rx, rz, 4 + (1 - pg.life) * 11, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Hostile & Friendly Tank Blips clamped cleanly inside radar radius
    for (let i = 0; i < entities.length; i++) {
      const ent = entities[i];
      if (!ent || !ent.alive) continue;
      const dx = (ent.x - playerPos.x) * scale;
      const dz = (ent.z - playerPos.z) * scale;
      const d = Math.hypot(dx, dz);
      const clampR = d > maxR - 7 ? (maxR - 7) / d : 1;
      const rx = half + dx * clampR;
      const rz = half + dz * clampR;

      ctx.save();
      ctx.translate(rx, rz);
      if (ent.isBoss) {
        ctx.rotate(Math.PI * 0.25);
        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 1.2;
        ctx.fillRect(-4.5, -4.5, 9, 9);
        ctx.strokeRect(-4.5, -4.5, 9, 9);
      } else {
        ctx.fillStyle = ent.isFriendly ? '#38bdf8' : '#ef4444';
        ctx.beginPath();
        ctx.arc(0, 0, 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Center Player Turret View Cone + Crisp Tank Arrow
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(-(playerYaw || 0) + Math.PI * 0.5);
    ctx.fillStyle = 'rgba(52, 211, 153, 0.16)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-14, -34);
    ctx.lineTo(14, -34);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#34d399';
    ctx.strokeStyle = '#052e16';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Cardinal N indicator cleanly etched along outer top ring
    ctx.fillStyle = '#fbbf24';
    ctx.font = '900 9px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N', half, 13);
  }
}
