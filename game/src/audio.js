// Lantern Skies sound bank — every sound is synthesised with WebAudio,
// no audio files and no network requests. The engine is a low sawtooth
// through a low-pass filter whose pitch follows the throttle; ring chimes
// climb a pentatonic ladder as the combo grows, so a clean run literally
// sounds like a melody being lit lantern by lantern.

const PENTA = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.7, 1318.5];

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.engine = null;
    this.engineGain = null;
    this.muted = false;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      osc.frequency.value = 58;
      filter.type = 'lowpass';
      filter.frequency.value = 230;
      gain.gain.value = 0.016;
      osc.connect(filter).connect(gain).connect(this.ctx.destination);
      osc.start();
      this.engine = osc;
      this.engineGain = gain;
      // A soft wind bed: filtered noise that swells with airspeed.
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const noise = this.ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 640;
      bp.Q.value = 0.6;
      const ng = this.ctx.createGain();
      ng.gain.value = 0.0;
      noise.connect(bp).connect(ng).connect(this.ctx.destination);
      noise.start();
      this.windGain = ng;
    } catch (e) {
      this.ctx = null; // sound is a garnish, never a gate
    }
  }

  setEngine(throttle, speed) {
    if (!this.ctx || !this.engine) return;
    this.engine.frequency.value = 42 + throttle * 58;
    if (this.windGain) {
      this.windGain.gain.value = this.muted ? 0 : Math.max(0, (speed - 120) / 9000);
    }
  }

  toggleMute() {
    this.ensure();
    this.muted = !this.muted;
    if (this.engineGain) this.engineGain.gain.value = this.muted ? 0 : 0.016;
    return this.muted;
  }

  tone(freq, dur = 0.5, vol = 0.11, type = 'sine', when = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  ring(combo, perfect) {
    const base = PENTA[Math.min(combo, PENTA.length - 1)];
    this.tone(base, 0.55, 0.12);
    this.tone(base * 2, 0.4, 0.05);
    if (perfect) {
      this.tone(base * 1.5, 0.6, 0.09, 'sine', 0.09);
      this.tone(base * 3, 0.7, 0.05, 'sine', 0.18);
    }
  }

  miss() {
    this.tone(196, 0.45, 0.09, 'triangle');
    this.tone(147, 0.55, 0.07, 'triangle', 0.1);
  }

  stallBeep() {
    this.tone(1180, 0.09, 0.035, 'square');
  }

  touchdown(grade) {
    const notes = grade === 'S' || grade === 'A'
      ? [523.25, 659.25, 783.99, 1046.5]
      : [392, 523.25, 659.25];
    notes.forEach((f, i) => this.tone(f, 0.7, 0.1, 'sine', i * 0.13));
  }

  crash() {
    this.tone(82, 0.8, 0.16, 'sawtooth');
    this.tone(55, 1.0, 0.12, 'triangle', 0.08);
  }
}
