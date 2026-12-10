/**
 * 12 Distinct AAA Tactical Tank Paint Liveries & Safe GPU TSL Armor Recoloring.
 * Recolors green armor texels in the shared atlas using luminance-preserving TSL nodes
 * so every tank can sport a completely distinct hue without altering yellow hazard stripes,
 * gunmetal tracks, dark tires, or emissive headlights.
 */
import {
  _ as floatNode,
  g as dotNode,
  ht as Color,
  J as uvNode,
  K as textureNode,
  l as FnNode,
  q as uniformNode,
  Z as vec3Node
} from '../../assets/C2vT0KxV.js';

export const TANK_LIVERIES = [
  { id: 0,  name: 'OLIVE VIPER',    hex: '#6fb33b', accent: '#34d399', bodyTint: '#78bd3e' },
  { id: 1,  name: 'CRIMSON FURY',   hex: '#ef4444', accent: '#fca5a5', bodyTint: '#f03434' },
  { id: 2,  name: 'COBALT STRIKE',  hex: '#3b82f6', accent: '#93c5fd', bodyTint: '#2b78ff' },
  { id: 3,  name: 'AMBER DESERT',   hex: '#f59e0b', accent: '#fde68a', bodyTint: '#f59e0b' },
  { id: 4,  name: 'CYAN PHANTOM',   hex: '#06b6d4', accent: '#67e8f9', bodyTint: '#0ad2f5' },
  { id: 5,  name: 'VIOLET REAPER',  hex: '#a855f7', accent: '#d8b4fe', bodyTint: '#a84ef7' },
  { id: 6,  name: 'BLAZE ORANGE',   hex: '#f97316', accent: '#fdba74', bodyTint: '#ff6d14' },
  { id: 7,  name: 'ARCTIC FROST',   hex: '#e2e8f0', accent: '#ffffff', bodyTint: '#dce6f2' },
  { id: 8,  name: 'GOLD COMMAND',   hex: '#eab308', accent: '#fef08a', bodyTint: '#facc15' },
  { id: 9,  name: 'MAGENTA NOVA',   hex: '#ec4899', accent: '#f9a8d4', bodyTint: '#f04299' },
  { id: 10, name: 'TEAL RECON',     hex: '#14b8a6', accent: '#5eead4', bodyTint: '#14ccb6' },
  { id: 11, name: 'OBSIDIAN SPEC',  hex: '#64748b', accent: '#cbd5e1', bodyTint: '#475569' }
];

export function getLiveryById(colorId) {
  const idx = ((Number(colorId) || 0) % TANK_LIVERIES.length + TANK_LIVERIES.length) % TANK_LIVERIES.length;
  return TANK_LIVERIES[idx];
}

function isPaintedArmorMesh(mesh) {
  let cur = mesh;
  let depth = 0;
  let inArmorPart = false;
  while (cur && depth < 5) {
    const n = (cur.name || '').toLowerCase();
    if (
      n.includes('light') ||
      n.includes('engine') ||
      n.includes('wheel') ||
      n.includes('tire') ||
      n.includes('track_0') ||
      n.includes('robotcontactshadow') ||
      n.includes('stroke') ||
      n.includes('stuneffect') ||
      n.includes('cuboid') ||
      n.includes('collider')
    ) {
      if (!n.includes('trackcover')) return false;
    }
    if (
      n.includes('body') ||
      n.includes('turret') ||
      n.includes('trackcover') ||
      n.includes('chassis') ||
      n.includes('armor')
    ) {
      inArmorPart = true;
    }
    cur = cur.parent;
    depth++;
  }
  return inArmorPart;
}

const _sharedLiveryMatCache = new Map();

function buildArmorRecolorNode(mapTex, liveryColorUniform, tintActiveUniform) {
  return FnNode(() => {
    const tex = textureNode(mapTex, uvNode()).rgb.toVar();
    const maxRB = tex.r.max(tex.b);
    const greenMask = tex.g.sub(maxRB).mul(4.8).clamp(0, 1).mul(tintActiveUniform);
    const lum = dotNode(tex, vec3Node(0.299, 0.587, 0.114)).mul(1.72).clamp(0.22, 1.38);
    const recolored = liveryColorUniform.mul(lum);
    return tex.mul(floatNode(1).sub(greenMask)).add(recolored.mul(greenMask));
  })();
}

/**
 * Paint a tank model root cleanly using the chosen livery colorId without altering
 * dark rubber tires, steel treads, yellow caution stripes, or emissive engine/signal lights.
 */
export function applyLiveryToTankRoot(world, root, colorId) {
  if (!root) return;
  const livery = getLiveryById(colorId);
  const tint = new Color(livery.bodyTint);
  const tintActive = livery.id === 0 ? 0.0 : 1.0;
  const reg = world?.worldMaterialRegistry;

  root.traverse(obj => {
    if (!obj.isMesh || !obj.material) return;
    if (obj.userData?.isRobotStroke || obj.name === 'RobotContactShadow') return;
    if (!isPaintedArmorMesh(obj)) return;

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const nextMats = mats.map((mat, idx) => {
      if (!mat) return mat;

      if (obj.userData._liveryUniforms?.[idx]) {
        const u = obj.userData._liveryUniforms[idx];
        u.color.value.copy(tint);
        u.active.value = tintActive;
        return obj.userData._ownedMats[idx];
      }

      if (mat.isWorldMaterial && reg && typeof reg.init === 'function') {
        const srcMat = mat.sourceMaterial || mat;
        const cacheKey = `${srcMat.uuid}_${livery.id}_${obj.isMesh ? 'm' : 'x'}`;
        if (_sharedLiveryMatCache.has(cacheKey)) {
          return _sharedLiveryMatCache.get(cacheKey);
        }
        const mapTex = mat.map || srcMat.map;
        const colorUniform = uniformNode(tint.clone());
        const activeUniform = uniformNode(tintActive);

        const opts = {
          environmentController: world.environmentController,
          profile: mat.emissiveFromBaseColor ? 'emissiveSurface' : 'surface',
          useUvHatching: true,
          clone: true
        };
        if (mapTex && mapTex.isTexture) {
          opts.colorNode = buildArmorRecolorNode(mapTex, colorUniform, activeUniform);
        } else {
          opts.color = livery.bodyTint;
        }

        const cloned = reg.init(srcMat, opts);
        _sharedLiveryMatCache.set(cacheKey, cloned);
        return cloned;
      }

      const stdKey = `${mat.uuid}_std_${livery.id}`;
      if (_sharedLiveryMatCache.has(stdKey)) {
        return _sharedLiveryMatCache.get(stdKey);
      }
      const cloned = mat.clone();
      if (cloned.color) cloned.color.copy(tint);
      _sharedLiveryMatCache.set(stdKey, cloned);
      return cloned;
    });

    obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
  });
}
