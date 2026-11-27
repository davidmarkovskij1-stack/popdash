import { clamp, damp, TAU, PI, rand, withAlpha } from "./util.js";

const INK = "#233042";
const SKY1 = "#a6e3ff";
const SKY2 = "#eafaff";
const MAT1 = "#fffdf4";
const MAT2 = "#fff3d4";
const CONFETTI = ["#ff5c6c", "#ff9f43", "#ffd23f", "#3ddc84", "#3d8bff", "#a06bff", "#ff77b2"];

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

export class Renderer {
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
    this.clouds = [];
    for (let i = 0; i < 6; i++) {
      this.clouds.push({
        x: rand(0, 1), y: rand(0.04, 0.8), s: rand(0.55, 1.35),
        v: rand(0.003, 0.009), a: rand(0.35, 0.7)
      });
    }
    this.floorBits = [];
    for (let i = 0; i < 170; i++) {
      const a = rand(0, TAU);
      const rr2 = Math.sqrt(Math.random()) * 600;
      this.floorBits.push({
        x: Math.cos(a) * rr2, y: Math.sin(a) * rr2,
        c: CONFETTI[i % CONFETTI.length], r: rand(5, 13), rot: rand(0, TAU)
      });
    }
    this.patches = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + 0.3;
      this.patches.push({ x: Math.cos(a) * 405, y: Math.sin(a) * 405, r: 44, c: CONFETTI[(i * 2) % CONFETTI.length] });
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
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = w + "px";
    this.canvas.style.height = h + "px";
    const base = clamp(Math.min(w / 1000, h / 700) * 1.15, 1.12, 1.5);
    this.scale = base;
  }

  shake(amount) { this.cam.shake = Math.min(30, this.cam.shake + amount); }
  setArena(r) { this.arenaR = r; }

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
    if (hh < R) ty = clamp(ty, -R + hh, R - hh); else ty = 0;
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
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawSky(ctx);
    this.drawClouds(ctx);
    ctx.save();
    ctx.translate(this.w / 2 + this.cam.sx, this.h / 2 + this.cam.sy);
    const s = this.scale * this.cam.zoom;
    ctx.scale(s, s);
    ctx.translate(-this.cam.x, -this.cam.y);
    this.drawArena(ctx);
    this.drawZones(ctx, world);
    this.drawPortals(ctx, world);
    this.drawTelegraphs(ctx, world);
    this.drawBullets(ctx, world);
    this.drawEnemies(ctx, world);
    this.drawPlayer(ctx, world);
    if (effects) effects.draw(ctx);
    ctx.restore();
    if (this.showAim && this.mouse && world.state === "run") this.drawAim(ctx, world);
  }

  drawSky(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, this.h);
    g.addColorStop(0, SKY1);
    g.addColorStop(0.62, "#cdeeff");
    g.addColorStop(1, SKY2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = "#fff6cf";
    circle(ctx, this.w * 0.84, this.h * 0.12, Math.min(this.w, this.h) * 0.09);
    ctx.fill();
    ctx.restore();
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
      const g = ctx.createRadialGradient(0, 0, rad * 0.15, 0, 0, rad);
      g.addColorStop(0, "rgba(255,255,255," + (0.85 * c.a) + ")");
      g.addColorStop(0.55, "rgba(255,255,255," + (0.55 * c.a) + ")");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  drawArena(ctx) {
    const R = this.arenaR;
    ctx.save();
    ctx.shadowColor = "rgba(35,48,66,.2)";
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = "#ffffff";
    circle(ctx, 0, 0, R + 9);
    ctx.fill();
    ctx.restore();

    ctx.save();
    circle(ctx, 0, 0, R);
    ctx.clip();
    const g = ctx.createRadialGradient(0, 0, R * 0.1, 0, 0, R);
    g.addColorStop(0, MAT1);
    g.addColorStop(0.55, "#fff0cf");
    g.addColorStop(1, "#ffdf9c");
    ctx.fillStyle = g;
    ctx.fillRect(-R, -R, R * 2, R * 2);

    for (let i = 0; i < this.patches.length; i++) {
      const b = this.patches[i];
      ctx.globalAlpha = 0.085;
      ctx.fillStyle = b.c;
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
      ctx.fillStyle = "rgba(255,210,63,.75)";
      circle(ctx, 0, 0, fl2.r * 0.42);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = "#ffffff";
    circle(ctx, 0, 0, 126);
    ctx.fill();
    ctx.globalAlpha = 0.34;
    ctx.strokeStyle = "#ff9f43";
    ctx.lineWidth = 4;
    ctx.setLineDash([16, 14]);
    circle(ctx, 0, 0, 154);
    ctx.stroke();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = "#ffb020";
    starPath(ctx, 46, 5, 0.46, -PI / 2);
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


    for (let i = 0; i < this.floorBits.length; i++) {
      const b = this.floorBits[i];
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot);
      ctx.globalAlpha = 0.26;
      ctx.fillStyle = b.c;
      rr(ctx, -b.r / 2, -b.r / 3, b.r, b.r * 0.66, 2.5);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    const vg = ctx.createRadialGradient(0, 0, R * 0.58, 0, 0, R);
    vg.addColorStop(0, "rgba(255,176,80,0)");
    vg.addColorStop(1, "rgba(255,152,52,.18)");
    ctx.fillStyle = vg;
    ctx.fillRect(-R, -R, R * 2, R * 2);

    ctx.fillStyle = "rgba(35,48,66,.07)";
    for (let x = -R; x <= R; x += 64) {
      for (let y = -R; y <= R; y += 64) {
        if (x * x + y * y > (R - 24) * (R - 24)) continue;
        circle(ctx, x, y, 2.6);
        ctx.fill();
      }
    }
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
    for (let i = 0; i < arr.length; i++) {
      const b = arr[i];
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const tx = b.vx / sp;
      const ty = b.vy / sp;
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
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,.85)";
      circle(ctx, b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.32);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawEnemies(ctx, world) {
    const list = world.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.dead) continue;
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
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(0, r * 0.92, r * 0.85, r * 0.28, 0, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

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
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + r * 0.95, r * 0.95, r * 0.32, 0, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;

    if (dashing) {
      for (let i = 5; i >= 1; i--) {
        const k = i / 5;
        ctx.globalAlpha = 0.16 * (1 - k);
        ctx.fillStyle = "#8ec4ff";
        circle(ctx, p.x - dir.x * r * 2.4 * i, p.y - dir.y * r * 2.4 * i, r * (1 - k * 0.35));
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    const blink = p.invuln > 0 && Math.floor(this.t * 18) % 2 === 0;
    if (blink) ctx.globalAlpha = 0.45;
    ctx.save();
    ctx.translate(p.x, p.y);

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

    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.fillStyle = "#2f6fd0";
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.ellipse(s * r * 0.42, r * 0.86, r * 0.28, r * 0.18, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    const vlen = Math.hypot(p.vx, p.vy);
    let bx2 = -p.facing.x;
    let by2 = -p.facing.y;
    if (vlen > 20) { bx2 = -p.vx / vlen; by2 = -p.vy / vlen; }
    ctx.fillStyle = "#3d8bff";
    if (dashing) {
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.22, r * 0.86, Math.atan2(dir.y, dir.x), 0, TAU);
      ctx.fill();
    } else {
      circle(ctx, 0, 0, r);
      ctx.fill();
    }
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = INK;
    ctx.stroke();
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
    ctx.globalAlpha = 0.38;
    ctx.strokeStyle = "#233042";
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 7]);
    ctx.beginPath();
    ctx.moveTo(from.x + ux * 24, from.y + uy * 24);
    ctx.lineTo(from.x + ux * 92, from.y + uy * 92);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = "#3d8bff";
    ctx.beginPath();
    ctx.moveTo(from.x + ux * 108, from.y + uy * 108);
    ctx.lineTo(from.x + ux * 92 - uy * 7, from.y + uy * 92 + ux * 7);
    ctx.lineTo(from.x + ux * 92 + uy * 7, from.y + uy * 92 - ux * 7);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(255,255,255,.35)";
    circle(ctx, m.x, m.y, 11);
    ctx.fill();
    ctx.strokeStyle = "#3d8bff";
    ctx.lineWidth = 2.5;
    circle(ctx, m.x, m.y, 11);
    ctx.stroke();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    for (let k = 0; k < 4; k++) {
      const a = k * PI / 2;
      ctx.beginPath();
      ctx.moveTo(m.x + Math.cos(a) * 14, m.y + Math.sin(a) * 14);
      ctx.lineTo(m.x + Math.cos(a) * 19, m.y + Math.sin(a) * 19);
      ctx.stroke();
    }
    ctx.restore();
  }
}
