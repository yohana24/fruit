// audio.js
// Every sound effect and the background music bed are synthesized with
// oscillators/noise buffers at runtime — no .mp3/.wav assets to ship,
// which keeps the whole game a handful of text files and truly offline.

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.muted = false;
    this.musicNodes = [];
    this.musicTimer = null;
  }

  /** Must be called after a user gesture (browsers block autoplay otherwise). */
  init() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ctx.createGain();
    this.master.gain.value = 1;
    this.master.connect(this.ctx.destination);

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.18;
    this.musicGain.connect(this.master);

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.9;
    this.sfxGain.connect(this.master);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 1;
    return this.muted;
  }

  _now() { return this.ctx.currentTime; }

  // ---------------- One-shot SFX ----------------

  _tone(freq, duration, { type = 'sine', gain = 0.4, sweepTo = null, delay = 0 } = {}) {
    if (!this.ctx) return;
    const t0 = this._now() + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (sweepTo !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(sweepTo, 1), t0 + duration);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  _noiseBurst(duration, { gain = 0.5, filterFreq = 1200, delay = 0 } = {}) {
    if (!this.ctx) return;
    const t0 = this._now() + delay;
    const bufferSize = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + duration);

    src.connect(filter).connect(g).connect(this.sfxGain);
    src.start(t0);
  }

  playSlice() {
    // Quick high-pitched whoosh-swish, slightly randomized so repeated slices don't sound robotic.
    const base = 900 + Math.random() * 300;
    this._tone(base, 0.12, { type: 'sawtooth', gain: 0.18, sweepTo: base * 0.3 });
    this._noiseBurst(0.09, { gain: 0.22, filterFreq: 4000 });
  }

  playCombo(comboCount) {
    // Rising arpeggio — higher combos get more/faster notes.
    const notes = [523, 659, 784, 988, 1175];
    const count = Math.min(2 + comboCount, notes.length);
    for (let i = 0; i < count; i++) {
      this._tone(notes[i], 0.16, { type: 'triangle', gain: 0.22, delay: i * 0.06 });
    }
  }

  playExplosion() {
    this._noiseBurst(0.6, { gain: 0.9, filterFreq: 500 });
    this._tone(80, 0.5, { type: 'square', gain: 0.5, sweepTo: 30 });
  }

  playGameOver() {
    const notes = [392, 349, 293, 220];
    notes.forEach((f, i) => this._tone(f, 0.5, { type: 'sine', gain: 0.3, delay: i * 0.22 }));
  }

  playMenuClick() {
    this._tone(600, 0.08, { type: 'square', gain: 0.15, sweepTo: 900 });
  }

  playPowerup() {
    this._tone(500, 0.3, { type: 'sine', gain: 0.25, sweepTo: 1200 });
  }

  playLifeLost() {
    this._tone(220, 0.3, { type: 'sawtooth', gain: 0.3, sweepTo: 90 });
  }

  // ---------------- Background music (procedural ambient loop) ----------------

  startMusic() {
    if (!this.ctx || this.musicTimer) return;
    const scale = [220, 246.94, 277.18, 329.63, 369.99, 415.3]; // A minor-ish pentatonic-ish bed
    let step = 0;

    const playStep = () => {
      const freq = scale[step % scale.length];
      const t0 = this._now();
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq / 2;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.5, t0 + 0.4);
      g.gain.linearRampToValueAtTime(0, t0 + 1.6);
      osc.connect(g).connect(this.musicGain);
      osc.start(t0);
      osc.stop(t0 + 1.7);
      step++;
    };

    playStep();
    this.musicTimer = setInterval(playStep, 1500);
  }

  stopMusic() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
  }
}
