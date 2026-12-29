// The gas station. The building never changes; what is lying around in it does.
import { rng } from './util.js';

export const W = 96, D = 82;
export const M = { PLASTER: 0, WOOD: 1, BRICK: 2, CONCRETE: 3, METAL: 4, CLOTH: 5, TILE: 6, ASPHALT: 7, PAVING: 8, GLOW: 9, RUBBER: 10, ROOF: 11, GLASS: 12, PAINT: 13 };
// How much energy (joules per metre) each material takes from a bullet.
export const RESIST = [900, 2200, 4200, 9000, 26000, 500, 9000, 9000, 9000, 900, 3000, 5000, 700, 9000];
export const GATE_H = 2.3, SLOTS = [0.42, 0.92, 1.42, 1.92];

const WH = 0xf3f2ee, W2 = 0xe7e6e1, W3 = 0xd9d8d3, RED = 0xc9312b, DK = 0x3a3f45, FR = 0x33566e, YL = 0xe5b53a, STEEL = 0xb9bec2;

export function station(seed) {
  const R = rng(seed), boxes = [], gates = [], doors = [], lamps = [], spots = [], heavy = [];
  // The yard is drawn for a 22 m deep building. The real one is DEEP metres deeper, so everything in front of the old middle moves out.
  const DEEP = 10; let yard = true; const zz = z => (yard && z >= 19 ? z + DEEP : z);
  const box = (x0, y0, z0, x1, y1, z1, mat = M.PLASTER, col = WH, solid = true, cyl = 0) => boxes.push({ x0, y0, z0: zz(z0), x1, y1, z1: zz(z1), mat, col, solid, cyl }) - 1;
  const at = (x, y, z, sx, sy, sz, mat, col, solid) => box(x - sx / 2, y, z - sz / 2, x + sx / 2, y + sy, z + sz / 2, mat, col, solid);
  const tube = (x, y, z, r, h, mat, col, solid = true) => box(x - r, y, z - r, x + r, y + h, z + r, mat, col, solid, 1);
  const roll = (x, y, z, r, w, ax, mat, col, solid = true) => (ax ? box(x - r, y - r, z - w / 2, x + r, y + r, z + w / 2, mat, col, solid, 3) : box(x - w / 2, y - r, z - r, x + w / 2, y + r, z + r, mat, col, solid, 2));
  const spot = (x, y, z, k = 'any') => spots.push({ x, y, z: zz(z), k });

  // ---- ground
  box(0, -0.4, 0, W, 0, 58, M.CONCRETE, 0xb9b8b3); box(0, -0.4, 58, W, -0.0, 72, M.ASPHALT, 0x55585c); box(0, -0.3, 55.6, 16, 0.1, 58, M.PAVING, 0xd3d1ca); box(30, -0.3, 55.6, 62, 0.1, 58, M.PAVING, 0xd3d1ca); box(78, -0.3, 55.6, W, 0.1, 58, M.PAVING, 0xd3d1ca); box(0, -0.3, 69.6, W, 0.1, 72, M.PAVING, 0xd3d1ca);
  const paint = (x0, z0, x1, z1, col) => box(x0, 0, z0, x1, 0.008, z1, M.PAINT, col, false);
  for (let x = 2; x < W; x += 6) { paint(x, 63.4, x + 3, 63.56, 0xf0efe8); } paint(0, 58.5, W, 58.62, YL); paint(0, 69.0, W, 69.12, YL);
  for (let i = 0; i < 8; i++) paint(44 + i * 0.95, 59, 44.5 + i * 0.95, 68.6, 0xf0efe8);

  yard = false; // from here on: the building, in real coordinates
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
  wall(0, 40, 29.58, 64.56, H, 0.24, 1, [...wins(30.78, 3), [38.4, 40.1, 'double', 0b0110], ...wins(42.2, 3), [50.96, 55.16, 'bay'], [57.16, 61.36, 'bay']]);
  wall(1, 29.58, 8, 40, H, 0.24, -1, [[11.2, 12.4, 'door', few()], ...wins(20.8, 3), ...wins(30.4, 3)]);
  wall(1, 64.56, 8, 40, H, 0.24, 1, [[14, 15.2, 'door', few()], ...wins(24, 2)]);
  wall(0, 8, 29.58, 64.56, H, 0.24, -1, [[32, 33.2, 'door', few()], [55.5, 57.2, 'win', few()]]);
  wall(0, 16.4, 29.58, 49.56, H, 0.16, 1, [[30.4, 31.6, 'door'], [41.3, 42.5, 'door']]); wall(1, 49.56, 8, 40, H, 0.2, 1, [[11, 12.2, 'door'], [31.6, 32.8, 'door']]);
  wall(1, 37.6, 8, 16.4, H, 0.14, 1, [[13, 14.2, 'door']]); wall(1, 43.4, 8, 16.4, H, 0.14, 1, [[12.6, 13.8, 'door']]);
  // one bay is shut for good, the other jammed half open
  box(57.16, 0, 39.92, 61.36, 2.52, 40.05, M.METAL, W3); box(50.96, 1.75, 39.92, 55.16, 2.52, 40.05, M.METAL, W3);
  // floors, ceiling and the red roof
  box(29.58, 0, 8, 49.56, 0.012, 40, M.TILE, 0xeceae4, false); box(49.56, 0, 8, 64.56, 0.012, 40, M.CONCRETE, 0xc6c5c0, false);
  box(29.46, H, 7.88, 64.68, H + 0.16, 40.12, M.PLASTER, WH); box(28.78, H + 0.16, 7.2, 65.36, H + 0.85, 40.9, M.ROOF, RED); box(28.68, H + 0.1, 40.8, 65.46, H + 0.3, 41.0, M.METAL, WH); box(28.68, H + 0.1, 7.1, 65.46, H + 0.3, 7.3, M.METAL, WH); box(36, H + 0.85, 18, 39, H + 1.7, 21, M.METAL, W2); box(53, H + 0.85, 22, 56, H + 1.8, 25.4, M.METAL, W2);
  box(35.4, H + 0.3, 40.95, 43.2, H + 1.5, 41.2, M.PLASTER, WH); box(35.6, H + 0.5, 41.2, 43, H + 1.3, 41.24, M.ROOF, RED, false); for (let i = 0; i < 5; i++) box(36.5 + i * 1.2, H + 0.7, 41.24, 37.2 + i * 1.2, H + 1.1, 41.28, M.GLOW, 0xfffaf0, false);
  yard = true;

  // ---- canopy and pumps
  box(29, 4.7, 36.5, 63, 5.5, 50.5, M.ROOF, RED); box(28.9, 4.62, 36.4, 63.1, 4.86, 50.6, M.METAL, WH);
  for (const x of [33.5, 58.5]) for (const z of [40.6, 46.4]) { tube(x, 0.16, z, 0.24, 4.5, M.CONCRETE, WH); tube(x, 0.16, z, 0.3, 0.7, M.PAINT, YL); }
  for (const x of [36, 46, 56]) for (const z of [40.6, 46.4]) lamps.push({ x, y: 4.6, z: zz(z), r: 9, c: [0.75, 0.74, 0.68] }), box(x - 0.8, 4.58, z - 0.3, x + 0.8, 4.63, z + 0.3, M.GLOW, 0xfff8e8, false);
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
  car(74.2, 36.2, 0, WH); car(84.1, 36, 0, W2, 1); car(77.5, 48.2, 0, W3); car(87.4, 48, 0, WH); car(49, 43.5, 1, WH); car(12, 61.3, 1, W2); car(70, 66, 1, WH, 1);
  for (const z of [51, 54]) tube(19 + (z - 51) / 3 * 3, 0, 52.5, 0.16, 5.2, M.METAL, STEEL); box(18.4, 4.6, 52.2, 22.6, 8, 52.8, M.PLASTER, WH); box(18.5, 7, 52.15, 22.5, 7.9, 52.85, M.ROOF, RED, false); for (let i = 0; i < 3; i++) { box(18.9, 4.85 + i * 0.7, 52.14, 20.6, 5.35 + i * 0.7, 52.86, M.PAINT, DK, false); box(21, 4.95 + i * 0.7, 52.14, 22.1, 5.25 + i * 0.7, 52.86, M.GLOW, [0xffc861, 0xffc861, 0x9be08a][i], false); }

  // ---- outside clutter and the edge of the world
  for (const x of [37.2, 41.4, 49.2, 56.2, 62.2]) tube(x, 0, 32, 0.09, 1, M.METAL, YL); box(30.2, 0, 30.5, 32.6, 1.75, 31.4, M.METAL, WH); box(30.4, 1.05, 31.4, 32.4, 1.6, 31.42, M.PAINT, 0x5b9cc0, false); box(43.4, 0, 30.6, 45.4, 0.45, 31.1, M.WOOD, 0xb9854f); box(48, 0, 30.4, 50.2, 1.6, 31.2, M.METAL, W3); for (let i = 0; i < 3; i++) tube(48.4 + i * 0.7, 0.1, 30.8, 0.26, 0.6, M.METAL, WH, false);
  box(14, 0, 9, 17.6, 1.35, 11, M.METAL, 0x4f7a5a); box(13.95, 1.35, 8.95, 17.65, 1.45, 11.05, M.METAL, 0x3c5e45); box(8, 0, 22, 14.5, 3, 29, M.PLASTER, WH); box(7.6, 3, 21.6, 14.9, 3.35, 29.4, M.ROOF, RED); box(14.5, 0.2, 24, 14.56, 2.3, 27.4, M.METAL, W3); // car wash shed
  box(40, 0, 3.5, 42.4, 1.5, 5.4, M.METAL, W2); box(66, 0, 5, 69, 0.9, 7, M.CONCRETE, W2); at(80, 0, 22, 1.1, 1.5, 0.7, M.METAL, WH); at(80, 1.5, 22, 1.2, 0.2, 0.8, M.METAL, 0x4a86b0); box(76, 0, 9, 92, 0.12, 27, M.PAVING, 0xcfcdc6); box(80, 0.12, 13, 82, 0.85, 14, M.WOOD, 0xb9854f); box(86, 0.12, 18, 88, 0.85, 19, M.WOOD, 0xb9854f);
  const edge = (x0, z0, x1, z1, h) => box(x0, 0, z0, x1, h, z1, M.PLASTER, W2); edge(0, 0, W, 0.5, 2.7); edge(0, 0, 0.5, 58, 2.7); edge(W - 0.5, 0, W, 58, 2.7); for (let i = 0; i < 6; i++) { const h = R.range(5, 11); box(i * 16 + 0.2, 0, 71.1, i * 16 + 15.8, h, 72, M.PLASTER, i % 2 ? WH : W2); for (let k = 0; k < 6; k++) for (let y = 1.4; y < h - 1; y += 2) box(i * 16 + 1.4 + k * 2.4, y, 71.07, i * 16 + 2.7 + k * 2.4, y + 1.2, 71.1, M.GLASS, 0x5c7280, false); }
  for (const x of [0.2, W - 1]) for (let z = 58.4; z < 71; z += 2.6) { box(x, 0, z, x + 0.8, 1.05, z + 2.3, M.CONCRETE, W2); box(x - 0.01, 0.62, z, x + 0.81, 0.82, z + 2.3, M.PAINT, 0xd8762b, false); }

  // ---- shop: aisles run from the front windows to the back
  yard = false; car(59.36, 31.4, 0, W2);
  const goods = (x0, y, z0, x1, z1) => { const alongX = x1 - x0 > z1 - z0, L = alongX ? x1 - x0 : z1 - z0; for (let t = 0.12; t < L - 0.12;) { const s = R.range(0.14, 0.3), h = R.range(0.14, 0.3); if (R.chance(0.6)) { const c = R.pick([WH, W2, W3, 0xc7d3d8, 0xdcc9a8, 0xd6a49a, 0xa9c0a6, 0xb9c4da]); if (alongX) box(x0 + t, y, z0 + 0.06, x0 + t + s, y + h, z1 - 0.06, M.CLOTH, c, false); else box(x0 + 0.06, y, z0 + t, x1 - 0.06, y + h, z0 + t + s, M.CLOTH, c, false); } t += s + 0.03; } };
  const shelf = (x, z, len) => { box(x - 0.045, 0, z, x + 0.045, 1.55, z + len, M.METAL, W2); for (const y of [0.12, 0.6, 1.08]) { box(x - 0.42, y - 0.04, z, x + 0.42, y, z + len, M.METAL, WH); for (const s of [0, 1]) goods(x - 0.4 + s * 0.45, y, z, x - 0.05 + s * 0.45, z + len); } box(x - 0.42, 0, z, x + 0.42, 0.08, z + len, M.METAL, W3); for (const y of [0.62, 1.1]) for (const s of [-1, 1]) spot(x + s * 0.24, y + 0.06, z + R.range(0.4, len - 0.4), 'small'); spot(x, 1.62, z + R.range(0.5, len - 0.5), 'gun'); };
  for (const x of [32.8, 36.2]) { shelf(x, 20, 6.4); shelf(x, 28.6, 6.4); } for (const x of [42.6, 46]) { shelf(x, 20, 5); shelf(x, 26.8, 4.4); }
  box(42.4, 0, 34.6, 47.6, 1.02, 35.4, M.WOOD, WH); box(42.3, 1.02, 34.5, 47.7, 1.1, 35.5, M.WOOD, 0xb9854f); box(46.8, 0, 35.4, 47.6, 1.02, 38.4, M.WOOD, WH); box(46.7, 1.02, 35.4, 47.7, 1.1, 38.5, M.WOOD, 0xb9854f); at(44, 1.1, 35, 0.5, 0.32, 0.45, M.METAL, DK); at(44, 1.42, 34.95, 0.42, 0.26, 0.06, M.GLASS, 0x2b3b46, false); spot(45.4, 1.16, 35, 'gun'); spot(46.3, 1.16, 35, 'small'); spot(47.2, 1.16, 37, 'any'); box(42.2, 0, 38.9, 46, 2, 39.4, M.METAL, WH); for (const y of [0.7, 1.35]) goods(42.3, y, 38.76, 45.9, 39);
  for (let i = 1; i < 6; i++) { const x = 31 + i * 1.6; box(x, 0, 16.5, x + 1.56, 2.2, 17.25, M.METAL, WH); box(x + 0.1, 0.25, 17.24, x + 1.46, 2.05, 17.28, M.GLASS, 0x9cc7d6, false); box(x + 1.38, 0.9, 17.28, x + 1.42, 1.4, 17.33, M.METAL, STEEL, false); }
  box(43.3, 0, 16.5, 49.2, 0.92, 17.2, M.WOOD, WH); box(43.25, 0.92, 16.48, 49.25, 1, 17.25, M.METAL, W3); at(44.4, 1, 16.85, 0.5, 0.6, 0.45, M.METAL, DK); at(45.6, 1, 16.85, 0.4, 0.45, 0.4, M.METAL, RED); spot(47, 1.06, 16.9, 'small'); spot(48.2, 1.06, 16.9, 'any');
  // storage, office, washroom
  for (const [x, z] of [[34.8, 9]]) { for (const y of [0.1, 0.8, 1.5]) box(x, y, z - 0.6, x + 2.6, y + 0.06, z + 0.2, M.METAL, W2); for (const a of [0, 2.54]) for (const b of [-0.6, 0.14]) box(x + a, 0, z + b, x + a + 0.06, 2, z + b + 0.06, M.METAL, STEEL); spot(x + 0.6, 0.92, z - 0.2, 'any'); spot(x + 1.8, 1.62, z - 0.2, 'gun'); goods(x, 0.16, z - 0.5, x + 2.5, z + 0.1); }
  box(38.6, 0, 9, 41.2, 0.74, 10, M.WOOD, 0xb9854f); at(39.8, 0.74, 9.4, 0.55, 0.4, 0.08, M.GLASS, 0x2b3b46, false); spot(39.1, 0.8, 9.5, 'gun'); spot(40.7, 0.8, 9.5, 'small'); at(42.7, 0, 9, 0.9, 1.2, 0.8, M.METAL, 0x5d666e); spot(42.7, 1.26, 9, 'gun');
  for (const x of [45.5, 47.7]) { box(x, 0.15, 8.1, x + 0.06, 2, 10.4, M.PLASTER, W2); } at(46.6, 0, 8.6, 0.42, 0.42, 0.6, M.TILE, WH); at(48.7, 0, 8.6, 0.42, 0.42, 0.6, M.TILE, WH); box(44.6, 0.75, 15.6, 48.2, 0.9, 16.3, M.TILE, WH); box(44.6, 1.2, 16.28, 48.2, 2.1, 16.31, M.GLASS, 0xb5ccd4, false); spot(45.6, 0.96, 15.9, 'small');
  // garage: lift, bench, tool chest
  box(49.9, 0, 17, 50.7, 0.9, 24, M.WOOD, 0xb9854f); spot(50.3, 0.96, 18, 'melee'); spot(50.3, 0.96, 20.5, 'melee'); spot(50.3, 0.96, 23, 'gun'); at(51.6, 0, 37.6, 1.2, 1.05, 0.6, M.METAL, RED); for (const y of [0.3, 0.6, 0.85]) at(51.6, y, 37.28, 1, 0.03, 0.05, M.METAL, STEEL, false); spot(51.6, 1.1, 37.6, 'melee'); for (const x of [58.06, 60.66]) box(x - 0.12, 0, 31, x + 0.12, 2.6, 31.7, M.METAL, 0x4a86b0); box(52.6, 0, 8.3, 55, 1.9, 8.9, M.METAL, W2); spot(53.6, 1.96, 8.6, 'any'); spot(63.2, 0.1, 11, 'any'); spot(56.6, 0.1, 35.5, 'any'); spot(56, 0.1, 20, 'any');

  for (const [x, z, r] of [[34.5, 20.5, 7], [40, 20.5, 7], [45.5, 20.5, 7], [34.5, 27.5, 7], [40, 27.5, 7], [45.5, 27.5, 7], [34.5, 35, 7], [40, 35, 7], [45.5, 35, 7], [33.6, 12, 6], [40.5, 12, 5], [46.5, 12.4, 5], [53.5, 13, 7], [60.5, 13, 7], [53.5, 23, 7], [60.5, 23, 7], [53.5, 34, 7], [60.5, 35.4, 7]]) { lamps.push({ x, y: H, z, r: r + 0.8, c: x > 49.56 ? [0.8, 0.82, 0.86] : [0.95, 0.92, 0.84] }); box(x - 0.6, H - 0.05, z - 0.15, x + 0.6, H - 0.005, z + 0.15, M.GLOW, 0xffffff, false); }

  // ---- loose things
  yard = true;
  for (const [x, z] of [[43, 45], [24.8, 34], [21, 44], [70.6, 41], [80, 41], [90, 30], [10, 40], [15, 16], [33, 5], [56, 5], [50, 60], [28, 65], [85, 62], [65, 53], [4, 30], [19, 25], [88, 14]]) spot(x, 0.1, z, 'any');
  const prop = (kind, ...p) => p.forEach(([x, z, y = 0.5]) => heavy.push({ kind, x, y, z: zz(z), yaw: R.range(-3, 3) }));
  prop('crate', [18.5, 14], [71, 6]); prop('barrel', [22.6, 9.6], [22.4, 28.5], [73, 27]); prop('tyre', [16, 38], [74, 24]); prop('chair', [81, 15.2]); prop('cone', [44, 52], [47, 52.5], [66, 40], [66, 46], [25, 57], [71, 57]); prop('bin', [41.7, 31.6], [56.2, 31.8], [28, 52], [63.6, 48]); prop('jerry', [52, 40.8, 0.6], [44, 46.7, 0.6], [83, 24]); prop('plank', [22, 20], [25.6, 12]);
  yard = false; prop('crate', [30.4, 10.4], [30.6, 13], [36.6, 14.8], [35.6, 13.8], [52.6, 25.6], [31, 26.8]); prop('barrel', [63.4, 37.5], [62.6, 38.6], [63.6, 20]); prop('tyre', [63.4, 9.4], [63.5, 9.4, 0.8], [63.4, 9.5, 1.1], [56, 37.2]); prop('chair', [40, 11], [38.8, 12.6], [44.8, 36.6]); prop('carton', [33.6, 13.4], [34.4, 14.8], [48.4, 25], [47.8, 24.2], [38.9, 18.6], [48.6, 38.6]); prop('jerry', [54.6, 38.4], [51.8, 9.8]); prop('plank', [34, 11.4], [35.2, 12.2], [53, 28], [54, 27], [48.4, 21], [40, 18.6], [31, 36.8], [35, 27.4]);

  const GUN = ['pistol', 'pistol', 'pistol', 'revolver', 'shotgun', 'sawnoff', 'smg', 'rifle', 'sniper'], MEL = ['axe', 'bat', 'crowbar', 'machete', 'hammer', 'wrench', 'pan', 'pipe', 'shovel'], SML = ['ammo', 'ammo', 'medkit', 'bandage', 'can', 'bottle', 'soda', 'hammer', 'pan'], objs = [];
  const add = (kind, x, y, z, yaw = R.range(-3, 3)) => objs.push({ kind, x, y, z, yaw });
  for (const s of R.shuffle(spots)) { const p = R(); let k = null; if (s.k === 'gun') k = p < 0.42 ? R.pick(GUN) : p < 0.62 ? 'ammo' : p < 0.8 ? R.pick(MEL) : null; else if (s.k === 'melee') k = p < 0.8 ? R.pick(MEL) : R.pick(GUN); else if (s.k === 'small') k = p < 0.62 ? R.pick(SML) : null; else k = p < 0.24 ? R.pick(GUN) : p < 0.52 ? R.pick(MEL) : p < 0.8 ? R.pick(SML) : null; if (k) add(k, s.x, s.y + 0.06, s.z); }
  add('pistol', 45.6, 1.2, 35); add('axe', 39.4, 0.2, 38.2); add('bat', 40.9, 0.2, 31.4); add('pistol', 39.6, 0.2, 27); for (const h of heavy) add(h.kind, h.x, h.y, h.z, h.yaw);

  const spawns = [[39.3, 35], [40.8, 33], [38.5, 31.5], [40.6, 28.8], [39, 25], [44.3, 25.9], [32, 38], [35, 38], [48.4, 33.4], [44.2, 37]].map(([x, z]) => ({ x, z }));
  yard = true; const zspawns = R.shuffle([[12, 34], [6, 46], [18, 54], [26, 60], [36, 67], [48, 61], [58, 66], [68, 60], [80, 64], [90, 60], [92, 42], [82, 43], [70, 44], [84, 24], [78, 6], [58, 4], [46, 5], [30, 4], [12, 5], [5, 16], [18, 32], [74, 54], [40, 55], [30, 47], [56, 34]].map(([x, z]) => ({ x, z: zz(z) })).concat([{ x: 56.5, z: 14 }, { x: 62.6, z: 27 }, { x: 34, z: 12.6 }]));
  const inside = (x, z) => x > 29.58 && x < 64.56 && z > 8 && z < 40;
  return { seed, boxes, gates, doors, lamps, objs, spawns, zspawns, inside, H };
}
