import { t, applyStatic, getLang } from "./i18n.js";
import { ICONS } from "./upgrades.js";
import { fmt, fmtTime, clamp } from "./util.js";
import { saveProfile } from "./save.js";

const $ = function (id) { return document.getElementById(id); };

export class UI {
  constructor(game) {
    this.game = game;
    this.current = null;
    this.draftOpts = [];
    this.draftLocked = false;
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
    this.touch = ("ontouchstart" in window) || navigator.maxTouchPoints > 0;
    this.refs = {
      hud: $("hud"),
      lives: $("lives"),
      charges: $("charges"),
      score: $("score"),
      best: $("best"),
      goalLabel: document.querySelector(".goal-label"),
      goalNum: $("goal-num"),
      goalFill: $("goal-fill"),
      goalSub: $("goal-sub"),
      combo: $("combo"),
      comboX: $("combo-x"),
      comboFill: $("combo-fill"),
      chainNum: $("chain-num"),
      boss: $("boss"),
      bossName: $("boss-name"),
      bossHp: $("boss-hp"),
      bossFill: $("boss-fill"),
      mute: $("btn-mute"),
      coach: $("coach"),
      coachKey: $("coach-key"),
      coachTitle: $("coach-title"),
      coachSub: $("coach-sub"),
      screens: Array.prototype.slice.call(document.querySelectorAll(".screen")),
      tBest: $("t-best"),
      tWave: $("t-wave"),
      tKills: $("t-kills"),
      overScore: $("over-score"),
      overRecord: $("over-record"),
      overStats: $("over-stats"),
      overTag: $("over-tag"),
      pauseStats: $("pause-stats"),
      draftWave: $("draft-wave"),
      langBtn: $("btn-lang"),
      stick: $("stick")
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
    click("btn-help", () => this.game.openHelp());
    click("btn-settings", () => this.game.openSettings("title"));
    click("btn-lang", () => this.game.toggleLang());
    click("btn-fullscreen", () => this.toggleFullscreen());
    click("btn-retry", () => this.game.startRun());
    click("btn-menu", () => this.game.toTitle());
    click("btn-mute", () => this.game.toggleMute());
    click("btn-reset", () => {
      this.game.resetData();
      const b = $("btn-reset");
      if (b) {
        const old = b.textContent;
        b.textContent = t("resetConfirm");
        setTimeout(() => { b.textContent = t("resetData"); }, 1400);
        void old;
      }
    });
    const acts = {
      resume: () => this.game.resume(),
      restart: () => this.game.startRun(),
      quit: () => this.game.toTitle(),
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
      });
    }
    this.cardsEl.addEventListener("click", (e) => {
      const card = e.target.closest ? e.target.closest(".card") : null;
      if (!card) return;
      this.pick(Number(card.getAttribute("data-idx")));
    });
    this.cardsEl.addEventListener("mouseover", (e) => {
      const card = e.target.closest ? e.target.closest(".card") : null;
      if (card && this.game.sfx) this.game.sfx("ui");
    });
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
    seg("seg-particles", "particles");
    seg("seg-aim", "aim");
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

  toggleFullscreen() {
    this.game.sfx("ui");
    try {
      if (!document.fullscreenElement) {
        if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
      } else if (document.exitFullscreen) {
        document.exitFullscreen();
      }
    } catch (e) { /* ignore */ }
  }

  show(name) {
    this.current = name;
    for (let i = 0; i < this.refs.screens.length; i++) {
      const s = this.refs.screens[i];
      s.classList.toggle("on", s.getAttribute("data-screen") === name);
    }
    const hudOn = name === null || name === "draft" || name === "pause";
    if (this.refs.hud) this.refs.hud.classList.toggle("on", hudOn);
    if (name !== "run") this.hideCoach();
    if (name === "settings") this.syncSettings();
    if (name === "pause") this.renderPause();
    if (name !== "draft") this.draftLocked = false;
  }

