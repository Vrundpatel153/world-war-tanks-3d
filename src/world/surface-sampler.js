import { cn as Vector3, Kt as Quaternion } from '../../assets/C2vT0KxV.js';

/**
 * Spatial-grid triangle collider for non-physics static road/curb/plaza meshes (e.g. `Area` in zone.glb).
 * Converts large environment meshes into O(1) 2D cell lookups (~1-4 triangles per ray) on first build.
 */
export class AreaSurfaceIndex {
  constructor(cellSize = 2.5) {
    this.cellSize = cellSize;
    this.cells = new Map();
    this.triangles = [];
    this.isBuilt = false;
    this._minX = Infinity;
    this._maxX = -Infinity;
    this._minZ = Infinity;
    this._maxZ = -Infinity;
  }

  buildFromScene(scene) {
    if (!scene || this.isBuilt) return this.isBuilt;

    const targetMeshes = [];
    scene.traverse(obj => {
      if (!obj || !obj.isMesh || !obj.geometry) return;
      const name = (obj.name || '').toLowerCase();
      if (name === 'area' || name.includes('road') || name.includes('floor') || name.includes('sidewalk')) {
        if (!name.includes('batch') && !name.includes('stroke')) {
          targetMeshes.push(obj);
        }
      }
    });

    if (targetMeshes.length === 0) return false;

    const a = new Vector3();
    const b = new Vector3();
    const c = new Vector3();
    const e1 = new Vector3();
    const e2 = new Vector3();
    const norm = new Vector3();

    for (const mesh of targetMeshes) {
      mesh.updateWorldMatrix(true, false);
      const geom = mesh.geometry;
      const posAttr = geom.attributes?.position;
      if (!posAttr) continue;

      const idxAttr = geom.index;
      const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
      const mw = mesh.matrixWorld;

      for (let t = 0; t < triCount; t++) {
        const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
        const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;

        a.fromBufferAttribute(posAttr, i0).applyMatrix4(mw);
        b.fromBufferAttribute(posAttr, i1).applyMatrix4(mw);
        c.fromBufferAttribute(posAttr, i2).applyMatrix4(mw);

        e1.subVectors(b, a);
        e2.subVectors(c, a);
        norm.crossVectors(e1, e2);
        const len = norm.length();
        if (len < 1e-6) continue;
        norm.divideScalar(len);
        if (norm.y < 0) norm.negate();

        // Keep drivable/walkable ground, road, curb, and ramp faces (skip steep vertical walls)
        if (norm.y < 0.35) continue;

        const minX = Math.min(a.x, b.x, c.x);
        const maxX = Math.max(a.x, b.x, c.x);
        const minZ = Math.min(a.z, b.z, c.z);
        const maxZ = Math.max(a.z, b.z, c.z);

        const triIdx = this.triangles.length;
        this.triangles.push({
          ax: a.x, ay: a.y, az: a.z,
          bx: b.x, by: b.y, bz: b.z,
          cx: c.x, cy: c.y, cz: c.z,
          nx: norm.x, ny: norm.y, nz: norm.z,
          minY: Math.min(a.y, b.y, c.y),
          maxY: Math.max(a.y, b.y, c.y)
        });

        this._minX = Math.min(this._minX, minX);
        this._maxX = Math.max(this._maxX, maxX);
        this._minZ = Math.min(this._minZ, minZ);
        this._maxZ = Math.max(this._maxZ, maxZ);

        const cx0 = Math.floor(minX / this.cellSize);
        const cx1 = Math.floor(maxX / this.cellSize);
        const cz0 = Math.floor(minZ / this.cellSize);
        const cz1 = Math.floor(maxZ / this.cellSize);

        for (let gx = cx0; gx <= cx1; gx++) {
          for (let gz = cz0; gz <= cz1; gz++) {
            const key = `${gx},${gz}`;
            let bucket = this.cells.get(key);
            if (!bucket) {
              bucket = [];
              this.cells.set(key, bucket);
            }
            bucket.push(triIdx);
          }
        }
      }
    }

    this.isBuilt = this.triangles.length > 0;
    return this.isBuilt;
  }

