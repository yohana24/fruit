// fruit.js
// Defines everything that flies up from the bottom of the screen: fruit,
// their sliced halves, bombs, and power-up icons. All spawnable objects
// share a pool (FruitManager) so gameplay never allocates during play.

import { GRAVITY, AIR_DRAG, randRange, randChoice } from './physics.js';

export const FRUIT_TYPES = [
  { name: 'apple',      color: '#ff4d4d', juice: '#ff2d2d', radius: 44 },
  { name: 'orange',     color: '#ff9a3c', juice: '#ffb347', radius: 46 },
  { name: 'banana',     color: '#ffe066', juice: '#ffe680', radius: 50, elongated: true },
  { name: 'watermelon', color: '#3ddc84', juice: '#ff5d7a', radius: 62 },
  { name: 'pear',       color: '#c6e377', juice: '#e6f5c0', radius: 42 },
  { name: 'kiwi',       color: '#7cb518', juice: '#b6e26b', radius: 38 },
  { name: 'pineapple',  color: '#f4c95d', juice: '#fff1b8', radius: 54 },
  { name: 'peach',      color: '#ffb3a7', juice: '#ffd6cc', radius: 44 },
  { name: 'strawberry', color: '#ff2e63', juice: '#ff7096', radius: 34 },
];

export const POWERUP_TYPES = [
  { name: 'slowmo',   label: 'SLOW MOTION', color: '#4ff7ff', icon: '⏱' },
  { name: 'doublescore', label: 'DOUBLE SCORE', color: '#ffcf4d', icon: '×2' },
  { name: 'freeze',  label: 'FREEZE TIME', color: '#9be7ff', icon: '❄' },
  { name: 'magnet',  label: 'MAGNET', color: '#ba7bff', icon: '🧲' },
  { name: 'rainbow', label: 'RAINBOW SWORD', color: '#ff3ea5', icon: '🌈' },
  { name: 'golden',  label: 'GOLDEN FRUITS', color: '#ffd700', icon: '★' },
];

// ---------------------------------------------------------------------
// Fruit lifecycle state machine.
//
// This exists to fix a real bug: fruit used to be judged "missed" purely
// by a raw y-position check (`y - radius > canvasHeight`), with no idea
// whether the fruit had ever actually been visible. Since fruit spawns
// just below the bottom edge, a small-radius fruit's spawn point can
// *already* satisfy "past the bottom edge" before it has risen into
// view at all — costing a life for a fruit the player never saw. The
// flags below make "missed" require having been on-screen first, and
// make every other transition explicit so nothing can be skipped.
// ---------------------------------------------------------------------
export const FRUIT_STATE = {
  CREATED: 'CREATED',
  SPAWNED: 'SPAWNED',
  ACTIVE: 'ACTIVE',
  ENTERED_SCREEN: 'ENTERED_SCREEN',
  SLICED: 'SLICED',
  MISSED: 'MISSED',
  DESTROYED: 'DESTROYED',
};

let uidCounter = 0;

/** A whole fruit (or bomb, or power-up) flying through the air. */
export class Fruit {
  constructor() { this.reset(); }

  reset() {
    this.uid = ++uidCounter;
    this.alive = false;
    this.kind = 'fruit';      // 'fruit' | 'bomb' | 'powerup'
    this.type = null;         // entry from FRUIT_TYPES / POWERUP_TYPES
    this.golden = false;
    this.x = 0; this.y = 0;
    this.vx = 0; this.vy = 0;
    this.rotation = 0;
    this.rotationSpeed = 0;
    this.radius = 40;

    // Lifecycle state machine + flags. ALL of these must be reset here,
    // not just in spawn(), so a pooled object reused after being
    // destroyed/missed/sliced never leaks state from its previous life
    // into a check that runs before spawn() finishes configuring it.
    this.state = FRUIT_STATE.CREATED;
    this.spawned = false;
    this.active = false;
    this.enteredScreen = false;
    this.sliced = false;
    this.missed = false;
    this.destroyed = false;
    this.countedForLifeLoss = false;
    this.spawnedAt = 0;
  }

