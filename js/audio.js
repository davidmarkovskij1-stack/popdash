const NOTE = (n) => 55 * Math.pow(2, n / 12);
const PENTA = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24, 27];

export class AudioEngine {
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
    this.step = 0;
    this.nextTime = 0;
    this.playing = false;
    this.intensity = 1;
    this.bpm = 98;
    this._pad = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      this.master.connect(ctx.destination);
      this.sfx = ctx.createGain();
      this.sfx.gain.value = this.sfxVol;
      this.sfx.connect(this.master);
      this.music = ctx.createGain();
      this.music.gain.value = this.musicVol;
      this.music.connect(this.master);

      const len = ctx.sampleRate * 1.2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
      this.ready = true;
      return true;
    } catch (e) {
      return false;
    }
  }

  setVolumes(sfx, music) {
    this.sfxVol = sfx;
    this.musicVol = music;
    if (this.sfx) this.sfx.gain.value = this.muted ? 0 : sfx;
    if (this.music) this.music.gain.value = this.muted ? 0 : music;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 1;
  }

  _env(gainNode, t, peak, a, d) {
    const g = gainNode.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(0.0001, t);
    g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  _osc(dest, type, f0, f1, t, dur, peak, a) {
    const ctx = this.ctx;
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    this._env(g, t, peak, a || 0.006, dur);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  _noiseBurst(dest, t, dur, peak, type, f0, f1, q) {
    const ctx = this.ctx;
    if (!ctx || !this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(Math.max(60, f0), t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(60, f1), t + dur);
    f.Q.value = q || 1;
    const g = ctx.createGain();
    this._env(g, t, peak, 0.004, dur);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  play(name, opt) {
    if (this.muted) return;
    if (!this.ready && !this.ensure()) return;
    const t = this.ctx.currentTime + 0.001;
    const o = opt || {};
    switch (name) {
      case "dash":
        this._noiseBurst(this.sfx, t, 0.16, 0.16, "bandpass", 900, 2600, 1.4);
        this._osc(this.sfx, "sine", 240, 90, t, 0.14, 0.10, 0.004);
        break;
      case "kill": {
        const n = PENTA[Math.min(PENTA.length - 1, (o.chain || 0) % PENTA.length)];
        const f = NOTE(36 + n);
        this._osc(this.sfx, "triangle", f * 1.5, f, t, 0.11, 0.16, 0.003);
        this._osc(this.sfx, "square", f * 3, f * 2, t, 0.05, 0.035, 0.002);
        this._noiseBurst(this.sfx, t, 0.05, 0.07, "highpass", 3000, 6000, 0.7);
        break;
      }
      case "parry":
        this._osc(this.sfx, "sine", 1568, 1568, t, 0.22, 0.13, 0.002);
        this._osc(this.sfx, "sine", 2350, 2350, t, 0.16, 0.06, 0.002);
        this._noiseBurst(this.sfx, t, 0.09, 0.08, "highpass", 5000, 9000, 0.8);
        break;
      case "hurt":
        this._osc(this.sfx, "sawtooth", 190, 55, t, 0.36, 0.19, 0.004);
        this._noiseBurst(this.sfx, t, 0.28, 0.16, "lowpass", 1400, 240, 0.9);
        break;
      case "hit":
        this._osc(this.sfx, "square", 440, 200, t, 0.06, 0.07, 0.002);
        break;
      case "clank":
        this._osc(this.sfx, "square", 1200, 700, t, 0.07, 0.06, 0.002);
        this._noiseBurst(this.sfx, t, 0.04, 0.05, "highpass", 4200, 6000, 1);
        break;
      case "explode":
        this._noiseBurst(this.sfx, t, 0.4, 0.22, "lowpass", 2200, 120, 0.8);
        this._osc(this.sfx, "sine", 120, 38, t, 0.34, 0.18, 0.003);
        break;
      case "wave":
        this._noiseBurst(this.sfx, t, 0.6, 0.13, "bandpass", 300, 3600, 0.9);
        this._osc(this.sfx, "triangle", 220, 440, t, 0.4, 0.09, 0.02);
        break;
      case "boss":
        this._osc(this.sfx, "sine", 90, 42, t, 1.0, 0.26, 0.02);
        this._osc(this.sfx, "sawtooth", 180, 60, t, 0.9, 0.09, 0.02);
        this._noiseBurst(this.sfx, t, 0.9, 0.14, "lowpass", 900, 120, 0.7);
        break;
      case "bossShot":
        this._osc(this.sfx, "sine", 960, 320, t, 0.13, 0.055, 0.003);
        this._osc(this.sfx, "triangle", 480, 240, t, 0.1, 0.03, 0.002);
        break;
      case "death":
        this._osc(this.sfx, "sawtooth", 320, 28, t, 1.1, 0.2, 0.01);
        this._noiseBurst(this.sfx, t, 1.0, 0.2, "lowpass", 2400, 80, 0.7);
        break;
      case "draft":
        this._osc(this.sfx, "sine", 660, 660, t, 0.3, 0.1, 0.005);
        this._osc(this.sfx, "sine", 990, 990, t + 0.09, 0.4, 0.09, 0.005);
        this._osc(this.sfx, "sine", 1320, 1320, t + 0.18, 0.5, 0.07, 0.005);
        break;
      case "pick":
        this._osc(this.sfx, "triangle", 520, 1040, t, 0.18, 0.13, 0.003);
        this._osc(this.sfx, "sine", 1560, 1560, t + 0.06, 0.25, 0.07, 0.003);
        break;
      case "ui":
        this._osc(this.sfx, "square", 880, 880, t, 0.03, 0.05, 0.002);
        break;
      case "combo": {
        const n = Math.min(8, o.n || 3);
        const base = NOTE(43 + n);
        this._osc(this.sfx, "triangle", base, base, t, 0.22, 0.16, 0.004);
        this._osc(this.sfx, "square", base * 1.5, base * 1.5, t + 0.05, 0.18, 0.06, 0.004);
        this._osc(this.sfx, "sine", base * 2, base * 2, t + 0.1, 0.3, 0.07, 0.004);
        this._noiseBurst(this.sfx, t, 0.16, 0.08, "highpass", 4000, 8000, 0.8);
        break;
      }
      case "heal":
        this._osc(this.sfx, "sine", 440, 880, t, 0.3, 0.12, 0.01);
        break;
      case "slow":
        this._osc(this.sfx, "sine", 1200, 200, t, 0.5, 0.1, 0.01);
        break;
      default:
        break;
    }
  }

  startMusic(intensity) {
    if (!this.ensure()) return;
    this.intensity = intensity || 1;
    if (this.playing) return;
    this.playing = true;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.08;
  }

  stopMusic() {
    this.playing = false;
  }

  setIntensity(v) {
    this.intensity = v;
    this.bpm = 96 + Math.min(28, v * 1.2);
  }

  update() {
    if (!this.ready || !this.playing || !this.ctx) return;
    if (this.ctx.state === "suspended") return;
    const spb = 60 / this.bpm / 4;
    let guard = 0;
    while (this.nextTime < this.ctx.currentTime + 0.14 && guard++ < 24) {
      this._schedule(this.step, this.nextTime);
      this.step = (this.step + 1) % 64;
      this.nextTime += spb;
    }
  }

  _schedule(step, t) {
    const bar = Math.floor(step / 16) % 4;
    const s = step % 16;
    const roots = [0, -2, 3, 5];
    const root = roots[bar];
    const intense = this.intensity;
    const kickSteps = [0, 6, 8, 14];
    if (kickSteps.indexOf(s) >= 0) {
      this._osc(this.music, "sine", 132, 46, t, 0.22, 0.5, 0.002);
      this._noiseBurst(this.music, t, 0.03, 0.03, "highpass", 3000, 5000, 0.8);
    }
    if (s % 2 === 1) this._noiseBurst(this.music, t, 0.03, 0.035 + intense * 0.004, "highpass", 7000, 9000, 0.7);
    if (s === 4 || s === 12) this._noiseBurst(this.music, t, 0.12, 0.07, "bandpass", 2200, 900, 0.9);
    if (s % 4 === 0 || (intense > 3 && s % 2 === 0)) {
      const n = root + (s === 8 ? 12 : 0);
      this._osc(this.music, "sawtooth", NOTE(24 + n), NOTE(24 + n), t, 0.16, 0.10, 0.006);
    }
    if (s === 0 && (bar === 0 || bar === 2)) {
      this._osc(this.music, "sine", NOTE(12 + root), NOTE(12 + root), t, 1.6, 0.05, 0.2);
    }
    const arpChance = 0.16 + Math.min(0.5, intense * 0.05);
    if (s % 2 === 0 && Math.random() < arpChance) {
      const idx = (s / 2 + bar * 3) % PENTA.length;
      const f = NOTE(48 + root + PENTA[idx]);
      this._osc(this.music, "square", f, f, t, 0.09, 0.035, 0.003);
    }
    if (intense > 5 && s === 15 && bar === 3) {
      this._osc(this.music, "triangle", NOTE(60), NOTE(72), t, 0.3, 0.05, 0.01);
    }
  }
}