  /**
   * Sample highest walkable surface <= refY + maxSnapUp at (x, z).
   */
  sampleAt(x, z, refY, maxSnapUp = 0.6, maxDrop = 4.0) {
    if (!this.isBuilt) return null;
    if (x < this._minX || x > this._maxX || z < this._minZ || z > this._maxZ) return null;

    const gx = Math.floor(x / this.cellSize);
    const gz = Math.floor(z / this.cellSize);
    const bucket = this.cells.get(`${gx},${gz}`);
    if (!bucket || bucket.length === 0) return null;

    const maxAllowedY = refY + maxSnapUp;
    const minAllowedY = refY - maxDrop;

    let bestY = -Infinity;
    let bestTri = null;

    for (let i = 0; i < bucket.length; i++) {
      const t = this.triangles[bucket[i]];
      if (t.minY > maxAllowedY || t.maxY < minAllowedY) continue;

      const v0x = t.cx - t.ax;
      const v0z = t.cz - t.az;
      const v1x = t.bx - t.ax;
      const v1z = t.bz - t.az;
      const v2x = x - t.ax;
      const v2z = z - t.az;

      const dot00 = v0x * v0x + v0z * v0z;
      const dot01 = v0x * v1x + v0z * v1z;
      const dot02 = v0x * v2x + v0z * v2z;
      const dot11 = v1x * v1x + v1z * v1z;
      const dot12 = v1x * v2x + v1z * v2z;

      const denom = dot00 * dot11 - dot01 * dot01;
      if (Math.abs(denom) < 1e-10) continue;

      const invDenom = 1 / denom;
      const u = (dot11 * dot02 - dot01 * dot12) * invDenom;
      const v = (dot00 * dot12 - dot01 * dot02) * invDenom;

      const eps = -1e-4;
      if (u < eps || v < eps || u + v > 1 + 1e-4) continue;

      const y = t.ay + u * (t.cy - t.ay) + v * (t.by - t.ay);
      if (y > maxAllowedY || y < minAllowedY) continue;

      if (y > bestY) {
        bestY = y;
        bestTri = t;
      }
    }

    if (!bestTri) return null;
    return {
      y: bestY,
      normal: new Vector3(bestTri.nx, bestTri.ny, bestTri.nz),
      source: 'area-mesh'
    };
  }
}

/**
 * Multi-point 5+ node track contact grounding solver.
 * Combines Rapier colliders, Terrain heightfield, and Area road/curb meshes so caterpillar
 * treads ride flush on top of roads, raised curbs, sidewalks, and slopes with zero clipping.
 */
export class TrackSurfaceSolver {
  constructor() {
    this.areaIndex = new AreaSurfaceIndex(2.5);
    this._tempUp = new Vector3(0, 1, 0);
    this._tempForward = new Vector3(1, 0, 0);
    this._tempNormal = new Vector3(0, 1, 0);
    this._tempQuat = new Quaternion();
    // Tread pad offset keeps bottom track link lugs tangent to top road/curb skin
    this.trackPadClearance = 0.018;
    this.trackHalfLength = 0.68;
    this.trackHalfWidth = 0.56;
    this._smoothedSupportY = null;
    this._lastSolveMs = 0;
    this.lastMetrics = {
      centerY: 0,
      supportY: 0,
      areaY: null,
      maxCornerY: 0,
      curbLift: 0,
      pitchSlope: 0,
      rollSlope: 0
    };
  }

  resetSmoothing() {
    this._smoothedSupportY = null;
    this._lastSolveMs = 0;
  }

  /**
   * Fast O(1) ground/road/terrain probe for footprint corners to avoid 60+ Rapier raycasts/tick.
   */
  sampleFastCornerPoint(robot, x, z, currentY, maxSnapUp = 0.6, fallbackCenter = null) {
    let bestY = -Infinity;
    let bestNorm = null;
    let bestSrc = null;

    if (this.ensureAreaIndex(robot)) {
      const area = this.areaIndex.sampleAt(x, z, currentY, maxSnapUp, 4.0);
      if (area && Number.isFinite(area.y)) {
        bestY = area.y;
        bestNorm = area.normal;
        bestSrc = 'area';
      }
    }

    const terr = robot?.terrain;
    if (terr && typeof terr.getHeightAt === 'function') {
      const th = terr.getHeightAt(x, z, null);
      if (th && Number.isFinite(th.y) && th.y <= currentY + maxSnapUp && th.y > bestY) {
        bestY = th.y;
        bestNorm = th.normal || this._tempUp;
        bestSrc = 'terrain';
      }
    }

    if (Number.isFinite(bestY) && bestY > -Infinity) {
      return {
        y: bestY,
        normal: bestNorm || this._tempUp,
        source: bestSrc,
        supportType: 'floor',
        collider: null,
        isDynamic: false
      };
    }
    return fallbackCenter;
  }

  ensureAreaIndex(robot) {
    if (this.areaIndex.isBuilt) return true;
    const scene = robot?.scene || robot?.world?.scene;
    if (!scene) return false;
    return this.areaIndex.buildFromScene(scene);
  }

