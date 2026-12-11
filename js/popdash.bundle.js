/* POPDASH classic build. Generated from js/*.js by tools/build-bundle.js. */
/* Classic script on purpose: file:// cannot load ES module imports. */
(function () {
  "use strict";
  var __modules = Object.create(null);
  function __define(id, factory) { __modules[id] = { factory: factory, exports: {}, loaded: false }; }
  function __require(id) {
    var mod = __modules[id];
    if (!mod) throw new Error('Bundle module not found: ' + id);
    if (!mod.loaded) {
      mod.loaded = true;
      mod.factory(mod.exports, __require);
    }
    return mod.exports;
  }

  /* ---- audio.js ---- */
  __define("audio.js", function (exports, require) {
const NOTE = (n) => 55 * Math.pow(2, n / 12);
const PENTA = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24, 27];
const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);

/* POPDASH audio engine. Everything is synthesised, so the game stays one
   small download: no samples and no external files.

   The mix is built like a tiny studio:

     voices -> channel bus -> soft limiter -> speakers

   Music is an eight-bar A-minor loop (Am - F - C - G) with tight pads, a
   pumping bass, four-on-the-floor drums, offbeat chord stabs, marimba
   arpeggios and a melody that opens up as the waves climb. Everything stays
   dry: short attacks, short releases, no echo, so pops and hits stay crisp.
   The limiter only rounds off stacked peaks and never ducks quiet sounds. */

const CHORDS = [
  { bass: 0, pad: [0, 3, 7, 10], arp: [0, 3, 7, 10, 12, 15] },
  { bass: -4, pad: [-4, 0, 3, 7], arp: [-4, 0, 3, 7, 11, 12] },
  { bass: 3, pad: [3, 7, 10, 14], arp: [3, 7, 10, 14, 15, 19] },
  { bass: -2, pad: [-2, 2, 5, 10], arp: [-2, 2, 5, 10, 12, 14] }
];

/* bar, step, note (MIDI-style number for NOTE), length in 16ths, peak */
const LEAD = [
  [4, 0, 43, 3, 0.036], [4, 3, 46, 2, 0.03], [4, 6, 48, 2, 0.032],
  [4, 10, 46, 2, 0.028], [4, 12, 43, 3, 0.03],
  [5, 0, 41, 3, 0.032], [5, 3, 43, 2, 0.03], [5, 6, 46, 2, 0.032],
  [5, 10, 48, 4, 0.036],
  [6, 0, 39, 3, 0.032], [6, 3, 43, 2, 0.03], [6, 6, 46, 2, 0.03],
  [6, 8, 43, 2, 0.028], [6, 12, 41, 3, 0.03],
  [7, 0, 43, 4, 0.036], [7, 6, 41, 2, 0.03], [7, 8, 38, 2, 0.028],
  [7, 12, 36, 4, 0.032]
];

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.master = null;
    this.sfx = null;
    this.music = null;
    this.sfxVol = 0.7;
    this.musicVol = 0.42;
    this.muted = false;
    this.noise = null;
    this.noisePink = null;
    this.step = 0;
    this.nextTime = 0;
    this.playing = false;
    this.intensity = 1;
    this.wave = 1;
    this.energy = 0;
    this.bpm = 126;
    this.tone = null;
    this.layers = null;
    this.musicFade = null;
    this.musicDuck = null;
    this.musicTrim = null;
    this.musicTrimValue = 1;
    this.pump = null;
    this.voices = 0;
    this.musicVoices = 0;
    this._lastKill = -9;
    this._killBurst = 0;
    this._lastParry = -9;
    this._parryBurst = 0;
  }

  ensure() {
    if (this.ctx && this.ctx.state === "closed") {
      this.ctx = null;
      this.ready = false;
    }
    if (this.ctx) {
      if (this.ctx.state === "suspended" || this.ctx.state === "interrupted") {
        try {
          const p = this.ctx.resume();
          if (p && p.catch) p.catch(function () {});
        } catch (e) { /* the next gesture retries */ }
      }
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    let ctx = null;
    try {
      ctx = new AC({ latencyHint: "interactive" });
    } catch (e) {
      try { ctx = new AC(); } catch (e2) { return false; }
    }
    try {
      this.ctx = ctx;

      /* master: clean gain, sub cleanup, then a transparent soft limiter.
         A WaveShaper is deliberately used instead of DynamicsCompressor:
         compressors colour and duck quiet hits, while this curve is exactly
         linear up to the knee and only rounds off the rare stacked peaks. */
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 1;
      this.master = master;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 26;
      hp.Q.value = 0.5;
      const clip = ctx.createWaveShaper();
      clip.curve = this._softClipCurve(0.7);
      clip.oversample = "4x";
      master.connect(hp);
      hp.connect(clip);
      clip.connect(ctx.destination);

      /* SFX bus */
      const sfx = ctx.createGain();
      sfx.gain.value = this.sfxVol;
      this.sfx = sfx;
      sfx.connect(master);

      /* music bus: fade for start/stop, duck for big hits, then user volume */
      const music = ctx.createGain();
      music.gain.value = this.musicVol;
      this.music = music;
      const trim = ctx.createGain();
      trim.gain.value = this.musicTrimValue;
      this.musicTrim = trim;
      music.connect(trim);
      trim.connect(master);
      const fade = ctx.createGain();
      fade.gain.value = 0;
      this.musicFade = fade;
      const duck = ctx.createGain();
      duck.gain.value = 1;
      this.musicDuck = duck;
      fade.connect(duck);
      duck.connect(music);

      const mk = function (v) {
        const g = ctx.createGain();
        g.gain.value = v;
        return g;
      };
      this.layers = {
        pad: mk(0.75),
        bass: mk(1),
        drums: mk(0.7),
        arp: mk(0.55),
        perc: mk(0.65)
      };
      /* gentle saturation makes the bass audible on phone speakers */
      const bassDrive = ctx.createWaveShaper();
      bassDrive.curve = this._driveCurve(1.7);
      bassDrive.oversample = "2x";
      this.bassDrive = bassDrive;
      this.pump = mk(1);
      this.layers.pad.connect(this.pump);
      this.layers.bass.connect(bassDrive);
      bassDrive.connect(this.pump);
      this.pump.connect(fade);
      this.layers.drums.connect(fade);
      this.layers.arp.connect(fade);
      this.layers.perc.connect(fade);

      this.noise = this._makeNoise(2, false);
      this.noisePink = this._makeNoise(2, true);
      this.ready = true;
      return true;
    } catch (e) {
      this.ctx = null;
      this.ready = false;
      return false;
    }
  }

  setVolumes(sfx, music) {
    this.sfxVol = clamp01(sfx);
    this.musicVol = clamp01(music);
    this._applyGains();
  }

  setMuted(m) {
    this.muted = !!m;
    this._applyGains();
  }

  /* Menu music uses the same loop at a lower level. This trim sits after the
     user volume, so changing it never touches the saved music slider. */
  setMusicTrim(v) {
    const t = clamp01(Number(v) || 0);
    this.musicTrimValue = t;
    if (!this.ctx || !this.musicTrim) return;
    const now = this.ctx.currentTime;
    const g = this.musicTrim.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.setTargetAtTime(t, now, 0.06);
  }

  /* Muting only touches the master fader. The channel faders keep the user
     chosen volumes, so unmuting can never leave the game silent. */
  _applyGains() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const aim = function (param, value, tc) {
      if (!param) return;
      param.cancelScheduledValues(t);
      param.setTargetAtTime(value, t, tc || 0.02);
    };
    aim(this.sfx && this.sfx.gain, this.sfxVol, 0.02);
    aim(this.music && this.music.gain, this.musicVol, 0.02);
    aim(this.master && this.master.gain, this.muted ? 0 : 1, 0.015);
  }

  /* Two seconds of noise is enough for every burst; the offset is randomised
     per hit so repeated whooshes never sound identical. Pink noise is softer
     than white and suits the toy-like palette better. */
  _makeNoise(seconds, pink) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    if (!pink) {
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    } else {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        data[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
        b6 = white * 0.115926;
      }
    }
    let peak = 0;
    for (let i = 0; i < len; i++) {
      const v = Math.abs(data[i]);
      if (v > peak) peak = v;
    }
    if (peak > 0) {
      const k = 0.88 / peak;
      for (let i = 0; i < len; i++) data[i] *= k;
    }
    return buffer;
  }

  /* Linear below the knee, smoothly saturating above it. This is what keeps a
     dozen simultaneous pops from clipping without touching quiet sounds. */
  _softClipCurve(knee) {
    const n = 4097;
    const curve = new Float32Array(n);
    const k = knee === undefined ? 0.7 : clamp(knee, 0.1, 0.95);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      const a = Math.abs(x);
      let y;
      if (a <= k) y = a;
      else y = k + (1 - k) * Math.tanh((a - k) / (1 - k));
      curve[i] = x < 0 ? -y : y;
    }
    return curve;
  }

  /* Soft saturation normalised to unity slope at zero, so it adds harmonics
     without changing the perceived level of the bus. */
  _driveCurve(amount) {
    const n = 2049;
    const curve = new Float32Array(n);
    const k = amount || 1.5;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(k * x) / k;
    }
    return curve;
  }

  /* Voice budgets keep a crowded screen from starving the audio thread. */
  _take(music) {
    if (music) {
      if (this.musicVoices >= 84) return false;
      this.musicVoices += 1;
    } else {
      if (this.voices >= 96) return false;
      this.voices += 1;
    }
    return true;
  }

  _release(music) {
    if (music) this.musicVoices = Math.max(0, this.musicVoices - 1);
    else this.voices = Math.max(0, this.voices - 1);
  }

  /* One oscillator voice with an optional filter, vibrato and pan. */
  _tone(dest, t, o, music) {
    const ctx = this.ctx;
    if (!ctx || !dest || !this._take(music)) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const nodes = [osc, g];
    const peak = Math.max(0.0004, o.peak === undefined ? 0.08 : o.peak);
    const attack = Math.max(0.001, o.a === undefined ? 0.006 : o.a);
    const dur = Math.max(0.03, o.dur === undefined ? 0.2 : o.dur);
    const release = o.sustain ? Math.max(0.03, o.release === undefined ? 0.35 : o.release) : 0;
    const total = attack + dur + release;
    osc.type = o.type || "sine";
    const f0 = Math.max(16, o.f0 || 440);
    const f1 = Math.max(16, o.f1 === undefined ? f0 : o.f1);
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) {
      const glide = o.glide === undefined ? dur : o.glide;
      osc.frequency.exponentialRampToValueAtTime(f1, t + Math.max(0.01, Math.min(dur, glide)));
    }
    if (o.detune) osc.detune.setValueAtTime(o.detune, t);

    const gp = g.gain;
    gp.setValueAtTime(0.0001, t);
    gp.linearRampToValueAtTime(peak, t + attack);
    if (o.sustain) {
      gp.setValueAtTime(peak, t + attack + dur);
      gp.exponentialRampToValueAtTime(0.0001, t + total);
    } else {
      const decay = o.decay === undefined ? 0.3 : clamp(o.decay, 0.02, 0.95);
      gp.exponentialRampToValueAtTime(Math.max(0.0002, peak * decay), t + attack + dur * 0.35);
      gp.exponentialRampToValueAtTime(0.0001, t + attack + dur);
    }
    gp.setValueAtTime(0, t + total + 0.01);

    let node = osc;
    if (o.filter) {
      const flt = ctx.createBiquadFilter();
      flt.type = o.filter.type || "lowpass";
      const ff0 = Math.max(30, o.filter.f0 || 1200);
      flt.frequency.setValueAtTime(ff0, t);
      if (o.filter.f1 && o.filter.f1 !== ff0) {
        flt.frequency.exponentialRampToValueAtTime(Math.max(30, o.filter.f1), t + Math.max(0.01, o.filter.t || dur));
      }
      if (o.filter.q) flt.Q.value = o.filter.q;
      node.connect(flt);
      node = flt;
      nodes.push(flt);
    }
    if (o.vib) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = o.vib.rate || 5;
      depth.gain.value = o.vib.depth || 6;
      lfo.connect(depth);
      depth.connect(osc.detune);
      lfo.start(t);
      lfo.stop(t + total + 0.03);
      nodes.push(lfo, depth);
    }
    node.connect(g);
    let out = g;
    if (ctx.createStereoPanner && o.pan) {
      const panner = ctx.createStereoPanner();
      const p0 = clamp(o.pan, -1, 1);
      panner.pan.setValueAtTime(p0, t);
      if (o.panTo !== undefined) panner.pan.linearRampToValueAtTime(clamp(o.panTo, -1, 1), t + dur);
      g.connect(panner);
      out = panner;
      nodes.push(panner);
    }
    out.connect(dest);

    const self = this;
    let done = false;
    const finish = function () {
      if (done) return;
      done = true;
      for (let i = 0; i < nodes.length; i++) {
        try { nodes[i].disconnect(); } catch (e) { /* already gone */ }
      }
      self._release(music);
    };
    osc.onended = finish;
    /* If a browser drops onended while the tab sleeps, this returns the
       voice to the pool instead of leaking it until the game goes silent. */
    setTimeout(finish, Math.ceil((total + 0.8) * 1000));
    try {
      osc.start(t);
      osc.stop(t + total + 0.03);
    } catch (e) {
      finish();
    }
  }

  /* One filtered noise voice, used for whooshes, air, brushes and impacts. */
  _noise(dest, t, o, music) {
    const ctx = this.ctx;
    if (!ctx || !dest || !this._take(music)) return;
    const buf = o.pink ? this.noisePink : this.noise;
    if (!buf) {
      this._release(music);
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const nodes = [src];
    const attack = Math.max(0.001, o.a === undefined ? 0.004 : o.a);
    const dur = Math.max(0.01, o.dur === undefined ? 0.1 : o.dur);
    const total = attack + dur;
    const g = ctx.createGain();
    nodes.push(g);
    const peak = Math.max(0.0004, o.peak === undefined ? 0.05 : o.peak);
    const gp = g.gain;
    gp.setValueAtTime(0.0001, t);
    gp.linearRampToValueAtTime(peak, t + attack);
    const decay = o.decay === undefined ? 0.32 : clamp(o.decay, 0.02, 0.95);
    gp.exponentialRampToValueAtTime(Math.max(0.0002, peak * decay), t + attack + dur * 0.35);
    gp.exponentialRampToValueAtTime(0.0001, t + total);
    gp.setValueAtTime(0, t + total + 0.01);

    let node = src;
    const filters = [];
    if (o.filter) filters.push(o.filter);
    if (o.filter2) filters.push(o.filter2);
    for (let i = 0; i < filters.length; i++) {
      const spec = filters[i];
      const flt = ctx.createBiquadFilter();
      flt.type = spec.type || "bandpass";
      const ff0 = Math.max(30, spec.f0 || 1000);
      flt.frequency.setValueAtTime(ff0, t);
      if (spec.f1 && spec.f1 !== ff0) {
        flt.frequency.exponentialRampToValueAtTime(Math.max(30, spec.f1), t + Math.max(0.005, spec.t || dur));
      }
      flt.Q.value = spec.q === undefined ? 0.8 : spec.q;
      node.connect(flt);
      node = flt;
      nodes.push(flt);
    }
    node.connect(g);
    let out = g;
    if (ctx.createStereoPanner && o.pan) {
      const panner = ctx.createStereoPanner();
      const p0 = clamp(o.pan, -1, 1);
      panner.pan.setValueAtTime(p0, t);
      if (o.panTo !== undefined) panner.pan.linearRampToValueAtTime(clamp(o.panTo, -1, 1), t + dur);
      g.connect(panner);
      out = panner;
      nodes.push(panner);
    }
    out.connect(dest);

    const offset = Math.random() * Math.max(0, buf.duration - total - 0.05);
    const self = this;
    let done = false;
    const finish = function () {
      if (done) return;
      done = true;
      for (let i = 0; i < nodes.length; i++) {
        try { nodes[i].disconnect(); } catch (e) { /* already gone */ }
      }
      self._release(music);
    };
    src.onended = finish;
    setTimeout(finish, Math.ceil((total + 0.8) * 1000));
    try {
      src.start(t, offset);
      src.stop(t + total + 0.02);
    } catch (e) {
      finish();
    }
  }

  _pan(o, spread) {
    if (o && o.pan !== undefined) return clamp(o.pan, -1, 1);
    return rnd(-spread, spread);
  }

  /* Big impacts pull the music back for a moment so the hit reads clearly. */
  _duck(amount) {
    if (!this.ctx || !this.musicDuck) return;
    const t = this.ctx.currentTime;
    const g = this.musicDuck.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(Math.max(0.3, 1 - amount), t, 0.025);
    g.setTargetAtTime(1, t + 0.16, 0.11);
  }

  play(name, opt) {
    if (this.muted) return;
    if (this.ctx && this.ctx.state !== "running") this.ensure();
    if (!this.ready && !this.ensure()) return;
    if (!this.ready || !this.sfx) return;
    const t = this.ctx.currentTime + 0.002;
    const o = opt || {};
    switch (name) {
      case "dash": {
        const p = this._pan(o, 0.22);
        this._noise(this.sfx, t, { pink: true, dur: 0.24, peak: 0.175, a: 0.012, filter: { type: "bandpass", f0: 460, f1: 3100, q: 1.1 }, pan: p, panTo: p * 1.7 });
        this._tone(this.sfx, t, { type: "sine", f0: 200, f1: 64, dur: 0.18, peak: 0.095, a: 0.003, glide: 0.13, pan: p * 0.5 });
        this._tone(this.sfx, t + 0.005, { type: "sine", f0: 340, f1: 1500, dur: 0.09, peak: 0.02, a: 0.004, glide: 0.075, pan: -p * 0.7 });
        this._noise(this.sfx, t + 0.025, { pink: true, dur: 0.1, peak: 0.032, a: 0.004, filter: { type: "highpass", f0: 3600 }, pan: -p });
        break;
      }
      case "kill": {
        const chain = Math.max(0, o.chain | 0);
        /* Several monsters can pop on the same frame. Two full pops already
           read as a burst; further layers only make the mix harsher. */
        let att = 1;
        if (t - this._lastKill < 0.055) {
          if (this._killBurst >= 2) return;
          this._killBurst += 1;
          att = 0.58;
        } else {
          this._killBurst = 0;
        }
        this._lastKill = t;
        const f = Math.min(2100, NOTE(36 + PENTA[chain % PENTA.length]));
        const p = chain % 2 ? 0.22 : -0.22;
        const det = rnd(-4, 4);
        const len = 0.3 + Math.min(0.1, chain * 0.007);
        this._tone(this.sfx, t, { type: "triangle", f0: f * 1.04, f1: f, dur: len, peak: 0.145 * att, a: 0.003, decay: 0.2, glide: 0.05, filter: { type: "lowpass", f0: 2800, q: 0.4 }, detune: det, pan: p });
        this._tone(this.sfx, t, { type: "sine", f0: Math.min(3200, f * 1.5), dur: len * 0.6, peak: 0.036 * att, a: 0.003, decay: 0.18, detune: det, pan: p * 0.6 });
        this._tone(this.sfx, t, { type: "sine", f0: 150, f1: 56, dur: 0.13, peak: 0.085 * att, a: 0.002, glide: 0.09, pan: p * 0.3 });
        this._noise(this.sfx, t, { dur: 0.03, peak: 0.022 * att, a: 0.001, filter: { type: "highpass", f0: 2600 }, pan: p * 0.6 });
        break;
      }
      case "parry": {
        /* A ring of shots can be broken on one dash. Two chimes are enough;
           extra layers turn the reward into a harsh zipper. */
        let att = 1;
        if (t - this._lastParry < 0.075) {
          if (this._parryBurst >= 1) return;
          this._parryBurst += 1;
          att = 0.55;
        } else {
          this._parryBurst = 0;
        }
        this._lastParry = t;
        const p = this._pan(o, 0.28);
        this._tone(this.sfx, t, { type: "triangle", f0: 880, dur: 0.3, peak: 0.06 * att, a: 0.003, decay: 0.14, filter: { type: "lowpass", f0: 3400 }, pan: p });
        this._tone(this.sfx, t, { type: "sine", f0: 1174, dur: 0.24, peak: 0.028 * att, a: 0.003, decay: 0.12, pan: -p * 0.7 });
        this._tone(this.sfx, t, { type: "sine", f0: 1568, dur: 0.16, peak: 0.012 * att, a: 0.003, decay: 0.1, pan: p * 0.4 });
        this._noise(this.sfx, t, { dur: 0.07, peak: 0.012 * att, a: 0.002, filter: { type: "highpass", f0: 4000 }, pan: -p });
        break;
      }
      case "hurt": {
        const p = this._pan(o, 0.14);
        this._tone(this.sfx, t, { type: "triangle", f0: 205, f1: 62, dur: 0.34, peak: 0.155, a: 0.004, glide: 0.27, filter: { type: "lowpass", f0: 1500, f1: 520, q: 0.7 }, pan: p });
        this._tone(this.sfx, t, { type: "sine", f0: 96, f1: 42, dur: 0.3, peak: 0.11, a: 0.004, glide: 0.24 });
        this._noise(this.sfx, t, { pink: true, dur: 0.26, peak: 0.075, a: 0.002, filter: { type: "lowpass", f0: 1400, f1: 280, q: 0.6 } });
        break;
      }
      case "hit": {
        const p = this._pan(o, 0.2);
        const f = 430 * rnd(0.94, 1.06);
        this._tone(this.sfx, t, { type: "sine", f0: f, f1: f * 0.55, dur: 0.08, peak: 0.078, a: 0.002, glide: 0.06, pan: p });
        this._noise(this.sfx, t, { dur: 0.032, peak: 0.024, a: 0.001, filter: { type: "bandpass", f0: 1700, q: 1.1 }, pan: p });
        break;
      }
      case "clank": {
        const p = this._pan(o, 0.18);
        this._tone(this.sfx, t, { type: "sine", f0: 1120, f1: 1080, dur: 0.11, peak: 0.062, a: 0.005, decay: 0.16, pan: p });
        this._tone(this.sfx, t, { type: "sine", f0: 1647, dur: 0.085, peak: 0.03, a: 0.005, decay: 0.13, pan: -p });
        this._tone(this.sfx, t, { type: "sine", f0: 2341, dur: 0.06, peak: 0.012, a: 0.005, decay: 0.1, pan: p * 0.5 });
        this._noise(this.sfx, t, { dur: 0.045, peak: 0.016, a: 0.004, filter: { type: "highpass", f0: 3200 }, pan: p });
        break;
      }
      case "explode": {
        this._tone(this.sfx, t, { type: "sine", f0: 135, f1: 40, dur: 0.42, peak: 0.21, a: 0.003, glide: 0.28 });
        this._noise(this.sfx, t, { pink: true, dur: 0.5, peak: 0.15, a: 0.003, filter: { type: "lowpass", f0: 2400, f1: 110, q: 0.7 } });
        this._noise(this.sfx, t + 0.008, { pink: true, dur: 0.16, peak: 0.05, a: 0.002, filter: { type: "bandpass", f0: 900, f1: 300, q: 0.5 }, pan: rnd(-0.2, 0.2) });
        this._noise(this.sfx, t, { dur: 0.07, peak: 0.028, a: 0.001, filter: { type: "highpass", f0: 2600 } });
        this._duck(0.22);
        break;
      }
      case "wave": {
        if (o.low) {
          const p = this._pan(o, 0.25);
          this._noise(this.sfx, t, { pink: true, dur: 0.24, peak: 0.085, a: 0.012, filter: { type: "bandpass", f0: 760, f1: 280, q: 1 }, pan: -p, panTo: p });
          this._tone(this.sfx, t, { type: "sine", f0: 150, f1: 60, dur: 0.2, peak: 0.065, a: 0.006, glide: 0.16, pan: p * 0.4 });
        } else {
          this._noise(this.sfx, t, { pink: true, dur: 0.65, peak: 0.07, a: 0.05, filter: { type: "bandpass", f0: 320, f1: 2200, q: 0.8 }, pan: -0.45, panTo: 0.45 });
          this._tone(this.sfx, t + 0.05, { type: "sine", f0: NOTE(48), dur: 0.42, peak: 0.062, a: 0.01, decay: 0.24, pan: -0.2 });
          this._tone(this.sfx, t + 0.17, { type: "sine", f0: NOTE(55), dur: 0.5, peak: 0.046, a: 0.01, decay: 0.22, pan: 0.2 });
          this._tone(this.sfx, t + 0.17, { type: "triangle", f0: NOTE(43), dur: 0.62, peak: 0.03, a: 0.03, decay: 0.3 });
        }
        break;
      }
      case "boss": {
        this._tone(this.sfx, t, { type: "sine", f0: 88, f1: 38, dur: 1.3, peak: 0.19, a: 0.02, glide: 0.9 });
        this._tone(this.sfx, t, { type: "triangle", f0: 132, f1: 54, dur: 1.05, peak: 0.055, a: 0.03, glide: 0.8 });
        this._noise(this.sfx, t, { pink: true, dur: 1, peak: 0.075, a: 0.02, filter: { type: "lowpass", f0: 700, f1: 90, q: 0.6 } });
        this._duck(0.26);
        break;
      }
      case "bossShot": {
        const p = this._pan(o, 0.2);
        const f = 880 * rnd(0.94, 1.06);
        this._tone(this.sfx, t, { type: "sine", f0: f, f1: 330, dur: 0.14, peak: 0.055, a: 0.003, glide: 0.1, pan: p });
        this._tone(this.sfx, t, { type: "triangle", f0: f * 0.5, f1: 220, dur: 0.12, peak: 0.026, a: 0.003, glide: 0.09, pan: -p });
        this._noise(this.sfx, t, { dur: 0.03, peak: 0.012, a: 0.001, filter: { type: "highpass", f0: 3000 }, pan: p });
        break;
      }
      case "death": {
        const notes = [NOTE(36), NOTE(32), NOTE(29)];
        for (let i = 0; i < 3; i++) {
          this._tone(this.sfx, t + i * 0.18, { type: "triangle", f0: notes[i], dur: 0.8 + i * 0.15, peak: 0.075 - i * 0.014, a: 0.01, decay: 0.22, filter: { type: "lowpass", f0: 2400, q: 0.3 }, pan: (i - 1) * 0.12 });
        }
        this._tone(this.sfx, t, { type: "sine", f0: 110, f1: 40, dur: 1, peak: 0.11, a: 0.01, glide: 0.8 });
        this._noise(this.sfx, t, { pink: true, dur: 0.9, peak: 0.06, a: 0.01, filter: { type: "lowpass", f0: 1600, f1: 80, q: 0.5 } });
        this._duck(0.28);
        break;
      }
      case "draft": {
        const notes = [NOTE(36), NOTE(39), NOTE(43), NOTE(48)];
        for (let i = 0; i < 4; i++) {
          const p = (i - 1.5) * 0.18;
          this._tone(this.sfx, t + i * 0.085, { type: "sine", f0: notes[i], dur: 0.42, peak: 0.04 - i * 0.004, a: 0.006, decay: 0.2, pan: p });
          this._tone(this.sfx, t + i * 0.085, { type: "triangle", f0: notes[i] * 2, dur: 0.24, peak: 0.014, a: 0.006, decay: 0.16, pan: -p });
        }
        this._noise(this.sfx, t + 0.05, { pink: true, dur: 0.4, peak: 0.014, a: 0.05, filter: { type: "highpass", f0: 4200 }, pan: 0.2 });
        break;
      }
      case "pick": {
        const p = this._pan(o, 0.2);
        const f = 660 * rnd(0.99, 1.01);
        this._tone(this.sfx, t, { type: "sine", f0: f, dur: 0.16, peak: 0.07, a: 0.003, decay: 0.2, pan: p });
        this._tone(this.sfx, t + 0.07, { type: "sine", f0: f * 1.5, dur: 0.26, peak: 0.055, a: 0.003, decay: 0.18, pan: -p });
        this._noise(this.sfx, t, { dur: 0.03, peak: 0.013, a: 0.001, filter: { type: "highpass", f0: 5000 }, pan: p });
        break;
      }
      case "ui": {
        const p = this._pan(o, 0.1);
        const f = 690 * rnd(0.97, 1.03);
        this._tone(this.sfx, t, { type: "sine", f0: f, dur: 0.07, peak: 0.046, a: 0.003, decay: 0.24, pan: p });
        this._tone(this.sfx, t, { type: "sine", f0: f * 2, dur: 0.035, peak: 0.01, a: 0.002, pan: -p });
        break;
      }
      case "combo": {
        const n = clamp(o.n || 3, 1, 12);
        const base = NOTE(43 + Math.min(9, n));
        const chord = [0, 7, 12];
        const soft = n >= 6 ? 0.72 : 1;
        for (let i = 0; i < chord.length; i++) {
          const f = Math.min(2400, base * Math.pow(2, chord[i] / 12));
          this._tone(this.sfx, t + i * 0.014, { type: "triangle", f0: f, dur: 0.42, peak: (0.052 - i * 0.011) * soft, a: 0.008, decay: 0.24, filter: { type: "lowpass", f0: 3200 }, pan: (i - 1) * 0.16 });
        }
        this._noise(this.sfx, t + 0.02, { pink: true, dur: 0.3, peak: 0.014, a: 0.04, filter: { type: "highpass", f0: 4200 } });
        this._duck(0.12);
        break;
      }
      case "shield": {
        const p = this._pan(o, 0.16);
        this._tone(this.sfx, t, { type: "sine", f0: 330, f1: 520, dur: 0.22, peak: 0.07, a: 0.004, glide: 0.16, pan: p });
        this._tone(this.sfx, t + 0.04, { type: "triangle", f0: 660, dur: 0.3, peak: 0.035, a: 0.01, decay: 0.18, filter: { type: "lowpass", f0: 2600 }, pan: -p });
        this._noise(this.sfx, t, { pink: true, dur: 0.2, peak: 0.025, a: 0.006, filter: { type: "bandpass", f0: 1400, q: 0.8 }, pan: p });
        break;
      }
      case "heal": {
        const notes = [NOTE(39), NOTE(43), NOTE(46)];
        for (let i = 0; i < 3; i++) {
          this._tone(this.sfx, t + i * 0.09, { type: "sine", f0: notes[i], dur: 0.55, peak: 0.038, a: 0.02, decay: 0.22, pan: (i - 1) * 0.2 });
          this._tone(this.sfx, t + i * 0.09, { type: "triangle", f0: notes[i] * 0.5, dur: 0.45, peak: 0.014, a: 0.02, decay: 0.2, pan: (1 - i) * 0.15 });
        }
        this._noise(this.sfx, t, { pink: true, dur: 0.5, peak: 0.013, a: 0.1, filter: { type: "highpass", f0: 5200 } });
        break;
      }
      case "slow": {
        this._tone(this.sfx, t, { type: "sine", f0: 1200, f1: 230, dur: 0.55, peak: 0.055, a: 0.02, glide: 0.45, vib: { rate: 5.2, depth: 12 }, pan: -0.2 });
        this._tone(this.sfx, t, { type: "sine", f0: 220, f1: 110, dur: 0.5, peak: 0.03, a: 0.02, glide: 0.4, pan: 0.2 });
        this._noise(this.sfx, t, { pink: true, dur: 0.5, peak: 0.03, a: 0.02, filter: { type: "bandpass", f0: 3200, f1: 600, q: 0.8 }, pan: 0.25 });
        break;
      }
      case "second": {
        const notes = [NOTE(36), NOTE(39), NOTE(43), NOTE(48)];
        for (let i = 0; i < 4; i++) {
          this._tone(this.sfx, t + i * 0.04, { type: "triangle", f0: notes[i], dur: 1.1, peak: 0.05, a: 0.05, sustain: true, release: 0.5, filter: { type: "lowpass", f0: 2400, q: 0.3 }, pan: (i - 1.5) * 0.2, vib: { rate: 4.4, depth: 5 } });
        }
        this._tone(this.sfx, t, { type: "sine", f0: 110, dur: 1.2, peak: 0.07, a: 0.04, sustain: true, release: 0.5 });
        this._noise(this.sfx, t, { pink: true, dur: 1, peak: 0.02, a: 0.15, filter: { type: "highpass", f0: 5000 } });
        this._duck(0.24);
        break;
      }
      default:
        break;
    }
  }

  startMusic(intensity) {
    if (!this.ensure()) return;
    if (this.playing) {
      this._fadeMusic(1, 0.4);
      return;
    }
    this.setIntensity(intensity === undefined ? 1 : intensity);
    this.playing = true;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.12;
    this._fadeMusic(1, 0.5);
  }

  stopMusic() {
    this.playing = false;
    if (!this.ctx || !this.musicFade) return;
    const t = this.ctx.currentTime;
    const g = this.musicFade.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.setTargetAtTime(0, t, 0.16);
  }

  _fadeMusic(target, seconds) {
    if (!this.ctx || !this.musicFade) return;
    const t = this.ctx.currentTime;
    const g = this.musicFade.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(target, t + Math.max(0.05, seconds || 0.5));
  }

  /* The wave number drives the arrangement: the loop gains percussion,
     arpeggios and a melody as the run gets deeper. Boss waves add a pulse. */
  setIntensity(v) {
    const wave = Math.max(1, Math.round(Number(v) || 1));
    this.intensity = v;
    this.wave = wave;
    const e = clamp((wave - 1) / 11, 0, 1);
    this.energy = e;
    this.bpm = 126 + 12 * e;
    if (!this.ctx || !this.layers) return;
    const t = this.ctx.currentTime;
    const aim = function (node, value) {
      if (!node) return;
      node.gain.cancelScheduledValues(t);
      node.gain.setTargetAtTime(value, t, 0.45);
    };
    aim(this.layers.pad, 0.5 + 0.25 * e);
    aim(this.layers.bass, 0.7 + 0.3 * e);
    aim(this.layers.drums, 0.55 + 0.45 * e);
    aim(this.layers.arp, 0.4 + 0.35 * e);
    aim(this.layers.perc, 0.5 + 0.4 * e);
  }

  update() {
    if (!this.ready || !this.playing || !this.ctx) return;
    /* Sleeping/interrupted tabs freeze currentTime. Scheduling into a frozen
       clock is what produced a stale burst after the tab woke up. */
    if (this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    /* After a hidden tab or a suspended context the clock can jump. Restart
       the grid instead of firing a burst of stale notes. */
    if (this.nextTime < now - 0.25) this.nextTime = now + 0.03;
    let guard = 0;
    while (this.nextTime < now + 0.2 && guard++ < 40) {
      this._schedule(this.step, this.nextTime);
      this.step = (this.step + 1) % 128;
      this.nextTime += 60 / this.bpm / 4;
    }
  }

  /* Eight bars of A minor at 126-138 BPM: four on the floor, pumped octave
     bass, offbeat chord stabs, a 16th-note arp and a lead that answers in the
     second half. The wave number opens the arrangement up. */
  _schedule(step, t) {
    if (!this.layers) return;
    const pos = step % 128;
    const bar = Math.floor(pos / 16);
    const s = pos % 16;
    const ci = bar % 4;
    const chord = CHORDS[ci];
    const e = this.energy;
    const spb = 60 / this.bpm / 4;
    const barDur = spb * 16;
    const swing = spb * 0.1;
    const ts = t + (s % 2 ? swing : 0);
    const boss = this.wave % 5 === 0;
    const fill = bar === 7;

    /* harmony: a quiet pad bed plus short offbeat chord stabs */
    if (s === 0) {
      this._tone(this.layers.pad, t, {
        type: "triangle",
        f0: NOTE(24 + chord.pad[0]),
        dur: barDur * 0.95,
        peak: 0.008 + e * 0.002,
        a: 0.12,
        sustain: true,
        release: 0.3,
        pan: -0.18,
        filter: { type: "lowpass", f0: 700 + e * 500, q: 0.3 }
      }, true);
      this._tone(this.layers.pad, t, {
        type: "sine",
        f0: NOTE(24 + chord.pad[2]),
        dur: barDur * 0.95,
        peak: 0.006,
        a: 0.16,
        sustain: true,
        release: 0.3,
        pan: 0.18,
        detune: 4
      }, true);
      this._tone(this.layers.pad, t, {
        type: "sine",
        f0: NOTE(12 + chord.bass),
        dur: barDur,
        peak: 0.016,
        a: 0.05,
        sustain: true,
        release: 0.2
      }, true);
      if (ci === 0) {
        this._noise(this.layers.perc, t, {
          dur: 0.9,
          peak: 0.016,
          a: 0.01,
          decay: 0.2,
          filter: { type: "highpass", f0: 4800 },
          pan: -0.2
        }, true);
      }
    }

    const stabSteps = [2, 6, 10, 14];
    if (stabSteps.indexOf(s) >= 0) {
      const notes = [chord.pad[0], chord.pad[2]];
      if (e > 0.5) notes.push(chord.pad[1]);
      for (let i = 0; i < notes.length; i++) {
        this._tone(this.layers.pad, ts, {
          type: "triangle",
          f0: NOTE(24 + notes[i]),
          dur: 0.16,
          peak: 0.028 + e * 0.006,
          a: 0.003,
          decay: 0.12,
          filter: { type: "lowpass", f0: 2600 + e * 1400, q: 0.6 },
          pan: (i - 1) * 0.25
        }, true);
      }
    }

    /* bass: quarter notes at low energy, a pumping octave line later */
    const bassSteps = [0, 2, 4, 6, 8, 10, 12, 14];
    if (bassSteps.indexOf(s) >= 0) {
      let semi = chord.bass + (s % 4 === 2 ? 12 : 0);
      if (s === 14 && (bar === 3 || bar === 7)) semi = chord.bass + 7;
      const f = NOTE(12 + semi);
      this._tone(this.layers.bass, ts, {
        type: "sine",
        f0: f,
        f1: f * 0.996,
        dur: 0.15,
        peak: 0.06 + e * 0.01,
        a: 0.004,
        decay: 0.4,
        glide: 0.12,
        filter: { type: "lowpass", f0: 620, q: 0.4 }
      }, true);
      this._tone(this.layers.bass, ts, {
        type: "triangle",
        f0: f * 2,
        dur: 0.08,
        peak: 0.017,
        a: 0.003,
        decay: 0.25,
        filter: { type: "lowpass", f0: 1400, q: 0.3 }
      }, true);
    }

    const kick = s === 0 || s === 4 || s === 8 || s === 12 ||
      (e > 0.5 && s === 14) || (fill && s === 15);
    if (kick) {
      const vel = s === 14 || s === 15 ? 0.55 : 1;
      this._tone(this.layers.drums, t, {
        type: "sine",
        f0: 180,
        f1: 44,
        dur: 0.24,
        peak: 0.27 * vel,
        a: 0.0015,
        decay: 0.12,
        glide: 0.09
      }, true);
      this._tone(this.layers.drums, t, {
        type: "triangle",
        f0: 240,
        f1: 92,
        dur: 0.1,
        peak: 0.055 * vel,
        a: 0.001,
        decay: 0.18,
        glide: 0.07
      }, true);
      this._noise(this.layers.drums, t, {
        dur: 0.014,
        peak: 0.02 * vel,
        a: 0.001,
        filter: { type: "highpass", f0: 2200 }
      }, true);
      if (this.pump) {
        const pg = this.pump.gain;
        pg.cancelScheduledValues(t);
        pg.setValueAtTime(0.62, t);
        pg.linearRampToValueAtTime(1, t + 0.2);
      }
    }

    if (s === 4 || s === 12 || (fill && s >= 13)) {
      const vel = fill && s >= 13 ? 0.55 : 1;
      this._noise(this.layers.perc, t, {
        pink: true,
        dur: 0.12,
        peak: 0.05 * vel,
        a: 0.001,
        filter: { type: "bandpass", f0: 1700, q: 0.7 },
        pan: -0.05
      }, true);
      this._tone(this.layers.perc, t, {
        type: "triangle",
        f0: 210,
        f1: 168,
        dur: 0.05,
        peak: 0.035 * vel,
        a: 0.001,
        decay: 0.2
      }, true);
      this._noise(this.layers.perc, t + 0.008, {
        dur: 0.07,
        peak: 0.02 * vel,
        a: 0.001,
        filter: { type: "highpass", f0: 4200 },
        pan: 0.12
      }, true);
    }

    /* open offbeat hats are the engine of the groove */
    if (s === 2 || s === 6 || s === 10 || s === 14) {
      this._noise(this.layers.perc, ts, {
        dur: 0.1,
        peak: 0.03,
        a: 0.001,
        decay: 0.35,
        filter: { type: "highpass", f0: 6500 },
        pan: s === 6 || s === 14 ? 0.3 : -0.3
      }, true);
    }
    if (e > 0.35 && s % 2 === 1) {
      this._noise(this.layers.perc, ts, {
        dur: 0.028,
        peak: 0.014,
        a: 0.001,
        filter: { type: "highpass", f0: 8200 },
        pan: s % 4 === 1 ? 0.22 : -0.22
      }, true);
    }
    this._noise(this.layers.perc, ts, {
      pink: true,
      dur: 0.035,
      peak: 0.011,
      a: 0.002,
      filter: { type: "bandpass", f0: 6200, q: 1.2 },
      pan: s % 2 ? 0.38 : -0.38
    }, true);

    /* marimba arp: eighths, then sixteenths once the run heats up */
    const rate = e > 0.5 ? 1 : 2;
    if (s % rate === 0 && Math.random() < (rate === 1 ? 0.75 : 0.9)) {
      const seq = [0, 2, 1, 3, 2, 4, 3, 5];
      const k = (s / rate + bar * 2) % seq.length;
      const semi = chord.arp[seq[k] % chord.arp.length];
      const f = NOTE(36 + semi);
      const pan = k % 2 ? 0.28 : -0.28;
      this._tone(this.layers.arp, ts, {
        type: "triangle",
        f0: f,
        dur: 0.14,
        peak: 0.03 + e * 0.008,
        a: 0.002,
        decay: 0.3,
        filter: { type: "lowpass", f0: 4200 + e * 1800, q: 0.5 },
        pan: pan,
        detune: rnd(-3, 3)
      }, true);
      if (e > 0.5) {
        this._tone(this.layers.arp, ts, {
          type: "sine",
          f0: f * 2,
          dur: 0.08,
          peak: 0.007,
          a: 0.002,
          pan: -pan
        }, true);
      }
    }

    /* the lead answers only in the second half of the loop */
    if (e > 0.3 && bar >= 4) {
      for (let i = 0; i < LEAD.length; i++) {
        const m = LEAD[i];
        if (m[0] === bar && m[1] === s) {
          const f = NOTE(m[2]);
          const dur = spb * m[3];
          this._tone(this.layers.arp, t, {
            type: "triangle",
            f0: f,
            dur: dur,
            peak: m[4] * (0.9 + e * 0.35),
            a: 0.008,
            decay: 0.2,
            filter: { type: "lowpass", f0: 3400 + e * 900, q: 0.4 },
            pan: 0.1,
            vib: { rate: 4.8, depth: 5 }
          }, true);
          this._tone(this.layers.arp, t, {
            type: "sine",
            f0: f * 2,
            dur: dur * 0.7,
            peak: m[4] * 0.3,
            a: 0.008,
            decay: 0.2,
            pan: -0.1
          }, true);
        }
      }
    }

    if (bar === 7 && s === 14) {
      this._tone(this.layers.arp, ts, {
        type: "sine",
        f0: NOTE(48),
        dur: 0.9,
        peak: 0.026,
        a: 0.005,
        decay: 0.15,
        pan: 0.2
      }, true);
      this._tone(this.layers.arp, ts + 0.01, {
        type: "sine",
        f0: NOTE(55),
        dur: 0.7,
        peak: 0.014,
        a: 0.005,
        decay: 0.14,
        pan: -0.2
      }, true);
    }

    if (boss && s % 4 === 2) {
      this._tone(this.layers.bass, ts, {
        type: "triangle",
        f0: NOTE(0),
        dur: 0.18,
        peak: 0.03,
        a: 0.004,
        filter: { type: "lowpass", f0: 320, q: 0.4 }
      }, true);
    }
  }
}


exports["AudioEngine"] = AudioEngine;
  });

  /* ---- cosmetics.js ---- */
  __define("cosmetics.js", function (exports, require) {
/* Cosmetic catalogue. Prices are in diamonds; every item is a one-time
   permanent purchase stored in the profile. */

const PLAYER_SKINS = [
  { id: "classic", price: 0, body: "#3d8bff", feet: "#2f6fd0", trail: "#8ec4ff", pattern: "none" },
  { id: "mint", price: 0, body: "#3ddc84", feet: "#23a963", trail: "#9bf0c0", pattern: "none" },
  { id: "coral", price: 0, body: "#ff7a8a", feet: "#d95367", trail: "#ffb3bd", pattern: "none" },
  { id: "sun", price: 0, body: "#ffc93c", feet: "#e09b16", trail: "#ffe39a", pattern: "none" },
  { id: "grape", price: 0, body: "#a06bff", feet: "#7a4bd6", trail: "#cbb3ff", pattern: "none" },
  { id: "tennis", price: 30, body: "#d8f23f", feet: "#9fbf2d", trail: "#eaff8a", pattern: "tennis", shape: "tennis" },
  { id: "basketball", price: 40, body: "#ff8a3d", feet: "#b85a1e", trail: "#ffc28a", pattern: "basketball", shape: "basketball" },
  { id: "candy", price: 30, body: "#ff6f9f", feet: "#b84a74", trail: "#ffd6e5", pattern: "candy", shape: "candy", wrap: "#ffc2da", wrapAccent: "#d94b8a" },
  { id: "shadow", price: 35, body: "#2a2f55", feet: "#191d3a", trail: "#7c5cff", pattern: "stars", glow: "#8f7bff" },
  { id: "ninja", price: 45, body: "#3a4250", feet: "#242a34", trail: "#9aa8bb", pattern: "band", accent: "#ff5c6c" },
  { id: "lava", price: 55, body: "#ff6b35", feet: "#c53a16", trail: "#ffb347", pattern: "lava", accent: "#ffd23f", glow: "#ff9f43" },
  { id: "ice", price: 55, body: "#8fe8ff", feet: "#47b7d6", trail: "#d8f8ff", pattern: "ice", glow: "#a9ecff" },
  { id: "galaxy", price: 75, body: "#5b4bff", feet: "#312a9c", trail: "#c4b5ff", pattern: "stars", accent: "#ff9ad5", glow: "#a06bff" },
  { id: "gold", price: 90, body: "#ffd23f", feet: "#d99b12", trail: "#fff1a8", pattern: "shine", glow: "#ffd23f" },
  { id: "beach", price: 55, body: "#ff6f61", feet: "#c94b3f", trail: "#ffb3a8", pattern: "wedge", accent: "#fff4e6", shape: "ball" },
  { id: "football", price: 50, body: "#f6f8fb", feet: "#c9d2df", trail: "#ffffff", pattern: "pentas", accent: "#1f2836", shape: "ball" },
  { id: "disco", price: 75, body: "#c9d3f0", feet: "#8f9ec9", trail: "#ffffff", pattern: "shine", glow: "#e8ecff", shape: "ball" }
];

const MAP_SKINS = [
  { id: "meadow", price: 0, theme: { m: ["#fff2c8", "#ffdfa0", "#ffbf68"], patch: ["#ff9f4d", "#ffc67b"], line: "#e9791c", vig: "rgba(201,112,28,.30)", shape: 0 } },
  { id: "mint", price: 25, theme: { m: ["#effcef", "#c9f2d4", "#93dfaa"], patch: ["#63cd86", "#a4e6b8"], line: "#269d5b", vig: "rgba(34,145,83,.27)", shape: 2 } },
  { id: "sunset", price: 30, theme: { m: ["#fff0e6", "#ffd1c4", "#ff9f98"], patch: ["#ff7f7a", "#ffb4ae"], line: "#e4515e", vig: "rgba(213,64,76,.28)", shape: 1 } },
  { id: "ocean", price: 35, theme: { m: ["#eefbff", "#c8effc", "#8ed8ef"], patch: ["#5cc4e3", "#9fe3f4"], line: "#159ec9", vig: "rgba(18,141,183,.26)", shape: 4 } },
  { id: "twilight", price: 55, theme: { m: ["#f6f0ff", "#e0d2ff", "#c2a8ef"], patch: ["#a98ae6", "#cbb6f5"], line: "#7652d8", vig: "rgba(105,71,201,.27)", shape: 3 } },
  { id: "desert", price: 40, theme: { m: ["#fff6d8", "#ffe6ac", "#f4c978"], patch: ["#dfb65d", "#eed390"], line: "#b98428", vig: "rgba(170,116,31,.25)", shape: 5 } },
  { id: "cosmos", price: 70, theme: { m: ["#343a66", "#222848", "#12162c"], patch: ["#6a5fa8", "#474a80"], line: "#b9a8ff", vig: "rgba(4,6,22,.46)", shape: 4, mark: 0.18, dark: true } },
  { id: "berry", price: 45, theme: { m: ["#fff0f7", "#ffd0e4", "#ff9fc4"], patch: ["#ff77b0", "#ffb0d1"], line: "#d13a88", vig: "rgba(198,47,123,.27)", shape: 6 } },
  { id: "forest", price: 55, theme: { m: ["#edfff3", "#c9f2d7", "#8fdfae"], patch: ["#5fc987", "#9ae6b9"], line: "#1e8a4e", vig: "rgba(24,128,73,.27)", shape: 7 } },
  { id: "neon", price: 85, theme: { m: ["#1d2748", "#131a34", "#0a0e20"], patch: ["#39d6ff", "#ff5ce0"], line: "#3be0ff", grid: "#ff5ce0", vig: "rgba(3,6,20,.5)", shape: 8, mark: 0.16, dark: true } },
  { id: "lagoon", price: 50, theme: { m: ["#edfffc", "#c9f5ef", "#90e5d9"], patch: ["#5fd0bf", "#9bebe0"], line: "#22a593", vig: "rgba(25,151,136,.26)", shape: 4 } },
  { id: "ember", price: 80, theme: { m: ["#3a2320", "#241614", "#150c0b"], patch: ["#ff7a45", "#b8412a"], line: "#ff9a5c", vig: "rgba(20,6,4,.45)", shape: 6, mark: 0.16, dark: true } }
];

/* A paid start always lands on the normal wave immediately before a boss.
   Starting directly on a boss with no abilities was a trap: the player paid
   diamonds and died in seconds. The small seed pack keeps the skipped levels
   playable without handing over a full build. */
const START_LEVELS = [
  { level: 0, price: 0 },
  { level: 4, price: 40, seed: { edge: 1, reach: 1, vitality: 1 } },
  { level: 9, price: 75, seed: { edge: 2, reach: 2, flux: 1, phase: 1, vitality: 1 } },
  { level: 14, price: 120, seed: { edge: 4, reach: 3, flux: 2, phase: 2, time: 1, vitality: 2, parry: 2, shield: 1 } },
  { level: 19, price: 200, seed: { edge: 4, reach: 3, flux: 3, phase: 2, sharp: 1, time: 2, parry: 1, vitality: 1 } }
];

/* Permanent run-start upgrades. Each seeds the given ability level and is
   removed from that run's draft entirely. */
const PERKS = [
  { id: "perk_parry", upgrade: "parry", level: 2, price: 70, icon: "shield" },
  { id: "perk_phase", upgrade: "phase", level: 1, price: 100, icon: "core" },
  { id: "perk_swift", upgrade: "swift", level: 2, price: 80, icon: "wind" },
  { id: "perk_magnet", upgrade: "magnet", level: 2, price: 60, icon: "magnet" },
  { id: "perk_frost", upgrade: "frost", level: 1, price: 80, icon: "snow" },
  { id: "perk_shield", upgrade: "shield", level: 1, price: 90, icon: "shield" }
];

function skinById(id) {
  for (let i = 0; i < PLAYER_SKINS.length; i++) if (PLAYER_SKINS[i].id === id) return PLAYER_SKINS[i];
  return PLAYER_SKINS[0];
}

function mapById(id) {
  for (let i = 0; i < MAP_SKINS.length; i++) if (MAP_SKINS[i].id === id) return MAP_SKINS[i];
  return MAP_SKINS[0];
}

function perkById(id) {
  for (let i = 0; i < PERKS.length; i++) if (PERKS[i].id === id) return PERKS[i];
  return null;
}


exports["PLAYER_SKINS"] = PLAYER_SKINS;
exports["MAP_SKINS"] = MAP_SKINS;
exports["START_LEVELS"] = START_LEVELS;
exports["PERKS"] = PERKS;
exports["skinById"] = skinById;
exports["mapById"] = mapById;
exports["perkById"] = perkById;
  });

  /* ---- crazygames.js ---- */
  __define("crazygames.js", function (exports, require) {
/* Optional portal bridge.
   The game is fully playable with no SDK at all: local files, GitHub Pages,
   itch, a plain web server or any portal that only hosts the build. When a
   known SDK is present (CrazyGames, Poki) or the page supplies a small
   window.POPDASH_PORTAL adapter, loading/gameplay/ads are forwarded to it.
   Nothing here is required for gameplay, so a blocked SDK never breaks the
   game and never fakes an ad. */

const SDK_WAIT_MS = 8000;
const AD_RETRY_MS = 180000;
const AD_TIMEOUT_MS = 12000;
const AD_MAX_MS = 120000;
const CRAZY_SDK = "https://sdk.crazygames.com/crazygames-sdk-v3.js";
const POKI_SDK = "https://game-cdn.poki.com/scripts/v2/poki-sdk.js";
const YANDEX_SDK = "/sdk.js";

function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
function hasCrazy() { return !!(window.CrazyGames && window.CrazyGames.SDK); }
function hasPoki() { return !!(window.PokiSDK && window.PokiSDK.init); }
function hasYandex() { return !!(window.YaGames && typeof window.YaGames.init === "function"); }
/* The Yandex build ships the official tag; when it is still in flight the
   bridge waits for it instead of declaring "no portal". */
function yandexTagPresent() {
  try { return !!document.querySelector('script[src$="/sdk.js"]'); } catch (e) { return false; }
}
/* The portal build ships the official tag; wait for that request instead of
   injecting a second copy of the same script. */
function crazyTagPresent() {
  try { return !!document.querySelector('script[src*="crazygames-sdk"]'); } catch (e) { return false; }
}
function waitFor(check, ms) {
  return new Promise(function (resolve) {
    const t0 = Date.now();
    (function tick() {
      if (check()) { resolve(true); return; }
      if (Date.now() - t0 >= ms) { resolve(!!check()); return; }
      setTimeout(tick, 80);
    })();
  });
}
function params() { try { return new URLSearchParams(location.search); } catch (e) { return new URLSearchParams(); } }

function loadScript(src, check, waitMs) {
  return new Promise(function (resolve) {
    if (check()) { resolve(true); return; }
    let done = false;
    const finish = function (ok) {
      if (done) return;
      done = true;
      resolve(!!ok);
    };
    try {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = function () { setTimeout(function () { finish(check()); }, 30); };
      s.onerror = function () { finish(false); };
      (document.head || document.documentElement).appendChild(s);
    } catch (e) { finish(false); return; }
    setTimeout(function () { finish(check()); }, waitMs || SDK_WAIT_MS);
  });
}

function isDevPreviewHost() {
  const host = String(location.hostname || "").toLowerCase();
  if (location.protocol === "file:") return true;
  if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "::1" || host === "[::1]") return true;
  /* Phone testing over the same Wi-Fi uses a private LAN address. */
  return /^10\./.test(host) || /^192\.168\./.test(host)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}

function makeMockSdk() {
  const sdk = {
    init: function () { return Promise.resolve(); },
    game: {
      settings: { muteAudio: false },
      loadingStart: function () {},
      loadingStop: function () {},
      gameplayStart: function () {},
      gameplayStop: function () {},
      happytime: function () {},
      addSettingsChangeListener: function (fn) { sdk._settings = fn; },
      removeSettingsChangeListener: function () {}
    },
    ad: {
      hasAdblock: function () { return Promise.resolve(false); },
      requestAd: function (type, cb) {
        setTimeout(function () {
          if (cb && cb.adStarted) cb.adStarted();
          setTimeout(function () { if (cb && cb.adFinished) cb.adFinished(); }, 650);
        }, 120);
      }
    },
    _settings: null
  };
  return sdk;
}

class PortalBridge {
  constructor() {
    this.kind = "none";
    this.sdk = null;
    this.locale = "";
    this.ready = false;
    this.initialized = false;
    this.platformMuted = false;
    this.loadingStarted = false;
    this.loadingStopped = false;
    this.gameplay = null;
    this.gameplayStarted = false;
    this.adBusy = false;
    this.adPending = false;
    this.adsBroken = false;
    this.lastAdAt = 0;
    this.lastAdError = null;
    this.onMute = null;
    this.onAdStart = null;
    this.onAdEnd = null;
    /* Yandex tells the game when the platform pauses it (ads, tab switch,
       purchase window); the game answers by pausing and muting itself. */
    this.onPlatformPause = null;
    this.onPlatformResume = null;
    this.ysdk = null;
    this._yandexHooked = false;
    this._yandexReadySent = false;
  }

  async init() {
    if (this.initialized) return this.ready;
    this.initialized = true;
    const q = params();
    /* Debug portal overrides are a preview tool. A public build must never
       let ?portal=none or ?cgmock=1 turn off the real SDK and its ads. */
    const forced = isDevPreviewHost() ? String(q.get("portal") || "").toLowerCase() : "";
    const host = String(location.hostname || "").toLowerCase();
    /* A local preview has no real ad SDK, so use the mock by default there.
       Real portal hosts never match this branch. ?cgmock=0 disables the mock;
       ?cgmock=1 forces it; ?portal=... still selects a real portal. */
    const mockQuery = q.get("cgmock");
    const realPortalLoaded = !!(window.POPDASH_PORTAL || hasCrazy() || hasPoki());
    const mock = isDevPreviewHost()
      && (mockQuery === "1" || (mockQuery !== "0" && !forced && !realPortalLoaded));

    if (mock) {
      this.kind = "mock";
      this.sdk = makeMockSdk();
    } else if (window.POPDASH_PORTAL && typeof window.POPDASH_PORTAL === "object") {
      this.kind = "generic";
      this.sdk = window.POPDASH_PORTAL;
    } else if (forced !== "none" && (forced === "crazygames" || host.indexOf("crazygames") >= 0 || hasCrazy())) {
      if (!hasCrazy()) {
        if (crazyTagPresent()) await waitFor(hasCrazy, SDK_WAIT_MS);
        else await loadScript(CRAZY_SDK, hasCrazy, SDK_WAIT_MS);
      }
      if (hasCrazy()) { this.kind = "crazygames"; this.sdk = window.CrazyGames.SDK; }
    } else if (forced !== "none" && (forced === "yandex" || hasYandex() || yandexTagPresent())) {
      if (!hasYandex()) await waitFor(hasYandex, SDK_WAIT_MS);
      if (hasYandex()) {
        try {
          this.ysdk = await window.YaGames.init();
          this.sdk = this.ysdk;
          this.kind = "yandex";
        } catch (e) {
          this.lastAdError = e;
          this.sdk = null;
        }
      }
    } else if (forced !== "none" && (forced === "poki" || host.indexOf("poki") >= 0 || hasPoki())) {
      if (!hasPoki()) await loadScript(POKI_SDK, hasPoki, SDK_WAIT_MS);
      if (hasPoki()) { this.kind = "poki"; this.sdk = window.PokiSDK; }
    }

    if (!this.sdk) { this.kind = "none"; return false; }
    try {
      if (typeof this.sdk.init === "function") await this.sdk.init();
    } catch (e) {
      this.lastAdError = e;
      this.sdk = null;
      this.kind = "none";
      return false;
    }
    this.ready = true;
    /* An adblocked player must still get a fully playable game. Hide the
       rewarded requests up front instead of leaving a button that errors. */
    this.hasAdblock().then((blocked) => {
      if (blocked) this.adsBroken = true;
    }).catch(function () { /* detection is best effort */ });
    if (this.kind === "crazygames") {
      this._readCrazySettings();
      /* The portal locale is the authoritative language hint inside the
         CrazyGames iframe; navigator.language can describe the browser, not
         the player's chosen portal language. */
      try {
        const info = this.sdk && this.sdk.user && this.sdk.user.systemInfo;
        this.locale = String((info && info.locale) || "");
      } catch (e) { this.locale = ""; }
    }
    if (this.kind === "yandex") {
      this._bindYandexEvents();
      try {
        const env = this.ysdk && this.ysdk.environment;
        this.locale = String((env && env.i18n && env.i18n.lang) || "");
      } catch (e) { this.locale = ""; }
    }
    this._flush();
    return true;
  }

  _bindYandexEvents() {
    if (this._yandexHooked || !this.ysdk) return;
    this._yandexHooked = true;
    const self = this;
    const on = function (name, fn) {
      try { self.ysdk.on(name, fn); } catch (e) { /* optional */ }
    };
    on("game_api_pause", function () { if (self.onPlatformPause) self.onPlatformPause(); });
    on("game_api_resume", function () { if (self.onPlatformResume) self.onPlatformResume(); });
  }

  /* The platform wants Game Ready exactly when a person can start playing:
     after the first painted frame and after the webfonts settle. */
  _yandexGameReady() {
    if (this._yandexReadySent || !this.ysdk) return;
    const self = this;
    const send = function () {
      if (self._yandexReadySent) return;
      self._yandexReadySent = true;
      try { self.ysdk.features.LoadingAPI.ready(); } catch (e) { /* optional */ }
    };
    const paint = function () {
      if (document.fonts && document.fonts.ready && document.fonts.ready.then) document.fonts.ready.then(function () { requestAnimationFrame(send); }).catch(function () { requestAnimationFrame(send); });
      else requestAnimationFrame(send);
    };
    if (document.readyState === "complete") paint();
    else window.addEventListener("load", paint, { once: true });
  }

  _readCrazySettings() {
    try {
      const g = this.sdk && this.sdk.game;
      this.platformMuted = !!(g && g.settings && g.settings.muteAudio);
    } catch (e) { this.platformMuted = false; }
    if (this.onMute) this.onMute(this.platformMuted);
    try {
      const g = this.sdk && this.sdk.game;
      if (g && g.addSettingsChangeListener) {
        g.addSettingsChangeListener((settings) => {
          this.platformMuted = !!(settings && settings.muteAudio);
          if (this.onMute) this.onMute(this.platformMuted);
        });
      }
    } catch (e) { /* optional */ }
  }

  _flush() {
    if (!this.ready) return;
    if (this.loadingStarted) this._call("loadingStart");
    if (this.loadingStopped) this._call("loadingStop");
    if (this.gameplay === true) this._call("gameplayStart");
    else if (this.gameplayStarted) this._call("gameplayStop");
  }

  _call(method) {
    if (!this.ready || !this.sdk) return;
    try {
      if (this.kind === "crazygames") {
        const g = this.sdk.game;
        if (g && typeof g[method] === "function") g[method]();
      } else if (this.kind === "poki") {
        if (method === "loadingStop") {
          if (typeof this.sdk.gameLoadingFinished === "function") this.sdk.gameLoadingFinished();
        } else if (method === "gameplayStart" && typeof this.sdk.gameplayStart === "function") {
          this.sdk.gameplayStart();
        } else if (method === "gameplayStop" && typeof this.sdk.gameplayStop === "function") {
          this.sdk.gameplayStop();
        }
      } else if (this.kind === "yandex") {
        const f = this.ysdk && this.ysdk.features;
        if (method === "loadingStop") this._yandexGameReady();
        else if (method === "gameplayStart") { if (f && f.GameplayAPI) f.GameplayAPI.start(); }
        else if (method === "gameplayStop") { if (f && f.GameplayAPI) f.GameplayAPI.stop(); }
      } else if (this.kind === "generic" || this.kind === "mock") {
        const fn = this.sdk[method];
        if (typeof fn === "function") fn.call(this.sdk);
      }
    } catch (e) { /* optional */ }
  }

  loadingStart() {
    this.loadingStarted = true;
    this._call("loadingStart");
  }

  loadingStop() {
    this.loadingStopped = true;
    this._call("loadingStop");
  }

  setGameplay(active) {
    const next = !!active;
    if (this.gameplay === next) return;
    /* A stop before any start tells the portal nothing; skip it so the
       gameplay log on the dashboard only holds real sessions. */
    if (!next && !this.gameplayStarted) { this.gameplay = false; return; }
    if (next) this.gameplayStarted = true;
    this.gameplay = next;
    this._call(next ? "gameplayStart" : "gameplayStop");
  }

  happyTime() {
    if (!this.ready || !this.sdk) return;
    try {
      if (this.kind === "crazygames") {
        if (this.sdk.game && this.sdk.game.happytime) this.sdk.game.happytime();
      } else if (this.kind === "poki") {
        if (typeof this.sdk.happyTime === "function") this.sdk.happyTime();
      } else if (typeof this.sdk.happyTime === "function") {
        this.sdk.happyTime();
      } else if (typeof this.sdk.happytime === "function") {
        this.sdk.happytime();
      }
    } catch (e) { /* optional */ }
  }

  hasAdblock() {
    try {
      if (this.kind === "crazygames" && this.sdk.ad && this.sdk.ad.hasAdblock) {
        return Promise.resolve(this.sdk.ad.hasAdblock()).catch(function () { return false; });
      }
      if (typeof this.sdk.hasAdblock === "function") {
        return Promise.resolve(this.sdk.hasAdblock()).catch(function () { return false; });
      }
    } catch (e) { /* optional */ }
    return Promise.resolve(false);
  }

  isMuted() { return this.platformMuted; }

  /* Portal-side save mirror: CrazyGames syncs it across a player's devices.
     Other portals keep using localStorage only. */
  dataGet(key) {
    try {
      if (this.kind === "crazygames" && this.sdk && this.sdk.data && this.sdk.data.getItem) return this.sdk.data.getItem(key);
    } catch (e) { /* data module disabled */ }
    return null;
  }

  dataSet(key, value) {
    try {
      if (this.kind === "crazygames" && this.sdk && this.sdk.data && this.sdk.data.setItem) this.sdk.data.setItem(key, value);
    } catch (e) { /* data module disabled */ }
  }

  _hasAdMethod() {
    if (!this.sdk) return false;
    if (this.kind === "yandex") return !!(this.ysdk && this.ysdk.adv && this.ysdk.adv.showFullscreenAdv);
    if (this.kind === "crazygames" || this.kind === "mock") return !!(this.sdk.ad && this.sdk.ad.requestAd);
    if (this.kind === "poki") return typeof this.sdk.commercialBreak === "function";
    return typeof this.sdk.requestAd === "function" || typeof this.sdk.commercialBreak === "function";
  }

  _adAvailableForRun(stats) {
    if (!this.ready || !this.sdk || this.adBusy || this.adPending) return false;
    if (this.adsBroken || !this._hasAdMethod()) return false;
    if (!stats || stats.wave < 3 || stats.time < 45) return false;
    return Date.now() - this.lastAdAt >= AD_RETRY_MS;
  }

  _hasRewardedMethod() {
    if (!this.sdk) return false;
    if (this.kind === "yandex") return !!(this.ysdk && this.ysdk.adv && this.ysdk.adv.showRewardedVideo);
    if (this.kind === "crazygames" || this.kind === "mock") return !!(this.sdk.ad && this.sdk.ad.requestAd);
    if (this.kind === "poki") return typeof this.sdk.rewardedBreak === "function";
    return typeof this.sdk.requestAd === "function" || typeof this.sdk.rewardedBreak === "function";
  }

  canRequestMidgame(stats) { return this._adAvailableForRun(stats); }

  canRequestRevive() {
    return !!(this.ready && this.sdk && !this.adBusy && !this.adPending
      && !this.adsBroken && this._hasRewardedMethod());
  }

  requestMidgame(stats) {
    if (!this._adAvailableForRun(stats)) return Promise.resolve(false);
    return this._requestAd("midgame");
  }

  requestRevive() {
    if (!this.canRequestRevive()) return Promise.resolve(false);
    return this._requestAd("rewarded");
  }

  /* CrazyGames rewards on adFinished; Poki's rewardedBreak resolves with a
     boolean and must not be paid unless that value is true. Both portals get
     gameplayStop before the request and gameplayStart only after a revive. */
  _requestAd(kind) {
    const self = this;
    this.adPending = true;
    this.lastAdAt = Date.now();
    return new Promise(function (resolve) {
      let settled = false;
      let started = false;
      let timer = null;
      const finish = function (ok, err) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        self.adPending = false;
        self.adBusy = false;
        if (started && self.onAdEnd) self.onAdEnd(err || null);
        resolve(!!ok);
      };
      const onTimeout = function () {
        self.adsBroken = true;
        finish(false, new Error("ad-timeout"));
      };
      timer = setTimeout(onTimeout, AD_TIMEOUT_MS);
      const callbacks = {
        adStarted: function () {
          if (settled) return;
          started = true;
          self.adBusy = true;
          if (self.onAdStart) self.onAdStart();
          clearTimeout(timer);
          timer = setTimeout(onTimeout, AD_MAX_MS);
        },
        adFinished: function (withReward) { finish(withReward !== false, null); },
        adError: function (error) {
          self.lastAdError = error || null;
          const msg = String((error && (error.code || error.message)) || error || "");
          if (/adsDisabled|adblock|not.?available|no.?fill|reward.*(denied|not)/i.test(msg)) self.adsBroken = true;
          finish(false, error || new Error("ad-error"));
        }
      };
      try {
        if (self.kind === "yandex") {
          const adv = self.ysdk && self.ysdk.adv;
          if (!adv) { finish(false, new Error("ad-unavailable")); return; }
          if (kind === "rewarded") {
            /* Yandex pays only after onRewarded; a close without it is a miss. */
            let paid = false;
            adv.showRewardedVideo({
              onOpen: function () { callbacks.adStarted(); },
              onRewarded: function () { paid = true; },
              onClose: function () { finish(paid, null); },
              onError: function (err) { callbacks.adError(err); }
            });
          } else {
            adv.showFullscreenAdv({
              onOpen: function () { callbacks.adStarted(); },
              onClose: function () { finish(true, null); },
              onError: function (err) { callbacks.adError(err); }
            });
          }
          return;
        }
        if ((self.kind === "crazygames" || self.kind === "mock") && self.sdk.ad && self.sdk.ad.requestAd) {
          self.sdk.ad.requestAd(kind, callbacks);
        } else if (self.kind === "poki" && kind === "rewarded" && typeof self.sdk.rewardedBreak === "function") {
          callbacks.adStarted();
          Promise.resolve(self.sdk.rewardedBreak()).then(function (withReward) {
            callbacks.adFinished(withReward !== false);
          }).catch(function (e) { callbacks.adError(e); });
        } else if (self.kind === "poki" && typeof self.sdk.commercialBreak === "function") {
          /* Poki ends the break by calling the callback; the returned promise
             only says the break started, so it must not close the overlay. */
          callbacks.adStarted();
          self.sdk.commercialBreak(function () { callbacks.adFinished(); });
        } else if (typeof self.sdk.requestAd === "function") {
          const ret = self.sdk.requestAd(kind, callbacks);
          if (ret && typeof ret.then === "function") {
            ret.then(function (withReward) { callbacks.adFinished(withReward); }).catch(function (e) { callbacks.adError(e); });
          }
        } else if (kind === "rewarded" && typeof self.sdk.rewardedBreak === "function") {
          callbacks.adStarted();
          Promise.resolve(self.sdk.rewardedBreak()).then(function (withReward) {
            callbacks.adFinished(withReward !== false);
          }).catch(function (e) { callbacks.adError(e); });
        } else if (typeof self.sdk.commercialBreak === "function") {
          callbacks.adStarted();
          Promise.resolve(self.sdk.commercialBreak()).then(function () { callbacks.adFinished(); }).catch(function (e) { callbacks.adError(e); });
        } else {
          finish(false, new Error("ad-unavailable"));
        }
      } catch (e) {
        finish(false, e);
      }
    });
  }
}

const cg = new PortalBridge();

exports["cg"] = cg;
  });

  /* ---- difficulty.js ---- */
  __define("difficulty.js", function (exports, require) {
/* Difficulty is authored for the first ten levels and formula-driven after
   that. The authored part is short enough to tune by hand: early waves must
   teach, not grind. From level 11 enemy health, spawn pressure and boss health
   grow geometrically on purpose, so late runs keep demanding better routing
   and upgrades instead of flattening out after level 15.

   A returning player is not secretly rubber-banded mid-run. The profile's
   best wave gives a fixed head start (up to six effective waves), so the first
   level after a long break feels like level 2-5 without a visible ramp. */

const EARLY = {
  1:  { quota: 5,  max: 5,  hp: 1.00, speed: 0.80, spawn: 1.15, elite: 0.00, boss: 0 },
  2:  { quota: 7,  max: 6,  hp: 1.08, speed: 0.86, spawn: 1.08, elite: 0.00, boss: 0 },
  3:  { quota: 9,  max: 7,  hp: 1.18, speed: 0.92, spawn: 1.02, elite: 0.00, boss: 0 },
  4:  { quota: 10, max: 8,  hp: 1.30, speed: 0.97, spawn: 0.97, elite: 0.00, boss: 0 },
  5:  { quota: 1,  max: 6,  hp: 1.42, speed: 1.02, spawn: 0.92, elite: 0.00, boss: 1.00 },
  6:  { quota: 12, max: 9,  hp: 1.55, speed: 1.06, spawn: 0.88, elite: 0.00, boss: 0 },
  7:  { quota: 14, max: 10, hp: 1.68, speed: 1.10, spawn: 0.84, elite: 0.00, boss: 0 },
  8:  { quota: 15, max: 11, hp: 1.82, speed: 1.14, spawn: 0.80, elite: 0.00, boss: 0 },
  9:  { quota: 17, max: 12, hp: 1.96, speed: 1.18, spawn: 0.76, elite: 0.00, boss: 0 },
  10: { quota: 1,  max: 7,  hp: 2.10, speed: 1.22, spawn: 0.72, elite: 0.00, boss: 1.45 }
};

/* Fixed, transparent carry-over from the profile. No live score reading.
   One step every ten best levels, capped so a long absence never starts a run
   at an unwinnable authored row. Best 17 -> +2, best 30 -> +3, best 54+ -> +6. */
function veteranOffset(bestWave) {
  const best = Number(bestWave) || 0;
  if (best < 4) return 0;
  return Math.min(6, 1 + Math.floor((best - 4) / 10));
}

function difficultyForWave(wave, bestWave) {
  const n = Math.max(1, Math.round(Number(wave) || 1));
  const offset = veteranOffset(bestWave);
  const effective = n + offset;
  if (effective <= 10) {
    const d = EARLY[effective];
    const isBoss = n % 5 === 0;
    /* The table reserves levels 5 and 10 for bosses. A veteran offset can
       land a normal wave on one of those rows, so keep its regular quota
       instead of handing out a one-pop freebie. */
    const bossRow = d.quota === 1 && !isBoss;
    /* A set-piece boss scales with the head start instead of losing its health
       multiplier when the offset skips past row 5 or 10. */
    const bossHp = isBoss ? (d.boss || 1 + offset * 0.10) : 1;
    return {
      wave: n, effective: effective, offset: offset,
      quota: bossRow ? (effective === 5 ? 10 : 17) : d.quota,
      max: bossRow ? (effective === 5 ? 8 : 12) : d.max,
      hpMul: d.hp, speedMul: d.speed,
      spawn: d.spawn, elite: d.elite, bossHp: bossHp
    };
  }
  const x = effective - 10;
  /* Geometric pressure from level 11 on: ~10.5% more enemy health per
     effective level. The authored table stays untouched, so the early game
     still teaches one-hit pops. */
  const hpMul = 2.10 * Math.pow(1.105, x);
  const speedMul = Math.min(1.84, 1.22 + x * 0.032);
  /* Quota continues the authored level-nine rhythm, then widens with a mild
     quadratic tail. It is deliberately slower than the health curve so
     clearing a wave does not turn into a chore. */
  const quota = 16 + Math.round((effective - 9) * 1.8 + x * x * 0.05);
  const max = Math.min(22, 10 + Math.floor(x * 0.70));
  const spawn = Math.max(0.28, 0.72 * Math.pow(0.972, x));
  /* No elite variants in the first twenty levels: keep that stretch close to
     the original game. New monsters and elites unlock together at 21. */
  /* Elites start after the authored ten-level teaching stretch. The chance
     grows smoothly so wave 11 is a warning, not a wall. */
  const elite = n <= 10 ? 0 : Math.min(0.30, (n - 10) * 0.02);
  const bossHp = 1.60 * Math.pow(1.08, x);
  return {
    wave: n, effective: effective, offset: offset,
    quota: quota, max: max, hpMul: hpMul, speedMul: speedMul,
    spawn: spawn, elite: elite, bossHp: bossHp
  };
}


exports["veteranOffset"] = veteranOffset;
exports["difficultyForWave"] = difficultyForWave;
  });

  /* ---- effects.js ---- */
  __define("effects.js", function (exports, require) {
const { rand, TAU, clamp } = require("util.js");

const CONFETTI_COLORS = ["#ff5c6c", "#ff9f43", "#ffd23f", "#3ddc84", "#3d8bff", "#a06bff", "#ff77b2", "#ffffff"];

class Effects {
  constructor() {
    this.sparks = [];
    this.rings = [];
    this.texts = [];
    this.ghosts = [];
    this.confettiBits = [];
    this.cap = 1500;
    this.quality = 1;
  }

  setQuality(q) { this.quality = q; this.cap = q > 0.5 ? 1500 : 460; }

  clear() {
    this.sparks.length = 0;
    this.rings.length = 0;
    this.texts.length = 0;
    this.ghosts.length = 0;
    this.confettiBits.length = 0;
  }

  _room(n) { return this.sparks.length + n < this.cap * this.quality; }

  spark(x, y, color, opts) {
    if (!this._room(1)) return;
    if (this.quality < 1 && Math.random() > this.quality) return;
    const o = opts || {};
    const a = o.angle !== undefined ? o.angle : rand(0, TAU);
    const sp = o.speed !== undefined ? o.speed : rand(60, 260);
    const life = o.life || rand(0.25, 0.6);
    this.sparks.push({
      x, y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: life,
      max: life,
      size: o.size || rand(1.6, 3.4),
      color: color,
      drag: o.drag !== undefined ? o.drag : 3.6,
      stretch: o.stretch !== undefined ? o.stretch : 0.03,
      grav: o.grav || 0
    });
  }

  burst(x, y, color, count, speed, opts) {
    const o = opts || {};
    const n = Math.min(count, 60);
    for (let i = 0; i < n; i++) {
      this.spark(x, y, color, {
        angle: rand(0, TAU),
        speed: rand(speed * 0.25, speed),
        life: o.life !== undefined ? o.life : rand(0.26, 0.7),
        size: rand(1.6, 3.6) * (o.size || 1),
        drag: 3.2,
        stretch: o.stretch !== undefined ? o.stretch : 0.04
      });
    }
  }

  confetti(x, y, count, colors) {
    const list = colors || CONFETTI_COLORS;
    const n = Math.min(count, 40);
    for (let i = 0; i < n; i++) {
      if (this.quality < 1 && Math.random() > this.quality) continue;
      const a = rand(0, TAU);
      const sp = rand(90, 340);
      const life = rand(0.55, 1.15);
      this.confettiBits.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - rand(60, 180),
        life: life,
        max: life,
        w: rand(4, 9),
        h: rand(3, 6),
        rot: rand(0, TAU),
        spin: rand(-9, 9),
        color: list[i % list.length]
      });
    }
    if (this.confettiBits.length > 320) this.confettiBits.splice(0, this.confettiBits.length - 320);
  }

  ring(x, y, color, r0, r1, life, width, opts) {
    const o = opts || {};
    /* Mass pops can emit two rings each; keep the newest and let the oldest
       finish off-screen rather than growing without a ceiling. */
    if (this.rings.length >= 240) this.rings.shift();
    this.rings.push({
      x, y, r: r0, r0: r0, r1: r1, life: life, max: life,
      color: color, width: width || 2,
      fill: !!o.fill
    });
  }

  text(x, y, str, color, size, opts) {
    const o = opts || {};
    if (this.texts.length > 40) this.texts.shift();
    this.texts.push({
      x, y, str, color,
      size: size || 14,
      life: o.life || 0.9,
      max: o.life || 0.9,
      vy: o.vy !== undefined ? o.vy : -46,
      vx: o.vx || 0,
      alpha: 1
    });
  }

  ghost(x, y, r, color) {
    if (this.ghosts.length > 28) this.ghosts.shift();
    this.ghosts.push({ x, y, r, color, life: 0.26, max: 0.26 });
  }

  update(dt) {
    const sp = this.sparks;
    for (let i = sp.length - 1; i >= 0; i--) {
      const p = sp[i];
      p.life -= dt;
      if (p.life <= 0) { sp[i] = sp[sp.length - 1]; sp.pop(); continue; }
      const d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vy *= d;
      p.vy += p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) { this.rings.splice(i, 1); continue; }
      const t = 1 - r.life / r.max;
      r.r = r.r1 * (1 - Math.pow(1 - t, 2.2)) + (r.r0 || 0) * Math.pow(1 - t, 2.2);
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      if (t.life <= 0) { this.texts.splice(i, 1); continue; }
      t.y += t.vy * dt;
      t.x += t.vx * dt;
      t.vy *= Math.exp(-1.83 * dt);
      t.alpha = clamp(t.life / t.max * 1.6, 0, 1);
    }
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i];
      g.life -= dt;
      if (g.life <= 0) this.ghosts.splice(i, 1);
    }
    for (let i = this.confettiBits.length - 1; i >= 0; i--) {
      const c = this.confettiBits[i];
      c.life -= dt;
      if (c.life <= 0) { this.confettiBits.splice(i, 1); continue; }
      c.vy += 620 * dt;
      c.vx *= Math.exp(-1.4 * dt);
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.spin * dt;
    }
  }

  draw(ctx, view) {
    let i, t;
    /* view is the padded world rectangle the camera can see; culling there
       keeps off-screen sparks free without touching what is drawn. */
    const off = (x, y, pad) => view && (x < view.x0 - pad || x > view.x1 + pad || y < view.y0 - pad || y > view.y1 + pad);
    for (i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      if (off(g.x, g.y, g.r + 10)) continue;
      const k = g.life / g.max;
      ctx.globalAlpha = k * 0.22;
      ctx.fillStyle = g.color;
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.r * (0.8 + 0.2 * k), 0, TAU);
      ctx.fill();
    }
    for (i = 0; i < this.sparks.length; i++) {
      const p = this.sparks[i];
      if (off(p.x, p.y, p.size * 3 + (p.stretch > 0 ? Math.hypot(p.vx, p.vy) * p.stretch : 0) + 10)) continue;
      const a = clamp(p.life / p.max, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      if (p.stretch > 0) {
        const vx = p.vx * p.stretch;
        const vy = p.vy * p.stretch;
        ctx.lineWidth = p.size * a;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p.x - vx, p.y - vy);
        ctx.lineTo(p.x + vx * 0.4, p.y + vy * 0.4);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * a, 0, TAU);
        ctx.fill();
      }
    }
    for (i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (off(r.x, r.y, r.r + 14)) continue;
      const k = r.life / r.max;
      ctx.globalAlpha = k * 0.85;
      if (r.fill) {
        ctx.fillStyle = r.color;
        ctx.beginPath();
        ctx.arc(r.x, r.y, Math.max(0.5, r.r), 0, TAU);
        ctx.fill();
      } else {
        ctx.strokeStyle = r.color;
        ctx.lineWidth = Math.max(0.8, r.width * k);
        ctx.beginPath();
        ctx.arc(r.x, r.y, Math.max(0.5, r.r), 0, TAU);
        ctx.stroke();
      }
    }
    for (i = 0; i < this.confettiBits.length; i++) {
      const c = this.confettiBits[i];
      if (off(c.x, c.y, Math.hypot(c.w, c.h) / 2 + 8)) continue;
      ctx.globalAlpha = clamp(c.life / c.max * 1.4, 0, 1);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    for (i = 0; i < this.texts.length; i++) {
      t = this.texts[i];
      ctx.globalAlpha = t.alpha;
      ctx.font = "900 " + t.size + "px Rubik, 'Segoe UI Black', 'Arial Black', system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = Math.max(3, t.size * 0.22);
      ctx.strokeStyle = "rgba(255,255,255,.95)";
      ctx.lineJoin = "round";
      ctx.strokeText(t.str, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.str, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }
}

exports["Effects"] = Effects;
  });

  /* ---- enemies.js ---- */
  __define("enemies.js", function (exports, require) {
const { rand, TAU, PI, clamp, norm, dist, dist2, wrapAngle } = require("util.js");

const ENEMY_DEFS = {
  drifter: { r: 19, hp: 34, speed: 66, dmg: 1, score: 10, color: "#ff6b6b", shape: "orb" },
  skipper: { r: 15, hp: 24, speed: 148, dmg: 1, score: 14, color: "#4ecb71", shape: "tri" },
  spitter: { r: 20, hp: 46, speed: 74, dmg: 1, score: 24, color: "#ffa62b", shape: "diamond" },
  splitter: { r: 23, hp: 48, speed: 74, dmg: 1, score: 22, color: "#b07cff", shape: "hex" },
  shell: { r: 25, hp: 78, speed: 46, dmg: 1, score: 32, color: "#8fa3bd", shape: "shell" },
  bomber: { r: 20, hp: 38, speed: 98, dmg: 1, score: 28, color: "#ff4d6d", shape: "bomb" },
  wisp: { r: 16, hp: 28, speed: 196, dmg: 1, score: 26, color: "#ff8ad8", shape: "wisp" },
  lancer: { r: 21, hp: 64, speed: 78, dmg: 1, score: 34, color: "#35c8e8", shape: "chevron" },
  orbiter: { r: 18, hp: 52, speed: 96, dmg: 1, score: 30, color: "#5ad1ff", shape: "orbit" },
  sniper: { r: 18, hp: 44, speed: 62, dmg: 1, score: 36, color: "#ff7a59", shape: "sniper" },
  brute: { r: 28, hp: 120, speed: 54, dmg: 1, score: 48, color: "#e85d75", shape: "brute" },
  healer: { r: 20, hp: 58, speed: 70, dmg: 1, score: 42, color: "#5be3a6", shape: "cross" },
  cluster: { r: 24, hp: 78, speed: 68, dmg: 1, score: 38, color: "#c58bff", shape: "cluster" },
  guard: { r: 24, hp: 96, speed: 64, dmg: 1, score: 52, color: "#66a8ff", shape: "guard" },
  weaver: { r: 19, hp: 62, speed: 118, dmg: 1, score: 44, color: "#ff9fd8", shape: "weaver" },
  jugg: { r: 34, hp: 220, speed: 40, dmg: 1, score: 90, color: "#ff8f5e", shape: "jugg" },
  mini: { r: 11, hp: 12, speed: 150, dmg: 1, score: 6, color: "#ffb26b", shape: "tri" },
  warden: { r: 56, hp: 780, speed: 62, dmg: 1, score: 650, color: "#ff5c8a", shape: "bossWarden", boss: true },
  colossus: { r: 72, hp: 1180, speed: 48, dmg: 1, score: 950, color: "#ffb020", shape: "bossColossus", boss: true },
  sentinel: { r: 58, hp: 860, speed: 62, dmg: 1, score: 820, color: "#43d9c4", shape: "bossGeneric", geom: "diamond", sides: 4, spikes: 4, boss: true },
  hive: { r: 64, hp: 980, speed: 54, dmg: 1, score: 900, color: "#b07cff", shape: "bossGeneric", geom: "hex", sides: 6, spikes: 0, boss: true },
  titan: { r: 82, hp: 1450, speed: 38, dmg: 1, score: 1100, color: "#ff8f5e", shape: "bossGeneric", geom: "square", sides: 4, spikes: 8, boss: true },
  phantom: { r: 54, hp: 900, speed: 72, dmg: 1, score: 1000, color: "#7fd8ff", shape: "bossGeneric", geom: "tri", sides: 3, spikes: 0, boss: true },
  nexus: { r: 66, hp: 1200, speed: 46, dmg: 1, score: 1200, color: "#ff77b2", shape: "bossGeneric", geom: "star", sides: 5, spikes: 10, boss: true },
  reaper: { r: 60, hp: 1180, speed: 66, dmg: 1, score: 1300, color: "#8f7bff", shape: "bossGeneric", geom: "scythe", sides: 6, spikes: 0, boss: true },
  leviathan: { r: 78, hp: 1650, speed: 42, dmg: 1, score: 1450, color: "#35c8e8", shape: "bossGeneric", geom: "wave", sides: 8, spikes: 0, boss: true },
  archon: { r: 68, hp: 1520, speed: 50, dmg: 1, score: 1600, color: "#ffd23f", shape: "bossGeneric", geom: "crown", sides: 8, spikes: 8, boss: true },
  void: { r: 64, hp: 1700, speed: 58, dmg: 1, score: 1750, color: "#a06bff", shape: "bossGeneric", geom: "void", sides: 3, spikes: 12, boss: true },
  apex: { r: 88, hp: 1900, speed: 46, dmg: 1, score: 2100, color: "#ff5c8a", shape: "bossGeneric", geom: "apex", sides: 6, spikes: 14, boss: true }
};

/* Bosses are met every five levels. The first twelve are authored and then
   the same geometric archetypes cycle with a higher tier, which keeps the
   bestiary deep without pretending to have two hundred unique models. */
const BOSS_ORDER = [
  "warden", "colossus", "sentinel", "hive", "titan", "phantom",
  "nexus", "reaper", "leviathan", "archon", "void", "apex"
];

function bossForWave(wave) {
  const idx = Math.max(0, Math.floor((wave || 5) / 5) - 1);
  return BOSS_ORDER[idx % BOSS_ORDER.length];
}

function makeEnemy(type, x, y, wave, diff) {
  const def = ENEMY_DEFS[type];
  if (!def) return null;
  const w = wave || 1;
  const d = diff || {};
  const hpMul = def.boss ? 1 : (d.hpMul || 1 + (w - 1) * 0.135);
  const spMul = def.boss ? 1 : (d.speedMul || 1 + Math.min(0.4, (w - 1) * 0.022));
  const grow = def.boss ? 1 : 1 + Math.min(0.12, (w - 1) * 0.005);
  const e = {
    type: type,
    def: def,
    x: x, y: y,
    vx: 0, vy: 0,
    r: def.r * grow,
    hp: def.hp * hpMul,
    maxHp: def.hp * hpMul,
    speed: def.speed * spMul,
    dmg: def.dmg,
    color: def.color,
    score: def.score,
    boss: !!def.boss,
    t: 0,
    seed: rand(0, 100),
    state: "move",
    timer: rand(0.3, 1.4),
    ai: rand(0, 1),
    flash: 0,
    hitId: -999,
    dead: false,
    angle: rand(0, TAU),
    aim: 0,
    alpha: 1,
    spin: rand(0, TAU),
    fuse: 0,
    phase: 1,
    summonT: 4,
    attackT: 1.6,
    blinkT: 4.5,
    fireT: 0,
    aura: 0,
    armor: 0,
    elite: false,
    tier: 0,
    queue: []
  };
  if (def.boss) {
    e.hp = def.hp * (d.bossHp || (1 + (w <= 5 ? 0 : Math.floor((w - 5) / 5) * 0.55)));
    e.maxHp = e.hp;
  }
  if (type === "jugg") e.armor = 0.25;
  else if (type === "brute") e.armor = 0.12;
  else if (type === "guard") e.armor = 0.08;
  return e;
}

function steer(e, tx, ty, speed, dt, agility) {
  const dx = tx - e.x;
  const dy = ty - e.y;
  const l = Math.hypot(dx, dy) || 1;
  const k = Math.min(1, (agility || 3.2) * dt);
  e.vx += ((dx / l) * speed - e.vx) * k;
  e.vy += ((dy / l) * speed - e.vy) * k;
}

function strafe(e, tx, ty, speed, dt, side) {
  const dx = tx - e.x;
  const dy = ty - e.y;
  const l = Math.hypot(dx, dy) || 1;
  const px = -dy / l;
  const py = dx / l;
  steer(e, e.x + px * side * 200 + dx / l * 60, e.y + py * side * 200 + dy / l * 60, speed, dt, 3);
}

/* Boss bullets leave from just inside the silhouette, distributed around the
   body. The old centre spawn let one dash sweep an entire ring at once. */
function bossBullet(w, e, angle, speed, radius, life, color, edge) {
  const at = edge === undefined ? 0.88 : edge;
  if (w.spawnBossBullet) w.spawnBossBullet(e, angle, speed, radius, life, color, at);
  else w.spawnBullet(e.x + Math.cos(angle) * e.r * at, e.y + Math.sin(angle) * e.r * at, angle, speed, radius, life, color);
}

function bossKeepDistance(e, p, d, speed, dt, want) {
  if (d > want + 70) steer(e, p.x, p.y, speed, dt, 1.3);
  else if (d < want - 80) steer(e, e.x - (p.x - e.x), e.y - (p.y - e.y), speed, dt, 1.3);
  else strafe(e, p.x, p.y, speed * 0.75, dt, e.ai > 0.5 ? 1 : -1);
}

function updateEnemy(e, w, dt) {
  const p = w.player;
  const d = dist(e.x, e.y, p.x, p.y);
  let slowMul = w.enemySlowMul(e);
  if (e.freeze > 0) {
    e.freeze -= dt;
    slowMul *= e.boss ? 0.88 : 0.52;
  }
  e.t += dt;
  e.flash = Math.max(0, e.flash - dt * 4.2);
  e.spin += dt * (1.4 + e.seed * 0.02);
  const speed = e.speed * slowMul;

  switch (e.type) {
    case "drifter": {
      const wob = Math.sin(e.t * 1.9 + e.seed) * 0.55;
      const a = Math.atan2(p.y - e.y, p.x - e.x) + wob;
      const k = Math.min(1, 2.6 * dt);
      e.vx += (Math.cos(a) * speed - e.vx) * k;
      e.vy += (Math.sin(a) * speed - e.vy) * k;
      break;
    }
    case "skipper": {
      const a = Math.atan2(p.y - e.y, p.x - e.x);
      const wob = Math.sin(e.t * 6.2 + e.seed) * 1.15;
      steer(e, e.x + Math.cos(a + wob) * 120, e.y + Math.sin(a + wob) * 120, speed, dt, 6);
      break;
    }
    case "spitter": {
      if (d < 240) {
        steer(e, e.x - (p.x - e.x), e.y - (p.y - e.y), speed, dt, 2.4);
      } else if (d > 330) {
        steer(e, p.x, p.y, speed, dt, 2.4);
      } else {
        strafe(e, p.x, p.y, speed * 0.8, dt, e.ai > 0.5 ? 1 : -1);
      }
      e.timer -= dt;
      if (e.timer <= 0 && d < 520) {
        e.timer = Math.max(1.15, 2.2 - w.wave * 0.03);
        const a = Math.atan2(p.y - e.y, p.x - e.x);
        w.spawnBullet(e.x + Math.cos(a) * e.r, e.y + Math.sin(a) * e.r, a, 235, 5, 5.5, "#ffc84a");
        e.attackT = 0.16;
      }
      e.attackT = Math.max(0, e.attackT - dt);
      break;
    }
    case "splitter": {
      steer(e, p.x, p.y, speed, dt, 2.2);
      break;
    }
    case "shell": {
      steer(e, p.x, p.y, speed, dt, 1.9);
      const cycle = (e.t + e.seed * 0.4) % 3.4;
      e.state = cycle > 1.85 ? "open" : "closed";
      break;
    }
    case "bomber": {
      steer(e, p.x, p.y, speed, dt, 2.8);
      if (d < 105) {
        e.fuse += dt;
        if (e.fuse > 1.0) {
          w.bomberExplode(e);
          return;
        }
      } else {
        e.fuse = Math.max(0, e.fuse - dt * 0.5);
      }
      break;
    }
    case "wisp": {
      steer(e, p.x, p.y, speed, dt, 4.6);
      e.alpha = d < 260 ? 1 : clamp(1 - (d - 260) / 160, 0.1, 1);
      break;
    }
    case "lancer": {
      if (w.wave < 4 && e.t < 2) { steer(e, p.x, p.y, speed, dt, 2); break; }
      e.timer -= dt;
      if (e.state === "move") {
        steer(e, p.x, p.y, speed, dt, 2.2);
        if (e.timer <= 0 && d < 560) {
          e.state = "telegraph";
          e.timer = 0.72;
          e.aim = Math.atan2(p.y - e.y, p.x - e.x);
          e.vx *= 0.2; e.vy *= 0.2;
        }
      } else if (e.state === "telegraph") {
        e.vx *= 0.86; e.vy *= 0.86;
        e.aim = Math.atan2(p.y - e.y, p.x - e.x);
        if (e.timer <= 0) {
          e.state = "charge";
          e.timer = 0.6;
          e.vx = Math.cos(e.aim) * 760;
          e.vy = Math.sin(e.aim) * 760;
          w.ev.sfx("wave", { low: true });
        }
      } else if (e.state === "charge") {
        e.vx *= 0.995; e.vy *= 0.995;
        if (e.timer <= 0) { e.state = "recover"; e.timer = 1.1; }
        if (e.x * e.x + e.y * e.y > (w.arenaR - e.r) * (w.arenaR - e.r)) { e.state = "recover"; e.timer = 1.3; }
      } else {
        e.vx *= 0.9; e.vy *= 0.9;
        if (e.timer <= 0) { e.state = "move"; e.timer = rand(1.4, 2.2); }
      }
      break;
    }
    case "orbiter": {
      if (d > 215) steer(e, p.x, p.y, speed, dt, 2.4);
      else strafe(e, p.x, p.y, speed * 0.9, dt, e.ai > 0.5 ? 1 : -1);
      e.timer -= dt;
      if (e.timer <= 0 && d < 560) {
        e.timer = Math.max(1.2, 2.0 - w.wave * 0.015);
        const a = Math.atan2(p.y - e.y, p.x - e.x);
        bossBullet(w, e, a + 1.35, 205, 5, 5.5, "#5ad1ff", 0.95);
        bossBullet(w, e, a - 1.35, 205, 5, 5.5, "#5ad1ff", 0.95);
        e.attackT = 0.16;
      }
      e.attackT = Math.max(0, e.attackT - dt);
      break;
    }
    case "sniper": {
      if (e.state === "aim") {
        e.vx *= 0.7; e.vy *= 0.7;
        e.aim = Math.atan2(p.y - e.y, p.x - e.x);
        e.timer -= dt;
        if (e.timer <= 0) {
          bossBullet(w, e, e.aim, 420, 5, 4.2, "#ff7a59", 0.96);
          e.state = "move";
          e.timer = Math.max(1.8, 3.0 - w.wave * 0.02);
        }
      } else {
        if (d < 300) steer(e, e.x - (p.x - e.x), e.y - (p.y - e.y), speed, dt, 3);
        else if (d > 430) steer(e, p.x, p.y, speed, dt, 2.2);
        else strafe(e, p.x, p.y, speed * 0.75, dt, e.ai > 0.5 ? 1 : -1);
        e.timer -= dt;
        if (e.timer <= 0 && d < 650) {
          e.state = "aim";
          e.timer = 0.68;
          e.aim = Math.atan2(p.y - e.y, p.x - e.x);
          w.ev.sfx && w.ev.sfx("hit", { quiet: true });
        }
      }
      break;
    }
    case "brute": {
      e.timer -= dt;
      if (e.state === "move") {
        steer(e, p.x, p.y, speed, dt, 2.1);
        if (e.timer <= 0 && d < 310) {
          e.state = "telegraph";
          e.timer = 0.55;
          e.aim = Math.atan2(p.y - e.y, p.x - e.x);
        }
      } else if (e.state === "telegraph") {
        e.vx *= 0.8; e.vy *= 0.8;
        e.aim = Math.atan2(p.y - e.y, p.x - e.x);
        if (e.timer <= 0) {
          e.state = "charge";
          e.timer = 0.48;
          e.vx = Math.cos(e.aim) * 650;
          e.vy = Math.sin(e.aim) * 650;
        }
      } else if (e.state === "charge") {
        if (e.timer <= 0) { e.state = "recover"; e.timer = 1.15; }
      } else {
        e.vx *= 0.88; e.vy *= 0.88;
        if (e.timer <= 0) { e.state = "move"; e.timer = rand(1.3, 2.1); }
      }
      break;
    }
    case "healer": {
      if (d < 260) steer(e, e.x - (p.x - e.x), e.y - (p.y - e.y), speed, dt, 2.4);
      else if (d > 380) steer(e, p.x, p.y, speed * 0.8, dt, 2);
      else strafe(e, p.x, p.y, speed * 0.65, dt, e.ai > 0.5 ? 1 : -1);
      e.healT = (e.healT || 0) - dt;
      if (e.healT <= 0) {
        e.healT = 0.55;
        for (let i = 0; i < w.enemies.length; i++) {
          const o = w.enemies[i];
          if (o === e || o.dead || o.boss || o.hp >= o.maxHp) continue;
          if (dist2(e.x, e.y, o.x, o.y) < 175 * 175) {
            o.hp = Math.min(o.maxHp, o.hp + o.maxHp * 0.045);
            o.flash = Math.max(o.flash, 0.18);
          }
        }
        e.flash = Math.max(e.flash, 0.25);
      }
      break;
    }
    case "cluster": {
      steer(e, p.x, p.y, speed, dt, 2.2);
      break;
    }
    case "guard": {
      if (d < 220) steer(e, e.x - (p.x - e.x), e.y - (p.y - e.y), speed, dt, 2.3);
      else if (d > 340) steer(e, p.x, p.y, speed * 0.8, dt, 2);
      else strafe(e, p.x, p.y, speed * 0.7, dt, e.ai > 0.5 ? 1 : -1);
      for (let i = 0; i < w.enemies.length; i++) {
        const o = w.enemies[i];
        if (o === e || o.dead || o.boss) continue;
        if (dist2(e.x, e.y, o.x, o.y) < 170 * 170) o.aura = Math.max(o.aura, 0.28);
      }
      e.flash = Math.max(e.flash, 0.08);
      break;
    }
    case "weaver": {
      const a = Math.atan2(p.y - e.y, p.x - e.x);
      const sway = Math.sin(e.t * 2.6 + e.seed) * 1.15;
      steer(e, e.x + Math.cos(a + sway) * 130, e.y + Math.sin(a + sway) * 130, speed, dt, 4.2);
      e.timer -= dt;
      if (e.timer <= 0 && d < 520) {
        e.timer = Math.max(0.7, 1.35 - w.wave * 0.012);
        const back = a + Math.PI;
        bossBullet(w, e, back + rand(-0.28, 0.28), 140, 4, 4.5, "#ff9fd8", 0.92);
        e.attackT = 0.12;
      }
      e.attackT = Math.max(0, e.attackT - dt);
      break;
    }
    case "jugg": {
      steer(e, p.x, p.y, speed, dt, 1.25);
      e.timer -= dt;
      if (e.timer <= 0 && d < 360) {
        e.timer = Math.max(2.2, 3.4 - w.wave * 0.02);
        const a = Math.atan2(p.y - e.y, p.x - e.x);
        for (let i = -2; i <= 2; i++) bossBullet(w, e, a + i * 0.16, 150, 6, 5.5, "#ff8f5e", 0.8);
        w.ev.sfx && w.ev.sfx("bossShot");
      }
      break;
    }
    case "mini": {
      steer(e, p.x, p.y, speed, dt, 3.4);
      break;
    }
    case "warden": {
      const want = 300;
      const dir = d > want ? 1 : -1;
      if (d > want + 40) steer(e, p.x, p.y, speed, dt, 1.4);
      else if (d < want - 60) steer(e, e.x - (p.x - e.x), e.y - (p.y - e.y), speed, dt, 1.4);
      else strafe(e, p.x, p.y, speed * 0.7, dt, e.ai > 0.5 ? 1 : -1);
      e.attackT -= dt;
      e.summonT -= dt;
      const rage = e.timedRage || e.hp < e.maxHp * 0.5;
      if (e.attackT <= 0) {
        e.attackT = rage ? 1.75 : 2.45;
        const n = rage ? 18 : 14;
        const off = e.aim;
        for (let i = 0; i < n; i++) {
          const a = off + (i / n) * TAU;
          bossBullet(w, e, a, 180, 6, 6.5, "#ff77b2", 0.9);
        }
        e.aim += 0.28;
        e.flash = 1;
        w.ev.sfx("bossShot");
      }
      if (e.summonT <= 0) {
        e.summonT = rage ? 4.6 : 6.4;
        w.spawnAdd("drifter", e.x + rand(-70, 70), e.y + rand(-70, 70));
        if (rage) w.spawnAdd("skipper", e.x + rand(-90, 90), e.y + rand(-90, 90));
      }
      break;
    }
    case "colossus": {
      const rage = e.timedRage || e.hp < e.maxHp * 0.5;
      if (e.state === "move") {
        steer(e, p.x, p.y, speed, dt, 1.1);
        e.attackT -= dt;
        if (e.attackT <= 0) {
          e.state = "telegraph";
          e.timer = 0.85;
          e.aim = Math.atan2(p.y - e.y, p.x - e.x);
        }
        e.summonT -= dt;
        if (e.summonT <= 0) {
          e.summonT = rage ? 2.6 : 3.4;
          const n = rage ? 22 : 18;
          const off = rand(0, TAU);
          for (let i = 0; i < n; i++) {
            bossBullet(w, e, off + (i / n) * TAU, 150, 7, 7, "#ffc84a", 0.9);
          }
          if (rage) {
            for (let i = 0; i < n; i++) {
              bossBullet(w, e, off + ((i + 0.5) / n) * TAU, 95, 7, 6, "#ff8f5e", 0.88);
            }
          }
          e.flash = 0.8;
          w.ev.sfx("bossShot");
        }
      } else if (e.state === "telegraph") {
        e.vx *= 0.82; e.vy *= 0.82;
        e.timer -= dt;
        if (e.timer <= 0) {
          e.state = "dash";
          e.timer = 0.75;
          e.vx = Math.cos(e.aim) * 640;
          e.vy = Math.sin(e.aim) * 640;
          w.ev.sfx("wave", { low: true });
        }
      } else if (e.state === "dash") {
        e.vx *= 0.99; e.vy *= 0.99;
        e.timer -= dt;
        if (e.timer <= 0) { e.state = "move"; e.attackT = rage ? 2.2 : 3.0; }
      }
      break;
    }
    case "sentinel": {
      const rage = e.timedRage || e.hp < e.maxHp * 0.5;
      bossKeepDistance(e, p, d, speed, dt, 290);
      e.attackT -= dt;
      if (e.attackT <= 0) {
        e.attackT = rage ? 1.35 : 2.0;
        e.aim = Math.atan2(p.y - e.y, p.x - e.x);
        for (let i = -1; i <= 1; i++) bossBullet(w, e, e.aim + i * 0.16, 330, 6, 5.5, "#43d9c4", 0.94);
        e.flash = 1;
        w.ev.sfx && w.ev.sfx("bossShot");
      }
      e.summonT -= dt;
      if (e.summonT <= 0) {
        e.summonT = rage ? 3.4 : 4.8;
        const off = rand(0, TAU);
        for (let i = 0; i < 8; i++) bossBullet(w, e, off + (i / 8) * TAU, 120, 7, 6, "#9ff5ea", 0.9);
      }
      break;
    }
    case "hive": {
      const rage = e.timedRage || e.hp < e.maxHp * 0.5;
      bossKeepDistance(e, p, d, speed, dt, 315);
      e.attackT -= dt;
      if (e.attackT <= 0) {
        e.attackT = rage ? 0.42 : 0.62;
        e.aim += 0.47;
        for (let k = 0; k < 3; k++) bossBullet(w, e, e.aim + (k / 3) * TAU, 155, 6, 6, "#b07cff", 0.88);
        e.flash = 0.7;
      }
      e.summonT -= dt;
      if (e.summonT <= 0) {
        e.summonT = rage ? 3.0 : 4.6;
        w.spawnAdd(rage ? "splitter" : "drifter", e.x + rand(-80, 80), e.y + rand(-80, 80));
        w.spawnAdd("mini", e.x + rand(-90, 90), e.y + rand(-90, 90));
        w.ev.sfx && w.ev.sfx("bossShot");
      }
      break;
    }
    case "titan": {
      const rage = e.timedRage || e.hp < e.maxHp * 0.5;
      bossKeepDistance(e, p, d, speed, dt, 260);
      e.attackT -= dt;
      if (e.attackT <= 0) {
        e.attackT = rage ? 2.2 : 3.0;
        const n = rage ? 26 : 20;
        const off = rand(0, TAU);
        for (let i = 0; i < n; i++) bossBullet(w, e, off + (i / n) * TAU, 145, 7, 7, "#ff8f5e", 0.9);
        for (let i = 0; i < 12; i++) bossBullet(w, e, off + ((i + 0.5) / 12) * TAU, 78, 9, 6, "#ffd0b0", 0.85);
        e.flash = 1;
        w.ev.sfx && w.ev.sfx("bossShot");
      }
      e.summonT -= dt;
      if (e.summonT <= 0) {
        e.summonT = 6.5;
        w.spawnAdd("brute", e.x + rand(-90, 90), e.y + rand(-90, 90));
      }
      break;
    }
    case "phantom": {
      const rage = e.timedRage || e.hp < e.maxHp * 0.5;
      e.blinkT -= dt;
      if (e.blinkT <= 0) {
        e.blinkT = rage ? 2.8 : 4.2;
        const a = rand(0, TAU);
        const rr = Math.min(430, w.arenaR * 0.62);
        e.x = clamp(p.x + Math.cos(a) * rr, -w.arenaR + e.r, w.arenaR - e.r);
        e.y = clamp(p.y + Math.sin(a) * rr, -w.arenaR + e.r, w.arenaR - e.r);
        e.vx = e.vy = 0;
        e.flash = 1;
        w.fx.ring(e.x, e.y, "#7fd8ff", e.r * 0.7, 70, 0.5, 3);
      }
      if (d < 260) steer(e, e.x - (p.x - e.x), e.y - (p.y - e.y), speed, dt, 1.6);
      else if (d > 420) steer(e, p.x, p.y, speed, dt, 1.7);
      e.attackT -= dt;
      if (e.attackT <= 0) {
        e.attackT = rage ? 1.5 : 2.2;
        e.aim = Math.atan2(p.y - e.y, p.x - e.x);
        for (let i = -2; i <= 2; i++) bossBullet(w, e, e.aim + i * 0.18, 300, 5, 4.8, "#7fd8ff", 0.94);
        e.flash = 0.9;
        w.ev.sfx && w.ev.sfx("bossShot");
      }
      break;
    }
    case "nexus": {
      const rage = e.timedRage || e.hp < e.maxHp * 0.5;
      bossKeepDistance(e, p, d, speed, dt, 285);
      if (e.fireT > 0) {
        e.fireT -= dt;
        e.attackT -= dt;
        if (e.attackT <= 0) {
          e.attackT = 0.18;
          e.aim += rage ? 0.72 : 0.55;
          for (let k = 0; k < 3; k++) bossBullet(w, e, e.aim + (k / 3) * TAU, 165, 6, 6.2, "#ff77b2", 0.9);
        }
        if (e.fireT <= 0) e.attackT = 2.0;
      } else {
        e.attackT -= dt;
        if (e.attackT <= 0) { e.fireT = 2.3; e.attackT = 0; e.flash = 0.8; }
      }
      break;
    }
    case "reaper": {
      const rage = e.timedRage || e.hp < e.maxHp * 0.5;
      if (e.state === "move") {
        bossKeepDistance(e, p, d, speed, dt, 260);
        e.attackT -= dt;
        e.summonT -= dt;
        if (e.attackT <= 0) {
          e.state = "telegraph";
          e.timer = 0.62;
          e.aim = Math.atan2(p.y - e.y, p.x - e.x);
        }
        if (e.summonT <= 0) {
          e.summonT = 5.2;
          const off = rand(0, TAU);
          for (let i = 0; i < 4; i++) bossBullet(w, e, off + (i / 4) * TAU, 210, 6, 5, "#8f7bff", 0.88);
        }
      } else if (e.state === "telegraph") {
        e.vx *= 0.8; e.vy *= 0.8;
        e.aim = Math.atan2(p.y - e.y, p.x - e.x);
        e.timer -= dt;
        if (e.timer <= 0) {
          e.state = "dash";
          e.timer = 0.7;
          e.vx = Math.cos(e.aim) * 760;
          e.vy = Math.sin(e.aim) * 760;
          e.attackT = rage ? 1.5 : 2.2;
          w.ev.sfx && w.ev.sfx("wave", { low: true });
        }
      } else {
        e.vx *= 0.995; e.vy *= 0.995;
        e.timer -= dt;
        e.fireT -= dt;
        if (e.fireT <= 0) {
          e.fireT = 0.16;
          for (let i = 0; i < 4; i++) bossBullet(w, e, e.aim + (i / 4) * TAU + 0.4, 200, 5, 4, "#c7baff", 0.9);
        }
        if (e.timer <= 0) { e.state = "move"; e.vx *= 0.2; e.vy *= 0.2; }
      }
      break;
    }
    case "leviathan": {
      const rage = e.timedRage || e.hp < e.maxHp * 0.5;
      bossKeepDistance(e, p, d, speed, dt, 320);
      e.attackT -= dt;
      if (e.attackT <= 0) {
        e.attackT = rage ? 2.0 : 2.8;
        e.aim = Math.atan2(p.y - e.y, p.x - e.x);
        for (let i = -4; i <= 4; i++) bossBullet(w, e, e.aim + i * 0.13, 190, 6, 6, "#35c8e8", 0.9);
        e.flash = 1;
      }
      e.summonT -= dt;
      if (e.summonT <= 0) {
        e.summonT = rage ? 3.6 : 5.2;
        const off = rand(0, TAU);
        for (let i = 0; i < 24; i++) {
          if (i % 3 === 0) continue;
          bossBullet(w, e, off + (i / 24) * TAU, 105, 7, 6.5, "#9be8ff", 0.87);
        }
        w.ev.sfx && w.ev.sfx("bossShot");
      }
      break;
    }
    case "archon": {
      const rage = e.timedRage || e.hp < e.maxHp * 0.5;
      bossKeepDistance(e, p, d, speed, dt, 275);
      e.attackT -= dt;
      if (e.attackT <= 0) {
        e.attackT = rage ? 1.6 : 2.3;
        e.phase += 1;
        if (e.phase % 2 === 0) {
          const n = rage ? 22 : 16;
          const off = rand(0, TAU);
          for (let i = 0; i < n; i++) bossBullet(w, e, off + (i / n) * TAU, 160, 6, 6, "#ffd23f", 0.9);
        } else {
          e.aim = Math.atan2(p.y - e.y, p.x - e.x);
          for (let i = -2; i <= 2; i++) bossBullet(w, e, e.aim + i * 0.17, 285, 6, 5, "#fff0a8", 0.94);
        }
        e.flash = 1;
        w.ev.sfx && w.ev.sfx("bossShot");
      }
      e.summonT -= dt;
      if (e.summonT <= 0) {
        e.summonT = 6.0;
        w.spawnAdd("guard", e.x + rand(-90, 90), e.y + rand(-90, 90));
      }
      break;
    }
    case "void": {
      const rage = e.timedRage || e.hp < e.maxHp * 0.5;
      e.blinkT -= dt;
      if (e.blinkT <= 0) {
        e.blinkT = rage ? 2.6 : 3.8;
        const a = rand(0, TAU);
        const rr = Math.min(400, w.arenaR * 0.58);
        e.x = clamp(p.x + Math.cos(a) * rr, -w.arenaR + e.r, w.arenaR - e.r);
        e.y = clamp(p.y + Math.sin(a) * rr, -w.arenaR + e.r, w.arenaR - e.r);
        e.vx = e.vy = 0;
        e.flash = 1;
        w.fx.ring(e.x, e.y, "#a06bff", e.r * 0.7, 90, 0.5, 3);
      }
      if (d < 230) steer(e, e.x - (p.x - e.x), e.y - (p.y - e.y), speed, dt, 2);
      else if (d > 380) steer(e, p.x, p.y, speed, dt, 2);
      e.attackT -= dt;
      if (e.attackT <= 0) {
        e.attackT = rage ? 0.16 : 0.23;
        e.aim += 0.65;
        for (let k = 0; k < 4; k++) bossBullet(w, e, e.aim + (k / 4) * TAU, 145, 6, 6.5, "#a06bff", 0.9);
      }
      break;
    }
    case "apex": {
      const rage = e.timedRage || e.hp < e.maxHp * 0.5;
      bossKeepDistance(e, p, d, speed, dt, 260);
      e.attackT -= dt;
      if (e.attackT <= 0) {
        e.attackT = rage ? 0.20 : 0.28;
        e.aim += 0.38;
        for (let k = 0; k < 5; k++) bossBullet(w, e, e.aim + (k / 5) * TAU, 175, 6, 6, "#ff5c8a", 0.9);
      }
      e.summonT -= dt;
      if (e.summonT <= 0) {
        e.summonT = rage ? 3.2 : 4.5;
        w.spawnAdd(rage ? "brute" : "sniper", e.x + rand(-100, 100), e.y + rand(-100, 100));
        w.spawnAdd("mini", e.x + rand(-100, 100), e.y + rand(-100, 100));
        w.ev.sfx && w.ev.sfx("bossShot");
      }
      break;
    }
    default:
      break;
  }

  e.x += e.vx * dt;
  e.y += e.vy * dt;

  {
    const lim = w.arenaR - e.r;
    const dd = Math.hypot(e.x, e.y);
    if (dd > lim) {
      const k = lim / dd;
      e.x *= k; e.y *= k;
      const nx = e.x / lim, ny = e.y / lim;
      const vn = e.vx * nx + e.vy * ny;
      if (vn > 0) { e.vx -= nx * vn * 1.4; e.vy -= ny * vn * 1.4; }
      if (e.boss && e.state === "dash") {
        e.state = "move";
        e.attackT = e.type === "colossus" ? (w.enraged ? 2.2 : 3.0) : 1.5;
        e.vx *= 0.2;
        e.vy *= 0.2;
      }
      if (e.type === "lancer" && e.state === "charge") {
        e.state = "move";
        e.timer = 1.4;
        e.vx *= 0.2;
        e.vy *= 0.2;
      }
    }
  }
}

exports["ENEMY_DEFS"] = ENEMY_DEFS;
exports["BOSS_ORDER"] = BOSS_ORDER;
exports["bossForWave"] = bossForWave;
exports["makeEnemy"] = makeEnemy;
exports["updateEnemy"] = updateEnemy;
  });

  /* ---- i18n.js ---- */
  __define("i18n.js", function (exports, require) {
const DICT = {
  en: {
    pageTitle: "POPDASH — pop monsters with a dash",
    pageDesc: "POPDASH is a fast dash-only arcade game: dash through monsters to pop them, refill charges, unlock abilities and beat geometric bosses.",
    ogTitle: "POPDASH — dash through everything",
    ogDesc: "Pop colourful monsters with a dash, build combos and beat your record.",
    adTitle: "SHORT AD BREAK",
    adSub: "The game will continue right after the ad.",
    adReviveSub: "Watch the ad to return with full hearts and dashes.",
    adUnavailable: "No ad available right now. Try again later.",
    reviveAd: "WATCH AD · REVIVE",
    reviveGem: "REVIVE · {n}",
    skip: "SKIP",
    pause: "PAUSE",
    sound: "SOUND",
    mute: "Mute sound",
    unmute: "Unmute sound",
    goal: "POPPED",
    level: "LEVEL",
    dash: "DASH",
    combo: "COMBO",
    bestChain: "BEST CHAIN",
    bonus: "BONUS",
    best: "BEST",
    score: "SCORE",
    kills: "POPS",
    time: "TIME",
    boss: "BOSS",
    bestScore: "BEST SCORE",
    bestLevel: "BEST LEVEL",
    totalKills: "TOTAL POPS",
    play: "PLAY",
    continueRun: "CONTINUE",
    newRun: "NEW RUN",
    howto: "HOW TO PLAY",
    settings: "SETTINGS",
    fullscreen: "FULLSCREEN",
    language: "LANGUAGE",
    on: "ON",
    off: "OFF",
    high: "HIGH",
    low: "LOW",
    back: "BACK",
    resume: "RESUME",
    restart: "RESTART",
    quit: "QUIT TO MENU",
    gotit: "LET'S GO",
    menu: "MENU",
    again: "PLAY AGAIN",
    newRecord: "NEW RECORD!",
    eyebrow: "ONE MOVE. PURE ARCADE.",
    tagline: "Dash through. Pop everything.",
    tagline2: "Dash-only arcade. Pop monsters, stack abilities, chase the record.",
    build: "v1.0 · MOUSE & TOUCH",
    rule0: "You are the blue hero. Your only move is a dash.",
    ctrlDash: "DASH",
    ctrlPause: "PAUSE",
    ctrlPick: "PICK",
    rule1t: "DASH = POP.",
    rule1: "Dash through a monster to pop it. Line up a crowd for a chain.",
    rule2t: "POPS REFILL THE DASH.",
    rule2: "Each pop returns charge. From level 11 a dash takes three pops; a closed shell breaks a charge.",
    chargeBreak: "CHARGE BROKEN",
    bossRage: "BOSS ENRAGED!",
    bossRageSub: "The fight is taking too long — adds incoming.",
    rule3t: "YOU ARE SAFE WHILE DASHING.",
    rule3: "Fly through monsters and their shots. Standing still gets you hit.",
    rule4t: "CLEAR LEVELS. BUY ABILITIES.",
    rule4: "Pop the quota, then pick one ability. Every 5th level is a boss.",
    tip: "Tip: herd monsters together, then dash through the whole group.",
    draftTitle: "ABILITY SHOP",
    draftSub: "One ability per level.",
    draftWallet: "TO SPEND",
    draftSkip: "KEEP POPS",
    draftPoor: "NOT ENOUGH POPS",
    bestTag: "BEST",
    wallet: "POPS",
    draftWave: "LEVEL {n} CLEARED",
    maxed: "MAX",
    newTag: "NEW",
    lvl: "LVL",
    levelShort: "L",
    paused: "PAUSED",
    runEnded: "GAME OVER",
    waveShort: "LEVEL",
    touchHint: "TAP TO DASH",
    rotate: "Rotate for the full arena",
    sfxVol: "SOUND",
    musicVol: "MUSIC",
    optShake: "SCREEN SHAKE",
    resetData: "RESET PROGRESS",
    resetConfirm: "Progress cleared.",
    resetSure: "Click again to erase everything",
    waveIncoming: "LEVEL {n}",
    waveIncomingSub: "POP THE MONSTERS!",
    bossIncoming: "{name} APPEARS!",
    bossIncomingSub: "POP THE BOSS!",
    waveClearToast: "LEVEL {n} CLEARED!",
    secondChance: "SECOND CHANCE!",
    secondChanceSub: "Time stops — a heart flies back to you!",
    popText: "POP!",
    execText: "FINISH!",
    multiPop: "{n}x POP!",
    healAmount: "+{n} ♥",
    healHalf: "+½ ♥",
    slowmoText: "SLOW-MO!",
  speedBonus: "SPEED BONUS +{n}",
  goldRush: "GOLD RUSH!",
  goldRushSub: "Golden monsters — double score and double pops!",
  goldShort: "GOLD x2",
  enraged: "THEY ARE FURIOUS!",
  enragedSub: "Faster enemies, +50% score. Keep popping!",
  enragedShort: "FURIOUS +50%",
    recordToast: "NEW RECORD!",
    goalDone: "LEVEL CLEARED!",
    bossWarden: "WARDEN",
    bossColossus: "COLOSSUS",
    bossSentinel: "SENTINEL",
    bossHive: "HIVE",
    bossTitan: "TITAN",
    bossPhantom: "PHANTOM",
    bossNexus: "NEXUS",
    bossReaper: "REAPER",
    bossLeviathan: "LEVIATHAN",
    bossArchon: "ARCHON",
    bossVoid: "VOID",
    bossApex: "APEX",
    shieldLabel: "SHIELD",
    shieldLocked: "Unlocks after level 10",
    shieldDesc: "Blocks one hit.",
    shieldMax: "Shield is maxed.",
    shieldOpen: "OPEN",
    shieldLvl: "LV.{n}",
    shieldHit: "SHIELD!",
    coachDash: "DASH!",
    coachDashSub: "Click or tap where to dash",
    coachDashSubTouch: "Tap where to dash",
    touchHelp: "Tap anywhere to dash there.",
    coachGoal: "POP {n} MONSTERS",
    coachGoalSub: "The counter is at the top",
    up_edge_n: "Power",
    up_edge_d: "+30% dash damage.",
    up_reach_n: "Reach",
    up_reach_d: "+22% dash range.",
    up_phase_n: "Charge",
    up_phase_d: "+1 dash charge.",
    up_flux_n: "Recharge",
    up_flux_d: "22% faster recharge.",
    up_sharp_n: "Width",
    up_sharp_d: "+45% hit width.",
    up_after_n: "Trail",
    up_after_d: "Dash leaves fire.",
    up_burst_n: "Blast",
    up_burst_d: "Pops may explode.",
    up_siphon_n: "Leech",
    up_siphon_d: "Heal every 12 pops.",
    up_slow_n: "Slow",
    up_slow_d: "Nearby enemies slow down.",
    up_time_n: "Combo",
    up_time_d: "Combo lasts longer.",
    up_exec_n: "Execute",
    up_exec_d: "10% chance to finish wounded monsters.",
    up_twin_n: "Twin",
    up_twin_d: "Hit start and end.",
    up_bullet_n: "Slow-mo",
    up_bullet_d: "5 pops slows time.",
    up_parry_n: "Deflect",
    up_parry_d: "Wider bullet parry.",
    up_swift_n: "Impulse",
    up_swift_d: "Dash refunds 11% charge.",
    up_wind_n: "Revive",
    up_wind_d: "Survive 1 lethal hit.",
    up_magnet_n: "Magnet",
    up_magnet_d: "Dash pulls enemies.",
    up_bargain_n: "Bargain",
    up_bargain_d: "All abilities -30%.",
    up_greed_n: "Greed",
    up_greed_d: "+1 pop per kill.",
    up_vitality_n: "Heart",
    up_vitality_d: "+1 max heart.",
    up_frost_n: "Frost",
    up_frost_d: "Dash slows enemies.",
    up_overdrive_n: "Overdrive",
    up_overdrive_d: "Empty dash recharges faster.",
    up_ricochet_n: "Chain",
    up_ricochet_d: "Kills arc to 3 enemies.",
    up_vampire_n: "Vampire",
    up_vampire_d: "Every 30 pops restores 50% of hearts.",
    vampireHeal: "VAMPIRE +50% ♥",

    mouse: "MOUSE",
    quests: "QUESTS",
    questsSub: "Small goals. Claim diamonds.",
    questDash: "Make {n} dashes",
    questKills: "Pop {n} monsters",
    questLevel: "Reach level {n}",
    questRuns: "Complete {n} runs",
    questBoss: "Defeat bosses: {n}",
    questScore: "Score {n} in one run",
    questDashShort: "DASHES",
    questKillsShort: "POPS",
    questLevelShort: "LEVEL",
    questRunsShort: "RUNS",
    questBossShort: "BOSSES",
    questScoreShort: "SCORE",
    questProgress: "{n} / {total}",
    questReward: "REWARD",
    questClaim: "CLAIM",
    questReady: "REWARD READY",
    questStripReady: "CLAIM",
    questStripReadyMany: "REWARDS",
    questStripLabel: "{name} · {n}/{total}",
    questsSub2: "Every completed quest pays diamonds.",
    questAdTitle: "Watch a short ad",
    questAdNote: "{used}/{cap} today · once every 4 min",
    questAdWatch: "WATCH",
    questAdWait: "WAIT",
    questAdLoading: "LOADING",
    questAdCapped: "DONE",
    questAdNone: "NO ADS",
    questAdNow: "READY",
    questAdDone: "TOMORROW",
    shop: "SHOP",
    shopTitle: "SHOP",
    shopSkins: "SKINS",
    shopMaps: "MAPS",
    shopAbilities: "ABILITIES",
    shopSkinsSub: "Five free recolours. Paid skins add real shapes and patterns.",
    shopMapsSub: "Pick the arena floor. It no longer changes on its own.",
    shopAbilitiesSub: "Start higher or begin every run stronger.",
    shopStartTitle: "START LEVEL",
    shopPerksTitle: "PERMANENT UPGRADES",
    shopPerkNote: "Bought upgrades are removed from that run's drafts.",
    shopBuy: "BUY",
    shopOwned: "OWNED",
    shopSelected: "SELECTED",
    shopSelect: "SELECT",
    shopEquip: "EQUIP",
    shopFree: "FREE",
    shopDiamonds: "DIAMONDS",
    shopNoDiamonds: "Not enough diamonds.",
    shopBought: "Purchased!",
    shopSpecial: "SPECIAL",
    startLevel: "LEVEL {n}",
    startLevelDesc: "Start a run at level {n}.",
    startLevelSeedDesc: "Starts just before a boss with a small ability pack.",
    startLevel0: "LEVEL 1",
    startLevel0Desc: "Start from the beginning.",
    skin_classic_n: "Classic",
    skin_mint_n: "Mint",
    skin_coral_n: "Coral",
    skin_sun_n: "Sunny",
    skin_grape_n: "Grape",
    skin_tennis_n: "Tennis ball",
    skin_basketball_n: "Basketball",
    skin_shadow_n: "Shadow",
    skin_candy_n: "Candy",
    skin_ninja_n: "Ninja",
    skin_lava_n: "Lava",
    skin_ice_n: "Ice",
    skin_galaxy_n: "Galaxy",
    skin_gold_n: "Gold",
    skin_beach_n: "Beach ball",
    skin_football_n: "Football",
    skin_disco_n: "Disco ball",
    map_meadow_n: "Meadow",
    map_mint_n: "Mint",
    map_sunset_n: "Sunset",
    map_ocean_n: "Ocean",
    map_twilight_n: "Twilight",
    map_desert_n: "Desert",
    map_cosmos_n: "Cosmos",
    map_berry_n: "Berry",
    map_forest_n: "Forest",
    map_neon_n: "Neon",
    map_meadow_d: "Warm cream and orange.",
    map_mint_d: "Fresh green tiles.",
    map_sunset_d: "Soft coral light.",
    map_ocean_d: "Cool cyan ripples.",
    map_twilight_d: "Lavender dusk.",
    map_desert_d: "Golden sand.",
    map_cosmos_d: "Deep space violet.",
    map_berry_d: "Pink stripes that keep every bullet readable.",
    map_forest_d: "Deep green with a dotted lattice.",
    map_neon_d: "Dark grid with cyan and magenta glow.",
    map_lagoon_n: "Lagoon",
    map_lagoon_d: "Warm turquoise with light ripples.",
    map_ember_n: "Embers",
    map_ember_d: "A dark map lit by glowing embers.",
    perk_parry_n: "Perfect Deflect",
    perk_parry_d: "Start every run with Deflect II.",
    perk_phase_n: "Extra Charge",
    perk_phase_d: "Start every run with +1 dash.",
    perk_swift_n: "Running Start",
    perk_swift_d: "Start every run with Impulse II.",
    perk_magnet_n: "Heavy Magnet",
    perk_magnet_d: "Start every run with Magnet II.",
    perk_frost_n: "Cold Start",
    perk_frost_d: "Start every run with Frost I.",
    perk_shield_n: "Personal Shield",
    perk_shield_d: "Start with Shield I. It activates from level 11.",
  },
  ru: {
    pageTitle: "POPDASH — лопай монстриков рывком",
    pageDesc: "POPDASH — быстрая аркада только с рывком: лопай монстриков, возвращай заряды, открывай способности и побеждай геометрических боссов.",
    ogTitle: "POPDASH — рывок и всё лопнуло",
    ogDesc: "Лопай цветных монстриков рывком, собирай комбо и бей рекорды.",
    adTitle: "КОРОТКИЙ РЕКЛАМНЫЙ ПЕРЕРЫВ",
    adSub: "Игра продолжится сразу после рекламы.",
    adReviveSub: "Посмотри рекламу, чтобы вернуться со всеми сердцами и рывками.",
    adUnavailable: "Реклама сейчас недоступна. Попробуй позже.",
    reviveAd: "РЕКЛАМА · ВОЗРОДИТЬСЯ",
    reviveGem: "ВОЗРОДИТЬСЯ · {n}",
    skip: "ПРОПУСТИТЬ",
    pause: "ПАУЗА",
    sound: "ЗВУК",
    mute: "Выключить звук",
    unmute: "Включить звук",
    goal: "ЛОПНУТО",
    level: "УРОВЕНЬ",
    dash: "РЫВОК",
    combo: "КОМБО",
    bestChain: "ЛУЧШАЯ СЕРИЯ",
    bonus: "БОНУС",
    best: "РЕКОРД",
    score: "СЧЁТ",
    kills: "ЛОПНУТО",
    time: "ВРЕМЯ",
    boss: "БОСС",
    bestScore: "РЕКОРД",
    bestLevel: "УРОВЕНЬ",
    totalKills: "ЛОПНУТО",
    play: "ИГРАТЬ",
    continueRun: "ПРОДОЛЖИТЬ",
    newRun: "НОВАЯ ИГРА",
    howto: "КАК ИГРАТЬ",
    settings: "НАСТРОЙКИ",
    fullscreen: "НА ВЕСЬ ЭКРАН",
    language: "ЯЗЫК",
    on: "ВКЛ",
    off: "ВЫКЛ",
    high: "ВЫСОКО",
    low: "НИЗКО",
    back: "НАЗАД",
    resume: "ПРОДОЛЖИТЬ",
    restart: "ЗАНОВО",
    quit: "В ГЛАВНОЕ МЕНЮ",
    gotit: "ПОЕХАЛИ!",
    menu: "В МЕНЮ",
    again: "ИГРАТЬ СНОВА",
    newRecord: "НОВЫЙ РЕКОРД!",
    eyebrow: "ОДНО ДВИЖЕНИЕ. ЧИСТАЯ АРКАДА.",
    tagline: "Рывок — и всё лопнуло!",
    tagline2: "Только рывок. Лопай монстриков, собирай способности, бей рекорд.",
    build: "v1.0 · МЫШЬ И СЕНСОР",
    rule0: "Ты — синий герой. Твой единственный приём — рывок.",
    ctrlDash: "РЫВОК",
    ctrlPause: "ПАУЗА",
    ctrlPick: "ВЫБРАТЬ",
    rule1t: "РЫВОК = ЛОПНУЛ.",
    rule1: "Пролети сквозь монстрика — он лопнет. Собери их в линию.",
    rule2t: "ЛОПКИ ВОЗВРАЩАЮТ РЫВОК.",
    rule2: "Каждый поп возвращает заряд. С 11-го уровня для рывка нужно три попа, а закрытая броня разбивает заряд.",
    chargeBreak: "ЗАРЯД РАЗБИТ",
    bossRage: "БОСС В ЯРОСТИ!",
    bossRageSub: "Бой затянулся — прибывает подмога.",
    rule3t: "ВО ВРЕМЯ РЫВКА ТЫ НЕУЯЗВИМ.",
    rule3: "Пролетай сквозь врагов и их снаряды. Стоишь — получаешь урон.",
    rule4t: "ПРОХОДИ УРОВНИ. КОПИ СПОСОБНОСТИ.",
    rule4: "Лопни норму и выбери одну способность. Каждый 5-й уровень — босс.",
    tip: "Совет: собери монстриков кучкой и пролети сквозь всех.",
    draftTitle: "МАГАЗИН СПОСОБНОСТЕЙ",
    draftSub: "Одна способность за уровень.",
    draftWallet: "МОЖНО ПОТРАТИТЬ",
    draftSkip: "ОСТАВИТЬ ПОПЫ",
    draftPoor: "НЕ ХВАТАЕТ ПОПОВ",
    bestTag: "ТОП",
    wallet: "ПОПЫ",
    draftWave: "УРОВЕНЬ {n} ПРОЙДЕН",
    maxed: "МАКС",
    newTag: "НОВОЕ",
    lvl: "УР.",
    levelShort: "УР.",
    paused: "ПАУЗА",
    runEnded: "ИГРА ОКОНЧЕНА",
    waveShort: "УРОВЕНЬ",
    touchHint: "ТАП — РЫВОК",
    rotate: "Поверни устройство для полной арены",
    sfxVol: "ЗВУК",
    musicVol: "МУЗЫКА",
    optShake: "ТРЯСКА ЭКРАНА",
    resetData: "СБРОСИТЬ ПРОГРЕСС",
    resetConfirm: "Прогресс сброшен.",
    resetSure: "Нажми ещё раз, чтобы стереть всё",
    waveIncoming: "УРОВЕНЬ {n}",
    waveIncomingSub: "ЛОПАЙ МОНСТРИКОВ!",
    bossIncoming: "{name}!",
    bossIncomingSub: "ЛОПНИ БОССА!",
    waveClearToast: "УРОВЕНЬ {n} ПРОЙДЕН!",
    secondChance: "ВТОРОЙ ШАНС!",
    secondChanceSub: "Время замирает — сердечко возвращается к тебе!",
    popText: "ЛОП!",
    execText: "ДОБИТ!",
    multiPop: "{n}x ЛОП!",
    healAmount: "+{n} ♥",
    healHalf: "+½ ♥",
    slowmoText: "ЗАМЕДЛЕНИЕ!",
  speedBonus: "БОНУС ЗА СКОРОСТЬ +{n}",
  goldRush: "ЗОЛОТАЯ ЛИХОРАДКА!",
  goldRushSub: "Золотые монстры — двойные очки и двойные попы!",
  goldShort: "ЗОЛОТО x2",
  enraged: "ОНИ В ЯРОСТИ!",
  enragedSub: "Враги быстрее, очки +50%. Не останавливайся!",
  enragedShort: "ЯРОСТЬ +50%",
    recordToast: "НОВЫЙ РЕКОРД!",
    goalDone: "УРОВЕНЬ ПРОЙДЕН!",
    bossWarden: "СТРАЖ",
    bossColossus: "ГРОМИЛА",
    bossSentinel: "ЧАСОВОЙ",
    bossHive: "УЛЕЙ",
    bossTitan: "ТИТАН",
    bossPhantom: "ФАНТОМ",
    bossNexus: "НЕКСУС",
    bossReaper: "ЖНЕЦ",
    bossLeviathan: "ЛЕВИАФАН",
    bossArchon: "АРХОНТ",
    bossVoid: "ПУСТОТА",
    bossApex: "АПЕКС",
    shieldLabel: "ЩИТ",
    shieldLocked: "Откроется после 10 уровня",
    shieldDesc: "Поглощает один удар.",
    shieldMax: "Щит на максимуме.",
    shieldOpen: "ОТКРЫТ",
    shieldLvl: "УР.{n}",
    shieldHit: "ЩИТ!",
    coachDash: "РЫВОК!",
    coachDashSub: "Кликни или тапни, куда лететь",
    coachDashSubTouch: "Тапни, куда лететь",
    touchHelp: "Тапни в любом месте — рывок туда.",
    coachGoal: "ЛОПНИ {n} МОНСТРИКОВ",
    coachGoalSub: "Счётчик сверху экрана",
    up_edge_n: "Сила",
    up_edge_d: "Урон рывка +30%.",
    up_reach_n: "Дальность",
    up_reach_d: "Дальность +22%.",
    up_phase_n: "Заряд",
    up_phase_d: "+1 рывок.",
    up_flux_n: "Перезарядка",
    up_flux_d: "Быстрее на 22%.",
    up_sharp_n: "Ширина",
    up_sharp_d: "Зона удара +45%.",
    up_after_n: "След",
    up_after_d: "За рывком горит огонь.",
    up_burst_n: "Взрыв",
    up_burst_d: "Монстрики взрываются.",
    up_siphon_n: "Вампиризм",
    up_siphon_d: "Лечение за 12 лопаний.",
    up_slow_n: "Замедление",
    up_slow_d: "Враги рядом медленнее.",
    up_time_n: "Комбо",
    up_time_d: "Комбо длится дольше.",
    up_exec_n: "Добивание",
    up_exec_d: "С шансом 10% добивает раненых.",
    up_twin_n: "Двойной",
    up_twin_d: "Удар в начале и конце.",
    up_bullet_n: "Слоу-мо",
    up_bullet_d: "5 лопаний — слоу-мо.",
    up_parry_n: "Отражение",
    up_parry_d: "Шире отбивает снаряды.",
    up_swift_n: "Импульс",
    up_swift_d: "Рывок возвращает 11% заряда.",
    up_wind_n: "Возрождение",
    up_wind_d: "Спасает от 1 удара.",
    up_magnet_n: "Магнит",
    up_magnet_d: "Рывок притягивает врагов.",
    up_bargain_n: "Скидка",
    up_bargain_d: "Все способности -30%.",
    up_greed_n: "Жадность",
    up_greed_d: "+1 поп за монстрика.",
    up_vitality_n: "Сердце",
    up_vitality_d: "+1 сердце.",
    up_frost_n: "Мороз",
    up_frost_d: "Рывок замедляет врагов.",
    up_overdrive_n: "Разгон",
    up_overdrive_d: "Пустой заряд быстрее.",
    up_ricochet_n: "Цепь",
    up_ricochet_d: "Лопание бьёт 3 врагов.",
    up_vampire_n: "Жажда",
    up_vampire_d: "Каждые 30 лопаний лечат 50% сердец.",
    vampireHeal: "ЖАЖДА +50% ♥",

    mouse: "МЫШЬ",
    quests: "КВЕСТЫ",
    questsSub: "Маленькие цели. Награда — алмазы.",
    questDash: "Сделай {n} рывков",
    questKills: "Лопни монстров: {n}",
    questLevel: "Дойди до {n} уровня",
    questRuns: "Заверши забегов: {n}",
    questBoss: "Победи боссов: {n}",
    questScore: "Очки за забег: {n}",
    questDashShort: "РЫВКИ",
    questKillsShort: "ЛОПНУТО",
    questLevelShort: "УРОВЕНЬ",
    questRunsShort: "ЗАБЕГИ",
    questBossShort: "БОССЫ",
    questScoreShort: "ОЧКИ",
    questProgress: "{n} / {total}",
    questReward: "НАГРАДА",
    questClaim: "ЗАБРАТЬ",
    questReady: "НАГРАДА ГОТОВА",
    questStripReady: "ЗАБРАТЬ",
    questStripReadyMany: "НАГРАДЫ",
    questStripLabel: "{name} · {n}/{total}",
    questsSub2: "Каждый квест приносит алмазы.",
    questAdTitle: "Смотри рекламу",
    questAdNote: "Сегодня {used}/{cap} · раз в 4 мин",
    questAdWatch: "СМОТРЕТЬ",
    questAdWait: "ЖДИ",
    questAdLoading: "ЗАГРУЗКА",
    questAdCapped: "ВСЁ",
    questAdNone: "НЕТ",
    questAdNow: "ГОТОВО",
    questAdDone: "ЗАВТРА",
    shop: "МАГАЗИН",
    shopTitle: "МАГАЗИН",
    shopSkins: "СКИНЫ",
    shopMaps: "КАРТЫ",
    shopAbilities: "СПОСОБНОСТИ",
    shopSkinsSub: "Пять бесплатных перекрасов. Платные скины добавляют настоящие формы и узоры.",
    shopMapsSub: "Выбери пол арены. Сам он больше не меняется.",
    shopAbilitiesSub: "Начни выше или усиль каждый забег.",
    shopStartTitle: "СТАРТОВЫЙ УРОВЕНЬ",
    shopPerksTitle: "ПОСТОЯННЫЕ УСИЛЕНИЯ",
    shopPerkNote: "Купленные усиления больше не попадаются в драфтах.",
    shopBuy: "КУПИТЬ",
    shopOwned: "КУПЛЕНО",
    shopSelected: "ВЫБРАНО",
    shopSelect: "ВЫБРАТЬ",
    shopEquip: "НАДЕТЬ",
    shopFree: "БЕСПЛАТНО",
    shopDiamonds: "АЛМАЗЫ",
    shopNoDiamonds: "Не хватает алмазов.",
    shopBought: "Куплено!",
    shopSpecial: "ОСОБЫЙ",
    startLevel: "УРОВЕНЬ {n}",
    startLevelDesc: "Начни забег с {n} уровня.",
    startLevelSeedDesc: "Старт перед боссом с небольшим набором способностей.",
    startLevel0: "УРОВЕНЬ 1",
    startLevel0Desc: "Начать с самого начала.",
    skin_classic_n: "Классика",
    skin_mint_n: "Мята",
    skin_coral_n: "Коралл",
    skin_sun_n: "Солнышко",
    skin_grape_n: "Виноград",
    skin_tennis_n: "Теннисный мяч",
    skin_basketball_n: "Баскетбольный мяч",
    skin_shadow_n: "Тень",
    skin_candy_n: "Конфета",
    skin_ninja_n: "Ниндзя",
    skin_lava_n: "Лава",
    skin_ice_n: "Лёд",
    skin_galaxy_n: "Галактика",
    skin_gold_n: "Золото",
    skin_beach_n: "Пляжный мяч",
    skin_football_n: "Футбольный мяч",
    skin_disco_n: "Диско-шар",
    map_meadow_n: "Луг",
    map_mint_n: "Мята",
    map_sunset_n: "Закат",
    map_ocean_n: "Океан",
    map_twilight_n: "Сумерки",
    map_desert_n: "Пустыня",
    map_cosmos_n: "Космос",
    map_berry_n: "Ягода",
    map_forest_n: "Лес",
    map_neon_n: "Неон",
    map_meadow_d: "Тёплый крем и оранж.",
    map_mint_d: "Свежая зелень.",
    map_sunset_d: "Мягкий коралловый свет.",
    map_ocean_d: "Прохладная бирюза.",
    map_twilight_d: "Лавандовые сумерки.",
    map_desert_d: "Золотой песок.",
    map_cosmos_d: "Глубокий фиолетовый космос.",
    map_berry_d: "Розовые полосы, пули на них читаются.",
    map_forest_d: "Глубокий зелёный с сеткой точек.",
    map_neon_d: "Тёмная сетка с бирюзовым и малиновым свечением.",
    map_lagoon_n: "Лагуна",
    map_lagoon_d: "Тёплая бирюза и блики на воде.",
    map_ember_n: "Угли",
    map_ember_d: "Тёмная карта с раскалёнными углями.",
    perk_parry_n: "Идеальное отражение",
    perk_parry_d: "Каждый забег начинается с «Отражения II».",
    perk_phase_n: "Дополнительный заряд",
    perk_phase_d: "Каждый забег начинается с +1 рывка.",
    perk_swift_n: "С места в карьер",
    perk_swift_d: "Каждый забег начинается с «Импульса II».",
    perk_magnet_n: "Сильный магнит",
    perk_magnet_d: "Каждый забег начинается с «Магнита II».",
    perk_frost_n: "Холодный старт",
    perk_frost_d: "Каждый забег начинается с «Мороза I».",
    perk_shield_n: "Личный щит",
    perk_shield_d: "Начинай с «Щитом I». Он работает с 11 уровня.",
  }
};

/* Short per-level notes shown on ability cards, so players know what each level adds. */
const LEVELS = {
  edge: {
    en: ["+30% damage", "+60% damage", "+90% damage", "+120% damage"],
    ru: ["+30% урона", "+60% урона", "+90% урона", "+120% урона"]
  },
  reach: {
    en: ["+22% range", "+44% range", "+66% range"],
    ru: ["+22% дальности", "+44% дальности", "+66% дальности"]
  },
  phase: {
    en: ["+1 charge", "+2 charges", "+3 charges"],
    ru: ["+1 заряд", "+2 заряда", "+3 заряда"]
  },
  flux: {
    en: ["+22% recharge", "+44% recharge", "+66% recharge"],
    ru: ["+22% перезарядки", "+44% перезарядки", "+66% перезарядки"]
  },
  sharp: {
    en: ["+45% width", "+90% width"],
    ru: ["+45% ширина", "+90% ширина"]
  },
  after: {
    en: ["burning trail", "longer, stronger trail"],
    ru: ["огненный след", "длиннее и сильнее"]
  },
  burst: {
    en: ["32% chance to explode", "46% chance to explode", "60% chance to explode"],
    ru: ["32% шанс взрыва", "46% шанс взрыва", "60% шанс взрыва"]
  },
  siphon: {
    en: ["heal per 12 pops", "heal per 8 pops"],
    ru: ["лечит за 12 лопнутых", "лечит за 8 лопнутых"]
  },
  slow: {
    en: ["-30% enemy speed", "-60% enemy speed"],
    ru: ["−30% к скорости врагов", "−60% к скорости врагов"]
  },
  time: {
    en: ["+60% combo", "+120% combo", "+180% combo"],
    ru: ["+60% комбо", "+120% комбо", "+180% комбо"]
  },
  exec: {
    en: ["10% chance below 70% HP"],
    ru: ["добивает ниже 70% здоровья"]
  },
  twin: {
    en: ["start + end hit"],
    ru: ["удар в начале и конце"]
  },
  bullet: {
    en: ["slow-mo after 5 pops"],
    ru: ["замедление после 5 лопаний"]
  },
  parry: {
    en: ["bigger deflect", "huge deflect"],
    ru: ["больше радиус отражения", "огромный радиус отражения"]
  },
  swift: {
    en: ["+11% charge back", "+22% charge back", "+33% charge back"],
    ru: ["+11% заряда", "+22% заряда", "+33% заряда"]
  },
  wind: {
    en: ["survive 1 hit", "survive 2 hits"],
    ru: ["спасает 1 раз", "спасает 2 раза"]
  },
  magnet: {
    en: ["pulls monsters", "stronger pull"],
    ru: ["притягивает монстров", "сильнее притягивает монстров"]
  },
  bargain: {
    en: ["30% off all abilities"],
    ru: ["−30% на все способности"]
  },
  greed: {
    en: ["+1 pop per kill", "+2 pops per kill"],
    ru: ["+1 поп за монстрика", "+2 попа за монстрика"]
  },
  vitality: {
    en: ["+1 max heart", "+2 max hearts"],
    ru: ["+1 сердце", "+2 сердца"]
  },
  frost: {
    en: ["strong slow", "longer slow"],
    ru: ["сильное замедление", "дольше держится"]
  },
  overdrive: {
    en: ["faster recharge when empty"],
    ru: ["быстрая перезарядка вхолостую"]
  },
  ricochet: {
    en: ["arcs to 3 enemies"],
    ru: ["цепь по 3 врагам"]
  },
  vampire: {
    en: ["30 pops = half hearts"],
    ru: ["30 лопаний = половина сердец"]
  }
};

function levelInfo(id) {
  const e = LEVELS[id];
  if (!e) return [];
  return e[lang] || e.en;
}

let lang = "en";

function getLang() { return lang; }

function setLang(l) {
  lang = DICT[l] ? l : "en";
  document.documentElement.lang = lang;
  applyStatic();
}

function t(key, vars) {
  let s = DICT[lang][key];
  if (s === undefined) s = DICT.en[key];
  if (s === undefined) return key;
  if (vars) {
    for (const k in vars) s = s.split("{" + k + "}").join(String(vars[k]));
  }
  return s;
}

function applyStatic(root) {
  const scope = root || document;
  const els = scope.querySelectorAll("[data-i18n]");
  for (let i = 0; i < els.length; i++) els[i].textContent = t(els[i].getAttribute("data-i18n"));
  if (scope === document) {
    document.title = t("pageTitle");
    const desc = document.querySelector('meta[name="description"]');
    const ogTitle = document.querySelector('meta[property="og:title"]');
    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (desc) desc.setAttribute("content", t("pageDesc"));
    if (ogTitle) ogTitle.setAttribute("content", t("ogTitle"));
    if (ogDesc) ogDesc.setAttribute("content", t("ogDesc"));
  }
}

function detectLang(locale) {
  const l = String(locale || navigator.language || "en").toLowerCase();
  if (l.startsWith("ru") || l.startsWith("uk") || l.startsWith("be") || l.startsWith("kk")) return "ru";
  return "en";
}

exports["levelInfo"] = levelInfo;
exports["getLang"] = getLang;
exports["setLang"] = setLang;
exports["t"] = t;
exports["applyStatic"] = applyStatic;
exports["detectLang"] = detectLang;
  });

  /* ---- input.js ---- */
  __define("input.js", function (exports, require) {
/* POPDASH input: the game is dash-only.
   Mouse: move the cursor to aim, click to dash.
   Touch: tap anywhere to dash toward that point. There is no stick and no
   keyboard movement. The keyboard is only a shortcut layer for menus
   (pause, pick a card, restart); every action is reachable with pointer
   input alone. */

class Input {
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.opts = opts || {};
    this.facing = { x: 0, y: -1 };
    this.dashBuffer = 0;
    this.dashPoint = { x: 0, y: 0, valid: false, at: -999 };
    this.pointer = { x: 0, y: 0, down: false, kind: "mouse", active: false };
    /* A coarse pointer is a phone/tablet before the first tap. */
    this.isTouch = !!(window.matchMedia
      && (window.matchMedia("(pointer: coarse)").matches
        || (navigator.maxTouchPoints > 0 && window.matchMedia("(hover: none)").matches)));
    if (this.isTouch && document.body) document.body.classList.add("touch");
    this.onPause = null;
    this.onAnyInput = null;
    this.time = 0;
    this._bind();
  }

  _bind() {
    const c = this.canvas;

    /* Keyboard is no longer a movement device. Keep only global menu
       shortcuts that the page-level handler already owns. */
    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (this.onAnyInput) this.onAnyInput();
      /* P is the primary pause key. Escape also toggles pause in a normal
         window; the browser still owns it in fullscreen, where it may exit
         the mode before the page receives the key. */
      if (e.code === "KeyP" || e.code === "Escape") {
        if (this.onPause) this.onPause();
      }
    }, { passive: true });

    const loseFocus = () => {
      this.pointer.down = false;
      this.clear();
    };
    window.addEventListener("blur", loseFocus);
    document.addEventListener("visibilitychange", () => { if (document.hidden) loseFocus(); });

    c.addEventListener("contextmenu", (e) => e.preventDefault());

    c.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      this.isTouch = e.pointerType === "touch";
      if (this.onAnyInput) this.onAnyInput();
      this.pointer.kind = this.isTouch ? "touch" : "mouse";
      this.pointer.x = e.clientX;
      this.pointer.y = e.clientY;
      this.pointer.down = true;
      this.pointer.active = true;
      document.body.classList.toggle("touch", this.isTouch);
      if (this.isTouch) document.body.classList.add("touch-played");
      this._requestDash(e.clientX, e.clientY);
      try { c.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.preventDefault();
    }, { passive: false });

    c.addEventListener("pointermove", (e) => {
      this.pointer.x = e.clientX;
      this.pointer.y = e.clientY;
      this.pointer.active = true;
      /* Keep the aim point live while a mouse button is held. A click is
         still one dash; this only makes the on-screen reticle honest. */
      if (this.pointer.down) {
        this.dashPoint.x = e.clientX;
        this.dashPoint.y = e.clientY;
        this.dashPoint.valid = true;
        this.dashPoint.at = this.time;
      }
    }, { passive: true });

    const up = () => { this.pointer.down = false; };
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    window.addEventListener("pointerup", up);

    window.addEventListener("touchstart", () => {
      this.isTouch = true;
      document.body.classList.add("touch");
    }, { passive: true });
  }

  clear() {
    this.dashBuffer = 0;
    this.dashPoint.valid = false;
    this.pointer.down = false;
  }

  clearAll() {
    this.facing.x = 0; this.facing.y = -1;
    this.clear();
  }

  _requestDash(x, y) {
    /* A short buffer makes an early click feel responsive: if the last
       charge lands within this window, the dash still fires. */
    this.dashBuffer = 0.32;
    this.dashPoint.x = x;
    this.dashPoint.y = y;
    this.dashPoint.valid = true;
    this.dashPoint.at = this.time;
  }

  getAimRequest() {
    return this.dashPoint.valid && this.time - this.dashPoint.at < 0.55 ? this.dashPoint : null;
  }

  poll(dt) {
    this.time += dt;
    if (this.dashBuffer > 0) this.dashBuffer -= dt;
  }

  consumeDash() {
    if (this.dashBuffer > 0) { this.dashBuffer = 0; return true; }
    return false;
  }
}


exports["Input"] = Input;
  });

  /* ---- main.js ---- */
  __define("main.js", function (exports, require) {
const { World } = require("world.js");
const { Renderer } = require("render.js");
const { Effects } = require("effects.js");
const { Input } = require("input.js");
const { AudioEngine } = require("audio.js");
const { UI } = require("ui.js");
const { loadProfile, saveProfile, clearProfile, parseProfile, setSaveSink, SAVE_KEY, DEFAULTS } = require("save.js");
const { normalizeProfile, buyItem, equipItem } = require("shop.js");
const { claimQuest: claimQuestReward, adQuestState, grantAdQuest } = require("quests.js");
const { skinById, mapById, perkById, START_LEVELS } = require("cosmetics.js");
const { setLang, detectLang, t } = require("i18n.js");
const { cg } = require("crazygames.js");
const { clamp, fmt, norm, rand, TAU } = require("util.js");

const REVIVE_GEM_COST = 5;
/* A rewarded revive is a special offer, not a button on every death. Hide it
   for three minutes after it was last presented; the gem alternative remains
   available so the player still has a choice. */
const REVIVE_OFFER_COOLDOWN_MS = 3 * 60 * 1000;

const canvas = document.getElementById("game");
const effects = new Effects();
const renderer = new Renderer(canvas);
const audio = new AudioEngine();
const input = new Input(canvas);
const profile = loadProfile();
normalizeProfile(profile);

const errors = [];
window.addEventListener("error", (e) => errors.push(String(e.message || e.error)));
window.addEventListener("unhandledrejection", (e) => errors.push("promise: " + String(e.reason)));

cg.loadingStart();

const game = {
  state: "title",
  runSuspended: false,
  platformPaused: false,
  world: null,
  profile: profile,
  hitstop: 0,
  slow: 0,
  bot: false,
  simMode: false,
  overTimer: 0,
  pendingOver: null,
  adPending: false,
  adStarted: false,
  adWasState: null,
  revivePending: false,
  reviveUsed: false,
  reviveOfferAt: 0,
  reviveOffered: false,
  creditedKills: 0,
  creditedTime: 0,
  creditedDashes: 0,
  creditedBosses: 0,
  completedRunCredited: false,
  settingsReturn: "title",
  returnTo: "title",
  sfx: (n, o) => { audio.play(n, o); }
};

let ui = null;

const ev = {
  fx: effects,
  sfx: (n, o) => { audio.play(n, o); },
  shake: (a) => { if (profile.settings.shake) renderer.shake(a); },
  hitstop: (s) => { if (!game.simMode) game.hitstop = Math.max(game.hitstop, s); },
  slowmo: (s) => { if (!game.simMode) game.slow = Math.max(game.slow, s); },
  hurtFlash: () => {
    const el = document.getElementById("fx-flash");
    if (!el) return;
    el.classList.remove("on");
    void el.offsetWidth;
    el.classList.add("on");
    setTimeout(() => el.classList.remove("on"), 220);
  },
  healFlash: () => {},
  secondChance: () => { if (ui && !game.simMode) ui.secondChance(); },
  banner: (kind, data) => { if (ui && !game.simMode) ui.banner(kind, data); },
  draft: (opts) => {
    if (game.simMode) return;
    game.state = "draft";
    cg.setGameplay(false);
    if (ui) ui.openDraft(opts, world.wave);
  },
  gameover: (stats) => {
    if (game.simMode) return;
    onGameOver(stats);
  }
};

const world = new World(ev, effects);
game.world = world;

function applyLoadout() {
  world.setLoadout(skinById(profile.cosmetics.skin), mapById(profile.cosmetics.map));
}

/* The title screen shares the in-game loop, just a touch lower under the UI. */
const MENU_MUSIC_TRIM = 0.68;
function playMenuMusic() {
  audio.setMusicTrim(MENU_MUSIC_TRIM);
  audio.startMusic(1);
  audio.setIntensity(1);
}

ui = new UI(game);
game.ui = ui;
applyLoadout();

const adOverlay = document.getElementById("ad-overlay");
const adSub = adOverlay ? adOverlay.querySelector(".ad-sub") : null;
function setAdOverlay(on) {
  if (!adOverlay) return;
  adOverlay.classList.toggle("on", !!on);
  adOverlay.setAttribute("aria-hidden", on ? "false" : "true");
  const hud = document.getElementById("hud");
  if (hud) {
    try { hud.inert = !!on; } catch (e) { /* older browser */ }
    if (on) hud.setAttribute("aria-hidden", "true");
    else hud.removeAttribute("aria-hidden");
  }
  if (on) {
    adOverlay.setAttribute("tabindex", "-1");
    try { adOverlay.focus({ preventScroll: true }); } catch (e) { /* older browser */ }
  } else {
    /* Never leave keyboard focus on a transparent aria-hidden overlay. */
    try { if (document.activeElement === adOverlay) adOverlay.blur(); } catch (e) { /* older browser */ }
  }
}
function showAdScreen() {
  input.clear();
  if (ui) ui.hide();
  setAdOverlay(true);
  cg.setGameplay(false);
}
/* The request can take several auctions. Block the UI immediately, but keep
   the game's music playing until the portal actually starts the video; the
   CrazyGames ad rules only allow muting on adStarted, not on request. */
let adPlaceholderTimer = 0;
function clearAdPlaceholderTimer() {
  if (adPlaceholderTimer) {
    clearTimeout(adPlaceholderTimer);
    adPlaceholderTimer = 0;
  }
}
function armAdPlaceholderTimer() {
  clearAdPlaceholderTimer();
  adPlaceholderTimer = setTimeout(function () {
    adPlaceholderTimer = 0;
    /* A portal pre-roll request can occasionally never call back. Do not
       leave a calm placeholder over the over screen forever. */
    if (game.state !== "ad" || game.adStarted) return;
    game.adPending = false;
    if (game.revivePending) game.revivePending = false;
    finishAdBreak();
    if (game.state === "over" && ui) ui.showOverNote(t("adUnavailable"));
  }, 15000);
}
function beginAdPlaceholder() {
  if (game.state === "ad") return;
  game.adWasState = game.state;
  game.state = "ad";
  game.adPending = true;
  game.adStarted = false;
  if (adSub) adSub.textContent = t(game.revivePending ? "adReviveSub" : "adSub");
  armAdPlaceholderTimer();
  showAdScreen();
}
/* Called by the SDK on adStarted (and by the mock when it starts). */
function beginAdBreak() {
  if (game.state !== "ad") {
    game.adWasState = game.state;
    game.state = "ad";
    game.adPending = true;
    if (adSub) adSub.textContent = t(game.revivePending ? "adReviveSub" : "adSub");
    showAdScreen();
  }
  clearAdPlaceholderTimer();
  game.adStarted = true;
  audio.setMuted(true);
}
function finishAdBreak() {
  clearAdPlaceholderTimer();
  setAdOverlay(false);
  audio.setMuted(game.isMuted());
  game.adStarted = false;
  const back = game.adWasState;
  const willRevive = !!game.revivePending;
  game.adWasState = null;
  game.adPending = false;
  if (back === "over") {
    game.state = "over";
    /* A completed rewarded ad revives in the promise callback. Do not flash
       the game-over card between the ad and the resumed run. */
    if (!willRevive) {
      if (ui) ui.show("over");
      setTimeout(function () {
        const b = document.getElementById("btn-retry");
        if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* older browser */ } }
      }, 30);
    }
  } else if (back === "run") {
    game.state = "run";
    if (ui) ui.hide();
    audio.startMusic(1);
    cg.setGameplay(true);
  } else if (back === "quests") {
    game.state = "quests";
    if (ui) { ui.show("quests"); ui.renderQuests(profile); }
    playMenuMusic();
    cg.setGameplay(false);
  } else {
    game.state = "title";
    if (ui) { ui.show("title"); ui.updateTitle(profile); }
    playMenuMusic();
    cg.setGameplay(false);
  }
}
function requestAdAfterOver(stats) {
  if (game.state !== "over" || game.adPending || game.revivePending) return;
  /* Never cover a revive offer (ad or gem) with an automatic interstitial. */
  if (game.reviveOffered || game.canOfferRevive() || !cg.canRequestMidgame(stats)) return;
  game.adPending = true;
  /* Show our calm placeholder immediately. This covers the SDK pre-roll wait,
     so Play Again can never look clickable while an ad is being fetched. If
     the request errors or times out, finishAdBreak restores the over screen. */
  beginAdPlaceholder();
  cg.requestMidgame(stats).then(function (ok) {
    /* Even a "finished" ad can arrive without an onAdStart callback. Never
       leave the calm placeholder covering the game in that case. */
    if (!ok || game.state === "ad") {
      game.adPending = false;
      if (game.state === "ad") finishAdBreak();
    }
  });
}
let adBreakTimer = 0;
function scheduleAdBreak(stats) {
  clearTimeout(adBreakTimer);
  if (game.state === "over" && (game.reviveOffered || game.canOfferRevive())) return;
  adBreakTimer = setTimeout(function () {
    if (game.state === "over" && !game.simMode) requestAdAfterOver(stats);
  }, 1200);
}

game.isMuted = function () { return !!(profile.settings.muted || cg.isMuted()); };
game.sfx = function (name, opt) { audio.play(name, opt); };

cg.onMute = function () {
  audio.setMuted(game.isMuted());
  if (ui) ui.updateMuteButton();
};
cg.onAdStart = beginAdBreak;
cg.onAdEnd = finishAdBreak;

/* Portals can pause the game themselves: an ad, a purchase window, a tab
   switch. Sound stops immediately and the run is put on hold. */
function platformPause() {
  audio.setMuted(true);
  if (game.state === "run") {
    input.clear();
    game.state = "paused";
    game.platformPaused = true;
    if (ui) ui.show("pause");
    cg.setGameplay(false);
  }
}

function platformResume() {
  audio.setMuted(game.isMuted());
  if (game.platformPaused) {
    game.platformPaused = false;
    if (game.state === "paused") {
      game.state = "run";
      if (ui) ui.hide();
      cg.setGameplay(true);
    }
  }
}

cg.onPlatformPause = platformPause;
cg.onPlatformResume = platformResume;

/* Every save is mirrored into the portal account storage when the portal has
   one, so the same player keeps progress on another device. */
setSaveSink(function (raw) { cg.dataSet(SAVE_KEY, raw); });

cg.init().then(function (ok) {
  if (ok) adoptPortalSave();
  /* No explicit in-game choice yet: follow the portal locale. A saved
     language always wins so the player's own selection is not overwritten. */
  if (!profile.settings.lang) {
    const portalLang = detectLang(cg.locale);
    setLang(portalLang);
    if (ui) {
      ui.applyStaticAll();
      ui.updateTitle(profile);
    }
  }
});

/* A fresh profile on a new device adopts the portal save instead of starting
   from zero; an established local profile always wins. */
function adoptPortalSave() {
  if (profile.runs > 0 || profile.best > 0 || profile.kills > 0) return;
  const raw = cg.dataGet(SAVE_KEY);
  if (!raw) return;
  let parsed = null;
  try { parsed = parseProfile(raw); } catch (e) { return; }
  if (!parsed || (!parsed.runs && !parsed.best && !parsed.kills)) return;
  Object.assign(profile, parsed);
  normalizeProfile(profile);
  applyLoadout();
  applySettings();
  setLang(profile.settings.lang || detectLang());
  if (ui) {
    ui.applyStaticAll();
    ui.updateTitle(profile);
  }
  saveProfile(profile);
}

/* Requirement from portal checklists: no game audio while the window is not
   focused. Pausing keeps the run fair when the player comes back. */
window.addEventListener("blur", function () { platformPause(); });
window.addEventListener("focus", function () { platformResume(); });
document.addEventListener("visibilitychange", function () {
  if (document.hidden) platformPause();
  else platformResume();
});

/* The console handles below can rewrite the profile, so a deployed build must
   not expose them. Only a local preview gets them; every portal and static
   host ships without a mutable handle on window. */
function isDevHost() {
  const host = String(location.hostname || "").toLowerCase();
  if (location.protocol === "file:") return true;
  if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "::1" || host === "[::1]") return true;
  return /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}
const params = new URLSearchParams(location.search);
const DEBUG_HANDLE = isDevHost();

/* Handy while testing a local build. */
if (DEBUG_HANDLE) window.POPDASH = { game, world, ui, renderer, input, audio, effects, profile, cg };

function applySettings() {
  const s = profile.settings;
  audio.setVolumes((s.sfx / 100) * 0.9, (s.music / 100) * 0.62);
  audio.setMuted(game.isMuted());
  const coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  /* Effects are intentionally lighter by default: phones stay smooth and the
     screen is less cluttered. There is no player-facing particle toggle. */
  effects.setQuality(coarse ? 0.5 : 0.65);
  if (ui) ui.syncSettings();
}

game.setSetting = function (key, val) {
  profile.settings[key] = val;
  saveProfile(profile);
  applySettings();
  if (key !== "sfx" && key !== "music") audio.play("ui");
};

game.setLang = function (l) {
  setLang(l);
  profile.settings.lang = l;
  saveProfile(profile);
  if (ui) {
    ui.applyStaticAll();
    /* The HUD caches its own labels, so a language switch mid-run would keep
       the old words until the next wave. Drop the cache to rebuild them. */
    ui.resetHudCache();
    ui.updateTitle(profile);
    if (game.state === "pause" || game.state === "paused") ui.renderPause();
    if (game.state === "quests") ui.renderQuests(profile);
    if (game.state === "shop") ui.renderShop(profile);
  }
  if (game.state === "title") ui.updateTitle(profile);
};

game.toggleLang = function () {
  game.setLang(profile.settings.lang === "ru" ? "en" : "ru");
};

game.toggleMute = function () {
  profile.settings.muted = !profile.settings.muted;
  saveProfile(profile);
  audio.setMuted(game.isMuted());
  if (ui) ui.updateMuteButton();
  if (!game.isMuted()) { audio.ensure(); audio.play("ui"); }
};

game.resetData = function () {
  const keepSettings = profile.settings;
  clearProfile();
  const fresh = JSON.parse(JSON.stringify(DEFAULTS));
  fresh.settings = keepSettings;
  Object.assign(profile, fresh);
  normalizeProfile(profile);
  applyLoadout();
  saveProfile(profile);
  /* A parked run was built from the old profile, so it goes with it. */
  if (game.runSuspended) {
    game.runSuspended = false;
    world.reset();
    if (ui) ui.setRunSuspended(false);
  }
  if (ui) ui.updateTitle(profile);
  audio.play("ui");
};

game.openHelp = function () {
  game.returnTo = game.state;
  game.state = "help";
  ui.show("help");
  audio.play("ui");
  cg.setGameplay(false);
};

game.closeHelp = function () {
  if (game.returnTo === "paused") { game.state = "paused"; ui.show("pause"); }
  else { game.state = "title"; ui.show("title"); playMenuMusic(); }
  cg.setGameplay(false);
};

game.openQuests = function (from) {
  game.questsReturn = from || game.state;
  game.state = "quests";
  if (ui) { ui.show("quests"); ui.renderQuests(profile); }
  audio.play("ui");
  cg.setGameplay(false);
};

game.closeQuests = function () {
  game.state = "title";
  if (ui) { ui.show("title"); ui.updateTitle(profile); }
  playMenuMusic();
  cg.setGameplay(false);
};

game.claimQuest = function (id) {
  const res = claimQuestReward(profile, id);
  if (!res.ok) return res;
  saveProfile(profile);
  if (ui) {
    ui.renderQuests(profile);
    ui.updateTitle(profile);
    ui.questClaimed(res.reward);
  }
  audio.play("pick");
  return res;
};

/* One rewarded ad in the quests panel buys a few diamonds. The offer only
   appears when the portal actually has a rewarded ad, so a plain static host
   never fakes one. */
game.watchAdQuest = function () {
  if (game.state !== "quests" || game.adPending) return { ok: false, reason: "state" };
  if (!adQuestState(profile).ready) return { ok: false, reason: "cooldown" };
  if (!cg.canRequestRevive()) return { ok: false, reason: "noad" };
  game.adPending = true;
  if (ui) ui.setQuestAdBusy(true);
  cg.requestRevive().then(function (ok) {
    game.adPending = false;
    if (!ok) {
      if (ui) ui.setQuestAdBusy(false);
      return;
    }
    const res = grantAdQuest(profile);
    saveProfile(profile);
    if (ui) {
      ui.setQuestAdBusy(false);
      ui.renderQuests(profile);
      ui.updateTitle(profile);
      if (res.ok) ui.questClaimed(res.reward);
    }
    if (res.ok) audio.play("pick");
  });
  return { ok: true };
};

game.openShop = function (from) {
  game.shopReturn = from || game.state;
  game.state = "shop";
  if (ui) { ui.show("shop"); ui.renderShop(profile); ui.resetShopScroll(); }
  audio.play("ui");
  cg.setGameplay(false);
};

game.closeShop = function () {
  if (game.shopReturn === "quests") {
    game.state = "quests";
    if (ui) { ui.show("quests"); ui.renderQuests(profile); }
    cg.setGameplay(false);
    return;
  }
  game.state = "title";
  if (ui) { ui.show("title"); ui.updateTitle(profile); }
  playMenuMusic();
  cg.setGameplay(false);
};

game.buyShopItem = function (kind, id) {
  const res = buyItem(profile, kind, id);
  if (!res.ok) {
    if (ui) ui.shopMessage(res.reason === "diamonds" ? t("shopNoDiamonds") : "");
    audio.play("ui");
    return res;
  }
  saveProfile(profile);
  applyLoadout();
  if (ui) {
    ui.renderShop(profile);
    ui.updateTitle(profile);
    ui.shopMessage(t("shopBought"));
  }
  audio.play("pick");
  return res;
};

game.equipShopItem = function (kind, id) {
  const res = equipItem(profile, kind, id);
  if (!res.ok) return res;
  saveProfile(profile);
  applyLoadout();
  if (ui) {
    ui.renderShop(profile);
    ui.updateTitle(profile);
  }
  audio.play("ui");
  return res;
};

game.openSettings = function (from) {
  game.settingsReturn = from || game.state;
  game.state = "settings";
  ui.show("settings");
  cg.setGameplay(false);
};

game.closeSettings = function () {
  const r = game.settingsReturn;
  if (r === "paused") { game.state = "paused"; ui.show("pause"); }
  else if (r === "over") { game.state = "over"; ui.show("over"); }
  else { game.state = "title"; ui.show("title"); ui.updateTitle(profile); playMenuMusic(); }
};

game.startRun = function () {
  if (game.state === "ad" || game.adPending) return;
  audio.ensure();
  if (ui) ui.hide();
  ui.resetHudCache();
  effects.clear();
  game.hitstop = 0;
  game.slow = 0;
  game.overTimer = 0;
  game.pendingOver = null;
  game.revivePending = false;
  game.reviveUsed = false;
  game.reviveOffered = false;
  game.runBestBefore = profile.best;
  game.creditedKills = 0;
  game.creditedTime = 0;
  game.creditedDashes = 0;
  game.creditedBosses = 0;
  game.completedRunCredited = false;
  game.runSuspended = false;
  game.state = "run";
  document.body.classList.remove("touch-played");
  world.bestWave = Number(profile.bestWave) || 0;
  const runPerks = profile.cosmetics.perks.map(perkById).filter(Boolean);
  const startEntry = START_LEVELS.find(function (s) { return s.level === Number(profile.cosmetics.start); });
  world.startRun({
    startLevel: profile.cosmetics.start,
    perks: runPerks,
    startSeed: startEntry && startEntry.seed
  });
  renderer.cam.x = 0;
  renderer.cam.y = 0;
  renderer.cam.shake = 0;
  renderer.cam.zoom = 1;
  input.clear();
  profile.runs += 1;
  saveProfile(profile);
  lastWave = world.wave;
  audio.setMusicTrim(1);
  audio.startMusic(1);
  audio.setIntensity(1);
  cg.setGameplay(true);
  /* The HUD is on screen now, so its height is measurable; the camera uses it
     from the very first frame instead of after the next throttled update. */
  updateSafeArea(performance.now(), true);
};

/* One revive per run. The ad version is only presented after a cooldown, so
   a player does not see an out-of-lives ad on every single death. */
game.canOfferRevive = function () {
  return game.state === "over" && world.state === "over"
    && !game.reviveUsed && !game.revivePending && !game.adPending
    && world.wave >= 3 && world.runTime >= 45
    && cg.canRequestRevive();
};

/* Presentation is throttled separately from the click handler: the button
   must stay usable for the whole death screen, but the next death should not
   present the ad again inside the cooldown. */
game.canPresentRevive = function () {
  return game.canOfferRevive()
    && Date.now() - (game.reviveOfferAt || 0) >= REVIVE_OFFER_COOLDOWN_MS;
};

/* A gem revive is the non-ad alternative the CrazyGames rewarded-ad rules ask
   for. It uses the permanent currency the quests already pay, never a second
   rewarded video. */
game.canOfferGemRevive = function () {
  return game.state === "over" && world.state === "over"
    && !game.reviveUsed && !game.revivePending && !game.adPending
    && (profile.diamonds || 0) >= REVIVE_GEM_COST;
};

function reviveRun() {
  game.revivePending = false;
  game.reviveUsed = true;
  game.adPending = false;
  game.pendingOver = null;
  game.overTimer = 0;
  game.hitstop = 0;
  game.slow = 0;
  input.clear();
  world.reviveFromAd();
  game.state = "run";
  if (ui) {
    ui.resetHudCache();
    ui.hide();
    ui.updateTitle(profile);
  }
  audio.setMuted(game.isMuted());
  audio.startMusic(1);
  audio.setIntensity(world.wave);
  cg.setGameplay(true);
}

game.reviveWithAd = function () {
  if (!game.canOfferRevive()) {
    if (ui) ui.setReviveOptions(false, game.canOfferGemRevive());
    return false;
  }
  game.revivePending = true;
  game.adPending = true;
  beginAdPlaceholder();
  cg.requestRevive().then(function (ok) {
    if (ok) {
      /* finishAdBreak already closed the overlay and kept the over card hidden
         because revivePending was still set. */
      if (game.state === "ad") finishAdBreak();
      reviveRun();
    } else {
      game.revivePending = false;
      game.adPending = false;
      if (game.state === "ad") finishAdBreak();
      else {
        game.state = "over";
        if (ui) ui.show("over");
      }
      if (ui) {
        ui.setReviveOptions(false, game.canOfferGemRevive());
        ui.showOverNote(t("adUnavailable"));
      }
      setTimeout(function () {
        const id = game.canOfferGemRevive() ? "btn-revive-gem" : "btn-retry";
        const b = document.getElementById(id);
        if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* older browser */ } }
      }, 30);
    }
  });
  return true;
};

game.reviveWithGems = function () {
  if (!game.canOfferGemRevive()) {
    if (ui) ui.setReviveOptions(game.canOfferRevive(), false);
    return false;
  }
  profile.diamonds -= REVIVE_GEM_COST;
  saveProfile(profile);
  reviveRun();
  return true;
};

game.buyShield = function () {
  if (game.state !== "draft" || game.adPending) return false;
  const res = world.purchaseShield();
  if (!res.ok) {
    if (res.reason === "coins" && ui) ui.draftError("coins");
    return false;
  }
  if (ui) {
    ui.refs.draftCoins.textContent = fmt(world.coins);
    ui.renderShieldShop();
  }
  return true;
};

game.pickUpgrade = function (id, idx) {
  if (game.state !== "draft" || game.adPending) return false;
  const bought = world.purchaseUpgrade(id);
  if (!bought.ok) {
    if (ui) ui.draftError(bought.reason);
    return false;
  }
  input.clear();
  game.state = "run";
  if (ui) ui.hide();
  world.startNextWave();
  audio.setIntensity(world.wave);
  cg.setGameplay(true);
  return true;
};

game.skipDraft = function () {
  if (game.state !== "draft" || game.adPending) return false;
  input.clear();
  game.state = "run";
  if (ui) ui.hide();
  world.startNextWave();
  audio.setIntensity(world.wave);
  cg.setGameplay(true);
  return true;
};

game.resume = function () {
  if (game.state !== "paused") return;
  game.state = "run";
  ui.hide();
  audio.play("ui");
  cg.setGameplay(true);
};

/* keepRun parks the live world instead of resetting it, so the title screen
   can offer CONTINUE and leaving to the menu never costs the run. */
game.toTitle = function (keepRun) {
  input.clear();
  game.state = "title";
  game.runSuspended = !!keepRun && world.state === "run";
  if (!game.runSuspended) {
    world.reset();
    effects.clear();
  }
  renderer.cam.x = 0;
  renderer.cam.y = 0;
  renderer.cam.shake = 0;
  if (ui) { ui.show("title"); ui.updateTitle(profile); ui.resetHudCache(); ui.setRunSuspended(game.runSuspended); }
  playMenuMusic();
  audio.play("ui");
  cg.setGameplay(false);
};

game.quitToMenu = function () {
  if (game.state !== "paused") return false;
  game.toTitle(true);
  return true;
};

game.resumeFromMenu = function () {
  if (!game.runSuspended || game.state !== "title") return false;
  game.runSuspended = false;
  game.state = "run";
  input.clear();
  acc = 0;
  last = performance.now();
  lastWave = world.wave;
  renderer.cam.x = world.player.x;
  renderer.cam.y = world.player.y;
  renderer.cam.shake = 0;
  renderer.cam.zoom = 1;
  /* Deliberate return, never a death trap: a short grace window on arrival. */
  world.player.invuln = Math.max(world.player.invuln || 0, 1.2);
  if (ui) { ui.setRunSuspended(false); ui.hide(); }
  audio.startMusic(1);
  audio.setIntensity(world.wave);
  audio.play("ui");
  cg.setGameplay(true);
  updateSafeArea(performance.now(), true);
  return true;
};

function onGameOver(stats) {
  input.clear();
  game.state = "over";
  audio.stopMusic();
  const prevBest = game.runBestBefore === undefined ? profile.best : game.runBestBefore;
  const record = stats.score > profile.best && stats.score > 0;
  /* Queue the death card before profile bookkeeping. If a storage or portal
     call ever throws, the run must still reach the over screen instead of
     freezing with no UI. */
  game.pendingOver = { stats: stats, record: record, prevBest: prevBest };
  game.overTimer = 1.35;
  try {
    profile.best = Math.max(profile.best, stats.score);
    profile.bestWave = Math.max(profile.bestWave, stats.wave);
    /* A revived run reports cumulative stats again. Credit only the new part so
       total pops/time are not counted twice. */
    profile.kills += Math.max(0, stats.kills - game.creditedKills);
    profile.time += Math.max(0, stats.time - game.creditedTime);
    profile.progress.dashes += Math.max(0, (stats.dashes || 0) - game.creditedDashes);
    profile.progress.bosses += Math.max(0, (stats.bosses || 0) - game.creditedBosses);
    if (!game.completedRunCredited) {
      profile.progress.completedRuns += 1;
      game.completedRunCredited = true;
    }
    game.creditedKills = stats.kills;
    game.creditedTime = stats.time;
    game.creditedDashes = stats.dashes || 0;
    game.creditedBosses = stats.bosses || 0;
    saveProfile(profile);
    cg.setGameplay(false);
    if (record) cg.happyTime();
  } catch (e) {
    errors.push("gameover: " + (e && e.message ? e.message : String(e)));
  }
}

function pauseGame() {
  if (game.state !== "run") return;
  input.clear();
  game.state = "paused";
  ui.show("pause");
  audio.play("ui");
  cg.setGameplay(false);
}
game.pause = pauseGame;

input.onPause = function () {
  if (game.state === "run") pauseGame();
  else if (game.state === "paused") game.resume();
  else if (game.state === "help") game.closeHelp();
  else if (game.state === "settings") game.closeSettings();
  else if (game.state === "quests") game.closeQuests();
  else if (game.state === "shop") game.closeShop();
  else if (game.state === "draft") { if (ui) ui.skip(); }
};

input.onAnyInput = function () { audio.ensure(); };

/* Browsers start a fresh AudioContext suspended and only allow it to resume
   from a real gesture. Listen on the whole window, not just the canvas, so
   clicking Settings or Help also brings the title loop in. */
function unlockAudio() {
  audio.ensure();
  if (!audio.playing && (game.state === "title" || game.state === "help" || game.state === "settings" || game.state === "quests" || game.state === "shop")) {
    playMenuMusic();
  }
}
window.addEventListener("pointerdown", unlockAudio, { passive: true });
window.addEventListener("mousedown", unlockAudio, { passive: true });
window.addEventListener("touchstart", unlockAudio, { passive: true });
/* iOS sometimes only restores an interrupted AudioContext from touchend. */
window.addEventListener("touchend", unlockAudio, { passive: true });
window.addEventListener("keydown", unlockAudio);
window.addEventListener("click", unlockAudio);
window.addEventListener("pageshow", unlockAudio);
window.addEventListener("pointermove", unlockAudio, { passive: true, once: true });

window.addEventListener("keydown", (e) => {
  const tag = e.target && e.target.tagName;
  const nativeActivate = tag === "BUTTON" || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  if (nativeActivate && (e.code === "Enter" || e.code === "NumpadEnter" || e.code === "Space")) return;
  if (e.code === "Enter" || e.code === "NumpadEnter") {
    if (game.adPending || game.state === "ad") return;
    if (game.state === "title") { if (game.runSuspended) game.resumeFromMenu(); else game.startRun(); }
    else if (game.state === "over") game.startRun();
    else if (game.state === "paused") game.resume();
  }
  if (e.code === "KeyH" && (game.state === "title" || game.state === "paused")) game.openHelp();
  if (e.code === "KeyR" && (game.state === "over" || game.state === "paused")) game.startRun();
  if (game.state === "draft") {
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= 3) ui.pick(n - 1);
  }
});


function updateViewRadius() {
  const s = renderer.scale * renderer.cam.zoom;
  /* Spawn distance must fit the SHORT screen axis, otherwise enemies pop in
     from outside the visible playfield on a portrait phone. */
  const half = Math.min(renderer.w, renderer.h) / 2 / s;
  world.viewRadius = clamp(half + 40, 220, world.arenaR);
}

/* The HUD is DOM, so the camera has to be told how tall it is. Measured a few
   times a second: it grows with the boss bar and the quest strip. */
let safeAreaAt = 0;
function updateSafeArea(now, force) {
  if (!force && now - safeAreaAt < 250) return;
  safeAreaAt = now;
  const top = document.querySelector("#hud .hud-top");
  let bottom = top ? top.getBoundingClientRect().bottom : 0;
  const bossBar = document.getElementById("boss");
  if (bossBar && !bossBar.classList.contains("hidden")) {
    bottom = Math.max(bottom, bossBar.getBoundingClientRect().bottom);
  }
  renderer.setSafeArea(bottom, 0);
}

window.addEventListener("resize", () => {
  renderer.resize();
  world.arenaR = 640;
  updateViewRadius();
  updateSafeArea(performance.now(), true);
});
renderer.setArena(world.arenaR);
updateViewRadius();

function makeCtl() {
  if (game.bot) return botControl();
  if (input.isTouch && ui && !ui.touch) ui.touch = true;
  const ctl = { x: 0, y: 0, useAim: false, aimX: 0, aimY: 0 };
  const aimReq = input.getAimRequest();
  if (input.isTouch) {
    if (aimReq) {
      const w = renderer.screenToWorld(aimReq.x, aimReq.y);
      ctl.useAim = true; ctl.aimX = w.x; ctl.aimY = w.y;
    }
  } else if (input.pointer.active) {
    /* Mouse: the cursor is the aim, every frame. Clicking only asks for a
       dash; it does not change where the next one points. */
    let px = input.pointer.x;
    let py = input.pointer.y;
    if (aimReq) { px = aimReq.x; py = aimReq.y; }
    const w = renderer.screenToWorld(px, py);
    ctl.useAim = true; ctl.aimX = w.x; ctl.aimY = w.y;
  }
  return ctl;
}

function botControl() {
  const p = world.player;
  const ctl = { x: 0, y: 0, useAim: false };
  let best = null;
  let bd = 1e9;
  for (let i = 0; i < world.enemies.length; i++) {
    const e = world.enemies[i];
    if (e.dead) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d < bd) { bd = d; best = e; }
  }
  let danger = null;
  let dd = 1e9;
  for (let i = 0; i < world.bullets.length; i++) {
    const b = world.bullets[i];
    const d = Math.hypot(b.x - p.x, b.y - p.y);
    if (d < 170 && d < dd) { dd = d; danger = b; }
  }
  let tx = 0;
  let ty = 0;
  if (best) {
    const n = norm(best.x - p.x, best.y - p.y);
    tx = n.x; ty = n.y;
  }
  if (danger) {
    const n = norm(danger.vx, danger.vy);
    tx += -n.y * 1.6;
    ty += n.x * 1.6;
  }
  const dc = Math.hypot(p.x, p.y);
  if (dc > world.arenaR - 150) {
    tx += -p.x / dc * 2.2;
    ty += -p.y / dc * 2.2;
  }
  if (best && bd < 150 && p.dashT <= 0 && p.charges > 0 && !danger) {
    tx = norm(best.x - p.x, best.y - p.y).x;
    ty = norm(best.x - p.x, best.y - p.y).y;
    world.requestDash();
  }
  if (best && bd < 70 && p.dashT <= 0) {
    tx = -tx; ty = -ty;
  }
  const nn = norm(tx, ty);
  ctl.x = nn.x;
  ctl.y = nn.y;
  ctl.useAim = false;
  return ctl;
}

const STEP = 1 / 100;
let last = performance.now();
let acc = 0;
let lastWave = 1;

function frame(now) {
  requestAnimationFrame(frame);
  const raw = Math.min(0.05, Math.max(0.0001, (now - last) / 1000));
  last = now;
  input.poll(raw);
  if (input.consumeDash()) world.requestDash();
  audio.update();

  if (game.simMode) return;

  let scale = 1;
  if (game.hitstop > 0) { game.hitstop -= raw; scale = 0; }
  else if (game.slow > 0) { game.slow -= raw; scale = 0.34; }

  if (game.state === "run") {
    acc += raw * scale;
    let steps = 0;
    while (acc >= STEP && steps < 6) {
      world.update(STEP, makeCtl());
      acc -= STEP;
      steps += 1;
      if (world.state !== "run") break;
    }
    if (steps >= 6) acc = 0;
    if (world.wave !== lastWave) {
      lastWave = world.wave;
      audio.setIntensity(world.wave);
    }
  } else if (game.state === "draft") {
    world.update(raw, { x: 0, y: 0, useAim: false });
    effects.update(0);
  } else if (game.state !== "paused") {
    effects.update(raw);
  }

  if (game.state === "run" || game.state === "draft") updateSafeArea(now);


  if (game.pendingOver && game.state === "over") {
    game.overTimer -= raw;
    if (game.overTimer <= 0) {
      const overStats = game.pendingOver.stats;
      try {
        ui.showGameOver(overStats, profile, game.pendingOver.record, game.pendingOver.prevBest);
      } catch (e) {
        errors.push("showOver: " + (e && e.message ? e.message : String(e)));
        ui.show("over");
      }
      game.pendingOver = null;
      scheduleAdBreak(overStats);
    }
  }
  /* Last line of defence: a completed over state must never leave a dead
     screen behind. Ads and revives intentionally keep the over card hidden
     while their dedicated UI owns the frame. */
  if (game.state === "over" && !game.pendingOver && !game.adPending && !game.revivePending && ui.current !== "over") {
    ui.show("over");
  }

  renderer.mouse = input.pointer.kind === "mouse" && input.pointer.active && !input.isTouch && game.state === "run" ? { x: input.pointer.x, y: input.pointer.y, kind: "mouse" } : null;
  renderer.update(raw, world, game);
  if (game.state === "title" || game.state === "help" || game.state === "settings" || game.state === "quests" || game.state === "shop") {
    const tt = now / 1000;
    renderer.cam.x = Math.cos(tt * 0.07) * 120;
    renderer.cam.y = Math.sin(tt * 0.05) * 90;
    renderer.cam.zoom = 0.94 + Math.sin(tt * 0.09) * 0.03;
  }
  renderer.draw(world, effects);
  if (game.state === "run" || game.state === "draft") ui.updateHud(world, profile);
}

renderer.resize();
updateViewRadius();
applySettings();
playMenuMusic();
setLang(profile.settings.lang || detectLang());
ui.applyStaticAll();
ui.updateTitle(profile);
ui.show("title");
audio.setVolumes((profile.settings.sfx / 100) * 0.9, (profile.settings.music / 100) * 0.62);
audio.setMuted(game.isMuted());
cg.loadingStop();
cg.setGameplay(false);

if (DEBUG_HANDLE && params.get("bot") === "1") {
  game.bot = true;
  game.startRun();
}

const debugHandle = {
  game: game,
  world: world,
  ui: ui,
  renderer: renderer,
  effects: effects,
  audio: audio,
  input: input,
  profile: profile,
  cg: cg,
  errors: errors,
  info: function () {
    const w = world;
    return {
      state: game.state,
      wave: w.wave,
      waveTime: Number(w.waveTime.toFixed(2)),
      pops: w.pops,
      quota: w.quota,
      score: Math.round(w.score),
      kills: w.kills,
      coins: w.coins,
      coinsEarned: w.coinsEarned,
      hp: w.player.hp,
      charges: w.player.charges,
      chain: w.chain,
      maxChain: w.maxChain,
      enemies: w.enemies.length,
      bullets: w.bullets.length,
      boss: w.boss ? { type: w.boss.type, hp: Math.round(w.boss.hp), max: Math.round(w.boss.maxHp) } : null,
      levels: Object.assign({}, w.levels),
      time: Number(w.runTime.toFixed(1)),
      seenTutorial: !!profile.seenTutorial,
      errors: errors.slice(0, 8)
    };
  },
  simRun: function (seconds, pickMode) {
    game.simMode = true;
    game.state = "run";
    effects.clear();
    world.startRun();
    const n = Math.floor((seconds || 60) / STEP);
    for (let i = 0; i < n; i++) {
      if (world.state === "over") break;
      if (world.state === "draft") {
        const opts = world.pendingDraft || [];
        if (opts.length) {
          let order = opts;
          if (pickMode === "random") order = opts.slice().sort(() => Math.random() - 0.5);
          for (let k = 0; k < order.length; k++) {
            if (world.purchaseUpgrade(order[k].id).ok) break;
          }
        }
        world.startNextWave();
      }
      world.update(STEP, botControl());
      game.hitstop = 0;
      game.slow = 0;
    }
    game.simMode = false;
    return this.info();
  }
};
if (DEBUG_HANDLE) window.__VS = debugHandle;

requestAnimationFrame(frame);
  });

  /* ---- quests.js ---- */
  __define("quests.js", function (exports, require) {
/* Repeatable mini quests. Each claim raises the next target slightly, so the
   goals stay approachable without ever becoming a grind wall. */

const { PLAYER_SKINS, MAP_SKINS } = require("cosmetics.js");

/* One rewarded ad per cooldown pays a tiny pile of diamonds. The payout follows
   the shop prices instead of a fixed number: cheap catalogues pay 1, the most
   expensive ones pay 3. Ads stay a small top-up next to the six quests. */
const AD_QUEST = { cooldownMs: 4 * 60 * 1000, dailyCap: 10 };

const QUEST_DEFS = [
  { id: "dash", reward: 10, step: 60, target: 60, name: "questDash", short: "questDashShort" },
  { id: "kills", reward: 10, step: 80, target: 60, name: "questKills", short: "questKillsShort" },
  { id: "level", reward: 20, step: 5, target: 3, name: "questLevel", short: "questLevelShort" },
  { id: "runs", reward: 10, step: 3, target: 3, name: "questRuns", short: "questRunsShort" },
  { id: "boss", reward: 15, step: 2, target: 1, name: "questBoss", short: "questBossShort" },
  { id: "score", reward: 15, step: 1500, target: 1500, name: "questScore", short: "questScoreShort" }
];

const TARGET_KEY = {
  dash: "dashTarget",
  kills: "killTarget",
  level: "levelTarget",
  runs: "runsTarget",
  boss: "bossTarget",
  score: "scoreTarget"
};

function num(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function nextLevelTarget(bestWave) {
  return Math.max(5, (Math.floor(Math.max(0, bestWave) / 5) + 1) * 5);
}

function ensureQuests(profile) {
  /* Keep the same object: callers such as claimQuest hold this reference. */
  const q = profile.quests && typeof profile.quests === "object" ? profile.quests : {};
  const progress = profile.progress && typeof profile.progress === "object" ? profile.progress : {};
  const best = Math.max(0, num(profile.best, 0));
  Object.assign(q, {
    dashStart: Math.max(0, Math.floor(num(q.dashStart, 0))),
    dashTarget: Math.max(1, Math.floor(num(q.dashTarget, 60))),
    killStart: Math.max(0, Math.floor(num(q.killStart, 0))),
    killTarget: Math.max(1, Math.floor(num(q.killTarget, 60))),
    levelTarget: Math.max(1, Math.floor(num(q.levelTarget, nextLevelTarget(profile.bestWave || 0)))),
    runsStart: Math.max(0, Math.floor(num(q.runsStart, progress.completedRuns || 0))),
    runsTarget: Math.max(1, Math.floor(num(q.runsTarget, 3))),
    bossStart: Math.max(0, Math.floor(num(q.bossStart, progress.bosses || 0))),
    bossTarget: Math.max(1, Math.floor(num(q.bossTarget, 1))),
    scoreTarget: Math.max(1, Math.floor(num(q.scoreTarget, Math.max(1500, best + 1500)))),
    adNextAt: Math.max(0, num(q.adNextAt, 0)),
    adCount: Math.max(0, Math.floor(num(q.adCount, 0))),
    adDay: typeof q.adDay === "string" ? q.adDay : ""
  });
  profile.quests = q;
  if (!profile.progress || typeof profile.progress !== "object") profile.progress = {};
  if (typeof profile.progress.dashes !== "number") profile.progress.dashes = 0;
  if (typeof profile.progress.bosses !== "number") profile.progress.bosses = 0;
  if (typeof profile.progress.completedRuns !== "number") profile.progress.completedRuns = 0;
  return q;
}

function rawProgress(profile, id, q) {
  if (id === "dash") return Math.max(0, (profile.progress.dashes || 0) - q.dashStart);
  if (id === "kills") return Math.max(0, (profile.kills || 0) - q.killStart);
  if (id === "runs") return Math.max(0, (profile.progress.completedRuns || 0) - q.runsStart);
  if (id === "boss") return Math.max(0, (profile.progress.bosses || 0) - q.bossStart);
  if (id === "score") return Math.max(0, profile.best || 0);
  return Math.max(0, profile.bestWave || 0);
}

function targetFor(id, q) {
  return q[TARGET_KEY[id]];
}

function questStates(profile) {
  const q = ensureQuests(profile);
  return QUEST_DEFS.map(function (def) {
    const target = targetFor(def.id, q);
    const progress = rawProgress(profile, def.id, q);
    return {
      id: def.id,
      reward: def.reward,
      step: def.step,
      target: target,
      progress: progress,
      ready: progress >= target,
      pct: Math.max(0, Math.min(1, progress / Math.max(1, target))),
      nameKey: def.name,
      shortKey: def.short
    };
  });
}

function claimQuest(profile, id) {
  const q = ensureQuests(profile);
  const states = questStates(profile);
  const state = states.find(function (s) { return s.id === id; });
  if (!state || !state.ready) return { ok: false, reason: "not-ready" };
  profile.diamonds = Math.max(0, Math.floor(Number(profile.diamonds) || 0)) + state.reward;
  if (id === "dash") {
    q.dashStart = profile.progress.dashes || 0;
    q.dashTarget = state.target + state.step;
  } else if (id === "kills") {
    q.killStart = profile.kills || 0;
    q.killTarget = state.target + state.step;
  } else if (id === "runs") {
    q.runsStart = profile.progress.completedRuns || 0;
    q.runsTarget = state.target + state.step;
  } else if (id === "boss") {
    q.bossStart = profile.progress.bosses || 0;
    q.bossTarget = state.target + state.step;
  } else if (id === "score") {
    /* Always require a new personal best gap, so a single old score cannot
       pay for several claims in a row. */
    q.scoreTarget = Math.max(state.target + state.step, Math.max(0, profile.best || 0) + state.step);
  } else {
    /* Never let an ignored level goal be claimed several times in a row:
       the next goal is always ahead of the player's current best. */
    q.levelTarget = Math.max(state.target + state.step, nextLevelTarget(profile.bestWave || 0));
  }
  return { ok: true, reward: state.reward, nextTarget: targetFor(id, q) };
}

function questProgressText(t, state) {
  const n = Math.min(state.progress, state.target);
  return t("questProgress", { n: n, total: state.target });
}

function dayKey() {
  const d = new Date();
  return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
}

function ownedList(profile, key) {
  const c = profile && profile.cosmetics ? profile.cosmetics : null;
  if (!c || !Array.isArray(c[key])) return null;
  return c[key];
}

/* The cheapest cosmetic the player still misses. Fully stocked players fall
   back to the base price, so the ad never pays more than three. */
function cheapestLockedPrice(profile) {
  let bestPrice = Infinity;
  const skins = ownedList(profile, "skins") || [];
  const maps = ownedList(profile, "maps") || [];
  for (let i = 0; i < PLAYER_SKINS.length; i++) {
    const s = PLAYER_SKINS[i];
    if (!s.price || skins.includes(s.id)) continue;
    bestPrice = Math.min(bestPrice, s.price);
  }
  for (let i = 0; i < MAP_SKINS.length; i++) {
    const m = MAP_SKINS[i];
    if (!m.price || maps.includes(m.id)) continue;
    bestPrice = Math.min(bestPrice, m.price);
  }
  if (!Number.isFinite(bestPrice)) bestPrice = 30;
  return bestPrice;
}

function adQuestReward(profile) {
  const price = cheapestLockedPrice(profile);
  return Math.max(1, Math.min(3, Math.round(price / 30)));
}

function adQuestState(profile) {
  const q = ensureQuests(profile);
  const day = dayKey();
  if (q.adDay !== day) { q.adDay = day; q.adCount = 0; }
  const now = Date.now();
  const cooldown = Math.max(0, Math.ceil((q.adNextAt - now) / 1000));
  return {
    reward: adQuestReward(profile),
    price: cheapestLockedPrice(profile),
    cooldown: cooldown,
    used: q.adCount,
    cap: AD_QUEST.dailyCap,
    capped: q.adCount >= AD_QUEST.dailyCap,
    ready: q.adCount < AD_QUEST.dailyCap && cooldown <= 0
  };
}

function grantAdQuest(profile) {
  const state = adQuestState(profile);
  if (!state.ready) return { ok: false, reason: state.capped ? "cap" : "cooldown" };
  const q = ensureQuests(profile);
  profile.diamonds = Math.max(0, Math.floor(Number(profile.diamonds) || 0)) + state.reward;
  q.adNextAt = Date.now() + AD_QUEST.cooldownMs;
  q.adCount = Math.max(0, Math.floor(Number(q.adCount) || 0)) + 1;
  return { ok: true, reward: state.reward };
}


exports["AD_QUEST"] = AD_QUEST;
exports["QUEST_DEFS"] = QUEST_DEFS;
exports["ensureQuests"] = ensureQuests;
exports["questStates"] = questStates;
exports["claimQuest"] = claimQuest;
exports["questProgressText"] = questProgressText;
exports["cheapestLockedPrice"] = cheapestLockedPrice;
exports["adQuestReward"] = adQuestReward;
exports["adQuestState"] = adQuestState;
exports["grantAdQuest"] = grantAdQuest;
  });

  /* ---- render.js ---- */
  __define("render.js", function (exports, require) {
const { clamp, damp, TAU, PI, rand, withAlpha } = require("util.js");

const INK = "#233042";
const SKY1 = "#5ecdf8";
const SKY2 = "#fff1cd";
const CONFETTI = ["#ff5c6c", "#ff9f43", "#ffd23f", "#3ddc84", "#3d8bff", "#a06bff", "#ff77b2"];

/* Fallback palettes. The active floor comes from the player's chosen map
   skin; it no longer changes by itself every twenty levels. */
const ARENA_THEMES = [
  { m: ["#fff1c9", "#ffdc98", "#ffbb61"], patch: ["#ff9f4e", "#ffc57e"], line: "#e9791c", vig: "rgba(201,112,28,.32)", shape: 0 },
  { m: ["#fff5e9", "#ffdcc0", "#ffbe8c"], patch: ["#ff9b6b", "#ffc39a"], line: "#ef6f43", vig: "rgba(220,92,50,.25)", shape: 1 },
  { m: ["#f4fff8", "#cdf3da", "#9be6b8"], patch: ["#74d99b", "#a9eec2"], line: "#2ba765", vig: "rgba(35,158,95,.24)", shape: 2 },
  { m: ["#faf6ff", "#e4d7ff", "#c9b2f2"], patch: ["#b79be8", "#d3c0f5"], line: "#7d5ce0", vig: "rgba(112,81,214,.24)", shape: 3 },
  { m: ["#f2fcff", "#d4f4ff", "#a9e4f7"], patch: ["#7cd5ec", "#afe8f7"], line: "#1eb8dd", vig: "rgba(21,160,199,.23)", shape: 4 },
  { m: ["#fffbea", "#ffedbd", "#f0d287"], patch: ["#dfc073", "#efdda2"], line: "#c38f2d", vig: "rgba(183,130,35,.23)", shape: 5 },
  { m: ["#fff4fa", "#ffd1e5", "#ffabc9"], patch: ["#ff84b8", "#ffb8d6"], line: "#d83c88", vig: "rgba(212,49,128,.24)", shape: 6 },
  { m: ["#f2fff6", "#c9f2d8", "#91dfae"], patch: ["#66c98a", "#a0e5ba"], line: "#218c4f", vig: "rgba(25,134,76,.24)", shape: 7 },
  { m: ["#1d2748", "#131a34", "#0a0e20"], patch: ["#39d6ff", "#ff5ce0"], line: "#3be0ff", grid: "#ff5ce0", vig: "rgba(3,6,20,.56)", shape: 8, mark: 0.16, dark: true }
];

function poly(ctx, n, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * TAU;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function circle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
}

function starPath(ctx, r, points, inner, rot) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = rot + (i / (points * 2)) * TAU;
    const rad = i % 2 === 0 ? r : r * inner;
    const x = Math.cos(a) * rad;
    const y = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function rr(ctx, x, y, w, h, rad) {
  const r = Math.min(rad, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function face(ctx, r, lx, ly, opts) {
  const o = opts || {};
  const ex = r * 0.36;
  const ey = -r * 0.08;
  const er = r * 0.27;
  for (let s = -1; s <= 1; s += 2) {
    ctx.fillStyle = "#ffffff";
    circle(ctx, s * ex, ey, er);
    ctx.fill();
    ctx.fillStyle = INK;
    circle(ctx, s * ex + lx * er * 0.38, ey + ly * er * 0.38, er * 0.46);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    circle(ctx, s * ex + lx * er * 0.38 - er * 0.16, ey + ly * er * 0.38 - er * 0.16, er * 0.16);
    ctx.fill();
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.4, r * 0.09);
  ctx.lineCap = "round";
  if (o.angry) {
    ctx.beginPath();
    ctx.moveTo(-ex - er * 0.9, ey - er * 1.25);
    ctx.lineTo(-ex + er * 0.6, ey - er * 0.6);
    ctx.moveTo(ex + er * 0.9, ey - er * 1.25);
    ctx.lineTo(ex - er * 0.6, ey - er * 0.6);
    ctx.stroke();
  }
  if (o.mouth === "o") {
    ctx.fillStyle = INK;
    circle(ctx, 0, r * 0.42, r * 0.17);
    ctx.fill();
  } else if (o.mouth !== "none") {
    ctx.beginPath();
    if (o.sad) ctx.arc(0, r * 0.58, r * 0.26, PI * 1.15, PI * 1.85);
    else ctx.arc(0, r * 0.3, r * 0.3, PI * 0.16, PI * 0.84);
    ctx.stroke();
  }
}

function drawCandyWrapper(ctx, r, skin) {
  const wrap = skin.wrap || "#ffc2da";
  const accent = skin.wrapAccent || "#d94b8a";
  ctx.save();
  ctx.fillStyle = wrap;
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2, r * 0.17);
  ctx.lineJoin = "round";
  for (let s = -1; s <= 1; s += 2) {
    ctx.save();
    ctx.scale(s, 1);
    ctx.beginPath();
    ctx.moveTo(-r * 0.68, -r * 0.32);
    ctx.lineTo(-r * 1.52, -r * 0.58);
    ctx.lineTo(-r * 1.36, -r * 0.08);
    ctx.lineTo(-r * 1.58, r * 0.20);
    ctx.lineTo(-r * 1.34, r * 0.40);
    ctx.lineTo(-r * 1.48, r * 0.62);
    ctx.lineTo(-r * 0.68, r * 0.32);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = withAlpha(accent, 0.62);
    ctx.lineWidth = Math.max(1.2, r * 0.08);
    ctx.beginPath();
    ctx.moveTo(-r * 0.94, -r * 0.22);
    ctx.lineTo(-r * 1.35, -r * 0.43);
    ctx.moveTo(-r * 0.94, r * 0.22);
    ctx.lineTo(-r * 1.28, r * 0.44);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawSkinDetail(ctx, r, skin, t) {
  const pattern = skin.pattern || "none";
  if (pattern === "none") return;
  ctx.save();
  circle(ctx, 0, 0, r * 0.96);
  ctx.clip();
  if (pattern === "candy") {
    ctx.strokeStyle = "rgba(255,255,255,.62)";
    ctx.lineWidth = r * 0.14;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.58, -2.25, 0.42);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.33, 1.02, 3.64);
    ctx.stroke();
  } else if (pattern === "tennis") {
    ctx.strokeStyle = "#f9ffe2";
    ctx.lineWidth = r * 0.13;
    ctx.lineCap = "round";
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(s * r * 0.34, -r * 0.90);
      ctx.bezierCurveTo(s * r * 1.08, -r * 0.34, s * r * 1.08, r * 0.34, s * r * 0.34, r * 0.90);
      ctx.stroke();
    }
  } else if (pattern === "basketball") {
    ctx.strokeStyle = "rgba(53, 29, 14, .88)";
    ctx.lineWidth = r * 0.110;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.96);
    ctx.bezierCurveTo(r * 0.32, -r * 0.40, r * 0.32, r * 0.40, 0, r * 0.96);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.96, 0);
    ctx.bezierCurveTo(-r * 0.42, r * 0.28, r * 0.42, r * 0.28, r * 0.96, 0);
    ctx.stroke();
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(s * r * 0.72, -r * 0.66);
      ctx.bezierCurveTo(s * r * 0.18, -r * 0.30, s * r * 0.18, r * 0.30, s * r * 0.72, r * 0.66);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(53, 29, 14, .45)";
    circle(ctx, -r * 0.56, r * 0.08, r * 0.045);
    ctx.fill();
    circle(ctx, r * 0.58, -r * 0.34, r * 0.045);
    ctx.fill();
    circle(ctx, r * 0.42, r * 0.52, r * 0.04);
    ctx.fill();
  } else if (pattern === "stars") {
    /* Shadow and Galaxy: a soft nebula wash plus four-point twinkling stars. */
    ctx.globalAlpha = 0.26;
    ctx.fillStyle = skin.accent || "#8f7bff";
    for (let i = 0; i < 3; i++) {
      const a = -1.15 + i * 1.45;
      circle(ctx, Math.cos(a) * r * 0.32, Math.sin(a) * r * 0.28, r * 0.44);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    const pts = [[-0.44, -0.30, 0.10], [0.30, -0.46, 0.075], [0.48, 0.16, 0.085], [-0.16, 0.46, 0.062], [0.05, -0.08, 0.05]];
    for (let i = 0; i < pts.length; i++) {
      const tw = 0.5 + 0.5 * Math.sin(t * 2.1 + i * 1.7);
      ctx.fillStyle = i === 4 ? "#fff4c2" : "#ffffff";
      starPath(ctx, pts[i][2] * r * (1.1 + tw * 0.9), 4, 0.28, -PI / 2);
      ctx.fill();
    }
  } else if (pattern === "ice") {
    /* Ice: frosted facets, sharp cracks and a cold, bright rim. */
    ctx.fillStyle = "rgba(255,255,255,.42)";
    poly(ctx, 6, r * 0.66, 0.52);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.8)";
    ctx.lineWidth = Math.max(1, r * 0.055);
    ctx.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      const a = -PI / 2 + i * 2.1;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.18, Math.sin(a) * r * 0.18);
      ctx.lineTo(Math.cos(a) * r * 0.88, Math.sin(a) * r * 0.88);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(84,196,236,.6)";
    ctx.lineWidth = Math.max(1, r * 0.05);
    ctx.beginPath();
    ctx.moveTo(-r * 0.74, -r * 0.12);
    ctx.lineTo(-r * 0.32, r * 0.06);
    ctx.lineTo(-r * 0.06, r * 0.36);
    ctx.lineTo(r * 0.34, r * 0.18);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,.72)";
    ctx.lineWidth = r * 0.13;
    circle(ctx, 0, 0, r * 0.85);
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,.95)";
    starPath(ctx, r * 0.15, 4, 0.34, -PI / 2);
    ctx.fill();
  } else if (pattern === "lava") {
    /* Lava: dark crust plates with molten cracks that breathe. */
    const pulse = 0.55 + 0.45 * Math.sin(t * 3.4);
    ctx.fillStyle = "rgba(88,16,8,.42)";
    poly(ctx, 5, r * 0.94, 0.35);
    ctx.fill();
    ctx.fillStyle = "rgba(78,14,6,.34)";
    circle(ctx, -r * 0.3, r * 0.26, r * 0.28);
    ctx.fill();
    circle(ctx, r * 0.38, -r * 0.32, r * 0.2);
    ctx.fill();
    ctx.strokeStyle = skin.accent || "#ffd23f";
    ctx.globalAlpha = 0.45 + 0.5 * pulse;
    ctx.lineWidth = r * 0.1;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-r * 0.5, -r * 0.18);
    ctx.lineTo(-r * 0.16, r * 0.02);
    ctx.lineTo(r * 0.1, -r * 0.24);
    ctx.lineTo(r * 0.48, -r * 0.06);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.06, r * 0.42);
    ctx.lineTo(r * 0.04, r * 0.2);
    ctx.lineTo(r * 0.3, r * 0.1);
    ctx.stroke();
    ctx.globalAlpha = 0.5 + 0.5 * pulse;
    ctx.fillStyle = "#ffe9a8";
    circle(ctx, -r * 0.16, r * 0.02, r * 0.06);
    ctx.fill();
    circle(ctx, r * 0.26, r * 0.08, r * 0.045);
    ctx.fill();
  } else if (pattern === "band") {
    /* Ninja: a dark hood, a bright headband across the eyes and a knotted
       tail, so the skin reads as a mask instead of a painted stripe. */
    ctx.fillStyle = "rgba(10,14,22,.34)";
    ctx.beginPath();
    ctx.arc(0, 0, r, PI, TAU);
    ctx.closePath();
    ctx.fill();
    const accent = skin.accent || "#ff5c6c";
    ctx.save();
    ctx.rotate(-0.12);
    ctx.fillStyle = accent;
    ctx.fillRect(-r * 1.1, -r * 0.30, r * 2.2, r * 0.40);
    ctx.fillStyle = "rgba(255,255,255,.42)";
    ctx.fillRect(-r * 1.1, -r * 0.27, r * 2.2, r * 0.07);
    ctx.fillStyle = "rgba(0,0,0,.16)";
    ctx.fillRect(-r * 1.1, r * 0.02, r * 2.2, r * 0.08);
    ctx.restore();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(-r * 0.92, -r * 0.16);
    ctx.lineTo(-r * 1.02, r * 0.30);
    ctx.lineTo(-r * 0.62, r * 0.12);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.92, r * 0.02);
    ctx.lineTo(-r * 0.98, r * 0.46);
    ctx.lineTo(-r * 0.56, r * 0.2);
    ctx.closePath();
    ctx.fill();
  } else if (pattern === "wedge") {
    /* Beach ball: alternating panels plus a small hub, so the spin reads
       even when the ball sits still. */
    const n = 6;
    ctx.fillStyle = skin.accent || "#fff4e6";
    for (let i = 0; i < n; i += 2) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, (i / n) * TAU - PI / 2, ((i + 1) / n) * TAU - PI / 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = "rgba(255,255,255,.85)";
    circle(ctx, 0, 0, r * 0.16);
    ctx.fill();
  } else if (pattern === "pentas") {
    /* Football: one pentagon under the face, five around the rim and thin
       seams between them — the flat-icon read of a stitched ball. */
    const ink = skin.accent || INK;
    ctx.fillStyle = ink;
    poly(ctx, 5, r * 0.30, -PI / 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(35,48,66,.34)";
    ctx.lineWidth = Math.max(1, r * 0.045);
    for (let i = 0; i < 5; i++) {
      const a = -PI / 2 + (i / 5) * TAU;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.32, Math.sin(a) * r * 0.32);
      ctx.lineTo(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95);
      ctx.stroke();
    }
    for (let i = 0; i < 5; i++) {
      const a = -PI / 2 + PI / 5 + (i / 5) * TAU;
      const cx = Math.cos(a) * r * 0.78;
      const cy = Math.sin(a) * r * 0.78;
      ctx.beginPath();
      for (let k = 0; k < 5; k++) {
        const b = a - PI / 2 + (k / 5) * TAU;
        const x = cx + Math.cos(b) * r * 0.26;
        const y = cy + Math.sin(b) * r * 0.26;
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }
  } else if (pattern === "shine") {
    /* Gold: a coin rim, a broad sheen and rotating sparkles. */
    ctx.strokeStyle = "rgba(255,255,255,.5)";
    ctx.lineWidth = r * 0.09;
    circle(ctx, 0, 0, r * 0.76);
    ctx.stroke();
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(-r * 0.24, -r * 0.42, r * 0.36, r * 0.13, -0.6, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    for (let i = 0; i < 3; i++) {
      const a = t * 0.8 + i * 2.2;
      const x = Math.cos(a) * r * 0.5;
      const y = Math.sin(a) * r * 0.5;
      const s = r * (0.07 + 0.03 * Math.sin(t * 3 + i));
      ctx.fillStyle = "#fffdf0";
      starPath(ctx, s * 2.1, 4, 0.3, -PI / 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.w = 800;
    this.h = 600;
    this.dpr = 1;
    this.scale = 1;
    this.cam = { x: 0, y: 0, shake: 0, sx: 0, sy: 0, zoom: 1 };
    this.t = 0;
    this.arenaR = 640;
    this.mouse = null;
    /* Screen-space height of the HUD over the canvas, published by main.js.
       The camera uses it to keep the player out from under the panels. */
    this.safeTop = 0;
    this.safeBottom = 0;
    this.skyGrad = null;
    this.arenaGrad = null;
    this.vignetteGrad = null;
    this._gradKey = "";
    this.theme = ARENA_THEMES[0];
    this.clouds = [];
    for (let i = 0; i < 6; i++) {
      this.clouds.push({
        x: rand(0, 1), y: rand(0.04, 0.8), s: rand(0.55, 1.35),
        v: rand(0.003, 0.009), a: rand(0.35, 0.7)
      });
    }
    /* A handful of crisp paper motes in the sky. They are screen-space,
       axis-aligned rectangles (no gradients, no blur) so fourteen of them
       cost less than one shadowed cloud. */
    this.motes = [];
    for (let i = 0; i < 14; i++) {
      this.motes.push({
        x: rand(0, 1), y: rand(0.06, 0.94), s: rand(1.4, 3.1),
        v: rand(0.0015, 0.005), a: rand(0.10, 0.24),
        c: CONFETTI[i % CONFETTI.length], rot: rand(0, TAU), spin: rand(-0.45, 0.45)
      });
    }
    /* One soft white puff, reused for every cloud. This avoids building
       six radial gradients on every single frame (costly on phones). */
    const cs = document.createElement("canvas");
    cs.width = cs.height = 192;
    const cg = cs.getContext("2d");
    const cgr = cg.createRadialGradient(96, 96, 12, 96, 96, 96);
    cgr.addColorStop(0, "rgba(255,255,255,.85)");
    cgr.addColorStop(0.55, "rgba(255,255,255,.55)");
    cgr.addColorStop(1, "rgba(255,255,255,0)");
    cg.fillStyle = cgr;
    cg.fillRect(0, 0, 192, 192);
    this.cloudSprite = cs;
    this.floorBits = [];
    const bits = (navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4 ? 110 : 170;
    for (let i = 0; i < bits; i++) {
      const a = rand(0, TAU);
      const rr2 = Math.sqrt(Math.random()) * 600;
      this.floorBits.push({
        x: Math.cos(a) * rr2, y: Math.sin(a) * rr2,
        c: CONFETTI[i % CONFETTI.length], r: rand(5, 13), rot: rand(0, TAU)
      });
    }
    this.patches = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + 0.3;
      const rr2 = 330 + (i % 3) * 80;
      this.patches.push({ x: Math.cos(a) * rr2, y: Math.sin(a) * rr2, r: 54, c: CONFETTI[(i * 2) % CONFETTI.length] });
    }
    this.flowers = [];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + 0.65;
      this.flowers.push({ x: Math.cos(a) * 315, y: Math.sin(a) * 315, r: 26, rot: a });
    }
    this.decor = [];
    for (let i = 0; i < 14; i++) {
      this.decor.push({ a: (i / 14) * TAU + rand(-0.09, 0.09), kind: i % 3, s: rand(0.85, 1.12) });
    }
    this.resize();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.w = w;
    this.h = h;
    const coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    const lowMem = (navigator.deviceMemory || 8) <= 4;
    this.dpr = Math.min(window.devicePixelRatio || 1, coarse || lowMem ? 1.6 : 2);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = w + "px";
    this.canvas.style.height = h + "px";
    const sg = this.ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, SKY1);
    sg.addColorStop(0.52, "#a8ecff");
    sg.addColorStop(0.78, "#e7faff");
    sg.addColorStop(1, SKY2);
    this.skyGrad = sg;
    /* Portrait phones used to be zoomed in so far that enemies appeared
       off-screen. Keep a readable minimum, but let narrow screens see more. */
    const base = clamp(Math.min(w / 920, h / 700) * 1.15, 0.7, 1.45);
    this.scale = base;
  }

  shake(amount) { this.cam.shake = Math.min(30, this.cam.shake + amount); }
  setArena(r) { this.arenaR = r; }
  /* How much of the canvas the HUD covers, in CSS pixels. */
  setSafeArea(top, bottom) {
    this.safeTop = Math.max(0, top || 0);
    this.safeBottom = Math.max(0, bottom || 0);
  }

  worldToScreen(x, y) {
    const s = this.scale * this.cam.zoom;
    return { x: (x - this.cam.x) * s + this.w / 2 + this.cam.sx, y: (y - this.cam.y) * s + this.h / 2 + this.cam.sy };
  }

  screenToWorld(x, y) {
    const s = this.scale * this.cam.zoom;
    return { x: (x - this.w / 2 - this.cam.sx) / s + this.cam.x, y: (y - this.h / 2 - this.cam.sy) / s + this.cam.y };
  }

  update(dt, world) {
    this.t += dt;
    const p = world.player;
    const lead = p.dashT > 0 ? 0.24 : 0.1;
    let tx = p.x + clamp(p.vx * lead, -100, 100);
    let ty = p.y + clamp(p.vy * lead, -100, 100);
    const s = this.scale * this.cam.zoom;
    const hw = this.w / 2 / s;
    const hh = this.h / 2 / s;
    const R = this.arenaR;
    if (hw < R) tx = clamp(tx, -R + hw, R - hw); else tx = 0;
    /* The HUD floats over the canvas. Let the camera travel past the arena
       edge by the HUD height, so the player never slides under it; the extra
       room shows sky, never playfield. */
    const padTop = (this.safeTop + 6) / s;
    if (hh < R) ty = clamp(ty, -R + hh - padTop, R - hh);
    else ty = clamp(ty, -padTop, 0);
    const k = world.state === "run" ? 7.4 : 3.4;
    this.cam.x = damp(this.cam.x, tx, k, dt);
    this.cam.y = damp(this.cam.y, ty, k, dt);
    const targetZoom = p.dashT > 0 ? 1.03 : 1;
    this.cam.zoom = damp(this.cam.zoom, targetZoom, 8, dt);
    this.cam.shake *= Math.exp(-7 * dt);
    if (this.cam.shake < 0.05) this.cam.shake = 0;
    this.cam.sx = rand(-1, 1) * this.cam.shake;
    this.cam.sy = rand(-1, 1) * this.cam.shake;
  }

  draw(world, effects) {
    const ctx = this.ctx;
    /* mapTheme is the purchased skin descriptor; its palette lives in .theme.
       Accept a raw palette too, so older callers keep working. */
    const mt = world.mapTheme;
    this.theme = mt ? (mt.theme || mt) : ARENA_THEMES[0];
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawSky(ctx);
    this.drawClouds(ctx);
    this.drawMotes(ctx);
    ctx.save();
    ctx.translate(this.w / 2 + this.cam.sx, this.h / 2 + this.cam.sy);
    const s = this.scale * this.cam.zoom;
    ctx.scale(s, s);
    ctx.translate(-this.cam.x, -this.cam.y);
    /* Visible world rectangle, padded past the shake offset. Entities whose
       pixels cannot land on screen are skipped, so a busy arena costs only
       what is actually on screen; the picture is unchanged. */
    const vw = this.w / s, vh = this.h / s;
    this.view = {
      x0: this.cam.x - vw / 2 - 24, x1: this.cam.x + vw / 2 + 24,
      y0: this.cam.y - vh / 2 - 24, y1: this.cam.y + vh / 2 + 24
    };
    this.drawArena(ctx);
    this.drawZones(ctx, world);
    this.drawPortals(ctx, world);
    this.drawTelegraphs(ctx, world);
    this.drawBullets(ctx, world);
    this.drawEnemies(ctx, world);
    this.drawPlayer(ctx, world);
    if (effects) effects.draw(ctx, this.view);
    ctx.restore();
    if (this.mouse && world.state === "run") this.drawAim(ctx, world);
  }

  drawSky(ctx) {
    ctx.fillStyle = this.skyGrad;
    ctx.fillRect(0, 0, this.w, this.h);
    const sunR = Math.min(this.w, this.h) * 0.085;
    const sunX = this.w * 0.84;
    const sunY = this.h * 0.12;
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = "#ffe06a";
    circle(ctx, sunX, sunY, sunR);
    ctx.fill();
    ctx.globalAlpha = 0.3;
    ctx.strokeStyle = "#fff7d0";
    ctx.lineWidth = 2.5;
    circle(ctx, sunX, sunY, sunR * 1.45);
    ctx.stroke();
    ctx.globalAlpha = 0.16;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      ctx.beginPath();
      ctx.moveTo(sunX + Math.cos(a) * sunR * 1.62, sunY + Math.sin(a) * sunR * 1.62);
      ctx.lineTo(sunX + Math.cos(a) * sunR * 1.9, sunY + Math.sin(a) * sunR * 1.9);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawMotes(ctx) {
    const w = this.w, h = this.h;
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      const x = ((m.x + this.t * m.v * 0.11) % 1.08) * w - this.cam.x * 0.018;
      const y = ((m.y + this.t * m.v * 0.42) % 1.04) * h - this.cam.y * 0.018;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(m.rot + this.t * m.spin);
      ctx.globalAlpha = m.a * (0.7 + 0.3 * Math.sin(this.t * 1.7 + m.rot));
      ctx.fillStyle = m.c;
      ctx.fillRect(-m.s / 2, -m.s / 2, m.s, m.s * 0.72);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  drawClouds(ctx) {
    const w = this.w;
    const h = this.h;
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      let x = ((c.x + this.t * c.v) % 1.2) - 0.1;
      x = x * w - this.cam.x * 0.05;
      const y = c.y * h - this.cam.y * 0.035;
      const rad = 100 * c.s;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, 0.52);
      ctx.globalAlpha = c.a;
      ctx.drawImage(this.cloudSprite, -rad, -rad, rad * 2, rad * 2);
      ctx.restore();
    }
  }

  ensureArenaGrads() {
    const R = this.arenaR;
    const th = this.theme || ARENA_THEMES[0];
    /* Key on the theme object itself: the gradient and vignette are built
       from th.m and th.vig, so two skins that share an accent colour must
       still rebuild the cache. */
    if (this._gradTheme === th && this._gradR === R && this.arenaGrad) return;
    /* Create in world coordinates, independent of the current camera CTM. */
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const g = ctx.createRadialGradient(0, 0, R * 0.1, 0, 0, R);
    g.addColorStop(0, th.m[0]);
    g.addColorStop(0.55, th.m[1]);
    g.addColorStop(1, th.m[2]);
    this.arenaGrad = g;
    const vg = ctx.createRadialGradient(0, 0, R * 0.58, 0, 0, R);
    vg.addColorStop(0, "rgba(255,255,255,0)");
    vg.addColorStop(1, th.vig);
    this.vignetteGrad = vg;
    this._gradTheme = th;
    this._gradR = R;
    ctx.restore();
  }

  /* A large, quiet geometric motif makes each fifth map readable without
     adding detail that competes with bullets or monsters. */
  drawThemeMark(ctx, R, th) {
    const s = th.shape;
    ctx.save();
    ctx.globalAlpha = th.mark || 0.09;
    ctx.fillStyle = th.line;
    ctx.strokeStyle = th.line;
    ctx.lineWidth = 26;
    if (s === 1) {
      circle(ctx, -R * 0.34, -R * 0.36, R * 0.48);
      ctx.fill();
      ctx.globalAlpha = 0.12;
      for (let i = 0; i < 4; i++) {
        const y = -R * 0.12 + i * R * 0.2;
        ctx.beginPath();
        ctx.moveTo(-R, y);
        ctx.lineTo(R, y);
        ctx.stroke();
      }
    } else if (s === 2) {
      poly(ctx, 6, R * 0.62, PI / 6);
      ctx.stroke();
      poly(ctx, 6, R * 0.36, 0);
      ctx.stroke();
    } else if (s === 3) {
      ctx.save();
      ctx.rotate(PI / 4);
      for (let i = 0; i < 3; i++) {
        const q = R * (0.32 + i * 0.2);
        ctx.strokeRect(-q, -q, q * 2, q * 2);
      }
      ctx.restore();
    } else if (s === 4) {
      for (let i = 0; i < 4; i++) {
        circle(ctx, 0, 0, R * (0.22 + i * 0.17));
        ctx.stroke();
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * R * 0.2, Math.sin(a) * R * 0.2);
        ctx.lineTo(Math.cos(a) * R * 0.78, Math.sin(a) * R * 0.78);
        ctx.stroke();
      }
    } else if (s === 5) {
      poly(ctx, 3, R * 0.72, -PI / 2);
      ctx.fill();
      ctx.globalAlpha = 0.13;
      poly(ctx, 3, R * 0.48, PI / 2);
      ctx.fill();
    } else if (s === 6) {
      /* Diagonal candy stripes. */
      ctx.save();
      ctx.rotate(-PI / 4);
      ctx.lineWidth = R * 0.13;
      for (let i = -3; i <= 3; i++) {
        const y = i * R * 0.42;
        ctx.beginPath();
        ctx.moveTo(-R, y);
        ctx.lineTo(R, y);
        ctx.stroke();
      }
      ctx.restore();
    } else if (s === 7) {
      /* A quiet dot lattice: reads as a different arena without adding noise. */
      for (let gy = -3; gy <= 3; gy++) {
        for (let gx = -4; gx <= 4; gx++) {
          circle(ctx, gx * R * 0.22 + (gy % 2 ? R * 0.11 : 0), gy * R * 0.2, R * 0.05);
          ctx.fill();
        }
      }
      ctx.globalAlpha = (th.mark || 0.09) * 0.8;
      poly(ctx, 3, R * 0.56, -PI / 2);
      ctx.stroke();
    } else if (s === 8) {
      /* Neon grid with a second accent colour for the inner hexagon. */
      ctx.lineWidth = 5;
      for (let i = -3; i <= 3; i++) {
        const p = i * R * 0.28;
        ctx.beginPath();
        ctx.moveTo(-R, p);
        ctx.lineTo(R, p);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(p, -R);
        ctx.lineTo(p, R);
        ctx.stroke();
      }
      ctx.globalAlpha = Math.min(0.5, (th.mark || 0.09) * 2.4);
      ctx.strokeStyle = th.grid || th.line;
      poly(ctx, 6, R * 0.44, PI / 6);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawArena(ctx) {
    const R = this.arenaR;
    const th = this.theme || ARENA_THEMES[0];
    this.ensureArenaLayer(R, th);
    const pad = this.arenaPad;
    ctx.drawImage(this.arenaLayer, -R - pad, -R - pad, (R + pad) * 2, (R + pad) * 2);
  }

  /* The arena is completely static between theme changes. Building its many
     gradients, flowers, floor flakes and border once per theme removes the
     biggest per-frame Canvas cost on large desktop windows. */
  ensureArenaLayer(R, th) {
    const layerScale = Math.min(2, Math.max(1, (this.dpr || 1) * 1.2));
    if (this.arenaLayer && this._arenaLayerTheme === th && this._arenaLayerR === R && this._arenaLayerScale === layerScale) return;
    const pad = this.arenaPad = 100;
    const size = (R + pad) * 2;
    const layer = document.createElement("canvas");
    layer.width = Math.ceil(size * layerScale);
    layer.height = Math.ceil(size * layerScale);
    const g = layer.getContext("2d");
    g.setTransform(layerScale, 0, 0, layerScale, layer.width / 2, layer.height / 2);
    this.drawArenaScene(g, R, th);
    this.arenaLayer = layer;
    this._arenaLayerTheme = th;
    this._arenaLayerR = R;
    this._arenaLayerScale = layerScale;
  }

  drawArenaScene(ctx, R, th) {
    /* Flat, layered shadow: same soft look without a per-frame shadowBlur. */
    ctx.save();
    ctx.fillStyle = "rgba(29,43,64,.10)";
    circle(ctx, 0, 20, R + 14);
    ctx.fill();
    ctx.fillStyle = "rgba(29,43,64,.16)";
    circle(ctx, 0, 11, R + 9);
    ctx.fill();
    ctx.fillStyle = "#fffaf0";
    circle(ctx, 0, 0, R + 9);
    ctx.fill();
    ctx.strokeStyle = "rgba(29,43,64,.22)";
    ctx.lineWidth = 2.5;
    circle(ctx, 0, 0, R + 12);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,.9)";
    ctx.lineWidth = 5;
    circle(ctx, 0, 0, R + 4);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    circle(ctx, 0, 0, R);
    ctx.clip();
    const fill = ctx.createRadialGradient(0, 0, R * 0.1, 0, 0, R);
    fill.addColorStop(0, th.m[0]);
    fill.addColorStop(0.55, th.m[1]);
    fill.addColorStop(1, th.m[2]);
    ctx.fillStyle = fill;
    ctx.fillRect(-R, -R, R * 2, R * 2);

    /* A wide, low-contrast sunburst gives the floor a designed centre
       without competing with bullets: eight wedges, all in the theme ink. */
    ctx.save();
    ctx.globalAlpha = th.dark ? 0.12 : 0.075;
    ctx.fillStyle = th.line;
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * TAU + 0.18;
      const a1 = a0 + TAU / 16;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R, a0, a1);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    this.drawThemeMark(ctx, R, th);

    for (let i = 0; i < this.patches.length; i++) {
      const b = this.patches[i];
      ctx.globalAlpha = 0.17;
      ctx.fillStyle = th.patch[i % th.patch.length];
      circle(ctx, b.x, b.y, b.r);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (let i = 0; i < this.flowers.length; i++) {
      const fl2 = this.flowers[i];
      ctx.save();
      ctx.translate(fl2.x, fl2.y);
      ctx.rotate(fl2.rot);
      ctx.fillStyle = "rgba(255,255,255,.62)";
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU;
        circle(ctx, Math.cos(a) * fl2.r * 0.72, Math.sin(a) * fl2.r * 0.72, fl2.r * 0.5);
        ctx.fill();
      }
      ctx.fillStyle = withAlpha(th.line, 0.78);
      circle(ctx, 0, 0, fl2.r * 0.42);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = th.dark ? 0.13 : 0.55;
    ctx.fillStyle = th.dark ? th.line : "#ffffff";
    circle(ctx, 0, 0, 126);
    ctx.fill();
    ctx.globalAlpha = 0.34;
    ctx.strokeStyle = th.line;
    ctx.lineWidth = 4;
    ctx.setLineDash([16, 14]);
    circle(ctx, 0, 0, 154);
    ctx.stroke();
    ctx.globalAlpha = 0.19;
    ctx.fillStyle = th.line;
    starPath(ctx, 50, 5, 0.46, -PI / 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.setLineDash([16, 22]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(255,255,255,.8)";
    circle(ctx, 0, 0, R * 0.34);
    ctx.stroke();
    circle(ctx, 0, 0, R * 0.63);
    ctx.stroke();
    ctx.restore();

    /* Twelve tiny chalk crosses around the outer ring: enough to make the
       arena feel hand-finished, cheap because this layer is built once. */
    ctx.save();
    ctx.globalAlpha = th.dark ? 0.26 : 0.15;
    ctx.strokeStyle = th.line;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + 0.13;
      const x = Math.cos(a) * R * 0.86;
      const y = Math.sin(a) * R * 0.86;
      ctx.beginPath();
      ctx.moveTo(x - 5, y);
      ctx.lineTo(x + 5, y);
      ctx.moveTo(x, y - 5);
      ctx.lineTo(x, y + 5);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = th.dark ? 0.22 : 0.3;
    ctx.setLineDash([26, 18]);
    ctx.lineWidth = 7;
    ctx.strokeStyle = th.line;
    circle(ctx, 0, 0, R * 0.47);
    ctx.stroke();
    ctx.restore();

    for (let i = 0; i < this.floorBits.length; i++) {
      const b = this.floorBits[i];
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot);
      ctx.globalAlpha = 0.34;
      ctx.fillStyle = th.patch[i % th.patch.length];
      rr(ctx, -b.r / 2, -b.r / 3, b.r, b.r * 0.66, 2.5);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    /* Directional light: a warm key from the upper left and a soft shadow
       toward the lower right give the floor a lit, tactile surface. */
    const key = ctx.createRadialGradient(-R * 0.36, -R * 0.5, R * 0.02, -R * 0.1, -R * 0.2, R * 1.2);
    key.addColorStop(0, th.dark ? "rgba(255,255,255,.12)" : "rgba(255,255,255,.28)");
    key.addColorStop(0.52, "rgba(255,255,255,.055)");
    key.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = key;
    ctx.fillRect(-R, -R, R * 2, R * 2);
    const shade = ctx.createLinearGradient(0, 0, R * 0.82, R * 0.9);
    shade.addColorStop(0, "rgba(29,43,64,0)");
    shade.addColorStop(1, th.dark ? "rgba(0,0,0,.16)" : "rgba(29,43,64,.11)");
    ctx.fillStyle = shade;
    ctx.fillRect(-R, -R, R * 2, R * 2);

    const vig = ctx.createRadialGradient(0, 0, R * 0.58, 0, 0, R);
    vig.addColorStop(0, "rgba(255,255,255,0)");
    vig.addColorStop(1, th.vig);
    ctx.fillStyle = vig;
    ctx.fillRect(-R, -R, R * 2, R * 2);

    ctx.fillStyle = "rgba(35,48,66,.14)";
    ctx.beginPath();
    for (let x = -R; x <= R; x += 64) {
      for (let y = -R; y <= R; y += 64) {
        if (x * x + y * y > (R - 24) * (R - 24)) continue;
        ctx.moveTo(x + 2.6, y);
        ctx.arc(x, y, 2.6, 0, TAU);
      }
    }
    ctx.fill();
    ctx.restore();

    for (let i = 0; i < 28; i++) {
      const a0 = (i * TAU) / 28;
      ctx.strokeStyle = CONFETTI[i % CONFETTI.length];
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.arc(0, 0, R + 18, a0 + 0.025, a0 + TAU / 28 - 0.025);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    ctx.lineWidth = 14;
    ctx.strokeStyle = "#ffffff";
    circle(ctx, 0, 0, R + 4);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#f0dcb6";
    circle(ctx, 0, 0, R - 2);
    ctx.stroke();
    ctx.save();
    ctx.setLineDash([20, 16]);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(255,255,255,.95)";
    circle(ctx, 0, 0, R + 34);
    ctx.stroke();
    ctx.restore();

    for (let i = 0; i < this.decor.length; i++) this.drawDecor(ctx, this.decor[i], R);
  }

  drawDecor(ctx, d, R) {
    const x = Math.cos(d.a) * (R + 46);
    const y = Math.sin(d.a) * (R + 46);
    const c = CONFETTI[(d.kind * 4 + Math.round(d.a * 3) + 7) % CONFETTI.length];
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(d.s, d.s);
    ctx.lineJoin = "round";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    if (d.kind === 0) {
      ctx.fillStyle = c;
      rr(ctx, -17, -13, 34, 29, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-4, -13, 8, 29);
      ctx.fillRect(-17, -2, 34, 7);
      ctx.strokeRect(-17, -13, 34, 29);
      ctx.strokeRect(-4, -13, 8, 29);
      ctx.fillStyle = "#ffd23f";
      circle(ctx, -7, -14, 5);
      ctx.fill();
      circle(ctx, 7, -14, 5);
      ctx.fill();
      ctx.stroke();
    } else if (d.kind === 1) {
      ctx.fillStyle = "#3ddc84";
      circle(ctx, -13, -2, 13);
      ctx.fill();
      ctx.stroke();
      circle(ctx, 13, -2, 13);
      ctx.fill();
      ctx.stroke();
      circle(ctx, 0, -13, 15);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      circle(ctx, -8, -12, 3.5);
      ctx.fill();
      circle(ctx, 9, -5, 3);
      ctx.fill();
    } else {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, 12);
      ctx.quadraticCurveTo(10, 30, 1, 42);
      ctx.stroke();
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.ellipse(0, -6, 13, 17, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,.7)";
      ctx.beginPath();
      ctx.ellipse(-4, -12, 3.6, 5, -0.5, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  drawPortals(ctx, world) {
    const arr = world.portals || [];
    for (let i = 0; i < arr.length; i++) {
      const o = arr[i];
      const k = clamp(1 - o.t / o.max, 0, 1);
      const pul = 1 + Math.sin(this.t * 12 + o.seed) * 0.05;
      ctx.save();
      ctx.translate(o.x, o.y);
      ctx.globalAlpha = 0.18 + 0.3 * k;
      ctx.fillStyle = o.color;
      circle(ctx, 0, 0, 21 * pul * (0.55 + 0.45 * k));
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = o.color;
      ctx.lineWidth = 3;
      ctx.setLineDash([7, 6]);
      ctx.save();
      ctx.rotate(this.t * 1.6 + o.seed);
      circle(ctx, 0, 0, 27 * pul);
      ctx.stroke();
      ctx.restore();
      ctx.setLineDash([]);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, 0, 31, -PI / 2, -PI / 2 + TAU * k);
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.globalAlpha = 0.95;
      starPath(ctx, 8, 4, 0.4, this.t * 2.2);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  drawZones(ctx, world) {
    const z = world.zones;
    if (!z || !z.length) return;
    for (let i = 0; i < z.length; i++) {
      const o = z[i];
      const t = o.life / o.max;
      ctx.globalAlpha = 0.28 * t;
      ctx.fillStyle = "#ff9f43";
      circle(ctx, o.x, o.y, o.r * (0.55 + t * 0.45));
      ctx.fill();
      ctx.globalAlpha = 0.7 * t;
      ctx.strokeStyle = "#ffb020";
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 8]);
      circle(ctx, o.x, o.y, o.r);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
  }

  drawTelegraphs(ctx, world) {
    const list = world.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.dead) continue;
      if (e.type === "lancer" && e.state === "telegraph") {
        const t = clamp(1 - e.timer / 0.72, 0, 1);
        const len = 900;
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.rotate(e.aim);
        ctx.globalAlpha = 0.22 + t * 0.25;
        ctx.fillStyle = "#ff5c6c";
        ctx.fillRect(0, -e.r * 0.9, len, e.r * 1.8);
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 3;
        ctx.setLineDash([18, 14]);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len, 0);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
      if (e.type === "colossus" && e.state === "telegraph") {
        const t = clamp(1 - e.timer / 0.85, 0, 1);
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.rotate(e.aim);
        ctx.globalAlpha = 0.16 + t * 0.2;
        ctx.fillStyle = "#ff5c6c";
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(1000, -70);
        ctx.lineTo(1000, 70);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 3;
        ctx.setLineDash([20, 16]);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(1000, 0);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
      if (e.type === "bomber" && e.fuse > 0.02) {
        const t = clamp(e.fuse, 0, 1);
        ctx.globalAlpha = 0.14 + t * 0.18;
        ctx.fillStyle = "#ff5c6c";
        circle(ctx, e.x, e.y, 110 * (0.3 + t * 0.7));
        ctx.fill();
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = "#ff5c6c";
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 9]);
        circle(ctx, e.x, e.y, 110);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.globalAlpha = 1;
  }

  drawBullets(ctx, world) {
    const arr = world.bullets;
    if (!arr || !arr.length) return;
    const v = this.view;
    for (let i = 0; i < arr.length; i++) {
      const b = arr[i];
      if (v) {
        const pad = b.r * 5 + 16;
        if (b.x < v.x0 - pad || b.x > v.x1 + pad || b.y < v.y0 - pad || b.y > v.y1 + pad) continue;
      }
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const tx = b.vx / sp;
      const ty = b.vy / sp;
      if (b.heavy) {
        const pulse = 1 + Math.sin(this.t * 12 + b.t * 8) * 0.16;
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = "#ff1f5a";
        circle(ctx, b.x, b.y, b.r * 2.1 * pulse);
        ctx.fill();
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = "#ff8a00";
        ctx.lineWidth = 2;
        circle(ctx, b.x, b.y, b.r * 1.55 * pulse);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.2;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.r * 1.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(b.x - tx * b.r * 3, b.y - ty * b.r * 3);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = b.color;
      circle(ctx, b.x, b.y, b.r);
      ctx.fill();
      ctx.strokeStyle = b.heavy ? "#fff1f4" : INK;
      ctx.lineWidth = b.heavy ? 3.5 : 2.5;
      ctx.stroke();
      if (b.heavy) {
        ctx.strokeStyle = "#ff1f5a";
        ctx.lineWidth = 1.5;
        circle(ctx, b.x, b.y, b.r + 4);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(255,255,255,.85)";
      circle(ctx, b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.32);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawEnemies(ctx, world) {
    const list = world.enemies;
    const v = this.view;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.dead) continue;
      if (v && (e.x < v.x0 - e.r || e.x > v.x1 + e.r || e.y < v.y0 - e.r || e.y > v.y1 + e.r)) continue;
      this.drawEnemy(ctx, e, world);
    }
  }

  drawEnemy(ctx, e, world) {
    const p = world.player;
    const peek = Math.atan2(p.y - e.y, p.x - e.x);
    const lx = Math.cos(peek);
    const ly = Math.sin(peek);
    const bob = e.boss ? 0 : Math.sin(this.t * 3.1 + e.seed) * 1.6;
    const r = e.r;
    ctx.save();
    ctx.translate(e.x, e.y + bob);
    if (!e.boss && e.flash > 0.02) ctx.scale(1 + e.flash * 0.07, 1 - e.flash * 0.07);
    if (e.gold) {
      const gp = 1 + Math.sin(this.t * 5 + e.seed) * 0.06;
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = "#ffd23f";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 5]);
      circle(ctx, 0, 0, r * 1.35 * gp);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    if (!e.boss) {
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(0, r * 0.92, r * 0.92, r * 0.3, 0, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = "#fffaf0";
      circle(ctx, 0, 0, r * 1.14);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    if (e.aura > 0) {
      ctx.strokeStyle = "rgba(102,168,255,.55)";
      ctx.lineWidth = 3;
      ctx.setLineDash([5, 4]);
      circle(ctx, 0, 0, r + 8);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (e.freeze > 0) {
      ctx.strokeStyle = "rgba(155,232,255,.9)";
      ctx.lineWidth = 2.5;
      for (let k = 0; k < 3; k++) {
        const a = k * PI / 3 + this.t;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (r + 3), Math.sin(a) * (r + 3));
        ctx.lineTo(Math.cos(a) * (r + 9), Math.sin(a) * (r + 9));
        ctx.stroke();
      }
    }
    if (e.elite) {
      ctx.strokeStyle = "#ffd23f";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([4, 4]);
      circle(ctx, 0, 0, r + 4);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (e.type === "sniper" && e.state === "aim") {
      ctx.save();
      ctx.rotate(peek);
      ctx.globalAlpha = 0.45 + Math.sin(this.t * 24) * 0.15;
      ctx.strokeStyle = "#ff7a59";
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.moveTo(r * 0.9, 0);
      ctx.lineTo(r * 8, 0);
      ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = 1;
    }

    if (e.boss) {
      ctx.globalAlpha = 0.18;
      ctx.strokeStyle = e.color;
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 12]);
      ctx.beginPath();
      ctx.arc(0, 0, r + 22 + Math.sin(this.t * 2.4) * 4, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    switch (e.def.shape) {
      case "orb": {
        ctx.fillStyle = e.color;
        circle(ctx, 0, 0, r);
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,.5)";
        ctx.beginPath();
        ctx.ellipse(-r * 0.32, -r * 0.38, r * 0.28, r * 0.17, -0.6, 0, TAU);
        ctx.fill();
        face(ctx, r, lx, ly, { angry: true });
        break;
      }
      case "tri": {
        const a = Math.atan2(e.vy, e.vx) || 0;
        ctx.save();
        ctx.rotate(a + PI / 2);
        ctx.fillStyle = e.color;
        poly(ctx, 3, r * 1.18, -PI / 2);
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.restore();
        if (r > 12) face(ctx, r * 0.82, lx, ly, { angry: true });
        break;
      }
      case "diamond": {
        ctx.save();
        ctx.rotate(PI / 4 + Math.sin(this.t * 1.4 + e.seed) * 0.12);
        ctx.fillStyle = e.color;
        rr(ctx, -r * 0.74, -r * 0.74, r * 1.48, r * 1.48, r * 0.24);
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.restore();
        face(ctx, r * 0.78, lx, ly, { angry: true, mouth: "o" });
        break;
      }
      case "hex": {
        ctx.save();
        ctx.rotate(e.spin * 0.5);
        ctx.fillStyle = e.color;
        poly(ctx, 6, r, 0);
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.restore();
        face(ctx, r * 0.8, lx, ly, { angry: true });
        break;
      }
      case "shell": {
        const open = e.state === "open";
        ctx.fillStyle = open ? "#ffe0b0" : e.color;
        poly(ctx, 8, r, PI / 8);
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.save();
        ctx.rotate(PI / 8);
        ctx.strokeStyle = "rgba(35,48,66,.35)";
        ctx.lineWidth = 2;
        for (let k = 0; k < 4; k++) {
          const a = k * PI / 2 + PI / 4;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42);
          ctx.lineTo(Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92);
          ctx.stroke();
        }
        ctx.restore();
        if (open) {
          face(ctx, r * 0.86, lx, ly, { sad: true, mouth: "o" });
        } else {
          ctx.fillStyle = "#ffffff";
          circle(ctx, -r * 0.24, -r * 0.06, r * 0.12);
          circle(ctx, r * 0.24, -r * 0.06, r * 0.12);
          ctx.fill();
          ctx.strokeStyle = INK;
          ctx.lineWidth = Math.max(1.4, r * 0.06);
          ctx.beginPath();
          ctx.moveTo(-r * 0.16, r * 0.28);
          ctx.lineTo(r * 0.16, r * 0.28);
          ctx.stroke();
        }
        break;
      }
      case "bomb": {
        const pulse = 1 + Math.sin(this.t * 8 + e.seed) * 0.03;
        ctx.save();
        ctx.scale(pulse, pulse);
        ctx.fillStyle = e.color;
        circle(ctx, 0, 0, r);
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.strokeStyle = INK;
        ctx.lineWidth = Math.max(2, r * 0.12);
        ctx.beginPath();
        ctx.moveTo(r * 0.12, -r * 0.95);
        ctx.quadraticCurveTo(r * 0.5, -r * 1.4, r * 0.24, -r * 1.55);
        ctx.stroke();
        ctx.fillStyle = "#ffd23f";
        circle(ctx, r * 0.24, -r * 1.6, r * 0.16 + Math.sin(this.t * 18) * 1.2);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.restore();
        face(ctx, r * 0.84, lx, ly, { angry: true, mouth: "o" });
        break;
      }
      case "wisp": {
        ctx.fillStyle = e.color;
        ctx.beginPath();
        ctx.arc(0, 0, r, PI, 0);
        const n = 3;
        for (let k = 0; k < n; k++) {
          const x0 = r - (k * 2 * r) / n;
          const x1 = r - ((k + 1) * 2 * r) / n;
          const mid = (x0 + x1) / 2;
          ctx.quadraticCurveTo(mid, r * 1.35 + (k % 2) * r * 0.2, x1, r * 0.9);
        }
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = INK;
        ctx.stroke();
        face(ctx, r * 0.8, lx, ly, { mouth: "o" });
        break;
      }
      case "chevron": {
        ctx.save();
        ctx.rotate(e.aim || 0);
        ctx.fillStyle = e.color;
        ctx.beginPath();
        ctx.moveTo(r * 1.25, 0);
        ctx.lineTo(-r * 0.7, -r * 0.92);
        ctx.lineTo(-r * 0.32, 0);
        ctx.lineTo(-r * 0.7, r * 0.92);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.ellipse(r * 0.18, 0, r * 0.32, r * 0.2, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = INK;
        circle(ctx, r * 0.26, 0, r * 0.1);
        ctx.fill();
        ctx.restore();
        break;
      }
      case "orbit": {
        ctx.strokeStyle = withAlpha(e.color, 0.6);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.25, r * 0.62, this.t * 1.2 + e.seed, 0, TAU);
        ctx.stroke();
        const oa = this.t * 2.2 + e.seed;
        ctx.fillStyle = "#d9f7ff";
        circle(ctx, Math.cos(oa) * r * 1.25, Math.sin(oa) * r * 0.62, r * 0.2);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.fillStyle = e.color;
        circle(ctx, 0, 0, r * 0.72);
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = INK;
        ctx.stroke();
        face(ctx, r * 0.64, lx, ly, { angry: true });
        break;
      }
      case "sniper": {
        ctx.save();
        ctx.rotate(e.aim || 0);
        ctx.fillStyle = e.color;
        ctx.beginPath();
        ctx.moveTo(r * 1.1, 0);
        ctx.lineTo(-r * 0.45, -r * 0.65);
        ctx.lineTo(-r * 0.2, 0);
        ctx.lineTo(-r * 0.45, r * 0.65);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.fillStyle = "#fff";
        circle(ctx, r * 0.28, 0, r * 0.24);
        ctx.fill();
        ctx.fillStyle = INK;
        circle(ctx, r * 0.34, 0, r * 0.1);
        ctx.fill();
        ctx.restore();
        break;
      }
      case "brute": {
        ctx.fillStyle = e.state === "telegraph" ? "#ff9a8a" : e.color;
        rr(ctx, -r * 0.85, -r * 0.9, r * 1.7, r * 1.8, r * 0.45);
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.fillStyle = "#ffd0a8";
        for (let s = -1; s <= 1; s += 2) {
          ctx.beginPath();
          ctx.moveTo(s * r * 0.62, -r * 0.82);
          ctx.lineTo(s * r * 1.08, -r * 1.28);
          ctx.lineTo(s * r * 0.3, -r * 1.02);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        face(ctx, r * 0.78, lx, ly, { angry: true, mouth: "o" });
        break;
      }
      case "cross": {
        ctx.fillStyle = e.color;
        rr(ctx, -r * 0.28, -r, r * 0.56, r * 2, r * 0.16);
        ctx.fill();
        rr(ctx, -r, -r * 0.28, r * 2, r * 0.56, r * 0.16);
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = INK;
        rr(ctx, -r * 0.28, -r, r * 0.56, r * 2, r * 0.16);
        ctx.stroke();
        rr(ctx, -r, -r * 0.28, r * 2, r * 0.56, r * 0.16);
        ctx.stroke();
        face(ctx, r * 0.56, lx, ly, {});
        break;
      }
      case "cluster": {
        ctx.fillStyle = withAlpha(e.color, 0.85);
        for (let k = 0; k < 3; k++) {
          const a = k * TAU / 3 + e.seed;
          circle(ctx, Math.cos(a) * r * 0.38, Math.sin(a) * r * 0.38, r * 0.55);
          ctx.fill();
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = INK;
          ctx.stroke();
        }
        ctx.fillStyle = "#f0ddff";
        circle(ctx, 0, 0, r * 0.48);
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.stroke();
        face(ctx, r * 0.44, lx, ly, { angry: true });
        break;
      }
      case "guard": {
        ctx.strokeStyle = "rgba(102,168,255,.55)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, r + 9, -PI * 0.2, PI * 1.2);
        ctx.stroke();
        ctx.fillStyle = e.color;
        poly(ctx, 6, r, 0);
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.fillStyle = "#d6e8ff";
        poly(ctx, 6, r * 0.55, 0);
        ctx.fill();
        ctx.stroke();
        face(ctx, r * 0.5, lx, ly, {});
        break;
      }
      case "weaver": {
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 5;
        ctx.beginPath();
        for (let k = 0; k < 22; k++) {
          const a = (k / 21) * TAU;
          const wob = Math.sin(a * 3 + this.t * 3 + e.seed) * r * 0.22;
          const px = Math.cos(a) * (r + wob);
          const py = Math.sin(a) * (r + wob);
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.fillStyle = withAlpha(e.color, 0.24);
        ctx.fill();
        ctx.fillStyle = e.color;
        circle(ctx, 0, 0, r * 0.55);
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        face(ctx, r * 0.5, lx, ly, {});
        break;
      }
      case "jugg": {
        ctx.save();
        ctx.rotate(e.spin * 0.12);
        ctx.fillStyle = withAlpha(e.color, 0.5);
        for (let k = 0; k < 8; k++) {
          ctx.rotate(TAU / 8);
          ctx.beginPath();
          ctx.moveTo(r * 0.95, -r * 0.2);
          ctx.lineTo(r * 1.28, 0);
          ctx.lineTo(r * 0.95, r * 0.2);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = INK;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.restore();
        ctx.fillStyle = e.color;
        poly(ctx, 6, r, PI / 6);
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.fillStyle = "#ffd0b0";
        poly(ctx, 6, r * 0.7, PI / 6);
        ctx.fill();
        ctx.stroke();
        face(ctx, r * 0.64, lx, ly, { angry: true, mouth: "o" });
        break;
      }
      case "bossWarden": {
        ctx.save();
        ctx.rotate(e.spin * 0.2);
        ctx.fillStyle = withAlpha(e.color, 0.35);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        for (let k = 0; k < 6; k++) {
          ctx.rotate(TAU / 6);
          ctx.beginPath();
          ctx.moveTo(r * 1.02, -r * 0.2);
          ctx.lineTo(r * 1.38, 0);
          ctx.lineTo(r * 1.02, r * 0.2);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
        ctx.fillStyle = e.color;
        poly(ctx, 6, r, 0);
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.save();
        ctx.translate(0, -r * 0.92);
        ctx.fillStyle = "#ffd23f";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(-r * 0.5, 0);
        ctx.lineTo(-r * 0.42, -r * 0.42);
        ctx.lineTo(-r * 0.14, -r * 0.12);
        ctx.lineTo(0, -r * 0.52);
        ctx.lineTo(r * 0.14, -r * 0.12);
        ctx.lineTo(r * 0.42, -r * 0.42);
        ctx.lineTo(r * 0.5, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        face(ctx, r * 0.86, lx, ly, { angry: true });
        break;
      }
      case "bossGeneric": {
        this.drawBossGeneric(ctx, e, lx, ly);
        break;
      }
      case "bossColossus": {
        const hot = e.state === "telegraph" || e.state === "dash";
        ctx.save();
        ctx.rotate(-e.spin * 0.08);
        ctx.fillStyle = hot ? "#ff8a97" : e.color;
        poly(ctx, 8, r, PI / 8);
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.restore();
        ctx.save();
        ctx.rotate(e.spin * 0.16);
        ctx.strokeStyle = "rgba(35,48,66,.45)";
        ctx.lineWidth = 4;
        for (let k = 0; k < 4; k++) {
          const a = k * TAU / 4 + 0.25;
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.76, a, a + 1.15);
          ctx.stroke();
        }
        ctx.restore();
        if (hot) {
          ctx.fillStyle = "rgba(255,255,255,.35)";
          circle(ctx, 0, 0, r * 0.9);
          ctx.fill();
        }
        face(ctx, r * 0.9, lx, ly, { angry: true, mouth: "o" });
        break;
      }
      default: {
        ctx.fillStyle = e.color;
        circle(ctx, 0, 0, r);
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = INK;
        ctx.stroke();
        face(ctx, r, lx, ly, {});
      }
    }

    if (e.flash > 0.02) {
      ctx.globalAlpha = Math.min(0.75, e.flash);
      ctx.fillStyle = "#ffffff";
      circle(ctx, 0, 0, r * 1.02);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    if (!e.boss && e.hp < e.maxHp - 0.01) {
      const w = r * 1.8;
      const y = e.y - r - 13;
      ctx.fillStyle = "rgba(255,255,255,.9)";
      rr(ctx, e.x - w / 2, y, w, 7, 3.5);
      ctx.fill();
      ctx.fillStyle = "#ff5c6c";
      rr(ctx, e.x - w / 2 + 1, y + 1, Math.max(0, (w - 2) * (e.hp / e.maxHp)), 5, 2.5);
      ctx.fill();
    }
  }

  drawPlayer(ctx, world) {
    const p = world.player;
    const r = p.r;
    const dashing = p.dashT > 0;
    const dir = p.dashDir;
    const skin = world.skin || { body: "#3d8bff", feet: "#2f6fd0", trail: "#8ec4ff", pattern: "none" };
    const shape = skin.shape || "ball";
    ctx.save();
    ctx.globalAlpha = 0.24;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + r * 0.95, r * 0.95, r * 0.32, 0, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;

    if (dashing) {
      for (let i = 5; i >= 1; i--) {
        const k = i / 5;
        ctx.globalAlpha = 0.16 * (1 - k);
        ctx.fillStyle = skin.trail;
        circle(ctx, p.x - dir.x * r * 2.4 * i, p.y - dir.y * r * 2.4 * i, r * (1 - k * 0.35));
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    if (world.wave >= world.stats.shieldUnlockWave && world.stats.shieldMax > 0) {
      const smax = world.stats.shieldMax;
      const rr = r + 7.5;
      ctx.lineCap = "round";
      const gap = 0.20;
      const span = (TAU - gap * smax) / smax;
      for (let i = 0; i < smax; i++) {
        const a0 = -PI / 2 + i * (span + gap);
        ctx.beginPath();
        ctx.arc(p.x, p.y, rr, a0, a0 + span);
        ctx.lineWidth = 3.4;
        ctx.strokeStyle = i < p.shield ? "#8f7bff" : "rgba(143,123,255,.22)";
        ctx.stroke();
      }
      if (p.shieldFlash > 0) {
        const k = Math.max(0, p.shieldFlash / 0.75);
        ctx.globalAlpha = 0.28 * k;
        ctx.fillStyle = "#b9a8ff";
        circle(ctx, p.x, p.y, rr + 5 * (1 - k));
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    const blink = p.invuln > 0 && Math.floor(this.t * 18) % 2 === 0;
    if (blink) ctx.globalAlpha = 0.45;
    ctx.save();
    ctx.translate(p.x, p.y);
    if (p.landT > 0) {
      const k = Math.min(1, p.landT / 0.16);
      ctx.scale(1 + k * 0.12, 1 - k * 0.16);
    }

    if (world.chain >= 3 && !dashing) {
      const n = Math.min(7, 3 + Math.floor(world.chain / 3));
      for (let i = 0; i < n; i++) {
        const a = this.t * 2.0 + (i / n) * TAU;
        const rr = r + 14 + Math.sin(this.t * 3 + i) * 2;
        ctx.globalAlpha = 0.8;
        ctx.fillStyle = i % 2 ? "#ffd23f" : "#ff6f91";
        circle(ctx, Math.cos(a) * rr, Math.sin(a) * rr, 2.6);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    const maxc = world.stats.maxCharges;
    if (p.charges < maxc) {
      ctx.strokeStyle = "#ffd23f";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, 0, r + 9, -PI / 2, -PI / 2 + TAU * clamp((p.charges + p.chargeFrac) / maxc, 0, 1));
      ctx.stroke();
    } else {
      ctx.strokeStyle = "rgba(255,255,255,.75)";
      ctx.lineWidth = 2.5;
      circle(ctx, 0, 0, r + 7);
      ctx.stroke();
    }

    if (shape === "candy") {
      ctx.save();
      if (dashing) ctx.rotate(Math.atan2(dir.y, dir.x));
      drawCandyWrapper(ctx, r, skin);
      ctx.restore();
    }
    if (shape === "ball") {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.fillStyle = skin.feet;
      for (let s = -1; s <= 1; s += 2) {
        ctx.beginPath();
        ctx.ellipse(s * r * 0.42, r * 0.86, r * 0.28, r * 0.18, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
    }

    const vlen = Math.hypot(p.vx, p.vy);
    let bx2 = -p.facing.x;
    let by2 = -p.facing.y;
    if (vlen > 20) { bx2 = -p.vx / vlen; by2 = -p.vy / vlen; }
    if (skin.glow) {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = skin.glow;
      circle(ctx, 0, 0, r * 1.25);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = skin.body;
    if (dashing) {
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.22, r * 0.86, Math.atan2(dir.y, dir.x), 0, TAU);
      ctx.fill();
    } else {
      circle(ctx, 0, 0, r);
      ctx.fill();
    }
    if (shape !== "candy") {
      ctx.save();
      if (dashing) {
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.22, r * 0.86, Math.atan2(dir.y, dir.x), 0, TAU);
      } else {
        circle(ctx, 0, 0, r);
      }
      ctx.clip();
      const bodyShade = ctx.createLinearGradient(0, -r, 0, r);
      bodyShade.addColorStop(0, "rgba(255,255,255,.2)");
      bodyShade.addColorStop(0.52, "rgba(255,255,255,0)");
      bodyShade.addColorStop(1, "rgba(29,43,64,.24)");
      ctx.fillStyle = bodyShade;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.restore();
    }
    ctx.lineWidth = 6.5;
    ctx.strokeStyle = "rgba(255,250,240,.92)";
    ctx.stroke();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = INK;
    ctx.stroke();
    drawSkinDetail(ctx, r, skin, this.t);
    ctx.fillStyle = "rgba(255,255,255,.45)";
    ctx.beginPath();
    ctx.ellipse(-r * 0.28, -r * 0.4, r * 0.3, r * 0.17, -0.5, 0, TAU);
    ctx.fill();

    let look = Math.atan2(p.facing.y, p.facing.x);
    if (this.mouse) {
      const mw = this.screenToWorld(this.mouse.x, this.mouse.y);
      look = Math.atan2(mw.y - p.y, mw.x - p.x);
    }
    face(ctx, r, Math.cos(look), Math.sin(look), { mouth: "none" });
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(Math.cos(look) * r * 0.12, r * 0.28 + Math.sin(look) * r * 0.08, r * 0.26, PI * 0.16, PI * 0.84);
    ctx.stroke();
    ctx.fillStyle = "rgba(255,143,177,.7)";
    circle(ctx, -r * 0.62, r * 0.2, r * 0.13);
    ctx.fill();
    circle(ctx, r * 0.62, r * 0.2, r * 0.13);
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  drawBossGeneric(ctx, e, lx, ly) {
    const r = e.r;
    const geom = e.def.geom || "hex";
    const spikes = e.def.spikes || 0;
    ctx.save();
    ctx.rotate(e.spin * 0.16 + this.t * 0.08);
    if (spikes) {
      ctx.fillStyle = withAlpha(e.color, 0.55);
      for (let k = 0; k < spikes; k++) {
        ctx.rotate(TAU / spikes);
        ctx.beginPath();
        ctx.moveTo(r * 0.98, -r * 0.16);
        ctx.lineTo(r * 1.3, 0);
        ctx.lineTo(r * 0.98, r * 0.16);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    }
    if (e.tier > 0) {
      ctx.strokeStyle = withAlpha(e.color, 0.45);
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 7]);
      circle(ctx, 0, 0, r + 15);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    switch (geom) {
      case "diamond":
        ctx.rotate(PI / 4 + Math.sin(this.t * 1.1) * 0.05);
        rr(ctx, -r * 0.78, -r * 0.78, r * 1.56, r * 1.56, r * 0.18);
        break;
      case "square":
        rr(ctx, -r * 0.82, -r * 0.82, r * 1.64, r * 1.64, r * 0.2);
        break;
      case "tri":
        poly(ctx, 3, r * 1.14, -PI / 2);
        break;
      case "star":
        starPath(ctx, r * 1.04, 5, r * 0.55, -PI / 2);
        break;
      case "crown":
        poly(ctx, 6, r, PI / 6);
        break;
      case "scythe":
        circle(ctx, 0, 0, r * 0.86);
        break;
      case "wave":
        ctx.ellipse(0, 0, r * 1.15, r * 0.78, Math.sin(this.t) * 0.18, 0, TAU);
        break;
      case "void":
        circle(ctx, 0, 0, r * 0.94);
        break;
      case "apex":
        starPath(ctx, r * 1.06, 6, r * 0.62, -PI / 2);
        break;
      default:
        poly(ctx, e.def.sides || 6, r, 0);
    }
    ctx.fillStyle = e.color;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = INK;
    ctx.stroke();

    /* A second, smaller geometric plate keeps every boss readable. */
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.5;
    if (geom === "void") {
      circle(ctx, 0, 0, r * 0.62);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#19132c";
      circle(ctx, 0, 0, r * 0.5);
      ctx.fill();
      ctx.strokeStyle = withAlpha(e.color, 0.75);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.68, this.t * 1.4, this.t * 1.4 + PI * 1.1);
      ctx.stroke();
    } else if (geom === "hex") {
      ctx.globalAlpha = 0.28;
      for (let k = 0; k < 6; k++) {
        const a = k * TAU / 6;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3);
        ctx.lineTo(Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (geom === "scythe") {
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = "#e7deff";
      ctx.lineWidth = 5;
      for (let s = -1; s <= 1; s += 2) {
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.94, s > 0 ? -0.2 : PI - 0.9, s > 0 ? 0.9 : PI + 0.2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else {
      circle(ctx, 0, 0, r * 0.68);
      ctx.stroke();
    }
    if (geom === "crown") {
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#ffe06a";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-r * 0.5, -r * 0.6);
      ctx.lineTo(-r * 0.38, -r * 1.02);
      ctx.lineTo(-r * 0.1, -r * 0.72);
      ctx.lineTo(0, -r * 1.12);
      ctx.lineTo(r * 0.1, -r * 0.72);
      ctx.lineTo(r * 0.38, -r * 1.02);
      ctx.lineTo(r * 0.5, -r * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    if (geom === "void") {
      ctx.fillStyle = "#ffffff";
      circle(ctx, lx * r * 0.14, ly * r * 0.14, r * 0.24);
      ctx.fill();
      ctx.fillStyle = "#19132c";
      circle(ctx, lx * r * 0.2, ly * r * 0.2, r * 0.11);
      ctx.fill();
    } else if (geom === "hex") {
      for (let k = -1; k <= 1; k++) {
        ctx.fillStyle = "#ffffff";
        circle(ctx, k * r * 0.24, -r * 0.08, r * 0.1);
        ctx.fill();
        ctx.fillStyle = INK;
        circle(ctx, k * r * 0.24 + lx * r * 0.045, -r * 0.08 + ly * r * 0.045, r * 0.045);
        ctx.fill();
      }
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, r * 0.25, r * 0.18, 0.2, PI - 0.2);
      ctx.stroke();
    } else {
      face(ctx, r * 0.72, lx, ly, { angry: true, mouth: geom === "apex" ? "o" : "none" });
    }
  }

  drawAim(ctx, world) {
    const p = world.player;
    const from = this.worldToScreen(p.x, p.y);
    const m = this.mouse;
    ctx.save();
    const dx = m.x - from.x;
    const dy = m.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    ctx.globalAlpha = 0.42;
    ctx.strokeStyle = "rgba(255,250,240,.95)";
    ctx.lineWidth = 6;
    ctx.setLineDash([6, 7]);
    ctx.beginPath();
    ctx.moveTo(from.x + ux * 24, from.y + uy * 24);
    ctx.lineTo(from.x + ux * 92, from.y + uy * 92);
    ctx.stroke();
    ctx.strokeStyle = "#1d2b40";
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#3d8bff";
    ctx.strokeStyle = "#fffaf0";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(from.x + ux * 108, from.y + uy * 108);
    ctx.lineTo(from.x + ux * 92 - uy * 7, from.y + uy * 92 + ux * 7);
    ctx.lineTo(from.x + ux * 92 + uy * 7, from.y + uy * 92 - ux * 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(255,250,240,.82)";
    circle(ctx, m.x, m.y, 12);
    ctx.fill();
    ctx.strokeStyle = "#1d2b40";
    ctx.lineWidth = 2.2;
    circle(ctx, m.x, m.y, 12);
    ctx.stroke();
    ctx.strokeStyle = "#3d8bff";
    ctx.lineWidth = 2.2;
    circle(ctx, m.x, m.y, 6);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,250,240,.95)";
    ctx.lineWidth = 3.4;
    for (let k = 0; k < 4; k++) {
      const a = k * PI / 2;
      ctx.beginPath();
      ctx.moveTo(m.x + Math.cos(a) * 15, m.y + Math.sin(a) * 15);
      ctx.lineTo(m.x + Math.cos(a) * 20, m.y + Math.sin(a) * 20);
      ctx.stroke();
    }
    ctx.restore();
  }
}


exports["Renderer"] = Renderer;
  });

  /* ---- save.js ---- */
  __define("save.js", function (exports, require) {
const KEY = "popdash.save.v2";

const SAVE_KEY = KEY;

const DEFAULTS = {
  best: 0,
  bestWave: 0,
  kills: 0,
  runs: 0,
  time: 0,
  seenTutorial: false,
  diamonds: 0,
  progress: { dashes: 0, bosses: 0, completedRuns: 0 },
  quests: {
    dashStart: 0, dashTarget: 60,
    killStart: 0, killTarget: 60,
    levelTarget: 3,
    runsStart: 0, runsTarget: 3,
    bossStart: 0, bossTarget: 1,
    scoreTarget: 1500,
    adNextAt: 0, adCount: 0, adDay: ""
  },
  cosmetics: {
    skins: ["classic", "mint", "coral", "sun", "grape"],
    skin: "classic",
    maps: ["meadow"],
    map: "meadow",
    starts: [0],
    start: 0,
    perks: []
  },
  settings: {
    lang: null,
    sfx: 70,
    music: 42,
    shake: true,
    muted: false
  }
};

function clone(o) {
  return JSON.parse(JSON.stringify(o));
}

function num(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/* Saved numbers are clamped before they reach the UI: a hand-edited or
   corrupted save must never render negative records or absurd quest targets. */
const MAX_SCORE = 1e12;
const MAX_WAVE = 9999;
const MAX_COUNT = 1e12;
const MAX_TIME = 1e9;

function clampNum(v, fallback, min, max) {
  const n = num(v, fallback);
  return Math.min(max, Math.max(min, n));
}

function clampInt(v, fallback, min, max) {
  return Math.floor(clampNum(v, fallback, min, max));
}

function nextLevelTarget(bestWave) {
  return Math.max(5, (Math.floor(Math.max(0, bestWave) / 5) + 1) * 5);
}

/* The mirror sink lets a portal copy every save next to localStorage, so a
   portal account gets the progress without a second source of truth. */
let saveSink = null;

function setSaveSink(fn) {
  saveSink = typeof fn === "function" ? fn : null;
}

function rawSave(p) {
  try {
    return JSON.stringify(p);
  } catch (e) {
    return null;
  }
}

/* Same validation for the local save and for a portal-provided one. */
function parseProfile(raw) {
  const out = clone(DEFAULTS);
  if (raw) {
    let p = null;
    try { p = JSON.parse(raw); } catch (e) { p = null; }
    if (p && typeof p === "object") {
      out.best = clampInt(p.best, 0, 0, MAX_SCORE);
      out.bestWave = clampInt(p.bestWave, 0, 0, MAX_WAVE);
      out.kills = clampInt(p.kills, 0, 0, MAX_COUNT);
      out.runs = clampInt(p.runs, 0, 0, MAX_COUNT);
      out.time = clampNum(p.time, 0, 0, MAX_TIME);
      out.seenTutorial = !!p.seenTutorial;
      out.diamonds = clampInt(p.diamonds, 0, 0, 1e7);
      if (p.progress && typeof p.progress === "object") {
        out.progress.dashes = clampInt(p.progress.dashes, 0, 0, MAX_COUNT);
        out.progress.bosses = clampInt(p.progress.bosses, 0, 0, MAX_COUNT);
        out.progress.completedRuns = clampInt(p.progress.completedRuns, 0, 0, MAX_COUNT);
      }
      if (p.quests && typeof p.quests === "object") {
        out.quests.dashStart = clampInt(p.quests.dashStart, 0, 0, MAX_COUNT);
        out.quests.dashTarget = clampInt(p.quests.dashTarget, 60, 1, MAX_COUNT);
        out.quests.killStart = clampInt(p.quests.killStart, 0, 0, MAX_COUNT);
        out.quests.killTarget = clampInt(p.quests.killTarget, 60, 1, MAX_COUNT);
        out.quests.levelTarget = clampInt(p.quests.levelTarget, nextLevelTarget(out.bestWave), 1, MAX_WAVE);
        out.quests.runsStart = clampInt(p.quests.runsStart, out.progress.completedRuns, 0, MAX_COUNT);
        out.quests.runsTarget = clampInt(p.quests.runsTarget, 3, 1, MAX_COUNT);
        out.quests.bossStart = clampInt(p.quests.bossStart, out.progress.bosses, 0, MAX_COUNT);
        out.quests.bossTarget = clampInt(p.quests.bossTarget, 1, 1, MAX_COUNT);
        out.quests.scoreTarget = clampInt(p.quests.scoreTarget, out.best + 1500, 1, MAX_SCORE);
        out.quests.adNextAt = clampNum(p.quests.adNextAt, 0, 0, 1e15);
        out.quests.adCount = clampInt(p.quests.adCount, 0, 0, MAX_COUNT);
        out.quests.adDay = typeof p.quests.adDay === "string" ? p.quests.adDay : "";
      } else {
        /* Old saves get a level goal just beyond their current best. */
        out.quests.levelTarget = nextLevelTarget(out.bestWave);
        out.quests.scoreTarget = out.best + 1500;
      }
      if (p.cosmetics && typeof p.cosmetics === "object") {
        const c = p.cosmetics;
        if (Array.isArray(c.skins)) out.cosmetics.skins = c.skins.slice(0, 40);
        if (Array.isArray(c.maps)) out.cosmetics.maps = c.maps.slice(0, 20);
        if (Array.isArray(c.starts)) out.cosmetics.starts = c.starts.slice(0, 10);
        if (Array.isArray(c.perks)) out.cosmetics.perks = c.perks.slice(0, 30);
        if (typeof c.skin === "string") out.cosmetics.skin = c.skin;
        if (typeof c.map === "string") out.cosmetics.map = c.map;
        out.cosmetics.start = num(c.start, 0);
      }
      if (p.settings && typeof p.settings === "object") {
        const s = p.settings;
        if (s.lang === "ru" || s.lang === "en") out.settings.lang = s.lang;
        if (typeof s.sfx === "number") out.settings.sfx = Math.max(0, Math.min(100, s.sfx));
        if (typeof s.music === "number") out.settings.music = Math.max(0, Math.min(100, s.music));
        if (typeof s.shake === "boolean") out.settings.shake = s.shake;
        if (typeof s.muted === "boolean") out.settings.muted = s.muted;
      }
    }
  }
  return out;
}

function loadProfile() {
  try {
    return parseProfile(localStorage.getItem(KEY));
  } catch (e) {
    return clone(DEFAULTS);
  }
}

function saveProfile(p) {
  let raw = null;
  try {
    raw = JSON.stringify(p);
  } catch (e) {
    return false;
  }
  let localOk = true;
  try {
    localStorage.setItem(KEY, raw);
  } catch (e) {
    /* Private mode or a full quota must not stop the portal cloud copy. */
    localOk = false;
  }
  if (saveSink && raw) {
    try { saveSink(raw); } catch (e) { /* the portal copy is best effort */ }
  }
  return localOk;
}

function clearProfile() {
  try {
    localStorage.removeItem(KEY);
  } catch (e) {
    /* ignore */
  }
}


exports["SAVE_KEY"] = SAVE_KEY;
exports["DEFAULTS"] = DEFAULTS;
exports["setSaveSink"] = setSaveSink;
exports["rawSave"] = rawSave;
exports["parseProfile"] = parseProfile;
exports["loadProfile"] = loadProfile;
exports["saveProfile"] = saveProfile;
exports["clearProfile"] = clearProfile;
  });

  /* ---- shop.js ---- */
  __define("shop.js", function (exports, require) {
const { PLAYER_SKINS, MAP_SKINS, START_LEVELS, PERKS, perkById } = require("cosmetics.js");
const { ensureQuests } = require("quests.js");

const CATALOGS = {
  skins: PLAYER_SKINS,
  maps: MAP_SKINS,
  starts: START_LEVELS,
  perks: PERKS
};

function addUnique(list, id) {
  if (!list.includes(id)) list.push(id);
}

/* Earlier builds sold starts on waves 5/10/15/20, i.e. directly on a boss.
   Those saves would now point at a level that is no longer in the catalog;
   move them to the matching pre-boss wave instead of silently losing the
   purchase. */
const START_LEVEL_MIGRATION = { 5: 4, 10: 9, 15: 14, 20: 19 };

function normalizeProfile(profile) {
  profile.diamonds = Math.max(0, Math.floor(Number(profile.diamonds) || 0));
  profile.progress = profile.progress && typeof profile.progress === "object" ? profile.progress : {};
  profile.progress.dashes = Math.max(0, Math.floor(Number(profile.progress.dashes) || 0));
  const c = profile.cosmetics && typeof profile.cosmetics === "object" ? profile.cosmetics : {};
  profile.cosmetics = c;

  c.skins = Array.isArray(c.skins) ? c.skins.filter(function (id) { return PLAYER_SKINS.some(function (s) { return s.id === id; }); }) : [];
  c.maps = Array.isArray(c.maps) ? c.maps.filter(function (id) { return MAP_SKINS.some(function (m) { return m.id === id; }); }) : [];
  c.starts = Array.isArray(c.starts) ? c.starts.map(function (n) {
    const value = Number(n);
    return START_LEVEL_MIGRATION[value] || value;
  }).filter(function (n) { return Number.isFinite(n); }) : [];
  c.start = START_LEVEL_MIGRATION[Number(c.start)] || Number(c.start) || 0;
  c.perks = Array.isArray(c.perks) ? c.perks.filter(function (id) { return !!perkById(id); }) : [];
  c.skins = Array.from(new Set(c.skins));
  c.maps = Array.from(new Set(c.maps));
  c.starts = Array.from(new Set(c.starts));
  c.perks = Array.from(new Set(c.perks));

  PLAYER_SKINS.forEach(function (s) { if (s.price === 0) addUnique(c.skins, s.id); });
  MAP_SKINS.forEach(function (m) { if (m.price === 0) addUnique(c.maps, m.id); });
  START_LEVELS.forEach(function (s) { if (s.price === 0) addUnique(c.starts, s.level); });

  c.skin = c.skins.includes(c.skin) ? c.skin : (c.skins[0] || "classic");
  c.map = c.maps.includes(c.map) ? c.map : (c.maps[0] || "meadow");
  c.start = c.starts.includes(Number(c.start)) ? Number(c.start) : 0;
  ensureQuests(profile);
  return profile;
}

function findItem(kind, id) {
  const list = CATALOGS[kind] || [];
  return list.find(function (it) { return String(it.id !== undefined ? it.id : it.level) === String(id); }) || null;
}

function ownsItem(profile, kind, id) {
  if (kind === "skins") return profile.cosmetics.skins.includes(id);
  if (kind === "maps") return profile.cosmetics.maps.includes(id);
  if (kind === "starts") return profile.cosmetics.starts.includes(Number(id));
  if (kind === "perks") return profile.cosmetics.perks.includes(id);
  return false;
}

function equippedItem(profile, kind) {
  if (kind === "skins") return profile.cosmetics.skin;
  if (kind === "maps") return profile.cosmetics.map;
  if (kind === "starts") return profile.cosmetics.start;
  return null;
}

function buyItem(profile, kind, id) {
  const item = findItem(kind, id);
  if (!item) return { ok: false, reason: "unknown" };
  const price = item.price;
  if (ownsItem(profile, kind, id)) return { ok: false, reason: "owned", price: price };
  if (profile.diamonds < price) return { ok: false, reason: "diamonds", price: price };
  profile.diamonds -= price;
  if (kind === "skins") addUnique(profile.cosmetics.skins, id);
  else if (kind === "maps") addUnique(profile.cosmetics.maps, id);
  else if (kind === "starts") addUnique(profile.cosmetics.starts, Number(id));
  else if (kind === "perks") addUnique(profile.cosmetics.perks, id);
  if (kind === "skins") profile.cosmetics.skin = id;
  if (kind === "maps") profile.cosmetics.map = id;
  if (kind === "starts") profile.cosmetics.start = Number(id);
  return { ok: true, price: price };
}

function equipItem(profile, kind, id) {
  if (!ownsItem(profile, kind, id)) return { ok: false, reason: "locked" };
  if (kind === "skins") profile.cosmetics.skin = id;
  else if (kind === "maps") profile.cosmetics.map = id;
  else if (kind === "starts") profile.cosmetics.start = Number(id);
  else return { ok: false, reason: "kind" };
  return { ok: true };
}


exports["normalizeProfile"] = normalizeProfile;
exports["ownsItem"] = ownsItem;
exports["equippedItem"] = equippedItem;
exports["buyItem"] = buyItem;
exports["equipItem"] = equipItem;
  });

  /* ---- ui.js ---- */
  __define("ui.js", function (exports, require) {
const { t, applyStatic, getLang, levelInfo } = require("i18n.js");
const { ICONS, upgradeCost } = require("upgrades.js");
const { fmt, fmtTime, clamp } = require("util.js");
const { saveProfile } = require("save.js");
const { questStates, questProgressText, adQuestState } = require("quests.js");
const { cg } = require("crazygames.js");
const { PLAYER_SKINS, MAP_SKINS, START_LEVELS, PERKS } = require("cosmetics.js");
const { ownsItem, equippedItem } = require("shop.js");

const $ = function (id) { return document.getElementById(id); };
/* No artificial input delay on the draft. CrazyGames explicitly asks that
   buttons not be delayed; the clear-delay before the screen opens is enough
   protection against a stray click from the previous level. */

function bossKey(type) {
  return "boss" + String(type || "warden").charAt(0).toUpperCase() + String(type || "warden").slice(1);
}

function shopFace() {
  return '<circle cx="27.2" cy="31.5" r="3.5" fill="#fff"/>' +
    '<circle cx="36.8" cy="31.5" r="3.5" fill="#fff"/>' +
    '<circle cx="27.9" cy="32.1" r="1.25" fill="#232f42"/>' +
    '<circle cx="36.1" cy="32.1" r="1.25" fill="#232f42"/>' +
    '<path d="M28.4 37.4 Q32 40.2 35.6 37.4" fill="none" stroke="#232f42" stroke-width="1.5" stroke-linecap="round"/>' +
    '<circle cx="23.2" cy="36.5" r="2" fill="#ff8fb1" opacity=".7"/>' +
    '<circle cx="40.8" cy="36.5" r="2" fill="#ff8fb1" opacity=".7"/>';
}

/* A four-point sparkle for the SVG skin previews. */
function shopStar(cx, cy, R) {
  const i = R * 0.3;
  return '<path d="M' + cx + ' ' + (cy - R) + ' L' + (cx + i) + ' ' + (cy - i) + ' L' + (cx + R) + ' ' + cy +
    ' L' + (cx + i) + ' ' + (cy + i) + ' L' + cx + ' ' + (cy + R) + ' L' + (cx - i) + ' ' + (cy + i) +
    ' L' + (cx - R) + ' ' + cy + ' L' + (cx - i) + ' ' + (cy - i) + ' Z" fill="#fff8d6"/>';
}

/* The card preview mirrors the in-game art: every pattern gets its own SVG,
   so locked skins no longer all look like the candy wrapper. */
function shopPatternPreview(it) {
  const accent = it.accent || "#ffd23f";
  const clip = "sclip-" + it.id;
  const body = function (inner) {
    return '<div class="skin-preview"><svg class="skin-art" viewBox="0 0 64 64" aria-hidden="true">' +
      '<defs><clipPath id="' + clip + '"><circle cx="32" cy="32" r="19"/></clipPath></defs>' +
      '<circle cx="32" cy="32" r="22" fill="' + (it.glow || it.feet) + '" opacity="' + (it.glow ? ".3" : ".22") + '"/>' +
      '<circle cx="32" cy="32" r="19" fill="' + it.body + '" stroke="#232f42" stroke-width="2.8"/>' +
      '<g clip-path="url(#' + clip + ')">' + inner + '</g>' +
      '<ellipse cx="24" cy="23" rx="6" ry="3.2" fill="#fff" opacity=".33" transform="rotate(-25 24 23)"/>' +
      shopFace() + '</svg></div>';
  };
  if (it.pattern === "stars") {
    return body('<circle cx="26" cy="28" r="11" fill="' + accent + '" opacity=".26"/>' +
      '<circle cx="40" cy="38" r="8" fill="' + accent + '" opacity=".2"/>' +
      shopStar(22, 22, 4.2) + shopStar(41, 24, 3.2) + shopStar(37, 43, 3.4));
  }
  if (it.pattern === "ice") {
    return body('<polygon points="32,13 47,22.5 47,41.5 32,51 17,41.5 17,22.5" fill="#fff" opacity=".42"/>' +
      '<path d="M32 15 V49 M17 23 L47 41 M47 23 L17 41" stroke="#fff" stroke-width="1.5" opacity=".85"/>' +
      '<path d="M19 38 L27 34 L31 40 L40 36" stroke="#54c4ec" stroke-width="1.5" fill="none"/>' +
      '<circle cx="32" cy="32" r="16.6" fill="none" stroke="#fff" stroke-width="2.2" opacity=".72"/>');
  }
  if (it.pattern === "lava") {
    return body('<polygon points="32,13 50,27 43,50 21,50 14,27" fill="#5a1006" opacity=".42"/>' +
      '<path d="M17 34 L26 30 L30 36 L39 30 L47 34" stroke="' + accent + '" stroke-width="2.2" fill="none" stroke-linecap="round"/>' +
      '<path d="M30 46 L32 38 L38 34" stroke="' + accent + '" stroke-width="1.7" fill="none" stroke-linecap="round"/>');
  }
  if (it.pattern === "band") {
    return body('<path d="M13 13 H51 V32 A19 19 0 0 0 13 32 Z" fill="#0a0e16" opacity=".34"/>' +
      '<g transform="rotate(-6 32 32)"><rect x="11" y="26.4" width="42" height="7.8" fill="' + (it.accent || "#ff5c6c") + '"/>' +
      '<rect x="11" y="27.3" width="42" height="1.6" fill="#fff" opacity=".42"/>' +
      '<rect x="11" y="32.8" width="42" height="1.4" fill="#000" opacity=".16"/></g>' +
      '<path d="M14 28 L6 33 L14 32 Z" fill="' + (it.accent || "#ff5c6c") + '"/>' +
      '<path d="M14 30.5 L6 38 L14 35 Z" fill="' + (it.accent || "#ff5c6c") + '"/>');
  }
  if (it.pattern === "wedge") {
    /* Beach ball: three panels around a small hub, matching the canvas art. */
    return body('<g fill="' + accent + '">' +
      '<path d="M32 32 L32 13 A19 19 0 0 1 48.45 22.5 Z"/>' +
      '<path d="M32 32 L48.45 41.5 A19 19 0 0 1 32 51 Z"/>' +
      '<path d="M32 32 L15.55 41.5 A19 19 0 0 1 15.55 22.5 Z"/>' +
      '</g><circle cx="32" cy="32" r="3" fill="#fff" opacity=".85"/>');
  }
  if (it.pattern === "pentas") {
    /* Football, same layout as the canvas: centre pentagon, five rim patches,
       seams between them. */
    const ink = it.accent || "#1f2836";
    let seams = "";
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i / 5) * Math.PI * 2;
      seams += '<path d="M' + (32 + Math.cos(a) * 6.1).toFixed(1) + ' ' + (32 + Math.sin(a) * 6.1).toFixed(1) +
        ' L' + (32 + Math.cos(a) * 18).toFixed(1) + ' ' + (32 + Math.sin(a) * 18).toFixed(1) +
        '" stroke="#232f42" stroke-width="1" opacity=".34"/>';
    }
    let patches = '<polygon points="' + (function () {
      const pts = [];
      for (let k = 0; k < 5; k++) {
        const b = -Math.PI / 2 + (k / 5) * Math.PI * 2;
        pts.push((32 + Math.cos(b) * 5.7).toFixed(1) + "," + (32 + Math.sin(b) * 5.7).toFixed(1));
      }
      return pts.join(" ");
    })() + '" fill="' + ink + '"/>';
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + Math.PI / 5 + (i / 5) * Math.PI * 2;
      const cx = 32 + Math.cos(a) * 14.8, cy = 32 + Math.sin(a) * 14.8;
      const pts = [];
      for (let k = 0; k < 5; k++) {
        const b = a - Math.PI / 2 + (k / 5) * Math.PI * 2;
        pts.push((cx + Math.cos(b) * 4.9).toFixed(1) + "," + (cy + Math.sin(b) * 4.9).toFixed(1));
      }
      patches += '<polygon points="' + pts.join(" ") + '" fill="' + ink + '"/>';
    }
    return body(seams + patches);
  }
  if (it.pattern === "shine") {
    return body('<circle cx="32" cy="32" r="14.4" fill="none" stroke="#fff" stroke-width="1.8" opacity=".5"/>' +
      '<ellipse cx="26" cy="24" rx="7.5" ry="2.6" fill="#fff" opacity=".62" transform="rotate(-25 26 24)"/>' +
      shopStar(25, 41, 3) + shopStar(41, 28, 3.6));
  }
  return body("");
}

function shopSkinPreview(it) {
  if (!it.pattern || it.pattern === "none") {
    return '<div class="skin-preview"><span class="skin-dot" style="background:' + it.body + ';box-shadow:0 0 0 4px ' + it.feet + '"><i></i><i></i></span></div>';
  }
  const bg = '<circle cx="32" cy="32" r="22" fill="' + it.feet + '" opacity=".22"/>';
  if (it.shape === "tennis") {
    return '<div class="skin-preview"><svg class="skin-art" viewBox="10 10 44 44" aria-hidden="true">' + bg +
      '<circle cx="32" cy="32" r="19" fill="' + it.body + '" stroke="#232f42" stroke-width="2.8"/>' +
      '<path d="M18 17.5 C27 24 27 40 18 46.5" fill="none" stroke="#f9ffe2" stroke-width="3.2" stroke-linecap="round"/>' +
      '<path d="M46 17.5 C37 24 37 40 46 46.5" fill="none" stroke="#f9ffe2" stroke-width="3.2" stroke-linecap="round"/>' +
      '<ellipse cx="24.5" cy="23" rx="6" ry="3.2" fill="#fff" opacity=".33" transform="rotate(-25 24.5 23)"/>' +
      shopFace() + '</svg></div>';
  }
  if (it.shape === "basketball") {
    return '<div class="skin-preview"><svg class="skin-art" viewBox="10 10 44 44" aria-hidden="true">' + bg +
      '<circle cx="32" cy="32" r="19" fill="' + it.body + '" stroke="#232f42" stroke-width="2.8"/>' +
      '<g fill="none" stroke="#3a2416" stroke-width="2" stroke-linecap="round" opacity=".9">' +
      '<path d="M32 13.4 C38 21.5 38 42.5 32 50.6"/>' +
      '<path d="M13.4 32 C21.5 25.5 42.5 25.5 50.6 32"/>' +
      '<path d="M19 18 C25.5 25 25.5 39 19 46"/>' +
      '<path d="M45 18 C38.5 25 38.5 39 45 46"/>' +
      '</g>' +
      '<ellipse cx="24" cy="22.5" rx="5.5" ry="3" fill="#fff" opacity=".24" transform="rotate(-25 24 22.5)"/>' +
      shopFace() + '</svg></div>';
  }
  if (it.pattern === "candy") {
    return '<div class="skin-preview"><svg class="skin-art" viewBox="0 0 64 64" aria-hidden="true">' +
    '<g transform="translate(32 32)" stroke="#232f42" stroke-width="2.4" stroke-linejoin="round">' +
    '<path d="M-15 -7 L-26 -14 L-23.5 -4 L-27.5 4 L-23.5 11 L-15 7 Z" fill="' + (it.wrap || "#ffc2da") + '"/>' +
    '<path d="M15 -7 L26 -14 L23.5 -4 L27.5 4 L23.5 11 L15 7 Z" fill="' + (it.wrap || "#ffc2da") + '"/>' +
    '<circle cx="0" cy="0" r="15.5" fill="' + it.body + '"/>' +
    '<path d="M-12 -6 C-4 -2 4 2 12 6" fill="none" stroke="#fff" stroke-width="2.6" opacity=".55" stroke-linecap="round"/>' +
    '<path d="M-26 -13 L-23.5 -4 M-27 4 L-23.5 11" fill="none" stroke="' + (it.wrapAccent || "#d94b8a") + '" stroke-width="1.2" opacity=".7"/>' +
    '<path d="M26 -13 L23.5 -4 M27 4 L23.5 11" fill="none" stroke="' + (it.wrapAccent || "#d94b8a") + '" stroke-width="1.2" opacity=".7"/>' +
    '</g>' + shopFace() + '</svg></div>';
  }
  return shopPatternPreview(it);
}

class UI {
  constructor(game) {
    this.game = game;
    this.current = null;
    this.draftOpts = [];
    this.draftLocked = false;
    this.draftLockTimer = 0;
    this.draftScreen = $("scr-draft");
    this.cardsEl = $("cards");
    this.bannerEl = $("banner");
    this.bannerMain = $("banner-main");
    this.bannerSub = $("banner-sub");
    this.bannerTimer = null;
    this.hudCache = {};
    this.livesCount = -1;
    this.chargesCount = -1;
    this.coachStep = 3;
    this.coachT = 0;
    this.coachAnchor = null;
    this.coachCache = "";
    this.resetArmed = false;
    this.resetTimer = 0;
    this.shopTab = "skins";
    this.profile = null;
    this.shopMsgTimer = 0;
    this.questToastTimer = 0;
    this.adBusy = false;
    this.adTimer = 0;
    this.lastScorePulse = 0;
    /* Hybrid laptops have a touchscreen but a mouse: show keyboard hints
       until the player actually touches the canvas. */
    this.touch = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches)
      || (navigator.maxTouchPoints > 0 && window.matchMedia && window.matchMedia("(hover: none)").matches);
    this.reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    this.refs = {
      hud: $("hud"),
      lives: $("lives"),
      charges: $("charges"),
      score: $("score"),
      coins: $("coins"),
      best: $("best"),
      goalLabel: document.querySelector(".goal-label"),
      goalNum: $("goal-num"),
      goalFill: $("goal-fill"),
      goalSub: $("goal-sub"),
      goalLevel: $("goal-level"),
      goalNote: $("goal-note"),
      combo: $("combo"),
      comboX: $("combo-x"),
      comboFill: $("combo-fill"),
      chainNum: $("chain-num"),
      boss: $("boss"),
      bossName: $("boss-name"),
      bossHp: $("boss-hp"),
      bossFill: $("boss-fill"),
      shieldCard: $("shield-card"),
      shieldNum: $("shield-num"),
      shieldShop: $("shield-shop"),
      mute: $("btn-mute"),
      pause: $("btn-pause"),
      coach: $("coach"),
      coachKey: $("coach-key"),
      coachTitle: $("coach-title"),
      coachSub: $("coach-sub"),
      coachSkip: $("coach-skip"),
      screens: Array.prototype.slice.call(document.querySelectorAll(".screen")),
      tBest: $("t-best"),
      tWave: $("t-wave"),
      tKills: $("t-kills"),
      questBtn: $("btn-quests"),
      questLabel: $("quest-strip-label"),
      questFill: $("quest-strip-fill"),
      questCount: $("quest-strip-count"),
      questIcon: $("quest-strip-icon"),
      questsDiamonds: $("quests-diamonds"),
      questList: $("quest-list"),
      questToast: $("quest-toast"),
      shopDiamonds: $("shop-diamonds"),
      shopTabs: $("shop-tabs"),
      shopGrid: $("shop-grid"),
      shopScroll: $("shop-scroll"),
      shopMsg: $("shop-msg"),
      overScore: $("over-score"),
      overRecord: $("over-record"),
      overStats: $("over-stats"),
      overTag: $("over-tag"),
      overNote: $("over-note"),
      reviveAd: $("btn-revive-ad"),
      reviveGem: $("btn-revive-gem"),
      reviveGemLabel: $("revive-gem-label"),
      pauseStats: $("pause-stats"),
      draftWave: $("draft-wave"),
      draftCoins: $("draft-coins"),
      draftMsg: $("draft-msg"),
      langBtn: $("btn-lang")
    };
    this.bind();
    this.syncSettings();
  }

  bind() {
    const click = (id, fn) => {
      const el = $(id);
      if (el) el.addEventListener("click", (e) => { e.preventDefault(); fn(e); });
    };
    click("btn-play", () => this.game.startRun());
    click("btn-continue", () => this.game.resumeFromMenu());
    click("btn-newrun", () => this.game.startRun());
    click("btn-help", () => this.game.openHelp());
    click("btn-quests", () => this.game.openQuests("title"));
    click("btn-shop", () => this.game.openShop("title"));
    click("btn-quests-shop", () => this.game.openShop("quests"));
    click("btn-settings", () => this.game.openSettings("title"));
    click("btn-lang", () => this.game.toggleLang());
    click("btn-retry", () => this.game.startRun());
    click("btn-revive-ad", () => this.game.reviveWithAd());
    click("btn-revive-gem", () => this.game.reviveWithGems());
    click("btn-menu", () => this.game.toTitle());
    click("btn-mute", () => this.game.toggleMute());
    if (this.refs.coachSkip) {
      this.refs.coachSkip.addEventListener("click", (e) => {
        e.preventDefault();
        this.game.profile.seenTutorial = true;
        saveProfile(this.game.profile);
        this.coachStep = 3;
        this.hideCoach();
        this.game.sfx("ui");
      });
    }
    click("btn-pause", () => {
      if (this.game.state === "run") this.game.pause();
      else if (this.game.state === "paused") this.game.resume();
    });
    click("btn-reset", () => {
      const b = $("btn-reset");
      if (!b) return;
      if (!this.resetArmed) {
        this.resetArmed = true;
        this.resetArmedAt = Date.now();
        b.textContent = t("resetSure");
        clearTimeout(this.resetTimer);
        this.resetTimer = setTimeout(() => {
          this.resetArmed = false;
          b.textContent = t("resetData");
        }, 2600);
        return;
      }
      /* A quick double tap must not wipe a save: the confirming press has to
         be a separate, deliberate one. */
      if (Date.now() - (this.resetArmedAt || 0) < 400) return;
      this.resetArmed = false;
      clearTimeout(this.resetTimer);
      this.game.resetData();
      b.textContent = t("resetConfirm");
      this.resetTimer = setTimeout(() => { b.textContent = t("resetData"); }, 1400);
    });
    const acts = {
      resume: () => this.game.resume(),
      restart: () => this.game.startRun(),
      quit: () => this.game.quitToMenu(),
      settings: () => this.game.openSettings("paused")
    };
    const actEls = document.querySelectorAll("[data-act]");
    for (let i = 0; i < actEls.length; i++) {
      const a = actEls[i].getAttribute("data-act");
      if (!acts[a]) continue;
      actEls[i].addEventListener("click", (e) => { e.preventDefault(); acts[a](); });
    }
    const closes = document.querySelectorAll("[data-close]");
    for (let i = 0; i < closes.length; i++) {
      closes[i].addEventListener("click", (e) => {
        e.preventDefault();
        this.game.sfx("ui");
        const what = closes[i].getAttribute("data-close");
        if (what === "help") this.game.closeHelp();
        else if (what === "settings") this.game.closeSettings();
        else if (what === "quests") this.game.closeQuests();
        else if (what === "shop") this.game.closeShop();
      });
    }
    if (this.refs.questList) {
      this.refs.questList.addEventListener("click", (e) => {
        if (!e.target.closest) return;
        const adBtn = e.target.closest("[data-ad]");
        if (adBtn) {
          if (adBtn.disabled) return;
          e.preventDefault();
          this.game.watchAdQuest();
          return;
        }
        const b = e.target.closest("[data-claim]");
        if (!b || b.disabled) return;
        e.preventDefault();
        this.game.claimQuest(b.getAttribute("data-claim"));
      });
    }
    if (this.refs.shopTabs) {
      this.refs.shopTabs.addEventListener("click", (e) => {
        const b = e.target.closest ? e.target.closest("[data-tab]") : null;
        if (!b) return;
        e.preventDefault();
        this.shopTab = b.getAttribute("data-tab");
        if (this.profile) this.renderShop(this.profile);
        this.resetShopScroll();
        this.shopMessage("");
        this.game.sfx("ui");
      });
    }
    if (this.refs.shopGrid) {
      this.refs.shopGrid.addEventListener("click", (e) => {
        const b = e.target.closest ? e.target.closest("[data-shop-id]") : null;
        if (!b || b.disabled) return;
        e.preventDefault();
        const kind = b.getAttribute("data-shop-kind");
        const id = b.getAttribute("data-shop-id");
        if (b.getAttribute("data-action") === "equip") this.game.equipShopItem(kind, id);
        else this.game.buyShopItem(kind, id);
      });
    }
    /* A fresh shop ignores inputs for 1.5s. Capture phase blocks every
       action in it (cards, shield, skip) while still allowing scrolling. */
    if (this.draftScreen) {
      this.draftScreen.addEventListener("click", (e) => {
        if (this.current === "draft" && this.draftLocked) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      }, true);
    }
    this.cardsEl.addEventListener("click", (e) => {
      const card = e.target.closest ? e.target.closest(".card") : null;
      if (!card) return;
      this.pick(Number(card.getAttribute("data-idx")));
    });
    this.cardsEl.addEventListener("mouseover", (e) => {
      const card = e.target.closest ? e.target.closest(".card") : null;
      if (!card || card === this.hoverCard) return;
      this.hoverCard = card;
      if (this.game.sfx) this.game.sfx("ui");
    });
    click("btn-skip-draft", () => this.skip());
    if (this.refs.shieldShop) {
      this.refs.shieldShop.addEventListener("click", (e) => {
        const b = e.target.closest ? e.target.closest("[data-shield-buy]") : null;
        if (!b || this.draftLocked) return;
        e.preventDefault();
        if (this.game.buyShield) this.game.buyShield();
      });
    }
    const seg = (id, key) => {
      const row = $(id);
      if (!row) return;
      row.addEventListener("click", (e) => {
        const b = e.target.closest ? e.target.closest("button") : null;
        if (!b) return;
        this.game.setSetting(key, b.getAttribute("data-v") === "1");
      });
    };
    seg("seg-shake", "shake");
    const langRow = $("seg-lang");
    if (langRow) {
      langRow.addEventListener("click", (e) => {
        const b = e.target.closest ? e.target.closest("button") : null;
        if (!b) return;
        this.game.setLang(b.getAttribute("data-lang"));
      });
    }
    const sfx = $("set-sfx");
    if (sfx) sfx.addEventListener("input", () => this.game.setSetting("sfx", Number(sfx.value)));
    const music = $("set-music");
    if (music) music.addEventListener("input", () => this.game.setSetting("music", Number(music.value)));
  }

  disarmReset() {
    if (!this.resetArmed) return;
    this.resetArmed = false;
    this.resetArmedAt = 0;
    clearTimeout(this.resetTimer);
    const b = $("btn-reset");
    if (b) b.textContent = t("resetData");
  }

  show(name) {
    this.current = name;
    /* Leaving the settings screen disarms a half-pressed reset, so it can
       never be completed later by a single stray tap. */
    if (name !== "settings") this.disarmReset();
    if (name !== "quests") clearInterval(this.adTimer);
    document.body.classList.toggle("playing", name === null);
    for (let i = 0; i < this.refs.screens.length; i++) {
      const s = this.refs.screens[i];
      const on = s.getAttribute("data-screen") === name;
      s.classList.toggle("on", on);
      s.setAttribute("aria-hidden", on ? "false" : "true");
      try { s.inert = !on; } catch (e) { /* older browser */ }
      if (!on && s.contains(document.activeElement)) document.activeElement.blur();
    }
    const hudOn = name === null;
    if (this.refs.hud) {
      this.refs.hud.classList.toggle("on", hudOn);
      this.refs.hud.setAttribute("aria-hidden", hudOn ? "false" : "true");
      try { this.refs.hud.inert = !hudOn; } catch (e) { /* older browser */ }
    }
    if (!hudOn && this.refs.hud && this.refs.hud.contains(document.activeElement)) document.activeElement.blur();
    if (name !== "run") this.hideCoach();
    if (name !== null) this.hideBanner();
    if (name === "settings") this.syncSettings();
    if (name === "pause") this.renderPause();
    if (name !== "draft") {
      this.draftLocked = false;
      if (this.draftLockTimer) {
        clearTimeout(this.draftLockTimer);
        this.draftLockTimer = 0;
      }
    }
  }

  hide() { clearInterval(this.adTimer); this.show(null); }

  applyStaticAll() {
    applyStatic();
    this.updateMuteButton();
    this.refreshLangButtons();
  }

  refreshLangButtons() {
    if (this.refs.langBtn) this.refs.langBtn.textContent = getLang() === "en" ? "RU" : "EN";
    const row = $("seg-lang");
    if (!row) return;
    const btns = row.querySelectorAll("button");
    for (let i = 0; i < btns.length; i++) btns[i].classList.toggle("on", btns[i].getAttribute("data-lang") === getLang());
  }

  updateMuteButton() {
    if (!this.refs.mute) return;
    const m = this.game.isMuted ? this.game.isMuted() : this.game.profile.settings.muted;
    this.refs.mute.classList.toggle("muted", m);
    this.refs.mute.setAttribute("aria-pressed", m ? "true" : "false");
    if (this.refs.pause) {
      this.refs.pause.title = t("pause");
      this.refs.pause.setAttribute("aria-label", t("pause"));
    }
    this.refs.mute.title = m ? t("unmute") : t("mute");
    this.refs.mute.setAttribute("aria-label", m ? t("unmute") : t("mute"));
  }

  syncSettings() {
    const s = this.game.profile.settings;
    const sfx = $("set-sfx");
    if (sfx) sfx.value = s.sfx;
    const music = $("set-music");
    if (music) music.value = s.music;
    const setSeg = (id, val) => {
      const row = $(id);
      if (!row) return;
      const btns = row.querySelectorAll("button");
      for (let i = 0; i < btns.length; i++) btns[i].classList.toggle("on", btns[i].getAttribute("data-v") === (val ? "1" : "0"));
    };
    setSeg("seg-shake", s.shake);
    this.refreshLangButtons();
    this.updateMuteButton();
  }

  banner(kind, data) {
    const d = data || {};
    let main = "";
    let sub = "";
    if (kind === "wave") {
      main = t("waveIncoming", { n: d.n });
      sub = t("waveIncomingSub");
    } else if (kind === "boss") {
      main = t("bossIncoming", { name: t(bossKey(d.name)) });
      sub = t("bossIncomingSub");
    } else if (kind === "second") {
      main = t("secondChance");
      sub = t("secondChanceSub");
    } else if (kind === "clear") {
      main = t("waveClearToast", { n: d.n });
      sub = d.bonus ? t("speedBonus", { n: d.bonus }) : "";
    } else if (kind === "gold") {
      main = t("goldRush");
      sub = t("goldRushSub");
    } else if (kind === "enrage") {
      main = t("enraged");
      sub = t("enragedSub");
    } else {
      main = d.main || "";
      sub = d.sub || "";
    }
    this.bannerMain.textContent = main;
    this.bannerSub.textContent = sub;
    this.bannerEl.classList.add("on");
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => { this.bannerEl.classList.remove("on"); }, 1500);
  }

  secondChance() {
    const lives = this.refs.lives;
    if (!lives) return;
    /* Make sure the HUD exists before measuring the target heart: a lethal
       hit can land before the first HUD refresh on a slow device. */
    if (this.game.world) this.updateHud(this.game.world, this.game.profile);
    const hearts = lives.children;
    if (!hearts.length) return;
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (this.secondFx) { this.secondFx.remove(); this.secondFx = null; }
    const cine = document.createElement("div");
    cine.className = "second-cine" + (reduced ? " reduced" : "");
    cine.setAttribute("aria-live", "assertive");
    cine.innerHTML = '<div class="second-glow"></div><div class="second-heart-big">\u2665</div><div class="second-copy"><b></b><span></span></div>';
    cine.querySelector("b").textContent = t("secondChance");
    cine.querySelector("span").textContent = t("secondChanceSub");
    document.body.appendChild(cine);
    this.secondFx = cine;
    void cine.offsetWidth;
    cine.classList.add("on");
    setTimeout(function () { if (cine.parentNode) cine.classList.add("fly-away"); }, reduced ? 380 : 820);
    setTimeout(function () { cine.remove(); }, reduced ? 1000 : 1550);
    const w = this.game.world;
    const hp = w && w.player ? w.player.hp : 1;
    const idx = Math.max(0, Math.min(hearts.length - 1, Math.round(hp) - 1));
    const target = hearts[idx];
    const el = document.createElement("div");
    el.className = "fly-heart";
    el.textContent = "\u2665";
    document.body.appendChild(el);
    void el.offsetWidth;
    el.classList.add("on");
    setTimeout(function () {
      const r = target.getBoundingClientRect();
      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;
      el.style.setProperty("--tx", (r.left + r.width / 2 - cx) + "px");
      el.style.setProperty("--ty", (r.top + r.height / 2 - cy) + "px");
      el.classList.remove("on");
      el.classList.add("land");
      target.classList.add("pop");
    }, reduced ? 320 : 760);
    const self = this;
    setTimeout(function () {
      el.remove();
      target.classList.remove("pop");
      if (self.secondFx === cine) self.secondFx = null;
    }, reduced ? 900 : 1500);
  }

  setCoach(title, sub, key) {
    const sig = title + "|" + sub + "|" + key;
    if (this.coachCache !== sig) {
      this.coachCache = sig;
      this.refs.coachTitle.textContent = title;
      this.refs.coachSub.textContent = sub;
      this.refs.coachKey.textContent = key;
    }
    this.refs.coach.classList.add("on");
  }

  hideBanner() {
    if (this.bannerTimer) { clearTimeout(this.bannerTimer); this.bannerTimer = null; }
    this.bannerEl.classList.remove("on");
  }

  hideCoach() {
    if (this.refs.coach) this.refs.coach.classList.remove("on");
  }

  updateCoach(world) {
    if (!this.refs.coach) return;
    const prof = this.game.profile;
    if (this.game.bot || prof.seenTutorial || this.current !== null || world.state !== "run") {
      this.hideCoach();
      return;
    }
    if (this.coachStep === 0) this.coachStep = 1;
    if (this.coachStep === 1) {
      if (world.kills >= 1) { this.coachStep = 2; this.coachT = world.runTime; }
      this.setCoach(t("coachDash"), t(this.touch ? "coachDashSubTouch" : "coachDashSub"), this.touch ? "TAP" : t("mouse"));
      return;
    }
    if (this.coachStep === 2) {
      if (world.pops >= world.quota || world.runTime - this.coachT > 14) {
        this.coachStep = 3;
        prof.seenTutorial = true;
        saveProfile(prof);
        this.hideCoach();
        return;
      }
      this.setCoach(t("coachGoal", { n: world.quota }), t("coachGoalSub"), String(world.quota));
      return;
    }
    this.hideCoach();
  }

  updateHud(world, profile) {
    const p = world.player;
    if (this.touch && world.runTime > 5 && !document.body.classList.contains("touch-played")) {
      document.body.classList.add("touch-played");
    }
    if (this.livesCount !== p.maxHp) {
      this.refs.lives.innerHTML = "";
      for (let i = 0; i < p.maxHp; i++) {
        const d = document.createElement("i");
        d.textContent = "\u2665";
        this.refs.lives.appendChild(d);
      }
      this.livesCount = p.maxHp;
      this.hudCache.hp = -1;
    }
    if (this.hudCache.hp !== p.hp) {
      const hearts = this.refs.lives.children;
      for (let i = 0; i < hearts.length; i++) {
        const full = p.hp >= i + 1;
        const half = !full && p.hp >= i + 0.5;
        hearts[i].classList.toggle("off", !full && !half);
        hearts[i].classList.toggle("half", half);
      }
      this.hudCache.hp = p.hp;
    }
    const maxC = world.stats.maxCharges;
    if (this.chargesCount !== maxC) {
      const old = this.refs.charges.querySelectorAll(".pip");
      for (let i = 0; i < old.length; i++) old[i].remove();
      for (let i = 0; i < maxC; i++) {
        const c = document.createElement("i");
        c.className = "pip";
        const f = document.createElement("b");
        c.appendChild(f);
        this.refs.charges.appendChild(c);
      }
      this.chargesCount = maxC;
      this.hudCache.charges = -1;
    }
    const charges = p.charges;
    const frac = Math.round(p.chargeFrac * 20) / 20;
    if (this.hudCache.charges !== charges || this.hudCache.frac !== frac) {
      const els = this.refs.charges.querySelectorAll(".pip");
      for (let i = 0; i < els.length; i++) {
        const full = i < charges;
        els[i].classList.toggle("full", full);
        let w = 0;
        if (full) w = 100;
        else if (i === charges) w = frac * 100;
        els[i].firstChild.style.width = w + "%";
      }
      this.hudCache.charges = charges;
      this.hudCache.frac = frac;
    }

    const shieldOn = world.stats.shieldMax > 0;
    if (this.hudCache.shieldOn !== shieldOn) {
      this.refs.shieldCard.classList.toggle("hidden", !shieldOn);
      this.hudCache.shieldOn = shieldOn;
    }
    if (shieldOn) {
      const smax = world.stats.shieldMax;
      const scur = Math.max(0, Math.min(smax, Math.round(p.shield)));
      const skey = smax + ":" + scur + ":" + (p.shieldFlash > 0 ? 1 : 0);
      if (this.hudCache.shield !== skey) {
        this.refs.shieldNum.textContent = scur + "/" + smax;
        this.refs.shieldCard.classList.toggle("empty", scur <= 0);
        this.refs.shieldCard.classList.toggle("full", scur >= smax);
        this.refs.shieldCard.classList.toggle("flash", p.shieldFlash > 0);
        this.hudCache.shield = skey;
      }
    }

    const score = Math.round(world.score);
    if (this.hudCache.score !== score) {
      const el = this.refs.score;
      el.textContent = fmt(score);
      const now = performance.now();
      if (this.hudCache.score !== undefined && !this.reduceMotion && el.animate && now - this.lastScorePulse > 90) {
        this.lastScorePulse = now;
        el.animate(
          [{ transform: "scale(1)" }, { transform: "scale(1.12)" }, { transform: "scale(1)" }],
          { duration: 180, easing: "cubic-bezier(.2,.9,.2,1)" }
        );
      }
      this.hudCache.score = score;
    }
    if (this.hudCache.coins !== world.coins) {
      this.refs.coins.textContent = fmt(world.coins);
      this.hudCache.coins = world.coins;
    }
    if (this.hudCache.best !== profile.best) {
      this.refs.best.textContent = t("best") + " " + fmt(profile.best);
      this.hudCache.best = profile.best;
    }

    const bossWave = !!world.bossWave;
    const secs = Math.max(0, Math.ceil(world.rushT));
    const goalKey = world.wave + ":" + world.pops + ":" + world.quota + ":" + (bossWave ? 1 : 0) + ":" + secs + ":" + (world.enraged ? 1 : 0) + ":" + (world.goldRush ? 1 : 0);
    if (this.hudCache.goal !== goalKey) {
      if (this.refs.goalLabel) this.refs.goalLabel.textContent = bossWave ? t("boss") : t("goal");
      this.refs.goalNum.textContent = bossWave ? String(world.wave).padStart(2, "0") : world.pops + " / " + world.quota;
      if (this.refs.goalLevel) this.refs.goalLevel.textContent = t("level") + " " + world.wave;
      let note = "";
      if (!bossWave) {
        note = world.enraged ? t("enragedShort") : t("bonus") + " 0:" + String(secs).padStart(2, "0");
      }
      if (this.refs.goalNote) this.refs.goalNote.textContent = note;
      this.refs.goalSub.classList.toggle("danger", !!world.enraged);
      this.hudCache.goal = goalKey;
    }
    const pct = bossWave ? 100 : clamp((world.pops / Math.max(1, world.quota)) * 100, 0, 100);
    const pctR = Math.round(pct);
    if (this.hudCache.fill !== pctR) {
      this.refs.goalFill.style.width = pctR + "%";
      this.refs.goalFill.classList.toggle("done", pctR >= 100);
      this.hudCache.fill = pctR;
    }

    const mult = world.chainMult();
    const showCombo = world.chain >= 2;
    if (this.hudCache.combo !== showCombo) {
      this.refs.combo.classList.toggle("on", showCombo);
      this.hudCache.combo = showCombo;
    }
    if (showCombo) {
      const mx = "x" + mult.toFixed(1);
      if (this.hudCache.mult !== mx) {
        this.refs.comboX.textContent = mx;
        this.hudCache.mult = mx;
      }
      const cw = Math.round(clamp(world.chainTimer / world.stats.chainWindow, 0, 1) * 100);
      if (this.hudCache.cbar !== cw) {
        this.refs.comboFill.style.width = cw + "%";
        this.hudCache.cbar = cw;
      }
      if (this.hudCache.chain !== world.chain) {
        this.refs.chainNum.textContent = String(world.chain);
        this.hudCache.chain = world.chain;
      }
    }

    const boss = world.boss;
    if (boss) {
      this.refs.boss.classList.remove("hidden");
      if (this.hudCache.boss !== boss.type) {
        this.refs.bossName.textContent = t(bossKey(boss.type));
        this.hudCache.boss = boss.type;
      }
      const hp = Math.max(0, Math.round((boss.hp / boss.maxHp) * 100));
      if (this.hudCache.bosshp !== hp) {
        this.refs.bossFill.style.width = hp + "%";
        this.refs.bossHp.textContent = hp + "%";
        this.hudCache.bosshp = hp;
      }
    } else if (this.hudCache.boss !== null) {
      this.refs.boss.classList.add("hidden");
      this.hudCache.boss = null;
    }

    this.updateCoach(world);
  }

  resetHudCache() {
    this.hudCache = {};
    this.hudCache.coins = -1;
    this.livesCount = -1;
    this.chargesCount = -1;
    this.coachCache = "";
    this.coachAnchor = null;
    this.coachT = 0;
    this.coachStep = this.game.profile.seenTutorial ? 3 : 1;
    this.hideCoach();
  }

  startDraftLock() {
    this.draftLocked = false;
    if (this.draftLockTimer) {
      clearTimeout(this.draftLockTimer);
      this.draftLockTimer = 0;
    }
  }

  openDraft(options, wave) {
    this.draftOpts = options || [];
    /* A fresh set of cards: the next hover on any card should sound again. */
    this.hoverCard = null;
    const w = this.game.world;
    this.refs.draftWave.textContent = t("draftWave", { n: wave }) + (w.speedBonus ? "  +" + fmt(w.speedBonus) : "");
    if (this.refs.draftCoins) this.refs.draftCoins.textContent = fmt(w.coins);
    if (this.refs.draftMsg) {
      this.refs.draftMsg.textContent = "";
      this.refs.draftMsg.classList.remove("shake");
    }
    let html = "";
    for (let i = 0; i < this.draftOpts.length; i++) {
      const up = this.draftOpts[i];
      const lvl = w.levels[up.id] || 0;
      const isNew = lvl === 0;
      const cost = upgradeCost(w, up);
      const canBuy = w.coins >= cost;
      const icon = ICONS[up.icon] || ICONS.core;
      const tag = isNew ? t("newTag") : t("levelShort") + " " + (lvl + 1) + "/" + up.max;
      const gain = levelInfo(up.id)[lvl];
      html += '<button class="card' + (up.best ? " best" : "") + (canBuy ? "" : " cant") + '" data-idx="' + i + '">' +
        '<span class="ckey">' + (i + 1) + '</span>' +
        (up.best ? '<span class="cbest" title="' + t("bestTag") + '">★</span>' : '') +
        '<div class="ctop">' +
        '<span class="cicon" style="color:' + up.color + '">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + icon + '</svg></span>' +
        '<span class="cname">' + t("up_" + up.id + "_n") + '</span>' +
        '</div>' +
        '<div class="cdesc">' + t("up_" + up.id + "_d") +
        (gain ? '<span class="cgain">' + gain + '</span>' : '') + '</div>' +
        '<div class="cfoot"><span class="ctag ' + (isNew ? "new" : "") + '">' + tag + '</span>' +
        '<span class="cprice' + (canBuy ? "" : " cant") + '"><span class="pop-coin" aria-hidden="true"></span><b>' + fmt(cost) + '</b></span></div>' +
        '</button>';
    }
    this.cardsEl.innerHTML = html;
    this.renderShieldShop();
    this.hideBanner();
    this.hideCoach();
    this.startDraftLock();
    this.show("draft");
  }

  renderShieldShop() {
    const el = this.refs.shieldShop;
    const w = this.game.world;
    if (!el || !w) return;
    const unlocked = w.wave >= 10;
    if (!unlocked) {
      el.innerHTML = '<div class="shield-shop locked" aria-disabled="true">' +
        '<span class="ss-icon">?</span>' +
        '<span class="ss-copy"><b>???</b><span>' + t("shieldLocked") + '</span></span></div>';
      return;
    }
    const lvl = w.levels.shield || 0;
    const cost = w.shieldCost();
    const maxed = cost === 0;
    const can = !maxed && w.coins >= cost;
    const shownLvl = maxed ? lvl : lvl + 1;
    const desc = maxed ? t("shieldMax") : t("shieldDesc");
    el.innerHTML = '<button class="shield-shop live' + (w.wave === 10 ? " unlock" : "") + (can ? "" : " cant") + '" data-shield-buy="' + (maxed ? "0" : "1") + '"' + (maxed ? " disabled" : "") + '>' +
      '<span class="ss-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v6c0 4.6-3.4 7.8-7 9-3.6-1.2-7-4.4-7-9V6z"/><path d="M9 12l2.2 2.2L15.6 10"/></svg></span>' +
      '<span class="ss-copy"><b>' + t("shieldLabel") + (w.wave === 10 ? ' <i class="ss-new">' + t("shieldOpen") + '</i>' : '') + '</b><span>' + desc + '</span></span>' +
      '<span class="ss-pips">' + t("shieldLvl", { n: shownLvl }) + '</span>' +
      '<span class="ss-price">' + (maxed ? '<b>' + t("maxed") + '</b>' : '<span class="pop-coin" aria-hidden="true"></span><b>' + fmt(cost) + '</b>') + '</span>' +
      '</button>';
  }

  pick(idx) {
    if (this.current !== "draft" || this.draftLocked) return false;
    const up = this.draftOpts[idx];
    if (!up) return false;
    this.draftLocked = true;
    const card = this.cardsEl.children[idx];
    if (card) card.classList.add("picked");
    const ok = this.game.pickUpgrade(up.id, idx);
    if (!ok) {
      this.draftLocked = false;
      if (card) card.classList.remove("picked");
    }
    return ok;
  }

  skip() {
    if (this.current !== "draft" || this.draftLocked) return false;
    this.draftLocked = true;
    const ok = this.game.skipDraft();
    if (!ok) this.draftLocked = false;
    return ok;
  }

  draftError(reason) {
    const el = this.refs.draftMsg;
    if (!el) return;
    el.textContent = reason === "maxed" ? t("maxed") : t("draftPoor");
    el.classList.remove("shake");
    void el.offsetWidth;
    el.classList.add("shake");
  }

  renderPause() {
    const w = this.game.world;
    this.refs.pauseStats.innerHTML =
      '<div><span>' + t("score") + '</span><b>' + fmt(w.score) + '</b></div>' +
      '<div><span>' + t("waveShort") + '</span><b>' + w.wave + '</b></div>' +
      '<div><span>' + t("kills") + '</span><b>' + fmt(w.kills) + '</b></div>';
  }

  setReviveOptions(adOn, gemOn) {
    if (this.refs.reviveAd) this.refs.reviveAd.classList.toggle("hidden", !adOn);
    if (this.refs.reviveGem) this.refs.reviveGem.classList.toggle("hidden", !gemOn);
    /* CrazyGames requires the continue-without-ad choice to match the ad
       choice in size, font and colour. This class keeps all three over
       actions identical only while a revive is actually offered. */
    const wrap = this.refs.reviveAd && this.refs.reviveAd.closest(".over-wrap");
    if (wrap) wrap.classList.toggle("has-revive", !!(adOn || gemOn));
    if (this.refs.reviveGemLabel) {
      this.refs.reviveGemLabel.textContent = t("reviveGem", { n: 5 });
    }
  }

  showOverNote(text) {
    if (!this.refs.overNote) return;
    this.refs.overNote.textContent = text || "";
    this.refs.overNote.classList.toggle("hidden", !text);
  }

  showGameOver(stats, profile, record) {
    this.hideCoach();
    this.showOverNote("");
    this.refs.overTag.textContent = t("runEnded");
    this.refs.overScore.textContent = fmt(stats.score);
    this.refs.overRecord.classList.toggle("on", !!record);
    this.refs.overStats.innerHTML =
      '<div><span>' + t("waveShort") + '</span><b>' + stats.wave + '</b></div>' +
      '<div><span>' + t("kills") + '</span><b>' + fmt(stats.kills) + '</b></div>' +
      '<div><span>' + t("bestChain") + '</span><b>' + fmt(stats.maxChain) + '</b></div>' +
      '<div><span>' + t("time") + '</span><b>' + fmtTime(stats.time) + '</b></div>';
    const adOn = this.game.canPresentRevive();
    const gemOn = this.game.canOfferGemRevive();
    /* Record the presentation, not the click: the cooldown must also apply
       when the player simply chooses to play again. Suppress the automatic
       midgame ad on this over screen when any revive choice was offered. */
    if (adOn) this.game.reviveOfferAt = Date.now();
    this.game.reviveOffered = !!(adOn || gemOn);
    this.setReviveOptions(adOn, gemOn);
    this.updateTitle(profile);
    this.show("over");
  }

  updateQuestStrip(profile) {
    const refs = this.refs;
    const states = questStates(profile);
    const readyStates = states.filter(function (s) { return s.ready; });
    const ready = readyStates[0];
    const pick = ready || states.slice().sort(function (a, b) { return b.pct - a.pct; })[0];
    if (refs.questCount) refs.questCount.textContent = String(profile.diamonds || 0);
    if (!pick) return;
    if (refs.questFill) refs.questFill.style.width = Math.round(pick.pct * 100) + "%";
    if (refs.questLabel) {
      refs.questLabel.textContent = ready
        ? t(readyStates.length > 1 ? "questStripReadyMany" : "questStripReady")
        : t(pick.shortKey) + " · " + Math.min(pick.progress, pick.target) + "/" + pick.target;
    }
    if (refs.questIcon) refs.questIcon.textContent = ready ? "◆" : "◇";
    if (refs.questBtn) {
      refs.questBtn.classList.toggle("ready", !!ready);
      refs.questBtn.setAttribute("aria-label", ready
        ? t(readyStates.length > 1 ? "questStripReadyMany" : "questStripReady")
        : t("quests") + ": " + t(pick.nameKey, { n: pick.target }));
    }
  }

  renderQuests(profile) {
    this.profile = profile;
    const refs = this.refs;
    const states = questStates(profile);
    if (refs.questsDiamonds) refs.questsDiamonds.textContent = String(profile.diamonds || 0);
    if (refs.questList) {
      const glyph = { dash: "↯", kills: "✹", level: "▲", runs: "↻", boss: "✦", score: "★" };
      const ad = adQuestState(profile);
      const hasAd = cg.canRequestRevive();
      const adReady = ad.ready && hasAd && !this.adBusy;
      let adLabel = t("questAdWatch");
      if (this.adBusy) adLabel = t("questAdLoading");
      else if (!hasAd) adLabel = t("questAdNone");
      else if (ad.capped) adLabel = t("questAdCapped");
      else if (ad.cooldown > 0) adLabel = t("questAdWait");
      const adTimer = ad.capped ? t("questAdDone") : (ad.cooldown > 0 ? fmtTime(ad.cooldown) : t("questAdNow"));
      const adCard = '<article class="quest-item ad' + (adReady ? " ready" : "") + '">' +
          '<span class="quest-glyph q-ad" aria-hidden="true">▶</span>' +
          '<div class="quest-body">' +
            '<div class="quest-line"><b>' + t("questAdTitle") + '</b>' +
              '<span class="quest-reward"><span class="gem" aria-hidden="true"></span>+' + ad.reward + '</span></div>' +
            '<div class="quest-meta"><span>' + t("questAdNote", { used: ad.used, cap: ad.cap }) + '</span>' +
              '<span id="quest-ad-time">' + adTimer + '</span></div>' +
          '</div>' +
          '<button class="quest-claim ad" data-ad="1"' + (adReady ? "" : " disabled") + '>' + adLabel + '</button>' +
        '</article>';
      refs.questList.innerHTML = adCard + states.map(function (s) {
        const name = t(s.nameKey, { n: s.target });
        const pct = Math.round(s.pct * 100);
        return '<article class="quest-item ' + (s.ready ? "ready" : "") + '">' +
          '<span class="quest-glyph q-' + s.id + '" aria-hidden="true">' + (glyph[s.id] || "◆") + '</span>' +
          '<div class="quest-body">' +
            '<div class="quest-line"><b>' + name + '</b>' +
              '<span class="quest-reward"><span class="gem" aria-hidden="true"></span>+' + s.reward + '</span></div>' +
            '<div class="quest-meta"><span>' + t(s.shortKey) + '</span><span>' + questProgressText(t, s) + '</span></div>' +
            '<div class="quest-track"><i style="width:' + pct + '%"></i></div>' +
          '</div>' +
          '<button class="quest-claim" data-claim="' + s.id + '"' + (s.ready ? "" : " disabled") + '>' +
            (s.ready ? t("questClaim") : t("questClaim")) + '</button>' +
        '</article>';
      }).join("");
    }
    this.startAdTimer();
    this.updateQuestStrip(profile);
  }

  /* The ad card counts down in place; a full re-render only happens on the
     second the offer becomes claimable again. */
  startAdTimer() {
    clearInterval(this.adTimer);
    this.adTimer = setInterval(() => {
      if (this.current !== "quests" || !this.profile) return;
      const ad = adQuestState(this.profile);
      const el = document.getElementById("quest-ad-time");
      const btn = document.querySelector("#quest-list .quest-claim.ad");
      const free = ad.ready && cg.canRequestRevive() && !this.adBusy;
      /* Re-render only when the offer flips from waiting to claimable, so the
         card does not blink once a second. */
      if (free && btn && btn.disabled) { this.renderQuests(this.profile); return; }
      if (el) el.textContent = ad.capped ? t("questAdDone") : (ad.cooldown > 0 ? fmtTime(ad.cooldown) : t("questAdNow"));
    }, 1000);
  }

  setQuestAdBusy(busy) {
    this.adBusy = !!busy;
    if (this.current === "quests" && this.profile) this.renderQuests(this.profile);
  }

  questClaimed(reward) {
    if (!this.refs.questToast) return;
    this.refs.questToast.textContent = "+" + reward + " ◆";
    this.refs.questToast.classList.add("show");
    clearTimeout(this.questToastTimer);
    this.questToastTimer = setTimeout(() => {
      if (this.refs.questToast) this.refs.questToast.classList.remove("show");
    }, 1200);
  }

  resetShopScroll() {
    if (this.refs.shopScroll) this.refs.shopScroll.scrollTop = 0;
  }

  shopMessage(text) {
    if (!this.refs.shopMsg) return;
    this.refs.shopMsg.textContent = text || "";
    this.refs.shopMsg.classList.toggle("show", !!text);
    clearTimeout(this.shopMsgTimer);
    if (text) {
      this.shopMsgTimer = setTimeout(() => {
        if (this.refs.shopMsg) {
          this.refs.shopMsg.textContent = "";
          this.refs.shopMsg.classList.remove("show");
        }
      }, 2200);
    }
  }

  renderShop(profile) {
    this.profile = profile;
    const refs = this.refs;
    if (refs.shopDiamonds) refs.shopDiamonds.textContent = String(profile.diamonds || 0);
    if (refs.shopTabs) {
      const tabs = refs.shopTabs.querySelectorAll("[data-tab]");
      for (let i = 0; i < tabs.length; i++) {
        tabs[i].classList.toggle("on", tabs[i].getAttribute("data-tab") === this.shopTab);
      }
    }
    if (!refs.shopGrid) return;
    const diamonds = profile.diamonds || 0;
    const head = function (title, sub) {
      return '<div class="shop-head"><h3>' + title + '</h3><p>' + sub + '</p></div>';
    };
    const cardButton = function (kind, id, owned, active, price) {
      if (active) return '<button class="shop-action selected" disabled>' + t("shopSelected") + '</button>';
      if (owned) return '<button class="shop-action" data-action="equip" data-shop-kind="' + kind + '" data-shop-id="' + id + '">' + t("shopSelect") + '</button>';
      return '<button class="shop-action buy' + (diamonds < price ? " poor" : "") + '" data-action="buy" data-shop-kind="' + kind + '" data-shop-id="' + id + '">' +
        t("shopBuy") + ' <span class="gem" aria-hidden="true"></span>' + price + '</button>';
    };
    if (this.shopTab === "skins" || this.shopTab === "maps") {
      const isSkin = this.shopTab === "skins";
      const list = isSkin ? PLAYER_SKINS : MAP_SKINS;
      const activeId = equippedItem(profile, this.shopTab);
      const cards = list.map(function (it) {
        const owned = ownsItem(profile, this.shopTab, it.id);
        const active = String(activeId) === String(it.id);
        const name = t((isSkin ? "skin_" : "map_") + it.id + "_n");
        /* Skins sell on the picture alone: the name and the ball are enough. */
        const desc = isSkin ? "" : t("map_" + it.id + "_d");
        const preview = isSkin
          ? shopSkinPreview(it)
          : '<div class="map-preview" style="background:linear-gradient(135deg,' + it.theme.m[0] + ',' + it.theme.m[1] + ',' + it.theme.m[2] + ');--line:' + it.theme.line + '"><i></i></div>';
        return '<article class="shop-card ' + (active ? "active" : "") + '">' + preview +
          '<div class="shop-card-copy"><b>' + name + '</b>' + (desc ? '<p>' + desc + '</p>' : '') + '</div>' +
          cardButton(this.shopTab, it.id, owned, active, it.price) +
          '</article>';
      }, this);
      refs.shopGrid.innerHTML = head(t(isSkin ? "shopSkins" : "shopMaps"), t(isSkin ? "shopSkinsSub" : "shopMapsSub")) +
        '<div class="shop-cards">' + cards.join("") + '</div>';
      return;
    }
    const starts = START_LEVELS.map(function (it) {
      const owned = ownsItem(profile, "starts", it.level);
      const active = Number(profile.cosmetics.start) === it.level;
      const name = it.level === 0 ? t("startLevel0") : t("startLevel", { n: it.level });
      const desc = it.level === 0 ? t("startLevel0Desc") : (it.seed ? t("startLevelSeedDesc", { n: it.level }) : t("startLevelDesc", { n: it.level }));
      return '<article class="shop-card ' + (active ? "active" : "") + '">' +
        '<div class="start-preview"><span>' + (it.level || 1) + '</span></div>' +
        '<div class="shop-card-copy"><b>' + name + '</b><p>' + desc + '</p></div>' +
        cardButton("starts", it.level, owned, active, it.price) +
        '</article>';
    }, this);
    const perks = PERKS.map(function (it) {
      const owned = ownsItem(profile, "perks", it.id);
      const name = t(it.id + "_n");
      const desc = t(it.id + "_d");
      return '<article class="shop-card perk ' + (owned ? "active" : "") + '">' +
        '<div class="perk-preview" aria-hidden="true"><svg viewBox="0 0 24 24">' + (ICONS[it.icon] || ICONS.core || "") + '</svg></div>' +
        '<div class="shop-card-copy"><b>' + name + '</b><p>' + desc + '</p></div>' +
        (owned
          ? '<button class="shop-action selected" disabled>' + t("shopOwned") + '</button>'
          : '<button class="shop-action buy' + (diamonds < it.price ? " poor" : "") + '" data-action="buy" data-shop-kind="perks" data-shop-id="' + it.id + '">' +
            t("shopBuy") + ' <span class="gem" aria-hidden="true"></span>' + it.price + '</button>') +
        '</article>';
    }, this);
    refs.shopGrid.innerHTML = head(t("shopStartTitle"), t("shopAbilitiesSub")) +
      '<div class="shop-cards">' + starts.join("") + '</div>' +
      head(t("shopPerksTitle"), t("shopPerkNote")) +
      '<div class="shop-cards perks">' + perks.join("") + '</div>';
  }

  /* The title swaps PLAY for CONTINUE / NEW RUN while a run is parked in
     memory, so leaving to the menu never throws progress away. */
  setRunSuspended(on) {
    const cont = $("btn-continue"), fresh = $("btn-newrun"), play = $("btn-play");
    if (cont) cont.classList.toggle("hidden", !on);
    if (fresh) fresh.classList.toggle("hidden", !on);
    if (play) play.classList.toggle("hidden", !!on);
  }

  updateTitle(profile) {
    this.profile = profile;
    if (this.refs.tBest) this.refs.tBest.textContent = fmt(profile.best);
    if (this.refs.tWave) this.refs.tWave.textContent = String(profile.bestWave);
    if (this.refs.tKills) this.refs.tKills.textContent = fmt(profile.kills);
    this.updateQuestStrip(profile);
    /* Help is a small permanent footer link now, not a first-run only button. */
    const help = $("btn-help");
    if (help) help.style.display = "";
  }
}


exports["UI"] = UI;
  });

  /* ---- upgrades.js ---- */
  __define("upgrades.js", function (exports, require) {
const { shuffle } = require("util.js");

const ICONS = {
  blade: '<path d="M5 19 L19 5"/><path d="M13 5 h6 v6"/>',
  arrow: '<path d="M4 12 h14"/><path d="M12 6 l6 6 -6 6"/>',
  core: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2.4"/>',
  cell: '<rect x="4" y="8" width="16" height="8" rx="1.5"/><path d="M8 8 V6 M16 8 V6"/><path d="M11 10 l-2 4 h3 l-1 3"/>',
  wide: '<path d="M4 4 L20 20"/><path d="M4 9 L9 4"/><path d="M15 20 L20 15"/>',
  trail: '<path d="M4 16 C8 16 8 8 12 8 C16 8 16 16 20 16"/><path d="M4 20 C8 20 8 12 12 12" opacity=".5"/>',
  burst: '<circle cx="12" cy="12" r="2.6"/><path d="M12 3 v4 M12 17 v4 M3 12 h4 M17 12 h4 M6 6 l2.8 2.8 M15.2 15.2 L18 18 M18 6 l-2.8 2.8 M8.8 15.2 L6 18"/>',
  siphon: '<path d="M12 20 C6 15.5 4 11.5 6 8.5 C8 5.5 12 6.5 12 9.5 C12 6.5 16 5.5 18 8.5 C20 11.5 18 15.5 12 20 Z"/>',
  orbit: '<circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="9" ry="4.4" transform="rotate(-24 12 12)"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7 v5 l3.5 2"/>',
  skull: '<path d="M12 3 a7 7 0 0 0 -7 7 v4 l2 2 v3 h10 v-3 l2 -2 v-4 a7 7 0 0 0 -7 -7 Z"/><circle cx="9.4" cy="11" r="1.4"/><circle cx="14.6" cy="11" r="1.4"/>',
  twin: '<path d="M5 6 l6 6 -6 6"/><path d="M13 6 l6 6 -6 6"/>',
  hourglass: '<path d="M6 3 h12 M6 21 h12 M7 3 c0 5 10 8 10 18 M17 3 c0 5 -10 8 -10 18"/>',
  shield: '<path d="M12 3 l7 3 v6 c0 4.6 -3.4 7.8 -7 9 -3.6 -1.2 -7 -4.4 -7 -9 V6 Z"/><path d="M9 12 l2.2 2.2 L15.6 10"/>',
  magnet: '<path d="M6 4 v8 a6 6 0 0 0 12 0 V4"/><path d="M6 9 h4 M14 9 h4"/><path d="M6 4 h4 M14 4 h4"/>',
  wind: '<path d="M3 9 h11 a2.6 2.6 0 1 0 -2.6 -2.6"/><path d="M3 14 h15 a2.6 2.6 0 1 1 -2.6 2.6"/>',
  feather: '<path d="M20 4 C12 4 5 9 4 20 C15 19 20 12 20 4 Z"/><path d="M4 20 L14 10"/>',
  tag: '<path d="M4 4 h8 l8 8 -8 8 -8 -8 Z"/><circle cx="9" cy="9" r="1.4"/>',
  coin: '<circle cx="12" cy="12" r="8"/><path d="M12 7 v10 M9.5 9.2 c0 -1 5 -1 5 1.8 c0 2.8 -5 1.8 -5 4.8 c0 2.8 5 2.8 5 1.8"/>',
  heart: '<path d="M12 20 C6 15.5 4 11.5 6 8.5 C8 5.5 12 6.5 12 9.5 C12 6.5 16 5.5 18 8.5 C20 11.5 18 15.5 12 20 Z"/>',
  heartplus: '<path d="M12 20 C6 15.5 4 11.5 6 8.5 C8 5.5 12 6.5 12 9.5 C12 6.5 16 5.5 18 8.5 C20 11.5 18 15.5 12 20 Z"/><path d="M12 10 v4 M10 12 h4"/>',
  snow: '<path d="M12 3 v18 M4.2 7.5 l15.6 9 M19.8 7.5 L4.2 16.5"/><path d="M12 6 l-2.2 -2.2 M12 6 l2.2 -2.2 M12 18 l-2.2 2.2 M12 18 l2.2 2.2"/>',
  drop: '<path d="M12 3 C8 9 6 12 6 15 a6 6 0 0 0 12 0 C18 12 16 9 12 3 Z"/><path d="M9 15 a3 3 0 0 0 3 3"/>',
  bolt: '<path d="M13 2 L5 13 h6 l-1 9 8 -12 h-6 Z"/>',
  chain: '<path d="M8 5 L4 9 l4 4"/><path d="M16 5 l4 4 -4 4"/><path d="M13 4 l-2 16"/>'
};

/*
 * Every ability has a real price in popped monsters ("pops").
 * Best-in-class abilities are deliberately expensive: they are the long-term goals.
 */
const UPGRADES = [
  { id: "edge", icon: "blade", max: 4, color: "#3d8bff", price: 10, growth: 1.65, apply: (w) => { w.levels.edge = (w.levels.edge || 0) + 1; } },
  { id: "reach", icon: "arrow", max: 3, color: "#3d8bff", price: 5, growth: 1.55, apply: (w) => { w.levels.reach = (w.levels.reach || 0) + 1; } },
  { id: "phase", icon: "core", max: 3, color: "#3ddc84", price: 18, growth: 1.7, apply: (w) => { w.levels.phase = (w.levels.phase || 0) + 1; } },
  { id: "flux", icon: "cell", max: 3, color: "#3ddc84", price: 7, growth: 1.5, apply: (w) => { w.levels.flux = (w.levels.flux || 0) + 1; } },
  { id: "sharp", icon: "wide", max: 2, color: "#ff77b2", price: 9, growth: 1.6, apply: (w) => { w.levels.sharp = (w.levels.sharp || 0) + 1; } },
  { id: "after", icon: "trail", max: 2, color: "#ff9f43", price: 13, growth: 1.6, apply: (w) => { w.levels.after = (w.levels.after || 0) + 1; } },
  { id: "burst", icon: "burst", max: 3, color: "#ffd23f", price: 18, growth: 1.65, apply: (w) => { w.levels.burst = (w.levels.burst || 0) + 1; } },
  { id: "siphon", icon: "siphon", max: 2, color: "#ff5c6c", price: 24, growth: 1.8, apply: (w) => { w.levels.siphon = (w.levels.siphon || 0) + 1; } },
  { id: "slow", icon: "orbit", max: 2, color: "#a06bff", price: 9, growth: 1.6, apply: (w) => { w.levels.slow = (w.levels.slow || 0) + 1; } },
  { id: "time", icon: "clock", max: 3, color: "#3ddc84", price: 6, growth: 1.5, apply: (w) => { w.levels.time = (w.levels.time || 0) + 1; } },
  { id: "exec", icon: "skull", max: 1, minWave: 14, color: "#ff4d6d", price: 70, best: true, apply: (w) => { w.levels.exec = (w.levels.exec || 0) + 1; } },
  { id: "twin", icon: "twin", max: 1, minWave: 12, color: "#ff77b2", price: 58, best: true, apply: (w) => { w.levels.twin = (w.levels.twin || 0) + 1; } },
  { id: "bullet", icon: "hourglass", max: 1, minWave: 9, color: "#3d8bff", price: 42, apply: (w) => { w.levels.bullet = (w.levels.bullet || 0) + 1; } },
  { id: "parry", icon: "shield", max: 2, color: "#3d8bff", price: 14, growth: 1.65, apply: (w) => { w.levels.parry = (w.levels.parry || 0) + 1; } },
  { id: "swift", icon: "wind", max: 3, color: "#3ddc84", price: 6, growth: 1.5, apply: (w) => { w.levels.swift = (w.levels.swift || 0) + 1; } },
  { id: "wind", icon: "feather", max: 2, minWave: 10, color: "#ffd23f", price: 120, growth: 1.9, best: true, apply: (w) => { w.levels.wind = (w.levels.wind || 0) + 1; } },
  { id: "magnet", icon: "magnet", max: 2, minWave: 6, color: "#a06bff", price: 9, growth: 1.6, apply: (w) => { w.levels.magnet = (w.levels.magnet || 0) + 1; } },
  { id: "bargain", icon: "tag", max: 1, minWave: 3, color: "#3ddc84", price: 24, apply: (w) => { w.levels.bargain = 1; } },
  { id: "greed", icon: "coin", max: 2, minWave: 3, color: "#ff9f43", price: 32, growth: 1.8, apply: (w) => { w.levels.greed = (w.levels.greed || 0) + 1; } },
  { id: "vitality", icon: "heart", max: 2, minWave: 11, color: "#ff5c6c", price: 48, growth: 1.85, best: true, apply: (w) => {
      w.levels.vitality = (w.levels.vitality || 0) + 1;
      w.player.maxHp += 1;
      w.player.hp = Math.min(w.player.maxHp, w.player.hp + 1);
    } },
  { id: "frost", icon: "snow", max: 2, minWave: 11, color: "#5ad1ff", price: 44, growth: 1.7, apply: (w) => { w.levels.frost = (w.levels.frost || 0) + 1; } },
  { id: "overdrive", icon: "bolt", max: 1, minWave: 11, color: "#ffd23f", price: 60, apply: (w) => { w.levels.overdrive = (w.levels.overdrive || 0) + 1; } },
  { id: "ricochet", icon: "chain", max: 1, minWave: 13, color: "#a06bff", price: 96, best: true, apply: (w) => { w.levels.ricochet = (w.levels.ricochet || 0) + 1; } },
  { id: "vampire", icon: "drop", max: 1, minWave: 15, color: "#ff5c6c", price: 155, best: true, apply: (w) => { w.levels.vampire = (w.levels.vampire || 0) + 1; } }
];

function upgradeById(id) {
  for (let i = 0; i < UPGRADES.length; i++) if (UPGRADES[i].id === id) return UPGRADES[i];
  return null;
}

function upgradeCost(world, up) {
  if (!up) return 0;
  const lvl = (world.levels && world.levels[up.id]) || 0;
  const base = up.price || 10;
  const growth = up.growth || 1.55;
  let cost = base * Math.pow(growth, lvl);
  /* Bargain is bought at full price, then makes every later ability cheaper. */
  if (world.levels && world.levels.bargain) cost *= 0.7;
  return Math.max(1, Math.round(cost));
}

function makeDraft(world, count) {
  const n = Math.max(1, count || 3);
  const levels = world.levels || {};
  const locked = world.excludedUpgrades || {};
  const avail = UPGRADES.filter((u) => !locked[u.id] && (levels[u.id] || 0) < u.max && (u.minWave === undefined || world.wave >= u.minWave));
  if (!avail.length) return [];

  const cost = (u) => upgradeCost(world, u);
  const picks = [];
  const taken = {};
  const add = (u) => {
    if (!u || taken[u.id] || picks.length >= n) return;
    taken[u.id] = true;
    picks.push(u);
  };

  const affordable = shuffle(avail.filter((u) => cost(u) <= world.coins));
  const premium = shuffle(avail.filter((u) => u.best));
  const fresh = shuffle(avail.filter((u) => !levels[u.id] && !u.best));

  /* Always show something the player can actually buy when one exists. */
  if (affordable.length) add(affordable[0]);
  /* One aspirational best-in-class ability keeps the shopping goal clear. */
  if (premium.length && !picks.some((u) => u.best)) add(premium[0]);
  /* A brand-new ability is usually more exciting than another level of the same one. */
  if (fresh.length) add(fresh[0]);

  /* Fill with ordinary abilities first, then allow a second premium only as a last resort. */
  const rest = shuffle(avail.filter((u) => !u.best));
  for (let i = 0; i < rest.length; i++) add(rest[i]);
  if (picks.length < n) {
    const premiumRest = shuffle(avail.filter((u) => u.best));
    for (let i = 0; i < premiumRest.length; i++) add(premiumRest[i]);
  }
  return picks;
}

exports["ICONS"] = ICONS;
exports["UPGRADES"] = UPGRADES;
exports["upgradeById"] = upgradeById;
exports["upgradeCost"] = upgradeCost;
exports["makeDraft"] = makeDraft;
  });

  /* ---- util.js ---- */
  __define("util.js", function (exports, require) {
const TAU = Math.PI * 2;
const PI = Math.PI;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, l, dt) => lerp(a, b, 1 - Math.exp(-l * dt));

const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const chance = (p) => Math.random() < p;

const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
const dist2 = (ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; };
const norm = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l, len: l }; };
const wrapAngle = (a) => { while (a > PI) a -= TAU; while (a < -PI) a += TAU; return a; };

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

function fmt(n) {
  const v = Math.round(n);
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m + ":" + String(r).padStart(2, "0");
}

function withAlpha(hex, a) {
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const r = parseInt(n.slice(0, 2), 16);
  const g = parseInt(n.slice(2, 4), 16);
  const b = parseInt(n.slice(4, 6), 16);
  return "rgba(" + r + "," + g + "," + b + "," + a + ")";
}


exports["TAU"] = TAU;
exports["PI"] = PI;
exports["clamp"] = clamp;
exports["lerp"] = lerp;
exports["damp"] = damp;
exports["rand"] = rand;
exports["pick"] = pick;
exports["chance"] = chance;
exports["dist"] = dist;
exports["dist2"] = dist2;
exports["norm"] = norm;
exports["wrapAngle"] = wrapAngle;
exports["shuffle"] = shuffle;
exports["fmt"] = fmt;
exports["fmtTime"] = fmtTime;
exports["withAlpha"] = withAlpha;
  });

  /* ---- world.js ---- */
  __define("world.js", function (exports, require) {
const { clamp, lerp, rand, chance, TAU, norm, dist, dist2, fmt } = require("util.js");
const { makeEnemy, updateEnemy, ENEMY_DEFS, bossForWave } = require("enemies.js");
const { UPGRADES, makeDraft, upgradeById, upgradeCost } = require("upgrades.js");
const { t } = require("i18n.js");
const { difficultyForWave } = require("difficulty.js");

const ARENA_R = 640;
/* Normal spawning is capped by diff.max (<= 22). Boss summons are allowed
   above that on purpose, so this is only a safety ceiling for a long fight
   where a player never clears the adds. */
const MAX_ENEMIES = 60;
/* Fire zones are short-lived, but a long dash chain can still create more
   than the renderer needs to keep. The oldest zone is dropped first. */
const MAX_ZONES = 160;

const BASE = {
  dashDamage: 52,
  dashDist: 240,
  dashTime: 0.12,
  maxCharges: 3,
  recharge: 1.05,
  moveSpeed: 0,
  maxHp: 4,
  chainWindow: 3.6,
  parryRadius: 32
};

/* Contact-damage lockout. The old 1.9s window let a player stand inside a
   monster for almost six seconds before losing all four hearts; 0.9s keeps
   a short escape window without making contact nearly free. */
const HIT_IFRAME = 0.65;
const SHIELD_UNLOCK_WAVE = 10;
/* Shield levels are bought, never granted: 0 slots until the first purchase,
   then one more slot per level at a rising price. */
const SHIELD_COSTS = [120, 380];
const SHIELD_MAX_LEVEL = SHIELD_COSTS.length;
/* A dash can finish inside a boss, where contact damage is otherwise
   unavoidable. Boss levels get extra landing i-frames; the grace shrinks
   as bosses get stronger. Normal levels keep the original 0.30s grace. */
const BOSS_DASH_GRACE = { base: 0.90, step: 0.01, min: 0.32 };
/* Levels 1-10 teach the full-refund loop. From 11 a pop returns a third of a
   charge, so three pops are needed to keep the chain alive; the HUD already
   visualises the partial ring. */
const LATE_DASH_REFILL = 0.34;
const PRESSURE_WAVE = 11;
/* Bosses used to wait forever while the player kited. After this long they
   enter a timed rage and call adds, so a boss fight has a clock too. */
const BOSS_PRESSURE_TIME = 60;
const BOSS_ADD_INTERVAL = 8;
/* The eight pre-overhaul monsters carry levels 1-20. The geometric additions
   start at 21, so the first twenty levels keep the original bestiary. */
const WAVE_SPAWN = [
  { w: 1, t: "drifter", weight: 10 },
  { w: 2, t: "skipper", weight: 6 },
  { w: 3, t: "spitter", weight: 6 },
  { w: 4, t: "splitter", weight: 7 },
  { w: 5, t: "shell", weight: 5 },
  { w: 6, t: "bomber", weight: 6 },
  { w: 7, t: "wisp", weight: 5 },
  { w: 8, t: "lancer", weight: 4 },
  { w: 21, t: "orbiter", weight: 5 },
  { w: 22, t: "brute", weight: 5 },
  { w: 23, t: "sniper", weight: 5 },
  { w: 24, t: "cluster", weight: 5 },
  { w: 25, t: "weaver", weight: 5 },
  { w: 26, t: "healer", weight: 4 },
  { w: 27, t: "guard", weight: 4 },
  { w: 28, t: "jugg", weight: 3 }
];

class World {
  constructor(events, effects) {
    this.ev = events || {};
    this.fx = effects;
    this.arenaR = ARENA_R;
    this.viewRadius = 520;
    this.player = this.makePlayer();
    this.levels = {};
    this.stats = {};
    this.enemies = [];
    this.bullets = [];
    this.zones = [];
    this.portals = [];
    this.skin = null;
    this.mapTheme = null;
    this.excludedUpgrades = {};
    this.dashCount = 0;
    this.reset();
  }

  setLoadout(skin, mapTheme) {
    this.skin = skin || null;
    this.mapTheme = mapTheme || null;
  }

  makePlayer() {
    return {
      x: 0, y: 0, vx: 0, vy: 0, r: 14,
      hp: 4, maxHp: 4,
      charges: 3, chargeFrac: 0,
      shield: 0, shieldFlash: 0, dashCd: 0,
      dashT: 0, dashDir: { x: 0, y: -1 },
      invuln: 0, facing: { x: 0, y: -1 },
      ghostT: 0, trailT: 0, hurtT: 0, landT: 0
    };
  }

  reset() {
    this.player = this.makePlayer();
    this.levels = {};
    this.bestWave = Number(this.bestWave) || 0;
    this.diff = difficultyForWave(1, this.bestWave);
    this.enemies.length = 0;
    this.bullets.length = 0;
    this.zones.length = 0;
    this.portals.length = 0;
    this.time = 0;
    this.runTime = 0;
    this.score = 0;
    this.kills = 0;
    this.coins = 0;
    this.coinsEarned = 0;
    this.chain = 0;
    this.chainTimer = 0;
    this.maxChain = 0;
    this.bossKills = 0;
    this.wave = 1;
    this.pops = 0;
    this.quota = 5;
    this.waveTime = 0;
    this.waveDuration = 24;
    this.waveSpawned = 0;
    this.spawnTimer = 0.5;
    this.rushT = 0;
    this.rushMax = 1;
    this.enraged = false;
    this.dashPops = 0;
    this.speedBonus = 0;
    this.dashId = 0;
    this.dashBuffer = 0;
    this.state = "idle";
    this.boss = null;
    this.bossWave = false;
    this.clearDelay = 0;
    this.windUsed = 0;
    this.bossTime = 0;
    this.bossRage = false;
    this.bossAddT = 0;
    this.invincible = false;
    this.pendingDraft = null;
    this.scoreFlash = 0;
    this.healUses = { siphon: 0 };
    this.dashCount = 0;
    this.dashScoreSkipped = 0;
    this.bossShotCount = 0;
    this.recalc();
    this.player.charges = this.stats.maxCharges;
  }

  recalc() {
    const l = this.levels;
    const s = {
      dashDamage: BASE.dashDamage * (1 + 0.3 * (l.edge || 0)),
      dashDist: BASE.dashDist * (1 + 0.22 * (l.reach || 0)),
      dashTime: BASE.dashTime,
      maxCharges: BASE.maxCharges + (l.phase || 0),
      maxHp: BASE.maxHp + Math.min(2, l.vitality || 0),
      recharge: BASE.recharge / (1 + 0.22 * (l.flux || 0)),
      moveSpeed: BASE.moveSpeed,
      chargeBack: 0.11 * (l.swift || 0),
      shieldMax: Math.min(l.shield || 0, SHIELD_MAX_LEVEL),
      shieldUnlockWave: SHIELD_UNLOCK_WAVE,
      chainWindow: BASE.chainWindow * (1 + 0.6 * (l.time || 0)),
      parryRadius: BASE.parryRadius * (1 + 1.5 * (l.parry || 0)),
      parryGain: 0.34 * (l.parry ? 2 : 1),
      sharp: 1 + 0.45 * (l.sharp || 0),
      draftCount: 3,
      coinBonus: l.greed || 0,
      afterburn: l.after || 0,
      burstChance: l.burst ? Math.min(0.8, 0.18 + 0.14 * l.burst) : 0,
      burstLevel: l.burst || 0,
      slowMul: 1 - 0.3 * (l.slow || 0),
      exec: !!l.exec,
      twin: !!l.twin,
      bulletTime: !!l.bullet,
      magnet: l.magnet || 0,
      siphon: l.siphon || 0,
      windMax: l.wind || 0,
      frost: l.frost || 0,
      overdrive: !!l.overdrive,
      ricochet: !!l.ricochet,
      vampire: !!l.vampire
    };
    this.stats = s;
    this.player.maxHp = s.maxHp;
    if (this.player.hp > s.maxHp) this.player.hp = s.maxHp;
    if (this.player.charges > s.maxCharges) this.player.charges = s.maxCharges;
  }

  startRun(options) {
    const opts = options || {};
    this.reset();
    this.state = "run";
    this.excludedUpgrades = {};
    /* Permanent shop upgrades seed the run before the first wave. Their ids
       stay locked out of every draft for this run. */
    const perks = Array.isArray(opts.perks) ? opts.perks : [];
    for (let i = 0; i < perks.length; i++) {
      const perk = perks[i];
      if (!perk || !perk.upgrade) continue;
      const level = Math.max(1, Number(perk.level) || 1);
      this.levels[perk.upgrade] = Math.max(this.levels[perk.upgrade] || 0, level);
      this.excludedUpgrades[perk.upgrade] = true;
    }
    /* Paid starts land one wave before a boss; a small pack of already-paid
       ability levels keeps the skipped part from being a diamond trap. These
       are not excluded from the draft, so the player can still improve them. */
    const seed = opts.startSeed && typeof opts.startSeed === "object" ? opts.startSeed : null;
    if (seed) {
      for (const id in seed) {
        const level = Math.max(0, Math.floor(Number(seed[id]) || 0));
        if (level) this.levels[id] = Math.max(this.levels[id] || 0, level);
      }
    }
    this.recalc();
    /* A seeded vitality perk raises max HP; start the run at that full value
       instead of leaving the extra hearts empty until the first heal. */
    this.player.hp = this.player.maxHp;
    this.player.charges = this.stats.maxCharges;
    this.player.invuln = 2.4;
    const start = Math.max(1, Math.min(20, Number(opts.startLevel) || 1));
    this.startWave(start);
    this.ev.sfx && this.ev.sfx("wave");
  }

  chainMult() {
    return 1 + Math.min(7, this.chain * 0.06);
  }

  requestDash() {
    this.dashBuffer = 0.30;
  }

  startDash(ctl) {
    this.dashPops = 0;
    this.dashScoreSkipped = 0;
    this.dashCount += 1;
    const p = this.player;
    const s = this.stats;
    let dx = ctl.x, dy = ctl.y;
    let usedAim = false;
    if (ctl.useAim && ctl.aimX !== undefined) {
      const ax = ctl.aimX - p.x;
      const ay = ctl.aimY - p.y;
      if (Math.hypot(ax, ay) > 10) { dx = ax; dy = ay; usedAim = true; }
    }
    if (Math.hypot(dx, dy) < 0.01) { dx = p.facing.x; dy = p.facing.y; }
    const n = norm(dx, dy);
    p.charges -= 1;
    if (s.chargeBack > 0) this.addCharge(s.chargeBack);
    p.dashT = s.dashTime;
    p.dashDir = { x: n.x, y: n.y };
    p.facing = { x: n.x, y: n.y };
    p.ghostT = 0;
    this.dashId++;
    this.ev.sfx && this.ev.sfx("dash");
    this.ev.shake && this.ev.shake(2.6);
    const trail = this.skin && this.skin.trail ? this.skin.trail : "#b9a8ff";
    this.fx.ring(p.x, p.y, trail, 5, 58, 0.28, 2.5);
    this.fx.burst(p.x, p.y, trail, 7, 210, { life: 0.9 });
    if (usedAim) this.dashBuffer = 0;
  }

  addCharge(v) {
    const p = this.player;
    const s = this.stats;
    if (p.charges >= s.maxCharges) return;
    p.chargeFrac += v;
    while (p.chargeFrac >= 1 && p.charges < s.maxCharges) {
      p.chargeFrac -= 1;
      p.charges += 1;
      this.fx.ring(p.x, p.y, "#ffd23f", 6, 34, 0.3, 2);
    }
    if (p.charges >= s.maxCharges) p.chargeFrac = 0;
  }

  update(dt, ctl) {
    this._dt = dt;
    if (this.fx) this.fx.update(dt);
    if (this.state !== "run") return;
    this.time += dt;
    this.runTime += dt;
    const p = this.player;
    const s = this.stats;

    if (p.invuln > 0) p.invuln -= dt;
    if (p.landT > 0) p.landT -= dt;
    if (p.hurtT > 0) p.hurtT -= dt;
    if (p.shieldFlash > 0) p.shieldFlash -= dt;
    if (p.dashCd > 0) p.dashCd -= dt;
    if (!this.boss && this.rushT > 0) {
      this.rushT -= dt;
      if (this.rushT <= 0) this.enrage();
    }
    if (this.boss && !this.boss.dead) {
      this.bossTime += dt;
      if (this.bossTime >= BOSS_PRESSURE_TIME) {
        if (!this.bossRage) {
          this.bossRage = true;
          this.boss.timedRage = true;
          this.bossAddT = 1.2;
          this.ev.banner && this.ev.banner("custom", { main: t("bossRage"), sub: t("bossRageSub") });
          this.ev.sfx && this.ev.sfx("boss");
          this.ev.shake && this.ev.shake(12);
          this.fx.ring(this.player.x, this.player.y, "#ff5c6c", 22, 300, 0.8, 6);
        }
        this.bossAddT -= dt;
        if (this.bossAddT <= 0) {
          this.bossAddT = BOSS_ADD_INTERVAL;
          this.spawnAtEdge(this.randomType());
        }
      }
    }
    if (this.chain > 0) {
      this.chainTimer -= dt;
      if (this.chainTimer <= 0) this.breakChain();
    }
    if (this.dashBuffer > 0) this.dashBuffer -= dt;

    if (this.dashBuffer > 0 && p.dashT <= 0 && p.charges > 0 && p.dashCd <= 0) {
      this.dashBuffer = 0;
      this.startDash(ctl);
    }

    if (p.dashT > 0) {
      p.dashT -= dt;
      const u = 1 - Math.max(0, p.dashT) / s.dashTime;
      const sp = (s.dashDist / s.dashTime) * (0.45 + 1.55 * Math.pow(1 - u, 2.2));
      p.vx = p.dashDir.x * sp;
      p.vy = p.dashDir.y * sp;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.ghostT -= dt;
      if (p.ghostT <= 0) {
        p.ghostT = 0.016;
        this.fx.ghost(p.x, p.y, p.r, this.skin && this.skin.trail ? this.skin.trail : "#c9d4ff");
      }
      if (s.afterburn) {
        p.trailT -= dt;
        if (p.trailT <= 0) { p.trailT = 0.035; this.addZone(p.x, p.y); }
      }
      this.dashStrike();
      if (p.dashT <= 0) {
        p.dashT = 0;
        /* A tiny cadence pause still separates quick taps, but no longer
           feels like an input lock. Boss levels extend i-frames only when
           the dash ends inside the boss body. */
        let landingInvuln = 0.30;
        /* From level 15 the safety window after a dash tightens. It never
           reaches zero: a short landing grace is part of the control feel. */
        if (this.wave >= 15) {
          landingInvuln = Math.max(0.14, 0.30 - (this.wave - 14) * 0.012);
        }
        if (this.bossWave && this.boss && !this.boss.dead) {
          const rr = p.r * 0.82 + this.boss.r * 0.92;
          if (dist2(p.x, p.y, this.boss.x, this.boss.y) < rr * rr) {
            /* Boss contact still deserves a grace window, but from level 15
               it tightens with the ordinary landing window instead of
               handing out a long free pass. */
            const bossGrace = this.wave >= 15
              ? Math.min(this.bossPostDashInvuln(), 0.38)
              : this.bossPostDashInvuln();
            landingInvuln = Math.max(landingInvuln, bossGrace);
          }
        }
        p.invuln = Math.max(p.invuln, landingInvuln);
        p.dashCd = 0.08;
        p.landT = 0.16;
        this.fx.ring(p.x, p.y, this.skin && this.skin.trail ? this.skin.trail : "#c9d4ff", 4, 30, 0.22, 2);
        if (this.dashPops >= 3) this.multiPop(this.dashPops);
        if (this.dashScoreSkipped > 0) {
          this.fx.text(p.x, p.y + 8, "+" + this.dashScoreSkipped, "#ffd23f", 18, { life: 0.85, vy: -54 });
          this.dashScoreSkipped = 0;
        }
        if (s.bulletTime && this.dashPops >= 5) {
          this.ev.slowmo && this.ev.slowmo(1.35);
          this.fx.ring(p.x, p.y, "#a06bff", 14, 130, 0.7, 4);
          this.fx.text(p.x, p.y - 42, t("slowmoText"), "#c9a7ff", 17, { life: 0.9, vy: -30 });
          this.ev.sfx && this.ev.sfx("slow");
        }
        this.dashPops = 0;
        if (s.twin) {
          this.dashId++;
          this.strikeArea(p.x, p.y, 46 * s.sharp, 0.8);
          this.fx.ring(p.x, p.y, "#ff77b2", 8, 64, 0.32, 3);
        }
      }
    } else {
      /* Dash-only movement. A small decaying drift from knockback keeps hits
         readable without giving the player a hidden walking speed. */
      const damp = Math.exp(-11 * dt);
      p.vx *= damp;
      p.vy *= damp;
      p.x += p.vx * dt * 0.18;
      p.y += p.vy * dt * 0.18;
    }

    const lim = this.arenaR - p.r;
    const pd = Math.hypot(p.x, p.y);
    if (pd > lim) {
      p.x *= lim / pd; p.y *= lim / pd;
      const nx = p.x / lim, ny = p.y / lim;
      const vn = p.vx * nx + p.vy * ny;
      if (vn > 0) { p.vx -= nx * vn * 1.5; p.vy -= ny * vn * 1.5; }
    }

    if (p.charges < s.maxCharges) {
      const recharge = s.overdrive && p.charges === 0 ? s.recharge * 0.55 : s.recharge;
      p.chargeFrac += dt / recharge;
      while (p.chargeFrac >= 1 && p.charges < s.maxCharges) {
        p.chargeFrac -= 1;
        p.charges += 1;
        this.ev.sfx && this.ev.sfx("ui");
      }
      if (p.charges >= s.maxCharges) p.chargeFrac = 0;
    } else {
      p.chargeFrac = 0;
    }

    this.updatePortals(dt);
    for (let i = 0; i < this.enemies.length; i++) this.enemies[i].aura = 0;
    for (let i = 0; i < this.enemies.length; i++) updateEnemy(this.enemies[i], this, dt);
    this.separate(dt);
    this.clampEnemies();
    this.updateBullets(dt);
    this.updateZones(dt);
    this.collide(dt);
    this.cleanup();
    this.updateSpawn(dt);
  }

  separate(dt) {
    const arr = this.enemies;
    for (let i = 0; i < arr.length; i++) {
      const a = arr[i];
      if (a.dead) continue;
      for (let j = i + 1; j < arr.length; j++) {
        const b = arr[j];
        if (b.dead) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const rr = (a.r + b.r) * 0.92;
        const d2 = dx * dx + dy * dy;
        if (d2 > rr * rr || d2 < 0.0001) continue;
        const d = Math.sqrt(d2);
        const push = (rr - d) * 0.5;
        const nx = dx / d, ny = dy / d;
        const wa = a.boss ? 0 : b.boss ? 1 : 0.5;
        const wb = b.boss ? 0 : a.boss ? 1 : 0.5;
        a.x -= nx * push * wa;
        a.y -= ny * push * wa;
        b.x += nx * push * wb;
        b.y += ny * push * wb;
      }
    }
  }

  clampEnemies() {
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.dead) continue;
      const lim = this.arenaR - e.r;
      const d = Math.hypot(e.x, e.y);
      if (d <= lim) continue;
      const k = lim / d;
      e.x *= k; e.y *= k;
      const nx = e.x / lim, ny = e.y / lim;
      const vn = e.vx * nx + e.vy * ny;
      if (vn > 0) { e.vx -= nx * vn * 1.4; e.vy -= ny * vn * 1.4; }
      if (e.boss && e.state === "dash") {
        e.state = "move";
        e.attackT = e.type === "colossus" ? (this.enraged ? 2.2 : 3.0) : 1.5;
        e.vx *= 0.2; e.vy *= 0.2;
      }
      if (e.type === "lancer" && e.state === "charge") {
        e.state = "move";
        e.timer = 1.4;
        e.vx *= 0.2; e.vy *= 0.2;
      }
    }
  }

  cleanup() {
    const arr = this.enemies;
    let j = 0;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i].dead) continue;
      arr[j] = arr[i];
      j += 1;
    }
    arr.length = j;
  }

  collide() {
    const p = this.player;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.dead) continue;
      const rr = p.r * 0.82 + e.r * 0.92;
      if (dist2(p.x, p.y, e.x, e.y) < rr * rr) {
        if (p.dashT > 0) {
          if (e.hitId !== this.dashId) {
            e.hitId = this.dashId;
            this.hitEnemy(e, 1);
          }
        } else {
          this.damagePlayer(1, e);
        }
      }
    }
  }

  bossPostDashInvuln() {
    if (!this.bossWave) return 0;
    const step = Math.max(0, this.wave - 5) * BOSS_DASH_GRACE.step;
    return Math.max(BOSS_DASH_GRACE.min, BOSS_DASH_GRACE.base - step);
  }

  dashStrike() {
    const p = this.player;
    const s = this.stats;
    const rad = p.r + 17 * s.sharp;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.dead || e.hitId === this.dashId) continue;
      const rr = rad + e.r * 0.95;
      if (dist2(p.x, p.y, e.x, e.y) < rr * rr) {
        e.hitId = this.dashId;
        this.hitEnemy(e, 1);
      }
    }
    this.parryBullets();
    if (s.magnet) {
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.dead || e.boss) continue;
        const dd = dist(p.x, p.y, e.x, e.y);
        if (dd < 190) {
          const n = norm(p.x - e.x, p.y - e.y);
          const f = 640 * s.magnet * this._dt;
          e.vx += n.x * f;
          e.vy += n.y * f;
        }
      }
    }
  }

  strikeArea(x, y, radius, mult) {
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.dead || e.hitId === this.dashId) continue;
      const rr = radius + e.r;
      if (dist2(x, y, e.x, e.y) < rr * rr) {
        e.hitId = this.dashId;
        this.hitEnemy(e, mult);
      }
    }
    this.parryBullets();
  }

  /* Guard auras and brute/jugg armor protect against every damage source,
     not only the dash hit. Without this, fire, bursts and ricochet silently
     bypassed the two defensive enemy archetypes. */
  damageMul(e) {
    return Math.max(0.35, 1 - (e.aura || 0)) * Math.max(0.45, 1 - (e.armor || 0));
  }

  hitEnemy(e, mult) {
    const p = this.player;
    if (e.dead) return;
    if (e.type === "shell" && e.state !== "open") {
      e.flash = 0.7;
      this.fx.burst(e.x, e.y, "#ffffff", 5, 160);
      this.ev.sfx && this.ev.sfx("clank");
      this.ev.shake && this.ev.shake(2);
      /* After the authored ten levels a closed shell breaks the dash and
         eats one charge. It cannot hurt a heart, but it makes blind dash
         spam a real risk. */
      if (this.wave >= PRESSURE_WAVE && this.player.dashT > 0) {
        const p = this.player;
        p.dashT = 0;
        p.dashCd = 0.34;
        p.charges = Math.max(0, p.charges - 1);
        p.chargeFrac = 0;
        this.fx.text(p.x, p.y - 34, t("chargeBreak"), "#8fa3bd", 17, { life: 0.85, vy: -52 });
        this.ev.shake && this.ev.shake(7);
      }
      return;
    }
    let dmg = this.stats.dashDamage * mult;
    dmg *= this.damageMul(e);
    if (e.type === "lancer" && e.state === "charge") dmg *= 5;
    /* Finish Off: 10% chance to finish a wounded normal monster on a dash hit.
       Bosses are immune, and the roll only applies below 70% HP. */
    const execute = this.stats.exec && !e.boss && e.hp < e.maxHp * 0.7 && chance(0.10);
    if (execute) {
      dmg = e.hp * 10 + 999;
      this.fx.text(e.x, e.y - e.r - 18, t("execText"), "#ff4d6d", 19, { life: 0.65, vy: -62 });
      this.ev.shake && this.ev.shake(3.5);
    }
    if (this.stats.frost) {
      e.freeze = Math.max(e.freeze || 0, (e.boss ? 0.45 : 0.95) + 0.35 * this.stats.frost);
      this.fx.ring(e.x, e.y, "#9be8ff", e.r * 0.4, e.r + 10, 0.3, 2);
    }
    e.hp -= dmg;
    e.flash = 1;
    const kb = e.boss ? 26 : 190;
    const n = norm(e.x - p.x, e.y - p.y);
    e.vx += n.x * kb;
    e.vy += n.y * kb;
    this.fx.burst(e.x, e.y, e.color, 5, 150);
    if (e.hp <= 0) {
      this.killEnemy(e, true);
    } else {
      this.ev.sfx && this.ev.sfx("hit");
      this.ev.hitstop && this.ev.hitstop(0.016);
      this.ev.shake && this.ev.shake(1.4);
    }
  }

  killEnemy(e, byDash) {
    if (e.dead) return;
    e.dead = true;
    this.kills += 1;
    this.chain += 1;
    this.chainTimer = this.stats.chainWindow;
    if (this.chain > this.maxChain) this.maxChain = this.chain;
    const mult = this.chainMult() * (this.enraged ? 1.5 : 1);
    const gain = Math.round(e.score * mult);
    this.score += gain;
    const boss = e.boss;
    /* A huge dash chain is mostly one continuous visual event. Once the
       chain is long, skip per-kill rings and keep only a few sparks. */
    const mass = !boss && byDash && this.dashPops >= 8;
    this.fx.burst(e.x, e.y, e.color, boss ? 70 : mass ? 4 : 12, boss ? 540 : 240);
    if (!mass) {
      this.fx.ring(e.x, e.y, e.color, e.r * 0.5, boss ? 300 : 46, boss ? 1.0 : 0.34, boss ? 6 : 3);
      this.fx.ring(e.x, e.y, "#ffffff", e.r * 0.8, boss ? 120 : 26, 0.26, 2.5);
    }
    this.fx.confetti(e.x, e.y, boss ? 40 : mass ? 1 : 9, e.gold ? ["#ffc93c", "#ffd23f", "#fff3c4", "#ff9f43"] : null);
    /* A fifty-monster dash should not create fifty outlined labels. Keep the
       first few hit numbers, then show one summed number at dash end. */
    if (byDash && this.dashPops >= 3) this.dashScoreSkipped += gain;
    else this.fx.text(e.x, e.y - e.r - 2, "+" + gain, boss ? "#ffffff" : "#ff9f43", boss ? 26 : 15, { life: 0.6, vy: -78 });
    if (!boss && (this.chain === 3 || this.chain === 5 || this.chain === 8 || this.chain % 10 === 0)) {
      this.fx.text(e.x, e.y - e.r - 28, t("popText"), "#ff5c6c", 24, { life: 0.75, vy: -52 });
    }
    this.ev.sfx && this.ev.sfx("kill", { chain: this.chain });
    this.ev.hitstop && this.ev.hitstop(boss ? 0.16 : 0.04);
    this.ev.shake && this.ev.shake(boss ? 18 : 2.6);
    const coinGain = (boss ? 8 : e.gold ? 2 : 1) + (this.stats.coinBonus || 0);
    this.coins += coinGain;
    this.coinsEarned += coinGain;
    if (byDash) {
      this.addCharge(this.wave >= PRESSURE_WAVE ? LATE_DASH_REFILL : 1);
      this.dashPops += 1;
    }
    if (!boss) {
      this.pops += 1;
      if (this.pops >= this.quota && this.clearDelay <= 0) this.clearDelay = 0.85;
    }
    if (this.chain > 0 && this.chain % 10 === 0) {
      this.fx.text(e.x, e.y - e.r - 12, "x" + mult.toFixed(1), "#ffd23f", 18);
    }
    if (this.chain === 10 && !this.healedThisWave) {
      this.healedThisWave = true;
      this.heal(1);
    }
    if (!boss && (e.type === "splitter" || e.type === "cluster" || e.type === "jugg")) {
      const count = e.type === "splitter" ? 2 : e.type === "cluster" ? 3 : 4;
      for (let i = 0; i < count; i++) {
        const a = this.time * 2 + (i / count) * TAU;
        const m = makeEnemy("mini", e.x + Math.cos(a) * 18, e.y + Math.sin(a) * 18, this.wave, this.diff);
        m.vx = Math.cos(a) * 120;
        m.vy = Math.sin(a) * 120;
        if (this.enemies.length < MAX_ENEMIES) this.enemies.push(m);
      }
    }
    if (this.stats.siphon) {
      const siphonNeed = this.stats.siphon >= 2 ? 8 : 12;
      const siphonCap = 1 + (this.stats.siphon >= 2 ? 1 : 0);
      if (this.chain % siphonNeed === 0 && this.healUses.siphon < siphonCap) {
        const before = this.player.hp;
        this.heal(1);
        if (this.player.hp > before) this.healUses.siphon += 1;
      }
    }
    if (this.stats.burstChance > 0 && byDash && !boss && chance(this.stats.burstChance)) {
      this.explode(e.x, e.y, 74 + 10 * this.stats.burstLevel, 34 + 14 * this.stats.burstLevel);
    }
    if (this.stats.ricochet && byDash && !boss) {
      this.ricochet(e, 3, 0.55);
    }
    if (this.stats.vampire && this.chain > 0 && this.chain % 30 === 0) {
      const p = this.player;
      const amount = p.maxHp * 0.5;
      const before = p.hp;
      this.heal(amount);
      if (p.hp > before) {
        this.fx.ring(p.x, p.y, "#ff77b2", 18, 130, 0.65, 5);
        this.fx.text(p.x, p.y - 56, t("vampireHeal"), "#ff77b2", 16, { life: 0.9, vy: -48 });
      }
    }
    if (boss) {
      this.boss = null;
      this.bossKills += 1;
      this.pops = this.quota;
      this.clearDelay = 1.9;
      this.heal(1);
      this.fx.ring(e.x, e.y, "#ffffff", 30, 480, 1.2, 8);
    }
  }

  /* Chain Pop: a dash kill arcs to nearby monsters. Only the original kill
     refills a charge, so this is area damage, not an infinite dash engine. */
  ricochet(from, hops, mult) {
    let src = from;
    for (let hop = 0; hop < hops; hop++) {
      let best = null;
      let bd = 300 * 300;
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.dead || e === src || e.boss) continue;
        const d2 = dist2(src.x, src.y, e.x, e.y);
        if (d2 < bd) { bd = d2; best = e; }
      }
      if (!best) return;
      const dmg = this.stats.dashDamage * mult * Math.pow(0.82, hop) * this.damageMul(best);
      best.hp -= dmg;
      best.flash = 1;
      this.fx.ring(best.x, best.y, "#a06bff", best.r * 0.3, best.r + 16, 0.28, 3);
      this.fx.burst(best.x, best.y, "#c7baff", 7, 150);
      if (best.hp <= 0) this.killEnemy(best, false);
      src = best;
    }
  }

  explode(x, y, radius, dmg) {
    this.fx.ring(x, y, "#ffd23f", radius * 0.2, radius, 0.42, 5);
    this.fx.burst(x, y, "#ffa62b", 26, 380);
    this.ev.sfx && this.ev.sfx("explode");
    this.ev.shake && this.ev.shake(5);
    this.ev.hitstop && this.ev.hitstop(0.03);
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.dead) continue;
      const rr = radius + e.r;
      if (dist2(x, y, e.x, e.y) < rr * rr) {
        e.hp -= dmg * this.damageMul(e);
        e.flash = 1;
        const n = norm(e.x - x, e.y - y);
        e.vx += n.x * 160;
        e.vy += n.y * 160;
        if (e.hp <= 0) this.killEnemy(e, false);
      }
    }
  }

  bomberExplode(e) {
    if (e.dead) return;
    e.dead = true;
    this.fx.ring(e.x, e.y, "#ff4d6d", 10, 120, 0.5, 5);
    this.fx.burst(e.x, e.y, "#ff4d6d", 30, 380);
    this.ev.sfx && this.ev.sfx("explode");
    this.ev.shake && this.ev.shake(8);
    this.ev.hitstop && this.ev.hitstop(0.03);
    const p = this.player;
    if (dist(p.x, p.y, e.x, e.y) < 110 + p.r) this.damagePlayer(1, e);
    for (let i = 0; i < this.enemies.length; i++) {
      const o = this.enemies[i];
      if (o === e || o.dead) continue;
      if (dist2(o.x, o.y, e.x, e.y) < (100 + o.r) * (100 + o.r)) {
        o.hp -= 26 * this.damageMul(o);
        o.flash = 1;
        if (o.hp <= 0) this.killEnemy(o, false);
      }
    }
  }

  damagePlayer(n, src) {
    const p = this.player;
    if (this.state !== "run" || this.invincible) return;
    if (p.invuln > 0 || p.dashT > 0) return;
    /* Shield: the first protective charge eats one hit. It opens in the
       level-ten shop, but does not protect until level eleven; a paid perk
       therefore cannot skip the authored first ten levels. */
    if (this.wave > SHIELD_UNLOCK_WAVE && p.shield > 0) {
      p.shield -= 1;
      p.shieldFlash = 0.75;
      p.invuln = HIT_IFRAME;
      p.hurtT = 0.18;
      p.dashT = 0;
      if (src) {
        const nn = norm(p.x - src.x, p.y - src.y);
        p.vx += nn.x * 210;
        p.vy += nn.y * 210;
      }
      this.fx.ring(p.x, p.y, "#8f7bff", 16, 190, 0.7, 5);
      this.fx.ring(p.x, p.y, "#d8ccff", 8, 120, 0.45, 3);
      this.fx.burst(p.x, p.y, "#8f7bff", 26, 300);
      this.fx.text(p.x, p.y - 38, t("shieldHit"), "#b9a8ff", 18, { life: 0.85, vy: -56 });
      this.ev.sfx && this.ev.sfx("shield");
      this.ev.shake && this.ev.shake(8);
      this.ev.hitstop && this.ev.hitstop(0.05);
      if (p.shield <= 0) {
        this.fx.ring(p.x, p.y, "#7c5cff", 24, 260, 0.9, 7);
        this.ev.shake && this.ev.shake(11);
      }
      return;
    }
    /* Second chance: only saves you from a hit that would actually end the run. */
    if (this.stats.windMax > this.windUsed && p.hp - n <= 0) {
      this.windUsed += 1;
      p.hp = 1;
      p.invuln = 2.4;
      p.hurtT = 0.3;
      this.chain = 0;
      this.chainTimer = 0;
      p.dashT = 0;
      this.fx.ring(p.x, p.y, "#ffd23f", 18, 320, 1.0, 6);
      this.fx.ring(p.x, p.y, "#ffffff", 30, 8, 0.5, 3);
      this.fx.burst(p.x, p.y, "#ffd23f", 42, 380);
      this.ev.shake && this.ev.shake(14);
      this.ev.hitstop && this.ev.hitstop(0.95);
      this.ev.slowmo && this.ev.slowmo(1.25);
      this.ev.sfx && this.ev.sfx("second");
      this.ev.secondChance && this.ev.secondChance();
      return;
    }
    p.hp -= n;
    p.invuln = HIT_IFRAME;
    p.hurtT = 0.4;
    p.dashT = 0;
    this.chain = 0;
    this.chainTimer = 0;
    if (src) {
      const nn = norm(p.x - src.x, p.y - src.y);
      p.vx += nn.x * 300;
      p.vy += nn.y * 300;
    }
    this.ev.sfx && this.ev.sfx("hurt");
    this.ev.shake && this.ev.shake(14);
    this.ev.hurtFlash && this.ev.hurtFlash();
    this.fx.ring(p.x, p.y, "#ff5c6c", 8, 140, 0.55, 4);
    this.fx.burst(p.x, p.y, "#ff5c6c", 16, 260);
    if (p.hp <= 0) this.endRun();
  }

  heal(n) {
    const p = this.player;
    if (p.hp >= p.maxHp) return;
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + n);
    const gain = p.hp - before;
    if (gain <= 0) return;
    const shown = gain % 1 === 0 ? gain : gain.toFixed(1);
    const label = gain >= 1 ? t("healAmount", { n: shown }) : t("healHalf");
    this.fx.text(p.x, p.y - 34, label, "#3ddc84", 17, { life: 0.95, vy: -62 });
    this.fx.ring(p.x, p.y, "#3ddc84", 10, 90, 0.6, 3);
    this.fx.burst(p.x, p.y, "#3ddc84", 14, 200);
    this.ev.sfx && this.ev.sfx("heal");
    this.ev.healFlash && this.ev.healFlash();
  }

  breakChain() {
    if (this.chain >= 5) {
      this.fx.ring(this.player.x, this.player.y, "#ff77b2", 30, 8, 0.4, 2);
      this.ev.sfx && this.ev.sfx("ui");
    }
    this.chain = 0;
    this.chainTimer = 0;
  }

  /* Rewarded ads revive the same run. Keep the current wave, boss and score;
     only refill the two resources the offer promises: hearts and dashes. */
  reviveFromAd() {
    const p = this.player;
    const s = this.stats;
    this.state = "run";
    p.hp = p.maxHp;
    p.charges = s.maxCharges;
    p.chargeFrac = 0;
    p.invuln = 2.6;
    p.dashT = 0;
    p.dashCd = 0;
    p.hurtT = 0;
    p.shieldFlash = 0;
    p.vx = 0;
    p.vy = 0;
    this.chain = 0;
    this.chainTimer = 0;
    this.dashBuffer = 0;
    /* A lethal bullet cannot be waiting on the exact revive pixel. */
    this.bullets.length = 0;
    this.fx.ring(p.x, p.y, "#ffd23f", 18, 300, 0.95, 6);
    this.fx.ring(p.x, p.y, "#ffffff", 30, 8, 0.55, 3);
    this.fx.burst(p.x, p.y, "#ffd23f", 36, 340);
    this.ev.sfx && this.ev.sfx("second");
    this.ev.shake && this.ev.shake(9);
  }

  endRun() {
    if (this.state === "over") return;
    this.state = "over";
    this.player.hp = 0;
    this.ev.sfx && this.ev.sfx("death");
    this.ev.shake && this.ev.shake(22);
    this.ev.hitstop && this.ev.hitstop(0.16);
    this.ev.slowmo && this.ev.slowmo(1.1);
    this.fx.ring(this.player.x, this.player.y, "#ff5c6c", 10, 400, 1.1, 5);
    this.fx.burst(this.player.x, this.player.y, "#ff5c6c", 60, 460);
    this.ev.gameover && this.ev.gameover({
      score: Math.round(this.score),
      wave: this.wave,
      kills: this.kills,
      maxChain: this.maxChain,
      bosses: this.bossKills,
      time: this.runTime,
      dashes: this.dashCount
    });
  }

  spawnBullet(x, y, angle, speed, r, life, color, heavy) {
    if (this.bullets.length > 420) return;
    this.bullets.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: r || 5,
      life: life || 6,
      color: color || "#ffd23f",
      heavy: !!heavy,
      t: 0
    });
  }

  /* Bullets are born just inside the boss edge, not at its centre, so a
     single dash cannot erase a whole ring in one pass. */
  spawnBossBullet(e, angle, speed, r, life, color, edge) {
    const at = clamp(edge === undefined ? 0.88 : edge, 0.2, 1.1);
    const x = e.x + Math.cos(angle) * e.r * at;
    const y = e.y + Math.sin(angle) * e.r * at;
    this.bossShotCount += 1;
    /* From level 15 every fourth boss shot is a bright crimson breaker.
       It cannot be parried or erased by a dash, only dodged. */
    const heavy = this.wave >= 15 && this.bossShotCount % 4 === 0;
    if (heavy) {
      this.spawnBullet(x, y, angle, speed, Math.max(7, (r || 5) + 2), (life || 6) + 0.3, "#ff1f5a", true);
      this.fx.ring(x, y, "#ff1f5a", 4, 26, 0.28, 2);
    } else {
      this.spawnBullet(x, y, angle, speed, r, life, color);
    }
  }

  updateBullets(dt) {
    const p = this.player;
    const arr = this.bullets;
    for (let i = arr.length - 1; i >= 0; i--) {
      const b = arr[i];
      b.life -= dt;
      b.t += dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.life <= 0 || b.x * b.x + b.y * b.y > (this.arenaR + 40) * (this.arenaR + 40)) {
        arr[i] = arr[arr.length - 1];
        arr.pop();
        continue;
      }
      if (p.dashT > 0) {
        /* Heavy boss shots pass through the dash untouched. */
        if (b.heavy) continue;
        const par = p.r + b.r + this.stats.parryRadius;
        if (dist2(p.x, p.y, b.x, b.y) < par * par) {
          arr[i] = arr[arr.length - 1];
          arr.pop();
          this.onParry(b);
        }
        continue;
      }
      const rr = p.r + b.r;
      if (dist2(p.x, p.y, b.x, b.y) < rr * rr) {
        arr[i] = arr[arr.length - 1];
        arr.pop();
        this.damagePlayer(1, { x: b.x, y: b.y });
      }
    }
  }

  onParry(b) {
    this.addCharge(this.stats.parryGain);
    this.score += Math.round(8 * this.chainMult());
    this.chainTimer = Math.max(this.chainTimer, this.stats.chainWindow * 0.85);
    this.fx.ring(b.x, b.y, "#ffffff", 4, 40, 0.3, 2);
    this.fx.burst(b.x, b.y, "#eaf6ff", 6, 190);
    this.ev.sfx && this.ev.sfx("parry");
    this.ev.hitstop && this.ev.hitstop(0.02);
  }

  parryBullets() {
    const p = this.player;
    if (p.dashT <= 0) return;
    const arr = this.bullets;
    const par = p.r + this.stats.parryRadius + 4;
    for (let i = arr.length - 1; i >= 0; i--) {
      const b = arr[i];
      if (b.heavy) continue;
      const rr = par + b.r;
      if (dist2(p.x, p.y, b.x, b.y) < rr * rr) {
        arr[i] = arr[arr.length - 1];
        arr.pop();
        this.onParry(b);
      }
    }
  }

  addZone(x, y) {
    if (this.zones.length >= MAX_ZONES) this.zones.shift();
    this.zones.push({
      x, y, r: 17 + 7 * this.stats.afterburn,
      life: 0.85, max: 0.85,
      /* Fire is a cheap level-1 pick and the trail overlaps itself along one
         dash, so a single level used to melt early bosses. 28 DPS per level
         keeps it a good area tool without out-damaging the dash itself. */
      dps: 28 * this.stats.afterburn,
      spin: rand(0, TAU)
    });
  }

  updateZones(dt) {
    const arr = this.zones;
    for (let i = arr.length - 1; i >= 0; i--) {
      const z = arr[i];
      z.life -= dt;
      if (z.life <= 0) { arr.splice(i, 1); continue; }
      for (let j = 0; j < this.enemies.length; j++) {
        const e = this.enemies[j];
        if (e.dead) continue;
        const rr = z.r + e.r * 0.8;
        if (dist2(z.x, z.y, e.x, e.y) < rr * rr) {
          e.hp -= z.dps * dt * this.damageMul(e);
          e.flash = Math.max(e.flash, 0.35);
          if (e.hp <= 0) this.killEnemy(e, false);
        }
      }
    }
  }

  enemySlowMul(e) {
    if (!this.stats || !this.stats.slowMul) return 1;
    if (this.stats.slowMul >= 1) return 1;
    if (e.boss) return 1;
    if (dist2(e.x, e.y, this.player.x, this.player.y) < 195 * 195) return this.stats.slowMul;
    return 1;
  }

  maxEnemies() {
    if (this.diff && this.diff.max) return this.diff.max;
    return Math.min(10, 3 + Math.ceil(this.wave * 0.75));
  }

  randomType() {
    const pool = WAVE_SPAWN.filter((s) => this.wave >= s.w);
    let total = 0;
    for (let i = 0; i < pool.length; i++) {
      let w = pool[i].weight;
      if (pool[i].t === "drifter") w = Math.max(3, w - this.wave * 0.4);
      if (pool[i].t === "skipper") w = Math.max(3, w - this.wave * 0.15);
      pool[i]._w = w;
      total += w;
    }
    let r = Math.random() * total;
    for (let i = 0; i < pool.length; i++) {
      r -= pool[i]._w;
      if (r <= 0) return pool[i].t;
    }
    return "drifter";
  }

  spawnAtEdge(type) {
    if (this.enemies.length + this.portals.length >= this.maxEnemies()) return null;
    const p = this.player;
    let rad = clamp(this.viewRadius * 0.78, 250, 360);
    if (this.wave === 1) rad += 24;
    rad = Math.min(rad, this.arenaR * 0.78);
    let x = 0;
    let y = 0;
    let placed = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      const ang = rand(0, TAU);
      x = p.x + Math.cos(ang) * rad;
      y = p.y + Math.sin(ang) * rad;
      const d = Math.hypot(x, y);
      const lim = this.arenaR * 0.9;
      if (d > lim) { x = (x / d) * lim; y = (y / d) * lim; }
      let ok = true;
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (dist2(x, y, e.x, e.y) < 115 * 115) { ok = false; break; }
      }
      for (let i = 0; ok && i < this.portals.length; i++) {
        const o = this.portals[i];
        if (dist2(x, y, o.x, o.y) < 120 * 120) ok = false;
      }
      if (ok) { placed = true; break; }
    }
    /* Never spawn in the player's lap when the player hugs the outer wall. */
    if (!placed || dist2(x, y, p.x, p.y) < 235 * 235) {
      const away = Math.atan2(p.y, p.x) + Math.PI;
      x = p.x + Math.cos(away) * Math.max(260, rad);
      y = p.y + Math.sin(away) * Math.max(260, rad);
      const d2 = Math.hypot(x, y);
      const lim2 = this.arenaR * 0.9;
      if (d2 > lim2) { x = x / d2 * lim2; y = y / d2 * lim2; }
    }
    const def = ENEMY_DEFS[type];
    this.portals.push({ x, y, type, t: 0.65, max: 0.65, color: def.color, seed: rand(0, 10) });
    this.fx.ring(x, y, def.color, 6, 38, 0.42, 3);
    return null;
  }

  multiPop(n) {
    const p = this.player;
    const bonus = n * 12;
    this.score += bonus;
    this.fx.text(p.x, p.y - 34, t("multiPop", { n: n }), "#ff9f43", 27, { life: 1.0, vy: -66 });
    this.fx.text(p.x, p.y - 12, "+" + bonus, "#ffd23f", 16, { life: 0.8, vy: -52 });
    this.fx.ring(p.x, p.y, "#ffd23f", 16, 96, 0.5, 4);
    this.fx.ring(p.x, p.y, "#ffffff", 10, 60, 0.35, 2);
    this.fx.confetti(p.x, p.y, 12 + n * 2);
    this.ev.slowmo && this.ev.slowmo(0.08 + Math.min(0.12, n * 0.015));
    this.ev.shake && this.ev.shake(4 + Math.min(9, n));
    this.ev.sfx && this.ev.sfx("combo", { n: n });
  }

  enrage() {
    if (this.enraged || this.boss) return;
    this.rushT = 0;
    this.enraged = true;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.boss) e.speed *= 1.15;
    }
    this.ev.banner && this.ev.banner("enrage", {});
    this.ev.sfx && this.ev.sfx("boss");
    this.ev.shake && this.ev.shake(10);
    this.fx.ring(this.player.x, this.player.y, "#ff5c6c", 20, 240, 0.7, 5);
  }

  updatePortals(dt) {
    for (let i = this.portals.length - 1; i >= 0; i--) {
      const o = this.portals[i];
      o.t -= dt;
      if (o.t > 0) continue;
      this.portals.splice(i, 1);
      this.spawnAdd(o.type, o.x, o.y);
      this.fx.ring(o.x, o.y, o.color, 10, 70, 0.4, 3);
      this.fx.burst(o.x, o.y, o.color, 8, 150);
    }
  }

  spawnAdd(type, x, y) {
    const e = makeEnemy(type, x, y, this.wave, this.diff);
    if (!e) return null;
    if (!e.boss && this.enemies.length >= MAX_ENEMIES) return null;
    if (this.enraged) e.speed *= 1.15;
    if (!e.boss && chance(this.diff.elite || 0)) {
      e.elite = true;
      e.hp *= 1.7;
      e.maxHp *= 1.7;
      e.speed *= 1.08;
      e.r *= 1.12;
      e.score *= 2;
    }
    if (this.goldRush) { e.color = "#ff9d1f"; e.score *= 2; e.gold = true; }
    const d = Math.hypot(x, y);
    const lim = this.arenaR * 0.94;
    if (d > lim) { e.x = x / d * lim; e.y = y / d * lim; }
    this.enemies.push(e);
    this.fx.ring(e.x, e.y, e.color, 3, 30, 0.35, 2);
    this.fx.burst(e.x, e.y, e.color, 4, 90);
    return e;
  }

  startWave(n) {
    this.wave = n;
    this.diff = difficultyForWave(n, this.bestWave);
    this.pops = 0;
    this.waveTime = 0;
    this.waveSpawned = 0;
    this.spawnTimer = this.diff.spawn;
    this.portals.length = 0;
    this.enraged = false;
    this.speedBonus = 0;
    this.healedThisWave = false;
    this.healUses = { siphon: 0 };
    this.bossWave = n % 5 === 0;
    this.goldRush = !this.bossWave && n % 4 === 3;
    /* A generous first clock: children should explore without a hurry. */
    this.rushMax = 40 + Math.min(18, n * 1.5);
    this.rushT = this.rushMax;
    this.quota = this.bossWave ? 1 : this.diff.quota;
    this.boss = null;
    this.bossShotCount = 0;
    this.bossTime = 0;
    this.bossRage = false;
    this.bossAddT = 0;
    this.clearDelay = 0;
    this.player.shield = this.stats.shieldMax;
    this.player.shieldFlash = 0;
    if (this.bossWave) {
      this.spawnBoss(n);
    } else {
      if (this.goldRush) {
        this.ev.banner && this.ev.banner("gold", { n: n });
        this.ev.sfx && this.ev.sfx("pick");
      } else {
        this.ev.banner && this.ev.banner("wave", { n: n });
        this.ev.sfx && this.ev.sfx("wave");
      }
      const pack = Math.min(4, 2 + Math.ceil(n / 3));
      for (let i = 0; i < pack; i++) this.spawnAtEdge(this.randomType());
    }
  }

  spawnBoss(n) {
    const idx = Math.floor(n / 5);
    const type = bossForWave(n);
    const p = this.player;
    const a = Math.atan2(p.y, p.x) + Math.PI + rand(-0.6, 0.6);
    let x = Math.cos(a) * 380;
    let y = Math.sin(a) * 380;
    const d = Math.hypot(x, y);
    if (d > this.arenaR * 0.72) { x *= this.arenaR * 0.72 / d; y *= this.arenaR * 0.72 / d; }
    const boss = makeEnemy(type, x, y, n, this.diff);
    boss.tier = Math.floor(Math.max(0, idx - 1) / 12);
    this.enemies.push(boss);
    this.boss = boss;
    this.ev.banner && this.ev.banner("boss", { name: type });
    this.ev.sfx && this.ev.sfx("boss");
    this.ev.shake && this.ev.shake(9);
    this.fx.ring(x, y, boss.color, 20, 300, 1.1, 6);
    this.fx.burst(x, y, boss.color, 40, 260);
  }

  updateSpawn(dt) {
    if (this.boss) return;
    if (this.clearDelay > 0) {
      this.clearDelay -= dt;
      if (this.clearDelay <= 0) this.endWave();
      return;
    }
    const remaining = this.quota - this.pops;
    if (remaining <= 0) {
      this.clearDelay = 0.7;
      return;
    }
    this.waveTime += dt;
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.enemies.length < this.maxEnemies()) {
      this.spawnTimer = Math.max(0.24, (this.diff.spawn || 0.7)) * rand(0.9, 1.12);
      this.spawnAtEdge(this.randomType());
    }
  }

  endWave() {
    if (this.state !== "run") return;
    this.state = "draft";
    this.speedBonus = this.enraged ? 0 : Math.round(100 + this.rushT * 14);
    this.score += 60 + this.wave * 25 + this.speedBonus;
    this.heal(this.wave >= PRESSURE_WAVE ? 1 : 2);
    this.chain = 0;
    this.chainTimer = 0;
    this.bullets.length = 0;
    this.zones.length = 0;
    this.enemies.length = 0;
    this.portals.length = 0;
    const p = this.player;
    this.fx.ring(p.x, p.y, "#8f7bff", 20, 260, 0.8, 4);
    this.ev.sfx && this.ev.sfx("draft");
    this.ev.banner && this.ev.banner("clear", { n: this.wave, bonus: this.speedBonus });
    this.pendingDraft = makeDraft(this, this.stats.draftCount);
    if (!this.pendingDraft.length) {
      this.score += 400;
      this.startNextWave();
      return;
    }
    this.ev.draft && this.ev.draft(this.pendingDraft);
  }

  shieldCost() {
    const lvl = this.levels.shield || 0;
    return lvl < SHIELD_MAX_LEVEL ? SHIELD_COSTS[lvl] : 0;
  }

  canBuyShield() {
    return this.wave >= SHIELD_UNLOCK_WAVE && (this.levels.shield || 0) < SHIELD_MAX_LEVEL;
  }

  purchaseShield() {
    if (this.wave < SHIELD_UNLOCK_WAVE) return { ok: false, reason: "locked" };
    const lvl = this.levels.shield || 0;
    if (lvl >= SHIELD_MAX_LEVEL) return { ok: false, reason: "maxed" };
    const cost = this.shieldCost();
    if (this.coins < cost) return { ok: false, reason: "coins", cost: cost };
    this.coins -= cost;
    this.levels.shield = lvl + 1;
    this.recalc();
    this.player.shield = this.stats.shieldMax;
    this.ev.sfx && this.ev.sfx("pick");
    this.fx.ring(this.player.x, this.player.y, "#8f7bff", 10, 150, 0.7, 4);
    this.fx.burst(this.player.x, this.player.y, "#b9a8ff", 18, 220);
    return { ok: true, cost: cost };
  }

  purchaseUpgrade(id) {
    const up = upgradeById(id);
    if (!up) return { ok: false, reason: "missing" };
    const lvl = this.levels[id] || 0;
    if (lvl >= up.max) return { ok: false, reason: "maxed" };
    const cost = upgradeCost(this, up);
    if (this.coins < cost) return { ok: false, reason: "coins", cost: cost };
    this.coins -= cost;
    this.applyUpgrade(id);
    return { ok: true, cost: cost };
  }

  applyUpgrade(id) {
    const up = upgradeById(id);
    if (!up) return;
    up.apply(this);
    this.recalc();
    if (up.id === "phase") {
      this.player.charges = Math.min(this.stats.maxCharges, this.player.charges + 1);
    }
    /* Buying another Second Chance adds one slot; it must not erase a save
       that was already spent earlier in the run. */
    this.ev.sfx && this.ev.sfx("pick");
    this.fx.ring(this.player.x, this.player.y, up.color, 8, 120, 0.6, 3);
  }

  startNextWave() {
    if (this.state !== "draft") return;
    this.pendingDraft = [];
    this.state = "run";
    this.startWave(this.wave + 1);
  }

  getBossInfo() {
    if (!this.boss) return null;
    return { name: this.boss.type, hp: this.boss.hp, max: this.boss.maxHp, boss: this.boss };
  }
}

exports["ARENA_R"] = ARENA_R;
exports["World"] = World;
  });

  __require("main.js");
})();
