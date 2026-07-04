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
    this.sliced = false;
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
    this.sliced = false;
    return this;
  }

  update(dt, timeScale) {
    this.vy += GRAVITY * dt * timeScale;
    this.vx *= AIR_DRAG;
    this.x += this.vx * dt * timeScale;
    this.y += this.vy * dt * timeScale;
    this.rotation += this.rotationSpeed * dt * timeScale;
  }

  /**
   * True once the object has fallen well past the bottom of the screen.
   * NOTE: for kind === 'fruit', this is only a safety-net fallback — the
   * real "missed" detection and life-loss happens in game.js's
   * _handleMissedFruit(), which runs *after* this update in the same
   * frame. Because of that ordering, 'fruit' gets a much larger bottom
   * margin than bomb/powerup: it must never trigger before
   * _handleMissedFruit has had a chance to see the fruit cross the
   * screen edge and register the miss. Bombs and power-ups don't cost a
   * life when missed, so nothing else depends on catching them first —
   * they can use the tight margin and just quietly despawn.
   */
  isOffscreen(canvasHeight, canvasWidth) {
    const bottomMargin = this.kind === 'fruit' ? 2000 : 80;
    return this.y - this.radius > canvasHeight + bottomMargin ||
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
    this.vx *= AIR_DRAG;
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
    const y = height + 60;

    // Aim roughly toward the upper-middle of the screen so arcs feel intentional.
    const targetX = randRange(width * 0.2, width * 0.8);
    const apexHeight = randRange(height * 0.35, height * 0.62);
    const speedBoost = 1 + level * 0.06;

    const vx = (targetX - x) / randRange(0.9, 1.3) * 0.6;
    const vy = -Math.sqrt(2 * 1400 * apexHeight) * speedBoost;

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
      const type = randChoice(POWERUP_TYPES);
      return obj.spawn({
        kind, type, x, y, vx: vx * 0.6, vy: vy * 0.85,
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
      if (f.isOffscreen(this.canvasSize.height, this.canvasSize.width)) f.alive = false;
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
    for (const f of this.pool) f.alive = false;
    for (const h of this.halfPool) h.alive = false;
  }
}
