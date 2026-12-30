// Queries against a generated map: walking collision, rays, zombie navigation
// and the baked top-down light texture.
import { W, D, M } from './map.js';
import { clamp } from './util.js';

const C = 2, GW = W / C, GD = D / C; // collision hash cells
export const GATE_W = 0.75, GATE_H = 2.25;
export const plankCount = g => (g.planks & 1) + ((g.planks >> 1) & 1) + ((g.planks >> 2) & 1) + ((g.planks >> 3) & 1);
export const gateBlocked = g => g.door === 1 || plankCount(g) >= 2;

export class World {
  constructor(map) {
    this.map = map;
    this.gates = map.gates;
    this.solids = map.boxes.filter(b => b.solid);
    this.cells = Array.from({ length: GW * GD }, () => []);
    this.stamp = 0;
    for (const b of this.solids) {
      b.s = 0;
      this.each(b.x0, b.z0, b.x1, b.z1, c => c.push(b));
    }
    this.gcells = Array.from({ length: GW * GD }, () => []);
    for (const g of this.gates) {
      const hx = g.ax === 0 ? GATE_W : 0.1, hz = g.ax === 0 ? 0.1 : GATE_W;
      g.x0 = g.x - hx; g.x1 = g.x + hx; g.z0 = g.z - hz; g.z1 = g.z + hz;
      this.each(g.x0 - 0.3, g.z0 - 0.3, g.x1 + 0.3, g.z1 + 0.3, c => c.push(g), this.gcells);
    }
    // Navigation cells that furniture covers.
    this.nav = new Uint8Array(W * D);
    for (const b of this.solids) {
      if (b.y0 > 1.5 || b.y1 < 0.2) continue;
      const m = 0.22;
      for (let x = Math.floor(b.x0 - m); x <= b.x1 + m; x++) for (let z = Math.floor(b.z0 - m); z <= b.z1 + m; z++) {
        if (x < 0 || z < 0 || x >= W || z >= D) continue;
        if (x + 0.5 > b.x0 - m && x + 0.5 < b.x1 + m && z + 0.5 > b.z0 - m && z + 0.5 < b.z1 + m) this.nav[x + z * W] = 1;
      }
    }
    this.field = new Float32Array(W * D).fill(Infinity);
  }
  each(x0, z0, x1, z1, fn, cells = this.cells) {
    const a = clamp(Math.floor(x0 / C), 0, GW - 1), b = clamp(Math.floor(x1 / C), 0, GW - 1);
    const c = clamp(Math.floor(z0 / C), 0, GD - 1), d = clamp(Math.floor(z1 / C), 0, GD - 1);
    for (let z = c; z <= d; z++) for (let x = a; x <= b; x++) fn(cells[x + z * GW]);
  }
  room(x, z) {
    const i = Math.floor(x / 4), k = Math.floor(z / 4);
    return i < 0 || k < 0 || i >= 20 || k >= 16 ? null : this.map.rooms[this.map.grid[i + k * 20]];
  }

