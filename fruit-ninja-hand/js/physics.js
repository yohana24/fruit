// physics.js
// Small, dependency-free vector math + shared physics constants.
// Kept separate from gameplay code so tuning gravity/drag never
// requires touching fruit/particle logic.

export const GRAVITY = 1400;        // px / s^2 — tuned for a satisfying arc at 1080p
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
