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

// TUNING: tracking-loss recovery window. Previously 220ms with no
// prediction at all (the sword just froze at the last known point for
// the whole window, then vanished on timeout). The requirement calls
// for prediction covering ONLY a very short 100-150ms dropout, so the
// grace window is shortened to sit at the top of that range (140ms) —
// long enough to ride out a single bad/blurry frame, short enough that
// a genuine hand-leaves-frame event still reads as "gone" quickly
// instead of leaving a stale sword hanging around.
const LOST_GRACE_MS = 140;

/**
 * One-Euro-style adaptive smoothing filter.
 * Cuts jitter when the finger is nearly still, but stays responsive
 * during fast swipes (it would feel laggy/rubbery with a fixed-alpha
 * exponential smoother alone).
 */
class OneEuroFilter {
  // TUNING (this is the fix for "delayed, sluggish" tracking):
  //   minCutoff 1.2 -> 1.8   Baseline responsiveness even at low speed.
  //                          Raw MediaPipe landmark jitter at typical
  //                          webcam resolution is only ~1-3px, so we can
  //                          afford a less aggressive floor without the
  //                          sword feeling jittery at rest.
  //   beta      0.015 -> 0.045  This is the speed->smoothing slope: at
  //                          a ~1500px/s swipe the cutoff frequency goes
  //                          from ~1.2Hz (heavily smoothed) previously
  //                          to much higher now, i.e. fast slices track
  //                          almost 1:1 with the raw fingertip instead
  //                          of "catching up" late.
  //   dCutoff   1.0 -> 3.5  This was the real hidden source of lag.
  //                          dCutoff smooths the *velocity estimate*
  //                          that beta uses to decide how much to trust
  //                          the raw signal. At 1.0Hz that estimate
  //                          itself lags behind a sudden swipe or a
  //                          quick direction change by ~2-3 frames, so
  //                          the position filter kept using a "slow"
  //                          cutoff for a few frames *after* the hand
  //                          had already sped up — that delay is what
  //                          read as sluggishness. Raising it to 3.5Hz
  //                          lets the filter recognize acceleration
  //                          almost immediately while still rejecting
  //                          per-frame landmark noise, so quick direction
  //                          reversals no longer cause a lag spike.
  constructor({ minCutoff = 1.8, beta = 0.045, dCutoff = 3.5 } = {}) {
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
    this.isPredicted = false; // true while fingerTip is an extrapolated guess, not a real detection
    this.lastSeenAt = 0;
    this._lastRealTip = null; // anchor point for prediction extrapolation

    // OPTIMIZATION: last video-frame time we actually ran inference on.
    // rAF can fire faster than the webcam delivers new frames (e.g. a
    // 120Hz display with a 60fps camera stream, or a frame the camera
    // hasn't advanced yet on this tick). Running detectForVideo() again
    // on a frame it has already processed burns a full GPU inference
    // pass for zero new information, and that wasted work competes with
    // the *next* real frame's inference — increasing effective latency
    // rather than update frequency. Skipping those redundant calls is a
    // free win: same detection frequency as before, less GPU contention.
    this._lastVideoTime = -1;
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

    // OPTIMIZATION: don't re-run inference on a video frame we've already
    // processed (see constructor note). currentTime only advances when
    // the <video> element has decoded a new frame from the camera.
    const videoTime = this.video.currentTime;
    if (videoTime === this._lastVideoTime) {
      // No new camera frame yet this tick. If we're inside a dropout,
      // still let prediction below keep the sword moving smoothly —
      // just skip the (redundant, expensive) detection call.
      this._applyPredictionOrTimeout(nowMs);
      return;
    }
    this._lastVideoTime = videoTime;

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

      // A real detection always wins immediately and unconditionally —
      // no re-blending against the predicted point, even if we were
      // mid-prediction. Blending here would itself be a source of
      // added latency (exactly what we're trying to avoid); snapping
      // straight to the true reading is what "prediction never
      // increases visible latency" requires.
      this.fingerTip = { x: smoothX, y: smoothY };
      this.isTracking = true;
      this.isPredicted = false;
      this.lastSeenAt = nowMs;
      this._lastRealTip = this.fingerTip; // prediction anchor — see _applyPredictionOrTimeout

      this._pushTrail(this.fingerTip);
    } else {
      this._applyPredictionOrTimeout(nowMs);
    }
  }

  /**
   * Handles a frame with no confident detection (either MediaPipe
   * reported low confidence, or we skipped inference because the video
   * frame hadn't advanced). For the first LOST_GRACE_MS (100-150ms) of
   * a dropout, extrapolate the fingertip forward using the filter's own
   * velocity estimate (dxPrev/dyPrev — already computed for the
   * one-euro smoothing, so this is free) instead of freezing it in
   * place. This covers brief real-world dropouts (motion blur, a frame
   * at the edge of the camera's FOV) without the sword visibly
   * "sticking" for ~150ms before catching back up. Past the grace
   * window we give up and declare tracking lost, same as before.
   */
  _applyPredictionOrTimeout(nowMs) {
    if (!this.isTracking) return;

    const elapsed = nowMs - this.lastSeenAt;
    if (elapsed > LOST_GRACE_MS) {
      this.isTracking = false;
      this.isPredicted = false;
      this.fingerTip = null;
      this._lastRealTip = null;
      this.trail = [];
      this.filterX.tPrev = null;
      this.filterY.tPrev = null;
      return;
    }

    if (!this._lastRealTip) return;

    // dxPrev/dyPrev are the one-euro filter's smoothed velocity estimate
    // in px/s, taken at the last real detection. Extrapolating with it
    // is a straight-line (constant-velocity) prediction — deliberately
    // simple, since a short 100-150ms window is too brief for a swipe
    // to change direction sharply, and a simple extrapolation adds no
    // per-frame cost/latency of its own.
    //
    // IMPORTANT: always extrapolate from _lastRealTip using the TOTAL
    // elapsed time since that real detection — never from the previous
    // predicted frame. Chaining predictions off of predictions would
    // compound the same velocity estimate in over and over on every
    // skipped frame, overshooting further with each tick instead of
    // converging on a single straight-line path.
    const dtSec = elapsed / 1000;
    const predicted = {
      x: this._lastRealTip.x + this.filterX.dxPrev * dtSec,
      y: this._lastRealTip.y + this.filterY.dxPrev * dtSec,
    };

    this.isPredicted = true;
    this.fingerTip = predicted;
    this._pushTrail(predicted);
    // Note: fingerTip is intentionally reassigned (not mutated) each
    // call, and the *next* real detection overwrites it outright (see
    // above) — so a short run of predicted frames can't compound drift
    // into anything the filters remember; the one-euro filters' own
    // xPrev/dxPrev state is untouched by prediction, only fingerTip and
    // the trail are.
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