  /** Configure this pooled object as a fresh spawn. */
  spawn({ kind, type, x, y, vx, vy, radius, rotationSpeed, golden = false }) {
    this.alive = true;
    this.kind = kind;
    this.type = type;
    this.golden = golden;
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.radius = radius;
    this.rotation = randRange(0, Math.PI * 2);
    this.rotationSpeed = rotationSpeed;

    // Lifecycle: CREATED -> SPAWNED -> ACTIVE happen together here because
    // a pooled object goes straight from "reclaimed" to "flying" in one
    // call — but every flag downstream (enteredScreen, sliced, missed,
    // destroyed, countedForLifeLoss) MUST start clean on every spawn,
    // otherwise a fruit reused from the pool could inherit its previous
    // life's "missed" or "countedForLifeLoss" flag and immediately be
    // eligible for life-loss processing again before it has done anything
    // this time around.
    this.spawned = true;
    this.active = true;
    this.enteredScreen = false;
    this.sliced = false;
    this.missed = false;
    this.destroyed = false;
    this.countedForLifeLoss = false;
    this.state = FRUIT_STATE.ACTIVE;
    this.spawnedAt = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    return this;
  }

  /**
   * Advances the lifecycle state machine (entered-screen / missed) based
   * on current position. Called once per frame, after physics has moved
   * the fruit, and BEFORE any life-loss consequence is applied.
   *
   * This is the fix for the "hearts disappear before any fruit is
   * visible" bug: a fruit is only eligible to be counted MISSED once it
   * has actually overlapped the visible canvas at least once. Fruit
   * spawns just below the bottom edge — for small-radius fruit that gap
   * can already be numerically "past the bottom" before the fruit has
   * risen into view, so without the enteredScreen gate it could be
   * flagged missed on its very first frame, never having been seen.
   */
  updateLifecycle(canvasWidth, canvasHeight) {
    if (!this.alive || this.destroyed || this.sliced) return;

    const overlapsCanvas =
      this.x + this.radius >= 0 && this.x - this.radius <= canvasWidth &&
      this.y + this.radius >= 0 && this.y - this.radius <= canvasHeight;

    if (!this.enteredScreen && overlapsCanvas) {
      this.enteredScreen = true;
      this.state = FRUIT_STATE.ENTERED_SCREEN;
    }

    // Only real fruit can be "missed" (cost a life). Bombs and power-ups
    // simply despawn quietly when they fall past the bottom — see
    // isOffscreen()/FruitManager.update().
    if (
      this.kind === 'fruit' &&
      this.enteredScreen &&
      !this.missed &&
      this.y - this.radius > canvasHeight
    ) {
      this.missed = true;
      this.state = FRUIT_STATE.MISSED;
    }
  }

  update(dt, timeScale) {
    this.vy += GRAVITY * dt * timeScale;
    // BUG FIX: AIR_DRAG is a *per-second* retention factor, so it must be
    // raised to the (dt * timeScale) power, not applied as a flat
    // per-call multiplier. Applying it flatly made horizontal drag (and
    // therefore the whole flight arc) dependent on how many times
    // update() happens to run per second — fruit visibly curved
    // differently on a 144Hz display than on 60Hz, and any frame-time
    // hitch changed the trajectory shape instead of just its speed.
    this.vx *= Math.pow(AIR_DRAG, dt * timeScale * 60);
    this.x += this.vx * dt * timeScale;
    this.y += this.vy * dt * timeScale;
    this.rotation += this.rotationSpeed * dt * timeScale;
  }

