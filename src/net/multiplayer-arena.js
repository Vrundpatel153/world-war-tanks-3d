import {
  cn as Vector3,
  Et as Group,
  Kt as Quaternion,
  Lt as Mesh,
  Rt as MeshBasicMaterial,
  Wt as PlaneGeometry
} from '../../assets/C2vT0KxV.js';
import { applyLiveryToTankRoot, getLiveryById } from './tank-liveries.js';
import { computeBallisticDamage, getProjectileTravelDistance } from '../world/ballistics.js';

/**
 * 12 Pre-surveyed Arena Roadway Spawn Slots (Combat Zone Alpha & Nightfall).
 * Prevents spawning overlaps even with a full 12-tank multiplayer room.
 */
export const ARENA_SPAWN_SLOTS = [
  { x: -12.0, z: -12.37, yaw: 0 },
  { x: -4.0,  z: -12.37, yaw: Math.PI },
  { x: 4.5,   z: -12.37, yaw: 0 },
  { x: 13.5,  z: -12.37, yaw: Math.PI },
  { x: 22.0,  z: -12.37, yaw: Math.PI * 0.5 },
  { x: -16.5, z: -2.0,   yaw: -Math.PI * 0.5 },
  { x: -16.5, z: 8.5,    yaw: 0 },
  { x: -6.0,  z: 12.5,   yaw: 0 },
  { x: 5.0,   z: 12.5,   yaw: Math.PI },
  { x: 15.5,  z: 10.0,   yaw: Math.PI * 0.5 },
  { x: 16.0,  z: -1.5,   yaw: -Math.PI * 0.5 },
  { x: 1.5,   z: -2.5,   yaw: Math.PI * 0.25 }
];

const DEFAULT_SHOT_DAMAGE = 25;
const RESPAWN_DELAY_MS = 3200;

export class MultiplayerArena {
  constructor(network, bridge, { vfxPool, collision, craze, career } = {}) {
    this.net = network;
    this.bridge = bridge;
    this.vfxPool = vfxPool;
    this.collision = collision;
    this.craze = craze;
    this.career = career;

    this.isMultiplayer = false;
    this.isStarted = false;

    // Map<peerId, RemoteTankState>
    this.remoteTanks = new Map();
    this._collidableCache = [];
    this._radarCache = [];
    this._lastShotMsByPeer = new Map();

    this._lastSendMs = 0;
    this._lastHostWorldMs = 0;
    this._localSeq = 0;
    this._lastAnimMs = performance.now();
    this._localHp = 100;
    this._localAlive = true;
    this._respawnTimeout = null;
    this._localShotListener = null;

    this._nameplateRoot = null;
    this._killFeedRoot = null;
    this._hitVignette = null;
    this._deathBanner = null;
    this._scoreboardEl = null;

    this._viewW = typeof window !== 'undefined' ? window.innerWidth : 1280;
    this._viewH = typeof window !== 'undefined' ? window.innerHeight : 720;

    this._tmpVecA = new Vector3();
    this._tmpVecB = new Vector3();
    this._tmpQuatA = new Quaternion();
  }

  mount() {
    this._ensureOverlayDom();
    this._bindNetworkEvents();
    this._bindScoreboardHotkey();
    window.addEventListener('resize', () => {
      this._viewW = window.innerWidth;
      this._viewH = window.innerHeight;
    }, { passive: true });
    this._syncHudBadgeColor?.();
    this.bridge.warmActiveScene?.(true);
    this._publishDebugMetrics();
  }

  _ensureOverlayDom() {
    if (!document.getElementById('mp-nameplates-layer')) {
      const np = document.createElement('div');
      np.id = 'mp-nameplates-layer';
      document.body.appendChild(np);
      this._nameplateRoot = np;
    } else {
      this._nameplateRoot = document.getElementById('mp-nameplates-layer');
    }

    if (!document.getElementById('mp-kill-feed')) {
      const kf = document.createElement('div');
      kf.id = 'mp-kill-feed';
      document.body.appendChild(kf);
      this._killFeedRoot = kf;
    } else {
      this._killFeedRoot = document.getElementById('mp-kill-feed');
    }

    if (!document.getElementById('mp-hit-vignette')) {
      const hv = document.createElement('div');
      hv.id = 'mp-hit-vignette';
      document.body.appendChild(hv);
      this._hitVignette = hv;
    } else {
      this._hitVignette = document.getElementById('mp-hit-vignette');
    }

    if (!document.getElementById('mp-death-banner')) {
      const db = document.createElement('div');
      db.id = 'mp-death-banner';
      db.innerHTML = `<div class="mp-death-title">TANK DESTROYED</div><div id="mp-death-sub" class="mp-death-sub">RESPAWNING IN 3s...</div>`;
      document.body.appendChild(db);
      this._deathBanner = db;
    } else {
      this._deathBanner = document.getElementById('mp-death-banner');
    }

    this._scoreboardEl = document.getElementById('mp-scoreboard-overlay');
  }

  _bindScoreboardHotkey() {
    window.addEventListener('keydown', e => {
      if (!this.isMultiplayer || this.bridge.isMenuOpen) return;
      if (e.code === 'Tab') {
        e.preventDefault();
        this.setScoreboardVisible(true);
      }
    });
    window.addEventListener('keyup', e => {
      if (e.code === 'Tab') {
        this.setScoreboardVisible(false);
      }
    });
  }

  setScoreboardVisible(show) {
    if (!this._scoreboardEl) this._scoreboardEl = document.getElementById('mp-scoreboard-overlay');
    if (this._scoreboardEl) {
      this._scoreboardEl.classList.toggle('active', Boolean(show && this.isMultiplayer));
      if (show) this._renderScoreboard();
    }
  }