  // Pushes a standing circle out of walls, furniture, closed doors and boards.
  collide(p, r) {
    const push = b => {
      const nx = clamp(p.x, b.x0, b.x1), nz = clamp(p.z, b.z0, b.z1);
      let dx = p.x - nx, dz = p.z - nz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) return;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2), k = (r - d) / d;
        p.x += dx * k; p.z += dz * k;
      } else {
        const l = p.x - b.x0, q = b.x1 - p.x, t = p.z - b.z0, u = b.z1 - p.z, m = Math.min(l, q, t, u);
        if (m === l) p.x = b.x0 - r; else if (m === q) p.x = b.x1 + r; else if (m === t) p.z = b.z0 - r; else p.z = b.z1 + r;
      }
    };
    for (let it = 0; it < 2; it++) {
      this.each(p.x - r, p.z - r, p.x + r, p.z + r, c => { for (const b of c) if (b.y0 < 1.5 && b.y1 > 0.2) push(b); });
      this.each(p.x - r, p.z - r, p.x + r, p.z + r, c => { for (const g of c) if (gateBlocked(g)) push(g); }, this.gcells);
    }
    p.x = clamp(p.x, 0.5, W - 0.5); p.z = clamp(p.z, 0.5, D - 0.5);
  }

  // Nearest hit along a ray: { t, n:[x,y,z], mat, th (metres of material crossed), gate, plank }
  ray(ox, oy, oz, dx, dy, dz, max) {
    let best = null, bt = max;
    const slab = (x0, y0, z0, x1, y1, z1) => {
      let a = 0, b = bt + 60, ax = -1, sg = 0;
      const ax1 = (o, d, lo, hi, i) => {
        if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
        let t0 = (lo - o) / d, t1 = (hi - o) / d, s = -1;
        if (t0 > t1) { const q = t0; t0 = t1; t1 = q; s = 1; }
        if (t0 > a) { a = t0; ax = i; sg = s; }
        if (t1 < b) b = t1;
        return a <= b;
      };
      if (!ax1(ox, dx, x0, x1, 0) || !ax1(oy, dy, y0, y1, 1) || !ax1(oz, dz, z0, z1, 2)) return null;
      return ax < 0 || a >= bt ? null : { t: a, th: b - a, n: [ax === 0 ? sg : 0, ax === 1 ? sg : 0, ax === 2 ? sg : 0] };
    };
    const stamp = ++this.stamp;
    // 2D walk over hash cells
    let cx = Math.floor(ox / C), cz = Math.floor(oz / C);
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const ddx = Math.abs(dx) < 1e-9 ? Infinity : C / Math.abs(dx), ddz = Math.abs(dz) < 1e-9 ? Infinity : C / Math.abs(dz);
    let tx = ddx === Infinity ? Infinity : ((dx > 0 ? (cx + 1) * C : cx * C) - ox) / dx;
    let tz = ddz === Infinity ? Infinity : ((dz > 0 ? (cz + 1) * C : cz * C) - oz) / dz;
    for (let i = 0, t = 0; i < 90 && t <= bt; i++) {
      if (cx >= 0 && cz >= 0 && cx < GW && cz < GD) {
        const k = cx + cz * GW;
        for (const b of this.cells[k]) {
          if (b.s === stamp) continue;
          b.s = stamp;
          const h = slab(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
          if (h) { bt = h.t; best = h; h.mat = b.mat; }
        }
        for (const g of this.gcells[k]) {
          if (g.door === 1) {
            const h = g.ax === 0 ? slab(g.x0, 0, g.z - 0.04, g.x1, GATE_H, g.z + 0.04) : slab(g.x - 0.04, 0, g.z0, g.x + 0.04, GATE_H, g.z1);
            if (h) { bt = h.t; best = h; h.mat = M.WOOD; h.gate = g; h.plank = -1; }
          }
          if (g.planks) for (let q = 0; q < 4; q++) if (g.planks >> q & 1) {
            const y = 0.4 + q * 0.5;
            const h = g.ax === 0 ? slab(g.x - 0.95, y - 0.11, g.z - 0.1, g.x + 0.95, y + 0.11, g.z + 0.1) : slab(g.x - 0.1, y - 0.11, g.z - 0.95, g.x + 0.1, y + 0.11, g.z + 0.95);
            if (h) { bt = h.t; best = h; h.mat = M.WOOD; h.gate = g; h.plank = q; h.th = Math.min(h.th, 0.06); }
          }
        }
      }
      if (tx < tz) { t = tx; tx += ddx; cx += sx; } else { t = tz; tz += ddz; cz += sz; }
    }
    if (dy < -1e-6) {
      const t = -oy / dy;
      if (t >= 0 && t < bt) { bt = t; best = { t, th: 9, n: [0, 1, 0], mat: this.room(ox + dx * t, oz + dz * t)?.type === 'court' ? M.GRASS : M.TILE, floor: true }; }
    } else if (dy > 1e-6) {
      for (const ht of [3.4, 5]) {
        const t = (ht - oy) / dy;
        if (t < 0 || t >= bt) continue;
        const r = this.room(ox + dx * t, oz + dz * t);
        if (r && r.type !== 'court' && r.ht === ht) { bt = t; best = { t, th: 9, n: [0, -1, 0], mat: M.PLASTER }; }
      }
    }
    return best;
  }
  sees(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz) || 1;
    return !this.ray(ax, ay, az, dx / l, dy / l, dz / l, l - 0.05);
  }

  // Cost of stepping between two neighbouring nav cells, Infinity when walled off.
  step(x, z, dx, dz) {
    const m = this.map;
    const v = dx ? m.navX[x + (dx > 0 ? 1 : 0) + z * (W + 1)] : m.navZ[x + (z + (dz > 0 ? 1 : 0)) * W];
    if (v === 0) return 1;
    if (v === 1) return Infinity;
    const g = this.gates[v - 2];
    return 1 + (g.door === 1 ? 4 : 0) + plankCount(g) * 2.5;
  }
  gateAt(x, z, dx, dz) {
    const m = this.map;
    const v = dx ? m.navX[x + (dx > 0 ? 1 : 0) + z * (W + 1)] : m.navZ[x + (z + (dz > 0 ? 1 : 0)) * W];
    return v > 1 ? this.gates[v - 2] : null;
  }
  // Walking distance from every cell to the nearest target.
  flow(targets) {
    const F = this.field.fill(Infinity), heapK = [], heapV = [];
    const pushH = (k, v) => {
      let i = heapK.length; heapK.push(k); heapV.push(v);
      while (i) { const p = (i - 1) >> 1; if (heapV[p] <= v) break; heapK[i] = heapK[p]; heapV[i] = heapV[p]; i = p; }
      heapK[i] = k; heapV[i] = v;
    };
    const popH = () => {
      const k = heapK[0], lk = heapK.pop(), lv = heapV.pop(), n = heapK.length;
      if (n) {
        let i = 0;
        for (;;) { let c = i * 2 + 1; if (c >= n) break; if (c + 1 < n && heapV[c + 1] < heapV[c]) c++; if (heapV[c] >= lv) break; heapK[i] = heapK[c]; heapV[i] = heapV[c]; i = c; }
        heapK[i] = lk; heapV[i] = lv;
      }
      return k;
    };
    for (const t of targets) {
      const k = clamp(Math.floor(t.x), 0, W - 1) + clamp(Math.floor(t.z), 0, D - 1) * W;
      F[k] = 0; pushH(k, 0);
    }
    while (heapK.length) {
      const v = heapV[0], k = popH();
      if (v > F[k]) continue;
      const x = k % W, z = (k / W) | 0;
      for (let q = 0; q < 4; q++) {
        const dx = q === 0 ? 1 : q === 1 ? -1 : 0, dz = q === 2 ? 1 : q === 3 ? -1 : 0, nx = x + dx, nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= W || nz >= D) continue;
        const nk = nx + nz * W, c = v + this.step(x, z, dx, dz) + this.nav[nk] * 14;
        if (c < F[nk]) { F[nk] = c; pushH(nk, c); }
      }
    }
  }
  // Where a walker at (x,z) should head next, and any gate it has to go through.
  next(x, z) {
    const cx = clamp(Math.floor(x), 0, W - 1), cz = clamp(Math.floor(z), 0, D - 1), F = this.field;
    let best = F[cx + cz * W], bx = 0, bz = 0;
    const ok = (dx, dz) => cx + dx >= 0 && cz + dz >= 0 && cx + dx < W && cz + dz < D && this.step(cx, cz, dx, dz) < Infinity;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (ok(dx, dz)) {
      const f = F[cx + dx + (cz + dz) * W];
      if (f < best) { best = f; bx = dx; bz = dz; }
    }
    if (!bx && !bz) return null;
    const gate = this.gateAt(cx, cz, bx, bz);
    if (gate) {
      const side = gate.ax === 0 ? z - gate.z : x - gate.x, along = gate.ax === 0 ? x - gate.x : z - gate.z;
      const s = Math.sign(side) || 1, through = Math.abs(along) < 0.32;
      const o = through ? -s * 0.7 : s * 0.55;
      return gate.ax === 0 ? { x: gate.x, z: gate.z + o, gate } : { x: gate.x + o, z: gate.z, gate };
    }
    // cut corners when both sides of the diagonal are open
    for (const s of [1, -1]) {
      const px = bz ? s : 0, pz = bx ? s : 0;
      if (!ok(px, pz) || this.gateAt(cx, cz, px, pz)) continue;
      const mx = cx + bx + px, mz = cz + bz + pz;
      if (mx < 0 || mz < 0 || mx >= W || mz >= D || this.nav[cx + px + (cz + pz) * W] || this.nav[cx + bx + (cz + bz) * W]) continue;
      if (this.step(cx + bx, cz + bz, px, pz) === 1 && this.step(cx + px, cz + pz, bx, bz) === 1 && F[mx + mz * W] < best) return { x: mx + 0.5, z: mz + 0.5 };
    }
    return { x: cx + bx + 0.5, z: cz + bz + 0.5 };
  }

  // Bakes lamps into a top-down texture. RGB is light, alpha darkens floors along walls.
  bake() {
    const { LW, LD, litX, litZ, lamps } = this.map;
    const L = new Float32Array(LW * LD * 3).fill(0.36);
    for (const l of lamps) {
      const lx = clamp(l.x * 2, 0.01, LW - 0.01), lz = clamp(l.z * 2, 0.01, LD - 0.01), rad = l.rad * 2;
      for (let z = Math.max(0, Math.floor(lz - rad)); z < Math.min(LD, lz + rad); z++) for (let x = Math.max(0, Math.floor(lx - rad)); x < Math.min(LW, lx + rad); x++) {
        const dx = x + 0.5 - lx, dz = z + 0.5 - lz, d = Math.hypot(dx, dz);
        if (d >= rad) continue;
        let v = (1 - (d / rad) ** 2) ** 2, cx = Math.floor(lx), cz = Math.floor(lz);
        const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1, ax = 1 / Math.max(Math.abs(dx), 1e-6), az = 1 / Math.max(Math.abs(dz), 1e-6);
        let tx = (dx > 0 ? cx + 1 - lx : lx - cx) * ax, tz = (dz > 0 ? cz + 1 - lz : lz - cz) * az;
        for (let i = 0; i < 60 && v > 0.004 && (cx !== x || cz !== z); i++) {
          if (tx < tz) { v *= litX[cx + (sx > 0 ? 1 : 0) + cz * (LW + 1)]; cx += sx; tx += ax; }
          else { v *= litZ[cx + (cz + (sz > 0 ? 1 : 0)) * LW]; cz += sz; tz += az; }
        }
        if (cx !== x || cz !== z) continue;
        const k = (x + z * LW) * 3;
        L[k] += l.r * v; L[k + 1] += l.g * v; L[k + 2] += l.b * v;
      }
    }
    const out = new Uint8Array(LW * LD * 4);
    for (let z = 0; z < LD; z++) for (let x = 0; x < LW; x++) {
      const k = x + z * LW;
      const near = litX[x + z * (LW + 1)] === 0 || litX[x + 1 + z * (LW + 1)] === 0 || litZ[x + z * LW] === 0 || litZ[x + (z + 1) * LW] === 0;
      for (let c = 0; c < 3; c++) out[k * 4 + c] = clamp(L[k * 3 + c] / 2, 0, 1) * 255;
      out[k * 4 + 3] = near ? 175 : 255;
    }
    return out;
  }
}
