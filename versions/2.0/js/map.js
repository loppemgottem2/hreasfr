// The gas station. The building never changes; what is lying around in it does.
import { rng } from './util.js';

export const W = 96, D = 72;
export const M = { PLASTER: 0, WOOD: 1, BRICK: 2, CONCRETE: 3, METAL: 4, CLOTH: 5, TILE: 6, ASPHALT: 7, PAVING: 8, GLOW: 9, RUBBER: 10, ROOF: 11, GLASS: 12, PAINT: 13 };
// How much energy (joules per metre) each material takes from a bullet.
export const RESIST = [900, 2200, 4200, 9000, 26000, 500, 9000, 9000, 9000, 900, 3000, 5000, 700, 9000];
const PULL = 1.5; // how much shallower the building is than the plan below
export const GATE_H = 2.3, SLOTS = [0.42, 0.92, 1.42, 1.92];

const WH = 0xf3f2ee, W2 = 0xe7e6e1, W3 = 0xd9d8d3, RED = 0xc9312b, DK = 0x3a3f45, FR = 0x33566e, YL = 0xe5b53a, STEEL = 0xb9bec2;

export function station(seed) {
  const R = rng(seed), boxes = [], gates = [], doors = [], lamps = [], spots = [], heavy = [];
  const box = (x0, y0, z0, x1, y1, z1, mat = M.PLASTER, col = WH, solid = true, cyl = 0) => boxes.push({ x0, y0, z0, x1, y1, z1, mat, col, solid, cyl }) - 1;
  const at = (x, y, z, sx, sy, sz, mat, col, solid) => box(x - sx / 2, y, z - sz / 2, x + sx / 2, y + sy, z + sz / 2, mat, col, solid);
  const tube = (x, y, z, r, h, mat, col, solid = true) => box(x - r, y, z - r, x + r, y + h, z + r, mat, col, solid, 1);
  const roll = (x, y, z, r, w, ax, mat, col, solid = true) => (ax ? box(x - r, y - r, z - w / 2, x + r, y + r, z + w / 2, mat, col, solid, 3) : box(x - w / 2, y - r, z - r, x + w / 2, y + r, z + r, mat, col, solid, 2));
  const spot = (x, y, z, k = 'any') => spots.push({ x, y, z, k });

  // ---- ground
  box(0, -0.4, 0, W, 0, 58, M.CONCRETE, 0xb9b8b3); box(0, -0.4, 58, W, -0.0, D, M.ASPHALT, 0x55585c); box(0, -0.3, 55.6, 16, 0.1, 58, M.PAVING, 0xd3d1ca); box(30, -0.3, 55.6, 62, 0.1, 58, M.PAVING, 0xd3d1ca); box(78, -0.3, 55.6, W, 0.1, 58, M.PAVING, 0xd3d1ca); box(0, -0.3, 69.6, W, 0.1, D, M.PAVING, 0xd3d1ca);
  const paint = (x0, z0, x1, z1, col) => box(x0, 0, z0, x1, 0.008, z1, M.PAINT, col, false);
  for (let x = 2; x < W; x += 6) { paint(x, 63.4, x + 3, 63.56, 0xf0efe8); } paint(0, 58.5, W, 58.62, YL); paint(0, 69.0, W, 69.12, YL);
  for (let i = 0; i < 8; i++) paint(44 + i * 0.95, 59, 44.5 + i * 0.95, 68.6, 0xf0efe8);

  // ---- walls with openings. o: [from, to, kind, boards]
  const wall = (ax, c, a, b, h, th, out, open, mat = M.PLASTER, col = WH) => {
    const put = (p, q, y0, y1, t = th, m = mat, cc = col) => { if (q - p > 0.01 && y1 > y0) (ax ? box(c - t / 2, y0, p, c + t / 2, y1, q, m, cc) : box(p, y0, c - t / 2, q, y1, c + t / 2, m, cc)); };
    let p = a;
    for (const [f, t, kind, boards] of open) {
      put(p, f, 0, h); const top = kind === 'win' ? 2.75 : kind === 'bay' ? 3.1 : GATE_H; put(f, t, top, h); p = t; if (kind === 'open') { continue; }
      const F = th + 0.08, m = (f + t) / 2; put(f - 0.09, f, 0, top + 0.09, F, M.METAL, FR); put(t, t + 0.09, 0, top + 0.09, F, M.METAL, FR); put(f, t, top, top + 0.09, F, M.METAL, FR); if (kind === 'win') put(f, t, 0, 0.05, F, M.METAL, FR);
      const g = { id: gates.length, ax, x: ax ? c : m, z: ax ? m : c, w: t - f, h: top, th, out, kind, planks: boards | 0, glass: kind === 'win' ? 2 : 0, ghp: 30, ph: 0, doors: [] }; if (kind === 'bay') { put(f, t, 2.5, 3.1, 0.12, M.METAL, W3); continue; } gates.push(g);
      const leaf = (hinge, dir, w) => { const d = { id: doors.length, g: g.id, ax, x: ax ? c : hinge, z: ax ? hinge : c, dir, w, h: top - 0.05, hp: 130, off: 0, col: kind === 'double' ? 0x2f7f86 : [0x2f7f86, 0xc78a3a, 0x4a7a56][doors.length % 3] }; doors.push(d); g.doors.push(d.id); };
      if (kind === 'door') leaf(f + 0.02, 1, t - f - 0.04); if (kind === 'double') { leaf(f + 0.015, 1, (t - f) / 2 - 0.025); leaf(t - 0.015, -1, (t - f) / 2 - 0.025); }
    }
    put(p, b, 0, h);
  };
  const H = 4.8, w = R.int, few = () => R.pick([0b1011, 0b0110, 0b1101, 0b0101, 0b1110, 0b1010, 0b0011]);
  const wins = (x, n) => Array.from({ length: n }, (_, i) => [x + i * 1.86, x + i * 1.86 + 1.7, 'win', few()]);
  wall(0, 30, 25.86, 72, H, 0.24, 1, [...wins(27.06, 5), [38.4, 40.1, 'double', 0b0110], ...wins(42.2, 7), [58.4, 62.6, 'bay'], [64.6, 68.8, 'bay']]);
  wall(1, 25.86, 8, 30, H, 0.24, -1, [[11.2, 12.4, 'door', few()], [19, 20.7, 'win', few()], [20.86, 22.56, 'win', few()], [22.72, 24.42, 'win', few()]]);
  wall(1, 72, 8, 30, H, 0.24, 1, [[14, 15.2, 'door', few()], [20, 21.7, 'win', few()]]);
  wall(0, 8, 25.86, 72, H, 0.24, -1, [[32, 33.2, 'door', few()], [63, 64.7, 'win', few()]]);
  wall(0, 16.4, 25.86, 57, H, 0.16, 1, [[28, 29.2, 'door'], [45.6, 46.8, 'door']]); wall(1, 57, 8, 30, H, 0.2, 1, [[22, 23.2, 'door'], [11, 12.2, 'door']]);
  wall(1, 42, 8, 16.4, H, 0.14, 1, [[13, 14.2, 'door']]); wall(1, 50.4, 8, 16.4, H, 0.14, 1, [[12.6, 13.8, 'door']]);
  // one bay is shut for good, the other jammed half open
  box(64.6, 0, 29.92, 68.8, 2.52, 30.05, M.METAL, W3); box(58.4, 1.75, 29.92, 62.6, 2.52, 30.05, M.METAL, W3);
  // floors, ceiling and the red roof
  box(25.86, 0, 8, 57, 0.012, 30, M.TILE, 0xeceae4, false); box(57, 0, 8, 72, 0.012, 30, M.CONCRETE, 0xc6c5c0, false);
  box(25.74, H, 7.88, 72.12, H + 0.16, 30.12, M.PLASTER, WH); box(25.06, H + 0.16, 7.2, 72.8, H + 0.85, 30.9, M.ROOF, RED); box(24.96, H + 0.1, 30.8, 72.9, H + 0.3, 31.0, M.METAL, WH); box(24.96, H + 0.1, 7.1, 72.9, H + 0.3, 7.3, M.METAL, WH); box(36, H + 0.85, 14, 39, H + 1.7, 17, M.METAL, W2); box(60, H + 0.85, 15, 63, H + 1.8, 18.4, M.METAL, W2);
  box(35.4, H + 0.3, 30.95, 43.2, H + 1.5, 31.2, M.PLASTER, WH); box(35.6, H + 0.5, 31.2, 43, H + 1.3, 31.24, M.ROOF, RED, false); for (let i = 0; i < 5; i++) box(36.5 + i * 1.2, H + 0.7, 31.24, 37.2 + i * 1.2, H + 1.1, 31.28, M.GLOW, 0xfffaf0, false);

  // ---- canopy and pumps
  box(29, 4.7, 36.5, 63, 5.5, 50.5, M.ROOF, RED); box(28.9, 4.62, 36.4, 63.1, 4.86, 50.6, M.METAL, WH);
  for (const x of [33.5, 58.5]) for (const z of [40.6, 46.4]) { tube(x, 0.16, z, 0.24, 4.5, M.CONCRETE, WH); tube(x, 0.16, z, 0.3, 0.7, M.PAINT, YL); }
  for (const x of [36, 46, 56]) for (const z of [40.6, 46.4]) lamps.push({ x, y: 4.6, z, r: 9, c: [0.75, 0.74, 0.68] }), box(x - 0.8, 4.58, z - 0.3, x + 0.8, 4.63, z + 0.3, M.GLOW, 0xfff8e8, false);
  for (const z of [40.6, 46.4]) {
    box(31.6, 0, z - 0.7, 60.4, 0.16, z + 0.7, M.CONCRETE, 0xdedcd5); paint(31.6, z - 1.2, 60.4, z - 1.1, YL); paint(31.6, z + 1.1, 60.4, z + 1.2, YL);
    for (const x of [38, 46, 54]) {
      box(x - 0.5, 0.16, z - 0.3, x + 0.5, 1.75, z + 0.3, M.METAL, WH); box(x - 0.52, 1.75, z - 0.32, x + 0.52, 2.05, z + 0.32, M.METAL, RED); box(x - 0.52, 0.16, z - 0.32, x + 0.52, 0.34, z + 0.32, M.METAL, DK);
      for (const s of [-1, 1]) { box(x - 0.32, 1.25, z + s * 0.31 - 0.015, x + 0.32, 1.6, z + s * 0.31 + 0.015, M.GLASS, 0x25333c, false); for (const q of [-1, 0, 1]) { const c = [0x3b3f45, 0x4b7a52, RED][q + 1]; box(x + q * 0.24 - 0.05, 0.8, z + s * 0.34 - 0.04, x + q * 0.24 + 0.05, 1.08, z + s * 0.34 + 0.04, M.METAL, c, false); box(x + q * 0.24 - 0.015, 0.42, z + s * 0.36 - 0.015, x + q * 0.24 + 0.015, 0.84, z + s * 0.36 + 0.015, M.RUBBER, 0x23262a, false); } }
    }
    for (const x of [41.8, 50.2]) { at(x, 0.16, z, 0.5, 0.85, 0.5, M.METAL, W2); at(x, 1.01, z, 0.54, 0.06, 0.54, M.METAL, DK); }
  }

  // ---- parking lot, cars, sign
  for (let i = 0; i < 6; i++) paint(72.5 + i * 3.3, 33, 72.62 + i * 3.3, 38.6, WH); for (let i = 0; i < 6; i++) paint(72.5 + i * 3.3, 45.4, 72.62 + i * 3.3, 51, WH); for (let i = 0; i < 5; i++) { at(74.2 + i * 3.3, 0, 33.4, 1.8, 0.13, 0.2, M.CONCRETE, W2); at(74.2 + i * 3.3, 0, 50.6, 1.8, 0.13, 0.2, M.CONCRETE, W2); }
  const car = (x, z, turn, col, van) => { // built nose towards -z, then swapped for sideways cars
    const P = (a, y0, b, c, y1, d, m, cc, solid) => (turn ? box(x + b, y0, z + a, x + d, y1, z + c, m, cc, solid) : box(x + a, y0, z + b, x + c, y1, z + d, m, cc, solid)), h = van ? 1.95 : 1.42;
    P(-0.9, 0.32, -2.15, 0.9, 0.86, 2.15, M.METAL, col); P(-0.8, 0.86, van ? -1.45 : -0.75, 0.8, h, van ? 2.1 : 1.45, M.METAL, col);
    P(-0.83, 0.93, van ? -1.2 : -0.55, 0.83, h - 0.12, van ? 0.2 : 1.25, M.GLASS, 0x2b3b46, false); P(-0.7, 0.93, van ? -1.48 : -0.78, 0.7, h - 0.12, van ? 2.13 : 1.48, M.GLASS, 0x2b3b46, false);
    P(-0.92, 0.3, -2.22, 0.92, 0.5, -2.05, M.METAL, DK); P(-0.92, 0.3, 2.05, 0.92, 0.5, 2.22, M.METAL, DK); for (const s of [-1, 1]) { P(s * 0.62 - 0.17, 0.62, -2.18, s * 0.62 + 0.17, 0.76, -2.12, M.GLOW, 0xfff3d0, false); P(s * 0.68 - 0.14, 0.62, 2.12, s * 0.68 + 0.14, 0.76, 2.18, M.PAINT, RED, false); }
    for (const a of [-0.86, 0.86]) for (const b of [-1.35, 1.35]) { const [u, v] = turn ? [x + b, z + a] : [x + a, z + b]; roll(u, 0.33, v, 0.33, 0.24, turn ? 1 : 0, M.RUBBER, 0x25272a); roll(u, 0.33, v, 0.17, 0.26, turn ? 1 : 0, M.METAL, STEEL, false); }
  };
  car(74.2, 36.2, 0, WH); car(84.1, 36, 0, W2, 1); car(77.5, 48.2, 0, W3); car(87.4, 48, 0, WH); car(49, 43.5, 1, WH); car(12, 61.3, 1, W2); car(70, 66, 1, WH, 1); car(66.8, 21.2, 0, W2);
  for (const z of [51, 54]) tube(19 + (z - 51) / 3 * 3, 0, 52.5, 0.16, 5.2, M.METAL, STEEL); box(18.4, 4.6, 52.2, 22.6, 8, 52.8, M.PLASTER, WH); box(18.5, 7, 52.15, 22.5, 7.9, 52.85, M.ROOF, RED, false); for (let i = 0; i < 3; i++) { box(18.9, 4.85 + i * 0.7, 52.14, 20.6, 5.35 + i * 0.7, 52.86, M.PAINT, DK, false); box(21, 4.95 + i * 0.7, 52.14, 22.1, 5.25 + i * 0.7, 52.86, M.GLOW, [0xffc861, 0xffc861, 0x9be08a][i], false); }

  // ---- outside clutter and the edge of the world
  for (const x of [37.2, 41.4, 56.6, 63.6, 69.6]) tube(x, 0, 32, 0.09, 1, M.METAL, YL); box(26, 0, 30.5, 28.4, 1.75, 31.4, M.METAL, WH); box(26.2, 1.05, 31.4, 28.2, 1.6, 31.42, M.PAINT, 0x5b9cc0, false); box(43.4, 0, 30.6, 45.4, 0.45, 31.1, M.WOOD, 0xb9854f); box(48, 0, 30.4, 50.2, 1.6, 31.2, M.METAL, W3); for (let i = 0; i < 3; i++) tube(48.4 + i * 0.7, 0.1, 30.8, 0.26, 0.6, M.METAL, WH, false);
  box(14, 0, 9, 17.6, 1.35, 11, M.METAL, 0x4f7a5a); box(13.95, 1.35, 8.95, 17.65, 1.45, 11.05, M.METAL, 0x3c5e45); box(8, 0, 22, 14.5, 3, 29, M.PLASTER, WH); box(7.6, 3, 21.6, 14.9, 3.35, 29.4, M.ROOF, RED); box(14.5, 0.2, 24, 14.56, 2.3, 27.4, M.METAL, W3); // car wash shed
  box(40, 0, 3.5, 42.4, 1.5, 5.4, M.METAL, W2); box(66, 0, 5, 69, 0.9, 7, M.CONCRETE, W2); at(80, 0, 22, 1.1, 1.5, 0.7, M.METAL, WH); at(80, 1.5, 22, 1.2, 0.2, 0.8, M.METAL, 0x4a86b0); box(76, 0, 9, 92, 0.12, 27, M.PAVING, 0xcfcdc6); box(80, 0.12, 13, 82, 0.85, 14, M.WOOD, 0xb9854f); box(86, 0.12, 18, 88, 0.85, 19, M.WOOD, 0xb9854f);
  const edge = (x0, z0, x1, z1, h) => box(x0, 0, z0, x1, h, z1, M.PLASTER, W2); edge(0, 0, W, 0.5, 2.7); edge(0, 0, 0.5, 58, 2.7); edge(W - 0.5, 0, W, 58, 2.7); for (let i = 0; i < 6; i++) { const h = R.range(5, 11); box(i * 16 + 0.2, 0, D - 0.9, i * 16 + 15.8, h, D, M.PLASTER, i % 2 ? WH : W2); for (let k = 0; k < 6; k++) for (let y = 1.4; y < h - 1; y += 2) box(i * 16 + 1.4 + k * 2.4, y, D - 0.93, i * 16 + 2.7 + k * 2.4, y + 1.2, D - 0.9, M.GLASS, 0x5c7280, false); }
  for (const x of [0.2, W - 1]) for (let z = 58.4; z < 71; z += 2.6) { box(x, 0, z, x + 0.8, 1.05, z + 2.3, M.CONCRETE, W2); box(x - 0.01, 0.62, z, x + 0.81, 0.82, z + 2.3, M.PAINT, 0xd8762b, false); }

  // ---- shop
  const goods = (x0, y, z0, x1, z1) => { const alongX = x1 - x0 > z1 - z0, L = alongX ? x1 - x0 : z1 - z0; for (let t = 0.12; t < L - 0.12;) { const s = R.range(0.14, 0.3), h = R.range(0.14, 0.3); if (R.chance(0.6)) { const c = R.pick([WH, W2, W3, 0xc7d3d8, 0xdcc9a8, 0xd6a49a, 0xa9c0a6, 0xb9c4da]); if (alongX) box(x0 + t, y, z0 + 0.06, x0 + t + s, y + h, z1 - 0.06, M.CLOTH, c, false); else box(x0 + 0.06, y, z0 + t, x1 - 0.06, y + h, z0 + t + s, M.CLOTH, c, false); } t += s + 0.03; } };
  const shelf = (x, z, len) => { box(x - 0.045, 0, z, x + 0.045, 1.55, z + len, M.METAL, W2); for (const y of [0.12, 0.6, 1.08]) { box(x - 0.42, y - 0.04, z, x + 0.42, y, z + len, M.METAL, WH); for (const s of [0, 1]) goods(x - 0.4 + s * 0.45, y, z, x - 0.05 + s * 0.45, z + len); } box(x - 0.42, 0, z, x + 0.42, 0.08, z + len, M.METAL, W3); for (const y of [0.62, 1.1]) for (const s of [-1, 1]) spot(x + s * 0.24, y + 0.06, z + R.range(0.4, len - 0.4), 'small'); spot(x, 1.62, z + R.range(0.5, len - 0.5), 'gun'); };
  for (const x of [29.4, 32.8, 36.2]) shelf(x, 20.4, 5.6); shelf(50, 20, 4); shelf(53, 20, 4);
  box(42.4, 0, 24.6, 47.6, 1.02, 25.4, M.WOOD, WH); box(42.3, 1.02, 24.5, 47.7, 1.1, 25.5, M.WOOD, 0xb9854f); box(46.8, 0, 25.4, 47.6, 1.02, 28.4, M.WOOD, WH); box(46.7, 1.02, 25.4, 47.7, 1.1, 28.5, M.WOOD, 0xb9854f); at(44, 1.1, 25, 0.5, 0.32, 0.45, M.METAL, DK); at(44, 1.42, 24.95, 0.42, 0.26, 0.06, M.GLASS, 0x2b3b46, false); spot(45.4, 1.16, 25, 'gun'); spot(46.3, 1.16, 25, 'small'); spot(47.2, 1.16, 27, 'any'); box(42.2, 0, 28.9, 46, 2, 29.4, M.METAL, WH); for (const y of [0.7, 1.35]) goods(42.3, y, 28.76, 45.9, 29);
  for (let i = 0; i < 6; i++) { const x = 31 + i * 1.6; box(x, 0, 16.5, x + 1.56, 2.2, 17.25, M.METAL, WH); box(x + 0.1, 0.25, 17.24, x + 1.46, 2.05, 17.28, M.GLASS, 0x9cc7d6, false); box(x + 1.38, 0.9, 17.28, x + 1.42, 1.4, 17.33, M.METAL, STEEL, false); }
  box(49, 0, 16.5, 55, 0.92, 17.2, M.WOOD, WH); box(48.95, 0.92, 16.48, 55.05, 1, 17.25, M.METAL, W3); at(50.2, 1, 16.85, 0.5, 0.6, 0.45, M.METAL, DK); at(51.4, 1, 16.85, 0.4, 0.45, 0.4, M.METAL, RED); spot(52.8, 1.06, 16.9, 'small'); spot(54, 1.06, 16.9, 'any');
  // storage, office, washroom
  for (const [x, z] of [[27.1, 9], [35, 9], [38.4, 9]]) { for (const y of [0.1, 0.8, 1.5]) box(x, y, z - 0.6, x + 2.6, y + 0.06, z + 0.2, M.METAL, W2); for (const a of [0, 2.54]) for (const b of [-0.6, 0.14]) box(x + a, 0, z + b, x + a + 0.06, 2, z + b + 0.06, M.METAL, STEEL); spot(x + 0.6, 0.92, z - 0.2, 'any'); spot(x + 1.8, 1.62, z - 0.2, 'gun'); goods(x, 0.16, z - 0.5, x + 2.5, z + 0.1); }
  box(44, 0, 9, 46.6, 0.74, 10, M.WOOD, 0xb9854f); at(45.2, 0.74, 9.4, 0.55, 0.4, 0.08, M.GLASS, 0x2b3b46, false); spot(44.5, 0.8, 9.5, 'gun'); spot(46.1, 0.8, 9.5, 'small'); at(49.3, 0, 9, 0.9, 1.2, 0.8, M.METAL, 0x5d666e); spot(49.3, 1.26, 9, 'gun');
  for (const x of [52.6, 54.8]) { box(x, 0.15, 8.1, x + 0.06, 2, 10.4, M.PLASTER, W2); } at(53.7, 0, 8.6, 0.42, 0.42, 0.6, M.TILE, WH); at(56, 0, 8.6, 0.42, 0.42, 0.6, M.TILE, WH); box(51, 0.75, 15.6, 54.6, 0.9, 16.3, M.TILE, WH); box(51, 1.2, 16.28, 54.6, 2.1, 16.31, M.GLASS, 0xb5ccd4, false); spot(52, 0.96, 15.9, 'small');
  // garage: lift, bench, tool chest
  box(57.4, 0, 9, 58.2, 0.9, 15, M.WOOD, 0xb9854f); spot(57.8, 0.96, 10, 'melee'); spot(57.8, 0.96, 12, 'melee'); spot(57.8, 0.96, 14, 'gun'); at(59, 0, 27.6, 1.2, 1.05, 0.6, M.METAL, RED); for (const y of [0.3, 0.6, 0.85]) at(59, y, 27.28, 1, 0.03, 0.05, M.METAL, STEEL, false); spot(59, 1.1, 27.6, 'melee'); for (const x of [65.5, 68.1]) box(x - 0.12, 0, 20.8, x + 0.12, 2.6, 21.5, M.METAL, 0x4a86b0); box(60, 0, 8.3, 62.4, 1.9, 8.9, M.METAL, W2); spot(61, 1.96, 8.6, 'any'); spot(70.6, 0.1, 11, 'any'); spot(64, 0.1, 25.5, 'any');

  for (const [x, z, r] of [[30.4, 23, 8], [35, 23, 8], [41, 20, 7], [41, 27, 7], [47, 21, 7], [53, 23, 8], [30.4, 12, 6], [37, 12, 6], [46, 12, 5], [53.6, 12, 5], [61, 13, 7], [61, 24, 7], [68, 14, 7], [69, 25, 6]]) { lamps.push({ x, y: H, z, r: r + 0.8, c: x > 57 ? [0.8, 0.82, 0.86] : [0.95, 0.92, 0.84] }); box(x - 0.6, H - 0.05, z - 0.15, x + 0.6, H - 0.005, z + 0.15, M.GLOW, 0xffffff, false); }

  // ---- loose things
  for (const [x, z] of [[43, 45], [24.8, 34], [21, 44], [70.6, 41], [80, 41], [90, 30], [10, 40], [15, 16], [33, 5], [56, 5], [50, 60], [28, 65], [85, 62], [65, 53], [4, 30], [19, 25], [88, 14]]) spot(x, 0.1, z, 'any');
  const prop = (kind, ...p) => p.forEach(([x, z, y = 0.5]) => heavy.push({ kind, x, y, z, yaw: R.range(-3, 3) }));
  prop('crate', [27, 13], [27.6, 14.6], [40.4, 14.8], [39.4, 13.8], [59.8, 18], [18.5, 14], [71, 6]); prop('barrel', [70.8, 27.5], [70, 28.6], [22.6, 9.6], [22.4, 28.5], [73, 27]); prop('tyre', [70.8, 9.4], [70.9, 9.4, 0.8], [70.8, 9.5, 1.1], [63.4, 27.2], [16, 38], [74, 24]); prop('chair', [45.4, 11], [43.6, 12.6], [44.8, 26.6], [81, 15.2]); prop('carton', [34, 13], [35.2, 14.2], [30.6, 14.6], [55.6, 27.5], [54.8, 28.4], [38.6, 19], [48.6, 28.6]); prop('cone', [44, 52], [47, 52.5], [66, 40], [66, 46], [25, 57], [71, 57]); prop('bin', [41.7, 31.6], [55.8, 31.8], [28, 52], [63.6, 48]); prop('jerry', [52, 40.8, 0.6], [44, 46.7, 0.6], [62, 28.4], [59.4, 9.8], [83, 24]); prop('plank', [31, 13], [33, 11.4], [60, 22], [61, 21], [55, 26], [40, 18.6], [27.4, 18.4], [35, 18.6], [22, 20]);

  const GUN = ['pistol', 'pistol', 'pistol', 'revolver', 'shotgun', 'sawnoff', 'smg', 'rifle', 'sniper'], MEL = ['axe', 'bat', 'crowbar', 'machete', 'hammer', 'wrench', 'pan', 'pipe', 'shovel'], SML = ['ammo', 'ammo', 'medkit', 'bandage', 'can', 'bottle', 'soda', 'hammer', 'pan'], objs = [];
  const add = (kind, x, y, z, yaw = R.range(-3, 3)) => objs.push({ kind, x, y, z, yaw });
  for (const s of R.shuffle(spots)) { const p = R(); let k = null; if (s.k === 'gun') k = p < 0.42 ? R.pick(GUN) : p < 0.62 ? 'ammo' : p < 0.8 ? R.pick(MEL) : null; else if (s.k === 'melee') k = p < 0.8 ? R.pick(MEL) : R.pick(GUN); else if (s.k === 'small') k = p < 0.62 ? R.pick(SML) : null; else k = p < 0.24 ? R.pick(GUN) : p < 0.52 ? R.pick(MEL) : p < 0.8 ? R.pick(SML) : null; if (k) add(k, s.x, s.y + 0.06, s.z); }
  add('pistol', 45.6, 1.2, 25); add('axe', 39.4, 0.2, 28.2); add('bat', 41.3, 0.2, 22.4); add('pistol', 40, 0.2, 21); for (const h of heavy) add(h.kind, h.x, h.y, h.z, h.yaw);

  const spawns = [[39.3, 26], [41, 24], [38.6, 23], [40.6, 21.4], [45, 21], [47.6, 20], [31.8, 28], [34.8, 28], [51.6, 27], [44.4, 27.2]].map(([x, z]) => ({ x, z }));
  const zspawns = R.shuffle([[12, 34], [6, 46], [18, 54], [26, 60], [36, 67], [48, 61], [58, 66], [68, 60], [80, 64], [90, 60], [92, 42], [82, 43], [70, 44], [84, 24], [78, 6], [58, 4], [46, 5], [30, 4], [12, 5], [5, 16], [18, 32], [64, 12], [69.8, 23], [36, 14], [74, 54], [40, 55], [30, 47], [56, 34]].map(([x, z]) => ({ x, z })));
  const inside = (x, z) => x > 25.86 && x < 72 && z > 8 + PULL && z < 30;
  // The back rooms and coolers sit PULL metres closer to the front than drawn above; the empty strip before the shelves absorbs it.
  const near = z => (z < 7 || z > 19 ? z : z < 17.4 ? z + PULL : 19 - (19 - z) * (1.6 - PULL) / 1.6), within = o => o.x > 23 && o.x < 73;
  for (const b of boxes) if (b.x1 > 23 && b.x0 < 73) { b.z0 = near(b.z0); b.z1 = near(b.z1); }
  for (const list of [gates, doors, lamps, objs, spawns, zspawns]) for (const o of list) if (within(o)) o.z = near(o.z);
  return { seed, boxes, gates, doors, lamps, objs, spawns, zspawns, inside, H };
}
