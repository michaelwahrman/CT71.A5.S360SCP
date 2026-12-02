/* CT71.A5.S360SCP — sound: the CPU's clicks (one per cycle, in time with the lamps), the panel's switches, buttons and relays,
 * and a blower hum. A small software synth (no samples, nothing from outside), so the movie recorder renders exactly
 * the same sound, locked to the picture. The Speaker class is the CT55.A7 / CT65 one (live pull, or a queue while filming).
 * (c) 2026 Michael Wahrman. All rights reserved.
 */
'use strict';
(function (global) {
  const SR = 48000;
  const MAXV = 64;

  // click recipes: excitation length (ms), two resonances (Hz) with their damping, their mix, a second "bounce" hit
  const KINDS = {
    tick:   { ex: 0.25, f1: [2600, 3900], d1: 0.08, f2: [620, 820], d2: 0.12, m2: 0.55, bounce: [0.0015, 0.0035, 0.35], len: 0.035, g: 0.55 },
    switch: { ex: 0.4, f1: [2800, 3400], d1: 0.06, f2: [1000, 1300], d2: 0.09, m2: 0.7, bounce: [0.005, 0.007, 0.6], len: 0.05, g: 0.75 },
    button: { ex: 0.8, f1: [1600, 2000], d1: 0.09, f2: [380, 480], d2: 0.08, m2: 1.0, bounce: [0.004, 0.006, 0.4], len: 0.06, g: 0.85 },
    detent: { ex: 0.2, f1: [4000, 4600], d1: 0.07, f2: [1400, 1600], d2: 0.1, m2: 0.4, bounce: null, len: 0.03, g: 0.45 },
    relay:  { ex: 0.9, f1: [1300, 1700], d1: 0.05, f2: [260, 340], d2: 0.06, m2: 1.2, bounce: [0.008, 0.011, 0.7], len: 0.09, g: 1.0 },
    power:  { ex: 2.0, f1: [900, 1100], d1: 0.05, f2: [95, 125], d2: 0.035, m2: 6, bounce: [0.012, 0.016, 0.8], len: 0.25, g: 1.0 },
  };

  class Synth {
    constructor() {
      this.v = []; this.muted = false; this.volume = 0.7; this.fanTarget = 0.15; this.fanOn = 1; this.fan = 0;
      this.seed = 12345; this.fz = { lp: 0, lp2: 0, bl: 0, bb: 0, ph: 0 };
    }
    rnd() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }
    voice(kind, gain, pan, delay) {
      const K = KINDS[kind]; if (!K) return;
      if (this.v.length >= MAXV) this.v.shift();
      const f1 = K.f1[0] + this.rnd() * (K.f1[1] - K.f1[0]), f2 = K.f2[0] + this.rnd() * (K.f2[1] - K.f2[0]);
      this.v.push({ age: -Math.round(delay * SR), ex: K.ex / 1000 * SR, F1: 2 * Math.sin(Math.PI * f1 / SR), F2: 2 * Math.sin(Math.PI * f2 / SR), d1: K.d1, d2: K.d2, m2: K.m2,
        len: K.len * SR, g: gain * K.g, pl: Math.cos((pan + 1) * Math.PI / 4) * 1.41, pr: Math.sin((pan + 1) * Math.PI / 4) * 1.41,
        l1: 0, b1: 0, l2: 0, b2: 0 });
      if (K.bounce && this.rnd() < 0.85) {
        const dl = K.bounce[0] + this.rnd() * (K.bounce[1] - K.bounce[0]);
        const b = Object.assign({}, this.v[this.v.length - 1], { age: -Math.round((delay + dl) * SR), g: gain * K.g * K.bounce[2], l1: 0, b1: 0, l2: 0, b2: 0 });
        if (this.v.length < MAXV) this.v.push(b);
      }
    }
    /** events from the machine: {at, kind, gain, pan, n} */
    push(events) {
      for (const e of events) {
        const g = Math.max(0, Math.min(1.2, e.gain));
        if (e.kind === 'burst') { const n = 4 + Math.min(10, (e.n / 30) | 0); for (let i = 0; i < n; i++) this.voice('tick', g * (0.5 + 0.5 * this.rnd()), e.pan + (this.rnd() - 0.5) * 0.4, e.at + i * 0.006 + this.rnd() * 0.004); continue; }
        this.voice(e.kind, g, e.pan, e.at);
        // a busy cycle: a few more contacts closing just after the first
        if (e.kind === 'tick' && e.n > 40) { const extra = Math.min(3, (e.n / 60) | 0); for (let i = 0; i < extra; i++) this.voice('tick', g * 0.35, e.pan + (this.rnd() - 0.5) * 0.8, e.at + 0.002 + this.rnd() * 0.006); }
      }
    }
    setPower(on) { this.fanOn = on ? 1 : 0; }
    /** n samples -> planar stereo Float32Array(2n) */
    render(n) {
      const out = new Float32Array(2 * n);
      const vol = this.muted ? 0 : this.volume;
      for (let vi = this.v.length - 1; vi >= 0; vi--) {
        const q = this.v[vi];
        for (let s = 0; s < n; s++) {
          const a = q.age++; if (a < 0) continue; if (a > q.len) break;
          const x = a < q.ex ? (this.rnd() * 2 - 1) * Math.exp(-a / (q.ex * 0.35)) + (a === 0 ? 1 : 0) : 0;
          // two Chamberlin state-variable band-passes: the contact's ring and the body's thock
          q.l1 += q.F1 * q.b1; let h = x - q.l1 - q.d1 * q.b1; q.b1 += q.F1 * h;
          q.l2 += q.F2 * q.b2; h = x - q.l2 - q.d2 * q.b2; q.b2 += q.F2 * h;
          const y = (q.b1 * 1.1 + q.b2 * 0.75 * q.m2) * q.g * vol;
          out[s] += y * q.pl; out[n + s] += y * q.pr;
        }
        if (q.age > q.len) this.v.splice(vi, 1);
      }
      // the blower: rumbling noise and a little mains hum, spinning up and down with the power
      const Z = this.fz, kf = 1 - Math.exp(-1 / (SR * 1.6)), fanVol = this.muted ? 0 : this.fanTarget * 0.5;
      const F = 2 * Math.sin(Math.PI * 140 / SR);
      for (let s = 0; s < n; s++) {
        this.fan += (this.fanOn - this.fan) * kf;
        if (fanVol <= 0 || this.fan < 1e-4) continue;
        const w = this.rnd() * 2 - 1;
        Z.lp += (w - Z.lp) * 0.06; Z.lp2 += (Z.lp - Z.lp2) * 0.06;
        Z.bl += F * Z.bb; const hh = w - Z.bl - 0.15 * Z.bb; Z.bb += F * hh;
        Z.ph += (60 * (0.4 + 0.6 * this.fan)) / SR; if (Z.ph > 1) Z.ph -= 1;
        const hum = Math.sin(2 * Math.PI * Z.ph) * 0.05 + Math.sin(4 * Math.PI * Z.ph) * 0.03 + Math.sin(6 * Math.PI * Z.ph) * 0.012;
        const y = (Z.lp2 * 1.4 + Z.bb * 0.05 + hum) * fanVol * this.fan;
        out[s] += y; out[n + s] += y * 0.96;
      }
      for (let i = 0; i < 2 * n; i++) out[i] = Math.tanh(out[i] * 1.3);
      return out;
    }
  }

  /** speakers: real-time pull when live; a queue fed by the movie frames while recording (from CT55.A7 / CT65) */
  class Speaker {
    constructor(synth) { this.synth = synth; this.ctx = null; this.mode = 'live'; this.q = []; this.qLen = 0; this.qOff = 0; }
    get running() { return !!this.ctx && this.ctx.state === 'running'; }
    start() {
      if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
      const AC = global.AudioContext || global.webkitAudioContext; if (!AC) return;
      try { this.ctx = new AC({ sampleRate: SR }); } catch { this.ctx = new AC(); }
      const node = this.ctx.createScriptProcessor(1024, 0, 2);
      node.onaudioprocess = (e) => {
        const L = e.outputBuffer.getChannelData(0), R = e.outputBuffer.getChannelData(1), n = L.length;
        if (this.mode === 'live') { const b = this.synth.render(n); L.set(b.subarray(0, n)); R.set(b.subarray(n)); return; }
        let w = 0;
        while (w < n && this.q.length) {
          const b = this.q[0], bn = b.length / 2, take = Math.min(n - w, bn - this.qOff);
          L.set(b.subarray(this.qOff, this.qOff + take), w); R.set(b.subarray(bn + this.qOff, bn + this.qOff + take), w);
          w += take; this.qOff += take; this.qLen -= take;
          if (this.qOff >= bn) { this.q.shift(); this.qOff = 0; }
        }
        for (; w < n; w++) { L[w] = 0; R[w] = 0; }
      };
      node.connect(this.ctx.destination);
      this.node = node;
      if (this.ctx.state !== 'running') this.ctx.resume();
    }
    suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
    setMode(m) { this.mode = m; this.q.length = 0; this.qLen = 0; this.qOff = 0; }
    feed(buf) {
      if (this.mode !== 'film' || !this.running) return;
      this.q.push(buf); this.qLen += buf.length / 2;
      while (this.qLen > SR * 0.35 && this.q.length > 1) { const b = this.q.shift(); this.qLen -= b.length / 2 - this.qOff; this.qOff = 0; }
    }
  }

  global.CT71Sound = { SR, Synth, Speaker };
})(window);