  _bindNetworkEvents() {
    this.net.on('roster', players => {
      if (!this.isMultiplayer) return;
      this._syncRoster(players);
      this._renderScoreboard();
    });

    this.net.on('host_migrated', ({ callsign, amHost }) => {
      if (!this.isMultiplayer) return;
      const msg = amHost
        ? `HOST MIGRATION: YOU ARE NOW ARENA HOST`
        : `HOST MIGRATED SEAMLESSLY TO ${callsign}`;
      window.__wwt?.chat?.appendMessage?.({ callsign: 'SYSTEM', text: msg, isSystem: true });
      this._renderScoreboard();
    });

    this.net.on('remote_state', st => {
      if (!st || !st.peerId || st.peerId === this.net.peerId || !this.isMultiplayer) return;
      const rt = this._ensureRemoteTank(st.peerId);
      if (!rt) return;

      // Drop stale out-of-order unreliable UDP packets cleanly
      if (Number.isFinite(st.seq)) {
        if (rt.lastSeq > 0 && st.seq <= rt.lastSeq && rt.lastSeq - st.seq < 200) return;
        rt.lastSeq = st.seq;
      }

      const nx = Number(st.x) || 0;
      const ny = Number(st.y) || 3.12;
      const nz = Number(st.z) || 0;
      const jumpDist = Math.hypot(nx - rt.targetPos.x, nz - rt.targetPos.z);

      rt.prevPos.copy(rt.targetPos);
      rt.targetPos.set(nx, ny, nz);
      if (Number.isFinite(st.qx)) {
        rt.targetQuat.set(st.qx, st.qy, st.qz, st.qw).normalize();
      }
      if (Number.isFinite(st.vx)) rt.vel.set(st.vx, 0, st.vz || 0);
      rt.targetTurretYaw = Number(st.ty) || 0;
      rt.targetBarrelPitch = Number(st.bp) || 0;
      rt.targetSuspPitch = Number(st.sp) || 0;
      rt.targetSuspRoll = Number(st.sr) || 0;
      rt.targetSuspHeave = Number(st.sh) || 0;
      rt.boosting = Boolean(st.b);
      rt.forwardSpeed = Number(st.spd) || 0;
      rt.yawRate = Number(st.yr) || 0;
      if (this.net.role !== 'host') {
        const authProtected = rt._authHpMs && (performance.now() - rt._authHpMs) < 500;
        if (!authProtected) {
          if (Number.isFinite(st.hp)) rt.hp = st.hp;
          if (typeof st.alive === 'boolean') rt.alive = st.alive;
        }
      } else {
        const entry = this.net.roster.get(st.peerId);
        if (entry) {
          if (Number.isFinite(entry.hp)) rt.hp = entry.hp;
          if (typeof entry.alive === 'boolean') rt.alive = entry.alive;
        }
      }
      if (st.tm) rt.team = st.tm;
      if (this.net.role !== 'host' && st.c !== undefined && st.c !== rt.colorId) {
        rt.colorId = st.c;
        applyLiveryToTankRoot(this.bridge.app?.world, rt.mesh, rt.colorId);
      }

      const now = performance.now();
      rt.packetDt = Math.max(0.015, Math.min(0.15, (now - rt.lastNetMs) / 1000));
      rt.lastNetMs = now;
      // Push to compact 2-slot jitter buffer
      rt.snapRing.push({
        ts: now,
        x: nx,
        y: ny,
        z: nz,
        qx: rt.targetQuat.x,
        qy: rt.targetQuat.y,
        qz: rt.targetQuat.z,
        qw: rt.targetQuat.w
      });
      if (rt.snapRing.length > 4) rt.snapRing.shift();

      if (!rt.hasInitialPos || jumpDist > 12.0) {
        rt.hasInitialPos = true;
        rt.root.position.copy(rt.targetPos);
        rt.root.quaternion.copy(rt.targetQuat);
        rt.snapRing.length = 0;
      }
    });

    this.net.on('peer_left', ({ peerId }) => {
      this._removeRemoteTank(peerId);
      this._renderScoreboard();
    });

    this.net.on('net_event', ev => {
      if (!this.isMultiplayer || !ev) return;

      if (ev.type === 'shoot') {
        this._onRemoteShoot(ev);
      } else if (ev.type === 'hit' && this.net.role === 'host') {
        this._hostResolveHit(ev);
      } else if (ev.type === 'damage') {
        this._onAuthoritativeDamage(ev);
      } else if (ev.type === 'kill') {
        this._onAuthoritativeKill(ev);
      } else if (ev.type === 'respawn') {
        this._onPeerRespawn(ev);
      } else if (ev.type === 'pickup_state') {
        this.craze?.handleRemotePickupEvent(ev);
      } else if (ev.type === 'barrel_boom') {
        this.craze?.handleRemoteBarrelEvent(ev);
      } else if (ev.type === 'match_end') {
        const isTeam = Boolean(this.craze?.activeMode?.isTeamMode && ev.winningTeam);
        const didWin = isTeam
          ? ((this.net.localProfile.team || 1) === ev.winningTeam)
          : (ev.standings?.[0]?.peerId === this.net.peerId);
        this.craze?.showVictoryPodium({
          winnerTitle: ev.winnerTitle,
          subtitle: ev.subtitle,
          standings: ev.standings || [],
          didLocalWin: didWin
        });
      }
    });
  }

  enterMultiplayerSession() {
    this.isMultiplayer = true;
    this.isStarted = true;
    window.__wwt?.soloPatrol?.teardown?.();

    const modeCfg = this.net.modeConfig || { modeType: 'mp_classic_ffa', arenaTheme: 'alpha' };
    this.craze?.activateMode(modeCfg.modeType || 'mp_classic_ffa', this.net.localProfile.classId);

    const maxHp = this.craze?.isActive ? (this.bridge.app?.world?.robot?.maxHealth || 100) : 100;
    this._localHp = maxHp;
    this._localAlive = true;
    this._syncLocalHealthToEngine(maxHp);
    this.bridge.resetAmmo?.();
    document.body.classList.add('mp-session-active');

    const badge = document.getElementById('mp-hud-room-badge');
    if (badge) {
      badge.textContent = `ROOM ${this.net.roomCode || 'LIVE'} · ${this.net.roster.size}/${this.net.maxPlayers}`;
      badge.style.display = 'inline-flex';
    }
    const sbRoom = document.getElementById('mp-sb-room-code');
    if (sbRoom) sbRoom.textContent = `ROOM ${this.net.roomCode || 'LIVE'} (${this.net.roster.size}/${this.net.maxPlayers})`;

    this.applyLocalLivery(this._effectiveLiveryForPeer(this.net.localProfile));
    this._teleportToSpawnSlot(this.net.localProfile.slot);
    this._attachLocalWeaponHook();

    this._syncRoster(Array.from(this.net.roster.values()));
    this._renderScoreboard();
    this.bridge.warmActiveScene?.(true);
    this._publishDebugMetrics();
  }

  exitMultiplayerSession() {
    this.isMultiplayer = false;
    this.isStarted = false;
    document.body.classList.remove('mp-session-active');
    clearTimeout(this._respawnTimeout);
    this._respawnTimeout = null;
    if (this._deathBanner) this._deathBanner.classList.remove('active');
    this.setScoreboardVisible(false);

    const badge = document.getElementById('mp-hud-room-badge');
    if (badge) badge.style.display = 'none';

    for (const id of Array.from(this.remoteTanks.keys())) {
      this._removeRemoteTank(id);
    }
    this.vfxPool?.clearAll?.();
    if (this._nameplateRoot) this._nameplateRoot.innerHTML = '';
    if (this._killFeedRoot) this._killFeedRoot.innerHTML = '';
    window.__wwtExtraAimTargets = [];
    window.__wwtCollidableTanks = [];

    this._localHp = 100;
    this._localAlive = true;
    this._syncLocalHealthToEngine(100);
    this.applyLocalLivery(0);
    this._publishDebugMetrics();
  }

  _effectiveLiveryForPeer(entry) {
    if (this.craze?.isActive && this.craze?.activeMode?.isTeamMode) {
      const tm = entry.team ?? ((entry.slot % 2 === 0) ? 1 : 2);
      return tm === 1 ? 1 : 2; // 1 = Crimson Fury (RED), 2 = Cobalt Strike (BLUE)
    }
    return entry.colorId ?? 0;
  }

  applyLocalLivery(colorId) {
    const world = this.bridge.app?.world;
    const robot = world?.robot;
    if (!world || !robot?.model?.default) return;
    applyLiveryToTankRoot(world, robot.model.default, colorId);
  }

  _syncLocalHealthToEngine(hp) {
    const robot = this.bridge.app?.world?.robot;
    if (robot) {
      const maxHp = robot.maxHealth || 100;
      robot.maxHealth = maxHp;
      robot.health = Math.max(0, Math.min(maxHp, hp));
      robot.isDead = hp <= 0;
    }
  }

