// The maps. A building never changes; what is lying around in it does. Every map is W by D metres, made of boxes
// with the same kit of parts: walls with openings, lamps, places where loot may turn up, and loose things.
// To add one: write a function like suburbia() and put it in MAPS. The menu, the rounds and online play use that list.
import { rng } from './util.js';

export const W = 96, D = 79;
export const M = { PLASTER: 0, WOOD: 1, BRICK: 2, CONCRETE: 3, METAL: 4, CLOTH: 5, TILE: 6, ASPHALT: 7, PAVING: 8, GLOW: 9, RUBBER: 10, ROOF: 11, GLASS: 12, PAINT: 13, GRASS: 14 };
// How much energy (joules per metre) each material takes from a bullet.
export const RESIST = [900, 2200, 4200, 9000, 26000, 500, 9000, 9000, 9000, 900, 3000, 5000, 700, 9000, 9000];
export const GATE_H = 2.3, SLOTS = [0.42, 0.92, 1.42, 1.92];

const WH = 0xf3f2ee, W2 = 0xe7e6e1, W3 = 0xd9d8d3, RED = 0xc9312b, DK = 0x3a3f45, FR = 0x33566e, YL = 0xe5b53a, STEEL = 0xb9bec2;

// The parts maps are built from. shift moves everything placed from then on: the gas station's yard uses it.
// Shapes of a box: 0 box, 1 upright post, 2 and 3 lying rollers, 4 and 5 gable roofs (ridge along x or z), 6 ball.
function kit(seed) {
  const R = rng(seed), boxes = [], gates = [], doors = [], lamps = [], spots = [], heavy = [], objs = [], K = { shift: z => z };
  const zz = z => K.shift(z);
  const box = (x0, y0, z0, x1, y1, z1, mat = M.PLASTER, col = WH, solid = true, cyl = 0) => boxes.push({ x0, y0, z0: zz(z0), x1, y1, z1: zz(z1), mat, col, solid, cyl }) - 1;
  const at = (x, y, z, sx, sy, sz, mat, col, solid) => box(x - sx / 2, y, z - sz / 2, x + sx / 2, y + sy, z + sz / 2, mat, col, solid);
  const tube = (x, y, z, r, h, mat, col, solid = true) => box(x - r, y, z - r, x + r, y + h, z + r, mat, col, solid, 1);
  const roll = (x, y, z, r, w, ax, mat, col, solid = true) => (ax ? box(x - r, y - r, z - w / 2, x + r, y + r, z + w / 2, mat, col, solid, 3) : box(x - w / 2, y - r, z - r, x + w / 2, y + r, z + r, mat, col, solid, 2));
  const ball = (x, y, z, r, mat, col, h = r) => box(x - r, y - h, z - r, x + r, y + h, z + r, mat, col, false, 6);
  const gable = (x0, y0, z0, x1, y1, z1, ax, col) => box(x0, y0, z0, x1, y1, z1, M.ROOF, col, true, ax ? 5 : 4);
  const spot = (x, y, z, k = 'any') => spots.push({ x, y, z: zz(z), k });
  const paint = (x0, z0, x1, z1, col, mat = M.PAINT) => box(x0, 0, z0, x1, 0.008, z1, mat, col, false);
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
  const car = (x, z, turn, col, van) => { // built nose towards -z, then swapped for sideways cars
    const P = (a, y0, b, c, y1, d, m, cc, solid) => (turn ? box(x + b, y0, z + a, x + d, y1, z + c, m, cc, solid) : box(x + a, y0, z + b, x + c, y1, z + d, m, cc, solid)), h = van ? 1.95 : 1.42;
    P(-0.9, 0.32, -2.15, 0.9, 0.86, 2.15, M.METAL, col); P(-0.8, 0.86, van ? -1.45 : -0.75, 0.8, h, van ? 2.1 : 1.45, M.METAL, col);
    P(-0.83, 0.93, van ? -1.2 : -0.55, 0.83, h - 0.12, van ? 0.2 : 1.25, M.GLASS, 0x2b3b46, false); P(-0.7, 0.93, van ? -1.48 : -0.78, 0.7, h - 0.12, van ? 2.13 : 1.48, M.GLASS, 0x2b3b46, false);
    P(-0.92, 0.3, -2.22, 0.92, 0.5, -2.05, M.METAL, DK); P(-0.92, 0.3, 2.05, 0.92, 0.5, 2.22, M.METAL, DK); for (const s of [-1, 1]) { P(s * 0.62 - 0.17, 0.62, -2.18, s * 0.62 + 0.17, 0.76, -2.12, M.GLOW, 0xfff3d0, false); P(s * 0.68 - 0.14, 0.62, 2.12, s * 0.68 + 0.14, 0.76, 2.18, M.PAINT, RED, false); }
    for (const a of [-0.86, 0.86]) for (const b of [-1.35, 1.35]) { const [u, v] = turn ? [x + b, z + a] : [x + a, z + b]; roll(u, 0.33, v, 0.33, 0.24, turn ? 1 : 0, M.RUBBER, 0x25272a); roll(u, 0.33, v, 0.17, 0.26, turn ? 1 : 0, M.METAL, STEEL, false); }
  };
  const goods = (x0, y, z0, x1, z1) => { const alongX = x1 - x0 > z1 - z0, L = alongX ? x1 - x0 : z1 - z0; for (let t = 0.12; t < L - 0.12;) { const s = R.range(0.14, 0.3), h = R.range(0.14, 0.3); if (R.chance(0.6)) { const c = R.pick([WH, W2, W3, 0xc7d3d8, 0xdcc9a8, 0xd6a49a, 0xa9c0a6, 0xb9c4da]); if (alongX) box(x0 + t, y, z0 + 0.06, x0 + t + s, y + h, z1 - 0.06, M.CLOTH, c, false); else box(x0 + 0.06, y, z0 + t, x1 - 0.06, y + h, z0 + t + s, M.CLOTH, c, false); } t += s + 0.03; } };
  const prop = (kind, ...p) => p.forEach(([x, z, y = 0.5]) => heavy.push({ kind, x, y, z: zz(z), yaw: R.range(-3, 3) }));
  // What turns up where. Every place in spots gets a gun, a weapon, supplies or nothing.
  const GUN = ['pistol', 'pistol', 'pistol', 'revolver', 'shotgun', 'sawnoff', 'smg', 'rifle', 'sniper'], MEL = ['axe', 'bat', 'crowbar', 'machete', 'hammer', 'wrench', 'pan', 'pipe', 'shovel'], SML = ['ammo', 'ammo', 'medkit', 'bandage', 'can', 'bottle', 'soda', 'hammer', 'pan'];
  const add = (kind, x, y, z, yaw = R.range(-3, 3)) => objs.push({ kind, x, y, z, yaw });
  const loot = () => {
    for (const s of R.shuffle(spots)) { const p = R(); let k = null; if (s.k === 'gun') k = p < 0.42 ? R.pick(GUN) : p < 0.62 ? 'ammo' : p < 0.8 ? R.pick(MEL) : null; else if (s.k === 'melee') k = p < 0.8 ? R.pick(MEL) : R.pick(GUN); else if (s.k === 'small') k = p < 0.62 ? R.pick(SML) : null; else k = p < 0.24 ? R.pick(GUN) : p < 0.52 ? R.pick(MEL) : p < 0.8 ? R.pick(SML) : null; if (k) add(k, s.x, s.y + 0.06, s.z); }
  };
  return Object.assign(K, { seed, R, boxes, gates, doors, lamps, objs, heavy, box, at, tube, roll, ball, gable, spot, paint, wall, car, goods, prop, add, loot });
}

