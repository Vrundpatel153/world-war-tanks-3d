import {
  cn as Vector3,
  Et as Group,
  Lt as Mesh
} from '../../assets/C2vT0KxV.js';
import { applyLiveryToTankRoot, getLiveryById } from '../net/tank-liveries.js';
import { computeBallisticDamage, getProjectileTravelDistance } from './ballistics.js';

/**
 * 6 Verified Outer-Grassland Patrol Coordinates (open flat meadows y ≈ 0.0)
 * plus 6 Inner Compound Blitz slots for 12-Tank Solo Arena Blitz mode.
 */
export const GRASSLAND_PATROL_SPAWNS = [
  { name: 'PATROL-01', x: -53.5, z: -18.0, yaw: 0.4,  colorId: 1 },
  { name: 'PATROL-02', x: -54.0, z: 4.0,   yaw: -0.3, colorId: 6 },
  { name: 'PATROL-03', x: -57.0, z: -6.0,  yaw: 0.1,  colorId: 5 },
  { name: 'PATROL-04', x: 14.0,  z: 58.0,  yaw: -1.6, colorId: 3 },
  { name: 'PATROL-05', x: 52.0,  z: 44.0,  yaw: -2.2, colorId: 9 },
  { name: 'PATROL-06', x: 56.0,  z: 12.0,  yaw: 3.0,  colorId: 11 }
];

const BLITZ_ARENA_BOT_SLOTS = [
  { name: 'VIPER-02',  x: 13.5,  z: -12.37, yaw: Math.PI,      colorId: 1 },
  { name: 'TITAN-03',  x: -16.5, z: 8.5,    yaw: 0,            colorId: 2 },
  { name: 'REAPER-04', x: 15.5,  z: 10.0,   yaw: Math.PI * 0.5,colorId: 3 },
  { name: 'COBRA-05',  x: 4.5,   z: 12.5,   yaw: Math.PI,      colorId: 4 },
  { name: 'HAWK-06',   x: 22.0,  z: -12.37, yaw: Math.PI * 0.5,colorId: 5 },
  { name: 'FURY-07',   x: -53.5, z: -18.0,  yaw: 0.4,          colorId: 6 },
  { name: 'FROST-08',  x: -54.0, z: 4.0,    yaw: -0.3,         colorId: 7 },
  { name: 'GOLD-09',   x: 14.0,  z: 58.0,   yaw: -1.6,         colorId: 8 },
  { name: 'NOVA-10',   x: 52.0,  z: 44.0,   yaw: -2.2,         colorId: 9 },
  { name: 'RECON-11',  x: 56.0,  z: 12.0,   yaw: 3.0,          colorId: 10 },
  { name: 'SPEC-12',   x: -57.0, z: -6.0,   yaw: 0.1,          colorId: 11 }
];

const ACTIVATION_RADIUS = 28.5;
const DEFAULT_PLAYER_SHOT_DAMAGE = 25;
const ENEMY_SHOT_DAMAGE = 12;
const WAVE_RESPAWN_DELAY_MS = 4000;

export class SoloGrasslandPatrol {
  constructor(bridge, mpArena, chatController = null, { vfxPool, collision, craze, career } = {}) {
    this.bridge = bridge;
    this.mpArena = mpArena;
    this.chat = chatController;
    this.vfxPool = vfxPool;
    this.collision = collision;
    this.craze = craze;
    this.career = career;

    this.modeId = 'solo_free_roam'; // 'solo_free_roam' | 'solo_wave_craze' | 'solo_blitz'
    this.classId = 1;
    this.enabled = false;
    this.wave = 1;
    this.playerKills = 0;
    this.enemies = [];
    this._collidableCache = [];
    this._radarCache = [];

    this._waveRespawnTimer = null;
    this._playerRespawnTimer = null;
    this._bannerHideTimer = null;
    this._lastTickMs = performance.now();

    this._nameplateRoot = null;
    this._bannerEl = null;
    this._hudBadgeEl = null;
    this._deathBanner = null;
    this._hitVignette = null;

    this._viewW = typeof window !== 'undefined' ? window.innerWidth : 1280;
    this._viewH = typeof window !== 'undefined' ? window.innerHeight : 720;

    this._tmpVecA = new Vector3();
    this._tmpVecB = new Vector3();
  }

  mount() {
    this._ensureUiDom();
    this._attachPlayerShotHook();
    window.addEventListener('resize', () => {
      this._viewW = window.innerWidth;
      this._viewH = window.innerHeight;
    }, { passive: true });
    this.bridge.onMenuChange((isOpen, hasStarted) => {
      if (!isOpen && hasStarted && !this.mpArena?.isMultiplayer) {
        this.activateForSolo(this.modeId, this.classId);
      } else if (isOpen || this.mpArena?.isMultiplayer) {
        this.setSuspended(isOpen);
        if (this.mpArena?.isMultiplayer) this.teardown();
      }
    });
  }

  setModeAndClass(modeId = 'solo_free_roam', classId = 1) {
    const changed = modeId !== this.modeId;
    this.modeId = modeId || 'solo_free_roam';
    this.classId = Number.isFinite(Number(classId)) ? Number(classId) : 1;
    if (changed && this.enabled) {
      this.teardown();
    }
  }

