// ui.js
// All DOM-based UI (menus, HUD, overlays) lives here so game.js only ever
// deals with gameplay state and calls simple methods like ui.setScore(n).

const BEST_SCORE_KEY = 'fruitNinjaHandTracking.bestScore';

export class UI {
  constructor() {
    this.el = {
      menu: document.getElementById('menu-screen'),
      instructions: document.getElementById('instructions-screen'),
      highscore: document.getElementById('highscore-screen'),
      gameover: document.getElementById('gameover-screen'),
      error: document.getElementById('error-screen'),
      errorMessage: document.getElementById('error-message'),
      hud: document.getElementById('hud'),
      hudScore: document.getElementById('hud-score-value'),
      hudLives: document.getElementById('hud-lives'),
      hudPowerup: document.getElementById('hud-powerup'),
      countdownOverlay: document.getElementById('countdown-overlay'),
      countdownText: document.getElementById('countdown-text'),
      cameraStatus: document.getElementById('camera-status'),
      highscoreValue: document.getElementById('highscore-value'),
      finalScore: document.getElementById('final-score'),
      finalCombo: document.getElementById('final-combo'),
      finalBest: document.getElementById('final-best'),
      btnStart: document.getElementById('btn-start'),
      btnInstructions: document.getElementById('btn-instructions'),
      btnInstructionsBack: document.getElementById('btn-instructions-back'),
      btnHighscore: document.getElementById('btn-highscore'),
      btnHighscoreBack: document.getElementById('btn-highscore-back'),
      btnFullscreen: document.getElementById('btn-fullscreen'),
      btnCamera: document.getElementById('btn-camera'),
      btnSound: document.getElementById('btn-sound'),
      btnRestart: document.getElementById('btn-restart'),
      btnMenu: document.getElementById('btn-menu'),
    };
    this._displayScore = 0;
  }

  // ---------------- Screen visibility ----------------

  showMenu() { this._show(this.el.menu); }
  hideMenu() { this._hide(this.el.menu); }
  showInstructions() { this._show(this.el.instructions); }
  hideInstructions() { this._hide(this.el.instructions); }
  showHighscore() {
    this.el.highscoreValue.textContent = this.getBestScore();
    this._show(this.el.highscore);
  }
  hideHighscore() { this._hide(this.el.highscore); }

  showFatalError(message) {
    this.el.errorMessage.textContent = message;
    this._show(this.el.error);
  }

  _show(el) { el.classList.remove('hidden'); }
  _hide(el) { el.classList.add('hidden'); }

  setCameraStatus(text, state) {
    this.el.cameraStatus.textContent = text;
    this.el.cameraStatus.classList.remove('error', 'ready');
    if (state) this.el.cameraStatus.classList.add(state);
  }

  // ---------------- Countdown ----------------

  async playCountdown() {
    const steps = ['3', '2', '1', 'GO!'];
    this._show(this.el.countdownOverlay);
    for (const step of steps) {
      this.el.countdownText.textContent = step;
      this.el.countdownText.style.animation = 'none';
      // Force reflow so the CSS pop animation restarts on each step.
      void this.el.countdownText.offsetWidth;
      this.el.countdownText.style.animation = '';
      await wait(850);
    }
    this._hide(this.el.countdownOverlay);
  }

  // ---------------- HUD ----------------

  showHUD() { this._show(this.el.hud); }
  hideHUD() { this._hide(this.el.hud); }

  setScore(score) {
    this.el.hudScore.textContent = Math.floor(score);
    this.el.hudScore.classList.remove('pop');
    void this.el.hudScore.offsetWidth;
    this.el.hudScore.classList.add('pop');
  }

  setLives(lives, maxLives) {
    this.el.hudLives.innerHTML = '';
    for (let i = 0; i < maxLives; i++) {
      const span = document.createElement('span');
      span.className = 'life' + (i >= lives ? ' lost' : '');
      span.textContent = '❤️';
      this.el.hudLives.appendChild(span);
    }
  }

  showPowerup(label) {
    this.el.hudPowerup.textContent = label;
    this._show(this.el.hudPowerup);
  }
  hidePowerup() { this._hide(this.el.hudPowerup); }

  // ---------------- Game over ----------------

  showGameOver({ score, highestCombo }) {
    const best = this.getBestScore();
    const isNewBest = score > best;
    if (isNewBest) this.setBestScore(score);

    this.el.finalScore.textContent = Math.floor(score);
    this.el.finalCombo.textContent = highestCombo >= 2 ? `x${highestCombo}` : '—';
    this.el.finalBest.textContent = Math.floor(isNewBest ? score : best);
    this._show(this.el.gameover);
  }
  hideGameOver() { this._hide(this.el.gameover); }

  // ---------------- High score persistence ----------------

  getBestScore() {
    return Number(localStorage.getItem(BEST_SCORE_KEY) || 0);
  }
  setBestScore(score) {
    localStorage.setItem(BEST_SCORE_KEY, String(Math.floor(score)));
  }

  // ---------------- Toggle button states ----------------

  setFullscreenActive(active) { this.el.btnFullscreen.classList.toggle('active', active); }
  setCameraPreviewActive(active) { this.el.btnCamera.classList.toggle('active', active); }
  setSoundMuted(muted) {
    this.el.btnSound.classList.toggle('muted', muted);
    this.el.btnSound.textContent = muted ? '🔇' : '🔊';
  }
}

function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
