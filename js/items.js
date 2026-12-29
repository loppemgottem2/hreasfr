// Everything that can be picked up, thrown, fired or swung.
import { M } from './map.js';

// Guns: m = bullet mass (g), v = muzzle velocity (m/s). Together they decide what a bullet gets through.
export const GUNS = {
  pistol: { m: 8, v: 360, dmg: 34, rate: 0.26, mag: 12, res: 24, spread: 0.012, kick: 0.16, loud: 16, hole: 0.045 },
  smg: { m: 8, v: 400, dmg: 24, rate: 0.085, mag: 28, res: 56, spread: 0.03, kick: 0.07, loud: 17, hole: 0.04, auto: 1 },
  shotgun: { m: 3.5, v: 400, dmg: 17, rate: 0.85, mag: 6, res: 12, spread: 0.06, kick: 0.42, loud: 24, hole: 0.036, pellets: 8 },
  revolver: { m: 15.5, v: 440, dmg: 72, rate: 0.52, mag: 6, res: 12, spread: 0.008, kick: 0.36, loud: 21, hole: 0.062 },
  rifle: { m: 4, v: 900, dmg: 40, rate: 0.115, mag: 30, res: 30, spread: 0.014, kick: 0.1, loud: 24, hole: 0.048, auto: 1 },
  sniper: { m: 11, v: 980, dmg: 150, rate: 1.25, mag: 5, res: 10, spread: 0.001, kick: 0.5, loud: 30, hole: 0.075 },
};
export const MELEE = {
  axe: { dmg: 48, kind: 3, r: 0.17, time: 0.46, tip: 0.56, metal: true, gate: 45 },
  bat: { dmg: 26, kind: 4, r: 0.16, time: 0.36, tip: 0.62, gate: 14 },
  crowbar: { dmg: 30, kind: 4, r: 0.12, time: 0.36, tip: 0.5, metal: true, gate: 34 },
  plank: { dmg: 20, kind: 4, r: 0.17, time: 0.45, tip: 0.8, gate: 8 },
};
export const FIST = { dmg: 9, kind: 4, r: 0.12, time: 0.3, gate: 5 };

