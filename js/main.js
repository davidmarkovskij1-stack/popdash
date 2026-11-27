import { World } from "./world.js";
import { Renderer } from "./render.js";
import { Effects } from "./effects.js";
import { Input } from "./input.js";
import { AudioEngine } from "./audio.js";
import { UI } from "./ui.js";
import { loadProfile, saveProfile, clearProfile, DEFAULTS } from "./save.js";
import { setLang, detectLang, t } from "./i18n.js";
import { clamp, norm, rand, TAU } from "./util.js";

const canvas = document.getElementById("game");
const effects = new Effects();
const renderer = new Renderer(canvas);
const audio = new AudioEngine();
const input = new Input(canvas);
const profile = loadProfile();

const errors = [];
window.addEventListener("error", (e) => errors.push(String(e.message || e.error)));
window.addEventListener("unhandledrejection", (e) => errors.push("promise: " + String(e.reason)));

const game = {
  state: "title",
  world: null,
  profile: profile,
  hitstop: 0,
  slow: 0,
  bot: false,
  simMode: false,
  overTimer: 0,
  pendingOver: null,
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
  banner: (kind, data) => { if (ui && !game.simMode) ui.banner(kind, data); },
  draft: (opts) => {
    if (game.simMode) return;
    game.state = "draft";
    if (ui) ui.openDraft(opts, world.wave);
  },
  gameover: (stats) => {
    if (game.simMode) return;
    onGameOver(stats);
  }
};

const world = new World(ev, effects);
game.world = world;

ui = new UI(game);
game.ui = ui;

function applySettings() {
  const s = profile.settings;
  audio.setVolumes((s.sfx / 100) * 0.9, (s.music / 100) * 0.62);
  audio.setMuted(s.muted);
  effects.setQuality(s.particles ? 1 : 0.3);
  if (renderer) renderer.showAim = s.aim;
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
  if (ui) { ui.applyStaticAll(); ui.updateTitle(profile); if (game.state === "pause" || game.state === "paused") ui.renderPause(); }
  if (game.state === "title") ui.updateTitle(profile);
};

game.toggleLang = function () {
  game.setLang(profile.settings.lang === "ru" ? "en" : "ru");
};

game.toggleMute = function () {
  profile.settings.muted = !profile.settings.muted;
  saveProfile(profile);
  audio.setMuted(profile.settings.muted);
  if (ui) ui.updateMuteButton();
  if (!profile.settings.muted) { audio.ensure(); audio.play("ui"); }
};

game.resetData = function () {
  const keepSettings = profile.settings;
  clearProfile();
  profile.best = 0;
  profile.bestWave = 0;
  profile.kills = 0;
  profile.runs = 0;
  profile.time = 0;
  profile.settings = keepSettings;
  saveProfile(profile);
  if (ui) ui.updateTitle(profile);
  audio.play("ui");
};

game.openHelp = function () {
  game.returnTo = game.state;
  game.state = "help";
  ui.show("help");
  audio.play("ui");
};

game.closeHelp = function () {
  if (game.returnTo === "paused") { game.state = "paused"; ui.show("pause"); }
  else { game.state = "title"; ui.show("title"); }
};

game.openSettings = function (from) {
  game.settingsReturn = from || game.state;
  game.state = "settings";
  ui.show("settings");
};

game.closeSettings = function () {
  const r = game.settingsReturn;
  if (r === "paused") { game.state = "paused"; ui.show("pause"); }
  else if (r === "over") { game.state = "over"; ui.show("over"); }
  else { game.state = "title"; ui.show("title"); ui.updateTitle(profile); }
};

game.startRun = function () {
  audio.ensure();
  if (ui) ui.hide();
  ui.resetHudCache();
  effects.clear();
  game.hitstop = 0;
  game.slow = 0;
  game.overTimer = 0;
  game.pendingOver = null;
  game.state = "run";
  world.startRun();
  renderer.cam.x = 0;
  renderer.cam.y = 0;
  renderer.cam.shake = 0;
  renderer.cam.zoom = 1;
  input.dashBuffer = 0;
  profile.runs += 1;
  saveProfile(profile);
  lastWave = world.wave;
  audio.startMusic(1);
  audio.setIntensity(1);
};

game.pickUpgrade = function (id, idx) {
  world.applyUpgrade(id);
  game.state = "run";
  if (ui) ui.hide();
  world.startNextWave();
  audio.setIntensity(world.wave);
};

game.resume = function () {
  if (game.state !== "paused") return;
  game.state = "run";
  ui.hide();
  audio.play("ui");
};

