import { rand, TAU, PI, clamp, norm, dist, wrapAngle } from "./util.js";

export const ENEMY_DEFS = {
  drifter: { r: 19, hp: 34, speed: 66, dmg: 1, score: 10, color: "#ff6b6b", shape: "orb" },
  skipper: { r: 15, hp: 24, speed: 148, dmg: 1, score: 14, color: "#4ecb71", shape: "tri" },
  spitter: { r: 20, hp: 46, speed: 74, dmg: 1, score: 24, color: "#ffa62b", shape: "diamond" },
  splitter: { r: 23, hp: 48, speed: 74, dmg: 1, score: 22, color: "#b07cff", shape: "hex" },
  shell: { r: 25, hp: 78, speed: 46, dmg: 1, score: 32, color: "#8fa3bd", shape: "shell" },
  bomber: { r: 20, hp: 38, speed: 98, dmg: 1, score: 28, color: "#ff4d6d", shape: "bomb" },
  wisp: { r: 16, hp: 28, speed: 196, dmg: 1, score: 26, color: "#ff8ad8", shape: "wisp" },
  lancer: { r: 21, hp: 64, speed: 78, dmg: 1, score: 34, color: "#35c8e8", shape: "chevron" },
  mini: { r: 11, hp: 12, speed: 150, dmg: 1, score: 6, color: "#ffb26b", shape: "tri" },
  warden: { r: 56, hp: 780, speed: 62, dmg: 1, score: 650, color: "#ff5c8a", shape: "bossWarden", boss: true },
  colossus: { r: 72, hp: 1180, speed: 48, dmg: 1, score: 950, color: "#ffb020", shape: "bossColossus", boss: true }
};

export function makeEnemy(type, x, y, wave) {
  const def = ENEMY_DEFS[type];
  if (!def) return null;
  const w = wave || 1;
  const hpMul = def.boss ? 1 : 1 + (w - 1) * 0.135;
  const spMul = def.boss ? 1 : 1 + Math.min(0.4, (w - 1) * 0.022);
  const e = {
    type: type,
    def: def,
    x: x, y: y,
    vx: 0, vy: 0,
    r: def.r * (def.boss ? 1 : 1 + Math.min(0.18, (w - 1) * 0.008)),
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
    queue: []
  };
  if (def.boss) {
    e.hp = def.hp * (1 + (w <= 5 ? 0 : Math.floor((w - 5) / 5) * 0.55));
    e.maxHp = e.hp;
  }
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

export function updateEnemy(e, w, dt) {
  const p = w.player;
  const d = dist(e.x, e.y, p.x, p.y);
  const slowMul = w.enemySlowMul(e);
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
        if (e.x * e.x + e.y * e.y > w.arenaR * w.arenaR) { e.state = "recover"; e.timer = 1.3; }
      } else {
        e.vx *= 0.9; e.vy *= 0.9;
        if (e.timer <= 0) { e.state = "move"; e.timer = rand(1.4, 2.2); }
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
      const rage = e.hp < e.maxHp * 0.5;
      if (e.attackT <= 0) {
        e.attackT = rage ? 1.75 : 2.45;
        const n = rage ? 18 : 14;
        const off = e.aim;
        for (let i = 0; i < n; i++) {
          const a = off + (i / n) * TAU;
          w.spawnBullet(e.x, e.y, a, 180, 6, 6.5, "#ff77b2");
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
      const rage = e.hp < e.maxHp * 0.5;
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
            w.spawnBullet(e.x, e.y, off + (i / n) * TAU, 150, 7, 7, "#ffc84a");
          }
          if (rage) {
            for (let i = 0; i < n; i++) {
              w.spawnBullet(e.x, e.y, off + ((i + 0.5) / n) * TAU, 95, 7, 6, "#ff8f5e");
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
    default:
      break;
  }

  e.x += e.vx * dt;
  e.y += e.vy * dt;

  if (!e.boss) {
    const lim = w.arenaR - e.r * 0.5;
    const dd = Math.hypot(e.x, e.y);
    if (dd > lim) {
      const k = lim / dd;
      e.x *= k; e.y *= k;
      const nx = e.x / lim, ny = e.y / lim;
      const vn = e.vx * nx + e.vy * ny;
      if (vn > 0) { e.vx -= nx * vn * 1.4; e.vy -= ny * vn * 1.4; }
    }
  }
}