const dk = 0x2f3236, md = 0x585e64, wd = 0x9a6238;
// boxes: [cx,cy,cz, sx,sy,sz, colour], grip = where the hand holds it, muzzle = where shots leave
export const DEF = {
  pistol: { mass: 1.5, mat: M.METAL, grip: [0, -0.05, 0.09], muzzle: [0, 0.045, -0.2], boxes: [[0, 0.045, -0.03, 0.05, 0.06, 0.3, dk], [0, -0.05, 0.08, 0.045, 0.15, 0.07, wd], [0, 0, 0.01, 0.02, 0.04, 0.07, md]] },
  revolver: { mass: 1.8, mat: M.METAL, grip: [0, -0.06, 0.12], muzzle: [0, 0.05, -0.26], boxes: [[0, 0.05, -0.11, 0.04, 0.05, 0.3, 0xb9bfc2], [0, 0.03, 0.05, 0.085, 0.085, 0.1, 0x9aa1a5], [0, -0.06, 0.13, 0.045, 0.17, 0.07, 0x6b3d22]] },
  smg: { mass: 2.4, mat: M.METAL, grip: [0, -0.05, 0.1], muzzle: [0, 0.03, -0.32], boxes: [[0, 0.03, 0, 0.07, 0.1, 0.42, dk], [0, 0.03, -0.26, 0.03, 0.03, 0.12, md], [0, -0.14, -0.04, 0.045, 0.26, 0.06, md], [0, -0.07, 0.11, 0.045, 0.14, 0.06, dk], [0, 0.03, 0.27, 0.03, 0.06, 0.14, 0xd6a02f]] },
  shotgun: { mass: 3.4, mat: M.METAL, grip: [0, -0.04, 0.16], muzzle: [0, 0.04, -0.52], boxes: [[0, 0.045, -0.2, 0.045, 0.045, 0.64, dk], [0, 0, -0.2, 0.06, 0.05, 0.24, wd], [0, 0.03, 0.12, 0.06, 0.09, 0.22, md], [0, -0.03, 0.34, 0.05, 0.12, 0.26, wd]] },
  rifle: { mass: 3.6, mat: M.METAL, grip: [0, -0.05, 0.12], muzzle: [0, 0.05, -0.56], boxes: [[0, 0.04, 0, 0.06, 0.1, 0.46, 0x59664a], [0, 0.05, -0.38, 0.03, 0.03, 0.36, dk], [0, -0.1, -0.05, 0.045, 0.2, 0.08, dk], [0, -0.06, 0.13, 0.045, 0.13, 0.06, dk], [0, 0.02, 0.34, 0.05, 0.11, 0.24, 0x59664a], [0, 0.115, 0, 0.03, 0.05, 0.12, dk]] },
  sniper: { mass: 4.6, mat: M.METAL, grip: [0, -0.04, 0.2], muzzle: [0, 0.04, -0.78], boxes: [[0, 0.04, -0.38, 0.035, 0.035, 0.8, dk], [0, 0.01, 0.02, 0.06, 0.09, 0.5, 0x7b4a2a], [0, -0.03, 0.38, 0.055, 0.14, 0.28, 0x7b4a2a], [0, 0.12, 0.02, 0.055, 0.055, 0.26, dk], [0, 0.12, -0.12, 0.065, 0.065, 0.03, 0x7fb0c0]] },
  axe: { mass: 2.6, mat: M.METAL, grip: [0, -0.22, 0], boxes: [[0, -0.04, 0, 0.045, 0.78, 0.05, wd], [0, 0.3, -0.06, 0.05, 0.16, 0.2, 0xc23a2b], [0, 0.3, -0.18, 0.03, 0.22, 0.06, 0xdde2e4]] },
  bat: { mass: 1.6, mat: M.WOOD, grip: [0, -0.3, 0], boxes: [[0, -0.26, 0, 0.045, 0.3, 0.045, 0x3a3a3e], [0, 0.05, 0, 0.06, 0.34, 0.06, 0xd2a267], [0, 0.32, 0, 0.085, 0.26, 0.085, 0xd2a267]] },
  crowbar: { mass: 2, mat: M.METAL, grip: [0, -0.2, 0], boxes: [[0, 0, 0, 0.035, 0.66, 0.035, 0x2f6fa8], [0, 0.33, -0.05, 0.035, 0.04, 0.13, 0x2f6fa8], [0, 0.31, -0.11, 0.04, 0.07, 0.03, 0xc9ced1]] },
  plank: { mass: 3, mat: M.WOOD, grip: [0, -0.35, 0], boxes: [[0, 0, 0, 0.2, 1.8, 0.05, 0xb9854f]] },
  ammo: { mass: 1.2, mat: M.METAL, grip: [0, 0.08, 0.08], boxes: [[0, 0, 0, 0.26, 0.16, 0.16, 0x5c6b3c], [0, 0.085, 0, 0.27, 0.02, 0.17, 0x47532e], [0, 0, 0.082, 0.14, 0.07, 0.005, 0xe8c04a]] },
  crate: { mass: 14, mat: M.WOOD, grip: [0, 0, 0.34], boxes: [[0, 0, 0, 0.62, 0.62, 0.62, 0xb98a52], [0, 0.29, 0, 0.66, 0.08, 0.66, 0x94683a], [0, -0.29, 0, 0.66, 0.08, 0.66, 0x94683a]] },
  barrel: { mass: 18, mat: M.METAL, grip: [0, 0, 0.3], boxes: [[0, 0, 0, 0.5, 0.86, 0.5, 0xcf5b2e], [0, 0.2, 0, 0.54, 0.05, 0.54, 0xa3431f], [0, -0.2, 0, 0.54, 0.05, 0.54, 0xa3431f]] },
  chair: { mass: 4, mat: M.WOOD, grip: [0, 0.1, 0.2], boxes: [[0, -0.02, 0, 0.44, 0.05, 0.44, 0x4a8f8c], [0, 0.26, 0.2, 0.44, 0.4, 0.05, 0x4a8f8c], [-0.18, -0.24, -0.18, 0.05, 0.42, 0.05, md], [0.18, -0.24, -0.18, 0.05, 0.42, 0.05, md], [-0.18, -0.24, 0.18, 0.05, 0.42, 0.05, md], [0.18, -0.24, 0.18, 0.05, 0.42, 0.05, md]] },
  carton: { mass: 2.5, mat: M.CLOTH, grip: [0, 0, 0.26], boxes: [[0, 0, 0, 0.5, 0.4, 0.44, 0xd0a56c], [0, 0.201, 0, 0.1, 0.005, 0.445, 0xe9d6a8]] },
  can: { mass: 0.6, mat: M.METAL, grip: [0, 0, 0.05], boxes: [[0, 0, 0, 0.1, 0.16, 0.1, 0xd8452f], [0, 0.085, 0, 0.09, 0.01, 0.09, 0xd0d5d6]] },
};
export const KINDS = Object.keys(DEF);
for (const k of KINDS) {
  const d = DEF[k], lo = [9, 9, 9], hi = [-9, -9, -9];
  for (const b of d.boxes) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], b[i] - b[i + 3] / 2); hi[i] = Math.max(hi[i], b[i] + b[i + 3] / 2); }
  d.half = [0, 1, 2].map(i => Math.max(0.035, (hi[i] - lo[i]) / 2));
  d.off = [0, 1, 2].map(i => (hi[i] + lo[i]) / 2);
  // Recentre on the middle so the physics box and the picture line up.
  for (const b of d.boxes) for (let i = 0; i < 3; i++) b[i] -= d.off[i];
  for (const p of [d.grip, d.muzzle]) if (p) for (let i = 0; i < 3; i++) p[i] -= d.off[i];
  d.rad = Math.hypot(...d.half);
  d.weapon = k in GUNS || (k in MELEE && k !== 'plank');
}
