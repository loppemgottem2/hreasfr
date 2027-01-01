// Everything that can be picked up, thrown, fired, swung or shoved around.
import { M } from './map.js';

// Guns: m = bullet mass (g), v = muzzle velocity (m/s). Together they decide what a bullet gets through. hole = the hole it
// leaves in things, wound = in a body (radius, m). burst = how often it tears out a whole chunk, and how big.
export const GUNS = {
  pistol: { m: 8, v: 360, dmg: 34, rate: 0.26, mag: 12, res: 24, spread: 0.012, kick: 3.2, loud: 22, hole: 0.03, wound: 0.034, burst: [0.08, 0.05] },
  smg: { m: 8, v: 400, dmg: 24, rate: 0.085, mag: 28, res: 56, spread: 0.03, kick: 1.5, loud: 24, hole: 0.027, wound: 0.032, burst: [0.06, 0.05], auto: 1 },
  shotgun: { m: 3.5, v: 400, dmg: 17, rate: 0.85, mag: 6, res: 12, spread: 0.055, kick: 11, loud: 34, hole: 0.024, wound: 0.03, burst: [0.2, 0.065], pellets: 8 },
  sawnoff: { m: 3.5, v: 360, dmg: 16, rate: 0.42, mag: 2, res: 14, spread: 0.12, kick: 14, loud: 34, hole: 0.024, wound: 0.03, burst: [0.2, 0.065], pellets: 10 },
  revolver: { m: 15.5, v: 440, dmg: 72, rate: 0.52, mag: 6, res: 12, spread: 0.008, kick: 7, loud: 30, hole: 0.042, wound: 0.054, burst: [0.5, 0.085] },
  rifle: { m: 4, v: 900, dmg: 40, rate: 0.115, mag: 30, res: 30, spread: 0.014, kick: 2.2, loud: 34, hole: 0.032, wound: 0.042, burst: [0.35, 0.075], auto: 1 },
  sniper: { m: 11, v: 980, dmg: 150, rate: 1.25, mag: 5, res: 10, spread: 0.001, kick: 12, loud: 42, hole: 0.05, wound: 0.066, burst: [0.85, 0.11] },
};
// Melee: kind is the mark it leaves (3 cut, 4 bruise), gate is the damage it does to boards (45 breaks
// one) and doors (75): an axe chops through in no time, a crowbar soon, a hammer slowly, a gun butt hardly ever.
export const MELEE = {
  axe: { dmg: 56, kind: 3, r: 0.12, time: 0.52, tip: 0.5, metal: true, gate: 45 },
  machete: { dmg: 45, kind: 3, r: 0.13, time: 0.38, tip: 0.5, metal: true, gate: 11 },
  bat: { dmg: 31, kind: 4, r: 0.11, time: 0.42, tip: 0.55, gate: 7 },
  crowbar: { dmg: 30, kind: 4, r: 0.085, time: 0.44, tip: 0.46, metal: true, gate: 22 },
  hammer: { dmg: 28, kind: 4, r: 0.065, time: 0.34, tip: 0.26, metal: true, gate: 9 },
  wrench: { dmg: 27, kind: 4, r: 0.07, time: 0.36, tip: 0.3, metal: true, gate: 6 },
  pan: { dmg: 24, kind: 4, r: 0.12, time: 0.4, tip: 0.34, metal: true, gate: 4 },
  pipe: { dmg: 29, kind: 4, r: 0.09, time: 0.44, tip: 0.5, metal: true, gate: 9 },
  shovel: { dmg: 40, kind: 3, r: 0.12, time: 0.56, tip: 0.75, metal: true, gate: 14 },
  plank: { dmg: 14, kind: 4, r: 0.12, time: 0.64, tip: 0.7, gate: 3 },
};
// Swung in the hand, anything hard hurts: a gun butt or barrel, a tin, a bottle, a box. dmg as for melee; where it hits from
// is worked out from its shape below. Every gun hurts as much as a pistol whipping. Things picked up in both arms (big) hit with their own weight.
export const BLUNT = {
  pistol: { dmg: 24, gate: 2 }, revolver: { dmg: 24, gate: 2.5 }, smg: { dmg: 24, gate: 2.5 }, sawnoff: { dmg: 24, gate: 3 }, shotgun: { dmg: 24, gate: 4 }, rifle: { dmg: 24, gate: 4 }, sniper: { dmg: 24, gate: 3 },
  ammo: { dmg: 22, gate: 4 }, medkit: { dmg: 14, gate: 1 }, bottle: { dmg: 20, gate: 1 }, can: { dmg: 15, gate: 1.5 }, soda: { dmg: 13, gate: 1 }, bandage: { dmg: 9, gate: 0.2 },
};
// How heavy a thing feels in the hand, in kilos on the end of the arm: a bit for what is really heavy, a touch for metal and
// the like, nothing for the rest.
export const HEFT = { plank: 1.6, axe: 1, shovel: 1, crowbar: 1, pipe: 1, wrench: 0.5, hammer: 0.5, pan: 0.6, bat: 0.4, machete: 0.2 };
export const FRAIL = { plank: 8 }; // how many blows it takes before it snaps in the hand
export const MARKS = 6; // cracks a window pane can show at once
export const FIST = { dmg: 9, kind: 4, r: 0.085, time: 0.32, gate: 1.5 };
export const KICK = { dmg: 15, kind: 4, r: 0.11, gate: 16 };
// Supplies: how much they mend and how many wounds they close.
export const HEAL = { medkit: { hp: 60, n: 5 }, bandage: { hp: 25, n: 2 }, soda: { hp: 8, n: 0 } };

