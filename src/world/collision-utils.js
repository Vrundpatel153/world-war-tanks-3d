/**
 * Unified Collision, Static-World Wall Raycasting, AI Obstacle Avoidance, and Safe Spawn System.
 * Zero per-call allocations in hot loops so 12-tank multiplayer & AI waves run smoothly.
 */

export const WORLD_PLAY_HALF_EXTENT = 72.0;

export class CollisionSystem {
  constructor() {
    this._ray = null;
    this._rayOrigin = { x: 0, y: 0, z: 0 };
    this._rayDir = { x: 0, y: -1, z: 0 };
    this._staticFilterWithTerrain = null;
    this._staticFilterNoFloor = null;
  }

  /**
   * Zero-alloc Rapier raycast against static non-sensor architecture/walls/props (and terrain when includeTerrain=true).
   * Returns { toi, point: {x,y,z} } if blocked before `maxDist`, else null.
   */
  raycastStaticWorld(world, ax, ay, az, dx, dy, dz, maxDist, includeTerrain = true) {
    const pw = world?.physicsWorld;
    if (!pw?.isInit || !pw?.world || !pw?.sharedRay || maxDist <= 0.02) return null;

    this._rayOrigin.x = ax;
    this._rayOrigin.y = ay;
    this._rayOrigin.z = az;
    this._rayDir.x = dx;
    this._rayDir.y = dy;
    this._rayDir.z = dz;

    if (!this._ray) {
      const RayCtor = pw.sharedRay.constructor;
      this._ray = new RayCtor(this._rayOrigin, this._rayDir);
      this._staticFilterWithTerrain = col => {
        if (!col || col.isSensor()) return false;
        if (pw.robotCollider && col.handle === pw.robotCollider.handle) return false;
        const meta = pw.colliderMetadata?.get(col.handle);
        if (meta && meta.isEnemy) return false;
        return true;
      };
      this._staticFilterNoFloor = col => {
        if (!col || col.isSensor()) return false;
        if (pw.robotCollider && col.handle === pw.robotCollider.handle) return false;
        const meta = pw.colliderMetadata?.get(col.handle);
        if (meta && (meta.isFloor || meta.isEnemy)) return false;
        return true;
      };
    } else {
      this._ray.origin = this._rayOrigin;
      this._ray.dir = this._rayDir;
    }

    try {
      const filter = includeTerrain ? this._staticFilterWithTerrain : this._staticFilterNoFloor;
      const hit = pw.world.castRayAndGetNormal(
        this._ray,
        maxDist,
        true,
        undefined,
        undefined,
        pw.robotCollider || undefined,
        pw.robotRigidBody || undefined,
        filter
      );
      if (!hit || hit.timeOfImpact >= maxDist) return null;
      if (!includeTerrain && hit.timeOfImpact <= 0.05) return null;
      const toi = Math.max(0, hit.timeOfImpact);
      return {
        toi,
        point: { x: ax + dx * toi, y: ay + dy * toi, z: az + dz * toi }
      };
    } catch {
      return null;
    }
  }

  /**
   * Checks whether clear line-of-sight exists between two world points (blocks both static walls and terrain hills).
   */
  hasLineOfSight(world, x1, y1, z1, x2, y2, z2) {
    const vx = x2 - x1;
    const vy = y2 - y1;
    const vz = z2 - z1;
    const dist = Math.hypot(vx, vy, vz);
    if (dist < 0.2) return true;

    const terr = world?.terrain;
    if (terr && typeof terr.getHeightAt === 'function') {
      const steps = Math.max(6, Math.min(20, Math.ceil(dist / 2.2)));
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const sx = x1 + vx * t;
        const sy = y1 + vy * t;
        const sz = z1 + vz * t;
        const th = terr.getHeightAt(sx, sz);
        if (th && Number.isFinite(th.y) && th.y > sy + 0.08) {
          return false;
        }
      }
    }