  sampleCompositePoint(robot, x, z, currentY, opts = {}) {
    const base = robot.sampleSupportSurface(x, z, currentY, { ...opts, updateSlopeState: opts.updateSlopeState === true });
    const maxSnapUp = Number.isFinite(opts.maxSnapUp) ? opts.maxSnapUp : (robot.maxSurfaceSnapUp ?? 0.6);
    const maxTerrainSnap = Number.isFinite(opts.maxTerrainSnapUp) ? opts.maxTerrainSnapUp : Math.max(maxSnapUp, 3.45);

    let area = null;
    if (this.ensureAreaIndex(robot)) {
      area = this.areaIndex.sampleAt(x, z, currentY, maxTerrainSnap, 4.0);
    }

    let terrSample = null;
    const terr = robot?.terrain;
    if (terr && typeof terr.getHeightAt === 'function') {
      const th = terr.getHeightAt(x, z, null);
      if (th && Number.isFinite(th.y) && th.y <= currentY + maxTerrainSnap) {
        terrSample = {
          y: th.y,
          normal: th.normal || this._tempUp,
          source: 'terrain',
          supportType: 'floor',
          collider: null,
          isDynamic: false
        };
      }
    }

    let best = base;
    if (terrSample && (!best || best.y < terrSample.y - 0.008)) {
      best = terrSample;
    }
    if (area && (!best || best.y < area.y - 0.008)) {
      best = {
        y: area.y,
        normal: area.normal,
        source: 'area',
        supportType: best?.supportType === 'object' ? 'object' : 'floor',
        collider: best?.collider || null,
        isDynamic: false
      };
    }
    return best;
  }