  _ensureUiDom() {
    if (!document.getElementById('solo-nameplates-layer')) {
      const layer = document.createElement('div');
      layer.id = 'solo-nameplates-layer';
      document.body.appendChild(layer);
      this._nameplateRoot = layer;
    } else {
      this._nameplateRoot = document.getElementById('solo-nameplates-layer');
    }

    if (!document.getElementById('solo-wave-banner')) {
      const b = document.createElement('div');
      b.id = 'solo-wave-banner';
      document.body.appendChild(b);
      this._bannerEl = b;
    } else {
      this._bannerEl = document.getElementById('solo-wave-banner');
    }

    if (!document.getElementById('solo-patrol-badge')) {
      const topBar = document.querySelector('.tank-top-bar');
      if (topBar) {
        const badge = document.createElement('div');
        badge.id = 'solo-patrol-badge';
        badge.className = 'solo-patrol-badge';
        badge.style.display = 'none';
        topBar.appendChild(badge);
        this._hudBadgeEl = badge;
      }
    } else {
      this._hudBadgeEl = document.getElementById('solo-patrol-badge');
    }

    this._deathBanner = document.getElementById('mp-death-banner');
    this._hitVignette = document.getElementById('mp-hit-vignette');
  }

  _attachPlayerShotHook() {
    const tryHook = () => {
      const bm = this.bridge.app?.world?.bulletSystem;
      if (!bm || bm._soloHooked) return Boolean(bm?._soloHooked);
      bm._soloHooked = true;
      const prevInit = bm.initBulletParticle.bind(bm);
      bm.initBulletParticle = (pos, dir, isSecondary = false) => {
        prevInit(pos, dir, isSecondary);
        if (!this.enabled || this.mpArena?.isMultiplayer) return;
        if (this.craze?.isActive) this.career?.recordShot();

        const list = bm.projectiles || [];
        const maxLife = bm.projectileLife || 2;
        for (let i = list.length - 1; i >= 0; i--) {
          const p = list[i];
          if (p && p.active && Math.abs((p.life || 0) - maxLife) < 0.05) {
            p.userData ||= {};
            p.userData._soloPlayerShot = true;
            p.userData._soloHitConsumed = false;
            window.__wwtVehiclePhysics?.triggerRecoilImpulse?.(1.0);
            break;
          }
        }
      };
      return true;
    };
    if (!tryHook()) {
      const iv = setInterval(() => { if (tryHook()) clearInterval(iv); }, 250);
    }
  }

  activateForSolo(modeId = this.modeId, classId = this.classId) {
    if (this.mpArena?.isMultiplayer) return;
    const modeChanged = modeId !== this.modeId;
    this.modeId = modeId || 'solo_free_roam';
    this.classId = Number.isFinite(Number(classId)) ? Number(classId) : 1;

    this.craze?.activateMode(this.modeId, this.classId);

    this.enabled = true;
    this._ensureUiDom();
    if (modeChanged || this.enemies.length === 0) {
      this.wave = 1;
      this.playerKills = 0;
      this._spawnWave(this.wave);
    }
    this.bridge.warmActiveScene?.(true);
    this._syncHudBadge();
  }

