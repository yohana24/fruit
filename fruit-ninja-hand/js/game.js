// game.js
// The conductor: owns game state (menu/countdown/playing/gameover),
// difficulty scaling, spawning, scoring/combo/lives, power-up effects,
// and the per-frame render pass. Input (the sword) comes from a
// HandTracker instance handed in from main.js.

import { FruitManager, FRUIT_TYPES } from './fruit.js';
import { ParticleSystem } from './particle.js';
import { segmentsHitCircle, getSliceDirection } from './collision.js';
import {
  ScreenShake, ScreenFlash, FloatingTextManager, ComboBanner,
  TimeScaleController, comboLabelFor,
} from './effects.js';
import { randRange } from './physics.js';

const STATE = {
  MENU: 'menu',
  COUNTDOWN: 'countdown',
  PLAYING: 'playing',
  PAUSED: 'paused',
  GAMEOVER: 'gameover',
};

const MAX_LIVES = 3;
const COMBO_WINDOW = 0.6;       // seconds between slices to keep a combo alive
const POWERUP_DURATION = 6;     // seconds most power-ups last

export class Game {
  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {{width:number, height:number}} canvasSize
   * @param {import('./handtracker.js').HandTracker} handTracker
   * @param {import('./ui.js').UI} ui
   * @param {import('./audio.js').AudioManager} audio
   */
  constructor(ctx, canvasSize, handTracker, ui, audio) {
    this.ctx = ctx;
    this.canvasSize = canvasSize;
    this.hand = handTracker;
    this.ui = ui;
    this.audio = audio;

    this.fruits = new FruitManager(canvasSize);
    this.particles = new ParticleSystem();
    this.shake = new ScreenShake();
    this.flash = new ScreenFlash();
    this.floatingText = new FloatingTextManager();
    this.comboBanner = new ComboBanner();
    this.timeScale = new TimeScaleController();

    this.state = STATE.MENU;
    this.score = 0;
    this.displayScore = 0;
    this.lives = MAX_LIVES;
    this.level = 1;
    this.elapsed = 0;

    this.comboCount = 0;
    this.comboTimer = 0;
    this.highestCombo = 0;

    this.spawnTimer = 0;
    this.spawnInterval = 1.1;
    this.isFirstSpawn = true;
    this.doubleScoreActive = false;
    this.magnetActive = false;
    this.rainbowActive = false;
    this.freezeTimer = 0;

    this.hueSpin = 0; // for rainbow sword trail
  }

  // ---------------- Lifecycle ----------------

  reset() {
    this.fruits.reset();
    this.particles.reset();
    this.score = 0;
    this.displayScore = 0;
    this.lives = MAX_LIVES;
    this.level = 1;
    this.elapsed = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.highestCombo = 0;
    this.spawnTimer = 1.4;      // grace period: don't spawn the instant "GO!" hits
    this.spawnInterval = 1.1;
    this.isFirstSpawn = true;   // guarantees the first thing that spawns is never a bomb
    this.activePowerup = null;
    this.doubleScoreActive = false;
    this.magnetActive = false;
    this.rainbowActive = false;
    this.freezeTimer = 0;
    this.timeScale.value = 1;
    this.timeScale.target = 1;
    this.ui.setLives(this.lives, MAX_LIVES);
    this.ui.hidePowerup();
  }

  async start() {
    // BUG FIX: re-entrancy guard. Without this, double-clicking/tapping
    // "Start" (or restart) before the click handler's UI updates land
    // could fire start() twice, producing two concurrent countdowns and
    // two overlapping game sessions racing over the same state.
    if (this.state === STATE.COUNTDOWN || this.state === STATE.PLAYING) return;

    this.reset();
    this.state = STATE.COUNTDOWN;
    this.ui.hideHUD();
    await this.ui.playCountdown();

    // Guard against a pause/quit happening while the countdown promise
    // was in flight (e.g. tab was backgrounded mid-countdown).
    if (this.state !== STATE.COUNTDOWN) return;

    this.state = STATE.PLAYING;
    this.ui.showHUD();
    this.ui.setScore(0);
    this.audio.startMusic();
  }

  gameOver() {
    // BUG FIX: re-entrancy guard. Two objects could each try to end the
    // game in the same frame (e.g. a bomb slice and a lives-hit-zero miss
    // both resolving in one update()) — without this guard that replayed
    // the game-over stinger/animation and re-saved the high score twice.
    if (this.state === STATE.GAMEOVER) return;
    this.state = STATE.GAMEOVER;
    this.audio.stopMusic();
    this.audio.playGameOver();
    this.ui.hideHUD();
    this.ui.showGameOver({ score: this.score, highestCombo: this.highestCombo });
  }

  /** Freezes all gameplay logic without resetting anything (tab backgrounded, etc). */
  pause() {
    if (this.state !== STATE.PLAYING) return;
    this.state = STATE.PAUSED;
  }

  /** Resumes gameplay after pause(). */
  resume() {
    if (this.state !== STATE.PAUSED) return;
    this.state = STATE.PLAYING;
  }

  // ---------------- Difficulty scaling ----------------