  /**
   * Always-active 5-corner + mid-track footprint solver for genuine terrain & curb climbing.
   */
  solveSupport(robot, rootPos, currentY, opts = {}) {
    const maxTerrainSnapUp = 3.45;
    const center = this.sampleCompositePoint(robot, rootPos.x, rootPos.z, currentY, {
      ...opts,
      maxTerrainSnapUp,
      updateSlopeState: opts.updateSlopeState !== false
    });
    if (!center) return null;

    const fwd = robot.getForwardDirection ? robot.getForwardDirection() : this._tempForward.set(1, 0, 0);
    const fx = fwd.x;
    const fz = fwd.z;
    const rx = -fz;
    const rz = fx;

    const halfL = this.trackHalfLength;
    const halfW = this.trackHalfWidth;
    const maxCornerJump = 3.45;
    const centerY = center.y;
    const centerNormal = center.normal || this._tempUp;
    const useFullPhysics = Boolean(robot.isClimbing || robot.isObjectSupportActive || center.supportType === 'object' || centerY > 0.12);

    const probeCorner = (px, pz) => {
      const s = useFullPhysics
        ? this.sampleCompositePoint(robot, px, pz, currentY, { ...opts, maxTerrainSnapUp, updateSlopeState: false })
        : this.sampleFastCornerPoint(robot, px, pz, currentY, maxCornerJump, center);
      if (!s || (s.y - centerY) > maxCornerJump || (centerY - s.y) > maxCornerJump) {
        return { y: centerY, normal: centerNormal, source: 'fallback', supportType: center.supportType };
      }
      return s;
    };

    const dxF = fx * halfL;
    const dzF = fz * halfL;
    const dxR = rx * halfW;
    const dzR = rz * halfW;

    const fl = probeCorner(rootPos.x + dxF - dxR, rootPos.z + dzF - dzR);
    const fr = probeCorner(rootPos.x + dxF + dxR, rootPos.z + dzF + dzR);
    const rl = probeCorner(rootPos.x - dxF - dxR, rootPos.z - dzF - dzR);
    const rr = probeCorner(rootPos.x - dxF + dxR, rootPos.z - dzF + dzR);
    const ml = probeCorner(rootPos.x - dxR, rootPos.z - dzR);
    const mr = probeCorner(rootPos.x + dxR, rootPos.z + dzR);

    const effLeft = (fl.y + rl.y + ml.y) / 3;
    const effRight = (fr.y + rr.y + mr.y) / 3;
    const effFront = (fl.y + fr.y) * 0.5;
    const effRear = (rl.y + rr.y) * 0.5;

    const pitchSlope = Math.max(-0.55, Math.min(0.55, (effFront - effRear) / (2 * halfL)));
    const rollSlope = Math.max(-0.38, Math.min(0.38, (effRight - effLeft) / (2 * halfW)));

    const body = robot.model?.object3D?.rigidBody;
    if (body) {
      const rot = body.rotation();
      this._tempQuat.set(rot.x, rot.y, rot.z, rot.w);
    } else {
      this._tempQuat.copy(robot.model.object3D.quaternion);
    }

    this._tempNormal.set(-pitchSlope, 1, -rollSlope).normalize().applyQuaternion(this._tempQuat).normalize();
    if (this._tempNormal.y < 0.2) {
      this._tempNormal.copy(centerNormal);
    }

    const anyObject =
      center.supportType === 'object' ||
      fl.supportType === 'object' ||
      fr.supportType === 'object' ||
      rl.supportType === 'object' ||
      rr.supportType === 'object';

    // Fit hull plane to track footprint and reject isolated single-corner prop spikes
    const avgPlaneY = centerY * 0.42 + effLeft * 0.29 + effRight * 0.29;
    const nodes = [
      { y: fl.y, lf: halfL, lr: -halfW },
      { y: fr.y, lf: halfL, lr: halfW },
      { y: rl.y, lf: -halfL, lr: -halfW },
      { y: rr.y, lf: -halfL, lr: halfW },
      { y: ml.y, lf: 0, lr: -halfW },
      { y: mr.y, lf: 0, lr: halfW },
      { y: centerY, lf: 0, lr: 0 }
    ];

    let curbLift = 0;
    for (let i = 0; i < nodes.length; i++) {
      const pt = nodes[i];
      const expectedAtPt = avgPlaneY + pt.lf * pitchSlope + pt.lr * rollSlope;
      const deficit = pt.y - expectedAtPt;
      if (deficit > curbLift && deficit <= maxCornerJump) {
        curbLift = deficit;
      }
    }

    let rawSupportY = avgPlaneY + Math.min(curbLift, 0.14) * 0.55 + this.trackPadClearance;
    // Never sink below ground directly under tank center; lift front hull onto steep sand slopes cleanly
    if (!anyObject) {
      rawSupportY = Math.max(rawSupportY, centerY + this.trackPadClearance);
      const climbAhead = effFront - centerY;
      const climbBehind = effRear - centerY;
      if (climbAhead > 0.08 && climbAhead <= 3.35) {
        rawSupportY = Math.max(rawSupportY, effFront - 0.12 + this.trackPadClearance);
      } else if (climbBehind > 0.08 && climbBehind <= 3.35 && centerY < effRear) {
        rawSupportY = Math.max(rawSupportY, centerY + (effRear - centerY) * 0.35 + this.trackPadClearance);
      }
    }

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = this._lastSolveMs > 0 ? Math.min(0.05, Math.max(0.004, (nowMs - this._lastSolveMs) * 0.001)) : (1 / 60);
    this._lastSolveMs = nowMs;

    let supportY = rawSupportY;
    if (this._smoothedSupportY === null || Math.abs(rawSupportY - this._smoothedSupportY) > 2.6) {
      this._smoothedSupportY = rawSupportY;
    } else {
      const dy = rawSupportY - this._smoothedSupportY;
      const rate = dy > 0 ? (anyObject ? 12.5 : 24.0) : 18.0;
      let step = dy * (1 - Math.exp(-rate * dt));
      const maxRate = dy > 0
        ? (anyObject || robot.isClimbing ? 6.5 : 16.0)
        : 14.0;
      const maxStep = maxRate * dt;
      if (Math.abs(step) > maxStep) step = Math.sign(step) * maxStep;
      this._smoothedSupportY += step;
      supportY = this._smoothedSupportY;
    }

    this.lastMetrics.centerY = centerY;
    this.lastMetrics.supportY = supportY;
    this.lastMetrics.areaY = center.source === 'area' ? centerY : null;
    this.lastMetrics.maxCornerY = Math.max(fl.y, fr.y, rl.y, rr.y, ml.y, mr.y, centerY);
    this.lastMetrics.curbLift = curbLift;
    this.lastMetrics.pitchSlope = pitchSlope;
    this.lastMetrics.rollSlope = rollSlope;

    return {
      y: supportY,
      normal: this._tempNormal.clone(),
      supportType: anyObject ? 'object' : 'floor',
      source: center.source,
      collider: center.collider || null,
      isDynamic: Boolean(center.isDynamic)
    };
  }
}

export const sharedTrackSurfaceSolver = new TrackSurfaceSolver();
if (typeof window !== 'undefined') {
  window.__wwtSurfaceSolver = sharedTrackSurfaceSolver;
}
