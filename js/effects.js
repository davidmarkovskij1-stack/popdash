import { rand, TAU, clamp } from "./util.js";

const CONFETTI_COLORS = ["#ff5c6c", "#ff9f43", "#ffd23f", "#3ddc84", "#3d8bff", "#a06bff", "#ff77b2", "#ffffff"];

export class Effects {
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
        life: rand(0.26, 0.7) * (o.life || 1),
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
      t.vy *= 0.97;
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

  draw(ctx) {
    let i, t;
    for (i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      const k = g.life / g.max;
      ctx.globalAlpha = k * 0.22;
      ctx.fillStyle = g.color;
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.r * (0.8 + 0.2 * k), 0, TAU);
      ctx.fill();
    }
    for (i = 0; i < this.sparks.length; i++) {
      const p = this.sparks[i];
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
      ctx.font = "900 " + t.size + "px 'Segoe UI Black', 'Arial Black', system-ui, sans-serif";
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