  restartMatch() {
    this.teardown();
    this.activateForSolo(this.modeId, this.classId);
    const robot = this.bridge.app?.world?.robot;
    if (robot) {
      robot.health = robot.maxHealth || 100;
      robot.isDead = false;
    }
    const rb = this.bridge.app?.world?.physicsWorld?.robotRigidBody;
    if (rb) {
      rb.setTranslation({ x: -12.0, y: 3.14, z: -12.37 }, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  setSuspended(isMenuOpen) {
    if (this._hudBadgeEl) {
      this._hudBadgeEl.style.display = !isMenuOpen && this.enabled && !this.mpArena?.isMultiplayer ? 'inline-flex' : 'none';
    }
  }

  teardown() {
    this.enabled = false;
    clearTimeout(this._waveRespawnTimer);
    clearTimeout(this._playerRespawnTimer);
    this._waveRespawnTimer = null;
    this._playerRespawnTimer = null;

    for (const en of this.enemies) {
      en.root?.parent?.remove(en.root);
      en.npWrap?.remove();
    }
    this.enemies = [];
    this.vfxPool?.clearAll?.();

    if (this._hudBadgeEl) this._hudBadgeEl.style.display = 'none';
    if (this._nameplateRoot) this._nameplateRoot.innerHTML = '';
    if (!this.mpArena?.isMultiplayer) {
      window.__wwtExtraAimTargets = [];
      window.__wwtCollidableTanks = [];
    }
  }

  _spawnWave(waveNum) {
    for (const en of this.enemies) {
      en.root?.parent?.remove(en.root);
      en.npWrap?.remove();
    }
    this.enemies = [];

    const world = this.bridge.app?.world;
    const robotAsset = world?.resources?.items?.robotModel?.scene;
    if (!world || !world.scene || !robotAsset) return;

    const isBlitz = this.modeId === 'solo_blitz';
    const isWaveCraze = this.modeId === 'solo_wave_craze';
    let spawnConfigs = [];

    if (isBlitz) {
      spawnConfigs = BLITZ_ARENA_BOT_SLOTS.map(s => ({ ...s, isBoss: false, startsActive: true }));
    } else if (isWaveCraze) {
      const count = Math.min(10, 6 + (waveNum - 1) * 2);
      for (let i = 0; i < count; i++) {
        const base = GRASSLAND_PATROL_SPAWNS[i % GRASSLAND_PATROL_SPAWNS.length];
        const boss = waveNum >= 2 && i === count - 1;
        spawnConfigs.push({
          name: boss ? `BOSS-MK${waveNum}` : `RAID-W${waveNum}-${i + 1}`,
          x: base.x + (i >= 6 ? 6.5 : 0),
          z: base.z + (i >= 6 ? 6.5 : 0),
          yaw: base.yaw,
          colorId: boss ? 8 : ((base.colorId + waveNum) % 12),
          isBoss: boss,
          startsActive: false
        });
      }
    } else {
      spawnConfigs = GRASSLAND_PATROL_SPAWNS.map(s => ({ ...s, isBoss: false, startsActive: false }));
    }

    const shadowsEnabled = Boolean(this.bridge.app?.renderer?.shadowMap?.enabled);

    for (let i = 0; i < spawnConfigs.length; i++) {
      const sp = spawnConfigs[i];
      const groundY = this._sampleArenaGroundY(world, sp.x, sp.z);

      const root = new Group();
      root.name = `SoloGrasslandEnemy_${waveNum}_${i}`;

      const modelClone = robotAsset.clone(true);
      modelClone.scale.setScalar(sp.isBoss ? 1.18 : 0.9);
      root.add(modelClone);

      let turretNode = null;
      let barrelNode = null;
      let bodyNode = null;
      const wheelNodes = [];
      const mirrorSources = [];

      modelClone.traverse(obj => {
        const lower = (obj.name || '').toLowerCase();
        if (lower.includes('cuboid') || lower.includes('collider') || lower.includes('ref')) {
          obj.visible = false;
          return;
        }
        if (lower.includes('turret') && !turretNode) turretNode = obj;
        if (lower.includes('barrel') && !barrelNode) barrelNode = obj;
        if (lower.includes('body') && !bodyNode) bodyNode = obj;
        if (lower.includes('wheel')) wheelNodes.push(obj);
        if (obj.isMesh && (lower.startsWith('left_wheel') || lower.startsWith('trackcover_left'))) {
          mirrorSources.push(obj);
        }
        if (obj.isMesh) {
          obj.castShadow = shadowsEnabled;
          obj.receiveShadow = shadowsEnabled;
          if (world.robot?.initWorldModelMaterial) {
            obj.material = world.robot.initWorldModelMaterial(obj.material, obj, {});
          }
        }
      });

      if (mirrorSources.length > 0 && world.robot?.initMirroredGeometry) {
        for (const src of mirrorSources) {
          const mirGeom = world.robot.initMirroredGeometry(src.geometry);
          if (!mirGeom) continue;
          const rMesh = new Mesh(mirGeom, src.material);
          rMesh.name = src.name.replace(/Left/gi, 'Right');
          rMesh.position.copy(src.position);
          rMesh.position.z = -src.position.z;
          rMesh.quaternion.copy(src.quaternion);
          rMesh.scale.copy(src.scale);
          rMesh.castShadow = shadowsEnabled;
          rMesh.receiveShadow = shadowsEnabled;
          (src.parent || modelClone).add(rMesh);
          if (rMesh.name.toLowerCase().includes('wheel')) wheelNodes.push(rMesh);
        }
      }

      const barrelBaseX = barrelNode ? barrelNode.position.x : 0;
      applyLiveryToTankRoot(world, modelClone, sp.colorId);

      root.position.set(sp.x, groundY + 0.02, sp.z);
      root.rotation.set(0, sp.yaw, 0);
      world.scene.add(root);

      const maxHp = sp.isBoss ? 220 : 100;
      const npWrap = document.createElement('div');
      npWrap.className = 'mp-nameplate solo-np-card';
      npWrap.innerHTML = `
        <div class="mp-np-header">
          <span class="mp-np-dot" style="background:${sp.isBoss ? '#fbbf24' : '#f87171'};box-shadow:0 0 6px ${sp.isBoss ? '#fbbf24' : '#ef4444'}"></span>
          <span class="mp-np-name"></span>
          <span class="solo-np-tag">${sp.startsActive ? 'ENGAGED' : 'STANDBY'}</span>
        </div>
        <div class="mp-np-hp-track">
          <div class="mp-np-hp-fill" style="width:100%;background:${sp.isBoss ? '#fbbf24' : '#ef4444'}"></div>
        </div>
      `;
      npWrap.querySelector('.mp-np-name').textContent = sp.name;
      this._nameplateRoot?.appendChild(npWrap);

      this.enemies.push({
        id: `${waveNum}_${i}`,
        name: sp.name,
        colorId: sp.colorId,
        isBoss: Boolean(sp.isBoss),
        spawn: { ...sp, y: groundY },
        root,
        mesh: modelClone,
        turretNode,
        barrelNode,
        barrelBaseX,
        bodyNode,
        wheelNodes,
        yaw: sp.yaw,
        turretYaw: 0,
        speed: 0,
        wheelSpin: 0,
        recoilKick: 0,
        strafeSign: i % 2 === 0 ? 1 : -1,
        fireCooldown: 1.4 + Math.random() * 1.4,
        state: sp.startsActive ? 'active' : 'dormant',
        hp: maxHp,
        maxHp,
        kills: 0,
        alive: true,
        respawnAtMs: 0,
        npWrap,
        tagEl: npWrap.querySelector('.solo-np-tag'),
        hpFillEl: npWrap.querySelector('.mp-np-hp-fill'),
        dotEl: npWrap.querySelector('.mp-np-dot'),
        _lastShown: true,
        _lastSx: -9999,
        _lastSy: -9999,
        _lastPct: 100,
        _lastState: sp.startsActive ? 'active' : 'dormant'
      });
    }

    this._syncHudBadge();
    if (isBlitz) {
      this._showBanner(`BLITZ · 20 KILLS / 3:00`);
    } else {
      this._showBanner(`WAVE ${waveNum} · ${this.enemies.length} HOSTILES`);
    }
  }

  _sampleArenaGroundY(world, x, z) {
    const th = world?.terrain?.getHeightAt?.(x, z);
    const ty = (th && Number.isFinite(th.y)) ? th.y : 0.0;
    if (Math.hypot(x, z) < 25.5 && ty < 2.5) return 3.12;
    return ty;
  }

  _showBanner(text) {
    if (!this._bannerEl) return;
    this._bannerEl.textContent = text;
    this._bannerEl.classList.add('active');
    clearTimeout(this._bannerHideTimer);
    this._bannerHideTimer = setTimeout(() => {
      this._bannerEl?.classList.remove('active');
    }, 3600);
  }

  _syncHudBadge() {
    if (!this._hudBadgeEl) return;
    if (!this.enabled || this.mpArena?.isMultiplayer || this.bridge.isMenuOpen) {
      this._hudBadgeEl.style.display = 'none';
      return;
    }
    const alive = this.enemies.filter(e => e.alive).length;
    const engaged = this.enemies.filter(e => e.alive && e.state === 'active').length;
    this._hudBadgeEl.style.display = 'inline-flex';
    if (this.modeId === 'solo_blitz') {
      this._hudBadgeEl.textContent = `BLITZ KILLS: ${this.playerKills} · ${alive} BOTS ACTIVE`;
    } else {
      this._hudBadgeEl.textContent = engaged > 0
        ? `GRASSLAND WAVE ${this.wave} · ${alive}/${this.enemies.length} LEFT (${engaged} ENGAGED)`
        : `GRASSLAND WAVE ${this.wave} · ${alive}/${this.enemies.length} OUTER TANKS`;
    }
  }

  _spawnEnemyShell(enemy, origin, dir) {
    const scene = this.bridge.app?.world?.scene;
    if (!scene || !this.vfxPool) return;
    enemy.recoilKick = 0.22;
    this.craze?.onRadarFirePing?.(origin.x, origin.z);
    this.vfxPool.spawnDust?.(scene, origin, dir.x * 2.2, 0.7, dir.z * 2.2, false, 0.9, '#e5e7eb');
    this.vfxPool.spawnTracer(scene, origin, dir, {
      ownerId: `bot_${enemy.id}`,
      colorHex: enemy.isBoss ? '#a855f7' : (getLiveryById(enemy.colorId).hex || '#ff5722'),
      speed: enemy.isBoss ? 58 : 50,
      scale: enemy.isBoss ? 1.32 : 1.05,
      life: 2.2
    });
  }

  applyBarrelSplashDamage(boomPos, radius = 7.5, maxDmg = 45) {
    for (const en of this.enemies) {
      if (!en.alive) continue;
      const d = Math.hypot(en.root.position.x - boomPos.x, en.root.position.z - boomPos.z);
      if (d <= radius) {
        const scaled = Math.max(15, Math.round(maxDmg * (1 - d / (radius + 1))));
        this._damageEnemy(en, scaled, en.root.position);
      }
    }
  }

  _damageEnemy(en, dmg, hitPoint) {
    if (!en || !en.alive) return;
    if (en.state === 'dormant') {
      en.state = 'active';
      this._showBanner(`${en.name} ENGAGED`);
    }
    en.hp = Math.max(0, en.hp - dmg);
    en.recoilKick = 0.14;

    const scene = this.bridge.app?.world?.scene;
    this.vfxPool?.spawnExplosion?.(scene, hitPoint, '#ff982b', 1.25);

    const isKill = en.hp <= 0;
    this.craze?.onLocalHitConfirm?.({
      targetId: en.id,
      worldPos: hitPoint,
      dmg,
      isKill,
      isCrit: en.isBoss
    });

    if (isKill) {
      en.alive = false;
      en.state = 'dead';
      en.root.visible = false;
      if (en.npWrap) en.npWrap.style.display = 'none';
      en._lastShown = false;
      this.playerKills++;
      this.bridge.addReserveAmmo?.(6);
      this.vfxPool?.spawnExplosion?.(scene, en.root.position, '#ff4500', en.isBoss ? 3.4 : 2.8);

      if (this.modeId === 'solo_blitz') {
        en.respawnAtMs = performance.now() + 3400;
        this._showBanner(`${en.name} DESTROYED (${this.playerKills} KILLS)`);
      } else {
        const left = this.enemies.filter(e => e.alive).length;
        if (left > 0) {
          this._showBanner(`${en.name} DESTROYED · ${left} LEFT`);
        } else {
          this.career?.recordWave?.(this.wave + 1);
          this._showBanner(`WAVE ${this.wave} CLEARED`);
          clearTimeout(this._waveRespawnTimer);
          this._waveRespawnTimer = setTimeout(() => {
            if (!this.enabled || this.mpArena?.isMultiplayer) return;
            this.wave += 1;
            this._spawnWave(this.wave);
          }, WAVE_RESPAWN_DELAY_MS);
        }
      }
    }
    this._syncHudBadge();
  }

  _damagePlayer(dmg, hitPos, attackerPos = null, attackerBot = null) {
    const world = this.bridge.app?.world;
    const robot = world?.robot;
    if (!robot || robot.isDead) return;
    if (window.__wwt?.equipment?.isShieldActive?.()) {
      this.vfxPool?.spawnExplosion?.(world.scene, hitPos, '#38bdf8', 0.95);
      return;
    }
    robot.maxHealth = robot.maxHealth || 100;
    robot.health = Math.max(0, (robot.health ?? 100) - dmg);
    this.vfxPool?.spawnExplosion?.(world.scene, hitPos, '#ef4444', 1.15);

    if (this._hitVignette) {
      this._hitVignette.classList.remove('flash');
      void this._hitVignette.offsetWidth;
      this._hitVignette.classList.add('flash');
    }
    const pPos = world.physicsWorld?.robotRigidBody?.translation();
    this.craze?.onIncomingDamageDirection?.(attackerPos, pPos, world.camera?._orbitYaw || 0);
    world.camera?.handleShootRecoil?.({});

    if (robot.health <= 0) {
      robot.isDead = true;
      if (attackerBot) attackerBot.kills = (attackerBot.kills || 0) + 1;
      this.career?.recordDeath?.();
      this.vfxPool?.spawnExplosion?.(world.scene, hitPos, '#ff4500', 2.6);
      if (this._deathBanner) {
        const sub = document.getElementById('mp-death-sub');
        if (sub) sub.textContent = 'OVERRUN BY HOSTILE FORCES · REPAIRING IN 3s...';
        this._deathBanner.classList.add('active');
      }
      clearTimeout(this._playerRespawnTimer);
      this._playerRespawnTimer = setTimeout(() => {
        if (this.mpArena?.isMultiplayer) return;
        robot.health = robot.maxHealth || 100;
        robot.isDead = false;
        this._deathBanner?.classList.remove('active');
        const rb = world.physicsWorld?.robotRigidBody;
        if (rb) {
          const safe = this.collision?.pickSafeSpawnSlot?.(
            GRASSLAND_PATROL_SPAWNS,
            this.enemies.filter(e => e.alive).map(e => e.root.position)
          ) || { x: -12.0, z: -12.37 };
          const ry = this._sampleArenaGroundY(world, safe.x, safe.z) + 0.06;
          rb.setTranslation({ x: this.modeId === 'solo_blitz' ? safe.x : -12.0, y: this.modeId === 'solo_blitz' ? ry : 3.14, z: this.modeId === 'solo_blitz' ? safe.z : -12.37 }, true);
          rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
        }
      }, 3000);
    }
  }

  /**
   * Called once per frame by unified tick coordinator.
   */
  step(now, world) {
    const dt = Math.min(0.05, Math.max(0.001, (now - this._lastTickMs) / 1000));
    this._lastTickMs = now;

    if (!this.enabled || this.mpArena?.isMultiplayer || this.bridge.isMenuOpen) return;
    const rb = world?.physicsWorld?.robotRigidBody;
    if (!world || !rb) return;

    this.vfxPool?.ensureScene(world.scene);
    const playerPos = rb.translation();
    this._stepEnemiesAI(dt, world, playerPos, now);
    const robot = world.robot;
    if (robot && !robot.isDead && robot.health > 0 && robot.health <= 35) {
      this.vfxPool?.emitDamageSmokeForTank?.(world.scene, playerPos, now, 'solo_player');
    }
    this._stepPlayerProjectiles(dt, world);
    this._stepEnemyShells(dt, world, playerPos);
    this.vfxPool?.stepEffects(dt, world.camera?.instance?.position);
    this._projectNameplates(world, playerPos);

    if (this.craze?.isActive) {
      const rot = rb.rotation();
      const pYaw = Math.atan2(2 * (rot.w * rot.y + rot.x * rot.z), 1 - 2 * (rot.y * rot.y + rot.z * rot.z));
      const standings = [
        {
          name: 'COMMANDER (YOU)',
          colorId: 0,
          kills: this.playerKills,
          isSelf: true
        },
        ...this.enemies.map(e => ({
          name: e.name,
          colorId: e.colorId,
          kills: e.kills || 0,
          isSelf: false
        }))
      ];
      this.craze.step(dt, playerPos, pYaw, this._radarCache, standings);
    }

    this._publishTelemetry(playerPos);
  }

  _stepEnemiesAI(dt, world, playerPos, now) {
    const aimTargets = [];
    this._collidableCache.length = 0;
    this._radarCache.length = 0;
    let activatedAnyNew = false;

    for (const en of this.enemies) {
      if (!en.alive) {
        if (this.modeId === 'solo_blitz' && en.respawnAtMs > 0 && now >= en.respawnAtMs) {
          en.respawnAtMs = 0;
          en.hp = en.maxHp;
          en.alive = true;
          en.state = 'active';
          en.root.position.set(en.spawn.x, this._sampleArenaGroundY(world, en.spawn.x, en.spawn.z) + 0.02, en.spawn.z);
          en.root.visible = true;
        }
        continue;
      }

      aimTargets.push(en.root);
      this._collidableCache.push({
        alive: true,
        x: en.root.position.x,
        y: en.root.position.y,
        z: en.root.position.z,
        vx: Math.cos(en.yaw) * en.speed,
        vz: -Math.sin(en.yaw) * en.speed,
        radius: en.isBoss ? 1.38 : 1.08
      });
      this._radarCache.push({
        alive: true,
        x: en.root.position.x,
        z: en.root.position.z,
        isFriendly: false,
        isBoss: en.isBoss
      });

      const dx = playerPos.x - en.root.position.x;
      const dz = playerPos.z - en.root.position.z;
      const dist = Math.hypot(dx, dz);

      if (en.state === 'dormant' && dist <= ACTIVATION_RADIUS) {
        const canAggro = playerPos.y < 1.9 || !this.collision || this.collision.hasLineOfSight(
          world,
          en.root.position.x, en.root.position.y + 0.85, en.root.position.z,
          playerPos.x, playerPos.y + 0.72, playerPos.z
        );
        if (canAggro) {
          en.state = 'active';
          activatedAnyNew = true;
          this._showBanner(`${en.name} ENGAGED`);
        }
      }

      if (en.recoilKick > 0.002) {
        en.recoilKick *= Math.exp(-14 * dt);
        if (en.barrelNode) en.barrelNode.position.x = (en.barrelBaseX || 0) - en.recoilKick;
      } else if (en.recoilKick !== 0) {
        en.recoilKick = 0;
        if (en.barrelNode) en.barrelNode.position.x = en.barrelBaseX || 0;
      }

      if (en.state !== 'active') continue;

      const steerInfo = this.collision
        ? this.collision.computeAiSteeringAdjustment(world, en.root.position.x, en.root.position.y, en.root.position.z, en.yaw, this.enemies, playerPos)
        : { avoidYawBias: 0, sepX: 0, sepZ: 0, blockedAhead: false };

      let desiredAngle = Math.atan2(-dz, dx) + (dist < 17 ? en.strafeSign * 0.95 : 0);
      if (Math.abs(steerInfo.sepX) + Math.abs(steerInfo.sepZ) > 0.1) {
        const sepYaw = Math.atan2(-steerInfo.sepZ, steerInfo.sepX);
        desiredAngle = sepYaw;
      }
      desiredAngle += steerInfo.avoidYawBias * 0.5;

      let yawErr = desiredAngle - en.yaw;
      while (yawErr > Math.PI) yawErr -= Math.PI * 2;
      while (yawErr < -Math.PI) yawErr += Math.PI * 2;

      en.yaw += Math.max(-1.45 * dt, Math.min(1.45 * dt, yawErr * 2.4));
      const baseMoveSpd = steerInfo.blockedAhead ? 1.4 : (dist > 20 ? 5.8 : dist < 11 ? -2.2 : 3.4);
      en.speed += (baseMoveSpd - en.speed) * (1 - Math.exp(-3.5 * dt));

      const nextX = en.root.position.x + Math.cos(en.yaw) * en.speed * dt + steerInfo.sepX * 2.2 * dt;
      const nextZ = en.root.position.z - Math.sin(en.yaw) * en.speed * dt + steerInfo.sepZ * 2.2 * dt;
      const clampedX = Math.max(-70, Math.min(70, nextX));
      const clampedZ = Math.max(-70, Math.min(70, nextZ));

      const wallBlocked = this.collision?.raycastStaticWorld(
        world,
        en.root.position.x, en.root.position.y + 0.72, en.root.position.z,
        Math.cos(en.yaw), 0, -Math.sin(en.yaw),
        1.5,
        false
      );
      if (!wallBlocked) {
        const th = world.terrain?.getHeightAt?.(clampedX, clampedZ);
        const rawNextY = th && Number.isFinite(th.y) ? th.y : en.root.position.y;
        const allowCompound = this.modeId === 'solo_blitz';
        const curInCompound = Math.hypot(en.root.position.x, en.root.position.z) < 26.0;
        const nextInCompound = Math.hypot(clampedX, clampedZ) < 26.0;
        if (allowCompound || curInCompound || (!nextInCompound && rawNextY < 1.8)) {
          const useY = (allowCompound || nextInCompound) ? this._sampleArenaGroundY(world, clampedX, clampedZ) : rawNextY;
          en.root.position.set(clampedX, useY + 0.02, clampedZ);
        }
      }
      en.root.rotation.set(0, en.yaw, 0);

      if (en.bodyNode) {
        en.bodyNode.rotation.z = (en.speed / 6) * 0.032;
      }
      if (en.hp > 0 && en.hp <= en.maxHp * 0.35) {
        this.vfxPool?.emitDamageSmokeForTank?.(world.scene, en.root.position, now, en.id);
      }
      if (Math.abs(en.speed) > 0.08) {
        en.wheelSpin = (en.wheelSpin - en.speed * 1.45 * dt) % (Math.PI * 2);
        for (const w of en.wheelNodes) w.rotation.z = en.wheelSpin;
      }

      const worldTargetYaw = Math.atan2(-dz, dx);
      let localTurret = worldTargetYaw - en.yaw;
      while (localTurret > Math.PI) localTurret -= Math.PI * 2;
      while (localTurret < -Math.PI) localTurret += Math.PI * 2;
      en.turretYaw += (localTurret - en.turretYaw) * (1 - Math.exp(-5.0 * dt));
      if (en.turretNode) en.turretNode.rotation.y = en.turretYaw;

      en.fireCooldown -= dt;
      if (en.fireCooldown <= 0 && dist < 44 && !world.robot?.isDead) {
        // Line-of-sight check so AI waits until clear of buildings before shooting
        const hasLos = !this.collision || this.collision.hasLineOfSight(
          world,
          en.root.position.x, en.root.position.y + 0.85, en.root.position.z,
          playerPos.x, playerPos.y + 0.72, playerPos.z
        );
        if (hasLos) {
          en.fireCooldown = en.isBoss ? 1.9 + Math.random() * 0.8 : 2.5 + Math.random() * 1.1;
          const aimDir = this._tmpVecA.set(dx, (playerPos.y + 0.65) - (en.root.position.y + 0.85), dz).normalize();
          const muzzle = this._tmpVecB.set(
            en.root.position.x + aimDir.x * 1.2,
            en.root.position.y + 0.88,
            en.root.position.z + aimDir.z * 1.2
          );
          this._spawnEnemyShell(en, muzzle, aimDir);
        } else {
          en.fireCooldown = 0.4;
        }
      }
    }

    // Hard pairwise separation between alive AI bots & player so tanks never stack
    const minBotSep = 2.25;
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        if (!b.alive) continue;
        let dx = a.root.position.x - b.root.position.x;
        let dz = a.root.position.z - b.root.position.z;
        const d = Math.hypot(dx, dz);
        if (d < minBotSep) {
          if (d < 1e-4) { dx = 1; dz = 0; }
          const inv = 1 / Math.max(d, 1e-4);
          const push = (minBotSep - d) * 0.5;
          a.root.position.x += dx * inv * push;
          a.root.position.z += dz * inv * push;
          b.root.position.x -= dx * inv * push;
          b.root.position.z -= dz * inv * push;
        }
      }
      let pdx = a.root.position.x - playerPos.x;
      let pdz = a.root.position.z - playerPos.z;
      const pd = Math.hypot(pdx, pdz);
      if (pd < 2.16) {
        if (pd < 1e-4) { pdx = 1; pdz = 0; }
        const inv = 1 / Math.max(pd, 1e-4);
        const push = 2.16 - pd;
        a.root.position.x += pdx * inv * push;
        a.root.position.z += pdz * inv * push;
      }
    }

    if (activatedAnyNew) this._syncHudBadge();
    window.__wwtExtraAimTargets = aimTargets;
    window.__wwtCollidableTanks = this._collidableCache;
  }

  _stepPlayerProjectiles(dt, world) {
    const list = world.bulletSystem?.projectiles;
    if (!Array.isArray(list)) return;

    const baseDmg = this.craze?.isActive ? this.craze.getActiveShotDamage() : DEFAULT_PLAYER_SHOT_DAMAGE;

    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      if (!p || !p.userData?._soloPlayerShot || p.userData._soloHitConsumed) continue;
      const pos = p.position;
      if (!pos) continue;

      if (this.craze?.checkProjectileAgainstBarrels?.(pos, true)) {
        p.userData._soloHitConsumed = true;
        p.destroy?.();
        list.splice(i, 1);
        continue;
      }

      const stepX = (p.velocity?.x || 0) * Math.max(dt, 0.016);
      const stepY = (p.velocity?.y || 0) * Math.max(dt, 0.016);
      const stepZ = (p.velocity?.z || 0) * Math.max(dt, 0.016);
      const ax = pos.x - stepX;
      const ay = pos.y - stepY;
      const az = pos.z - stepZ;
      const segLenSq = stepX * stepX + stepY * stepY + stepZ * stepZ;

      let hitEnemy = null;
      for (const en of this.enemies) {
        if (!en.alive) continue;
        const cx = en.root.position.x;
        const cy = en.root.position.y + 0.65;
        const cz = en.root.position.z;
        const r = en.isBoss ? 1.6 : 1.35;
        let t = 1;
        if (segLenSq > 1e-6) {
          t = Math.max(0, Math.min(1, ((cx - ax) * stepX + (cy - ay) * stepY + (cz - az) * stepZ) / segLenSq));
        }
        const qx = ax + stepX * t;
        const qy = ay + stepY * t;
        const qz = az + stepZ * t;
        if (Math.abs(qx - cx) < r && Math.abs(qz - cz) < r && Math.abs(qy - cy) < r) {
          if (!this.collision || this.collision.hasLineOfSight(world, ax, ay, az, cx, cy, cz)) {
            hitEnemy = en;
            break;
          }
        }
      }

      if (hitEnemy) {
        p.userData._soloHitConsumed = true;
        const shotDist = p.userData._sniperShot ? 10 : getProjectileTravelDistance(p, pos);
        const effBase = p.userData._shotgunPellet
          ? (window.__wwt?.equipment?.getActiveShotDamageScale?.(baseDmg, true) ?? Math.round(baseDmg * 0.48))
          : baseDmg;
        const scaledDmg = computeBallisticDamage(effBase, shotDist);
        this._damageEnemy(hitEnemy, scaledDmg, pos);
        p.destroy?.();
        list.splice(i, 1);
      }
    }
  }

