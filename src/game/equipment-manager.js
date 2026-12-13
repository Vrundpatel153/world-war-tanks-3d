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

const EQUIP_CRATE_SLOTS = [
  { id: 0, kind: 'medkit',  label: '+110% MEDKIT', color: '#10b981', x: -12.0, z: -12.0 },
  { id: 1, kind: 'shield',  label: 'HEX SHIELD',   color: '#38bdf8', x: 12.0,  z: -12.0 },
  { id: 2, kind: 'sniper',  label: 'SNIPER KIT',   color: '#a78bfa', x: -12.0, z: 12.0 },
  { id: 3, kind: 'shotgun', label: 'DOUBLE SHOTGUN', color: '#f97316', x: 12.0, z: 12.0 }
];

/**
 * Player Tactical Equipment & 3D Turret/Shield Attachment System:
 *   [1] MEDKIT  - Heals +55 HP and boosts effective Max HP cap +10% (110%)
 *   [2] SHIELD  - 6.0s animated transparent 3D Polyhexagonal Shield dome (blocks all damage)
 *   [3] SNIPER  - 6 rounds, 3D scope + elongated barrel, scroll-wheel deep zoom, zero-falloff dmg
 *   [4] SHOTGUN - 6 shells, 3D double-barrel turret conversion, 5-pellet spread blast
 */
export class EquipmentManager {
  constructor(bridge) {
    this.bridge = bridge;
    this.counts = { medkit: 1, shield: 1, sniper: 1, shotgun: 1 };
    this.activeWeapon = 'normal'; // 'normal' | 'sniper' | 'shotgun'
    this.weaponAmmo = 0;          // remaining rounds for sniper/shotgun
    this.shieldRemaining = 0;     // seconds remaining for 6s hex shield

    this._shieldGroup = null;
    this._shieldWireMesh = null;
    this._shieldCoreMesh = null;
    this._sniperGroup = null;
    this._shotgunGroup = null;
    this._baseBarrelScaleX = null;
    this._baseBarrelPosX = null;
    this._attachedTurret = null;
    this._attachedBody = null;

    this._crates = [];
    this._crateGeom = null;
    this._crateRingGeom = null;
    this._dockEl = null;
    this._onKeyDown = e => this._handleKeyDown(e);
  }

  mount() {
    this._ensureDockUI();
    this._ensureScopeOverlay();
    window.addEventListener('keydown', this._onKeyDown);
    this._syncDockUI();
  }

  resetForMatch() {
    this.counts = { medkit: 1, shield: 1, sniper: 1, shotgun: 1 };
    this.activeWeapon = 'normal';
    this.weaponAmmo = 0;
    this.shieldRemaining = 0;
    this._detachWeaponVisuals();
    this._setShieldVisible(false);
    this._spawnCrates();
    this._syncDockUI();
  }

  isShieldActive() {
    return this.shieldRemaining > 0;
  }

  getActiveShotDamageScale(baseDmg, isPellet = false) {
    if (this.activeWeapon === 'shotgun' || isPellet) {
      return Math.max(10, Math.round(baseDmg * 0.48)); // 5 pellets * 0.48 = 2.4x total close punch
    }
    return baseDmg;
  }

  _handleKeyDown(e) {
    if (e.repeat || window.isGameMenuOpen || window.__wwtChatOpen) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (e.code === 'Digit1') this.useSlot('medkit');
    else if (e.code === 'Digit2') this.useSlot('shield');
    else if (e.code === 'Digit3') this.useSlot('sniper');
    else if (e.code === 'Digit4') this.useSlot('shotgun');
  }