  _teleportToSpawnSlot(slot) {
    const app = this.bridge.app;
    const rb = app?.world?.physicsWorld?.robotRigidBody;
    const robot = app?.world?.robot;
    if (!rb) return;

    const occupied = Array.from(this.remoteTanks.values())
      .filter(r => r.alive)
      .map(r => r.root.position);
    const pad = this.collision
      ? this.collision.pickSafeSpawnSlot(ARENA_SPAWN_SLOTS, occupied, (Number(slot) || 0) % ARENA_SPAWN_SLOTS.length)
      : ARENA_SPAWN_SLOTS[(Number(slot) || 0) % ARENA_SPAWN_SLOTS.length];

    let spawnY = 3.14;
    const sample = window.__wwtSurfaceSolver?.sampleCompositePoint?.(robot, pad.x, pad.z, 3.2, { maxSnapUp: 1.5 });
    if (sample && Number.isFinite(sample.y)) spawnY = sample.y + 0.04;
    else {
      const th = robot?.terrain?.getHeightAt?.(pad.x, pad.z);
      if (th && Number.isFinite(th.y)) spawnY = th.y + 0.08;
    }

    const q = this._tmpQuatA.setFromAxisAngle(this._tmpVecA.set(0, 1, 0), pad.yaw);
    rb.setTranslation({ x: pad.x, y: spawnY, z: pad.z }, true);
    rb.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
    rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
    if (robot?.model?.object3D?.userData) {
      robot.model.object3D.userData.prevPos?.set(pad.x, spawnY, pad.z);
      robot.model.object3D.userData.prevRot?.copy(q);
    }

    const cam = app?.world?.camera;
    if (cam) {
      cam._targetOrbitYaw = -pad.yaw - Math.PI * 0.5;
      cam._orbitYaw = cam._targetOrbitYaw;
    }
  }

  _attachLocalWeaponHook() {
    if (this._localShotListener) return;
    this._localShotListener = true;

    const attachBulletWrapper = () => {
      const world = this.bridge.app?.world;
      const bulletMgr = world?.bulletSystem;
      if (!bulletMgr || bulletMgr._mpWrapped) return Boolean(bulletMgr?._mpWrapped);
      bulletMgr._mpWrapped = true;

      const origInit = bulletMgr.initBulletParticle.bind(bulletMgr);
      bulletMgr.initBulletParticle = (pos, dir, isSecondary = false) => {
        origInit(pos, dir, isSecondary);
        if (!this.isMultiplayer || !this._localAlive) return;

        if (this.craze?.isActive) this.career?.recordShot();

        const list = bulletMgr.projectiles || [];
        const maxLife = bulletMgr.projectileLife || 2;
        for (let idx = list.length - 1; idx >= 0; idx--) {
          const p = list[idx];
          if (p && p.active && (!p.userData?._mpOwnerId || Math.abs((p.life || 0) - maxLife) < 0.05)) {
            p.userData ||= {};
            p.userData._mpOwnerId = this.net.peerId;
            p.userData._mpHitSent = false;
            break;
          }
        }

        window.__wwtVehiclePhysics?.triggerRecoilImpulse?.(1.0);
        this._broadcastLocalShot(pos, dir);
      };
      return true;
    };

    if (!attachBulletWrapper()) {
      const iv = setInterval(() => {
        if (attachBulletWrapper()) clearInterval(iv);
      }, 200);
    }
  }

  _broadcastLocalShot(pos, dir) {
    if (!this.isMultiplayer || !pos || !dir) return;
    const evt = {
      type: 'shoot',
      cls: Number.isFinite(Number(this.net.localProfile.classId)) ? Number(this.net.localProfile.classId) : 1,
      x: +pos.x.toFixed(3),
      y: +pos.y.toFixed(3),
      z: +pos.z.toFixed(3),
      dx: +dir.x.toFixed(4),
      dy: +dir.y.toFixed(4),
      dz: +dir.z.toFixed(4)
    };
    if (this.net.role === 'host') {
      this.net.broadcastEvent({ ...evt, senderId: this.net.peerId });
    } else if (this.net.role === 'guest') {
      this.net.sendEventToHost(evt);
    }
  }

  _syncRoster(players) {
    const badge = document.getElementById('mp-hud-room-badge');
    if (badge && this.isMultiplayer) {
      badge.textContent = `ROOM ${this.net.roomCode || 'LIVE'} · ${players.length}/${this.net.maxPlayers}`;
    }

    const activeIds = new Set();
    let redKills = 0;
    let blueKills = 0;

    for (const p of players) {
      activeIds.add(p.peerId);
      const team = p.team ?? ((p.slot % 2 === 0) ? 1 : 2);
      if (team === 1) redKills += (p.kills || 0);
      else blueKills += (p.kills || 0);

      if (p.peerId === this.net.peerId) {
        if (p.colorId !== this.net.localProfile.colorId) {
          this.net.localProfile.colorId = p.colorId;
        }
        this.net.localProfile.team = team;
        this.applyLocalLivery(this._effectiveLiveryForPeer(p));
        continue;
      }

      const rt = this._ensureRemoteTank(p.peerId, p);
      if (rt) {
        rt.callsign = p.callsign || rt.callsign;
        rt.team = team;
        const visColor = this._effectiveLiveryForPeer(p);
        if (visColor !== rt.colorId) {
          rt.colorId = visColor;
          applyLiveryToTankRoot(this.bridge.app?.world, rt.mesh, rt.colorId);
        }
        rt.hp = p.hp ?? rt.hp;
        rt.alive = p.alive !== undefined ? p.alive : rt.alive;
        if (rt.nameEl && rt._lastName !== rt.callsign) {
          rt._lastName = rt.callsign;
          rt.nameEl.textContent = rt.callsign;
        }
      }
    }

    if (this.craze?.isActive && this.craze.activeMode?.isTeamMode) {
      this.craze.updateScores({ red: redKills, blue: blueKills });
    }

    for (const existingId of Array.from(this.remoteTanks.keys())) {
      if (!activeIds.has(existingId)) {
        this._removeRemoteTank(existingId);
      }
    }
  }