  _updateDifficulty(dt) {
    this.elapsed += dt;
    // Level up roughly every 12 seconds of active play.
    this.level = 1 + Math.floor(this.elapsed / 12);
    this.spawnInterval = Math.max(0.35, 1.1 - this.level * 0.06);
  }

  // ---------------- Spawning ----------------

  _updateSpawning(dt) {
    if (this.freezeTimer > 0) return; // FREEZE power-up pauses new spawns
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = this.spawnInterval * randRange(0.7, 1.2);

    const bombChance = this.isFirstSpawn ? 0 : Math.min(0.06 + this.level * 0.01, 0.22);
    const powerupChance = 0.05;
    let goldenChance = Math.min(0.03 + this.level * 0.005, 0.12);
    if (this.activePowerup?.name === 'golden') goldenChance = 0.85;
    this.isFirstSpawn = false;

    const roll = Math.random();
    // Spawn 1-3 fruit at once at higher levels for more on-screen action.
    const burst = 1 + Math.min(2, Math.floor(this.level / 3));

    if (roll < bombChance) {
      this.fruits.spawnFromBottom({ kind: 'bomb', level: this.level });
    } else if (roll < bombChance + powerupChance) {
      this.fruits.spawnFromBottom({ kind: 'powerup', level: this.level });
    } else {
      for (let i = 0; i < burst; i++) {
        this.fruits.spawnFromBottom({ kind: 'fruit', level: this.level, goldenChance });
      }
    }
  }

  // ---------------- Combo handling ----------------

  _registerSlice() {
    if (this.comboTimer > 0) {
      this.comboCount++;
    } else {
      this.comboCount = 1;
    }
    this.comboTimer = COMBO_WINDOW;
    this.highestCombo = Math.max(this.highestCombo, this.comboCount);

    const label = comboLabelFor(this.comboCount);
    if (label) {
      this.comboBanner.trigger(label);
      this.audio.playCombo(this.comboCount);
      this.shake.add(0.35);
    }
  }