  useSlot(kind) {
    if (window.isGameMenuOpen) return false;
    const world = this.bridge.app?.world;
    const robot = world?.robot;
    if (!robot || robot.isDead) return false;
    if ((this.counts[kind] || 0) <= 0) return false;

    if (kind === 'medkit') {
      const baseMax = robot._baseMaxHealth || robot.maxHealth || 100;
      robot._baseMaxHealth = baseMax;
      const boostedMax = Math.round(baseMax * 1.10);
      robot.maxHealth = boostedMax;
      robot.health = Math.min(boostedMax, Math.round((robot.health ?? baseMax) + 55));
      this.counts.medkit--;
      this._showBanner(`MEDKIT ACTIVATED · ARMOR ${Math.round((robot.health / baseMax) * 100)}% (MAX 110%)`);
      this.bridge._playUiClick?.();
      this._syncDockUI();
      return true;
    }

    if (kind === 'shield') {
      this.shieldRemaining = 6.0;
      this.counts.shield--;
      this._ensureShieldVisual();
      this._setShieldVisible(true);
      this._showBanner('POLYHEX SHIELD ACTIVE · 6.0s INVULNERABILITY');
      this.bridge._playUiClick?.();
      this._syncDockUI();
      return true;
    }

    if (kind === 'sniper') {
      this.counts.sniper--;
      this.activeWeapon = 'sniper';
      this.weaponAmmo = 6;
      this._applySniperVisuals();
      this._showBanner('SNIPER KIT EQUIPPED · 6 ROUNDS · SCROLL WHEEL TO DEEP ZOOM');
      this.bridge._playUiClick?.();
      this._syncDockUI();
      return true;
    }

    if (kind === 'shotgun') {
      this.counts.shotgun--;
      this.activeWeapon = 'shotgun';
      this.weaponAmmo = 6;
      this._applyShotgunVisuals();
      this._showBanner('DOUBLE-BARREL SHOTGUN EQUIPPED · 6 SHELLS');
      this.bridge._playUiClick?.();
      this._syncDockUI();
      return true;
    }
    return false;
  }

  consumeActiveWeaponShot() {
    if (this.activeWeapon === 'normal') return;
    if (this.activeWeapon === 'shotgun') {
      this.triggerShotgunRecoil();
    }
    this.weaponAmmo = Math.max(0, this.weaponAmmo - 1);
    if (this.weaponAmmo <= 0) {
      const prev = this.activeWeapon.toUpperCase();
      this.activeWeapon = 'normal';
      this._detachWeaponVisuals();
      this._showBanner(`${prev} EMPTY · REVERTED TO 88mm CANNON`);
    }
    this._syncDockUI();
  }

  triggerShotgunRecoil() {
    if (!this._shotgunGroup) return;
    this._shotgunGroup.userData.kick = 0.24;
  }

  step(dt, world) {
    // 1. Animate 6s Polyhexagonal Shield
    if (this.shieldRemaining > 0) {
      this.shieldRemaining = Math.max(0, this.shieldRemaining - dt);
      if (this.shieldRemaining <= 0) {
        this._setShieldVisible(false);
        this._showBanner('POLYHEX SHIELD DEPLETED');
      } else if (this._shieldGroup) {
        this._ensureShieldVisual();
        const t = performance.now() * 0.001;
        this._shieldGroup.rotation.y += dt * 1.15;
        this._shieldGroup.rotation.x = Math.sin(t * 1.6) * 0.14;
        const pulse = 0.85 + Math.sin(t * 7.5) * 0.15;
        const fade = this.shieldRemaining < 1.0 ? this.shieldRemaining : 1.0;
        if (this._shieldWireMesh?.material) {
          this._shieldWireMesh.material.opacity = 0.78 * pulse * fade;
        }
        if (this._shieldCoreMesh?.material) {
          this._shieldCoreMesh.material.opacity = 0.18 * pulse * fade;
        }
      }
      this._syncDockUI();
    }

    // 2. Shotgun double-barrel recoil spring recovery
    if (this._shotgunGroup && this._shotgunGroup.visible) {
      const k = this._shotgunGroup.userData.kick || 0;
      if (k > 0.002) {
        const next = k * Math.exp(-16 * dt);
        this._shotgunGroup.userData.kick = next;
        this._shotgunGroup.position.x = -next;
      } else if (k !== 0) {
        this._shotgunGroup.userData.kick = 0;
        this._shotgunGroup.position.x = 0;
      }
    }

    // 3. Step arena equipment crates & pickup detection
    const rb = world?.physicsWorld?.robotRigidBody;
    const pPos = rb?.translation?.();
    const now = performance.now();
    for (const cr of this._crates) {
      if (!cr.active) {
        if (now >= cr.respawnAtMs) {
          cr.active = true;
          cr.mesh.visible = true;
        }
        continue;
      }
      cr.mesh.rotation.y += dt * 1.8;
      cr.mesh.position.y = cr.baseY + Math.sin(now * 0.004 + cr.id) * 0.18;
      if (pPos && Math.hypot(pPos.x - cr.x, pPos.z - cr.z) < 2.2) {
        cr.active = false;
        cr.mesh.visible = false;
        cr.respawnAtMs = now + 18000;
        this.counts[cr.kind] = Math.min(3, (this.counts[cr.kind] || 0) + 1);
        this._showBanner(`PICKED UP ${cr.label}`);
        this.bridge._playUiClick?.();
        this._syncDockUI();
      }
    }

    // 4. Sync Sniper Optical Scope HUD vignette & live magnification readout
    const sniperOn = this.activeWeapon === 'sniper' && this.weaponAmmo > 0;
    document.body.classList.toggle('sniper-scope-active', sniperOn);
    if (sniperOn && this._scopeBadgeEl) {
      const fov = world?.camera?.instance?.fov || 14;
      const mag = Math.max(2.0, Math.min(8.0, 48 / Math.max(7, fov)));
      this._scopeBadgeEl.textContent = `SNIPER ${mag.toFixed(1)}× · SCROLL WHEEL ZOOM · ZERO FALLOFF`;
    }
  }

