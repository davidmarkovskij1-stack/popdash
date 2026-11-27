import { shuffle } from "./util.js";

export const ICONS = {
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
  focus: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.2"/><path d="M12 2 v3 M12 19 v3 M2 12 h3 M19 12 h3"/>'
};

export const UPGRADES = [
  { id: "edge", icon: "blade", max: 4, color: "#3d8bff", apply: (w) => { w.levels.edge = (w.levels.edge || 0) + 1; } },
  { id: "reach", icon: "arrow", max: 3, color: "#3d8bff", apply: (w) => { w.levels.reach = (w.levels.reach || 0) + 1; } },
  { id: "phase", icon: "core", max: 3, color: "#3ddc84", apply: (w) => { w.levels.phase = (w.levels.phase || 0) + 1; } },
  { id: "flux", icon: "cell", max: 3, color: "#3ddc84", apply: (w) => { w.levels.flux = (w.levels.flux || 0) + 1; } },
  { id: "sharp", icon: "wide", max: 2, color: "#ff77b2", apply: (w) => { w.levels.sharp = (w.levels.sharp || 0) + 1; } },
  { id: "after", icon: "trail", max: 2, color: "#ff9f43", apply: (w) => { w.levels.after = (w.levels.after || 0) + 1; } },
  { id: "burst", icon: "burst", max: 3, color: "#ffd23f", apply: (w) => { w.levels.burst = (w.levels.burst || 0) + 1; } },
  { id: "siphon", icon: "siphon", max: 2, color: "#ff5c6c", apply: (w) => { w.levels.siphon = (w.levels.siphon || 0) + 1; } },
  { id: "slow", icon: "orbit", max: 2, color: "#a06bff", apply: (w) => { w.levels.slow = (w.levels.slow || 0) + 1; } },
  { id: "time", icon: "clock", max: 3, color: "#3ddc84", apply: (w) => { w.levels.time = (w.levels.time || 0) + 1; } },
  { id: "exec", icon: "skull", max: 1, color: "#ff4d6d", apply: (w) => { w.levels.exec = (w.levels.exec || 0) + 1; } },
  { id: "twin", icon: "twin", max: 1, color: "#ff77b2", apply: (w) => { w.levels.twin = (w.levels.twin || 0) + 1; } },
  { id: "bullet", icon: "hourglass", max: 1, color: "#3d8bff", apply: (w) => { w.levels.bullet = (w.levels.bullet || 0) + 1; } },
  { id: "parry", icon: "shield", max: 2, color: "#3d8bff", apply: (w) => { w.levels.parry = (w.levels.parry || 0) + 1; } },
  { id: "swift", icon: "wind", max: 3, color: "#3ddc84", apply: (w) => { w.levels.swift = (w.levels.swift || 0) + 1; } },
  { id: "wind", icon: "siphon", max: 2, color: "#ffd23f", apply: (w) => { w.levels.wind = (w.levels.wind || 0) + 1; } },
  { id: "magnet", icon: "magnet", max: 2, color: "#a06bff", apply: (w) => { w.levels.magnet = (w.levels.magnet || 0) + 1; } },
  { id: "focus", icon: "focus", max: 1, color: "#ffd23f", apply: (w) => { w.levels.focus = 1; } }
];

export function upgradeById(id) {
  for (let i = 0; i < UPGRADES.length; i++) if (UPGRADES[i].id === id) return UPGRADES[i];
  return null;
}

export function makeDraft(world, count) {
  const levels = world.levels;
  const avail = UPGRADES.filter((u) => (levels[u.id] || 0) < u.max);
  if (!avail.length) return [];
  const fresh = shuffle(avail.filter((u) => !levels[u.id]));
  const owned = shuffle(avail.filter((u) => levels[u.id]));
  const out = [];
  if (owned.length && (fresh.length ? Math.random() < 0.7 : true)) out.push(owned.pop());
  if (fresh.length) out.push(fresh.pop());
  const rest = shuffle(owned.concat(fresh));
  while (out.length < count && rest.length) out.push(rest.pop());
  return out.slice(0, Math.min(count, avail.length));
}