  _updateCombo(dt) {
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.comboCount = 0;
    }
  }

  // ---------------- Power-ups ----------------

  _activatePowerup(name) {
    this.audio.playPowerup();
    this.activePowerup = { name, timer: POWERUP_DURATION };

    switch (name) {
      case 'slowmo':
        this.timeScale.set(0.35);
        this.ui.showPowerup('SLOW MOTION');
        break;
      case 'doublescore':
        this.doubleScoreActive = true;
        this.ui.showPowerup('DOUBLE SCORE');
        break;
      case 'freeze':
        this.freezeTimer = POWERUP_DURATION;
        this.ui.showPowerup('FREEZE TIME');
        break;
      case 'magnet':
        this.magnetActive = true;
        this.ui.showPowerup('MAGNET');
        break;
      case 'rainbow':
        this.rainbowActive = true;
        this.ui.showPowerup('RAINBOW SWORD');
        break;
      case 'golden':
        this.ui.showPowerup('GOLDEN FRUITS');
        break;
    }
  }

  _updatePowerups(dt) {
    if (!this.activePowerup) return;
    this.activePowerup.timer -= dt;
    if (this.activePowerup.timer <= 0) {
      switch (this.activePowerup.name) {
        case 'slowmo': this.timeScale.set(1); break;
        case 'doublescore': this.doubleScoreActive = false; break;
        case 'magnet': this.magnetActive = false; break;
        case 'rainbow': this.rainbowActive = false; break;
      }
      this.activePowerup = null;
      this.ui.hidePowerup();
    }
    if (this.freezeTimer > 0) {
      this.freezeTimer -= dt;
    }
  }

  /** MAGNET power-up: gently pulls nearby fruit toward the fingertip. */
  _applyMagnet(dt) {
    if (!this.magnetActive || !this.hand.fingerTip) return;
    const { x: fx, y: fy } = this.hand.fingerTip;
    // PERF FIX: iterate the pool directly instead of `this.fruits.active`
    // (which allocates a new filtered array every frame — see same fix
    // in _handleSlicing below).
    for (const f of this.fruits.pool) {
      if (!f.alive || f.kind !== 'fruit') continue;
      const dx = fx - f.x, dy = fy - f.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist < 380) {
        const pull = (1 - dist / 380) * 900;
        f.vx += (dx / dist) * pull * dt;
        f.vy += (dy / dist) * pull * dt;
      }
    }
  }

  // ---------------- Slicing ----------------

  _handleSlicing() {
    const segments = this.hand.getTrailSegments();
    if (segments.length === 0) return;
    const sliceDir = getSliceDirection(segments);

    // PERF FIX: iterate the pool directly (no per-frame array allocation).
    for (const f of this.fruits.pool) {
      if (!f.alive || f.sliced) continue;
      const hit = segmentsHitCircle(segments, { x: f.x, y: f.y, radius: f.radius });
      if (!hit) continue;

      f.sliced = true;
      f.alive = false;

      if (f.kind === 'bomb') {
        this._onBombSliced(f);
        // BUG FIX: a single fast swipe can cross a bomb and other fruit
        // in the same frame. Once the bomb ends the run, stop processing
        // — otherwise fruit "sliced" after the fatal hit still scored
        // points/combo/particles despite the game already being over.
        if (this.state !== STATE.PLAYING) return;
      } else if (f.kind === 'powerup') {
        this._onPowerupSliced(f);
      } else {
        this._onFruitSliced(f, sliceDir);
      }
    }
  }

  _onFruitSliced(fruit, sliceDir) {
    this.audio.playSlice();
    this._registerSlice();
    this.fruits.spawnHalves(fruit, sliceDir);
    this.particles.burst(fruit.x, fruit.y, fruit.type.juice, fruit.golden ? 34 : 20);
    this.shake.add(0.12);

    let points = 10 * this.comboCount;
    if (fruit.golden) points *= 5;
    if (this.doubleScoreActive) points *= 2;

    this.score = Math.max(0, this.score + points);
    this.ui.setScore(this.score);
    this.floatingText.add(fruit.x, fruit.y, `+${points}`, fruit.golden ? '#ffd700' : '#ffffff');
  }

  _onPowerupSliced(fruit) {
    this.audio.playSlice();
    this.particles.burst(fruit.x, fruit.y, fruit.type.color, 24);
    this._activatePowerup(fruit.type.name);
    this.floatingText.add(fruit.x, fruit.y, fruit.type.label, fruit.type.color, 22);
  }

  _onBombSliced(fruit) {
    this.audio.playExplosion();
    this.particles.burst(fruit.x, fruit.y, '#ff4757', 60);
    this.shake.add(1);
    this.flash.trigger('#ff4757', 0.9);
    this.gameOver();
  }

  _handleMissedFruit() {
    for (const f of this.fruits.pool) {
      if (!f.alive || f.sliced || f.kind !== 'fruit') continue;
      if (f.y - f.radius > this.canvasSize.height) {
        f.alive = false;
        // BUG FIX: clamp at 0 and stop the loop the instant the game ends,
        // so a second fruit missed in the same frame can't push lives
        // negative or trigger a second, redundant gameOver() call.
        this.lives = Math.max(0, this.lives - 1);
        this.audio.playLifeLost();
        this.shake.add(0.25);
        this.ui.setLives(this.lives, MAX_LIVES);
        if (this.lives <= 0) {
          this.gameOver();
          return;
        }
      }
    }
  }

  // ---------------- Main update/draw ----------------

  update(dt) {
    if (this.state !== STATE.PLAYING) {
      // Still let ambient effects settle out on non-playing frames.
      this.shake.update(dt);
      this.flash.update(dt);
      return;
    }

    this.timeScale.update(dt);
    const scaledDt = dt * this.timeScale.value;

    this._updateDifficulty(this.freezeTimer > 0 ? 0 : scaledDt);
    this._updateSpawning(dt);
    this._updateCombo(dt);
    this._updatePowerups(dt);
    this._applyMagnet(dt);

    const worldDt = this.freezeTimer > 0 ? 0 : scaledDt;
    this.fruits.update(worldDt, 1);
    this.particles.update(scaledDt, 1);
    this.shake.update(dt);
    this.flash.update(dt);
    this.floatingText.update(dt);
    this.comboBanner.update(dt);

    this._handleSlicing();
    if (this.state !== STATE.PLAYING) return; // a bomb slice just ended the run this frame
    this._handleMissedFruit();
  }

  draw() {
    const { ctx, canvasSize } = this;
    ctx.clearRect(0, 0, canvasSize.width, canvasSize.height);

    ctx.save();
    const off = this.shake.getOffset();
    ctx.translate(canvasSize.width / 2 + off.x, canvasSize.height / 2 + off.y);
    ctx.rotate(off.rotation);
    ctx.translate(-canvasSize.width / 2, -canvasSize.height / 2);

    this.fruits.draw(ctx);
    this.particles.draw(ctx);
    this._drawSwordTrail(ctx);
    this.floatingText.draw(ctx);

    ctx.restore();

    this.flash.draw(ctx, canvasSize.width, canvasSize.height);
    this.comboBanner.draw(ctx, canvasSize.width, canvasSize.height);
  }

  _drawSwordTrail(ctx) {
    const trail = this.hand.trail;
    if (trail.length < 2) return;

    this.hueSpin = (this.hueSpin + 4) % 360;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 1; i < trail.length; i++) {
      const t = i / trail.length;
      const width = 4 + t * 14;
      const color = this.rainbowActive
        ? `hsl(${(this.hueSpin + i * 24) % 360}, 100%, 65%)`
        : `rgba(79, 247, 255, ${0.15 + t * 0.7})`;

      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.shadowColor = this.rainbowActive ? color : 'rgba(79,247,255,0.9)';
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
      ctx.lineTo(trail[i].x, trail[i].y);
      ctx.stroke();
    }

    // Fingertip glow marker so the player always has a clear focal point.
    const tip = trail[trail.length - 1];
    ctx.beginPath();
    ctx.fillStyle = this.rainbowActive ? `hsl(${this.hueSpin}, 100%, 70%)` : '#eafcff';
    ctx.shadowBlur = 24;
    ctx.arc(tip.x, tip.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export { STATE };