function station(seed) {
  // The yard is drawn for a 22 m deep building. The real one is DEEP metres deeper, so everything in front of the old middle moves out.
  const DEEP = 7; let yard = true; const K = kit(seed), zz = K.shift = z => (yard && z >= 19 ? z + DEEP : z), { R, boxes, gates, doors, lamps, objs, heavy, box, at, tube, spot, paint, wall, car, goods, prop, add, loot } = K;

  // ---- ground
  box(0, -0.4, 0, W, 0, 58, M.CONCRETE, 0xb9b8b3); box(0, -0.4, 58, W, -0.0, 72, M.ASPHALT, 0x55585c); box(0, -0.3, 55.6, 16, 0.1, 58, M.PAVING, 0xd3d1ca); box(30, -0.3, 55.6, 62, 0.1, 58, M.PAVING, 0xd3d1ca); box(78, -0.3, 55.6, W, 0.1, 58, M.PAVING, 0xd3d1ca); box(0, -0.3, 69.6, W, 0.1, 72, M.PAVING, 0xd3d1ca);
  for (let x = 2; x < W; x += 6) { paint(x, 63.4, x + 3, 63.56, 0xf0efe8); } paint(0, 58.5, W, 58.62, YL); paint(0, 69.0, W, 69.12, YL);
  for (let i = 0; i < 8; i++) paint(44 + i * 0.95, 59, 44.5 + i * 0.95, 68.6, 0xf0efe8);

  yard = false; // from here on: the building, in real coordinates
  const H = 4.8, w = R.int, few = () => R.pick([0b1011, 0b0110, 0b1101, 0b0101, 0b1110, 0b1010, 0b0011]);
  const wins = (x, n) => Array.from({ length: n }, (_, i) => [x + i * 1.86, x + i * 1.86 + 1.7, 'win', few()]);
  wall(0, 37, 31.44, 62.7, H, 0.24, 1, [...wins(32.64, 2), [38.4, 40.1, 'double', 0b0110], ...wins(42.2, 2), [49.1, 53.3, 'bay'], [55.3, 59.5, 'bay']]);
  wall(1, 31.44, 8, 37, H, 0.24, -1, [[11.2, 12.4, 'door', few()], ...wins(20.8, 3), ...wins(29.2, 3)]);
  wall(1, 62.7, 8, 37, H, 0.24, 1, [[14, 15.2, 'door', few()], ...wins(22, 2)]);
  wall(0, 8, 31.44, 62.7, H, 0.24, -1, [[32.8, 34, 'door', few()], [53.6, 55.3, 'win', few()]]);
  wall(0, 16.4, 31.44, 47.7, H, 0.16, 1, [[32.2, 33.4, 'door'], [41.3, 42.5, 'door']]); wall(1, 47.7, 8, 37, H, 0.2, 1, [[11, 12.2, 'door'], [30.3, 31.5, 'door']]);
  wall(1, 37.6, 8, 16.4, H, 0.14, 1, [[13, 14.2, 'door']]); wall(1, 43.4, 8, 16.4, H, 0.14, 1, [[12.6, 13.8, 'door']]);
  // one bay is shut for good, the other jammed half open
  box(55.3, 0, 36.92, 59.5, 2.52, 37.05, M.METAL, W3); box(49.1, 1.75, 36.92, 53.3, 2.52, 37.05, M.METAL, W3);
  // floors, ceiling and the red roof
  box(31.44, 0, 8, 47.7, 0.012, 37, M.TILE, 0xeceae4, false); box(47.7, 0, 8, 62.7, 0.012, 37, M.CONCRETE, 0xc6c5c0, false);
  box(31.32, H, 7.88, 62.82, H + 0.16, 37.12, M.PLASTER, WH); box(30.64, H + 0.16, 7.2, 63.5, H + 0.85, 37.9, M.ROOF, RED); box(30.54, H + 0.1, 37.8, 63.6, H + 0.3, 38.0, M.METAL, WH); box(30.54, H + 0.1, 7.1, 63.6, H + 0.3, 7.3, M.METAL, WH); box(36, H + 0.85, 18, 39, H + 1.7, 21, M.METAL, W2); box(53, H + 0.85, 22, 56, H + 1.8, 25.4, M.METAL, W2);
  box(35.4, H + 0.3, 37.95, 43.2, H + 1.5, 38.2, M.PLASTER, WH); box(35.6, H + 0.5, 38.2, 43, H + 1.3, 38.24, M.ROOF, RED, false); for (let i = 0; i < 5; i++) box(36.5 + i * 1.2, H + 0.7, 38.24, 37.2 + i * 1.2, H + 1.1, 38.28, M.GLOW, 0xfffaf0, false);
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
  car(74.2, 36.2, 0, WH); car(84.1, 36, 0, W2, 1); car(77.5, 48.2, 0, W3); car(87.4, 48, 0, WH); car(49, 43.5, 1, WH); car(12, 61.3, 1, W2); car(70, 66, 1, WH, 1);
  for (const z of [51, 54]) tube(19 + (z - 51) / 3 * 3, 0, 52.5, 0.16, 5.2, M.METAL, STEEL); box(18.4, 4.6, 52.2, 22.6, 8, 52.8, M.PLASTER, WH); box(18.5, 7, 52.15, 22.5, 7.9, 52.85, M.ROOF, RED, false); for (let i = 0; i < 3; i++) { box(18.9, 4.85 + i * 0.7, 52.14, 20.6, 5.35 + i * 0.7, 52.86, M.PAINT, DK, false); box(21, 4.95 + i * 0.7, 52.14, 22.1, 5.25 + i * 0.7, 52.86, M.GLOW, [0xffc861, 0xffc861, 0x9be08a][i], false); }

  // ---- outside clutter and the edge of the world
  for (const x of [37.2, 41.4, 48.7, 54.3, 60.4]) tube(x, 0, 32, 0.09, 1, M.METAL, YL); box(31.4, 0, 30.5, 33.2, 1.75, 31.4, M.METAL, WH); box(31.55, 1.05, 31.4, 33.05, 1.6, 31.42, M.PAINT, 0x5b9cc0, false); box(43.4, 0, 30.6, 45.4, 0.45, 31.1, M.WOOD, 0xb9854f); box(46.2, 0, 30.4, 48.4, 1.6, 31.2, M.METAL, W3); for (let i = 0; i < 3; i++) tube(46.6 + i * 0.7, 0.1, 30.8, 0.26, 0.6, M.METAL, WH, false);
  box(14, 0, 9, 17.6, 1.35, 11, M.METAL, 0x4f7a5a); box(13.95, 1.35, 8.95, 17.65, 1.45, 11.05, M.METAL, 0x3c5e45); box(8, 0, 22, 14.5, 3, 29, M.PLASTER, WH); box(7.6, 3, 21.6, 14.9, 3.35, 29.4, M.ROOF, RED); box(14.5, 0.2, 24, 14.56, 2.3, 27.4, M.METAL, W3); // car wash shed
  box(40, 0, 3.5, 42.4, 1.5, 5.4, M.METAL, W2); box(66, 0, 5, 69, 0.9, 7, M.CONCRETE, W2); at(80, 0, 22, 1.1, 1.5, 0.7, M.METAL, WH); at(80, 1.5, 22, 1.2, 0.2, 0.8, M.METAL, 0x4a86b0); box(76, 0, 9, 92, 0.12, 27, M.PAVING, 0xcfcdc6); box(80, 0.12, 13, 82, 0.85, 14, M.WOOD, 0xb9854f); box(86, 0.12, 18, 88, 0.85, 19, M.WOOD, 0xb9854f);
  const edge = (x0, z0, x1, z1, h) => box(x0, 0, z0, x1, h, z1, M.PLASTER, W2); edge(0, 0, W, 0.5, 2.7); edge(0, 0, 0.5, 58, 2.7); edge(W - 0.5, 0, W, 58, 2.7); for (let i = 0; i < 6; i++) { const h = R.range(5, 11); box(i * 16 + 0.2, 0, 71.1, i * 16 + 15.8, h, 72, M.PLASTER, i % 2 ? WH : W2); for (let k = 0; k < 6; k++) for (let y = 1.4; y < h - 1; y += 2) box(i * 16 + 1.4 + k * 2.4, y, 71.07, i * 16 + 2.7 + k * 2.4, y + 1.2, 71.1, M.GLASS, 0x5c7280, false); }
  for (const x of [0.2, W - 1]) for (let z = 58.4; z < 71; z += 2.6) { box(x, 0, z, x + 0.8, 1.05, z + 2.3, M.CONCRETE, W2); box(x - 0.01, 0.62, z, x + 0.81, 0.82, z + 2.3, M.PAINT, 0xd8762b, false); }

  // ---- shop: aisles run from the front windows to the back
  yard = false; car(57.5, 28.4, 0, W2);
  const shelf = (x, z, len) => { box(x - 0.045, 0, z, x + 0.045, 1.55, z + len, M.METAL, W2); for (const y of [0.12, 0.6, 1.08]) { box(x - 0.42, y - 0.04, z, x + 0.42, y, z + len, M.METAL, WH); for (const s of [0, 1]) goods(x - 0.4 + s * 0.45, y, z, x - 0.05 + s * 0.45, z + len); } box(x - 0.42, 0, z, x + 0.42, 0.08, z + len, M.METAL, W3); for (const y of [0.62, 1.1]) for (const s of [-1, 1]) spot(x + s * 0.24, y + 0.06, z + R.range(0.4, len - 0.4), 'small'); spot(x, 1.62, z + R.range(0.5, len - 0.5), 'gun'); };
  shelf(36.5, 20, 5.4); shelf(36.5, 27.2, 5.4); for (const x of [42.4, 45.3]) { shelf(x, 20, 4.4); shelf(x, 26, 3.8); }
  box(42.4, 0, 31.9, 47.6, 1.02, 32.7, M.WOOD, WH); box(42.3, 1.02, 31.8, 47.6, 1.1, 32.8, M.WOOD, 0xb9854f); box(46.8, 0, 32.7, 47.6, 1.02, 35.6, M.WOOD, WH); box(46.7, 1.02, 32.7, 47.6, 1.1, 35.7, M.WOOD, 0xb9854f); at(44, 1.1, 32.3, 0.5, 0.32, 0.45, M.METAL, DK); at(44, 1.42, 32.25, 0.42, 0.26, 0.06, M.GLASS, 0x2b3b46, false); spot(45.4, 1.16, 32.3, 'gun'); spot(46.3, 1.16, 32.3, 'small'); spot(47.2, 1.16, 34.3, 'any'); box(42.2, 0, 35.9, 46, 2, 36.4, M.METAL, WH); for (const y of [0.7, 1.35]) goods(42.3, y, 35.76, 45.9, 36);
  for (let i = 2; i < 6; i++) { const x = 31 + i * 1.6; box(x, 0, 16.5, x + 1.56, 2.2, 17.25, M.METAL, WH); box(x + 0.1, 0.25, 17.24, x + 1.46, 2.05, 17.28, M.GLASS, 0x9cc7d6, false); box(x + 1.38, 0.9, 17.28, x + 1.42, 1.4, 17.33, M.METAL, STEEL, false); }
  box(43.3, 0, 16.5, 47.4, 0.92, 17.2, M.WOOD, WH); box(43.25, 0.92, 16.48, 47.45, 1, 17.25, M.METAL, W3); at(44, 1, 16.85, 0.5, 0.6, 0.45, M.METAL, DK); at(45, 1, 16.85, 0.4, 0.45, 0.4, M.METAL, RED); spot(45.8, 1.06, 16.9, 'small'); spot(46.8, 1.06, 16.9, 'any');
  // storage, office, washroom
  for (const [x, z] of [[34.8, 9]]) { for (const y of [0.1, 0.8, 1.5]) box(x, y, z - 0.6, x + 2.6, y + 0.06, z + 0.2, M.METAL, W2); for (const a of [0, 2.54]) for (const b of [-0.6, 0.14]) box(x + a, 0, z + b, x + a + 0.06, 2, z + b + 0.06, M.METAL, STEEL); spot(x + 0.6, 0.92, z - 0.2, 'any'); spot(x + 1.8, 1.62, z - 0.2, 'gun'); goods(x, 0.16, z - 0.5, x + 2.5, z + 0.1); }
  box(38.6, 0, 9, 41.2, 0.74, 10, M.WOOD, 0xb9854f); at(39.8, 0.74, 9.4, 0.55, 0.4, 0.08, M.GLASS, 0x2b3b46, false); spot(39.1, 0.8, 9.5, 'gun'); spot(40.7, 0.8, 9.5, 'small'); at(42.7, 0, 9, 0.9, 1.2, 0.8, M.METAL, 0x5d666e); spot(42.7, 1.26, 9, 'gun');
  box(45.5, 0.15, 8.1, 45.56, 2, 10.4, M.PLASTER, W2); at(46.6, 0, 8.6, 0.42, 0.42, 0.6, M.TILE, WH); box(44.4, 0.75, 15.6, 47.2, 0.9, 16.3, M.TILE, WH); box(44.4, 1.2, 16.28, 47.2, 2.1, 16.31, M.GLASS, 0xb5ccd4, false); spot(45.6, 0.96, 15.9, 'small');
  // garage: lift, bench, tool chest
  box(48, 0, 17, 48.8, 0.9, 24, M.WOOD, 0xb9854f); spot(48.4, 0.96, 18, 'melee'); spot(48.4, 0.96, 20.5, 'melee'); spot(48.4, 0.96, 23, 'gun'); at(49.7, 0, 34.6, 1.2, 1.05, 0.6, M.METAL, RED); for (const y of [0.3, 0.6, 0.85]) at(49.7, y, 34.28, 1, 0.03, 0.05, M.METAL, STEEL, false); spot(49.7, 1.1, 34.6, 'melee'); for (const x of [56.2, 58.8]) box(x - 0.12, 0, 28, x + 0.12, 2.6, 28.7, M.METAL, 0x4a86b0); box(50.4, 0, 8.3, 52.8, 1.9, 8.9, M.METAL, W2); spot(51.4, 1.96, 8.6, 'any'); spot(61.3, 0.1, 11, 'any'); spot(54.2, 0.1, 32.5, 'any'); spot(54, 0.1, 20, 'any');

  for (const [x, z, r] of [[35, 20, 6.6], [40, 20, 6.6], [44.8, 20, 6.6], [35, 26.5, 6.6], [40, 26.5, 6.6], [44.8, 26.5, 6.6], [35, 33, 6.6], [40, 33, 6.6], [44.8, 33, 6.6], [34.6, 12, 6], [40.5, 12, 5], [45.6, 12.4, 5], [51.6, 13, 7], [58.6, 13, 7], [51.6, 22, 7], [58.6, 22, 7], [51.6, 31, 7], [58.6, 32.4, 7]]) { lamps.push({ x, y: H, z, r: r + 0.8, c: x > 47.7 ? [0.56, 0.58, 0.61] : [0.58, 0.565, 0.53] }); box(x - 0.6, H - 0.05, z - 0.15, x + 0.6, H - 0.005, z + 0.15, M.GLOW, 0xffffff, false); }

  // ---- loose things
  yard = true;
  for (const [x, z] of [[43, 45], [24.8, 34], [21, 44], [70.6, 41], [80, 41], [90, 30], [10, 40], [15, 16], [33, 5], [56, 5], [50, 60], [28, 65], [85, 62], [65, 53], [4, 30], [19, 25], [88, 14]]) spot(x, 0.1, z, 'any');
  prop('crate', [18.5, 14], [71, 6]); prop('barrel', [22.6, 9.6], [22.4, 28.5], [73, 27]); prop('tyre', [16, 38], [74, 24]); prop('chair', [81, 15.2]); prop('cone', [44, 52], [47, 52.5], [66, 40], [66, 46], [25, 57], [71, 57]); prop('bin', [41.7, 31.6], [54.3, 31.8], [28, 52], [63.6, 48]); prop('jerry', [52, 40.8, 0.6], [44, 46.7, 0.6], [83, 24]); prop('plank', [22, 20], [25.6, 12]);
  yard = false; prop('crate', [32.2, 10.4], [32.3, 14.2], [36.6, 14.8], [35.6, 13.8], [50.7, 25.6], [32.2, 26.4]); prop('barrel', [61.5, 34.5], [60.7, 35.6], [61.7, 20]); prop('tyre', [61.5, 9.4], [61.6, 9.4, 0.8], [61.5, 9.5, 1.1], [54.2, 34.4]); prop('chair', [40, 11], [38.8, 12.6], [44.8, 33.8]); prop('carton', [33.6, 13.4], [34.4, 14.8], [46.9, 25.4], [46.8, 19], [38.9, 18.6], [46.2, 35.2]); prop('jerry', [52.7, 35.4], [49.9, 9.8]); prop('plank', [34, 11.4], [35.2, 12.2], [51, 28], [52, 27], [46.8, 21], [40, 18.6], [32.4, 33.8], [35, 26.4]);

  loot(); add('pistol', 45.6, 1.2, 32.3); add('axe', 39.4, 0.2, 35.2); add('bat', 40.9, 0.2, 29); add('pistol', 39.6, 0.2, 25); for (const h of heavy) add(h.kind, h.x, h.y, h.z, h.yaw);

  const spawns = [[39.3, 32.4], [40.9, 31], [38.4, 29.6], [40.4, 27], [38.6, 23.4], [43.9, 25.2], [33.4, 34.8], [36, 34.8], [46.7, 30.9], [44, 34.6]].map(([x, z]) => ({ x, z }));
  yard = true; const zspawns = R.shuffle([[12, 34], [6, 46], [18, 54], [26, 60], [36, 67], [48, 61], [58, 66], [68, 60], [80, 64], [90, 60], [92, 42], [82, 43], [70, 44], [84, 24], [78, 6], [58, 4], [46, 5], [30, 4], [12, 5], [5, 16], [18, 32], [74, 54], [40, 55], [30, 47], [56, 34]].map(([x, z]) => ({ x, z: zz(z) })).concat([{ x: 55, z: 14 }, { x: 60.8, z: 25 }, { x: 36, z: 12.2 }]));
  return { seed, boxes, gates, doors, lamps, objs, spawns, zspawns, H, menu: { x: 36.4, z: 41.6 }, top: [38, 4.82, 4], porch: [4.3, 5, 31] };
}