  _ensureShieldVisual() {
    const model = this.bridge.app?.world?.robot?.model;
    const host = model?.default || model?.object3D;
    if (!host) return;
    if (this._shieldGroup && this._attachedBody === host) return;
    if (this._shieldGroup?.parent) this._shieldGroup.parent.remove(this._shieldGroup);

    const g = new Group();
    g.name = 'PolyhexShieldDome';
    g.position.set(0, 0.85, 0);

    // Dual-layer low-poly geodesic hex/tri shield dome
    const wireGeom = new SphereGeometry(2.05, 6, 4);
    const wireMat = new MeshBasicMaterial({
      color: new Color('#38bdf8'),
      wireframe: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false
    });
    const wireMesh = new Mesh(wireGeom, wireMat);

    const coreGeom = new SphereGeometry(1.98, 6, 4);
    const coreMat = new MeshBasicMaterial({
      color: new Color('#0ea5e9'),
      transparent: true,
      opacity: 0.18,
      side: 2,
      depthWrite: false
    });
    const coreMesh = new Mesh(coreGeom, coreMat);

    g.add(coreMesh, wireMesh);
    g.visible = false;
    host.add(g);

    this._shieldGroup = g;
    this._shieldWireMesh = wireMesh;
    this._shieldCoreMesh = coreMesh;
    this._attachedBody = host;
  }

  _setShieldVisible(vis) {
    if (this._shieldGroup) this._shieldGroup.visible = vis;
  }

  _detachWeaponVisuals() {
    const model = this.bridge.app?.world?.robot?.model;
    if (model?.barrel) {
      model.barrel.visible = true;
      if (this._baseBarrelScaleX !== null) {
        model.barrel.scale.x = this._baseBarrelScaleX;
      }
    }
    if (this._sniperGroup) this._sniperGroup.visible = false;
    if (this._shotgunGroup) this._shotgunGroup.visible = false;
  }

