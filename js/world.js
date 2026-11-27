import { clamp, lerp, rand, chance, TAU, norm, dist, dist2, fmt } from "./util.js";
import { makeEnemy, updateEnemy, ENEMY_DEFS } from "./enemies.js";
import { UPGRADES, makeDraft, upgradeById } from "./upgrades.js";

export const ARENA_R = 640;

const BASE = {
  dashDamage: 40,
  dashDist: 205,
  dashTime: 0.155,
  maxCharges: 2,
  recharge: 1.55,
  moveSpeed: 285,
  chainWindow: 3.1,
  parryRadius: 26
};

const WAVE_SPAWN = [
  { w: 1, t: "drifter", weight: 10 },
  { w: 2, t: "skipper", weight: 6 },
  { w: 3, t: "spitter", weight: 6 },
  { w: 4, t: "splitter", weight: 7 },
  { w: 5, t: "shell", weight: 5 },
  { w: 6, t: "bomber", weight: 6 },
  { w: 7, t: "wisp", weight: 5 },
  { w: 8, t: "lancer", weight: 4 }
];

export class World {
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
    this.reset();
  }

  makePlayer() {
    return {
      x: 0, y: 0, vx: 0, vy: 0, r: 14,
      hp: 5, maxHp: 5,
      charges: 2, chargeFrac: 0,
      dashT: 0, dashDir: { x: 0, y: -1 },
      invuln: 0, facing: { x: 0, y: -1 },
      ghostT: 0, trailT: 0, hurtT: 0
    };
  }

  reset() {
    this.player = this.makePlayer();
    this.levels = {};
    this.enemies.length = 0;
    this.bullets.length = 0;
    this.zones.length = 0;
    this.portals.length = 0;
    this.time = 0;
    this.runTime = 0;
    this.score = 0;
    this.kills = 0;
    this.chain = 0;
    this.chainTimer = 0;
    this.maxChain = 0;
    this.wave = 1;
    this.pops = 0;
    this.quota = 12;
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
    this.invincible = false;
    this.pendingDraft = null;
    this.scoreFlash = 0;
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
      recharge: BASE.recharge / (1 + 0.22 * (l.flux || 0)),
      moveSpeed: BASE.moveSpeed * (1 + 0.1 * (l.swift || 0)),
      chainWindow: BASE.chainWindow * (1 + 0.6 * (l.time || 0)),
      parryRadius: BASE.parryRadius * (1 + 1.5 * (l.parry || 0)),
      parryGain: 0.34 * (l.parry ? 2 : 1),
      sharp: 1 + 0.45 * (l.sharp || 0),
      draftCount: l.focus ? 4 : 3,
      afterburn: l.after || 0,
      burstChance: l.burst ? Math.min(0.8, 0.18 + 0.14 * l.burst) : 0,
      burstLevel: l.burst || 0,
      slowMul: 1 - 0.3 * (l.slow || 0),
      exec: !!l.exec,
      twin: !!l.twin,
      bulletTime: !!l.bullet,
      magnet: l.magnet || 0,
      siphon: l.siphon || 0,
      windMax: l.wind || 0
    };
    this.stats = s;
    if (this.player.charges > s.maxCharges) this.player.charges = s.maxCharges;
  }

  startRun() {
    this.reset();
    this.state = "run";
    this.recalc();
    this.player.charges = this.stats.maxCharges;
    this.startWave(1);
    this.ev.sfx && this.ev.sfx("wave");
  }

  chainMult() {
    return 1 + Math.min(7, this.chain * 0.06);
  }

  requestDash() {
    this.dashBuffer = 0.16;
  }

  startDash(ctl) {
    this.dashPops = 0;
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
    p.dashT = s.dashTime;
    p.dashDir = { x: n.x, y: n.y };
    p.facing = { x: n.x, y: n.y };
    p.ghostT = 0;
    this.dashId++;
    this.ev.sfx && this.ev.sfx("dash");
    this.ev.shake && this.ev.shake(2.6);
    this.fx.ring(p.x, p.y, "#cfe6ff", 5, 52, 0.28, 2.5);
    this.fx.burst(p.x, p.y, "#4c9bff", 7, 190, { life: 0.9 });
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
    if (p.hurtT > 0) p.hurtT -= dt;
    if (!this.boss && this.rushT > 0) {
      this.rushT -= dt;
      if (this.rushT <= 0) this.enrage();
    }
    if (this.chain > 0) {
      this.chainTimer -= dt;
      if (this.chainTimer <= 0) this.breakChain();
    }
    if (this.dashBuffer > 0) this.dashBuffer -= dt;

    if (this.dashBuffer > 0 && p.dashT <= 0 && p.charges > 0) {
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
      if (p.ghostT <= 0) { p.ghostT = 0.016; this.fx.ghost(p.x, p.y, p.r, "#eaf6ff"); }
      if (s.afterburn) {
        p.trailT -= dt;
        if (p.trailT <= 0) { p.trailT = 0.035; this.addZone(p.x, p.y); }
      }
      this.dashStrike();
      if (p.dashT <= 0) {
        p.dashT = 0;
        p.invuln = Math.max(p.invuln, 0.3);
        if (this.dashPops >= 3) this.multiPop(this.dashPops);
        this.dashPops = 0;
        if (s.twin) {
          this.dashId++;
          this.strikeArea(p.x, p.y, 46 * s.sharp, 0.8);
          this.fx.ring(p.x, p.y, "#ff77b2", 8, 64, 0.32, 3);
        }
      }
    } else {
      const k = 1 - Math.exp(-16 * dt);
      p.vx += (ctl.x * s.moveSpeed - p.vx) * k;
      p.vy += (ctl.y * s.moveSpeed - p.vy) * k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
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
      p.chargeFrac += dt / s.recharge;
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
    for (let i = 0; i < this.enemies.length; i++) updateEnemy(this.enemies[i], this, dt);
    this.separate(dt);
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

  dashStrike() {
    const p = this.player;
    const s = this.stats;
    const rad = p.r + 13 * s.sharp;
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

  hitEnemy(e, mult) {
    const p = this.player;
    if (e.dead) return;
    if (e.type === "shell" && e.state !== "open") {
      e.flash = 0.7;
      this.fx.burst(e.x, e.y, "#ffffff", 5, 160);
      this.ev.sfx && this.ev.sfx("clank");
      this.ev.shake && this.ev.shake(2);
      return;
    }
    let dmg = this.stats.dashDamage * mult;
    if (e.type === "lancer" && e.state === "charge") dmg *= 5;
    if (this.stats.exec && !e.boss && e.hp < e.maxHp * 0.3) dmg = e.hp * 10 + 999;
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
    this.score += Math.round(e.score * mult);
    const boss = e.boss;
    this.fx.burst(e.x, e.y, e.color, boss ? 70 : 12, boss ? 540 : 240);
    this.fx.ring(e.x, e.y, e.color, e.r * 0.5, boss ? 300 : 46, boss ? 1.0 : 0.34, boss ? 6 : 3);
    this.fx.ring(e.x, e.y, "#ffffff", e.r * 0.8, boss ? 120 : 26, 0.26, 2.5);
    this.fx.confetti(e.x, e.y, boss ? 40 : 9, e.gold ? ["#ffc93c", "#ffd23f", "#fff3c4", "#ff9f43"] : null);
    this.fx.text(e.x, e.y - e.r - 2, "+" + Math.round(e.score * mult), boss ? "#ffffff" : "#ff9f43", boss ? 26 : 15, { life: 0.6, vy: -78 });
    if (!boss && (this.chain === 3 || this.chain === 5 || this.chain === 8 || this.chain % 10 === 0)) {
      this.fx.text(e.x, e.y - e.r - 28, "POP!", "#ff5c6c", 24, { life: 0.75, vy: -52 });
    }
    this.ev.sfx && this.ev.sfx("kill", { chain: this.chain });
    this.ev.hitstop && this.ev.hitstop(boss ? 0.16 : 0.04);
    this.ev.shake && this.ev.shake(boss ? 18 : 2.6);
    if (byDash) { this.addCharge(1); this.dashPops += 1; }
    if (!boss) {
      this.pops += 1;
      if (this.pops >= this.quota && this.clearDelay <= 0) this.clearDelay = 0.85;
    }
    if (this.chain > 0 && this.chain % 10 === 0) {
      this.fx.text(e.x, e.y - e.r - 12, "x" + mult.toFixed(1), "#ffd23f", 18);
    }
    if (this.chain === 10 && !this.healedThisWave && this.player.hp < this.player.maxHp) {
      this.healedThisWave = true;
      this.player.hp += 1;
      this.fx.text(this.player.x, this.player.y - 30, "+1 HP", "#3ddc84", 17, { life: 0.9, vy: -60 });
      this.fx.ring(this.player.x, this.player.y, "#3ddc84", 12, 70, 0.5, 3);
      this.ev.sfx && this.ev.sfx("heal");
    }
    if (e.type === "splitter" && !boss) {
      for (let i = 0; i < 2; i++) {
        const a = this.time * 2 + i * Math.PI;
        const m = makeEnemy("mini", e.x + Math.cos(a) * 18, e.y + Math.sin(a) * 18, this.wave);
        m.vx = Math.cos(a) * 120;
        m.vy = Math.sin(a) * 120;
        this.enemies.push(m);
      }
    }
    if (this.stats.siphon && this.chain % 12 === 0) this.heal(1);
    if (this.stats.burstChance > 0 && byDash && !boss && chance(this.stats.burstChance)) {
      this.explode(e.x, e.y, 74 + 10 * this.stats.burstLevel, 34 + 14 * this.stats.burstLevel);
    }
    if (boss) {
      this.boss = null;
      this.pops = this.quota;
      this.clearDelay = 1.9;
      this.heal(1);
      this.fx.ring(e.x, e.y, "#ffffff", 30, 480, 1.2, 8);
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
        e.hp -= dmg;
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
        o.hp -= 26;
        o.flash = 1;
        if (o.hp <= 0) this.killEnemy(o, false);
      }
    }
  }

  damagePlayer(n, src) {
    const p = this.player;
    if (this.state !== "run" || this.invincible) return;
    if (p.invuln > 0 || p.dashT > 0) return;
    if (this.stats.windMax > this.windUsed) {
      this.windUsed += 1;
      p.invuln = 2.1;
      p.hp = Math.max(1, p.hp);
      this.fx.ring(p.x, p.y, "#ffd23f", 18, 320, 1.0, 6);
      this.fx.burst(p.x, p.y, "#ffd23f", 34, 360);
      this.ev.sfx && this.ev.sfx("heal");
      this.ev.shake && this.ev.shake(12);
      this.ev.hitstop && this.ev.hitstop(0.09);
      return;
    }
    p.hp -= n;
    p.invuln = 1.4;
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
    p.hp = Math.min(p.maxHp, p.hp + n);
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

  endRun() {
    if (this.state === "over") return;
    this.state = "over";
    this.player.hp = 0;
    this.boss = null;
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
      time: this.runTime
    });
  }

  spawnBullet(x, y, angle, speed, r, life, color) {
    if (this.bullets.length > 420) return;
    this.bullets.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: r || 5,
      life: life || 6,
      color: color || "#ffd23f",
      t: 0
    });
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
      const rr = par + b.r;
      if (dist2(p.x, p.y, b.x, b.y) < rr * rr) {
        arr[i] = arr[arr.length - 1];
        arr.pop();
        this.onParry(b);
      }
    }
  }

  addZone(x, y) {
    this.zones.push({
      x, y, r: 17 + 7 * this.stats.afterburn,
      life: 0.85, max: 0.85,
      dps: 62 * this.stats.afterburn,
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
          e.hp -= z.dps * dt;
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
    return Math.min(13, 5 + Math.ceil(this.wave * 0.9));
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
    for (let attempt = 0; attempt < 10; attempt++) {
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
      if (ok) break;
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
    this.fx.text(p.x, p.y - 34, n + "x POP!", "#ff9f43", 27, { life: 1.0, vy: -66 });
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
      if (!e.boss) e.speed *= 1.2;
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
    const e = makeEnemy(type, x, y, this.wave);
    if (!e) return null;
    if (this.enraged) e.speed *= 1.2;
    if (this.wave === 1) e.speed *= 0.8;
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
    this.pops = 0;
    this.waveTime = 0;
    this.waveSpawned = 0;
    this.spawnTimer = 0.3;
    this.portals.length = 0;
    this.enraged = false;
    this.speedBonus = 0;
    this.healedThisWave = false;
    this.bossWave = n % 5 === 0;
    this.goldRush = !this.bossWave && n % 4 === 3;
    this.rushMax = 19 + Math.min(11, n * 1.5);
    this.rushT = this.rushMax;
    this.quota = this.bossWave ? 1 : 7 + n * 2;
    this.boss = null;
    this.clearDelay = 0;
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
      const pack = Math.min(6, 3 + Math.floor(n / 2));
      for (let i = 0; i < pack; i++) this.spawnAtEdge(this.randomType());
    }
  }

  spawnBoss(n) {
    const idx = Math.floor(n / 5);
    const type = idx % 2 === 1 ? "warden" : "colossus";
    const p = this.player;
    const a = Math.atan2(p.y, p.x) + Math.PI + rand(-0.6, 0.6);
    let x = Math.cos(a) * 380;
    let y = Math.sin(a) * 380;
    const d = Math.hypot(x, y);
    if (d > this.arenaR * 0.72) { x *= this.arenaR * 0.72 / d; y *= this.arenaR * 0.72 / d; }
    const boss = makeEnemy(type, x, y, n);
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
      this.spawnTimer = Math.max(0.22, 0.62 - this.wave * 0.028) * rand(0.85, 1.15);
      this.spawnAtEdge(this.randomType());
    }
  }

  endWave() {
    if (this.state !== "run") return;
    this.state = "draft";
    this.speedBonus = this.enraged ? 0 : Math.round(100 + this.rushT * 14);
    this.score += 60 + this.wave * 25 + this.speedBonus;
    if (this.player.hp < this.player.maxHp) this.player.hp += 1;
    this.chain = 0;
    this.chainTimer = 0;
    this.bullets.length = 0;
    this.zones.length = 0;
    this.enemies.length = 0;
    this.portals.length = 0;
    const p = this.player;
    this.fx.ring(p.x, p.y, "#4c9bff", 20, 260, 0.8, 4);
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

  applyUpgrade(id) {
    const up = upgradeById(id);
    if (!up) return;
    up.apply(this);
    this.recalc();
    if (up.id === "phase" || up.id === "wind") {
      this.player.charges = Math.min(this.stats.maxCharges, this.player.charges + 1);
    }
    if (up.id === "wind") this.windUsed = Math.max(0, this.windUsed - 1);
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