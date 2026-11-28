// Retro Web Audio Synthesizer (Safari / WebKit Hardened)
import { clamp } from './constants.js';

export class RetroAvionicsAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engOsc = null;
    this.engGain = null;
    this.engFilter = null;
    this.irOsc1 = null;
    this.irOsc2 = null;
    this.irGain = null;
    this.rwrTimer = 0;
  }

  init() {
    try {
      if (this.ctx) {
        if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
          const p = this.ctx.resume();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
        return;
      }
      const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
      if (!AC) return;
      this.ctx = new AC();

      if (this.ctx.state !== 'running' && typeof this.ctx.resume === 'function') {
        const p = this.ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }

      // Continuous Pixel Engine Rumble
      this.engOsc = this.ctx.createOscillator();
      const engFilter = this.ctx.createBiquadFilter();
      this.engGain = this.ctx.createGain();
      this.engOsc.type = 'sawtooth';
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 220;
      this.engGain.gain.value = 0.0001;
      this.engOsc.connect(engFilter);
      engFilter.connect(this.engGain);
      this.engGain.connect(this.ctx.destination);
      this.engOsc.start(0);
      this.engFilter = engFilter;

      // Continuous IR Seeker Growl / Lock Tone Generator
      this.irOsc1 = this.ctx.createOscillator();
      this.irOsc2 = this.ctx.createOscillator();
      this.irGain = this.ctx.createGain();
      this.irOsc1.type = 'sawtooth';
      this.irOsc2.type = 'square';
      this.irGain.gain.value = 0.0001;
      this.irOsc1.connect(this.irGain);
      this.irOsc2.connect(this.irGain);
      this.irGain.connect(this.ctx.destination);
      this.irOsc1.start(0);
      this.irOsc2.start(0);
    } catch (err) {
      // Safeguard if Safari blocks audio before first gesture
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted && this.ctx && this.ctx.state === 'running') {
      try {
        this.engGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.03);
        this.irGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.03);
      } catch (e) {}
    }
    return this.muted;
  }

  updateContinuous(active, throttle, isJet, irState, rwrState, dt, timeSec) {
    if (!this.ctx || this.ctx.state !== 'running' || !this.engGain || !this.irGain) return;
    try {
      const now = this.ctx.currentTime;
      if (!active || this.muted) {
        this.engGain.gain.setTargetAtTime(0.0001, now, 0.05);
        this.irGain.gain.setTargetAtTime(0.0001, now, 0.05);
        return;
      }

      const t = clamp(throttle / 110, 0, 1.3);
      if (isJet) {
        this.engOsc.type = 'sawtooth';
        this.engOsc.frequency.setTargetAtTime(85 + t * 165, now, 0.06);
        this.engFilter.frequency.setTargetAtTime(240 + t * 650, now, 0.06);
        this.engGain.gain.setTargetAtTime(0.018 + t * 0.025, now, 0.06);
      } else {
        this.engOsc.type = 'square';
        this.engOsc.frequency.setTargetAtTime(38 + t * 58, now, 0.06);
        this.engFilter.frequency.setTargetAtTime(160 + t * 240, now, 0.06);
        this.engGain.gain.setTargetAtTime(0.02 + t * 0.024, now, 0.06);
      }

      if (irState === 2) {
        const warble = Math.sin(timeSec * 48) > 0 ? 1040 : 880;
        this.irOsc1.frequency.setTargetAtTime(warble, now, 0.01);
        this.irOsc2.frequency.setTargetAtTime(warble * 0.5, now, 0.01);
        this.irGain.gain.setTargetAtTime(0.026, now, 0.02);
      } else if (irState === 1) {
        const grit = 115 + Math.sin(timeSec * 75) * 22;
        this.irOsc1.frequency.setTargetAtTime(grit, now, 0.015);
        this.irOsc2.frequency.setTargetAtTime(grit * 1.48, now, 0.015);
        this.irGain.gain.setTargetAtTime(0.012, now, 0.03);
      } else {
        this.irGain.gain.setTargetAtTime(0.0001, now, 0.03);
      }

      this.rwrTimer -= dt;
      if (rwrState === 3 && this.rwrTimer <= 0) {
        this.rwrTimer = 0.16;
        this.beep(Math.sin(timeSec * 22) > 0 ? 1680 : 1180, 0.09, 0.055, 'square');
      } else if (rwrState === 2 && this.rwrTimer <= 0) {
        this.rwrTimer = 0.42;
        this.beep(1320, 0.12, 0.032, 'sine');
      } else if (rwrState === 1 && this.rwrTimer <= 0) {
        this.rwrTimer = 1.35;
        this.beep(1050, 0.045, 0.018, 'sine');
      }
    } catch (e) {}
  }

  beep(freq, dur, vol = 0.05, type = 'square') {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(Math.max(20, freq), now);
      g.gain.setValueAtTime(Math.max(0.001, vol), now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now);
      o.stop(now + dur + 0.01);
    } catch (e) {}
  }

  playCannon() {
    if (this.muted) return;
    this.init();
    if (!this.ctx || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'square';
      o.frequency.setValueAtTime(250 + Math.random() * 50, now);
      o.frequency.exponentialRampToValueAtTime(58, now + 0.055);
      g.gain.setValueAtTime(0.065, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now);
      o.stop(now + 0.065);
    } catch (e) {}
  }

  playMissileLaunch(isSarh = false) {
    if (this.muted) return;
    this.init();
    if (!this.ctx || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * 0.36));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 0.6);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(isSarh ? 550 : 800, now);
      flt.frequency.exponentialRampToValueAtTime(2100, now + 0.32);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      src.connect(flt);
      flt.connect(g);
      g.connect(this.ctx.destination);
      src.start(now);
    } catch (e) {}
  }

  playFlarePop() {
    if (this.muted || !this.ctx) return;
    this.beep(520, 0.06, 0.05, 'triangle');
  }

  playExplosion(big = true) {
    if (this.muted) return;
    this.init();
    if (!this.ctx || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const dur = big ? 0.48 : 0.2;
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(big ? 420 : 750, now);
      flt.frequency.exponentialRampToValueAtTime(85, now + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(big ? 0.2 : 0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(this.ctx.destination);
      src.start(now);
    } catch (e) {}
  }

  playEject() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    this.beep(320, 0.09, 0.07, 'sawtooth');
    setTimeout(() => this.beep(640, 0.14, 0.06, 'triangle'), 90);
  }

  playRepairChime() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    [523, 659, 784, 1046].forEach((f, idx) => {
      setTimeout(() => this.beep(f, 0.11, 0.05, 'square'), idx * 65);
    });
  }

  playNavalCannon(heavy = true) {
    if (this.muted) return;
    this.init();
    if (!this.ctx || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const dur = heavy ? 0.32 : 0.18;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(heavy ? 128 : 185, now);
      o.frequency.exponentialRampToValueAtTime(34, now + dur);
      g.gain.setValueAtTime(heavy ? 0.18 : 0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now);
      o.stop(now + dur + 0.01);
    } catch (e) {}
  }

  playTorpedoLaunch() {
    if (this.muted) return;
    this.init();
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.beep(280, 0.14, 0.06, 'sine');
    setTimeout(() => this.beep(190, 0.18, 0.05, 'triangle'), 70);
  }

  playBombDrop() {
    if (this.muted) return;
    this.init();
    if (!this.ctx || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(640, now);
      o.frequency.exponentialRampToValueAtTime(220, now + 0.24);
      g.gain.setValueAtTime(0.05, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now);
      o.stop(now + 0.26);
    } catch (e) {}
  }

  playSonarPing() {
    if (this.muted) return;
    this.init();
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.beep(1480, 0.12, 0.04, 'sine');
  }
}

export const audio = new RetroAvionicsAudio();