  _stepEnemyShells(dt, world, playerPos) {
    if (!this.vfxPool) return;
    const shells = this.vfxPool.activeTracers;

    for (let i = shells.length - 1; i >= 0; i--) {
      const s = shells[i];
      if (!s.ownerId.startsWith('bot_')) continue;
      s.life -= dt;

      const spd = s.vel.length();
      const wallHit = (this.collision && spd > 0.01)
        ? this.collision.raycastStaticWorld(
            world,
            s.pos.x, s.pos.y, s.pos.z,
            s.vel.x / spd, s.vel.y / spd, s.vel.z / spd,
            spd * dt
          )
        : null;

      if (wallHit) {
        this.vfxPool.spawnExplosion(world.scene, wallHit.point, '#ff8c2a', 0.9, 0.3);
        this.vfxPool.recycleTracerAt(i);
        continue;
      }

      s.pos.addScaledVector(s.vel, dt);
      s.mesh.position.copy(s.pos);

      const terrHit = world.terrain?.getHeightAt?.(s.pos.x, s.pos.z);
      if (terrHit && Number.isFinite(terrHit.y) && s.pos.y <= terrHit.y + 0.08) {
        this.vfxPool.spawnExplosion(world.scene, s.pos, '#ff8c2a', 0.9, 0.3);
        this.vfxPool.recycleTracerAt(i);
        continue;
      }

      let expired = s.life <= 0 || s.pos.y < -0.5;
      if (!expired && this.craze?.checkProjectileAgainstBarrels?.(s.pos, false)) {
        expired = true;
      }
      if (!expired && Math.abs(s.pos.x - playerPos.x) < 1.2 && Math.abs(s.pos.z - playerPos.z) < 1.2 && Math.abs(s.pos.y - (playerPos.y + 0.65)) < 1.15) {
        expired = true;
        const bot = this.enemies.find(e => `bot_${e.id}` === s.ownerId);
        this._damagePlayer(bot?.isBoss ? 18 : ENEMY_SHOT_DAMAGE, s.pos, bot?.root?.position, bot);
      }
      if (expired) {
        this.vfxPool.recycleTracerAt(i);
      }
    }
  }