  _ensureRemoteTank(peerId, rosterEntry = null) {
    if (this.remoteTanks.has(peerId)) return this.remoteTanks.get(peerId);

    const world = this.bridge.app?.world;
    const robotAsset = world?.resources?.items?.robotModel?.scene;
    if (!world || !world.scene || !robotAsset) return null;

    const rInfo = rosterEntry || this.net.roster.get(peerId) || {
      callsign: `TANK-${peerId.slice(2, 6).toUpperCase()}`,
      colorId: 1,
      slot: this.remoteTanks.size + 1,
      hp: 100,
      alive: true
    };

    const root = new Group();
    root.name = `RemoteTank_${peerId}`;

    const modelClone = robotAsset.clone(true);
    modelClone.scale.setScalar(0.9);
    root.add(modelClone);

    let turretNode = null;
    let barrelNode = null;
    let bodyNode = null;
    const wheelNodes = [];
    const mirrorSources = [];
    const shadowsEnabled = Boolean(this.bridge.app?.renderer?.shadowMap?.enabled);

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

    const visColor = this._effectiveLiveryForPeer(rInfo);
    applyLiveryToTankRoot(world, modelClone, visColor);

    this._sharedFlameGeom ||= new PlaneGeometry(0.9, 1.8);
    this._sharedFlameMat ||= new MeshBasicMaterial({
      color: 0xff9e2c,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: 2
    });
    const flameMesh = new Mesh(this._sharedFlameGeom, this._sharedFlameMat);
    flameMesh.name = 'RemoteBoostFlame';
    flameMesh.position.set(-1.15, 0.45, 0);
    flameMesh.rotation.z = Math.PI * 0.5;
    flameMesh.visible = false;
    root.add(flameMesh);

    const pad = ARENA_SPAWN_SLOTS[(rInfo.slot || 0) % ARENA_SPAWN_SLOTS.length];
    root.position.set(pad.x, 3.12, pad.z);
    world.scene.add(root);

    const npWrap = document.createElement('div');
    npWrap.className = 'mp-nameplate';
    const liv = getLiveryById(visColor);
    const initHp = Math.max(0, Math.round(rInfo.hp ?? 100));
    const initPct = Math.max(0, Math.min(100, initHp));
    npWrap.innerHTML = `
      <div class="mp-np-header">
        <span class="mp-np-dot" style="background:${liv.hex};box-shadow:0 0 8px ${liv.hex}"></span>
        <span class="mp-np-name"></span>
        <span class="mp-np-hp-val">${initHp}</span>
      </div>
      <div class="mp-np-hp-track">
        <div class="mp-np-hp-fill" style="width:${initPct}%"></div>
      </div>
    `;
    const nameEl = npWrap.querySelector('.mp-np-name');
    const hpFillEl = npWrap.querySelector('.mp-np-hp-fill');
    const hpValEl = npWrap.querySelector('.mp-np-hp-val');
    const dotEl = npWrap.querySelector('.mp-np-dot');
    nameEl.textContent = rInfo.callsign || 'TANK';
    this._nameplateRoot?.appendChild(npWrap);

    const rt = {
      peerId,
      callsign: rInfo.callsign || 'TANK',
      colorId: visColor,
      team: rInfo.team ?? ((rInfo.slot % 2 === 0) ? 1 : 2),
      slot: rInfo.slot ?? 1,
      root,
      mesh: modelClone,
      turretNode,
      barrelNode,
      barrelBaseX: barrelNode ? barrelNode.position.x : 0,
      bodyNode,
      wheelNodes,
      flameMesh,
      prevPos: new Vector3(pad.x, 3.12, pad.z),
      targetPos: new Vector3(pad.x, 3.12, pad.z),
      targetQuat: new Quaternion(),
      snapRing: [],
      packetDt: 0.033,
      vel: new Vector3(),
      targetTurretYaw: 0,
      targetBarrelPitch: 0,
      targetSuspPitch: 0,
      targetSuspRoll: 0,
      targetSuspHeave: 0,
      suspPitch: 0,
      suspRoll: 0,
      suspHeave: 0,
      baseBodyY: bodyNode ? bodyNode.position.y : 0,
      baseBodyRotX: bodyNode ? bodyNode.rotation.x : 0,
      baseBodyRotZ: bodyNode ? bodyNode.rotation.z : 0,
      boosting: false,
      forwardSpeed: 0,
      yawRate: 0,
      wheelSpin: 0,
      recoilKick: 0,
      hp: rInfo.hp ?? 100,
      alive: rInfo.alive !== false,
      hasInitialPos: false,
      lastSeq: 0,
      lastNetMs: performance.now(),
      npWrap,
      nameEl,
      hpFillEl,
      hpValEl,
      dotEl,
      _lastName: rInfo.callsign || 'TANK',
      _lastShown: false,
      _lastSx: -9999,
      _lastSy: -9999,
      _lastPct: -1,
      _authHpMs: 0,
      _lastColorId: visColor
    };

    this.remoteTanks.set(peerId, rt);
    return rt;
  }

  _removeRemoteTank(peerId) {
    const rt = this.remoteTanks.get(peerId);
    if (!rt) return;
    rt.root?.parent?.remove(rt.root);
    rt.npWrap?.remove();
    this.remoteTanks.delete(peerId);
  }

  _onRemoteShoot(ev) {
    const shooterId = ev.senderId;
    const rt = this.remoteTanks.get(shooterId);
    if (rt) {
      rt.recoilKick = 0.24;
    }
    this.craze?.onRadarFirePing?.(ev.x, ev.z);
    const scene = this.bridge.app?.world?.scene;
    const dx = Number(ev.dx) || 0;
    const dy = Number(ev.dy) || 0;
    const dz = Number(ev.dz) || 0;
    const clsId = Number(ev.cls);
    this.vfxPool?.spawnTracer?.(
      scene,
      this._tmpVecA.set((Number(ev.x) || 0) + dx * 0.9, (Number(ev.y) || 0) + dy * 0.9, (Number(ev.z) || 0) + dz * 0.9),
      this._tmpVecB.set(dx, dy, dz),
      {
        ownerId: shooterId,
        colorHex: rt ? getLiveryById(rt.colorId).hex : '#ff6b2b',
        speed: clsId === 0 ? 52 : (clsId === 2 ? 42 : 46),
        scale: clsId === 2 ? 1.32 : (clsId === 0 ? 1.0 : 1.12),
        life: 1.8
      }
    );
  }

  _hostResolveHit(ev) {
    const attackerId = ev.attackerId || ev.senderId;
    const targetEntry = this.net.roster.get(ev.targetId);
    const attackerEntry = this.net.roster.get(attackerId);
    if (!targetEntry || !targetEntry.alive) return;

    // Team Deathmatch friendly-fire protection
    if (this.craze?.isActive && this.craze.activeMode?.isTeamMode && attackerEntry && targetEntry) {
      const aTeam = attackerEntry.team ?? ((attackerEntry.slot % 2 === 0) ? 1 : 2);
      const tTeam = targetEntry.team ?? ((targetEntry.slot % 2 === 0) ? 1 : 2);
      if (aTeam === tTeam && attackerId !== ev.targetId) return;
    }

    // Host anti-spam rate check (>= 140ms between authoritative hits per shooter)
    const now = performance.now();
    const prevMs = this._lastShotMsByPeer.get(attackerId) || 0;
    if (!ev.isSplash && now - prevMs < 130) return;
    this._lastShotMsByPeer.set(attackerId, now);

    // Host Line-of-Sight wall check using Rapier static world raycast
    if (!ev.isSplash && this.collision && this.bridge.app?.world) {
      const aPos = this._getTankPos(attackerId);
      const tPos = this._getTankPos(ev.targetId);
      if (aPos && tPos) {
        const clear = this.collision.hasLineOfSight(
          this.bridge.app.world,
          aPos.x, aPos.y + 0.72, aPos.z,
          tPos.x, tPos.y + 0.72, tPos.z
        );
        if (!clear) return;
      }
    }

    const dmg = Math.max(8, Math.min(80, Number(ev.dmg) || DEFAULT_SHOT_DAMAGE));
    targetEntry.hp = Math.max(0, (targetEntry.hp ?? 100) - dmg);

    const dmgEvt = {
      type: 'damage',
      targetId: ev.targetId,
      attackerId,
      attackerName: attackerEntry?.callsign || 'TANK',
      targetName: targetEntry.callsign || 'TANK',
      hp: targetEntry.hp,
      dmg,
      px: ev.px,
      py: ev.py,
      pz: ev.pz
    };
    this.net.broadcastEvent(dmgEvt);
    this._onAuthoritativeDamage(dmgEvt);

    if (targetEntry.hp <= 0) {
      targetEntry.alive = false;
      targetEntry.deaths = (targetEntry.deaths || 0) + 1;
      if (attackerEntry && attackerEntry.peerId !== targetEntry.peerId) {
        attackerEntry.kills = (attackerEntry.kills || 0) + 1;
      }

      const killEvt = {
        type: 'kill',
        targetId: targetEntry.peerId,
        targetName: targetEntry.callsign,
        targetColor: targetEntry.colorId,
        attackerId: attackerEntry?.peerId || '',
        attackerName: attackerEntry?.callsign || 'UNKNOWN',
        attackerColor: attackerEntry?.colorId ?? 1,
        targetDeaths: targetEntry.deaths,
        attackerKills: attackerEntry?.kills || 0
      };
      this.net.broadcastEvent(killEvt);
      this._onAuthoritativeKill(killEvt);
      this.net._broadcastRosterToGuests();
      this._renderScoreboard();
    }
  }

