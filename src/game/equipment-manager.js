import {
  cn as Vector3,
  ct as BoxGeometry,
  Et as Group,
  gt as CylinderGeometry,
  ht as Color,
  Lt as Mesh,
  Rt as MeshBasicMaterial,
  st as Box3,
  tn as SphereGeometry,
  zt as MeshLambertMaterial
} from '../../assets/C2vT0KxV.js';
import { a as engineEvents } from '../../assets/BW6YWG0R.js';

const EQUIP_CRATE_SLOTS = [
  { id: 0, kind: 'medkit',  label: '+110% MEDKIT',   color: '#10b981', x: -12.0, z: -12.0 },
  { id: 1, kind: 'shield',  label: 'HEX SHIELD',     color: '#38bdf8', x: 12.0,  z: -12.0 },
  { id: 2, kind: 'sniper',  label: 'SNIPER KIT',     color: '#a78bfa', x: -12.0, z: 12.0 },
  { id: 3, kind: 'shotgun', label: 'DOUBLE SHOTGUN', color: '#f97316', x: 12.0,  z: 12.0 }
];

/**
 * Player Tactical Equipment & 3D Turret/Shield Attachment System:
 *   [1] MEDKIT  - Heals +55 HP and boosts effective Max HP cap +10% (110%)
 *   [2] SHIELD  - 6.0s animated transparent 3D Polyhexagonal Shield dome (blocks all damage)
 *   [3] SNIPER  - 6 rounds, 3D turret scope + flush elongated barrel, scroll-wheel 2x-8x zoom, zero-falloff dmg
 *   [4] SHOTGUN - 6 shells, 3D cloned dual-barrel turret conversion, 5-pellet spread blast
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
    this._sniperBarrelGroup = null;
    this._shotgunGroup = null;
    this._shotgunBarrelL = null;
    this._shotgunBarrelR = null;
    this._baseBarrelScaleX = null;
    this._baseBarrelPosX = null;
    this._baseBarrelPosY = null;
    this._baseBarrelPosZ = null;
    this._barrelFwdSign = 1;
    this._attachedTurret = null;
    this._attachedBody = null;

    this._crates = [];
    this._crateGeom = null;
    this._crateRingGeom = null;
    this._worldPickups = [];
    this._dockEl = null;
    this._scopeBadgeEl = null;
    this._onKeyDown = e => this._handleKeyDown(e);

    // Auto-track prebuilt world 'PICK' interactables (fuel cells, tools, gears, circuits)
    engineEvents.on('interaction:register', data => {
      if (data && data.type === 'PICK' && data.object && typeof data.handler === 'function') {
        this._worldPickups.push({ ...data, collected: false });
      }
    });
    engineEvents.on('item:collected', ({ type } = {}) => this._onWorldItemCollected(type));
  }

  _onWorldItemCollected(type) {
    if (type === 'fuel') {
      window.__wwtVehiclePhysics?.refillBoost?.(100);
      this.counts.shield = Math.min(3, (this.counts.shield || 0) + 1);
      this._showBanner('ENERGY CELL PICKED UP · TURBO 100% + SHIELD');
    } else if (type === 'tools') {
      this.counts.medkit = Math.min(3, (this.counts.medkit || 0) + 1);
      this._showBanner('REPAIR TOOLS COLLECTED · +1 MEDKIT');
    } else if (type === 'gear') {
      this.bridge.addReserveAmmo?.(6);
      this.counts.shotgun = Math.min(3, (this.counts.shotgun || 0) + 1);
      this._showBanner('ARMORY GEAR COLLECTED · +6 AMMO & SHOTGUN');
    } else if (type === 'circuit') {
      this.counts.sniper = Math.min(3, (this.counts.sniper || 0) + 1);
      this._showBanner('OPTICAL CIRCUIT COLLECTED · +1 SNIPER KIT');
    }
    this._syncDockUI();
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
      return Math.max(10, Math.round(baseDmg * 0.48));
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
    else if (e.code === 'KeyZ' && this.activeWeapon === 'sniper' && this.weaponAmmo > 0) {
      const cam = this.bridge.app?.world?.camera;
      if (cam) {
        const cur = cam._sniperZoom ?? 4.0;
        const next = cur >= 8.0 ? 2.0 : Math.min(8.0, cur + 2.0);
        cam._sniperZoom = next;
        cam._sniperFov = 35.0 / next;
        this._showBanner(`SNIPER OPTIC · ${next.toFixed(0)}×`);
      }
    }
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
      if (this.activeWeapon === 'sniper' && this.weaponAmmo > 0) return false;
      this.counts.sniper--;
      this.activeWeapon = 'sniper';
      this.weaponAmmo = 6;
      if (this.bridge) this.bridge._reloadSeconds = 0;
      const cam = world?.camera;
      if (cam) {
        cam._sniperZoom = 4.0;
        cam._sniperFov = 8.75; // 4.0x initial optical zoom; scroll or [Z] cycles 2x - 8x
      }
      this._applySniperVisuals();
      this._showBanner('SNIPER KIT EQUIPPED · R-CLICK AIM · SCROLL / [Z] FOR 2×–8×');
      this.bridge._playUiClick?.();
      this._syncDockUI();
      return true;
    }

    if (kind === 'shotgun') {
      if (this.activeWeapon === 'shotgun' && this.weaponAmmo > 0) return false;
      this.counts.shotgun--;
      this.activeWeapon = 'shotgun';
      this.weaponAmmo = 6;
      if (this.bridge) this.bridge._reloadSeconds = 0;
      const cam = world?.camera;
      if (cam) {
        cam._sniperFov = null;
        cam._sniperZoom = 4.0;
      }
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
    } else if (this.activeWeapon === 'sniper') {
      this.triggerSniperRecoil();
    }
    this.weaponAmmo = Math.max(0, this.weaponAmmo - 1);
    if (this.weaponAmmo <= 0) {
      const prev = this.activeWeapon.toUpperCase();
      this.activeWeapon = 'normal';
      this._detachWeaponVisuals();
      const cam = this.bridge.app?.world?.camera;
      if (cam) {
        cam._sniperFov = null;
        cam._sniperZoom = 4.0;
      }
      document.body.classList.remove('sniper-scope-active');
      this._showBanner(`${prev} CONSUMED (0/6) · REVERTED TO 88mm CANNON`);
    }
    this._syncDockUI();
  }

  triggerSniperRecoil() {
    if (!this._sniperBarrelGroup) return;
    this._sniperBarrelGroup.userData.kick = 0.22;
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

    // 2. Sync Custom 3D Shotgun / Sniper Barrel Assemblies seamlessly to live barrel pivot & pitch (+X forward)
    const model = world?.robot?.model;
    const syncAttach = (grp) => {
      if (!grp || !grp.visible || !model?.barrel) return;
      const k = grp.userData.kick || 0;
      let nextKick = 0;
      if (k > 0.002) {
        nextKick = k * Math.exp(-15 * dt);
        grp.userData.kick = nextKick;
      } else {
        grp.userData.kick = 0;
      }
      grp.rotation.copy(model.barrel.rotation);
      const baseX = this._baseBarrelPosX ?? model.barrel.position.x;
      grp.position.set(
        baseX - this._barrelFwdSign * nextKick,
        this._baseBarrelPosY ?? model.barrel.position.y,
        this._baseBarrelPosZ ?? model.barrel.position.z
      );
    };
    syncAttach(this._shotgunGroup);
    syncAttach(this._sniperBarrelGroup);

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

    // 3B. Auto-collect prebuilt world collectibles (blue fuel cylinders, tools, gears) on drive-over
    if (pPos && this._worldPickups.length > 0) {
      for (const wp of this._worldPickups) {
        if (wp.collected || !wp.object || !wp.object.visible || !wp.object.parent) continue;
        const op = wp.object.position;
        if (Math.hypot(pPos.x - op.x, pPos.z - op.z) < 2.6 && Math.abs(pPos.y - op.y) < 3.0) {
          wp.collected = true;
          try { wp.handler(); } catch {}
          this.bridge._playUiClick?.();
        }
      }
    }

    // 4. Sync Sniper Optical Scope HUD vignette & 2x-8x optical magnification readout (base FOV 35°)
    const sniperOn = this.activeWeapon === 'sniper' && this.weaponAmmo > 0;
    document.body.classList.toggle('sniper-scope-active', sniperOn);
    if (sniperOn && this._scopeBadgeEl) {
      const fov = world?.camera?.instance?.fov || 8.75;
      const mag = Math.max(2.0, Math.min(8.0, 35.0 / Math.max(4.0, fov)));
      this._scopeBadgeEl.textContent = `${mag.toFixed(1)}×`;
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
      if (this._baseBarrelScaleX !== null) model.barrel.scale.x = this._baseBarrelScaleX;
      if (this._baseBarrelPosX !== null) model.barrel.position.x = this._baseBarrelPosX;
      if (model.barrel.userData?.recoilBasePosition && this._baseBarrelPosX !== null) {
        model.barrel.userData.recoilBasePosition.x = this._baseBarrelPosX;
      }
    }
    if (this._sniperGroup) this._sniperGroup.visible = false;
    if (this._sniperBarrelGroup) this._sniperBarrelGroup.visible = false;
    if (this._shotgunGroup) this._shotgunGroup.visible = false;
  }

  _wrapWorldMat(world, mat) {
    if (world?.robot?.initWorldModelMaterial) {
      return world.robot.initWorldModelMaterial(mat, null, {});
    }
    return mat;
  }

  _ensureTurretAttachments() {
    const world = this.bridge.app?.world;
    const model = world?.robot?.model;
    const turret = model?.turret;
    const barrel = model?.barrel;
    if (!turret || !barrel) return null;

    if (this._baseBarrelScaleX === null) {
      this._baseBarrelScaleX = barrel.scale.x || 1;
      this._baseBarrelPosX = barrel.position.x || 0;
      this._baseBarrelPosY = barrel.position.y || 0;
      this._baseBarrelPosZ = barrel.position.z || 0;
    }

    if (this._attachedTurret === turret && this._sniperGroup && this._sniperBarrelGroup && this._shotgunGroup) {
      return { turret, model, barrel };
    }

    if (this._sniperGroup?.parent) this._sniperGroup.parent.remove(this._sniperGroup);
    if (this._sniperBarrelGroup?.parent) this._sniperBarrelGroup.parent.remove(this._sniperBarrelGroup);
    if (this._shotgunGroup?.parent) this._shotgunGroup.parent.remove(this._shotgunGroup);

    // Barrel forward direction in turret space is ALWAYS +X (getGunPosDir uses (1,0,0))
    this._barrelFwdSign = 1;
    const cyl = (rTop, rBot, len, segs, mat) => {
      const m = new Mesh(new CylinderGeometry(rTop, rBot, len, segs), mat);
      m.rotation.z = Math.PI * 0.5;
      m.castShadow = true;
      return m;
    };

    // High-contrast realistic gunmetal / steel / tactical finishes matching TSL pipeline
    const gunmetal = this._wrapWorldMat(world, new MeshLambertMaterial({ color: new Color('#1e293b') }));
    const darkSteel = this._wrapWorldMat(world, new MeshLambertMaterial({ color: new Color('#334155') }));
    const brushedSteel = this._wrapWorldMat(world, new MeshLambertMaterial({ color: new Color('#64748b') }));
    const oliveJacket = this._wrapWorldMat(world, new MeshLambertMaterial({ color: new Color('#4d6b2d') }));
    const shotgunOrange = this._wrapWorldMat(world, new MeshLambertMaterial({ color: new Color('#ea580c') }));
    const cyanOptic = new MeshBasicMaterial({ color: new Color('#38bdf8') });

    // Measure turret top surface right above mantlet for flush 3D scope & rangefinder pod
    turret.updateMatrixWorld(true);
    const turretBox = new Box3();
    turret.traverse(o => {
      if (o !== barrel && !o.name?.includes('Barrel') && o.isMesh && o.geometry) {
        o.geometry.computeBoundingBox();
        turretBox.union(o.geometry.boundingBox);
      }
    });
    const roofY = !turretBox.isEmpty() ? turretBox.max.y : 0.55;

    // 1A. Prominent Turret-Roof 3D Tactical Sniper Scope + Rangefinder (pointing +X)
    const sg = new Group();
    sg.name = 'SniperAttachment3D';
    const scopeY = roofY + 0.11;
    const scopeX = 0.16;
    const scopeZ = 0.22;

    const rail = new Mesh(new BoxGeometry(0.46, 0.055, 0.12), darkSteel);
    rail.position.set(scopeX, roofY + 0.025, scopeZ);
    const mountF = new Mesh(new BoxGeometry(0.075, 0.12, 0.095), gunmetal);
    mountF.position.set(scopeX + 0.14, roofY + 0.065, scopeZ);
    const mountR = new Mesh(new BoxGeometry(0.075, 0.12, 0.095), gunmetal);
    mountR.position.set(scopeX - 0.14, roofY + 0.065, scopeZ);

    const tube = cyl(0.075, 0.075, 0.64, 14, gunmetal);
    tube.position.set(scopeX + 0.04, scopeY, scopeZ);
    const bell = cyl(0.115, 0.082, 0.20, 14, brushedSteel);
    bell.position.set(scopeX + 0.38, scopeY, scopeZ);
    const lens = cyl(0.094, 0.094, 0.03, 14, cyanOptic);
    lens.position.set(scopeX + 0.48, scopeY, scopeZ);
    const windage = cyl(0.036, 0.036, 0.08, 10, brushedSteel);
    windage.rotation.z = 0;
    windage.position.set(scopeX + 0.02, scopeY + 0.08, scopeZ);

    sg.add(rail, mountF, mountR, tube, bell, lens, windage);
    sg.visible = false;
    turret.add(sg);

    // 1B. Realistic Long-Rod Rh-120 Precision Sniper Cannon (+X forward, seated cleanly at -0.84 to +1.20)
    const sb = new Group();
    sb.name = 'SniperLongBarrel3D';
    const breech = cyl(0.155, 0.165, 0.68, 14, oliveJacket);
    breech.position.set(-0.52, 0, 0);
    const collar1 = cyl(0.168, 0.168, 0.09, 14, gunmetal);
    collar1.position.set(-0.18, 0, 0);
    const evacuator = cyl(0.138, 0.138, 0.34, 14, brushedSteel);
    evacuator.position.set(0.08, 0, 0);
    const longTube = cyl(0.072, 0.082, 0.88, 16, darkSteel);
    longTube.position.set(0.64, 0, 0);
    const brakeBody = new Mesh(new BoxGeometry(0.24, 0.16, 0.22), gunmetal);
    brakeBody.position.set(1.12, 0, 0);
    const brakeGlow = new Mesh(new BoxGeometry(0.08, 0.05, 0.235), cyanOptic);
    brakeGlow.position.set(1.11, 0, 0);
    const brakeCollar = cyl(0.098, 0.098, 0.07, 12, brushedSteel);
    brakeCollar.position.set(0.98, 0, 0);

    sb.add(breech, collar1, evacuator, longTube, brakeCollar, brakeBody, brakeGlow);
    sb.position.copy(barrel.position);
    sb.rotation.copy(barrel.rotation);
    sb.visible = false;
    (barrel.parent || turret).add(sb);

    // 2. Realistic Side-by-Side Twin-Barrel Tank Shotgun (clear daylight gap at z = ±0.22, +X forward!)
    const sh = new Group();
    sh.name = 'ShotgunDoubleBarrel3D';
    const buildShotgunPipe = (zOff, name) => {
      const pGrp = new Group();
      pGrp.name = name;
      const receiver = cyl(0.112, 0.118, 0.52, 14, gunmetal);
      receiver.position.set(-0.58, 0, 0);
      const shroud = cyl(0.095, 0.098, 0.48, 14, darkSteel);
      shroud.position.set(-0.12, 0, 0);
      const stripe = cyl(0.102, 0.102, 0.08, 14, shotgunOrange);
      stripe.position.set(0.04, 0, 0);
      const choke = cyl(0.116, 0.095, 0.15, 14, brushedSteel);
      choke.position.set(0.19, 0, 0);
      const underMag = cyl(0.048, 0.048, 0.72, 10, brushedSteel);
      underMag.position.set(-0.24, -0.115, 0);
      pGrp.add(receiver, shroud, stripe, choke, underMag);
      pGrp.position.set(0, 0, zOff);
      return pGrp;
    };

    const bL = buildShotgunPipe(-0.22, 'ShotgunBarrelL');
    const bR = buildShotgunPipe(0.22, 'ShotgunBarrelR');

    const breechClamp = new Mesh(new BoxGeometry(0.24, 0.17, 0.56), gunmetal);
    breechClamp.position.set(-0.62, -0.02, 0);
    const frontClamp = new Mesh(new BoxGeometry(0.09, 0.13, 0.54), shotgunOrange);
    frontClamp.position.set(-0.02, -0.04, 0);

    sh.add(bL, bR, breechClamp, frontClamp);
    sh.position.copy(barrel.position);
    sh.rotation.copy(barrel.rotation);
    sh.visible = false;
    (barrel.parent || turret).add(sh);

    this._sniperGroup = sg;
    this._sniperBarrelGroup = sb;
    this._shotgunGroup = sh;
    this._shotgunBarrelL = bL;
    this._shotgunBarrelR = bR;
    this._attachedTurret = turret;
    return { turret, model, barrel };
  }

  _applySniperVisuals() {
    const res = this._ensureTurretAttachments();
    if (!res) return;
    res.barrel.visible = false;
    res.barrel.scale.x = this._baseBarrelScaleX || 1;
    res.barrel.position.x = this._baseBarrelPosX;
    if (this._shotgunGroup) this._shotgunGroup.visible = false;
    if (this._sniperGroup) this._sniperGroup.visible = true;
    if (this._sniperBarrelGroup) {
      this._sniperBarrelGroup.position.copy(res.barrel.position);
      this._sniperBarrelGroup.rotation.copy(res.barrel.rotation);
      this._sniperBarrelGroup.visible = true;
    }
  }

  _applyShotgunVisuals() {
    const res = this._ensureTurretAttachments();
    if (!res) return;
    res.barrel.visible = false;
    res.barrel.scale.x = this._baseBarrelScaleX || 1;
    res.barrel.position.x = this._baseBarrelPosX;
    if (this._sniperGroup) this._sniperGroup.visible = false;
    if (this._sniperBarrelGroup) this._sniperBarrelGroup.visible = false;
    if (this._shotgunGroup) {
      this._shotgunGroup.position.copy(res.barrel.position);
      this._shotgunGroup.rotation.copy(res.barrel.rotation);
      this._shotgunGroup.visible = true;
    }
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
      <div class="sniper-scope-lens">
        <div class="sniper-scope-hline"></div>
        <div class="sniper-scope-vline"></div>
        <div id="sniper-scope-badge" class="sniper-scope-badge">4.0×</div>
      </div>
    `;
    document.body.appendChild(ov);
    this._scopeBadgeEl = ov.querySelector('#sniper-scope-badge');
  }

  _ensureDockUI() {
    if (this._dockEl && this._dockEl.isConnected) return;
    const dock = document.createElement('div');
    dock.id = 'equip-dock';
    dock.className = 'equip-dock';
    dock.innerHTML = [
      { kind: 'medkit',  key: '1', name: 'MEDKIT',  color: '#10b981' },
      { kind: 'shield',  key: '2', name: 'SHIELD',  color: '#38bdf8' },
      { kind: 'sniper',  key: '3', name: 'SNIPER',  color: '#a78bfa' },
      { kind: 'shotgun', key: '4', name: 'SHOTGUN', color: '#f97316' }
    ].map(it => `
      <button type="button" class="equip-slot" data-equip="${it.kind}" style="--eq-c:${it.color}">
        <span class="eq-key">${it.key}</span>
        <span class="eq-name">${it.name}</span>
        <span class="eq-meta" id="eq-meta-${it.kind}">x1</span>
      </button>
    `).join('');

    let lastPtrMs = 0;
    dock.addEventListener('pointerdown', e => {
      const btn = e.target.closest('[data-equip]');
      if (!btn || this.bridge?.isMenuOpen) return;
      e.preventDefault();
      e.stopPropagation();
      lastPtrMs = performance.now();
      btn.blur?.();
      this.useSlot(btn.dataset.equip);
    }, { passive: false });

    dock.addEventListener('click', e => {
      const btn = e.target.closest('[data-equip]');
      if (!btn || this.bridge?.isMenuOpen) return;
      if (performance.now() - lastPtrMs < 380) return;
      btn.blur?.();
      this.useSlot(btn.dataset.equip);
    });
    document.body.appendChild(dock);
    this._dockEl = dock;
  }

  _syncDockUI() {
    if (!this._dockEl) this._ensureDockUI();
    if (!this._dockEl) return;
    document.body.classList.toggle('sniper-equipped', this.activeWeapon === 'sniper' && this.weaponAmmo > 0);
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