  /**
   * True once the object has drifted well outside the play area and can
   * be safely reclaimed by the pool.
   *
   * NOTE: this is NOT how "missed" is detected anymore — see
   * updateLifecycle() / FRUIT_STATE above. This is purely pool cleanup:
   * once a fruit has already been marked destroyed (sliced, or missed
   * and consumed by the life system), or a bomb/power-up has fallen well
   * past the bottom, its slot just needs to go back in the pool. Because
   * that's no longer load-bearing for life loss, every kind can use the
   * same small margin.
   */
  isOffscreen(canvasHeight, canvasWidth) {
    const margin = 100;
    return this.y - this.radius > canvasHeight + margin ||
           this.x < -200 || this.x > canvasWidth + 200;
  }

  draw(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rotation);

    if (this.kind === 'bomb') {
      drawBomb(ctx, this.radius);
    } else if (this.kind === 'powerup') {
      drawPowerup(ctx, this.radius, this.type);
    } else {
      drawFruitBody(ctx, this.radius, this.type, this.golden);
    }
    ctx.restore();
  }
}

/** Half of a sliced fruit — purely cosmetic debris with its own spin/fall. */
export class FruitHalf {
  constructor() { this.reset(); }

  reset() {
    this.alive = false;
    this.type = null;
    this.golden = false;
    this.side = 'left';
    this.x = 0; this.y = 0;
    this.vx = 0; this.vy = 0;
    this.rotation = 0;
    this.rotationSpeed = 0;
    this.radius = 40;
    this.life = 0;
  }

  spawn({ type, golden, side, x, y, vx, vy, radius, rotation }) {
    this.alive = true;
    this.type = type;
    this.golden = golden;
    this.side = side;
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.radius = radius;
    this.rotation = rotation;
    this.rotationSpeed = randRange(-6, 6);
    this.life = 2.2; // seconds before it's culled even if still onscreen
    return this;
  }

  update(dt, timeScale) {
    this.vy += GRAVITY * dt * timeScale;
    // Same dt-normalization fix as Fruit.update() above — halves need to
    // tumble/drift consistently regardless of framerate too.
    this.vx *= Math.pow(AIR_DRAG, dt * timeScale * 60);
    this.x += this.vx * dt * timeScale;
    this.y += this.vy * dt * timeScale;
    this.rotation += this.rotationSpeed * dt * timeScale;
    this.life -= dt;
  }

  isDone(canvasHeight) { return this.life <= 0 || this.y - this.radius > canvasHeight + 120; }