  _getTankPos(peerId) {
    if (peerId === this.net.peerId) {
      return this.bridge.app?.world?.physicsWorld?.robotRigidBody?.translation() || null;
    }
    return this.remoteTanks.get(peerId)?.root?.position || null;
  }

  _onAuthoritativeDamage(ev) {
    const scene = this.bridge.app?.world?.scene;
    if (ev.px !== undefined) {
      this.vfxPool?.spawnExplosion?.(scene, this._tmpVecA.set(ev.px, ev.py || 3.6, ev.pz), '#ff8c2a', 1.15);
    }

    const rEntry = this.net.roster.get(ev.targetId);
    if (rEntry) rEntry.hp = ev.hp;

    if (ev.attackerId === this.net.peerId && ev.targetId !== this.net.peerId) {
      this.craze?.onLocalHitConfirm?.({
        targetId: ev.targetId,
        worldPos: ev.px !== undefined ? { x: ev.px, y: ev.py || 3.8, z: ev.pz } : null,
        dmg: ev.dmg || DEFAULT_SHOT_DAMAGE,
        isKill: ev.hp <= 0
      });
    }

    if (ev.targetId === this.net.peerId) {
      if (window.__wwt?.equipment?.isShieldActive?.()) {
        if (ev.px !== undefined) {
          this.vfxPool?.spawnExplosion?.(scene, this._tmpVecA.set(ev.px, ev.py || 3.6, ev.pz), '#38bdf8', 0.95);
        }
        return;
      }
      this._localHp = ev.hp;
      this._syncLocalHealthToEngine(ev.hp);
      if (this._hitVignette) {
        this._hitVignette.classList.remove('flash');
        void this._hitVignette.offsetWidth;
        this._hitVignette.classList.add('flash');
      }
      const myPos = this.bridge.app?.world?.physicsWorld?.robotRigidBody?.translation();
      const atkPos = this._getTankPos(ev.attackerId);
      const camYaw = this.bridge.app?.world?.camera?._orbitYaw || 0;
      this.craze?.onIncomingDamageDirection?.(atkPos, myPos, camYaw);
      this.bridge.app?.world?.camera?.handleShootRecoil?.({});
    } else {
      const rt = this.remoteTanks.get(ev.targetId);
      if (rt) {
        rt.hp = ev.hp;
        rt._authHpMs = performance.now();
        rt._lastPct = -1;
        rt.recoilKick = 0.14;
      }
    }
    this._renderScoreboard();
  }

  _onAuthoritativeKill(ev) {
    this._pushKillFeed(ev.attackerName, ev.attackerColor, ev.targetName, ev.targetColor);

    const tEntry = this.net.roster.get(ev.targetId);
    if (tEntry) {
      tEntry.alive = false;
      tEntry.hp = 0;
      tEntry.deaths = ev.targetDeaths ?? tEntry.deaths;
    }
    const aEntry = this.net.roster.get(ev.attackerId);
    if (aEntry) {
      aEntry.kills = ev.attackerKills ?? aEntry.kills;
    }

    const scene = this.bridge.app?.world?.scene;
    if (ev.targetId === this.net.peerId) {
      this._localAlive = false;
      this._localHp = 0;
      this._syncLocalHealthToEngine(0);
      this.career?.recordDeath?.();
      const pos = this.bridge.app?.world?.physicsWorld?.robotRigidBody?.translation();
      if (pos) this.vfxPool?.spawnExplosion?.(scene, this._tmpVecA.set(pos.x, pos.y + 0.5, pos.z), '#ff4500', 2.6);

      if (this._deathBanner) {
        const sub = document.getElementById('mp-death-sub');
        if (sub) sub.textContent = `DESTROYED BY ${ev.attackerName} · RESPAWNING IN 3s...`;
        this._deathBanner.classList.add('active');
      }

      clearTimeout(this._respawnTimeout);
      this._respawnTimeout = setTimeout(() => {
        if (!this.isMultiplayer) return;
        this._respawnLocalTank();
      }, RESPAWN_DELAY_MS);
    } else {
      const rt = this.remoteTanks.get(ev.targetId);
      if (rt) {
        rt.alive = false;
        rt.hp = 0;
        rt._authHpMs = performance.now();
        rt._lastPct = -1;
        rt.root.visible = false;
        if (rt.npWrap) rt.npWrap.style.display = 'none';
        rt._lastShown = false;
        this.vfxPool?.spawnExplosion?.(scene, this._tmpVecA.copy(rt.root.position).setY(rt.root.position.y + 0.5), '#ff4500', 2.6);
      }
    }

    this._renderScoreboard();
  }

  _respawnLocalTank() {
    const maxHp = this.craze?.isActive ? (this.bridge.app?.world?.robot?.maxHealth || 100) : 100;
    this._localHp = maxHp;
    this._localAlive = true;
    this._syncLocalHealthToEngine(maxHp);
    this.bridge.resetAmmo?.();
    if (this._deathBanner) this._deathBanner.classList.remove('active');

    const newSlot = Math.floor(Math.random() * ARENA_SPAWN_SLOTS.length);
    this._teleportToSpawnSlot(newSlot);

    const entry = this.net.roster.get(this.net.peerId);
    if (entry) {
      entry.hp = maxHp;
      entry.alive = true;
    }

    const evt = { type: 'respawn', peerId: this.net.peerId, hp: maxHp };
    if (this.net.role === 'host') {
      this.net.broadcastEvent(evt);
    } else {
      this.net.sendEventToHost(evt);
    }
    this._renderScoreboard();
  }

  _onPeerRespawn(ev) {
    const pid = ev.peerId || ev.senderId;
    const hpVal = Number(ev.hp) || 100;
    const entry = this.net.roster.get(pid);
    if (entry) {
      entry.hp = hpVal;
      entry.alive = true;
    }
    const rt = this.remoteTanks.get(pid);
    if (rt) {
      rt.hp = hpVal;
      rt.alive = true;
      rt._authHpMs = performance.now();
      rt._lastPct = -1;
      rt.root.visible = true;
    }
    this._renderScoreboard();
  }

  _pushKillFeed(attackerName, attackerColor, targetName, targetColor) {
    if (!this._killFeedRoot) return;
    const item = document.createElement('div');
    item.className = 'mp-kf-item';
    const ac = getLiveryById(attackerColor).hex;
    const tc = getLiveryById(targetColor).hex;
    item.innerHTML = `<span style="color:${ac};font-weight:800"></span> <span class="mp-kf-verb">DESTROYED</span> <span style="color:${tc};font-weight:800"></span>`;
    item.children[0].textContent = attackerName || 'TANK';
    item.children[2].textContent = targetName || 'TANK';
    this._killFeedRoot.prepend(item);
    while (this._killFeedRoot.children.length > 5) {
      this._killFeedRoot.lastElementChild?.remove();
    }
    setTimeout(() => {
      item.style.opacity = '0';
      setTimeout(() => item.remove(), 350);
    }, 4500);
  }

