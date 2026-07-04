// physics.js
// Small, dependency-free vector math + shared physics constants.
// Kept separate from gameplay code so tuning gravity/drag never
// requires touching fruit/particle logic.

// TUNING: 1400 -> 1150 px/s^2. This is "keep gravity balanced so fruit
// stays in the air longer" from the launch-physics requirements. Apex
// height is primarily controlled by launch velocity (see
// FruitManager.spawnFromBottom in fruit.js — it now solves for velocity
// directly from a target apex position), but for a *given* velocity,
// lower gravity means both a longer rise and a longer, gentler hang at
// the top of the arc — which is exactly the extra "read and swing"
// window Fruit Ninja gives the player, rather than a fast, rocket-like
// up-and-down. Dropping it further than this starts to feel floaty/
// low-stakes; this value keeps bombs/fruit still falling with real
// weight while giving noticeably more airtime than before.
export const GRAVITY = 1150;        // px / s^2
export const AIR_DRAG = 0.995;      // per-frame horizontal velocity retention
export const SLICE_KNOCKBACK = 60;  // px/s of extra outward push applied to sliced halves

/** Basic 2D vector helpers (plain objects {x,y}, no classes — avoids GC churn). */
export const Vec2 = {
  add(a, b) { return { x: a.x + b.x, y: a.y + b.y }; },
  sub(a, b) { return { x: a.x - b.x, y: a.y - b.y }; },
  scale(a, s) { return { x: a.x * s, y: a.y * s }; },
  length(a) { return Math.hypot(a.x, a.y); },
  distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); },
  normalize(a) {
    const len = Math.hypot(a.x, a.y) || 1;
    return { x: a.x / len, y: a.y / len };
  },
  dot(a, b) { return a.x * b.x + a.y * b.y; },
};

/**
 * Distance from point p to the closest point on segment (a -> b).
 * Used by the collision system to test the sword TRAIL (a line), not a single point.
 */
export function pointToSegmentDistance(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y;
  const apx = p.x - a.x, apy = p.y - a.y;
  const lenSq = abx * abx + aby * aby;
  let t = lenSq > 0 ? (apx * abx + apy * aby) / lenSq : 0;
  t = Math.max(0, Math.min(1, t));
  const closest = { x: a.x + abx * t, y: a.y + aby * t };
  return Math.hypot(p.x - closest.x, p.y - closest.y);
}

/** Random helper: inclusive float range. */
export function randRange(min, max) { return min + Math.random() * (max - min); }

/** Random helper: pick a random element from an array. */
export function randChoice(arr) { return arr[(Math.random() * arr.length) | 0]; }
