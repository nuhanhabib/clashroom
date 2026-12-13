// All game sounds are generated with the Web Audio API (no audio files needed).

class SoundBoard {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.recordDest = null;
    this.noise = null;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 0.5;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  // A MediaStream of game audio, for the clip recorder.
  recordStream() {
    if (!this.ctx) return null;
    if (!this.recordDest) {
      this.recordDest = this.ctx.createMediaStreamDestination();
      this.master.connect(this.recordDest);
    }
    return this.recordDest.stream;
  }

  _env(node, t, peak, attack, decay) {
    node.gain.setValueAtTime(0.0001, t);
    node.gain.exponentialRampToValueAtTime(peak, t + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  _tone(freq, dur, type = 'sine', peak = 0.3, endFreq = null, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    this._env(g, t, peak, 0.005, dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  _noise(dur, filterFreq, peak, delay = 0, q = 0.7) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(filterFreq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(200, filterFreq / 6), t + dur);
    f.Q.value = q;
    const g = this.ctx.createGain();
    this._env(g, t, peak, 0.002, dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  shot() {
    this._noise(0.16, 5000, 0.9);
    this._tone(140, 0.12, 'triangle', 0.5, 45);
  }
  empty() { this._tone(1800, 0.03, 'square', 0.12); }
  reload() {
    this._noise(0.05, 3000, 0.4, 0);
    this._tone(900, 0.04, 'square', 0.1, 600, 0.02);
    this._noise(0.06, 2500, 0.5, 0.9);
    this._tone(700, 0.05, 'square', 0.12, 1100, 1.6);
  }
  hit() { this._tone(1500, 0.06, 'sine', 0.25); }
  headshot() { this._tone(1700, 0.05, 'sine', 0.3); this._tone(2300, 0.08, 'sine', 0.3, null, 0.06); }
  hurt() { this._tone(120, 0.25, 'sawtooth', 0.35, 60); this._noise(0.12, 900, 0.4); }
  beep(high = false) { this._tone(high ? 1320 : 880, high ? 0.35 : 0.15, 'square', 0.18); }
  down() { this._tone(400, 0.6, 'sawtooth', 0.3, 80); }
  win() { [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.25, 'triangle', 0.25, null, i * 0.15)); }
}

export const sound = new SoundBoard();

export function vibrate(pattern) {
  try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* not supported */ }
}