  _renderScoreboard() {
    const sbRoom = document.getElementById('mp-sb-room-code');
    if (sbRoom) sbRoom.textContent = `ROOM ${this.net.roomCode || 'LIVE'} (${this.net.roster.size}/${this.net.maxPlayers})`;
    const body = document.getElementById('mp-scoreboard-rows');
    if (!body) return;
    const players = Array.from(this.net.roster.values()).sort((a, b) => (b.kills || 0) - (a.kills || 0) || a.slot - b.slot);
    body.innerHTML = '';
    for (const p of players) {
      const liv = getLiveryById(this._effectiveLiveryForPeer(p));
      const isMe = p.peerId === this.net.peerId;
      const teamTag = (this.craze?.isActive && this.craze.activeMode?.isTeamMode)
        ? ((p.team === 1 || p.slot % 2 === 0) ? ' [RED]' : ' [BLU]')
        : '';
      const tr = document.createElement('div');
      tr.className = 'mp-sb-row' + (isMe ? ' is-self' : '');
      tr.innerHTML = `
        <span class="mp-sb-col-name">
          <span class="mp-sb-swatch" style="background:${liv.hex}"></span>
          <span class="mp-sb-callsign"></span>
        </span>
        <span class="mp-sb-col-num">${p.kills || 0}</span>
        <span class="mp-sb-col-num">${p.deaths || 0}</span>
        <span class="mp-sb-col-num">${Math.max(0, Math.round(p.hp ?? 100))}%</span>
        <span class="mp-sb-col-num">${isMe ? 'LOCAL' : ((p.pingMs || 12) + 'ms')}</span>
      `;
      tr.querySelector('.mp-sb-callsign').textContent = (p.callsign || 'TANK') + teamTag + (p.isHost ? ' [HOST]' : '');
      body.appendChild(tr);
    }
  }

  _reportLocalHitOnRemote(rt, hitPoint, customDmg = null, isSplash = false) {
    const dmg = customDmg ?? (this.craze?.isActive ? this.craze.getActiveShotDamage() : DEFAULT_SHOT_DAMAGE);
    const pkt = {
      type: 'hit',
      targetId: rt.peerId,
      attackerId: this.net.peerId,
      dmg,
      isSplash,
      px: +hitPoint.x.toFixed(2),
      py: +hitPoint.y.toFixed(2),
      pz: +hitPoint.z.toFixed(2)
    };
    if (this.net.role === 'host') {
      this._hostResolveHit(pkt);
    } else {
      this.net.sendEventToHost(pkt);
    }
  }

  /**
   * Called once per frame from the unified orchestrator (no extra rAF loop overhead).
   */
  step(now, world) {
    const dt = Math.min(0.05, Math.max(0.001, (now - this._lastAnimMs) / 1000));
    this._lastAnimMs = now;

    if (!this.isMultiplayer || !world) return;

    this.vfxPool?.ensureScene(world.scene);
    this._sendLocalSnapshot(now, world);
    if (this.net.role === 'host') {
      this._broadcastWorldSnapshot(now, world);
    }

    this._updateRemoteTanks(dt, world, now);
    // Emit engine damage smoke on local tank when HP < 35%
    if (this._localAlive && this._localHp > 0 && this._localHp <= 35) {
      const lp = world.physicsWorld?.robotRigidBody?.translation();
      if (lp) this.vfxPool?.emitDamageSmokeForTank?.(world.scene, lp, now, 'local_mp');
    }
    this._stepLocalAndRemoteProjectiles(dt, world);
    this.vfxPool?.stepEffects(dt, world.camera?.instance?.position);
    this._projectNameplates(world);

    // Update Craze Goal-5 radar, match timer & collectibles when in Arcade/TDM mode
    if (this.craze?.isActive) {
      const rb = world.physicsWorld?.robotRigidBody;
      const pPos = rb?.translation();
      let pYaw = 0;
      if (rb) {
        const rot = rb.rotation();
        pYaw = Math.atan2(2 * (rot.w * rot.y + rot.x * rot.z), 1 - 2 * (rot.y * rot.y + rot.z * rot.z));
      }
      const standings = Array.from(this.net.roster.values()).map(p => ({
        peerId: p.peerId,
        name: p.callsign,
        colorId: this._effectiveLiveryForPeer(p),
        kills: p.kills || 0,
        isSelf: p.peerId === this.net.peerId
      }));
      this.craze.step(dt, pPos, pYaw, this._radarCache, standings);
    }

    this._syncHudBadgeColor?.();
    this.bridge.warmActiveScene?.(true);
    this._publishDebugMetrics();
  }

  applyBarrelSplashDamage(boomPos, radius = 7.5, maxDmg = 45) {
    this.remoteTanks.forEach(rt => {
      if (!rt.alive) return;
      const d = Math.hypot(rt.root.position.x - boomPos.x, rt.root.position.z - boomPos.z);
      if (d <= radius) {
        const scaled = Math.max(15, Math.round(maxDmg * (1 - d / (radius + 1))));
        this._reportLocalHitOnRemote(rt, rt.root.position, scaled, true);
      }
    });
  }

