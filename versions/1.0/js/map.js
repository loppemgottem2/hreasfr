// Builds a whole building from one seed. Every player runs this with the same
// seed, so only the seed has to travel over the network.
import { rng } from './util.js';

export const CELL = 4, NX = 20, NZ = 16, W = NX * CELL, D = NZ * CELL;
export const M = { PLASTER: 0, WOOD: 1, BRICK: 2, CONCRETE: 3, METAL: 4, CLOTH: 5, TILE: 6, GRASS: 7, CARPET: 8, GLOW: 9, LEAF: 10, WFLOOR: 11 };
// How much energy (joules per metre) each material takes from a bullet.
export const RESIST = [900, 2200, 4200, 9000, 26000, 500, 9000, 9000, 9000, 900, 200, 9000];

const WALL = {
  [M.PLASTER]: { th: 0.14, cols: [0xe3d3b0, 0x9cc2b8, 0xe29a72, 0xc3bfd8, 0xe8c566, 0xb9d08f] },
  [M.WOOD]: { th: 0.16, cols: [0xb98450, 0xa56f45, 0xc99a63] },
  [M.BRICK]: { th: 0.28, cols: [0xb9553f, 0xa94a3c, 0xc66a4a] },
  [M.CONCRETE]: { th: 0.4, cols: [0xa8a59c, 0x9a9da0] },
  [M.METAL]: { th: 0.12, cols: [0x7f93a3, 0x6f8791, 0x8b9aa0] },
};

