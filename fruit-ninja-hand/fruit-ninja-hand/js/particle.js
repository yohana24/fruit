// particle.js
// Juice-splash particles. Pooled for zero-allocation gameplay.

import { GRAVITY, randRange } from './physics.js';

class Particle {
  constructor() { this.alive = false; }

  spawn({ x, y, vx, vy, color, size, life }) {
    this.alive = true;
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.color = color;
    this.size = size;
    this.life = life;
    this.maxLife = life;
    return this;
  }

  update(dt, timeScale) {
    this.vy += GRAVITY * 0.35 * dt * timeScale;
    // Same class of bug as Fruit/FruitHalf drag — normalize to a
    // per-second retention factor instead of a flat per-call multiplier.
    this.vx *= Math.pow(0.98, dt * timeScale * 60);
    this.x += this.vx * dt * timeScale;
    this.y += this.vy * dt * timeScale;
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }

  draw(ctx) {
    const t = Math.max(this.life / this.maxLife, 0);
    ctx.save();
    ctx.globalAlpha = t;
    ctx.shadowColor = this.color;
    ctx.shadowBlur = 12 * t;
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size * t, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export class ParticleSystem {
  constructor(poolSize = 400) {
    this.pool = Array.from({ length: poolSize }, () => new Particle());
  }

  _getFree() { return this.pool.find((p) => !p.alive); }

  /** Explodes a burst of juice particles at (x, y) in the fruit's juice color. */
  burst(x, y, color, count = 22) {
    for (let i = 0; i < count; i++) {
      const p = this._getFree();
      if (!p) break;
      const angle = randRange(0, Math.PI * 2);
      const speed = randRange(120, 420);
      p.spawn({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 100,
        color,
        size: randRange(3, 7),
        life: randRange(0.4, 0.9),
      });
    }
  }

  update(dt, timeScale) {
    for (const p of this.pool) if (p.alive) p.update(dt, timeScale);
  }

  draw(ctx) {
    for (const p of this.pool) if (p.alive) p.draw(ctx);
  }

  reset() {
    for (const p of this.pool) p.alive = false;
  }
}