  _sendLocalSnapshot(now, world) {
    if (now - this._lastSendMs < 30) return; // ~33 Hz binary stream
    this._lastSendMs = now;

    const rb = world.physicsWorld?.robotRigidBody;
    const robot = world.robot;
    if (!rb || !robot) return;

    const pos = rb.translation();
    const rot = rb.rotation();
    const lin = rb.linvel();
    const ang = rb.angvel();

    let turretYaw = 0;
    if (robot.model?.turret) {
      const q = robot.model.turret.quaternion;
      turretYaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z));
    }
    const barrelPitch = robot.model?.barrel?.rotation?.z || 0;
    const phys = window.__wwtPhysicsState;
    const vpState = window.__wwtVehiclePhysics?.state;
    this._localSeq = (this._localSeq + 1) % 65535;

    const snap = {
      id: this.net.peerId,
      slot: this.net.localProfile.slot,
      seq: this._localSeq,
      cls: Number.isFinite(Number(this.net.localProfile.classId)) ? Number(this.net.localProfile.classId) : 1,
      tm: this.net.localProfile.team || 1,
      x: +pos.x.toFixed(3),
      y: +pos.y.toFixed(3),
      z: +pos.z.toFixed(3),
      qx: +rot.x.toFixed(4),
      qy: +rot.y.toFixed(4),
      qz: +rot.z.toFixed(4),
      qw: +rot.w.toFixed(4),
      vx: +lin.x.toFixed(2),
      vz: +lin.z.toFixed(2),
      yr: +ang.y.toFixed(2),
      spd: phys ? phys.forwardSpeed : Math.hypot(lin.x, lin.z),
      ty: +turretYaw.toFixed(3),
      bp: +barrelPitch.toFixed(3),
      sp: vpState ? +vpState.suspPitch.toFixed(3) : 0,
      sr: vpState ? +vpState.suspRoll.toFixed(3) : 0,
      sh: vpState ? +vpState.suspHeave.toFixed(3) : 0,
      b: Boolean(world.boostEngine?.isActive || document.body.classList.contains('is-boosting')),
      c: this.net.localProfile.colorId,
      hp: this._localHp,
      alive: this._localAlive
    };

    if (this.net.role === 'guest') {
      this.net.sendState(snap);
    } else if (this.net.role === 'host') {
      const h = this.net.roster.get(this.net.peerId);
      if (h) h._latestSnap = snap;
    }
  }

  _broadcastWorldSnapshot(now, world) {
    if (now - this._lastHostWorldMs < 30) return;
    this._lastHostWorldMs = now;

    const states = [];
    const hostEntry = this.net.roster.get(this.net.peerId);
    if (hostEntry?._latestSnap) states.push(hostEntry._latestSnap);

    this.remoteTanks.forEach(rt => {
      if (!rt.hasInitialPos) return;
      states.push({
        id: rt.peerId,
        slot: rt.slot,
        seq: rt.lastSeq,
        cls: 1,
        tm: rt.team || 1,
        x: +rt.root.position.x.toFixed(3),
        y: +rt.root.position.y.toFixed(3),
        z: +rt.root.position.z.toFixed(3),
        qx: +rt.root.quaternion.x.toFixed(4),
        qy: +rt.root.quaternion.y.toFixed(4),
        qz: +rt.root.quaternion.z.toFixed(4),
        qw: +rt.root.quaternion.w.toFixed(4),
        vx: +rt.vel.x.toFixed(2),
        vz: +rt.vel.z.toFixed(2),
        yr: +rt.yawRate.toFixed(2),
        spd: +rt.forwardSpeed.toFixed(2),
        ty: +rt.targetTurretYaw.toFixed(3),
        bp: +rt.targetBarrelPitch.toFixed(3),
        sp: +rt.targetSuspPitch.toFixed(3),
        sr: +rt.targetSuspRoll.toFixed(3),
        sh: +rt.targetSuspHeave.toFixed(3),
        b: rt.boosting,
        c: rt.colorId,
        hp: rt.hp,
        alive: rt.alive
      });
    });

    if (states.length > 0) {
      this.net.sendState({ t: 'world', s: states });
    }
  }

  _updateRemoteTanks(dt, world, now) {
    const followPos = 1 - Math.exp(-20 * dt);
    const followRot = 1 - Math.exp(-18 * dt);
    const camPos = world.camera?.instance?.position;
    const aimList = [];
    this._collidableCache.length = 0;
    this._radarCache.length = 0;

    const myTeam = this.net.localProfile.team || 1;
    const isTeamMode = Boolean(this.craze?.isActive && this.craze.activeMode?.isTeamMode);

    this.remoteTanks.forEach(rt => {
      rt.root.visible = rt.alive;
      if (!rt.alive) return;
      aimList.push(rt.root);

      // Smooth 2-snapshot interpolation + capped velocity extrapolation (removes wireless jitter!)
      const renderTime = now - 52;
      if (rt.snapRing.length >= 2) {
        const s0 = rt.snapRing[rt.snapRing.length - 2];
        const s1 = rt.snapRing[rt.snapRing.length - 1];
        const span = Math.max(12, s1.ts - s0.ts);
        const alpha = Math.max(0, Math.min(1.25, (renderTime - s0.ts) / span));
        this._tmpVecA.set(
          s0.x + (s1.x - s0.x) * alpha,
          s0.y + (s1.y - s0.y) * alpha,
          s0.z + (s1.z - s0.z) * alpha
        );
      } else {
        const staleness = Math.min(0.14, Math.max(0, (now - rt.lastNetMs) / 1000));
        this._tmpVecA.copy(rt.targetPos).addScaledVector(rt.vel, staleness * 0.55);
      }

      rt.root.position.lerp(this._tmpVecA, followPos);
      rt.root.quaternion.slerp(rt.targetQuat, followRot);

      if (rt.bodyNode) {
        rt.suspPitch += (rt.targetSuspPitch - rt.suspPitch) * followRot;
        rt.suspRoll += (rt.targetSuspRoll - rt.suspRoll) * followRot;
        rt.suspHeave += (rt.targetSuspHeave - rt.suspHeave) * followRot;
        rt.bodyNode.position.y = rt.baseBodyY + rt.suspHeave;
        rt.bodyNode.rotation.x = rt.baseBodyRotX + rt.suspRoll;
        rt.bodyNode.rotation.z = rt.baseBodyRotZ + rt.suspPitch;
      }

      if (rt.turretNode) {
        const curY = rt.turretNode.rotation.y;
        let diff = rt.targetTurretYaw - curY;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        rt.turretNode.rotation.y = curY + diff * followRot;
      }

      if (rt.barrelNode) {
        rt.barrelNode.rotation.z += (rt.targetBarrelPitch - rt.barrelNode.rotation.z) * followRot;
        if (rt.recoilKick > 0.002) {
          rt.recoilKick *= Math.exp(-14 * dt);
          rt.barrelNode.position.x = (rt.barrelBaseX || 0) - rt.recoilKick;
        } else if (rt.recoilKick !== 0) {
          rt.recoilKick = 0;
          rt.barrelNode.position.x = rt.barrelBaseX || 0;
        }
      }

      if (Math.abs(rt.forwardSpeed) > 0.1) {
        rt.wheelSpin = (rt.wheelSpin - rt.forwardSpeed * 1.45 * dt) % (Math.PI * 2);
        for (const w of rt.wheelNodes) w.rotation.z = rt.wheelSpin;
      }

      if (rt.flameMesh) {
        rt.flameMesh.visible = rt.boosting;
        if (rt.boosting) {
          const s = 0.85 + Math.sin(now * 0.03) * 0.22;
          rt.flameMesh.scale.set(s, s * 1.15, 1);
          if (camPos) rt.flameMesh.lookAt(camPos);
        }
      }

      if (rt.hp > 0 && rt.hp <= 35) {
        this.vfxPool?.emitDamageSmokeForTank?.(world.scene, rt.root.position, now, rt.peerId);
      }

      this._collidableCache.push({
        alive: true,
        x: rt.root.position.x,
        y: rt.root.position.y,
        z: rt.root.position.z,
        vx: rt.vel.x,
        vz: rt.vel.z,
        radius: 1.08
      });

      this._radarCache.push({
        alive: true,
        x: rt.root.position.x,
        z: rt.root.position.z,
        isFriendly: isTeamMode && rt.team === myTeam
      });
    });

    window.__wwtExtraAimTargets = aimList;
    window.__wwtCollidableTanks = this._collidableCache;
  }

  _stepLocalAndRemoteProjectiles(dt, world) {
    // 1. Check LOCAL player's live cannon rounds against barrels + remote tanks (with Rapier wall LoS check!)
    const nativeProjectiles = world.bulletSystem?.projectiles;
    if (Array.isArray(nativeProjectiles)) {
      for (let i = nativeProjectiles.length - 1; i >= 0; i--) {
        const p = nativeProjectiles[i];
        if (!p || p.userData?._mpHitSent || p.userData?._mpOwnerId !== this.net.peerId) continue;
        const pos = p.position;
        if (!pos) continue;

        if (this.craze?.checkProjectileAgainstBarrels?.(pos, true)) {
          p.userData._mpHitSent = true;
          p.destroy?.();
          nativeProjectiles.splice(i, 1);
          continue;
        }

        let hitRt = null;
        const stepX = (p.velocity?.x || 0) * Math.max(dt, 0.016);
        const stepY = (p.velocity?.y || 0) * Math.max(dt, 0.016);
        const stepZ = (p.velocity?.z || 0) * Math.max(dt, 0.016);
        const ax = pos.x - stepX;
        const ay = pos.y - stepY;
        const az = pos.z - stepZ;
        const segLenSq = stepX * stepX + stepY * stepY + stepZ * stepZ;

        this.remoteTanks.forEach(rt => {
          if (hitRt || !rt.alive) return;
          if (this.craze?.isActive && this.craze.activeMode?.isTeamMode && rt.team === (this.net.localProfile.team || 1)) {
            return;
          }
          const cx = rt.root.position.x;
          const cy = rt.root.position.y + 0.65;
          const cz = rt.root.position.z;
          let t = 1;
          if (segLenSq > 1e-6) {
            t = ((cx - ax) * stepX + (cy - ay) * stepY + (cz - az) * stepZ) / segLenSq;
            t = Math.max(0, Math.min(1, t));
          }
          const qx = ax + stepX * t;
          const qy = ay + stepY * t;
          const qz = az + stepZ * t;
          if (Math.abs(qx - cx) < 1.35 && Math.abs(qz - cz) < 1.35 && Math.abs(qy - cy) < 1.25) {
            if (!this.collision || this.collision.hasLineOfSight(world, ax, ay, az, cx, cy, cz)) {
              hitRt = rt;
            }
          }
        });

        if (hitRt) {
          p.userData._mpHitSent = true;
          const baseDmg = this.craze?.isActive ? this.craze.getActiveShotDamage() : DEFAULT_SHOT_DAMAGE;
          const shotDist = p.userData._sniperShot ? 10 : getProjectileTravelDistance(p, pos);
          const effBase = p.userData._shotgunPellet
            ? (window.__wwt?.equipment?.getActiveShotDamageScale?.(baseDmg, true) ?? Math.round(baseDmg * 0.48))
            : baseDmg;
          const scaledDmg = computeBallisticDamage(effBase, shotDist);
          this._reportLocalHitOnRemote(hitRt, pos, scaledDmg, false);
          p.destroy?.();
          nativeProjectiles.splice(i, 1);
        }
      }
    }

    // 2. Step pooled remote tracer rounds with Rapier wall collision!
    if (!this.vfxPool) return;
    const tracers = this.vfxPool.activeTracers;
    const camPos = world.camera?.instance?.position;

    for (let i = tracers.length - 1; i >= 0; i--) {
      const pr = tracers[i];
      pr.life -= dt;
      const stepDist = pr.vel.length() * dt;
      const wallHit = (this.collision && stepDist > 0.01)
        ? this.collision.raycastStaticWorld(
            world,
            pr.pos.x, pr.pos.y, pr.pos.z,
            pr.vel.x / pr.vel.length(), pr.vel.y / pr.vel.length(), pr.vel.z / pr.vel.length(),
            stepDist
          )
        : null;

      if (wallHit) {
        this.vfxPool.spawnExplosion(world.scene, wallHit.point, '#ffae34', 0.85, 0.32);
        this.vfxPool.recycleTracerAt(i);
        continue;
      }

      pr.pos.addScaledVector(pr.vel, dt);
      pr.mesh.position.copy(pr.pos);

      const terrHit = world.terrain?.getHeightAt?.(pr.pos.x, pr.pos.z);
      if (terrHit && Number.isFinite(terrHit.y) && pr.pos.y <= terrHit.y + 0.08) {
        this.vfxPool.spawnExplosion(world.scene, pr.pos, '#ffae34', 0.85, 0.32);
        this.vfxPool.recycleTracerAt(i);
        continue;
      }

      let expired = pr.life <= 0 || pr.pos.y < 0;
      if (!expired && this.craze?.checkProjectileAgainstBarrels?.(pr.pos, false)) {
        expired = true;
      }
      if (!expired) {
        this.remoteTanks.forEach(rt => {
          if (expired || !rt.alive || rt.peerId === pr.ownerId) return;
          if (
            Math.abs(pr.pos.x - rt.root.position.x) < 1.15 &&
            Math.abs(pr.pos.z - rt.root.position.z) < 1.15 &&
            Math.abs(pr.pos.y - (rt.root.position.y + 0.65)) < 1.05
          ) {
            expired = true;
            this.vfxPool.spawnExplosion(world.scene, pr.pos, '#ffae34', 0.95);
          }
        });
      }

      if (expired) {
        this.vfxPool.recycleTracerAt(i);
      }
    }
  }

  _projectNameplates(world) {
    const cam = world.camera?.instance;
    if (!cam || !this._nameplateRoot) return;
    const w = this._viewW;
    const h = this._viewH;

    const visible = [];
    this.remoteTanks.forEach(rt => {
      if (!rt.npWrap) return;
      if (!rt.alive || this.bridge.isMenuOpen) {
        if (rt._lastShown) {
          rt.npWrap.style.display = 'none';
          rt._lastShown = false;
        }
        return;
      }

      this._tmpVecB.set(rt.root.position.x, rt.root.position.y + 1.95, rt.root.position.z);
      this._tmpVecB.project(cam);

      if (this._tmpVecB.z < -1 || this._tmpVecB.z > 1) {
        if (rt._lastShown) {
          rt.npWrap.style.display = 'none';
          rt._lastShown = false;
        }
        return;
      }

      const sx = Math.round((this._tmpVecB.x * 0.5 + 0.5) * w);
      const sy = Math.round((-this._tmpVecB.y * 0.5 + 0.5) * h);

      if (sx < -80 || sx > w + 80 || sy < -40 || sy > h + 40) {
        if (rt._lastShown) {
          rt.npWrap.style.display = 'none';
          rt._lastShown = false;
        }
        return;
      }

      visible.push({ rt, sx, sy, depth: this._tmpVecB.z });
    });

    visible.sort((a, b) => a.depth - b.depth);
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

      const rt = item.rt;
      if (!rt._lastShown) {
        rt.npWrap.style.display = 'flex';
        rt._lastShown = true;
      }
      if (sx !== rt._lastSx || sy !== rt._lastSy) {
        rt._lastSx = sx;
        rt._lastSy = sy;
        rt.npWrap.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -100%)`;
      }

      const pct = Math.max(0, Math.min(100, Math.round(rt.hp)));
      if (pct !== rt._lastPct && rt.hpFillEl) {
        rt._lastPct = pct;
        rt.hpFillEl.style.width = pct + '%';
        rt.hpFillEl.style.background = pct > 55 ? '#22c55e' : (pct > 25 ? '#fbbf24' : '#ef4444');
        if (rt.hpValEl) rt.hpValEl.textContent = String(Math.max(0, Math.round(rt.hp)));
      }
      if (rt.colorId !== rt._lastColorId && rt.dotEl) {
        rt._lastColorId = rt.colorId;
        const liv = getLiveryById(rt.colorId);
        rt.dotEl.style.background = liv.hex;
        rt.dotEl.style.boxShadow = `0 0 8px ${liv.hex}`;
      }
    }
  }

  _publishDebugMetrics() {
    window.__wwtMultiplayer = {
      active: this.isMultiplayer,
      role: this.net.role,
      roomCode: this.net.roomCode,
      peerId: this.net.peerId,
      transportMode: this.net.transportMode,
      hostMigrations: this.net.hostMigrations,
      modeType: this.net.modeConfig?.modeType || 'mp_classic_ffa',
      playerCount: this.net.roster.size,
      connectedPeers: Array.from(this.net.connections.values()).filter(c => c.connected).length,
      localHp: this._localHp,
      localAlive: this._localAlive,
      localColorId: this.net.localProfile.colorId,
      remoteCount: this.remoteTanks.size,
      remotes: Array.from(this.remoteTanks.values()).map(rt => ({
        peerId: rt.peerId,
        callsign: rt.callsign,
        colorId: rt.colorId,
        hp: rt.hp,
        alive: rt.alive,
        x: +rt.root.position.x.toFixed(2),
        y: +rt.root.position.y.toFixed(2),
        z: +rt.root.position.z.toFixed(2),
        npVisible: rt.npWrap?.style?.display !== 'none'
      }))
    };
  }
}
