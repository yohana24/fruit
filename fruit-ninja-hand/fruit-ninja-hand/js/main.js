// main.js
// Bootstraps the whole game: sets up the canvas, requests the camera,
// loads the hand tracker, wires menu buttons, and runs the render loop.

import { Camera } from './camera.js';
import { HandTracker } from './handtracker.js';
import { UI } from './ui.js';
import { AudioManager } from './audio.js';
import { Game, STATE } from './game.js';

const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');
const videoEl = document.getElementById('webcam');

const canvasSize = { width: window.innerWidth, height: window.innerHeight };

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvasSize.width = window.innerWidth;
  canvasSize.height = window.innerHeight;
  canvas.width = canvasSize.width * dpr;
  canvas.height = canvasSize.height * dpr;
  canvas.style.width = `${canvasSize.width}px`;
  canvas.style.height = `${canvasSize.height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

const ui = new UI();
const audio = new AudioManager();

let camera, handTracker, game;
let cameraPreviewOn = false;
let lastFrameTime = performance.now();

async function bootstrap() {
  try {
    ui.setCameraStatus('Requesting camera access…');
    camera = new Camera(videoEl);
    await camera.start();
    ui.setCameraStatus('Loading hand-tracking model…');

    handTracker = new HandTracker(videoEl, canvasSize);
    await handTracker.init();

    ui.setCameraStatus('Ready — show your hand to the camera!', 'ready');

    game = new Game(ctx, canvasSize, handTracker, ui, audio);

    wireMenu();
    requestAnimationFrame(loop);
  } catch (err) {
    console.error(err);
    ui.setCameraStatus('Camera / model failed to load.', 'error');
    ui.showFatalError(
      `${err.message}\n\nMake sure you allowed camera access and that ` +
      `the MediaPipe model files exist under lib/mediapipe/ (see lib/mediapipe/README.txt).`
    );
  }
}

function wireMenu() {
  const { el } = ui;

  el.btnStart.addEventListener('click', async () => {
    audio.init();
    audio.playMenuClick();
    ui.hideMenu();
    await game.start();
  });

  el.btnInstructions.addEventListener('click', () => {
    audio.init(); audio.playMenuClick();
    ui.showInstructions();
  });
  el.btnInstructionsBack.addEventListener('click', () => {
    audio.playMenuClick();
    ui.hideInstructions();
  });

  el.btnHighscore.addEventListener('click', () => {
    audio.init(); audio.playMenuClick();
    ui.showHighscore();
  });
  el.btnHighscoreBack.addEventListener('click', () => {
    audio.playMenuClick();
    ui.hideHighscore();
  });

  el.btnFullscreen.addEventListener('click', () => {
    audio.init(); audio.playMenuClick();
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.();
      ui.setFullscreenActive(true);
    } else {
      document.exitFullscreen?.();
      ui.setFullscreenActive(false);
    }
  });

  el.btnCamera.addEventListener('click', () => {
    audio.init(); audio.playMenuClick();
    cameraPreviewOn = !cameraPreviewOn;
    camera.setPreviewVisible(cameraPreviewOn);
    ui.setCameraPreviewActive(cameraPreviewOn);
  });

  el.btnSound.addEventListener('click', () => {
    audio.init();
    const muted = audio.toggleMute();
    ui.setSoundMuted(muted);
    if (!muted) audio.playMenuClick();
  });

  el.btnRestart.addEventListener('click', async () => {
    audio.playMenuClick();
    ui.hideGameOver();
    await game.start();
  });

  el.btnMenu.addEventListener('click', () => {
    audio.playMenuClick();
    ui.hideGameOver();
    ui.showMenu();
    game.state = STATE.MENU;
  });

  document.addEventListener('fullscreenchange', () => {
    ui.setFullscreenActive(!!document.fullscreenElement);
  });

  // Debug overlay toggle (per-fruit lifecycle state) — press `.
  document.addEventListener('keydown', (e) => {
    if (e.key === '`' && game) game.toggleDebug();
  });

  // BUG FIX: wire the previously-unreachable PAUSED state to tab
  // visibility. Without this, backgrounding the tab mid-game kept
  // gameplay logic ticking (spawns, physics, missed-fruit life loss)
  // using a clamped-but-live dt, and produced a large-dt lag spike the
  // instant the tab regained focus.
  document.addEventListener('visibilitychange', () => {
    if (!game) return;
    if (document.hidden) {
      game.pause();
    } else {
      game.resume();
      // Don't let the single frame after resuming simulate the entire
      // time spent away — resync the clock first.
      lastFrameTime = performance.now();
    }
  });
}

function loop(now) {
  requestAnimationFrame(loop);

  const dt = Math.min((now - lastFrameTime) / 1000, 1 / 20); // clamp huge gaps (tab switches)
  lastFrameTime = now;

  handTracker.update(now);
  game.update(dt);
  game.draw();
}

bootstrap();