const dk = 0x2f3236, md = 0x5b6167, wd = 0x9a6238, st = 0xb9bfc2, RD = 0xc9312b, WH = 0xf0efeb;
// boxes: [cx,cy,cz, sx,sy,sz, colour, shape, taper]; shape 1 = upright cylinder, 2 = along x, 3 = along z.
// grip = where the hand holds it, muzzle = where shots leave, big = grabbed and dragged rather than carried
export const DEF = {
  pistol: { mass: 1.2, mat: M.METAL, grip: [0, -0.04, 0.07], muzzle: [0, 0.035, -0.16], boxes: [[0, 0.035, -0.03, 0.038, 0.046, 0.24, dk], [0, 0.034, -0.151, 0.018, 0.018, 0.012, md, 3], [0, -0.04, 0.06, 0.034, 0.12, 0.055, wd], [0, -0.004, 0.01, 0.014, 0.034, 0.055, md], [0, 0.063, 0.07, 0.01, 0.012, 0.014, md]] },
  revolver: { mass: 1.4, mat: M.METAL, grip: [0, -0.045, 0.1], muzzle: [0, 0.04, -0.21], boxes: [[0, 0.043, -0.1, 0.026, 0.026, 0.22, st, 3], [0, 0.024, -0.07, 0.02, 0.02, 0.15, st], [0, 0.026, 0.04, 0.062, 0.062, 0.08, 0x9aa1a5, 3], [0, -0.045, 0.1, 0.034, 0.13, 0.055, 0x6b3d22], [0, 0.03, 0.09, 0.03, 0.05, 0.04, st]] },
  smg: { mass: 2, mat: M.METAL, grip: [0, -0.05, 0.09], muzzle: [0, 0.026, -0.26], boxes: [[0, 0.026, 0, 0.052, 0.075, 0.34, dk], [0, 0.026, -0.21, 0.024, 0.024, 0.1, md, 3], [0, -0.11, -0.03, 0.032, 0.2, 0.045, md], [0, -0.055, 0.09, 0.034, 0.11, 0.045, dk], [0, 0.026, 0.22, 0.022, 0.045, 0.11, 0xd6a02f]] },
  shotgun: { mass: 3, mat: M.METAL, grip: [0, -0.03, 0.14], muzzle: [0, 0.035, -0.46], boxes: [[0, 0.038, -0.18, 0.03, 0.03, 0.56, dk, 3], [0, 0.006, -0.16, 0.026, 0.026, 0.42, md, 3], [0, 0.004, -0.2, 0.046, 0.042, 0.18, wd], [0, 0.026, 0.1, 0.044, 0.07, 0.19, md], [0, -0.025, 0.29, 0.038, 0.095, 0.23, wd]] },
  sawnoff: { mass: 2.2, mat: M.METAL, grip: [0, -0.035, 0.11], muzzle: [0, 0.03, -0.22], boxes: [[-0.017, 0.032, -0.08, 0.032, 0.032, 0.28, st, 3], [0.017, 0.032, -0.08, 0.032, 0.032, 0.28, st, 3], [0, 0.004, -0.08, 0.05, 0.035, 0.18, wd], [0, 0.022, 0.09, 0.05, 0.06, 0.08, md], [0, -0.035, 0.15, 0.036, 0.1, 0.09, wd]] },
  rifle: { mass: 3.2, mat: M.METAL, grip: [0, -0.045, 0.1], muzzle: [0, 0.04, -0.48], boxes: [[0, 0.034, 0, 0.046, 0.08, 0.38, 0x59664a], [0, 0.042, -0.33, 0.022, 0.022, 0.32, dk, 3], [0, 0.034, -0.24, 0.044, 0.055, 0.14, 0x59664a], [0, -0.085, -0.04, 0.032, 0.16, 0.06, dk], [0, -0.05, 0.11, 0.034, 0.1, 0.045, dk], [0, 0.016, 0.28, 0.038, 0.09, 0.2, 0x59664a], [0, 0.095, 0, 0.022, 0.04, 0.1, dk]] },
  sniper: { mass: 4, mat: M.METAL, grip: [0, -0.035, 0.16], muzzle: [0, 0.035, -0.66], boxes: [[0, 0.036, -0.33, 0.026, 0.026, 0.68, dk, 3], [0, 0.036, -0.64, 0.038, 0.038, 0.06, dk, 3], [0, 0.01, 0.02, 0.044, 0.07, 0.42, 0x7b4a2a], [0, -0.025, 0.31, 0.042, 0.11, 0.24, 0x7b4a2a], [0, 0.1, 0.02, 0.042, 0.042, 0.24, dk, 3], [0, 0.1, -0.11, 0.054, 0.054, 0.04, 0x7fb0c0, 3]] },
  axe: { mass: 3, mat: M.METAL, grip: [0, -0.2, 0], boxes: [[0, -0.02, 0, 0.034, 0.66, 0.04, wd], [0, 0.26, -0.05, 0.038, 0.12, 0.16, RD], [0, 0.26, -0.145, 0.022, 0.18, 0.05, 0xdde2e4]] },
  machete: { mass: 1.4, mat: M.METAL, grip: [0, -0.21, 0], boxes: [[0, -0.2, 0, 0.03, 0.15, 0.036, dk], [0, 0.09, -0.012, 0.01, 0.42, 0.06, 0xd6dbdd], [0, 0.31, -0.022, 0.01, 0.05, 0.036, 0xd6dbdd]] },
  bat: { mass: 2, mat: M.WOOD, grip: [0, -0.27, 0], boxes: [[0, -0.24, 0, 0.034, 0.26, 0.034, 0x3a3a3e, 1], [0, 0.09, 0, 0.036, 0.42, 0.036, 0xd2a267, 1, 1.75], [0, 0.31, 0, 0.063, 0.03, 0.063, 0xd2a267, 1, 0.8]] },
  crowbar: { mass: 3.2, mat: M.METAL, grip: [0, -0.18, 0], boxes: [[0, 0, 0, 0.026, 0.56, 0.026, 0x2f6fa8, 1], [0, 0.28, -0.04, 0.026, 0.032, 0.1, 0x2f6fa8], [0, 0.262, -0.095, 0.034, 0.05, 0.02, st]] },
  hammer: { mass: 1.8, mat: M.METAL, grip: [0, -0.1, 0], boxes: [[0, -0.03, 0, 0.028, 0.28, 0.032, wd], [0, 0.12, -0.02, 0.036, 0.04, 0.1, st], [0, 0.12, -0.075, 0.044, 0.044, 0.03, st, 3], [0, 0.125, 0.05, 0.03, 0.02, 0.06, st]] },
  wrench: { mass: 2, mat: M.METAL, grip: [0, -0.12, 0], boxes: [[0, -0.02, 0, 0.02, 0.32, 0.036, RD], [0, 0.17, 0, 0.026, 0.07, 0.08, st], [0, 0.22, -0.028, 0.026, 0.05, 0.026, st], [0, 0.22, 0.028, 0.026, 0.05, 0.026, st]] },
  pan: { mass: 2.4, mat: M.METAL, grip: [0, -0.17, 0], boxes: [[0, -0.12, 0, 0.022, 0.24, 0.032, dk], [0, 0.12, 0, 0.032, 0.27, 0.27, 0x3f444a, 2], [-0.018, 0.12, 0, 0.004, 0.24, 0.24, 0x23262a, 2]] },
  pipe: { mass: 3.4, mat: M.METAL, grip: [0, -0.22, 0], boxes: [[0, 0, 0, 0.034, 0.7, 0.034, 0x9aa1a5, 1], [0, 0.33, 0, 0.05, 0.06, 0.05, 0x858c91, 1], [0, -0.33, 0, 0.046, 0.04, 0.046, 0x858c91, 1]] },
  shovel: { mass: 3, mat: M.METAL, grip: [0, -0.3, 0], boxes: [[0, -0.08, 0, 0.03, 0.88, 0.03, wd, 1], [0, 0.48, 0, 0.2, 0.28, 0.02, 0x6a7278], [0, -0.53, 0, 0.12, 0.03, 0.03, RD]] },
  plank: { mass: 6.5, mat: M.WOOD, grip: [0, -0.35, 0], boxes: [[0, 0, 0, 0.2, 1.7, 0.045, 0xb9854f]] },
  ammo: { mass: 1.2, mat: M.METAL, grip: [0, 0.06, 0.05], boxes: [[0, 0, 0, 0.2, 0.12, 0.12, 0x5c6b3c], [0, 0.064, 0, 0.21, 0.014, 0.13, 0x47532e], [0, 0, 0.061, 0.11, 0.05, 0.004, 0xe8c04a]] },
  medkit: { mass: 1, mat: M.CLOTH, grip: [0, 0.08, 0], boxes: [[0, 0, 0, 0.26, 0.17, 0.1, WH], [0, 0, 0.051, 0.09, 0.028, 0.004, RD], [0, 0, 0.051, 0.028, 0.09, 0.004, RD], [0, 0, -0.051, 0.09, 0.028, 0.004, RD], [0, 0, -0.051, 0.028, 0.09, 0.004, RD], [0, 0.095, 0, 0.09, 0.02, 0.03, RD]] },
  bandage: { mass: 0.4, mat: M.CLOTH, grip: [0, 0, 0.03], round: 1, boxes: [[0, 0, 0, 0.09, 0.07, 0.09, WH, 1], [0, 0, 0, 0.092, 0.018, 0.092, 0xe9d6a8, 1]] },
  soda: { mass: 0.4, mat: M.METAL, grip: [0, 0, 0.025], round: 1, boxes: [[0, 0, 0, 0.066, 0.12, 0.066, 0x3f7fc0, 1], [0, 0.063, 0, 0.056, 0.008, 0.056, 0xd0d5d6, 1]] },
  can: { mass: 0.5, mat: M.METAL, grip: [0, 0, 0.03], round: 1, boxes: [[0, 0, 0, 0.08, 0.11, 0.08, 0xd8752f, 1], [0, 0.058, 0, 0.076, 0.008, 0.076, 0xd0d5d6, 1], [0, 0, 0, 0.082, 0.04, 0.082, WH, 1]] },
  bottle: { mass: 0.6, mat: M.GLASS, grip: [0, 0.04, 0.02], round: 1, boxes: [[0, -0.05, 0, 0.076, 0.18, 0.076, 0x4f8f62, 1], [0, 0.06, 0, 0.076, 0.05, 0.076, 0x4f8f62, 1, 0.4], [0, 0.12, 0, 0.03, 0.08, 0.03, 0x4f8f62, 1], [0, -0.05, 0, 0.078, 0.07, 0.078, 0xe8dfc4, 1]] },
  crate: { mass: 14, big: 1, mat: M.WOOD, boxes: [[0, 0, 0, 0.54, 0.54, 0.54, 0xc69a63], ...[-1, 1].flatMap(s => [[0, s * 0.25, 0, 0.58, 0.07, 0.58, 0xa87a45], [s * 0.26, 0, 0.26, 0.07, 0.5, 0.07, 0xa87a45], [s * 0.26, 0, -0.26, 0.07, 0.5, 0.07, 0xa87a45]])] },
  barrel: { mass: 18, big: 1, mat: M.METAL, round: 1, boom: 1, boxes: [[0, 0, 0, 0.5, 0.8, 0.5, RD, 1], [0, 0.2, 0, 0.53, 0.04, 0.53, 0xa32823, 1], [0, -0.2, 0, 0.53, 0.04, 0.53, 0xa32823, 1], [0, 0, 0, 0.504, 0.14, 0.504, 0xe5b53a, 1], [0.12, 0.405, 0, 0.07, 0.02, 0.07, dk, 1]] },
  jerry: { mass: 6, big: 1, mat: M.METAL, boom: 1, boxes: [[0, 0, 0, 0.16, 0.36, 0.28, RD], [0, 0.2, 0.04, 0.03, 0.06, 0.16, 0xa32823], [0, 0.2, -0.1, 0.05, 0.08, 0.05, dk, 1], [0.081, 0, 0, 0.004, 0.24, 0.16, 0xa32823], [-0.081, 0, 0, 0.004, 0.24, 0.16, 0xa32823]] },
  tyre: { mass: 7, big: 1, mat: M.RUBBER, round: 1, boxes: [[0, 0, 0, 0.6, 0.18, 0.6, 0x2a2c30, 1], [0, 0, 0, 0.36, 0.184, 0.36, 0x17181a, 1], [0, 0.06, 0, 0.56, 0.08, 0.56, 0x34373b, 1]] },
  chair: { mass: 4, big: 1, mat: M.WOOD, boxes: [[0, -0.02, 0, 0.4, 0.04, 0.4, WH], [0, 0.24, 0.18, 0.4, 0.34, 0.04, WH], ...[-1, 1].flatMap(a => [-1, 1].map(b => [a * 0.17, -0.23, b * 0.17, 0.032, 0.4, 0.032, md, 1])), [-0.17, 0.05, 0.18, 0.03, 0.14, 0.03, md], [0.17, 0.05, 0.18, 0.03, 0.14, 0.03, md]] },
  carton: { mass: 3, big: 1, mat: M.CLOTH, boxes: [[0, 0, 0, 0.46, 0.36, 0.4, 0xd0a56c], [0, 0.181, 0, 0.09, 0.004, 0.404, 0xe9d6a8], [0, 0.02, 0.201, 0.09, 0.32, 0.004, 0xe9d6a8]] },
  cone: { mass: 1.6, big: 1, mat: M.RUBBER, boxes: [[0, -0.27, 0, 0.36, 0.035, 0.36, 0xd8602b], [0, 0, 0, 0.25, 0.52, 0.25, 0xe8692c, 1, 0.2], [0, 0.02, 0, 0.18, 0.11, 0.18, WH, 1, 0.76]] },
  bin: { mass: 6, big: 1, mat: M.METAL, round: 1, boxes: [[0, 0, 0, 0.42, 0.68, 0.42, WH, 1, 1.12], [0, 0.35, 0, 0.5, 0.05, 0.5, 0x3a3f45, 1], [0, -0.32, 0, 0.44, 0.04, 0.44, 0x3a3f45, 1]] },
};
// The two halves of a snapped board, broken a little past the hand. Rubbish: they lie there, get kicked about, and cannot
// be taken hold of. Shape 9 is a jagged end at the top, -9 one at the bottom, and the two fit each other.
const SNAP = 0.08; Object.assign(DEF, Object.fromEntries([['plankA', -0.85, SNAP, 9], ['plankB', SNAP, 0.85, -9]].map(([k, a, b, s]) => [k, { mass: (b - a) * 3.8, mat: M.WOOD, scrap: 1, boxes: [[0, (a + b) / 2, 0, 0.2, b - a, 0.045, 0xb9854f, s]] }])));
export const PIECES = { plank: ['plankA', 'plankB'] };
export const KINDS = Object.keys(DEF);
export const NAMES = { smg: 'submachine gun', sawnoff: 'sawn-off', plank: 'board', soda: 'soda can', can: 'tin' };
for (const k of KINDS) {
  const d = DEF[k], lo = [9, 9, 9], hi = [-9, -9, -9];
  for (const b of d.boxes) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], b[i] - b[i + 3] / 2); hi[i] = Math.max(hi[i], b[i] + b[i + 3] / 2); }
  d.half = [0, 1, 2].map(i => Math.max(0.025, (hi[i] - lo[i]) / 2));
  d.off = [0, 1, 2].map(i => (hi[i] + lo[i]) / 2);
  // Recentre on the middle so the physics box and the picture line up.
  for (const b of d.boxes) for (let i = 0; i < 3; i++) b[i] -= d.off[i];
  for (const p of [d.grip, d.muzzle]) if (p) for (let i = 0; i < 3; i++) p[i] -= d.off[i];
  d.rad = Math.hypot(...d.half);
  d.weapon = k in GUNS || (k in MELEE && k !== 'plank');
  if (BLUNT[k]) { const g = d.grip, far = [0, 1, 2].map(i => (k in GUNS && i === 2 ? -d.half[2] : 0) - g[i] * (k in GUNS && i === 1 ? 0 : 1)); Object.assign(BLUNT[k], { kind: 4, r: Math.min(0.1, 0.05 + d.rad * 0.15), time: 0.38, metal: d.mat === M.METAL, wide: k in GUNS ? 0.05 : Math.min(...d.half) + 0.03, at: k in GUNS ? [0, d.muzzle[1] - g[1], -d.half[2] - g[2]] : far }); }
}
