// Small synthesised sound set (no recorded assets): thruster hiss, warning tone, latch thuds.

export class GameAudio {
  constructor(settings) { this.settings = settings; this.ctx = null; this.beepT = 0; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    try {
      const C = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
      this.master = C.createGain(); this.master.connect(C.destination);
      const len = C.sampleRate * 2, buf = C.createBuffer(1, len, C.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
      const src = C.createBufferSource(); src.buffer = buf; src.loop = true;
      const bp = C.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 0.6;
      this.hiss = C.createGain(); this.hiss.gain.value = 0;
      src.connect(bp); bp.connect(this.hiss); this.hiss.connect(this.master); src.start();
    } catch (e) { this.ctx = null; }
  }
  update(thrust, alarm, dt) {
    if (!this.ctx) return;
    this.master.gain.value = this.settings.volume;
    this.hiss.gain.setTargetAtTime(thrust * 0.35, this.ctx.currentTime, 0.03);
    this.beepT -= dt;
    if (alarm > 0 && this.beepT <= 0) { this.tone(alarm > 1 ? 1320 : 880, 0.09, 0.18); this.beepT = alarm > 1 ? 0.22 : 0.6; }
  }
  tone(freq, dur, vol = 0.2, type = 'square') {
    if (!this.ctx) return;
    const C = this.ctx, o = C.createOscillator(), g = C.createGain();
    o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(vol, C.currentTime); g.gain.exponentialRampToValueAtTime(0.001, C.currentTime + dur);
    o.connect(g); g.connect(this.master); o.start(); o.stop(C.currentTime + dur + 0.02);
  }
  thud(strength = 1) {
    if (!this.ctx) return;
    const C = this.ctx, o = C.createOscillator(), g = C.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(110, C.currentTime); o.frequency.exponentialRampToValueAtTime(38, C.currentTime + 0.25);
    g.gain.setValueAtTime(0.7 * strength, C.currentTime); g.gain.exponentialRampToValueAtTime(0.001, C.currentTime + 0.35);
    o.connect(g); g.connect(this.master); o.start(); o.stop(C.currentTime + 0.4);
    const n = C.createBufferSource(); n.buffer = this.noise; const ng = C.createGain();
    ng.gain.setValueAtTime(0.25 * strength, C.currentTime); ng.gain.exponentialRampToValueAtTime(0.001, C.currentTime + 0.12);
    n.connect(ng); ng.connect(this.master); n.start(); n.stop(C.currentTime + 0.15);
  }
  crash() { this.thud(1.6); if (this.ctx) { const n = this.ctx.createBufferSource(); n.buffer = this.noise; const g = this.ctx.createGain(); g.gain.setValueAtTime(0.8, this.ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 1.2); n.connect(g); g.connect(this.master); n.start(); n.stop(this.ctx.currentTime + 1.3); } }
  chime() { this.tone(660, 0.18, 0.15, 'sine'); setTimeout(() => this.tone(990, 0.3, 0.15, 'sine'), 160); }
}