  _ensureTurretAttachments() {
    const model = this.bridge.app?.world?.robot?.model;
    const turret = model?.turret;
    if (!turret) return null;

    if (model.barrel && this._baseBarrelScaleX === null) {
      this._baseBarrelScaleX = model.barrel.scale.x || 1;
      this._baseBarrelPosX = model.barrel.position.x || 0;
    }

    if (this._attachedTurret === turret && this._sniperGroup && this._shotgunGroup) {
      return { turret, model };
    }

    if (this._sniperGroup?.parent) this._sniperGroup.parent.remove(this._sniperGroup);
    if (this._shotgunGroup?.parent) this._shotgunGroup.parent.remove(this._shotgunGroup);

    const gunmetal = new MeshLambertMaterial({ color: new Color('#1e293b') });
    const darkSteel = new MeshLambertMaterial({ color: new Color('#0f172a') });
    const cyanLens = new MeshBasicMaterial({ color: new Color('#38bdf8') });
    const orangeAccent = new MeshBasicMaterial({ color: new Color('#f97316') });

    // 1. 3D Sniper Scope + Muzzle Brake Group (mounted on turret)
    const sg = new Group();
    sg.name = 'SniperAttachment3D';
    const scopeTube = new Mesh(new CylinderGeometry(0.085, 0.085, 0.72, 10), darkSteel);
    scopeTube.rotation.z = Math.PI * 0.5;
    scopeTube.position.set(0.05, 0.52, 0.14);
    const scopeMountA = new Mesh(new BoxGeometry(0.08, 0.18, 0.07), gunmetal);
    scopeMountA.position.set(-0.12, 0.42, 0.14);
    const scopeMountB = new Mesh(new BoxGeometry(0.08, 0.18, 0.07), gunmetal);
    scopeMountB.position.set(0.22, 0.42, 0.14);
    const scopeLens = new Mesh(new CylinderGeometry(0.075, 0.075, 0.04, 10), cyanLens);
    scopeLens.rotation.z = Math.PI * 0.5;
    scopeLens.position.set(0.41, 0.52, 0.14);
    const muzzleBrake = new Mesh(new BoxGeometry(0.24, 0.18, 0.22), darkSteel);
    muzzleBrake.position.set(1.75, 0.05, 0);
    sg.add(scopeTube, scopeMountA, scopeMountB, scopeLens, muzzleBrake);
    sg.visible = false;
    turret.add(sg);

    // 2. 3D Double-Barrel Shotgun Turret Assembly (replaces single barrel while active)
    const sh = new Group();
    sh.name = 'ShotgunDoubleBarrel3D';
    const bPos = model.barrel ? model.barrel.position : new Vector3(0.55, 0.05, 0);
    const baseY = bPos.y || 0.04;
    const baseX = (bPos.x || 0.55) + 0.35;

    const receiver = new Mesh(new BoxGeometry(0.55, 0.26, 0.52), gunmetal);
    receiver.position.set(baseX - 0.15, baseY, 0);

    const barrelL = new Mesh(new CylinderGeometry(0.095, 0.105, 1.15, 10), darkSteel);
    barrelL.rotation.z = Math.PI * 0.5;
    barrelL.position.set(baseX + 0.32, baseY, -0.16);

    const barrelR = new Mesh(new CylinderGeometry(0.095, 0.105, 1.15, 10), darkSteel);
    barrelR.rotation.z = Math.PI * 0.5;
    barrelR.position.set(baseX + 0.32, baseY, 0.16);

    const clamp = new Mesh(new BoxGeometry(0.14, 0.22, 0.50), orangeAccent);
    clamp.position.set(baseX + 0.55, baseY, 0);

    const tipL = new Mesh(new CylinderGeometry(0.11, 0.11, 0.10, 10), gunmetal);
    tipL.rotation.z = Math.PI * 0.5;
    tipL.position.set(baseX + 0.90, baseY, -0.16);

    const tipR = new Mesh(new CylinderGeometry(0.11, 0.11, 0.10, 10), gunmetal);
    tipR.rotation.z = Math.PI * 0.5;
    tipR.position.set(baseX + 0.90, baseY, 0.16);

    sh.add(receiver, barrelL, barrelR, clamp, tipL, tipR);
    sh.visible = false;
    turret.add(sh);

    this._sniperGroup = sg;
    this._shotgunGroup = sh;
    this._attachedTurret = turret;
    return { turret, model };
  }

  _applySniperVisuals() {
    const res = this._ensureTurretAttachments();
    if (!res) return;
    if (res.model.barrel) {
      res.model.barrel.visible = true;
      res.model.barrel.scale.x = (this._baseBarrelScaleX || 1) * 1.65;
    }
    if (this._shotgunGroup) this._shotgunGroup.visible = false;
    if (this._sniperGroup) this._sniperGroup.visible = true;
  }

  _applyShotgunVisuals() {
    const res = this._ensureTurretAttachments();
    if (!res) return;
    if (res.model.barrel) {
      res.model.barrel.visible = false;
      res.model.barrel.scale.x = this._baseBarrelScaleX || 1;
    }
    if (this._sniperGroup) this._sniperGroup.visible = false;
    if (this._shotgunGroup) this._shotgunGroup.visible = true;
  }