  draw(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rotation);
    ctx.beginPath();
    // A half is just the full body clipped to one side — cheap and reads fine at speed.
    ctx.rect(this.side === 'left' ? -this.radius : 0, -this.radius, this.radius, this.radius * 2);
    ctx.clip();
    ctx.translate(this.side === 'left' ? 0 : 0, 0);
    drawFruitBody(ctx, this.radius, this.type, this.golden);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------
// Procedural drawing (no external image assets needed — keeps the whole
// game a single self-contained folder with zero network dependencies).
// ---------------------------------------------------------------------

function drawFruitBody(ctx, r, type, golden) {
  const baseColor = golden ? '#ffd700' : type.color;
  const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
  grad.addColorStop(0, lighten(baseColor, 0.35));
  grad.addColorStop(1, baseColor);

  ctx.shadowColor = golden ? 'rgba(255,215,0,0.8)' : 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = golden ? 26 : 10;

  ctx.beginPath();
  if (type.elongated) {
    ctx.ellipse(0, 0, r * 0.62, r, 0, 0, Math.PI * 2);
  } else {
    ctx.arc(0, 0, r, 0, Math.PI * 2);
  }
  ctx.fillStyle = grad;
  ctx.fill();

  // Little stem/leaf flourish for readability.
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(-r * 0.25, -r * 0.35, r * 0.35, Math.PI * 1.1, Math.PI * 1.6);
  ctx.stroke();
}

function drawBomb(ctx, r) {
  ctx.shadowColor = 'rgba(255,71,87,0.7)';
  ctx.shadowBlur = 18;
  const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
  grad.addColorStop(0, '#4a4a4a');
  grad.addColorStop(1, '#0c0c0c');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#ff4757';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-r * 0.1, -r * 0.9);
  ctx.quadraticCurveTo(r * 0.4, -r * 1.3, r * 0.6, -r * 1.5);
  ctx.stroke();

  ctx.fillStyle = '#ffcf4d';
  ctx.beginPath();
  ctx.arc(r * 0.6, -r * 1.55, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = `${r * 0.9}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('💣', 0, r * 0.05);
}

function drawPowerup(ctx, r, type) {
  ctx.shadowColor = type.color;
  ctx.shadowBlur = 30;
  const grad = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(1, type.color);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.fillStyle = '#0a0d16';
  ctx.font = `bold ${r * 0.8}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(type.icon, 0, r * 0.05);
}

function lighten(hex, amt) {
  const c = hex.replace('#', '');
  const num = parseInt(c, 16);
  let r = (num >> 16) + 255 * amt;
  let g = ((num >> 8) & 0xff) + 255 * amt;
  let b = (num & 0xff) + 255 * amt;
  r = Math.min(255, r); g = Math.min(255, g); b = Math.min(255, b);
  return `rgb(${r | 0}, ${g | 0}, ${b | 0})`;
}

// ---------------------------------------------------------------------
// Pooled manager — avoids per-frame allocation while fruit spawn/despawn
// continuously for the whole session.
// ---------------------------------------------------------------------

export class FruitManager {
  constructor(canvasSize, poolSize = 60) {
    this.canvasSize = canvasSize;
    this.pool = Array.from({ length: poolSize }, () => new Fruit());
    this.halfPool = Array.from({ length: poolSize * 2 }, () => new FruitHalf());
  }

  get active() { return this.pool.filter((f) => f.alive); }
  get activeHalves() { return this.halfPool.filter((h) => h.alive); }

  _getFree(pool) { return pool.find((o) => !o.alive); }

  /** Spawns one item launched from the bottom with a realistic ballistic arc. */
  spawnFromBottom({ kind, level, goldenChance = 0 }) {
    const obj = this._getFree(this.pool);
    if (!obj) return null;

    const { width, height } = this.canvasSize;
    const x = randRange(width * 0.12, width * 0.88);

    // Aim roughly toward the upper-middle of the screen so arcs feel intentional.
    const targetX = randRange(width * 0.2, width * 0.8);
    const speedBoost = 1 + level * 0.06;

    // BUG FIX: spawn Y must sit far enough below the screen that even the
    // largest possible radius for this object is still fully offscreen
    // (y - radius > height) at the moment of spawn. The old code used a
    // flat "height + 60" for every kind, but some fruit radii (e.g. a
    // large-rolled watermelon, up to ~71px) exceed that offset — so they
    // spawned already *poking into* the visible screen, and worse, small
    // fruit spawned with `y - radius` numerically past the miss threshold
    // before ever being drawn. Basing the offset on the actual radius
    // (with a buffer) guarantees a clean, invisible spawn for every kind.
    const spawnRadius = kind === 'fruit' ? 71 : kind === 'bomb' ? 44 : 40;
    const y = height + spawnRadius + 20;

    // LAUNCH PHYSICS RETUNE — "reach approximately the upper 25-35% of
    // the screen before falling", à la the original Fruit Ninja.
    //
    // The previous version picked a random *rise distance*
    // (height * 0.35-0.62) without accounting for how far below the
    // screen the fruit actually spawns (y = height + spawnRadius + 20).
    // That offset is small on paper but it meant the real apex — spawnY
    // minus the rise — landed anywhere from ~38% to ~65% down the
    // screen, well short of "upper 25-35%" for most spawns.
    //
    // Instead we pick the apex position directly, in screen space, then
    // solve for the velocity needed to get there. This makes the
    // requirement exact regardless of screen size/aspect ratio, and
    // "increase the initial upward velocity" falls out automatically
    // since reaching higher requires more speed.
    const apexY = randRange(height * 0.25, height * 0.35); // upper 25-35% band, measured from top
    const apexRise = y - apexY; // total distance the fruit must climb from spawn to apex

    // Randomize launch speed slightly (independent of the angle/apex-
    // height randomization above) so consecutive fruit don't all move
    // at an identical rate even when they share a similar arc height.
    const speedJitter = randRange(0.95, 1.08);
    const vy = -Math.sqrt(2 * GRAVITY * apexRise) * speedBoost * speedJitter;

    // Randomize launch angle slightly by jittering how long the
    // horizontal drift toward targetX is allowed to take — a shorter
    // window means a steeper/faster sideways kick, a longer one a
    // gentler drift, without touching the vertical (apex-controlling)
    // component above.
    const vx = (targetX - x) / randRange(0.85, 1.35) * 0.6;

    if (kind === 'fruit') {
      const type = randChoice(FRUIT_TYPES);
      const golden = Math.random() < goldenChance;
      return obj.spawn({
        kind, type, x, y, vx, vy,
        radius: type.radius * randRange(0.85, 1.15),
        rotationSpeed: randRange(-4, 4),
        golden,
      });
    }
    if (kind === 'bomb') {
      return obj.spawn({
        kind, type: null, x, y, vx, vy,
        radius: 44,
        rotationSpeed: randRange(-3, 3),
      });
    }
    if (kind === 'powerup') {
      return obj.spawn({
        kind, type: randChoice(POWERUP_TYPES), x, y, vx: vx * 0.6, vy: vy * 0.85,
        radius: 40,
        rotationSpeed: randRange(-2, 2),
      });
    }
    return null;
  }

  /** Splits a sliced fruit into two independently-tumbling halves. */
  spawnHalves(fruit, sliceDirection) {
    for (const side of ['left', 'right']) {
      const half = this._getFree(this.halfPool);
      if (!half) continue;
      const push = side === 'left' ? -1 : 1;
      half.spawn({
        type: fruit.type,
        golden: fruit.golden,
        side,
        x: fruit.x,
        y: fruit.y,
        vx: fruit.vx + push * (60 + Math.abs(sliceDirection.x) * 0.4),
        vy: fruit.vy - 80,
        radius: fruit.radius,
        rotation: fruit.rotation,
      });
    }
  }

  update(dt, timeScale) {
    for (const f of this.pool) {
      if (!f.alive) continue;
      f.update(dt, timeScale);
      // State Updates: advance enteredScreen/missed based on the new
      // position. This must run BEFORE the offscreen reclaim check below
      // so a fruit that just crossed the bottom edge is flagged MISSED
      // (for game.js to consume and apply life loss) rather than simply
      // vanishing back into the pool unprocessed.
      f.updateLifecycle(this.canvasSize.width, this.canvasSize.height);
      if (f.destroyed || f.isOffscreen(this.canvasSize.height, this.canvasSize.width)) {
        f.alive = false;
      }
    }
    for (const h of this.halfPool) {
      if (!h.alive) continue;
      h.update(dt, timeScale);
      if (h.isDone(this.canvasSize.height)) h.alive = false;
    }
  }

  draw(ctx) {
    for (const h of this.halfPool) if (h.alive) h.draw(ctx);
    for (const f of this.pool) if (f.alive) f.draw(ctx);
  }

  reset() {
    // BUG FIX: this used to just flip `alive = false`, leaving every
    // other flag (enteredScreen, sliced, missed, destroyed,
    // countedForLifeLoss, spawnedAt) exactly as it was from the previous
    // game. spawn() also resets these, so in practice a reused slot was
    // safe by the time it became visible again — but calling the real
    // reset() here means "no old state survives reuse" is actually true
    // at the object level, not just true-by-coincidence-of-call-order.
    for (const f of this.pool) f.reset();
    for (const h of this.halfPool) h.reset();
  }
}
