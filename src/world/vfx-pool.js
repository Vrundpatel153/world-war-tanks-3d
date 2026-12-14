import {
  cn as Vector3,
  Et as Group,
  ft as CanvasTexture,
  gt as CylinderGeometry,
  ht as Color,
  Lt as Mesh,
  Rt as MeshBasicMaterial,
  tn as SphereGeometry,
  Wt as PlaneGeometry
} from '../../assets/C2vT0KxV.js';

function createRadialFireTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(255, 255, 240, 1.0)');
  g.addColorStop(0.22, 'rgba(255, 215, 90, 0.95)');
  g.addColorStop(0.52, 'rgba(255, 110, 24, 0.62)');
  g.addColorStop(0.80, 'rgba(180, 38, 12, 0.20)');
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function createSoftSmokeTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const lobes = [
    [64, 64, 48, 0.85],
    [48, 56, 32, 0.55],
    [80, 58, 30, 0.55],
    [60, 80, 34, 0.5]
  ];
  for (const [x, y, r, alpha] of lobes) {
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0.0, `rgba(255, 255, 255, ${alpha})`);
    g.addColorStop(0.55, `rgba(225, 232, 240, ${alpha * 0.45})`);
    g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function createTracerTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 64, 2, 32, 64, 56);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.35, 'rgba(255, 255, 255, 0.85)');
  g.addColorStop(0.75, 'rgba(255, 220, 140, 0.28)');
  g.addColorStop(1.0, 'rgba(255, 200, 100, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 128);
  const tex = new CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Zero-GC Pre-Allocated VFX Object Pool with procedural radial sprite textures
 * (zero flat untextured square quads anywhere in 3D space).
 */
export class PooledVfxManager {
  constructor() {
    this._scene = null;
    this._initialized = false;

    this._tracerPool = [];
    this._activeTracers = [];

    this._explosionPool = [];
    this._activeExplosions = [];

    this._dustPool = [];
    this._activeDust = [];

    this._muzzleFlashAge = 0;

    this._fireTex = null;
    this._smokeTex = null;
    this._tracerTex = null;

    this._sharedTracerGeom = null;
    this._sharedExplosionGeom = null;
    this._sharedDustGeom = null;

    this._upVec = new Vector3(0, 1, 0);
    this._tmpDir = new Vector3();
    this._dustAccumMs = 0;
    this._smokeAccumMap = new Map();
  }

  ensureScene(scene) {
    if (!scene) return false;
    if (this._initialized && this._scene === scene) return true;
    this._scene = scene;
    this._initialized = true;

    this._fireTex ||= createRadialFireTexture();
    this._smokeTex ||= createSoftSmokeTexture();
    this._tracerTex ||= createTracerTexture();

    this._sharedTracerGeom ||= new PlaneGeometry(0.72, 3.1);
    this._sharedTracerCoreGeom ||= new SphereGeometry(0.28, 10, 8);
    this._sharedTracerNoseGeom ||= new CylinderGeometry(0.07, 0.25, 1.15, 10);
    this._sharedExplosionGeom ||= new PlaneGeometry(1.5, 1.5);
    this._sharedDustGeom ||= new PlaneGeometry(0.75, 0.75);

    if (this._tracerPool.length === 0) {
      for (let i = 0; i < 64; i++) {
        const mat = new MeshBasicMaterial({
          map: this._tracerTex,
          color: new Color('#ff6b2b'),
          transparent: true,
          opacity: 0.94,
          blending: 1, // Normal blending keeps vibrant livery colors unmistakable in bright daylight
          side: 2,
          depthWrite: false
        });
        const coreMat = new MeshBasicMaterial({
          color: new Color('#fff7d6'),
          transparent: false
        });
        const mesh = new Group();
        const planeA = new Mesh(this._sharedTracerGeom, mat);
        const planeB = new Mesh(this._sharedTracerGeom, mat);
        planeB.rotation.y = Math.PI * 0.5;
        const core = new Mesh(this._sharedTracerCoreGeom, coreMat);
        core.position.y = 0.62;
        const nose = new Mesh(this._sharedTracerNoseGeom, coreMat);
        nose.position.y = 1.05;
        mesh.add(planeA, planeB, core, nose);
        mesh.visible = false;
        mesh.frustumCulled = false;
        scene.add(mesh);
        this._tracerPool.push({
          mesh,
          mat,
          coreMat,
          pos: new Vector3(),
          vel: new Vector3(),
          ownerId: '',
          team: null,
          life: 0,
          active: false
        });
      }
    }

    if (this._explosionPool.length === 0) {
      for (let i = 0; i < 48; i++) {
        const mat = new MeshBasicMaterial({
          map: this._fireTex,
          color: new Color('#ffffff'),
          transparent: true,
          opacity: 1.0,
          blending: 2, // Additive glowing spherical fireball
          side: 2,
          depthWrite: false
        });
        const mesh = new Mesh(this._sharedExplosionGeom, mat);
        mesh.visible = false;
        mesh.frustumCulled = false;
        scene.add(mesh);
        this._explosionPool.push({
          mesh,
          mat,
          age: 0,
          maxAge: 0.38,
          baseScale: 1.4,
          active: false
        });
      }
    }

    if (this._dustPool.length === 0) {
      for (let i = 0; i < 64; i++) {
        const mat = new MeshBasicMaterial({
          map: this._smokeTex,
          color: new Color('#9ca3af'),
          transparent: true,
          opacity: 0.55,
          side: 2,
          depthWrite: false
        });
        const mesh = new Mesh(this._sharedDustGeom, mat);
        mesh.visible = false;
        mesh.frustumCulled = false;
        scene.add(mesh);
        this._dustPool.push({
          mesh,
          mat,
          pos: new Vector3(),
          vel: new Vector3(),
          age: 0,
          maxAge: 0.55,
          baseScale: 0.9,
          active: false
        });
      }
    }

    return true;
  }

  pulseMuzzleLight(_pos, _intensity = 5.5) {
    // Intentionally light-free: toggling PointLight.visible in Three.js WebGPU/TSL triggers ~5s full-scene shader recompile.
    // BulletSystem's pooled additive muzzleFlash handles illumination at zero GPU compile cost.
  }

  spawnTracer(scene, origin, dir, { ownerId = '', team = null, colorHex = '#fbbf24', speed = 64, life = 1.8, scale = 1.0 } = {}) {
    if (!this.ensureScene(scene)) return null;
    let slot = this._tracerPool.pop();
    if (!slot) {
      slot = this._activeTracers.shift();
      if (!slot) return null;
    }

    this._tmpDir.copy(dir).normalize();
    slot.pos.copy(origin);
    slot.vel.copy(this._tmpDir).multiplyScalar(speed);
    slot.ownerId = ownerId;
    slot.team = team;
    slot.life = life;
    slot.active = true;
    slot.mat.color.set(colorHex || '#ff6b2b');
    if (slot.coreMat) slot.coreMat.color.set('#fffbeb');
    slot.mesh.scale.setScalar(Math.max(0.7, Math.min(2.0, Number(scale) || 1.0)));
    slot.mesh.position.copy(origin);
    slot.mesh.quaternion.setFromUnitVectors(this._upVec, this._tmpDir);
    slot.mesh.visible = true;

    this._activeTracers.push(slot);
    return slot;
  }

  spawnExplosion(scene, pos, colorHex = '#ff9d42', scale = 1.35, maxAge = 0.36) {
    if (!this.ensureScene(scene) || !pos) return null;
    const clampedScale = Math.min(2.1, Math.max(0.65, scale * 0.85));

    // Spawn 1 soft central glowing fireball + 2 swirling smoke plumes (no sharp square polygon ever)
    let slot = this._explosionPool.pop() || this._activeExplosions.shift();
    if (slot) {
      slot.age = 0;
      slot.maxAge = maxAge;
      slot.baseScale = clampedScale;
      slot.active = true;
      slot.mat.color.set('#ffffff');
      slot.mat.opacity = 1.0;
      slot.mesh.position.set(pos.x, (pos.y || 0) + 0.42, pos.z);
      slot.mesh.scale.setScalar(clampedScale * 0.45);
      slot.mesh.visible = true;
      this._activeExplosions.push(slot);
    }

    // Companion dark-orange billowing smoke puffs
    const smokeCount = clampedScale > 1.4 ? 3 : 1;
    for (let k = 0; k < smokeCount; k++) {
      this.spawnDust(
        scene,
        {
          x: pos.x + (Math.random() - 0.5) * 0.55,
          y: (pos.y || 0) + 0.35 + k * 0.15,
          z: pos.z + (Math.random() - 0.5) * 0.55
        },
        (Math.random() - 0.5) * 1.6,
        1.5 + Math.random() * 1.1,
        (Math.random() - 0.5) * 1.6,
        false,
        clampedScale * 1.15,
        '#4b5563'
      );
    }
    return slot;
  }

  spawnDust(scene, pos, velX = 0, velY = 0.9, velZ = 0, isGrass = false, scale = 0.95, tintOverride = null) {
    if (!this.ensureScene(scene) || !pos) return null;
    let slot = this._dustPool.pop() || this._activeDust.shift();
    if (!slot) return null;

    slot.age = 0;
    slot.maxAge = 0.5 + Math.random() * 0.25;
    slot.baseScale = scale;
    slot.active = true;
    slot.pos.set(pos.x, pos.y + 0.16, pos.z);
    slot.vel.set(velX, velY, velZ);
    slot.mat.color.set(tintOverride || (isGrass ? '#84a955' : '#cbd5e1'));
    slot.mat.opacity = tintOverride ? 0.62 : (isGrass ? 0.48 : 0.38);
    slot.mesh.position.copy(slot.pos);
    slot.mesh.scale.setScalar(scale * 0.7);
    slot.mesh.visible = true;

    this._activeDust.push(slot);
    return slot;
  }

  emitTreadDustForTank(scene, pos, dirX, dirZ, speed, isGrass, isBoosting, nowMs) {
    if (Math.abs(speed) < 2.2) return;
    const interval = isBoosting ? 46 : 90;
    if (nowMs - this._dustAccumMs < interval) return;
    this._dustAccumMs = nowMs;

    const rx = -dirZ;
    const rz = dirX;
    const sideSign = Math.random() < 0.5 ? -1 : 1;
    const backOffset = speed >= 0 ? -0.78 : 0.78;
    const spawnPos = {
      x: pos.x + dirX * backOffset + rx * 0.54 * sideSign,
      y: pos.y,
      z: pos.z + dirZ * backOffset + rz * 0.54 * sideSign
    };
    this.spawnDust(
      scene,
      spawnPos,
      -dirX * speed * 0.18 + (Math.random() - 0.5) * 0.55,
      0.8 + Math.random() * 0.6,
      -dirZ * speed * 0.18 + (Math.random() - 0.5) * 0.55,
      isGrass,
      isBoosting ? 1.05 : 0.75
    );
  }

  emitDamageSmokeForTank(scene, pos, nowMs, tagKey = 'player') {
    if (!scene || !pos) return;
    const prev = this._smokeAccumMap.get(tagKey) || 0;
    if (nowMs - prev < 180) return;
    this._smokeAccumMap.set(tagKey, nowMs);

    this.spawnDust(
      scene,
      {
        x: pos.x + (Math.random() - 0.5) * 0.45,
        y: pos.y + 0.85,
        z: pos.z + (Math.random() - 0.5) * 0.45
      },
      (Math.random() - 0.5) * 0.35,
      1.35 + Math.random() * 0.5,
      (Math.random() - 0.5) * 0.35,
      false,
      1.2,
      '#374151'
    );
  }

  get activeTracers() {
    return this._activeTracers;
  }

  recycleTracerAt(index) {
    const tr = this._activeTracers[index];
    if (!tr) return;
    tr.active = false;
    tr.mesh.visible = false;
    this._activeTracers.splice(index, 1);
    this._tracerPool.push(tr);
  }

  clearAll() {
    while (this._activeTracers.length > 0) {
      const tr = this._activeTracers.pop();
      tr.active = false;
      tr.mesh.visible = false;
      this._tracerPool.push(tr);
    }
    while (this._activeExplosions.length > 0) {
      const ex = this._activeExplosions.pop();
      ex.active = false;
      ex.mesh.visible = false;
      this._explosionPool.push(ex);
    }
    while (this._activeDust.length > 0) {
      const du = this._activeDust.pop();
      du.active = false;
      du.mesh.visible = false;
      this._dustPool.push(du);
    }
  }

  stepEffects(dt, camPos) {

    for (let i = this._activeExplosions.length - 1; i >= 0; i--) {
      const ex = this._activeExplosions[i];
      ex.age += dt;
      const t = Math.min(1, ex.age / ex.maxAge);
      const scale = ex.baseScale * (0.45 + Math.sin(t * Math.PI * 0.7) * 0.95);
      ex.mesh.scale.set(scale, scale, 1);
      ex.mat.opacity = Math.max(0, 1 - t * t);
      if (camPos) ex.mesh.lookAt(camPos);
      if (ex.age >= ex.maxAge) {
        ex.active = false;
        ex.mesh.visible = false;
        this._activeExplosions.splice(i, 1);
        this._explosionPool.push(ex);
      }
    }

    for (let i = this._activeDust.length - 1; i >= 0; i--) {
      const d = this._activeDust[i];
      d.age += dt;
      const t = Math.min(1, d.age / d.maxAge);
      d.pos.addScaledVector(d.vel, dt);
      d.mesh.position.copy(d.pos);
      const s = d.baseScale * (0.7 + t * 1.15);
      d.mesh.scale.set(s, s, 1);
      d.mat.opacity = Math.max(0, 0.5 * (1 - t));
      if (camPos) d.mesh.lookAt(camPos);
      if (d.age >= d.maxAge) {
        d.active = false;
        d.mesh.visible = false;
        this._activeDust.splice(i, 1);
        this._dustPool.push(d);
      }
    }
  }
}