// A family house with a garage and a fenced backyard, on a street of houses that are locked up.
function suburbia(seed) {
  const K = kit(seed), { R, boxes, gates, doors, lamps, objs, heavy, box, at, tube, ball, gable, spot, paint, wall, car, goods, prop, add, loot } = K;
  const H = 3.4, OAK = 0xb9854f, SLATE = 0x587184, BRICKY = 0xb4553f, SAGE = 0x6f8a72, LAWN = 0xa3bb8f, HEDGE = 0x6f9562, GLASS = 0x5c7280, few = () => R.pick([0b1011, 0b0110, 0b1101, 0b0101, 0b1110, 0b1010, 0b0011]);

  // ---- ground, street and driveways
  box(-24, -0.4, -16, W + 24, 0, 56.5, M.GRASS, LAWN); box(-24, -0.4, 58.5, W + 24, 0, 68.5, M.ASPHALT, 0x55585c); box(-24, -0.4, 70.5, W + 24, 0, D + 16, M.GRASS, LAWN);
  box(-24, -0.3, 56.5, W + 24, 0.1, 58.5, M.PAVING, 0xd3d1ca); box(-24, -0.3, 68.5, W + 24, 0.1, 70.5, M.PAVING, 0xd3d1ca);
  for (let x = -20; x < W + 20; x += 6) paint(x, 63.42, x + 3, 63.58, 0xf0efe8);
  const slabs = (x0, z0, x1, z1, col = 0xcbc9c3) => box(x0, 0, z0, x1, 0.012, z1, M.CONCRETE, col, false);
  slabs(57, 44, 65.2, 56.5); slabs(42.2, 47, 43.8, 56.5); slabs(4, 44, 9, 56.5); slabs(84, 44, 90, 56.5);

  // ---- houses you cannot get into: painted doors, frames and a few boarded windows
  const FRAME = 0x33566e, DOOR = [0x2f7f86, 0xc78a3a, 0x4a7a56, 0x9a4a40];
  const house = (x0, z0, x1, z1, face, o = {}) => {
    const y1 = o.tall ? 5.9 : 3.1, zf = face > 0 ? z1 : z0, out = (x, y, w, h, t, m, c) => box(x, y, face > 0 ? zf : zf - t, x + w, y + h, face > 0 ? zf + t : zf, m, c, false), L = x1 - x0;
    box(x0, 0, z0, x1, y1, z1, M.PLASTER, o.col || WH); box(x0 - 0.02, 0, z0 - 0.02, x1 + 0.02, 0.3, z1 + 0.02, M.CONCRETE, W3); const ax = o.ax || 0; gable(x0 - 0.5, y1, z0 - 0.5, x1 + 0.5, y1 + (ax ? L : z1 - z0) * 0.24, z1 + 0.5, ax, o.roof || SLATE); if (o.chim) box(x0 + 1.4, y1, (z0 + z1) / 2 - 1.4, x0 + 2.3, y1 + (z1 - z0) * 0.24 + 0.7, (z0 + z1) / 2 - 0.6, M.BRICK, BRICKY);
    const win = (x, y, w, h, b) => { out(x - 0.1, y - 0.1, w + 0.2, h + 0.2, 0.05, M.METAL, FRAME); out(x, y, w, h, 0.08, M.GLASS, GLASS); out(x + w / 2 - 0.03, y, 0.06, h, 0.1, M.METAL, FRAME); if (b) for (let i = 0; i < 2; i++) out(x - 0.16, y + 0.25 + i * 0.6, w + 0.32, 0.2, 0.14, M.WOOD, i ? 0xc6935c : OAK); };
    const d = o.door ?? L * 0.45; out(x0 + d - 0.1, 0, 1.2, 2.25, 0.06, M.METAL, WH); out(x0 + d, 0, 1, 2.15, 0.1, M.WOOD, o.dcol || DOOR[boxes.length % 4]); out(x0 + d + 0.82, 1, 0.06, 0.2, 0.16, M.METAL, DK); out(x0 + d - 0.5, 0, 2, 0.1, 1.1, M.PAVING, 0xd3d1ca); out(x0 + d - 0.6, 2.45, 2.2, 0.12, 1.2, M.ROOF, o.roof || SLATE);
    for (let x = 1; x + 1.7 < L; x += 2.7) { if (x + 1.7 > d - 0.3 && x < d + 1.3 || o.gar && x + 1.9 > o.gar && x < o.gar + 4.6) continue; win(x0 + x, 0.85, 1.6, 1.35, R.chance(0.35)); } if (o.gar) { out(x0 + o.gar, 0, 4.4, 2.4, 0.08, M.METAL, W3); for (let i = 1; i < 4; i++) out(x0 + o.gar, i * 0.6, 4.4, 0.03, 0.1, M.METAL, 0xb9bec2); }
    if (o.tall) for (let x = 1.2; x + 1.4 < L; x += 2.6) win(x0 + x, 3.7, 1.3, 1.25);
  };
  house(2.4, 26, 17.4, 43, 1, { tall: 1, roof: BRICKY, chim: 1, door: 8.4, gar: 1.8 }); house(78.6, 27, 93.6, 43, 1, { roof: SAGE, door: 3, gar: 6.4, ax: 0 });
  house(-15, 26, -1.6, 42, 1, { roof: SLATE, tall: 1 }); house(98, 26, 111, 42, 1, { roof: BRICKY });
  [[-13, 14, SAGE], [5, 15, SLATE, 1, 9.6], [24.5, 13, BRICKY, 0, 0, 1], [42, 16, SAGE, 1, 10.4], [62.5, 13, SLATE, 0, 0, 1], [80, 14, BRICKY, 1, 8.6], [98, 13, SAGE]].forEach(([x, w, roof, tall, gar, chim]) => house(x, 74.6, x + w, 85, -1, { roof, tall, gar, chim, door: 4 + (x * 7 % 3) }));
  for (const [x, w, roof, tall] of [[3, 14, SAGE], [24, 15, BRICKY, 1], [46, 13, SLATE], [66, 16, SAGE, 1]]) house(x, -11, x + w, -2.2, 1, { roof, tall });

  // ---- the house. The rooms are all on one floor; upstairs is only for show.
  const wins = (x, n) => Array.from({ length: n }, (_, i) => [x + i * 1.86, x + i * 1.86 + 1.7, 'win', few()]), T = 0.22, I = 0.14;
  wall(0, 44, 30, 56, H, T, 1, [...wins(31.4, 2), [36.6, 38.3, 'win', few()], [42.4, 43.6, 'door', 0b0110], ...wins(47.2, 2), [52.6, 54.3, 'win', few()]]);
  wall(1, 30, 24, 44, H, T, -1, [[26.6, 28.3, 'win', few()], [36.4, 38.1, 'win', few()], [40.2, 41.9, 'win', few()]]);
  wall(0, 24, 30, 56, H, T, -1, [[32.4, 34.1, 'win', few()], [42.4, 43.6, 'door', few()], [48.8, 50.6, 'double', 0b0101], [52.6, 54.3, 'win', few()]]);
  wall(1, 56, 24, 44, H, T, 1, [[25.2, 26.9, 'win', few()], [36, 37.2, 'door']]);
  wall(1, 41, 24, 44, H, I, 1, [[30.4, 31.6, 'door'], [36.6, 39.4, 'open']]); wall(1, 45.2, 24, 44, H, I, 1, [[25.6, 28, 'open'], [37.6, 40.4, 'open']]);
  wall(0, 34, 30, 41, H, I, 1, [[32.8, 34, 'door']]); wall(1, 37, 24, 34, H, I, 1, [[27, 28.2, 'door']]); wall(0, 34, 45.2, 56, H, I, 1, [[47.6, 53, 'open']]);
  // garage: one wide door, jammed half open
  wall(0, 44, 56, 66, H, T, 1, [[57.4, 64.8, 'bay']]); box(57.4, 1.75, 43.92, 64.8, 2.52, 44.05, M.METAL, W3); wall(1, 66, 28, 44, H, T, 1, [[30.6, 31.8, 'door', few()], [37.4, 39.1, 'win', few()]]); wall(0, 28, 56, 66, H, T, -1, []);
  box(30, 0, 24, 56, 0.012, 44, M.WOOD, 0xe6dccb, false); box(37, 0.012, 24, 41, 0.02, 34, M.TILE, 0xeceae4, false); box(45.2, 0.012, 24, 56, 0.02, 34, M.TILE, 0xeceae4, false); box(56, 0, 28, 66, 0.012, 44, M.CONCRETE, 0xc6c5c0, false);
  box(29.9, H, 23.9, 56.1, H + 0.16, 44.1, M.PLASTER, WH); box(56, H, 27.9, 66.1, H + 0.16, 44.1, M.PLASTER, WH);
  box(30, H + 0.16, 24, 56, 6.3, 44, M.PLASTER, WH); box(29.94, H + 0.02, 23.94, 56.06, H + 0.24, 44.06, M.METAL, W2); gable(29.3, 6.3, 23.3, 56.7, 10.4, 44.7, 0, SLATE); gable(55.6, H + 0.16, 27.4, 66.7, 5.9, 44.7, 1, SLATE); box(33, 6.6, 30, 34.2, 11.2, 31.2, M.BRICK, BRICKY);
  const up = (x, z, w, ax, s) => { const q = (a, y0, b, y1, t, m, c) => (ax ? box(s > 0 ? x : x - t, y0, z + a, s > 0 ? x + t : x, y1, z + b, m, c, false) : box(x + a, y0, s > 0 ? z : z - t, x + b, y1, s > 0 ? z + t : z, m, c, false)); q(-0.1, 4.1, w + 0.1, 5.7, 0.06, M.METAL, FRAME); q(0, 4.2, w, 5.6, 0.09, M.GLASS, GLASS); q(w / 2 - 0.03, 4.2, w / 2 + 0.03, 5.6, 0.11, M.METAL, FRAME); q(-0.1, 4.86, w + 0.1, 4.92, 0.11, M.METAL, FRAME); };
  for (const x of [32, 37, 42.2, 47.4, 52]) { up(x, 44, 1.6, 0, 1); up(x, 24, 1.6, 0, -1); } for (const z of [28, 33, 38]) { up(30, z, 1.6, 1, -1); }
  // porch
  box(39.4, 0, 44.1, 46.8, 0.09, 47, M.PAVING, 0xd3d1ca); for (const x of [39.7, 46.5]) tube(x, 0.09, 46.7, 0.11, 2.75, M.PLASTER, WH); box(39.2, 2.84, 44, 47, 3.0, 47.2, M.PLASTER, WH); gable(39, 3.0, 43.9, 47.2, 3.9, 47.4, 1, SLATE); at(41.6, 0.09, 45, 0.8, 0.02, 0.5, M.CLOTH, 0x8a6a4a, false); for (const x of [40, 46.2]) { tube(x, 0.09, 45, 0.2, 0.36, M.CONCRETE, W2); ball(x, 0.72, 45, 0.32, M.GRASS, HEDGE); }

  // ---- rooms: living, dining, kitchen, bedroom, bath, hall, garage
  box(34.4, 0.012, 35.4, 39.6, 0.024, 39.4, M.CLOTH, 0xb3c3cc, false); box(35.2, 0, 34.15, 39, 0.5, 34.65, M.WOOD, OAK); box(36.2, 0.56, 34.2, 38.2, 1.5, 34.28, M.GLASS, 0x25333c); box(36.8, 0.5, 34.2, 37.6, 0.56, 34.5, M.METAL, DK, false); spot(35.6, 0.56, 34.4, 'small');
  box(35.3, 0, 38.5, 39.1, 0.44, 39.4, M.CLOTH, W2); box(35.3, 0.44, 39.15, 39.1, 0.92, 39.45, M.CLOTH, W2); for (const x of [35.15, 39.0]) box(x, 0, 38.45, x + 0.25, 0.62, 39.45, M.CLOTH, W2); for (const x of [36, 38.3]) box(x, 0.44, 38.95, x + 0.45, 0.8, 39.15, M.CLOTH, 0x7fa3b8, false);
  box(36.2, 0.3, 36.5, 38.2, 0.4, 37.4, M.WOOD, OAK); for (const x of [36.25, 38.05]) box(x, 0, 36.6, x + 0.1, 0.3, 37.3, M.WOOD, OAK); spot(36.7, 0.46, 36.9, 'gun'); spot(37.7, 0.46, 37, 'small'); box(31, 0, 34.8, 32.2, 0.42, 35.9, M.CLOTH, W2); box(30.8, 0.42, 34.8, 31.05, 0.95, 35.9, M.CLOTH, W2);
  box(40.5, 0, 41, 40.9, 2.1, 43.6, M.METAL, WH); for (const y of [0.3, 0.85, 1.4]) goods(40.36, y, 41.1, 40.7, 43.5); spot(40.7, 2.16, 42.3, 'gun'); tube(31, 0, 43.2, 0.16, 0.05, M.METAL, DK); tube(31, 0, 43.2, 0.025, 1.6, M.METAL, DK); box(30.8, 1.5, 43, 31.2, 1.85, 43.4, M.GLOW, 0xfff0cf, false);
  box(48.8, 0.7, 38.4, 52.4, 0.78, 39.8, M.WOOD, OAK); for (const x of [48.95, 52.05]) for (const z of [38.55, 39.45]) box(x, 0, z, x + 0.1, 0.7, z + 0.1, M.WOOD, OAK); spot(49.6, 0.84, 39.1, 'any'); spot(51.4, 0.84, 39, 'gun'); box(55.25, 0, 38.4, 55.85, 0.9, 42, M.METAL, WH); box(55.2, 0.9, 38.35, 55.88, 0.96, 42.05, M.WOOD, OAK); spot(55.5, 1.02, 39.4, 'small'); spot(55.5, 1.02, 41, 'any'); box(45.32, 0, 41.4, 45.75, 1.9, 43.4, M.METAL, WH); for (const y of [0.25, 0.8, 1.35]) goods(45.42, y, 41.5, 45.88, 43.3);
  box(55.2, 0, 28.3, 55.88, 0.88, 33.8, M.METAL, WH); box(55.12, 0.88, 28.25, 55.88, 0.95, 33.85, M.WOOD, OAK); box(55.48, 1.5, 28.3, 55.88, 2.3, 33.8, M.METAL, WH); at(55.52, 0.95, 31, 0.5, 0.03, 0.8, M.METAL, DK, false); box(55.15, 0.1, 30.6, 55.19, 0.8, 31.4, M.GLASS, 0x25333c, false); spot(55.5, 1.02, 29, 'small'); spot(55.5, 1.02, 32.6, 'melee');
  box(45.4, 0, 28.4, 46.2, 2.0, 29.4, M.METAL, WH); box(46.2, 0.95, 28.42, 46.23, 0.98, 29.38, M.METAL, STEEL, false); box(46.23, 1.1, 28.5, 46.27, 1.5, 28.55, M.METAL, STEEL, false); box(45.32, 0, 24.15, 48.2, 0.88, 24.8, M.METAL, WH); box(45.3, 0.88, 24.12, 48.25, 0.95, 24.86, M.WOOD, OAK); box(46.3, 0.93, 24.3, 47.1, 0.97, 24.7, M.METAL, STEEL, false); spot(47.7, 1.02, 24.5, 'small'); box(49, 0, 28.6, 52.4, 0.9, 29.8, M.METAL, WH); box(48.9, 0.9, 28.5, 52.5, 0.97, 29.9, M.WOOD, OAK); spot(49.7, 1.04, 29.2, 'melee'); spot(51.6, 1.04, 29.2, 'any');
  box(30.2, 0, 29.6, 32.6, 0.4, 31.7, M.WOOD, OAK); box(30.25, 0.4, 29.65, 32.55, 0.62, 31.65, M.CLOTH, WH); box(31, 0.62, 29.62, 32.58, 0.65, 31.68, M.CLOTH, 0x7fa3b8, false); box(30.12, 0, 29.5, 30.24, 1.1, 31.8, M.WOOD, OAK); for (const z of [29.8, 30.8]) box(30.35, 0.62, z, 30.8, 0.74, z + 0.7, M.CLOTH, W2, false); at(30.5, 0, 32.3, 0.5, 0.55, 0.5, M.WOOD, OAK); spot(30.5, 0.62, 32.3, 'gun'); at(30.5, 0, 29, 0.5, 0.55, 0.5, M.WOOD, OAK); spot(30.5, 0.62, 29, 'small'); box(36.25, 0, 29.6, 36.9, 2.1, 32.4, M.METAL, WH); box(36.21, 0.9, 30.95, 36.25, 1.2, 31.05, M.METAL, STEEL, false); box(34.8, 0, 33.3, 36.8, 0.85, 33.88, M.METAL, WH); spot(35.8, 0.92, 33.6, 'any'); box(35.2, 0, 24.2, 36.8, 0.75, 24.9, M.WOOD, OAK); spot(36, 0.82, 24.5, 'any');
  box(37.15, 0, 24.15, 40, 0.55, 25.1, M.TILE, WH); box(37.3, 0.55, 24.3, 39.85, 0.56, 24.95, M.GLASS, 0x9cc7d6, false); at(40.5, 0, 25.6, 0.7, 0.42, 0.42, M.TILE, WH); box(40.7, 0.42, 25.35, 40.92, 0.9, 25.85, M.TILE, WH); box(40.4, 0, 27.2, 40.92, 0.82, 29.2, M.METAL, WH); box(40.36, 0.82, 27.15, 40.92, 0.88, 29.25, M.TILE, W2); box(40.88, 1.2, 27.4, 40.92, 2.1, 29, M.GLASS, 0xb5ccd4, false); spot(40.6, 0.95, 28.2, 'small'); for (const x of [37.6, 38.7]) { box(x - 0.45, 0, 33, x + 0.45, 0.95, 33.85, M.METAL, WH); at(x, 0.3, 32.97, 0.5, 0.45, 0.04, M.GLASS, 0x2b3b46, false); } spot(38.2, 1.02, 33.4, 'small');
  for (let i = 0; i < 9; i++) box(43.7, 0, 35.2 - (i + 1) * 0.62, 45.1, 0.38 * (i + 1), 35.2 - i * 0.62, M.WOOD, i % 2 ? W2 : WH); box(43.62, 0.6, 32.2, 43.7, 3.3, 32.4, M.WOOD, OAK); for (let i = 0; i < 3; i++) box(43.6, 0.7 + i * 0.6, 35.16, 45.12, 0.9 + i * 0.6, 35.24, M.WOOD, i % 2 ? 0xc6935c : OAK); // the stairs are boarded up
  box(41.1, 0, 41, 41.5, 0.8, 42.6, M.WOOD, OAK); spot(41.3, 0.86, 41.8, 'gun'); box(41.8, 0.012, 40.4, 44.2, 0.022, 43.4, M.CLOTH, 0xc9b4a4, false);
  car(62.8, 35.6, 0, WH); box(56.2, 0, 29.4, 57, 0.9, 34.6, M.WOOD, OAK); box(56.12, 1.2, 29.6, 56.16, 2.1, 34.4, M.WOOD, 0xd9b98a, false); spot(56.6, 0.96, 30.2, 'melee'); spot(56.6, 0.96, 32, 'melee'); spot(56.6, 0.96, 33.8, 'gun'); for (const y of [0.1, 0.8, 1.5]) box(65.2, y, 32.8, 65.85, y + 0.06, 36.4, M.METAL, W2); for (const z of [32.8, 36.34]) for (const x of [65.2, 65.79]) box(x, 0, z, x + 0.06, 2, z + 0.06, M.METAL, STEEL); spot(65.5, 0.92, 33.6, 'any'); spot(65.5, 1.62, 35.4, 'gun'); goods(65.3, 0.16, 32.9, 65.8, 36.3); at(58.4, 0, 28.5, 1.2, 1.05, 0.6, M.METAL, 0x4a86b0); spot(58.4, 1.1, 28.5, 'melee');
  for (const [x, z, r] of [[34.6, 39, 7], [39, 42, 5], [43.1, 39.6, 5.5], [43.1, 28, 5.5], [50.6, 39.2, 7], [50.6, 29.2, 7], [33.4, 28.4, 6.4], [39, 28.6, 5.4], [59.6, 33, 7], [62.4, 40, 7]]) { lamps.push({ x, y: H, z, r: r + 2, c: x > 56 ? [0.8, 0.82, 0.85] : [0.92, 0.89, 0.82] }); box(x - 0.4, H - 0.05, z - 0.4, x + 0.4, H - 0.005, z + 0.4, M.GLOW, 0xfff8ea, false); }
  lamps.push({ x: 43, y: 2.8, z: 45.8, r: 5, c: [0.6, 0.55, 0.42] }); box(42.8, 2.76, 45.6, 43.2, 2.84, 46, M.GLOW, 0xfff0cf, false);

  // ---- white fence around the garden, with a gap on each side and a broken stretch at the back
  const fence = (ax, c, a, b, h = 1.65) => { const n = Math.max(1, Math.round((b - a) / 2.3)), d = (b - a) / n, put = (p, q, y0, y1, t, m = M.PAINT) => (ax ? box(c - t, y0, p, c + t, y1, q, m, WH) : box(p, y0, c - t, q, y1, c + t, m, WH)); for (let i = 0; i <= n; i++) put(a + i * d - 0.07, a + i * d + 0.07, 0, h + 0.12, 0.07); for (let i = 0; i < n; i++) { const p = a + i * d + 0.07, q = p + d - 0.14, k = Math.round((q - p) / 0.24); box(ax ? c - 0.012 : p, 0.06, ax ? p : c - 0.012, ax ? c + 0.012 : q, h - 0.14, ax ? q : c + 0.012, M.PAINT, W2); for (let j = 0; j < k; j++) { const u = p + (j + 0.12) * (q - p) / k, w = (q - p) / k * 0.76; ax ? box(c - 0.03, 0.04, u, c + 0.03, h, u + w, M.PAINT, WH, false) : box(u, 0.04, c - 0.03, u + w, h, c + 0.03, M.PAINT, WH, false); } } };
  fence(0, 6, 22, 46.6); fence(0, 6, 49.6, 74); fence(1, 22, 6, 40); fence(1, 74, 6, 40); fence(0, 40, 22, 24.6); fence(0, 40, 27.4, 29.9); fence(0, 40, 66.1, 68.4); fence(0, 40, 71.2, 74); at(48, 0.03, 6.9, 2.2, 0.05, 1.5, M.WOOD, WH, false);
  // low fences at the edge of the world, hedges to the sides
  fence(0, 71.6, 0.4, W - 0.4, 1.05); fence(0, 0.6, 0.4, W - 0.4, 1.65); const hedge = (x0, z0, x1, z1, h, solid = true) => { box(x0, 0, z0, x1, h, z1, M.GRASS, HEDGE, solid); }; hedge(0, 0.4, 0.9, 56.4, 1.9); hedge(W - 0.9, 0.4, W, 56.4, 1.9); for (const x of [0.1, W - 0.9]) for (let z = 56.6; z < 71; z += 2.5) { box(x, 0, z, x + 0.8, 1.05, z + 2.2, M.CONCRETE, W2); box(x - 0.01, 0.62, z, x + 0.81, 0.82, z + 2.2, M.PAINT, 0xd8762b, false); }
  hedge(30.6, 44.5, 34.9, 45.2, 0.55, false); hedge(36.4, 44.5, 38.9, 45.2, 0.55, false); hedge(47.6, 44.5, 55.4, 45.2, 0.55, false); // low enough to wade through to the windows hedge(18.2, 46, 19, 55.6, 1); hedge(76.6, 46, 77.4, 55.6, 1);

  // ---- garden: patio, barbecue, pool, shed, swings, trampoline and trees
  box(46, 0, 18.6, 56, 0.08, 24, M.PAVING, 0xd3d1ca); at(54.6, 0.08, 20, 1.2, 0.75, 0.6, M.METAL, DK); box(54.05, 0.83, 19.72, 55.15, 1.15, 20.28, M.METAL, BRICKY); spot(54.6, 1.21, 20, 'small'); tube(49, 0.08, 20.6, 0.75, 0.7, M.PLASTER, WH); tube(49, 0.78, 20.6, 0.03, 1.7, M.METAL, STEEL, false); tube(49, 2.35, 20.6, 1.5, 0.1, M.CLOTH, BRICKY, false); spot(48.7, 0.86, 20.6, 'any');
  tube(64.4, 0, 14, 2.7, 1.05, M.METAL, WH); tube(64.4, 1.05, 14, 2.55, 0.03, M.GLASS, 0x7cc0d8, false); tube(64.4, 0.98, 14, 2.78, 0.1, M.METAL, 0x5b9cc0, false); box(61.1, 0, 13.6, 61.7, 0.9, 14.4, M.WOOD, OAK);
  wall(0, 13, 24, 29, 2.6, 0.12, 1, [[25.9, 27.1, 'door']], M.METAL, WH); wall(0, 8, 24, 29, 2.6, 0.12, -1, [], M.METAL, WH); wall(1, 24, 8, 13, 2.6, 0.12, -1, [], M.METAL, WH); wall(1, 29, 8, 13, 2.6, 0.12, 1, [], M.METAL, WH); box(24, 0, 8, 29, 0.012, 13, M.WOOD, 0xd9c7a8, false); box(23.9, 2.6, 7.9, 29.1, 2.7, 13.1, M.METAL, WH); gable(23.6, 2.7, 7.6, 29.4, 3.9, 13.4, 0, BRICKY); box(24.2, 0, 8.3, 25, 0.85, 12, M.WOOD, OAK); spot(24.6, 0.92, 9, 'melee'); spot(24.6, 0.92, 11, 'gun'); spot(28.4, 0.1, 8.8, 'any');
  tube(35.6, 0.68, 11, 1.7, 0.06, M.RUBBER, 0x2a2c30); tube(35.6, 0.66, 11, 1.78, 0.05, M.METAL, 0x5b9cc0, false); for (const [a, b] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) tube(35.6 + a, 0, 11 + b, 0.05, 0.66, M.METAL, STEEL); for (const x of [40.6, 44.6]) for (const z of [9.4, 11.2]) tube(x, 0, z, 0.06, 2.4, M.METAL, 0xb4553f); box(40.5, 2.35, 10.24, 44.7, 2.45, 10.36, M.METAL, 0xb4553f); for (const x of [41.6, 43.4]) { for (const s of [-0.2, 0.2]) box(x + s - 0.01, 0.55, 10.29, x + s + 0.01, 2.36, 10.31, M.METAL, STEEL, false); box(x - 0.24, 0.5, 10.18, x + 0.24, 0.55, 10.42, M.WOOD, OAK, false); }
  for (const [x, z] of [[26.4, 48.6], [70, 50.6], [70.8, 11], [58.6, 9.4], [25, 20], [31.4, 17.6], [12.6, 50.6], [80.6, 51], [12, 12], [84.6, 10.6], [88, 20], [6, 22]]) { const h = R.range(2.5, 3.3), r = R.range(1.3, 1.8); tube(x, 0, z, 0.17, h, M.WOOD, 0x8a6a4a); ball(x, h + r * 0.7, z, r, M.GRASS, 0x86a878, r * 0.9); ball(x + r * 0.6, h + r * 0.35, z + r * 0.3, r * 0.65, M.GRASS, 0x7a9d6d); ball(x - r * 0.55, h + r * 0.5, z - r * 0.35, r * 0.7, M.GRASS, 0x92b384); }
  // ---- along the street
  for (const x of [40.8, 11, 82]) { box(x - 0.05, 0, 55.6, x + 0.05, 1.05, 55.7, M.METAL, WH); box(x - 0.16, 1.05, 55.4, x + 0.16, 1.32, 55.9, M.METAL, 0x4a86b0); } tube(52, 0.1, 57.9, 0.14, 0.6, M.METAL, 0xc9312b); tube(52, 0.7, 57.9, 0.1, 0.14, M.METAL, 0xc9312b); for (const x of [21, 73]) { tube(x, 0.1, 57.2, 0.09, 5.2, M.METAL, STEEL); box(x - 0.07, 5.2, 57.2, x + 0.07, 5.32, 59.2, M.METAL, STEEL); box(x - 0.16, 5.12, 58.5, x + 0.16, 5.2, 59.2, M.GLOW, 0xfff8e8, false); }
  car(62.6, 51, 0, W2, 1); car(20, 60, 1, WH); car(88, 60, 1, W3); car(48, 67, 1, WH, 1); car(6.6, 49.4, 0, W3); box(65.05, 0, 48.6, 65.25, 3, 48.8, M.METAL, STEEL); box(64.5, 2.6, 48.62, 65.8, 3.5, 48.7, M.PLASTER, WH, false); box(64.9, 2.6, 48.7, 65.4, 2.66, 49.15, M.METAL, 0xd8762b, false);

  // ---- loose things
  for (const [x, z] of [[33, 47.6], [50, 50], [60, 47], [24, 44], [70, 45], [28, 62], [56, 62], [80, 65], [10, 65], [40, 60], [34, 20.6], [44, 16], [58, 22], [70, 20], [38, 8], [54, 9], [19.6, 20], [76, 30], [14, 47], [86, 47]]) spot(x, 0.1, z, 'any');
  prop('crate', [58.6, 42.6], [59.4, 42.9], [28.2, 11.6], [68, 30], [25.4, 38]); prop('barrel', [65.2, 29.2], [72.6, 38.4], [23.4, 7.4]); prop('tyre', [57.2, 36.4], [57.2, 36.5, 0.8], [59, 40]); prop('chair', [49.6, 37.7], [51.6, 37.7], [49.7, 40.5], [51.5, 40.6], [47.4, 21.2], [50.4, 21.6], [35.8, 25.6]); prop('cone', [57, 59], [46, 61], [33, 65]);
  prop('bin', [66.8, 46], [67.5, 46.1], [41.8, 55], [53.9, 24.9], [36, 57.4]); prop('carton', [58.2, 43.2], [65.2, 40.8], [31.2, 33.2], [44.4, 25], [47, 33.2], [40.3, 35]); prop('jerry', [57.2, 39], [28, 9.8]); prop('plank', [43.2, 37], [42, 34], [47.6, 36], [54, 35.4], [35, 41.6], [33, 42.6], [38.4, 31.4], [58.6, 30.6], [52, 26.4], [50, 23], [33.8, 26.6], [28.6, 42]);
  loot(); add('bat', 33.2, 0.2, 41.2); add('pistol', 50.6, 0.9, 39.4); add('axe', 58.4, 1.2, 28.5); add('pistol', 41.3, 0.95, 41.4); for (const h of heavy) add(h.kind, h.x, h.y, h.z, h.yaw);

  const spawns = [[42.6, 40.4], [42.4, 38], [34, 41], [38.4, 35.4], [33, 37.4], [47.2, 38.8], [53.8, 40.6], [47.6, 31.2], [53.6, 31.6], [42.4, 34.4]].map(([x, z]) => ({ x, z }));
  const zspawns = R.shuffle([[8, 61], [16, 66], [28, 64], [36, 67], [46, 63], [56, 66], [66, 62], [76, 66], [86, 64], [92, 57.5], [20, 52], [72, 53], [79.4, 46.6], [21, 58], [12, 8], [20, 10], [20, 34], [76, 20], [76, 40], [84, 14], [90, 22], [40, 3], [56, 3], [72, 3], [28, 3], [30, 15], [52, 13], [68, 24], [4, 14], [60, 24]].map(([x, z]) => ({ x, z })));
  return { seed, boxes, gates, doors, lamps, objs, spawns, zspawns, H, menu: { x: 38, z: 49.4 }, top: [0, H + 0.02, H + 0.02], porch: [2.8, 2.9, 44] };
}

export const MAPS = [{ name: 'Gas Station', make: station }, { name: 'Suburbia', make: suburbia }];