  _projectNameplates(world, playerPos) {
    const cam = world.camera?.instance;
    if (!cam || !this._nameplateRoot) return;
    const w = this._viewW;
    const h = this._viewH;

    const visible = [];
    for (const en of this.enemies) {
      if (!en.npWrap) continue;
      const dist = Math.hypot(playerPos.x - en.root.position.x, playerPos.z - en.root.position.z);
      if (!en.alive || dist > 56) {
        if (en._lastShown) {
          en.npWrap.style.display = 'none';
          en._lastShown = false;
        }
        continue;
      }

      this._tmpVecB.set(en.root.position.x, en.root.position.y + 1.95, en.root.position.z);
      this._tmpVecB.project(cam);
      if (this._tmpVecB.z < -1 || this._tmpVecB.z > 1) {
        if (en._lastShown) {
          en.npWrap.style.display = 'none';
          en._lastShown = false;
        }
        continue;
      }

      const sx = Math.round((this._tmpVecB.x * 0.5 + 0.5) * w);
      const sy = Math.round((-this._tmpVecB.y * 0.5 + 0.5) * h);
      if (sx < -80 || sx > w + 80 || sy < -40 || sy > h + 40) {
        if (en._lastShown) {
          en.npWrap.style.display = 'none';
          en._lastShown = false;
        }
        continue;
      }

      visible.push({ en, sx, sy, dist });
    }

    // Sort near-to-far and de-overlap stacked screen-space nameplates cleanly
    visible.sort((a, b) => a.dist - b.dist);
    const placed = [];
    for (const item of visible) {
      let { sx, sy } = item;
      for (let pass = 0; pass < 4; pass++) {
        let bumped = false;
        for (const p of placed) {
          if (Math.abs(sx - p.sx) < 90 && Math.abs(sy - p.sy) < 25) {
            sy = p.sy - 26;
            bumped = true;
          }
        }
        if (!bumped) break;
      }
      placed.push({ sx, sy });

      const en = item.en;
      const scale = Math.max(0.76, Math.min(1.0, 1.04 - item.dist / 110));
      if (!en._lastShown) {
        en.npWrap.style.display = 'flex';
        en._lastShown = true;
      }
      if (sx !== en._lastSx || sy !== en._lastSy || Math.abs(scale - (en._lastScale || 1)) > 0.04) {
        en._lastSx = sx;
        en._lastSy = sy;
        en._lastScale = scale;
        en.npWrap.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -100%) scale(${scale.toFixed(2)})`;
      }

      const pct = Math.max(0, Math.min(100, Math.round((en.hp / en.maxHp) * 100)));
      if (pct !== en._lastPct && en.hpFillEl) {
        en._lastPct = pct;
        en.hpFillEl.style.width = pct + '%';
      }
      if (en.state !== en._lastState && en.tagEl) {
        en._lastState = en.state;
        en.tagEl.textContent = en.state === 'active' ? 'ENGAGED' : 'STANDBY';
        en.tagEl.classList.toggle('is-engaged', en.state === 'active');
      }
    }
  }

  _publishTelemetry(playerPos) {
    window.__wwtSoloPatrol = {
      enabled: this.enabled,
      modeId: this.modeId,
      wave: this.wave,
      playerKills: this.playerKills,
      totalCount: this.enemies.length,
      aliveCount: this.enemies.filter(e => e.alive).length,
      engagedCount: this.enemies.filter(e => e.alive && e.state === 'active').length,
      enemies: this.enemies.map(e => ({
        name: e.name,
        state: e.state,
        hp: e.hp,
        alive: e.alive,
        isBoss: e.isBoss,
        x: +e.root.position.x.toFixed(2),
        y: +e.root.position.y.toFixed(2),
        z: +e.root.position.z.toFixed(2),
        distToPlayer: +Math.hypot(playerPos.x - e.root.position.x, playerPos.z - e.root.position.z).toFixed(2)
      }))
    };
  }
}