game.toTitle = function () {
  game.state = "title";
  world.reset();
  effects.clear();
  renderer.cam.x = 0;
  renderer.cam.y = 0;
  renderer.cam.shake = 0;
  if (ui) { ui.show("title"); ui.updateTitle(profile); ui.resetHudCache(); }
  audio.stopMusic();
  audio.play("ui");
};

function onGameOver(stats) {
  game.state = "over";
  audio.stopMusic();
  const record = stats.score > profile.best && stats.score > 0;
  profile.best = Math.max(profile.best, stats.score);
  profile.bestWave = Math.max(profile.bestWave, stats.wave);
  profile.kills += stats.kills;
  profile.time += stats.time;
  saveProfile(profile);
  game.pendingOver = { stats: stats, record: record };
  game.overTimer = 1.35;
}

function pauseGame() {
  if (game.state !== "run") return;
  game.state = "paused";
  ui.show("pause");
  audio.play("ui");
}

input.onPause = function () {
  if (game.state === "run") pauseGame();
  else if (game.state === "paused") game.resume();
  else if (game.state === "help") game.closeHelp();
  else if (game.state === "settings") game.closeSettings();
  else if (game.state === "draft") { /* must choose */ }
};

input.onAnyInput = function () { audio.ensure(); };

window.addEventListener("keydown", (e) => {
  if (e.code === "Enter" || e.code === "NumpadEnter") {
    if (game.state === "title" || game.state === "over") game.startRun();
    else if (game.state === "paused") game.resume();
  }
  if (e.code === "KeyH" && game.state === "title") game.openHelp();
  if (e.code === "KeyR" && (game.state === "over" || game.state === "paused")) game.startRun();
  if (game.state === "draft") {
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= 4) ui.pick(n - 1);
  }
});

window.addEventListener("blur", () => { if (game.state === "run") pauseGame(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden && game.state === "run") pauseGame();
});

function updateViewRadius() {
  const s = renderer.scale * renderer.cam.zoom;
  const half = Math.max(renderer.w, renderer.h) / 2 / s;
  world.viewRadius = Math.min(world.arenaR, half + 40);
}

window.addEventListener("resize", () => {
  renderer.resize();
  world.arenaR = 640;
  updateViewRadius();
});
renderer.setArena(world.arenaR);
updateViewRadius();

function makeCtl() {
  if (game.bot) return botControl();
  const ctl = { x: input.move.x, y: input.move.y, useAim: false, aimX: 0, aimY: 0 };
  const aimReq = input.getAimRequest();
  if (input.isTouch) {
    if (aimReq) {
      const w = renderer.screenToWorld(aimReq.x, aimReq.y);
      ctl.useAim = true; ctl.aimX = w.x; ctl.aimY = w.y;
    }
  } else if (profile.settings.aim && input.pointer.active) {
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


  if (game.pendingOver && game.state === "over") {
    game.overTimer -= raw;
    if (game.overTimer <= 0) {
      ui.showGameOver(game.pendingOver.stats, profile, game.pendingOver.record);
      game.pendingOver = null;
    }
  }

  renderer.mouse = input.pointer.kind === "mouse" && input.pointer.active && !input.isTouch && game.state === "run" ? { x: input.pointer.x, y: input.pointer.y, kind: "mouse" } : null;
  renderer.update(raw, world, game);
  if (game.state === "title" || game.state === "help" || game.state === "settings") {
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
setLang(profile.settings.lang || detectLang());
ui.applyStaticAll();
ui.updateTitle(profile);
ui.show("title");
audio.setVolumes((profile.settings.sfx / 100) * 0.9, (profile.settings.music / 100) * 0.62);
audio.setMuted(profile.settings.muted);

const params = new URLSearchParams(location.search);
if (params.get("bot") === "1") {
  game.bot = true;
  game.startRun();
}

window.__VS = {
  game: game,
  world: world,
  ui: ui,
  renderer: renderer,
  effects: effects,
  audio: audio,
  input: input,
  profile: profile,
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
        if (!opts.length) {
          world.startNextWave();
        } else {
          let pick = opts[0];
          if (pickMode === "random") pick = opts[Math.floor(Math.random() * opts.length)];
          world.applyUpgrade(pick.id);
          world.startNextWave();
        }
      }
      world.update(STEP, botControl());
      game.hitstop = 0;
      game.slow = 0;
    }
    game.simMode = false;
    return this.info();
  }
};

requestAnimationFrame(frame);