/**
 * Shared ballistic helpers for Solo & Multiplayer combat.
 * Ensures close-quarters shots hit harder while long-range snipes
 * taper smoothly down to low chip damage.
 */

export const BALLISTIC_MAX_AIM_RANGE = 280;
export const BALLISTIC_PROJECTILE_SPEED = 145;
export const BALLISTIC_PROJECTILE_LIFE = 2.6;

/**
 * Computes distance-scaled damage from a base shot damage value.
 * - <= 12m : 1.15x (close-quarters punch)
 * - 12m..22m : 1.00x (standard effective range)
 * - 22m..140m : linear falloff from 1.00x down to 0.32x
 * - > 140m : 0.32x floor (minimum 8 damage)
 *
 * @param {number} baseDamage
 * @param {number} distanceMeters
 * @returns {number}
 */
export function computeBallisticDamage(baseDamage, distanceMeters) {
  const base = Math.max(8, Number(baseDamage) || 25);
  const d = Number.isFinite(distanceMeters) ? Math.max(0, distanceMeters) : 20;

  let mult = 1.0;
  if (d <= 12) {
    mult = 1.15;
  } else if (d <= 22) {
    mult = 1.0;
  } else if (d < 140) {
    const t = (d - 22) / (140 - 22);
    mult = 1.0 - t * (1.0 - 0.32);
  } else {
    mult = 0.32;
  }

  return Math.max(8, Math.round(base * mult));
}

/**
 * Computes travel distance in meters between a projectile's recorded
 * spawn origin and an impact point.
 *
 * @param {object} projectile
 * @param {{x:number,y:number,z:number}} hitPoint
 * @returns {number}
 */
export function getProjectileTravelDistance(projectile, hitPoint) {
  const origin = projectile?.userData?._spawnOrigin;
  if (!origin || !hitPoint) return 20;
  return Math.hypot(
    (hitPoint.x || 0) - origin.x,
    (hitPoint.y || 0) - origin.y,
    (hitPoint.z || 0) - origin.z
  );
}