    const hit = this.raycastStaticWorld(
      world,
      x1, y1, z1,
      vx / dist, vy / dist, vz / dist,
      Math.max(0.1, dist - 0.75),
      true
    );
    return !hit;
  }

  /**
   * Solid Tank-to-Tank & Tank-to-AI separation + velocity response on player rigidBody.
   * Stops tanks from ghosting through each other while sliding cleanly along contact normals.
   */
  resolvePlayerTankCollisions(rb, entities, { playerRadius = 1.08, onCollide = null } = {}) {
    if (!rb || !Array.isArray(entities) || entities.length === 0) return false;

    const pos = rb.translation();
    const lin = rb.linvel();
    let px = pos.x;
    let py = pos.y;
    let pz = pos.z;
    let vx = lin.x;
    let vz = lin.z;
    let collided = false;
    let maxImpact = 0;

    for (let i = 0; i < entities.length; i++) {
      const ent = entities[i];
      if (!ent || !ent.alive) continue;
      const ex = ent.x;
      const ey = ent.y;
      const ez = ent.z;
      if (Math.abs(py - ey) > 1.85) continue;

      const er = ent.radius || 1.08;
      const minSep = playerRadius + er;
      let dx = px - ex;
      let dz = pz - ez;
      let distSq = dx * dx + dz * dz;

      if (distSq >= minSep * minSep) continue;

      let dist = Math.sqrt(distSq);
      if (dist < 1e-4) {
        dx = 1;
        dz = 0;
        dist = 1e-4;
      }
      const nx = dx / dist;
      const nz = dz / dist;
      const overlap = minSep - dist;

      // Push player clear of overlap (partial split for two moving tanks, full push if static)
      px += nx * overlap * 0.92;
      pz += nz * overlap * 0.92;

      const relVx = vx - (ent.vx || 0);
      const relVz = vz - (ent.vz || 0);
      const vn = relVx * nx + relVz * nz;
      if (vn < 0) {
        maxImpact = Math.max(maxImpact, -vn);
        // Elastic damped metallic bump + tangential slide preservation
        const restitution = 0.22;
        vx -= (1 + restitution) * vn * nx * 0.85;
        vz -= (1 + restitution) * vn * nz * 0.85;
      }
      collided = true;
    }

    if (collided) {
      rb.setTranslation({ x: px, y: py, z: pz }, true);
      rb.setLinvel({ x: vx, y: lin.y, z: vz }, true);
      if (typeof onCollide === 'function' && maxImpact > 1.2) {
        onCollide(maxImpact);
      }
    }
    return collided;
  }

  /**
   * Soft boundary containment preventing any tank from falling off the outer map edge.
   */
  enforceWorldBoundary(rb, limit = WORLD_PLAY_HALF_EXTENT) {
    if (!rb) return false;
    const pos = rb.translation();
    const lin = rb.linvel();
    let clamped = false;
    let x = pos.x;
    let z = pos.z;
    let vx = lin.x;
    let vz = lin.z;

    if (x > limit) { x = limit; if (vx > 0) vx = -vx * 0.15; clamped = true; }
    else if (x < -limit) { x = -limit; if (vx < 0) vx = -vx * 0.15; clamped = true; }

    if (z > limit) { z = limit; if (vz > 0) vz = -vz * 0.15; clamped = true; }
    else if (z < -limit) { z = -limit; if (vz < 0) vz = -vz * 0.15; clamped = true; }

    // Rescue tank back onto surface if it ever fell underneath terrain floor
    if (pos.y < -3.0) {
      rb.setTranslation({ x: -10.5, y: 3.4, z: -12.3 }, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      return true;
    }

    if (clamped) {
      rb.setTranslation({ x, y: pos.y, z }, true);
      rb.setLinvel({ x: vx, y: lin.y, z: vz }, true);
    }
    return clamped;
  }

  /**
   * Obstacle + peer-tank avoidance steering vector for AI bots.
   */
  computeAiSteeringAdjustment(world, botX, botY, botZ, botYaw, peerBots, playerPos) {
    let avoidYawBias = 0;

    // 1. Raycast forward whiskers against static compound walls & props
    const fwdX = Math.cos(botYaw);
    const fwdZ = -Math.sin(botYaw);
    const frontHit = this.raycastStaticWorld(world, botX, botY + 0.72, botZ, fwdX, 0, fwdZ, 5.2, false);
    if (frontHit) {
      // Probe left & right whiskers at +-35 degrees
      const lYaw = botYaw + 0.62;
      const rYaw = botYaw - 0.62;
      const lHit = this.raycastStaticWorld(world, botX, botY + 0.72, botZ, Math.cos(lYaw), 0, -Math.sin(lYaw), 6.2, false);
      const rHit = this.raycastStaticWorld(world, botX, botY + 0.72, botZ, Math.cos(rYaw), 0, -Math.sin(rYaw), 6.2, false);
      const lDist = lHit ? lHit.toi : 6.5;
      const rDist = rHit ? rHit.toi : 6.5;
      avoidYawBias += (lDist >= rDist ? 1.85 : -1.85);
    }

    // 2. Pairwise separation from other AI bots & player so tanks never stack
    let sepX = 0;
    let sepZ = 0;
    for (let i = 0; i < peerBots.length; i++) {
      const other = peerBots[i];
      if (!other || !other.alive) continue;
      const ox = other.root ? other.root.position.x : other.x;
      const oz = other.root ? other.root.position.z : other.z;
      const dx = botX - ox;
      const dz = botZ - oz;
      const d = Math.hypot(dx, dz);
      if (d > 0.01 && d < 3.4) {
        const push = (3.4 - d) / 3.4;
        sepX += (dx / d) * push;
        sepZ += (dz / d) * push;
      }
    }
    if (playerPos) {
      const dx = botX - playerPos.x;
      const dz = botZ - playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.01 && d < 2.8) {
        const push = (2.8 - d) / 2.8;
        sepX += (dx / d) * push * 1.4;
        sepZ += (dz / d) * push * 1.4;
      }
    }

    return { avoidYawBias, sepX, sepZ, blockedAhead: Boolean(frontHit && frontHit.toi < 2.8) };
  }

  /**
   * Picks the spawn slot farthest from any occupied positions so respawns never telefrag.
   */
  pickSafeSpawnSlot(slots, occupiedList = [], preferredIndex = -1) {
    if (!Array.isArray(slots) || slots.length === 0) return { x: -12, z: -12.37, yaw: 0 };
    if (preferredIndex >= 0 && preferredIndex < slots.length && occupiedList.length === 0) {
      return slots[preferredIndex];
    }

    let bestSlot = slots[0];
    let bestScore = -Infinity;
    for (let i = 0; i < slots.length; i++) {
      const sl = slots[i];
      let minDist = 999;
      for (let j = 0; j < occupiedList.length; j++) {
        const o = occupiedList[j];
        if (!o) continue;
        const d = Math.hypot(sl.x - o.x, sl.z - o.z);
        if (d < minDist) minDist = d;
      }
      // Slight tie-breaker toward preferred slot or variety
      const jitter = preferredIndex === i ? 0.8 : Math.random() * 0.4;
      const score = minDist + jitter;
      if (score > bestScore) {
        bestScore = score;
        bestSlot = sl;
      }
    }
    return bestSlot;
  }
}
