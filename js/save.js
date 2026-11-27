const KEY = "popdash.save.v2";

export const DEFAULTS = {
  best: 0,
  bestWave: 0,
  kills: 0,
  runs: 0,
  time: 0,
  seenTutorial: false,
  settings: {
    lang: null,
    sfx: 70,
    music: 42,
    shake: true,
    particles: true,
    scan: true,
    aim: true,
    muted: false
  }
};

function clone(o) {
  return JSON.parse(JSON.stringify(o));
}

export function loadProfile() {
  const out = clone(DEFAULTS);
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return out;
    const p = JSON.parse(raw);
    if (p && typeof p === "object") {
      out.best = Number(p.best) || 0;
      out.bestWave = Number(p.bestWave) || 0;
      out.kills = Number(p.kills) || 0;
      out.runs = Number(p.runs) || 0;
      out.time = Number(p.time) || 0;
      out.seenTutorial = !!p.seenTutorial;
      if (p.settings && typeof p.settings === "object") {
        const s = p.settings;
        if (s.lang === "ru" || s.lang === "en") out.settings.lang = s.lang;
        if (typeof s.sfx === "number") out.settings.sfx = Math.max(0, Math.min(100, s.sfx));
        if (typeof s.music === "number") out.settings.music = Math.max(0, Math.min(100, s.music));
        if (typeof s.shake === "boolean") out.settings.shake = s.shake;
        if (typeof s.particles === "boolean") out.settings.particles = s.particles;
        if (typeof s.scan === "boolean") out.settings.scan = s.scan;
        if (typeof s.aim === "boolean") out.settings.aim = s.aim;
        if (typeof s.muted === "boolean") out.settings.muted = s.muted;
      }
    }
  } catch (e) {
    return out;
  }
  return out;
}

export function saveProfile(p) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
    return true;
  } catch (e) {
    return false;
  }
}

export function clearProfile() {
  try {
    localStorage.removeItem(KEY);
  } catch (e) {
    /* ignore */
  }
}