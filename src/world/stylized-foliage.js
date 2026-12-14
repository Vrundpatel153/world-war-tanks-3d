/**
 * Scaled Stylized Rocks & Meadow Tufts Module (Three.js InstancedMesh).
 * Adapts the vibrant Spring grass palette & faceted rock grounding aesthetic
 * from stylized-components into batched, low-overhead vanilla Three.js draws.
 */

import {
  kt as InstancedMesh,
  Et as Group,
  ut as BufferGeometry,
  lt as Float32BufferAttribute,
  ht as Color,
  cn as Vector3,
  Kt as Quaternion,
  It as Matrix4,
  zt as MeshLambertMaterial
} from '/assets/C2vT0KxV.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Builds a flat-shaded faceted boulder geometry with base-to-ridge vertex coloring. */
function buildBoulderGeometry() {
  const phi = (1 + Math.sqrt(5)) / 2;
  const rawVerts = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1]
  ];
  const faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
  ];

  // Deterministic organic rock silhouette sculpting
  const sculpted = rawVerts.map(([x, y, z], idx) => {
    const len = Math.hypot(x, y, z) || 1;
    let nx = x / len;
    let ny = y / len;
    let nz = z / len;
    const wobble = 0.84 + ((idx * 37) % 11) * 0.032;
    nx *= wobble * (idx % 2 === 0 ? 1.12 : 0.94);
    nz *= wobble * (idx % 3 === 0 ? 1.15 : 0.92);
    ny = ny < 0 ? ny * 0.45 : ny * 0.72;
    return [nx, ny + 0.18, nz];
  });

  const positions = new Float32Array(faces.length * 9);
  const colors = new Float32Array(faces.length * 9);
  const baseCol = new Color('#4c5563');
  const topCol = new Color('#8b95a5');
  const tmpCol = new Color();

  faces.forEach((tri, fIdx) => {
    for (let k = 0; k < 3; k++) {
      const v = sculpted[tri[k]];
      const o = fIdx * 9 + k * 3;
      positions[o] = v[0];
      positions[o + 1] = v[1];
      positions[o + 2] = v[2];
      const hBlend = Math.max(0, Math.min(1, (v[1] + 0.25) / 0.95));
      tmpCol.copy(baseCol).lerp(topCol, hBlend);
      colors[o] = tmpCol.r;
      colors[o + 1] = tmpCol.g;
      colors[o + 2] = tmpCol.b;
    }
  });

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Builds a 5-blade stylized tufted grass/blossom clump (10 triangles total per clump). */
function buildTuftGeometry() {
  const bladeCount = 5;
  const positions = new Float32Array(bladeCount * 9);
  const colors = new Float32Array(bladeCount * 9);
  const rootCol = new Color('#3f6e14');
  const tipCol = new Color('#b7e63a');

  for (let i = 0; i < bladeCount; i++) {
    const angle = (i / bladeCount) * Math.PI * 2 + (i % 2) * 0.3;
    const lean = 0.26 + (i % 3) * 0.08;
    const height = 0.42 + (i % 2) * 0.14;
    const halfW = 0.085;
    const cx = Math.cos(angle);
    const cz = Math.sin(angle);
    const px = -cz * halfW;
    const pz = cx * halfW;

    const base = i * 9;
    // Left root
    positions[base] = cx * 0.05 - px;
    positions[base + 1] = 0;
    positions[base + 2] = cz * 0.05 - pz;
    // Right root
    positions[base + 3] = cx * 0.05 + px;
    positions[base + 4] = 0;
    positions[base + 5] = cz * 0.05 + pz;
    // Outward-leaning tip
    positions[base + 6] = cx * lean;
    positions[base + 7] = height;
    positions[base + 8] = cz * lean;

    for (let k = 0; k < 2; k++) {
      colors[base + k * 3] = rootCol.r;
      colors[base + k * 3 + 1] = rootCol.g;
      colors[base + k * 3 + 2] = rootCol.b;
    }
    colors[base + 6] = tipCol.r;
    colors[base + 7] = tipCol.g;
    colors[base + 8] = tipCol.b;
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export class StylizedFoliageManager {
  constructor() {
    this.group = null;
    this.boulderMesh = null;
    this.tuftMesh = null;
    this.boulderMat = null;
    this.tuftMat = null;
    this.maxBoulders = 48;
    this.maxTufts = 240;
    this._mounted = false;
  }

  async mount(world, densityPreset = 'med') {
    if (this._mounted || !world?.scene || !world?.terrain) return;
    const terrain = world.terrain;
    if (typeof terrain.getHeightAt !== 'function') return;

    const rng = mulberry32(20261206);
    const center = terrain.terrainCenter || { x: 0, z: 0 };
    const size = terrain.terrainSize || { x: 160, z: 160 };
    const halfSpanX = Math.max(40, (size.x || 160) * 0.42);
    const halfSpanZ = Math.max(40, (size.z || 160) * 0.42);

    // Keep player start zone & immediate camera view clear
    const startPos = world.robot?.model?.default?.position || { x: -10.3, z: -12.3 };
    const rockGeo = buildBoulderGeometry();
    const tuftGeo = buildTuftGeometry();

    this.boulderMat = new MeshLambertMaterial({ vertexColors: true });
    this.tuftMat = new MeshLambertMaterial({ vertexColors: true, side: 2 });

    this.boulderMesh = new InstancedMesh(rockGeo, this.boulderMat, this.maxBoulders);
    this.boulderMesh.name = 'StylizedBoulderClusters';
    this.boulderMesh.castShadow = false;
    this.boulderMesh.receiveShadow = false;

    this.tuftMesh = new InstancedMesh(tuftGeo, this.tuftMat, this.maxTufts);
    this.tuftMesh.name = 'StylizedMeadowTufts';
    this.tuftMesh.castShadow = false;
    this.tuftMesh.receiveShadow = false;

    const mat = new Matrix4();
    const pos = new Vector3();
    const quat = new Quaternion();
    const scl = new Vector3();
    const up = new Vector3(0, 1, 0);
    const yawQuat = new Quaternion();
    const slopeQuat = new Quaternion();
    const tint = new Color();

    let rockCount = 0;
    let attempts = 0;
    while (rockCount < this.maxBoulders && attempts < 900) {
      attempts++;
      const x = center.x + (rng() * 2 - 1) * halfSpanX;
      const z = center.z + (rng() * 2 - 1) * halfSpanZ;
      if (Math.hypot(x - startPos.x, z - startPos.z) < 12.5) continue;

      const density = typeof terrain.getGrassDensityAt === 'function'
        ? terrain.getGrassDensityAt(x, z)
        : 0.6;
      if (density < 0.52) continue;

      const sample = terrain.getHeightAt(x, z);
      if (!sample || !Number.isFinite(sample.y) || sample.normal.y < 0.85) continue;

      const baseScale = 0.42 + rng() * 0.95;
      pos.set(x, sample.y - 0.14 * baseScale, z);
      yawQuat.setFromAxisAngle(up, rng() * Math.PI * 2);
      slopeQuat.setFromUnitVectors(up, sample.normal);
      quat.multiplyQuaternions(slopeQuat, yawQuat);
      scl.set(baseScale * (0.9 + rng() * 0.35), baseScale * (0.7 + rng() * 0.4), baseScale * (0.9 + rng() * 0.35));
      mat.compose(pos, quat, scl);
      this.boulderMesh.setMatrixAt(rockCount, mat);

      const tone = 0.86 + rng() * 0.28;
      tint.setRGB(tone, tone * 0.99, tone * 0.96);
      this.boulderMesh.setColorAt(rockCount, tint);
      rockCount++;
    }

    let tuftCount = 0;
    attempts = 0;
    while (tuftCount < this.maxTufts && attempts < 1800) {
      attempts++;
      const x = center.x + (rng() * 2 - 1) * halfSpanX;
      const z = center.z + (rng() * 2 - 1) * halfSpanZ;
      if (Math.hypot(x - startPos.x, z - startPos.z) < 7.0) continue;

      const density = typeof terrain.getGrassDensityAt === 'function'
        ? terrain.getGrassDensityAt(x, z)
        : 0.6;
      if (density < 0.42) continue;

      const sample = terrain.getHeightAt(x, z);
      if (!sample || !Number.isFinite(sample.y) || sample.normal.y < 0.8) continue;

      const tScale = 0.8 + rng() * 0.85;
      pos.set(x, sample.y - 0.02, z);
      yawQuat.setFromAxisAngle(up, rng() * Math.PI * 2);
      slopeQuat.setFromUnitVectors(up, sample.normal);
      quat.multiplyQuaternions(slopeQuat, yawQuat);
      scl.set(tScale, tScale * (0.85 + rng() * 0.5), tScale);
      mat.compose(pos, quat, scl);
      this.tuftMesh.setMatrixAt(tuftCount, mat);

      const gShade = 0.88 + rng() * 0.25;
      tint.setRGB(gShade * 0.96, gShade * 1.04, gShade * 0.88);
      this.tuftMesh.setColorAt(tuftCount, tint);
      tuftCount++;
    }

    this.maxBoulders = rockCount;
    this.maxTufts = tuftCount;
    this.boulderMesh.instanceMatrix.needsUpdate = true;
    if (this.boulderMesh.instanceColor) this.boulderMesh.instanceColor.needsUpdate = true;
    this.tuftMesh.instanceMatrix.needsUpdate = true;
    if (this.tuftMesh.instanceColor) this.tuftMesh.instanceColor.needsUpdate = true;

    this.group = new Group();
    this.group.name = 'StylizedEnvironmentLayer';
    this.group.add(this.boulderMesh);
    this.group.add(this.tuftMesh);
    world.scene.add(this.group);

    this._mounted = true;
    this.applyConfig(densityPreset, 'realistic');
  }

  applyConfig(densityPreset = 'med', shadingStyle = 'realistic') {
    if (!this._mounted || !this.boulderMesh || !this.tuftMesh) return;

    const rockRatio = densityPreset === 'off' ? 0 : (densityPreset === 'low' ? 0.3 : (densityPreset === 'high' ? 1.0 : 0.68));
    const tuftRatio = densityPreset === 'off' ? 0 : (densityPreset === 'low' ? 0.2 : (densityPreset === 'high' ? 1.0 : 0.65));

    this.boulderMesh.count = Math.floor(this.maxBoulders * rockRatio);
    this.tuftMesh.count = Math.floor(this.maxTufts * tuftRatio);
    this.boulderMesh.visible = this.boulderMesh.count > 0;
    this.tuftMesh.visible = this.tuftMesh.count > 0;

    if (this.boulderMat && this.tuftMat) {
      const isComic = shadingStyle === 'comic';
      this.boulderMat.color.set(isComic ? '#e2e8f0' : '#ffffff');
      this.tuftMat.color.set(isComic ? '#d9f99d' : '#ffffff');
    }
  }

  dispose() {
    if (!this._mounted) return;
    this.boulderMesh?.geometry?.dispose();
    this.boulderMat?.dispose();
    this.tuftMesh?.geometry?.dispose();
    this.tuftMat?.dispose();
    this.group?.parent?.remove(this.group);
    this.group = null;
    this.boulderMesh = null;
    this.tuftMesh = null;
    this._mounted = false;
  }
}
