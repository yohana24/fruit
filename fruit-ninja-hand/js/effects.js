// effects.js
// Screen-space juice: shake, flash, floating text, combo banners.
// Everything here is drawn on top of gameplay each frame and manages its
// own lifetime, so `game.js` just fires-and-forgets.

export class ScreenShake {
  constructor() { this.trauma = 0; }

  add(amount) { this.trauma = Math.min(1, this.trauma + amount); }

  update(dt) { this.trauma = Math.max(0, this.trauma - dt * 1.8); }

  /** Returns a {x,y,rotation} offset to apply via ctx.translate/rotate. */
  getOffset() {
    const t = this.trauma * this.trauma; // ease-in feels punchier than linear
    const shake = (n) => (Math.random() * 2 - 1) * n * t;
    return { x: shake(18), y: shake(18), rotation: shake(0.04) };
  }
}

export class ScreenFlash {
  constructor() { this.alpha = 0; this.color = '#ffffff'; }

  trigger(color = '#ffffff', intensity = 0.8) {
    this.color = color;
    this.alpha = intensity;
  }

  update(dt) { this.alpha = Math.max(0, this.alpha - dt * 2.2); }

  draw(ctx, width, height) {
    if (this.alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = this.alpha;
    ctx.fillStyle = this.color;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}

/** Score numbers that pop up where a fruit was sliced and float away. */
export class FloatingTextManager {
  constructor() { this.items = []; }

  add(x, y, text, color = '#ffffff', size = 28) {
    this.items.push({ x, y, text, color, size, life: 0.9, maxLife: 0.9 });
  }

  update(dt) {
    for (const it of this.items) {
      it.y -= 60 * dt;
      it.life -= dt;
    }
    this.items = this.items.filter((it) => it.life > 0);
  }

  draw(ctx) {
    for (const it of this.items) {
      const t = it.life / it.maxLife;
      ctx.save();
      ctx.globalAlpha = t;
      ctx.fillStyle = it.color;
      ctx.font = `bold ${it.size}px 'Orbitron', sans-serif`;
      ctx.textAlign = 'center';
      ctx.shadowColor = it.color;
      ctx.shadowBlur = 14;
      ctx.fillText(it.text, it.x, it.y);
      ctx.restore();
    }
  }
}

const COMBO_LABELS = { 2: 'DOUBLE', 3: 'TRIPLE', 4: 'QUADRA', 5: 'ULTRA' };
function comboLabelFor(count) {
  if (count >= 6) return 'LEGENDARY';
  return COMBO_LABELS[count] || null;
}
export { comboLabelFor };

/** Big animated banner text for combos ("DOUBLE", "ULTRA", ...). */
export class ComboBanner {
  constructor() { this.text = null; this.life = 0; this.maxLife = 0.9; }

  trigger(text) { this.text = text; this.life = this.maxLife; }

  update(dt) { if (this.life > 0) this.life -= dt; }

  draw(ctx, width, height) {
    if (!this.text || this.life <= 0) return;
    const t = 1 - this.life / this.maxLife;
    const scale = t < 0.25 ? 0.6 + (t / 0.25) * 0.6 : 1.2 - Math.min((t - 0.25) * 0.3, 0.2);
    const alpha = this.life / this.maxLife;

    ctx.save();
    ctx.globalAlpha = Math.min(alpha * 1.5, 1);
    ctx.translate(width / 2, height * 0.32);
    ctx.scale(scale, scale);
    ctx.font = "900 64px 'Orbitron', sans-serif";
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffcf4d';
    ctx.shadowColor = '#ff3ea5';
    ctx.shadowBlur = 30;
    ctx.fillText(this.text + '!', 0, 0);
    ctx.restore();
  }
}

/** Slow-motion helper: a target timeScale that eases back to 1. */
export class TimeScaleController {
  constructor() { this.value = 1; this.target = 1; }

  set(target) { this.target = target; }

  update(dt) {
    this.value += (this.target - this.value) * Math.min(1, dt * 6);
  }
}
