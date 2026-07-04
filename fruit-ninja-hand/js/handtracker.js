// handtracker.js
// Wraps MediaPipe Tasks Vision's HandLandmarker to expose one simple thing:
// a smoothed, confidence-filtered index-fingertip position in canvas space,
// plus a short trail of recent positions for line-based collision.
//
// All model/wasm assets are loaded from ./lib/mediapipe locally — see
// lib/mediapipe/README.txt for how to obtain them. Nothing here touches
// the network at runtime.

import { HandLandmarker, FilesetResolver } from '../lib/mediapipe/vision_bundle.mjs';

const INDEX_FINGERTIP = 8;          // MediaPipe hand landmark index
const TRAIL_LENGTH = 10;            // "remember the last 10 positions"
const MIN_HAND_PRESENCE = 0.55;     // confidence filtering
const LOST_GRACE_MS = 220;          // brief recovery window before we call tracking "lost"

/**
 * One-Euro-style adaptive smoothing filter.
 * Cuts jitter when the finger is nearly still, but stays responsive
 * during fast swipes (it would feel laggy/rubbery with a fixed-alpha
 * exponential smoother alone).
 */
class OneEuroFilter {
  constructor({ minCutoff = 1.2, beta = 0.015, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }

  static alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  filter(x, tMs) {
    if (this.tPrev === null) {
      this.tPrev = tMs;
      this.xPrev = x;
      return x;
    }
    const dt = Math.max((tMs - this.tPrev) / 1000, 1 / 240);
    this.tPrev = tMs;

    const dx = (x - this.xPrev) / dt;
    const aD = OneEuroFilter.alpha(this.dCutoff, dt);
    const dxHat = this.dxPrev + aD * (dx - this.dxPrev);
    this.dxPrev = dxHat;

    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const a = OneEuroFilter.alpha(cutoff, dt);
    const xHat = this.xPrev + a * (x - this.xPrev);
    this.xPrev = xHat;

    return xHat;
  }
}

export class HandTracker {
  /**
   * @param {HTMLVideoElement} videoEl
   * @param {{width:number, height:number}} canvasSize output space to map fingertip into
   */
  constructor(videoEl, canvasSize) {
    this.video = videoEl;
    this.canvasSize = canvasSize;
    this.landmarker = null;

    this.filterX = new OneEuroFilter();
    this.filterY = new OneEuroFilter();

    this.trail = [];          // array of {x, y} in canvas space, oldest first
    this.fingerTip = null;    // current smoothed position, or null if not tracking
    this.isTracking = false;
    this.lastSeenAt = 0;
  }

  async init() {
    const fileset = await FilesetResolver.forVisionTasks('./lib/mediapipe/wasm');

    this.landmarker = await HandLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: './lib/mediapipe/hand_landmarker.task',
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numHands: 1,                       // "only use one hand"
      minHandDetectionConfidence: MIN_HAND_PRESENCE,
      minHandPresenceConfidence: MIN_HAND_PRESENCE,
      minTrackingConfidence: 0.5,
    });
  }

  /**
   * Call once per animation frame. Reads the current video frame, runs
   * detection, and updates this.fingerTip / this.trail.
   * @param {number} nowMs performance.now()-style timestamp
   */
  update(nowMs) {
    if (!this.landmarker || this.video.readyState < 2) return;

    const result = this.landmarker.detectForVideo(this.video, nowMs);
    const hand = result.landmarks?.[0];
    const handedness = result.handedness?.[0]?.[0];

    const confident = hand && handedness && handedness.score >= MIN_HAND_PRESENCE;

    if (confident) {
      const lm = hand[INDEX_FINGERTIP];

      // MediaPipe gives normalized [0,1] coords in the *unmirrored* video
      // frame. The player sees a mirrored preview, so flip X to match.
      const nx = 1 - lm.x;
      const ny = lm.y;

      const rawX = nx * this.canvasSize.width;
      const rawY = ny * this.canvasSize.height;

      const smoothX = this.filterX.filter(rawX, nowMs);
      const smoothY = this.filterY.filter(rawY, nowMs);

      this.fingerTip = { x: smoothX, y: smoothY };
      this.isTracking = true;
      this.lastSeenAt = nowMs;

      this._pushTrail(this.fingerTip);
    } else {
      // Lost-tracking recovery: don't immediately drop the sword on a
      // single bad frame (motion blur, hand at frame edge, etc.) — only
      // declare "lost" after a short grace period with no confident read.
      if (this.isTracking && nowMs - this.lastSeenAt > LOST_GRACE_MS) {
        this.isTracking = false;
        this.fingerTip = null;
        this.trail = [];
        this.filterX.tPrev = null;
        this.filterY.tPrev = null;
      }
    }
  }

  _pushTrail(point) {
    this.trail.push(point);
    if (this.trail.length > TRAIL_LENGTH) this.trail.shift();
  }

  /** Returns the trail as an array of line segments [{a,b}, ...] for collision testing. */
  getTrailSegments() {
    const segments = [];
    for (let i = 1; i < this.trail.length; i++) {
      segments.push({ a: this.trail[i - 1], b: this.trail[i] });
    }
    return segments;
  }
}