export function generate(seed) {
  const R = rng(seed);
  const boxes = [], gates = [], lamps = [], rooms = [], objs = [], surfaces = [];
  const grid = new Int16Array(NX * NZ).fill(-1);
  const box = (x0, y0, z0, x1, y1, z1, mat, col, solid = true) =>
    boxes.push({ x0, y0, z0, x1, y1, z1, mat, col, solid });

  // ---- rooms (recursive splitting, with corridors between the big halves)
  const leaf = (x, z, w, h) => {
    const id = rooms.length;
    rooms.push({ id, x, z, w, h, x0: x * CELL, z0: z * CELL, x1: (x + w) * CELL, z1: (z + h) * CELL, type: 'room', ht: 3.4, gates: [], rects: [] });
    for (let i = x; i < x + w; i++) for (let k = z; k < z + h; k++) grid[i + k * NX] = id;
  };
  const split = (x, z, w, h, depth) => {
    const big = Math.max(w, h);
    if (big <= 3 || (w * h <= 20 && big <= 5 && R.chance(0.5))) return leaf(x, z, w, h);
    const alongX = w === h ? R.chance(0.5) : w > h;
    const n = alongX ? w : h;
    if (depth < 3 && n >= 8) {
      const c = R.int(Math.floor(n * 0.35), Math.floor(n * 0.6));
      if (alongX) { split(x, z, c, h, depth + 1); leaf(x + c, z, 1, h); split(x + c + 1, z, w - c - 1, h, depth + 1); }
      else { split(x, z, w, c, depth + 1); leaf(x, z + c, w, 1); split(x, z + c + 1, w, h - c - 1, depth + 1); }
      return;
    }
    const c = n < 4 ? 0 : R.int(2, n - 2);
    if (!c) return leaf(x, z, w, h);
    if (alongX) { split(x, z, c, h, depth + 1); split(x + c, z, w - c, h, depth + 1); }
    else { split(x, z, w, c, depth + 1); split(x, z + c, w, h - c, depth + 1); }
  };
  split(0, 0, NX, NZ, 0);

  // ---- what each room is
  for (const r of rooms) if (r.w === 1 || r.h === 1) r.type = 'corridor';
  const bigRooms = R.shuffle(rooms.filter(r => r.w >= 3 && r.h >= 3)).sort((a, b) => b.w * b.h - a.w * a.h);
  const courts = [];
  for (const r of bigRooms) {
    if (courts.length >= 4) break;
    if (courts.every(c => Math.hypot(c.x - r.x, c.z - r.z) > 6)) { r.type = 'court'; courts.push(r); }
  }
  bigRooms.filter(r => r.type === 'room').slice(0, 3).forEach(r => { r.type = 'hall'; r.ht = 5; });
  for (const r of rooms) if (r.type === 'room') r.type = R.pick(['office', 'office', 'storage', 'storage', 'lounge', 'kitchen', 'lockers']);
  const FLOOR = {
    court: [M.GRASS, [0x86a855, 0x7a9c50]], hall: [M.TILE, [0xcfc7b4, 0xb9c4c2]], corridor: [M.TILE, [0xb7b2a4, 0xa7aeb0]],
    office: [M.CARPET, [0x59788a, 0x8a5f56, 0x6d7f5b]], storage: [M.CONCRETE, [0x9c9a93]], lounge: [M.WFLOOR, [0xb07f4c, 0x9a6b41]],
    kitchen: [M.TILE, [0xe4dcc8, 0xd6e0dc]], lockers: [M.TILE, [0x9fb6b8, 0xc4b48f]],
  };
  for (const r of rooms) {
    const [mat, cols] = FLOOR[r.type];
    box(r.x0, -0.3, r.z0, r.x1, 0, r.z1, mat, R.pick(cols), false);
    if (r.type !== 'court') box(r.x0, r.ht, r.z0, r.x1, r.ht + 0.2, r.z1, M.PLASTER, 0xd8d2c4, false);
  }

  // ---- navigation (1 m cells) and light (0.5 m cells) edges
  const navX = new Int16Array((W + 1) * D), navZ = new Int16Array(W * (D + 1)); // 0 free, 1 wall, 2+id gate
  const LW = W * 2, LD = D * 2;
  const litX = new Float32Array((LW + 1) * LD).fill(1), litZ = new Float32Array(LW * (LD + 1)).fill(1);

  const posts = new Map();
  const wall = (ax, i, k, kind, mat, col, th, ht) => {
    // ax 0: wall runs along x at z=k*4; ax 1: wall runs along z at x=k*4
    const s = i * CELL, p = k * CELL, h = th / 2;
    const seg = (a0, a1, y0, y1) => ax === 0
      ? box(s + a0, y0, p - h, s + a1, y1, p + h, mat, col)
      : box(p - h, y0, s + a0, p + h, y1, s + a1, mat, col);
    let gate = null;
    if (kind === 'solid') seg(0, 4, 0, ht);
    else if (kind === 'window') {
      seg(0, 4, 0, 1); seg(0, 0.7, 1, 2.3); seg(3.3, 4, 1, 2.3); seg(0, 4, 2.3, ht);
      const b = (a0, a1, y0, y1) => ax === 0 ? box(s + a0, y0, p - 0.03, s + a1, y1, p + 0.03, M.WOOD, 0x8a5e38) : box(p - 0.03, y0, s + a0, p + 0.03, y1, s + a1, M.WOOD, 0x8a5e38);
      b(0.7, 3.3, 1.28, 1.48); b(0.7, 3.3, 1.85, 2.03);
    } else if (kind === 'arch') { seg(0, 0.6, 0, ht); seg(3.4, 4, 0, ht); seg(0.6, 3.4, 2.7, ht); }
    else {
      seg(0, 1.25, 0, ht); seg(2.75, 4, 0, ht); seg(1.25, 2.75, 2.25, ht);
      gate = { id: gates.length, ax, x: ax === 0 ? s + 2 : p, z: ax === 0 ? p : s + 2, th, door: 0, dir: 1, planks: 0, hp: 100, ang: 0 };
      if (kind === 'door') gate.door = R.chance(0.2) ? 2 : 1;
      if (kind === 'board') { gate.planks = R.pick([15, 15, 14, 7]); if (R.chance(0.3)) gate.door = 1; }
      gates.push(gate);
    }
    for (let q = 0; q < 4; q++) {
      const open = kind !== 'solid' && kind !== 'window' && (q === 1 || q === 2);
      const v = open ? (gate ? 2 + gate.id : 0) : 1;
      if (ax === 0) navZ[(s + q) + p * W] = v; else navX[p + (s + q) * (W + 1)] = v;
    }
    for (let q = 0; q < 8; q++) {
      let v = 0;
      if (kind === 'arch' && q >= 1 && q <= 6) v = 1;
      if (kind === 'window' && q >= 1 && q <= 6) v = 0.5;
      if (gate && q >= 3 && q <= 4) v = kind === 'open' ? 1 : 0.35;
      if (ax === 0) litZ[(s * 2 + q) + p * 2 * LW] = v; else litX[p * 2 + (s * 2 + q) * (LW + 1)] = v;
    }
    for (const e of [0, 4]) {
      const px = ax === 0 ? s + e : p, pz = ax === 0 ? p : s + e, key = px + ',' + pz, o = posts.get(key);
      posts.set(key, { x: px, z: pz, th: Math.max(th, o ? o.th : 0), ht: Math.max(ht, o ? o.ht : 0) });
    }
    return gate;
  };

  // ---- shared borders between rooms
  const pairs = new Map();
  const at = (x, z) => (x < 0 || z < 0 || x >= NX || z >= NZ ? -1 : grid[x + z * NX]);
  const edge = (a, b, e) => {
    if (a === b) return;
    const key = Math.min(a, b) + '_' + Math.max(a, b);
    if (!pairs.has(key)) pairs.set(key, { a: Math.min(a, b), b: Math.max(a, b), edges: [] });
    pairs.get(key).edges.push(e);
  };
  for (let k = 0; k <= NZ; k++) for (let i = 0; i < NX; i++) edge(at(i, k - 1), at(i, k), { ax: 0, i, k });
  for (let k = 0; k <= NX; k++) for (let i = 0; i < NZ; i++) edge(at(k - 1, i), at(k, i), { ax: 1, i, k });
  const uf = rooms.map((_, i) => i), find = i => (uf[i] === i ? i : (uf[i] = find(uf[i])));
  const list = R.shuffle([...pairs.values()]);
  for (const p of list) {
    if (p.a < 0) {
      for (const e of p.edges) wall(e.ax, e.i, e.k, R.chance(0.28) ? 'window' : 'solid', M.CONCRETE, 0x9a9da0, 0.5, rooms[p.b].ht);
      continue;
    }
    const A = rooms[p.a], B = rooms[p.b], court = A.type === 'court' || B.type === 'court';
    const mat = court ? R.pick([M.BRICK, M.BRICK, M.CONCRETE]) : R.pick([0, 0, 0, 0, 1, 1, 2, 2, 3, 4, 4]);
    const w = WALL[mat], col = R.pick(w.cols), ht = Math.max(A.ht, B.ht);
    const kinds = p.edges.map(() => 'solid');
    const link = find(p.a) !== find(p.b);
    let n = link || R.chance(0.42) ? 1 : 0;
    if (n && p.edges.length >= 4) n++;
    if (link) uf[find(p.a)] = find(p.b);
    const open = court || A.type === 'hall' || B.type === 'hall';
    for (const j of R.shuffle(kinds.map((_, i) => i)).slice(0, n))
      kinds[j] = R.pick(open ? ['arch', 'arch', 'door', 'board', 'open'] : ['arch', 'door', 'door', 'door', 'board', 'board', 'open']);
    p.edges.forEach((e, j) => {
      if (kinds[j] === 'solid' && R.chance(court ? 0.45 : 0.08)) kinds[j] = 'window';
      const g = wall(e.ax, e.i, e.k, kinds[j], mat, col, w.th, ht);
      const c = e.ax === 0 ? { x: e.i * 4 + 2, z: e.k * 4 } : { x: e.k * 4, z: e.i * 4 + 2 };
      if (g || kinds[j] === 'arch') { A.gates.push(c); B.gates.push(c); }
    });
  }
  for (const p of posts.values()) {
    const h = p.th / 2 + 0.05;
    box(p.x - h, 0, p.z - h, p.x + h, p.ht, p.z + h, M.CONCRETE, 0x8d8a83);
  }

  // ---- furniture
  const fits = (r, x0, z0, x1, z1, gap = 0.75) => {
    if (x0 < r.x0 + 0.27 || z0 < r.z0 + 0.27 || x1 > r.x1 - 0.27 || z1 > r.z1 - 0.27) return false;
    for (const g of r.gates) {
      const dx = Math.max(x0 - g.x, 0, g.x - x1), dz = Math.max(z0 - g.z, 0, g.z - z1);
      if (Math.hypot(dx, dz) < 1.7) return false;
    }
    return r.rects.every(q => x0 > q[2] + gap || x1 < q[0] - gap || z0 > q[3] + gap || z1 < q[1] - gap);
  };
  // Tries to stand a w (along the wall) by d (out from it) footprint; returns a placer in local axes.
  const put = (r, w, d, mode, tries = 14) => {
    for (let t = 0; t < tries; t++) {
      const side = R.int(0, 3), horiz = side < 2, ww = horiz ? w : d, dd = horiz ? d : w;
      let x, z;
      if (mode === 'wall') {
        x = horiz ? R.range(r.x0 + ww / 2 + 0.3, r.x1 - ww / 2 - 0.3) : side === 2 ? r.x0 + 0.3 + ww / 2 : r.x1 - 0.3 - ww / 2;
        z = horiz ? (side === 0 ? r.z0 + 0.3 + dd / 2 : r.z1 - 0.3 - dd / 2) : R.range(r.z0 + dd / 2 + 0.3, r.z1 - dd / 2 - 0.3);
      } else {
        x = R.range(r.x0 + ww / 2 + 1, r.x1 - ww / 2 - 1); z = R.range(r.z0 + dd / 2 + 1, r.z1 - dd / 2 - 1);
      }
      if (!fits(r, x - ww / 2, z - dd / 2, x + ww / 2, z + dd / 2)) continue;
      r.rects.push([x - ww / 2, z - dd / 2, x + ww / 2, z + dd / 2]);
      const f = side === 0 || side === 2 ? 1 : -1; // which way "out from the wall" points
      const P = (a0, y0, b0, a1, y1, b1, mat, col, solid) => {
        const [u0, u1] = f > 0 ? [b0, b1] : [-b1, -b0];
        if (horiz) box(x + a0, y0, z + u0, x + a1, y1, z + u1, mat, col, solid);
        else box(x + u0, y0, z + a0, x + u1, y1, z + a1, mat, col, solid);
      };
      P.top = (y, n = 1) => { for (let i = 0; i < n; i++) { const a = R.range(-w * 0.35, w * 0.35); surfaces.push({ x: horiz ? x + a : x, y, z: horiz ? z : z + a, room: r.id }); } };
      P.x = x; P.z = z;
      return P;
    }
    return null;
  };
  const F = {
    desk(r) { const p = put(r, 1.7, 0.8, R.chance(0.6) ? 'wall' : 'free'); if (!p) return; const c = R.pick([0xa8733f, 0xc08a52, 0x7c5638]); p(-0.85, 0.7, -0.4, 0.85, 0.78, 0.4, M.WOOD, c); p(-0.83, 0, -0.38, -0.75, 0.7, 0.38, M.WOOD, c); p(0.4, 0, -0.38, 0.83, 0.7, 0.38, M.WOOD, c); p.top(0.86); },
    shelf(r) { const p = put(r, 2.4, 0.5, R.chance(0.5) ? 'wall' : 'free'); if (!p) return; const c = R.pick([0x5d7686, 0xb0563c, 0x6b7a5a]); for (const y of [0.1, 0.8, 1.5, 2.1]) p(-1.2, y, -0.25, 1.2, y + 0.05, 0.25, M.METAL, c); p(-1.2, 0, -0.25, -1.14, 2.15, 0.25, M.METAL, c); p(1.14, 0, -0.25, 1.2, 2.15, 0.25, M.METAL, c); p(-0.9, 1.55, -0.2, -0.3, 1.95, 0.2, M.CLOTH, 0xc79b63); p(0.2, 0.15, -0.2, 0.9, 0.6, 0.2, M.CLOTH, 0xd0a870); p.top(0.95); },
    lockers(r) { const p = put(r, 2, 0.5, 'wall'); if (!p) return; const c = R.pick([0x4f8a8b, 0xc4693d, 0x5c6f9a]); for (let i = 0; i < 4; i++) p(-1 + i * 0.5 + 0.01, 0, -0.25, -1 + i * 0.5 + 0.49, 1.9, 0.25 - (i % 2) * 0.02, M.METAL, c); },
    counter(r) { const p = put(r, 2.6, 0.7, 'wall'); if (!p) return; p(-1.3, 0, -0.35, 1.3, 0.86, 0.3, M.WOOD, 0xe6dfcf); p(-1.33, 0.86, -0.35, 1.33, 0.94, 0.35, M.CONCRETE, 0x6c6a66); p.top(1.02); },
    fridge(r) { const p = put(r, 0.9, 0.75, 'wall'); if (!p) return; p(-0.45, 0, -0.37, 0.45, 1.95, 0.37, M.METAL, 0xdfe6e4); p(0.3, 0.9, 0.37, 0.35, 1.5, 0.41, M.METAL, 0x77807f); },
    vending(r) { const p = put(r, 1.1, 0.8, 'wall'); if (!p) return; const c = R.pick([0xd23f31, 0x2f74b5, 0x2f9e6e]); p(-0.55, 0, -0.4, 0.55, 2, 0.4, M.METAL, c); p(-0.42, 0.7, 0.4, 0.2, 1.75, 0.42, M.GLOW, 0xf5f0d0); lamps.push({ x: p.x, z: p.z, r: 0.55, g: 0.6, b: 0.55, rad: 5, soft: 1 }); },
    couch(r) { const p = put(r, 2, 0.85, 'wall'); if (!p) return; const c = R.pick([0xb8483f, 0x3f7d74, 0xd59a3a]); p(-1, 0, -0.42, 1, 0.42, 0.42, M.CLOTH, c); p(-1, 0.42, -0.42, 1, 0.85, -0.15, M.CLOTH, c); p(-1, 0.42, -0.15, -0.8, 0.62, 0.42, M.CLOTH, c); p(0.8, 0.42, -0.15, 1, 0.62, 0.42, M.CLOTH, c); },
    table(r) { const p = put(r, 1.6, 1, 'free'); if (!p) return; p(-0.8, 0.68, -0.5, 0.8, 0.76, 0.5, M.WOOD, 0xc79458); p(-0.1, 0, -0.1, 0.1, 0.68, 0.1, M.METAL, 0x4b5257); p.top(0.84); },
    container(r) { const p = put(r, 4.4, 2.1, 'free'); if (!p) return; const c = R.pick([0xc2562f, 0x2d7f86, 0xd8a32c]); p(-2.2, 0, -1.05, 2.2, 2.3, 1.05, M.METAL, c); },
    car(r) { const p = put(r, 3.8, 1.7, 'free'); if (!p) return; const c = R.pick([0xd64933, 0xe0b23a, 0x3d7ea6, 0xe8e4da]); p(-1.9, 0.28, -0.8, 1.9, 0.85, 0.8, M.METAL, c); p(-1, 0.85, -0.7, 0.9, 1.4, 0.7, M.METAL, c); p(-0.9, 0.92, -0.72, 0.8, 1.3, 0.72, M.METAL, 0x2c3a40); for (const a of [-1.2, 1.2]) for (const b of [-0.82, 0.62]) p(a - 0.3, 0, b, a + 0.3, 0.55, b + 0.2, M.CLOTH, 0x26262a); },
    tree(r) { const p = put(r, 1.2, 1.2, 'free'); if (!p) return; const h = R.range(1.9, 2.8); p(-0.6, 0, -0.6, 0.6, 0.35, 0.6, M.CONCRETE, 0xb7b0a0); p(-0.14, 0.35, -0.14, 0.14, h, 0.14, M.WOOD, 0x7a5433); const c = R.pick([0x5f8f3e, 0x7a9a3a, 0xc97b35]); p(-1.05, h, -1.05, 1.05, h + 1.1, 1.05, M.LEAF, c); p(-0.65, h + 1.1, -0.65, 0.65, h + 1.8, 0.65, M.LEAF, c); },
    bench(r) { const p = put(r, 1.7, 0.5, 'free'); if (!p) return; p(-0.85, 0.38, -0.25, 0.85, 0.46, 0.25, M.WOOD, 0xb27a45); p(-0.7, 0, -0.2, -0.6, 0.38, 0.2, M.METAL, 0x4b5257); p(0.6, 0, -0.2, 0.7, 0.38, 0.2, M.METAL, 0x4b5257); },
    pillar(r, x, z) { if (!fits(r, x - 0.35, z - 0.35, x + 0.35, z + 0.35, 0.3)) return; r.rects.push([x - 0.35, z - 0.35, x + 0.35, z + 0.35]); box(x - 0.35, 0, z - 0.35, x + 0.35, r.ht, z + 0.35, M.CONCRETE, 0xb5aea0); },
  };
  const KIT = { office: ['desk', 'desk', 'desk', 'shelf', 'couch'], storage: ['shelf', 'shelf', 'shelf', 'shelf', 'lockers'], lounge: ['couch', 'couch', 'table', 'vending', 'desk'], kitchen: ['counter', 'counter', 'fridge', 'table', 'table'], lockers: ['lockers', 'lockers', 'lockers', 'bench', 'bench'], hall: ['couch', 'desk', 'vending', 'bench', 'bench', 'table'], court: ['tree', 'tree', 'tree', 'bench', 'bench'], corridor: ['vending', 'lockers'] };
  for (const r of rooms) {
    if (r.type === 'hall') for (let x = r.x0 + 4; x < r.x1; x += 4) for (let z = r.z0 + 4; z < r.z1; z += 4) F.pillar(r, x, z);
    if (r.type === 'court') { F[R.pick(['car', 'container'])](r); if (r.w * r.h > 14) F[R.pick(['car', 'container'])](r); }
    if (r.type === 'corridor') { if (R.chance(0.6)) F[R.pick(KIT.corridor)](r); continue; }
    const n = Math.ceil(r.w * r.h * 0.6) + 1;
    for (let i = 0; i < n; i++) F[KIT[r.type][i % KIT[r.type].length]](r);
  }

  // ---- lamps
  for (const r of rooms) {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    if (r.type === 'court') {
      for (let x = r.x0 + 2; x < r.x1; x += 4) for (let z = r.z0 + 2; z < r.z1; z += 4) lamps.push({ x, z, r: 0.25, g: 0.225, b: 0.195, rad: 9 });
      continue;
    }
    const mood = R(), c = mood < 0.16 ? null : mood < 0.3 ? [1, 0.42, 0.3] : mood < 0.65 ? [1, 0.86, 0.62] : [0.82, 0.95, 0.92];
    r.dark = !c || c[1] < 0.5;
    const nx = Math.max(1, Math.round(r.w / 2.4)), nz = Math.max(1, Math.round(r.h / 2.4));
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const x = r.x0 + ((i + 0.5) / nx) * (r.x1 - r.x0), z = r.z0 + ((k + 0.5) / nz) * (r.z1 - r.z0);
      const on = c && R.chance(0.88), g = on ? (c[0] * 255 << 16) | (c[1] * 255 << 8) | (c[2] * 255) : 0x55534e;
      box(x - 0.6, r.ht - 0.07, z - 0.14, x + 0.6, r.ht, z + 0.14, on ? M.GLOW : M.METAL, g, false);
      if (on) lamps.push({ x, z, r: c[0] * 0.85, g: c[1] * 0.85, b: c[2] * 0.85, rad: r.ht > 4 ? 11 : 8.5 });
    }
  }

  // ---- where things and people go
  const floorSpot = (r, m = 0.45) => {
    for (let t = 0; t < 30; t++) {
      const x = R.range(r.x0 + 0.8, r.x1 - 0.8), z = R.range(r.z0 + 0.8, r.z1 - 0.8);
      if (r.rects.every(q => x < q[0] - m || x > q[2] + m || z < q[1] - m || z > q[3] + m)) return { x, y: 0.25, z };
    }
    return { x: (r.x0 + r.x1) / 2, y: 0.25, z: (r.z0 + r.z1) / 2 };
  };
  const roomy = rooms.filter(r => r.type !== 'corridor' && r.type !== 'court' && r.w * r.h >= 6);
  const home = R.pick(roomy.length ? roomy : rooms);
  const spawns = [];
  for (let i = 0; i < 10; i++) spawns.push(floorSpot(home, 0.6));
  const hx = (home.x0 + home.x1) / 2, hz = (home.z0 + home.z1) / 2;
  const add = (kind, s) => objs.push({ kind, x: s.x, y: s.y + 0.08, z: s.z, yaw: R.range(-3.1, 3.1) });
  const spotFor = small => {
    if (small && surfaces.length && R.chance(0.6)) return surfaces.splice(R.int(0, surfaces.length - 1), 1)[0];
    return floorSpot(R.pick(rooms));
  };
  for (const k of ['axe', 'pistol', 'ammo', 'bat']) add(k, floorSpot(home));
  const LOOT = { pistol: 4, smg: 3, shotgun: 3, revolver: 3, rifle: 2, sniper: 2, axe: 4, bat: 3, crowbar: 4, ammo: 16, plank: 8, crate: 14, barrel: 8, chair: 12, carton: 12, can: 12 };
  const SMALL = new Set(['pistol', 'smg', 'shotgun', 'revolver', 'rifle', 'sniper', 'axe', 'bat', 'crowbar', 'ammo', 'can']);
  for (const k in LOOT) for (let i = 0; i < LOOT[k]; i++) add(k, spotFor(SMALL.has(k)));
  const zspawns = [];
  const far = rooms.filter(r => Math.hypot((r.x0 + r.x1) / 2 - hx, (r.z0 + r.z1) / 2 - hz) > 15);
  for (let i = 0; i < 60; i++) zspawns.push(floorSpot(R.pick(far.length ? far : rooms), 0.6));

  return { seed, boxes, gates, lamps, rooms, grid, objs, spawns, zspawns, navX, navZ, litX, litZ, LW, LD };
}