  _spawnCrates() {
    const world = this.bridge.app?.world;
    const scene = world?.scene;
    if (!scene) return;
    for (const cr of this._crates) {
      if (cr.mesh?.parent) cr.mesh.parent.remove(cr.mesh);
    }
    this._crates = [];
    this._crateGeom ||= new BoxGeometry(0.95, 0.95, 0.95);
    this._crateRingGeom ||= new CylinderGeometry(0.85, 0.85, 0.08, 12);

    for (const slot of EQUIP_CRATE_SLOTS) {
      const groundY = world.physicsWorld?.sampleSurfaceBelow?.({ x: slot.x, y: 12, z: slot.z }, { castHeight: 0, maxDistance: 25 })?.y ?? 0;
      const g = new Group();
      const box = new Mesh(this._crateGeom, new MeshLambertMaterial({ color: new Color(slot.color) }));
      const ring = new Mesh(this._crateRingGeom, new MeshBasicMaterial({ color: new Color(slot.color), transparent: true, opacity: 0.45 }));
      ring.position.y = -0.55;
      g.add(box, ring);
      g.position.set(slot.x, groundY + 0.75, slot.z);
      scene.add(g);
      this._crates.push({ ...slot, baseY: groundY + 0.75, mesh: g, active: true, respawnAtMs: 0 });
    }
  }

  _ensureScopeOverlay() {
    if (document.getElementById('sniper-scope-overlay')) return;
    const ov = document.createElement('div');
    ov.id = 'sniper-scope-overlay';
    ov.innerHTML = `
      <div class="sniper-scope-ring">
        <div class="sniper-scope-hline"></div>
        <div class="sniper-scope-vline"></div>
        <div id="sniper-scope-badge" class="sniper-scope-badge">SNIPER 3.4× · SCROLL WHEEL ZOOM</div>
      </div>
    `;
    document.body.appendChild(ov);
    this._scopeBadgeEl = ov.querySelector('#sniper-scope-badge');
  }

  _ensureDockUI() {
    if (this._dockEl && this._dockEl.isConnected) return;
    const hud = document.getElementById('tank-hud') || document.body;
    const dock = document.createElement('div');
    dock.id = 'equip-dock';
    dock.className = 'equip-dock';
    dock.innerHTML = [
      { kind: 'medkit',  key: '1', name: 'MEDKIT',  sub: '+110% HP', color: '#10b981' },
      { kind: 'shield',  key: '2', name: 'SHIELD',  sub: '6s DOME',  color: '#38bdf8' },
      { kind: 'sniper',  key: '3', name: 'SNIPER',  sub: '6x ZOOM',  color: '#a78bfa' },
      { kind: 'shotgun', key: '4', name: 'SHOTGUN', sub: '2x BARREL', color: '#f97316' }
    ].map(it => `
      <button type="button" class="equip-slot" data-equip="${it.kind}" style="--eq-c:${it.color}">
        <span class="eq-key">${it.key}</span>
        <span class="eq-name">${it.name}</span>
        <span class="eq-meta" id="eq-meta-${it.kind}">x1</span>
      </button>
    `).join('');
    dock.addEventListener('click', e => {
      const btn = e.target.closest('[data-equip]');
      if (btn) this.useSlot(btn.dataset.equip);
    });
    hud.appendChild(dock);
    this._dockEl = dock;
  }

  _syncDockUI() {
    if (!this._dockEl) this._ensureDockUI();
    if (!this._dockEl) return;
    for (const kind of ['medkit', 'shield', 'sniper', 'shotgun']) {
      const btn = this._dockEl.querySelector(`[data-equip="${kind}"]`);
      const meta = document.getElementById(`eq-meta-${kind}`);
      if (!btn || !meta) continue;
      const cnt = this.counts[kind] || 0;
      const isActive = (kind === 'shield' && this.shieldRemaining > 0) || (this.activeWeapon === kind && this.weaponAmmo > 0);
      btn.classList.toggle('is-active', isActive);
      btn.classList.toggle('is-empty', cnt <= 0 && !isActive);
      if (kind === 'shield' && this.shieldRemaining > 0) {
        meta.textContent = `${this.shieldRemaining.toFixed(1)}s`;
      } else if (this.activeWeapon === kind && this.weaponAmmo > 0) {
        meta.textContent = `${this.weaponAmmo}/6`;
      } else {
        meta.textContent = `x${cnt}`;
      }
    }
  }

  _showBanner(text) {
    const el = document.getElementById('solo-wave-banner');
    if (!el) return;
    el.textContent = text;
    el.classList.add('active');
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(() => el.classList.remove('active'), 2400);
  }
}
