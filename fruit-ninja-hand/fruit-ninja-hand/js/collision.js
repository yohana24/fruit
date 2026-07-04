// collision.js
// Tests the sword TRAIL (a short polyline of recent fingertip positions)
// against circular fruit/bomb/power-up hitboxes — a single point would
// miss fast swipes that "teleport" past a fruit between frames.

import { pointToSegmentDistance } from './physics.js';

/**
 * @param {{a:{x,y}, b:{x,y}}[]} segments  trail segments from HandTracker
 * @param {{x:number,y:number,radius:number}} target
 * @returns {boolean} true if any segment passes within the target's radius
 */
export function segmentsHitCircle(segments, target) {
  for (const seg of segments) {
    if (pointToSegmentDistance(target, seg.a, seg.b) <= target.radius) {
      return true;
    }
  }
  return false;
}

/**
 * Rough direction of travel of the trail's most recent segment — used to
 * push sliced fruit halves apart along the swipe direction.
 */
export function getSliceDirection(segments) {
  if (segments.length === 0) return { x: 0, y: -1 };
  const last = segments[segments.length - 1];
  return { x: last.b.x - last.a.x, y: last.b.y - last.a.y };
}