  hide() { this.show(null); }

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
    const m = this.game.profile.settings.muted;
    this.refs.mute.textContent = m ? "\u266A" : "\u266B";
    this.refs.mute.classList.toggle("muted", m);
    this.refs.mute.setAttribute("aria-pressed", m ? "true" : "false");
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
    setSeg("seg-particles", s.particles);
    setSeg("seg-aim", s.aim);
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
      main = t("bossIncoming", { name: t(d.name === "warden" ? "bossWarden" : "bossColossus") });
      sub = t("bossIncomingSub");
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
    const p = world.player;
    if (this.coachStep === 0) {
      if (!this.coachAnchor) this.coachAnchor = { x: p.x, y: p.y, t: world.runTime };
      if (world.runTime - this.coachAnchor.t > 4.5 || Math.hypot(p.x - this.coachAnchor.x, p.y - this.coachAnchor.y) > 90) {
        this.coachStep = 1;
        this.coachT = world.runTime;
      }
      this.setCoach(t("coachMove"), t("coachMoveSub"), this.touch ? "\u2190\u2191\u2193\u2192" : "WASD");
      return;
    }
    if (this.coachStep === 1) {
      if (world.kills >= 1) { this.coachStep = 2; this.coachT = world.runTime; }
      this.setCoach(t("coachDash"), t("coachDashSub"), this.touch ? "TAP" : "SPACE");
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
    if (this.refs.hud) this.refs.hud.classList.add("on");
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
      for (let i = 0; i < hearts.length; i++) hearts[i].classList.toggle("off", i >= p.hp);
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

    const score = Math.round(world.score);
    if (this.hudCache.score !== score) {
      this.refs.score.textContent = fmt(score);
      this.hudCache.score = score;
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
      let sub = t("level") + " " + world.wave;
      if (!bossWave) {
        if (world.enraged) sub += " \u00b7 " + t("enragedShort");
        else sub += " \u00b7 0:" + String(secs).padStart(2, "0");
        if (world.goldRush) sub += " \u00b7 " + t("goldShort");
      }
      this.refs.goalSub.textContent = sub;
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
        this.refs.bossName.textContent = t(boss.type === "warden" ? "bossWarden" : "bossColossus");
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
    this.livesCount = -1;
    this.chargesCount = -1;
    this.coachCache = "";
    this.coachAnchor = null;
    this.coachT = 0;
    this.coachStep = this.game.profile.seenTutorial ? 3 : 0;
    this.hideCoach();
  }

  openDraft(options, wave) {
    this.draftOpts = options || [];
    this.draftLocked = false;
    this.refs.draftWave.textContent = t("draftWave", { n: wave }) + (this.game.world.speedBonus ? "  +" + fmt(this.game.world.speedBonus) : "");
    let html = "";
    for (let i = 0; i < this.draftOpts.length; i++) {
      const up = this.draftOpts[i];
      const lvl = this.game.world.levels[up.id] || 0;
      const isNew = lvl === 0;
      let pips = "";
      for (let k = 0; k < up.max; k++) pips += '<i class="' + (k < lvl ? "on" : "") + '"></i>';
      const icon = ICONS[up.icon] || ICONS.core;
      html += '<button class="card" data-idx="' + i + '">' +
        '<span class="ckey">' + (i + 1) + '</span>' +
        '<div class="cicon" style="color:' + up.color + '">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + icon + '</svg></div>' +
        '<div class="cname">' + t("up_" + up.id + "_n") + '</div>' +
        '<div class="cdesc">' + t("up_" + up.id + "_d") + '</div>' +
        '<div class="cfoot"><div class="pips">' + pips + '</div><div class="ctag ' + (isNew ? "new" : "") + '">' + (isNew ? t("newTag") : t("lvl") + " " + (lvl + 1)) + '</div></div>' +
        '</button>';
    }
    this.cardsEl.innerHTML = html;
    this.hideCoach();
    this.show("draft");
  }

  pick(idx) {
    if (this.current !== "draft" || this.draftLocked) return false;
    const up = this.draftOpts[idx];
    if (!up) return false;
    this.draftLocked = true;
    const card = this.cardsEl.children[idx];
    if (card) card.classList.add("picked");
    this.game.pickUpgrade(up.id, idx);
    return true;
  }

  renderPause() {
    const w = this.game.world;
    this.refs.pauseStats.innerHTML =
      '<div><span>' + t("score") + '</span><b>' + fmt(w.score) + '</b></div>' +
      '<div><span>' + t("waveShort") + '</span><b>' + w.wave + '</b></div>' +
      '<div><span>' + t("kills") + '</span><b>' + fmt(w.kills) + '</b></div>';
  }

  showGameOver(stats, profile, record) {
    this.hideCoach();
    this.refs.overTag.textContent = t("runEnded");
    this.refs.overScore.textContent = fmt(stats.score);
    this.refs.overRecord.classList.toggle("on", !!record);
    this.refs.overStats.innerHTML =
      '<div><span>' + t("waveShort") + '</span><b>' + stats.wave + '</b></div>' +
      '<div><span>' + t("kills") + '</span><b>' + fmt(stats.kills) + '</b></div>' +
      '<div><span>' + t("combo") + '</span><b>x' + fmt(stats.maxChain) + '</b></div>' +
      '<div><span>' + t("time") + '</span><b>' + fmtTime(stats.time) + '</b></div>';
    this.updateTitle(profile);
    this.show("over");
  }

  updateTitle(profile) {
    if (this.refs.tBest) this.refs.tBest.textContent = fmt(profile.best);
    if (this.refs.tWave) this.refs.tWave.textContent = String(profile.bestWave);
    if (this.refs.tKills) this.refs.tKills.textContent = fmt(profile.kills);
  }
}
