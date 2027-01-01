// The physical station: collision for the building, hinged doors, boards, window panes, loose things,
// exact rays for bullets, zombie navigation and the baked top-down light.
import { W, D, M, SLOTS } from './map.js';
import { R, GROUPS, G, levelAt } from './doll.js';
import { DEF } from './items.js';
import * as T from '../vendor/three.min.js';
import { clamp } from './util.js';

const C = 2, GW = Math.ceil(W / C), GD = Math.ceil(D / C); // ray hash cells
const N = 0.5, NW = W / N, ND = D / N; // navigation cells
export const DT = 1 / 60;
export const plankCount = g => (g.planks & 1) + ((g.planks >> 1) & 1) + ((g.planks >> 2) & 1) + ((g.planks >> 3) & 1);
export const gateBlocked = g => plankCount(g) >= 1 || g.glass > 0;
// Where board q sits on a gate: centre and half sizes.
export const boardBox = (g, q) => { const o = g.out * (g.th / 2 + 0.07), h = g.w / 2 + 0.16; return g.ax ? [g.x + o, g.y + SLOTS[q], g.z, 0.03, 0.1, h] : [g.x, g.y + SLOTS[q], g.z + o, h, 0.1, 0.03]; };
const v = new T.Vector3(), q = new T.Quaternion(), UP = new T.Vector3(0, 1, 0);

export class World {
  constructor(map) {
    this.map = map; this.gates = map.gates; this.stamp = 0; this.acc = 0;
    const w = this.w = new R.World({ x: 0, y: -9.8, z: 0 }); w.timestep = DT; w.numSolverIterations = 8; const lay = this.lay = w.lay = map.lay || null; // storeys and stairs: see levelAt
    this.solids = map.boxes.filter(b => b.solid); this.cells = Array.from({ length: GW * GD }, () => []); this.gcells = Array.from({ length: GW * GD }, () => []);
    const fixed = (x0, y0, z0, x1, y1, z1, cyl, ground = y1 < 0.35) => {
      const s = [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], d = cyl === 1 ? R.ColliderDesc.cylinder(s[1], s[0]) : cyl === 2 ? R.ColliderDesc.cylinder(s[0], s[1]).setRotation(q.setFromAxisAngle(v.set(0, 0, 1), Math.PI / 2)) : cyl === 3 ? R.ColliderDesc.cylinder(s[2], s[0]).setRotation(q.setFromAxisAngle(v.set(1, 0, 0), Math.PI / 2)) : R.ColliderDesc.cuboid(...s);
      return w.createCollider(d.setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).setFriction(1).setCollisionGroups(ground ? GROUPS.floor : GROUPS.wall));
    };
    // A sloping slab: its top runs from y0 at z0 to y1 at z1. The stairs are one, just under the edges of the steps.
    const slope = (x0, x1, z0, z1, y0, y1, t, h, group) => { const a = -Math.atan2(y1 - y0, z1 - z0), l = Math.hypot(y1 - y0, z1 - z0) / 2; q.setFromAxisAngle(v.set(1, 0, 0), a); const c = v.set(0, h - t, 0).applyQuaternion(q); return w.createCollider(R.ColliderDesc.cuboid((x1 - x0) / 2, t, l).setTranslation((x0 + x1) / 2, (y0 + y1) / 2 + c.y, (z0 + z1) / 2 + c.z).setRotation(q).setFriction(1).setCollisionGroups(group)); };
    this.fixed = fixed; fixed(-20, -2, -20, W + 20, -0.4, D + 20);
    this.rim = new Set(); for (const e of [[-1, 0, -1, D + 1], [W, W + 1, -1, D + 1], [0, W, -1, 0], [0, W, D, D + 1]]) this.rim.add(fixed(e[0], -2, e[2], e[1], 60, e[3]).handle); // nobody climbs out of the map
    for (const b of this.solids) { b.s = 0; if (b.solid !== 'ray') fixed(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, b.cyl, b.y1 < 0.35 || b.deck); if (b.solid !== 'body') this.each(b.x0, b.z0, b.x1, b.z1, c => c.push(b)); }
    if (lay) for (const r of lay.ramps) { slope(r.x0, r.x1, r.z0, r.z1, r.y0, r.y1, 0.2, 0, GROUPS.floor); for (const x of r.rails) slope(x - 0.03, x + 0.03, r.z0, r.z1, r.y0, r.y1, 0.45, 0.95, GROUPS.wall); }
    this.solids = this.solids.filter(b => b.solid !== 'ray');
    for (const g of this.gates) { g.x0 = g.x - (g.ax ? 0.4 : g.w / 2 + 0.2); g.x1 = g.x + (g.ax ? 0.4 : g.w / 2 + 0.2); g.z0 = g.z - (g.ax ? g.w / 2 + 0.2 : 0.4); g.z1 = g.z + (g.ax ? g.w / 2 + 0.2 : 0.4); this.each(g.x0, g.z0, g.x1, g.z1, c => c.push(g), this.gcells); this.refresh(g); }
    this.doors = map.doors.map(d => this.hang(d)); this.anchor = w.createRigidBody(R.RigidBodyDesc.fixed());
    this.grid(); this.field = new Float32Array(this.wall.length).fill(Infinity);
  }
  dispose() { this.w.free(); this.w = null; }
  each(x0, z0, x1, z1, fn, cells = this.cells) {
    const a = clamp(Math.floor(x0 / C), 0, GW - 1), b = clamp(Math.floor(x1 / C), 0, GW - 1), c = clamp(Math.floor(z0 / C), 0, GD - 1), d = clamp(Math.floor(z1 / C), 0, GD - 1);
    for (let z = c; z <= d; z++) for (let x = a; x <= b; x++) fn(cells[x + z * GW]);
  }
  // Boards and glass come and go: rebuild the colliders of one opening.
  refresh(g) {
    for (const c of g.cols || []) this.w.removeCollider(c, true); g.cols = [];
    for (let i = 0; i < 4; i++) if (g.planks >> i & 1) { const [x, y, z, a, b, c] = boardBox(g, i); g.cols.push(this.fixed(x - a, y - b, z - c, x + a, y + b, z + c)); }
    if (g.glass) { const h = g.w / 2; g.cols.push(g.ax ? this.fixed(g.x - 0.02, g.y + 0.05, g.z - h, g.x + 0.02, g.y + g.h, g.z + h) : this.fixed(g.x - h, g.y + 0.05, g.z - 0.02, g.x + h, g.y + g.h, g.z + 0.02)); }
  }

  // ---- doors: a real slab on a real hinge
  hang(d) {
    const cx = d.x + (d.ax ? 0 : d.dir * d.w / 2), cz = d.z + (d.ax ? d.dir * d.w / 2 : 0), cy = d.y + d.h / 2; d.half = d.ax ? [0.022, d.h / 2 - 0.02, d.w / 2 - 0.01] : [d.w / 2 - 0.01, d.h / 2 - 0.02, 0.022];
    const b = d.body = this.w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(cx, cy, cz).setAngularDamping(1.1).setLinearDamping(0.1).setCanSleep(true));
    d.col3 = this.w.createCollider(R.ColliderDesc.cuboid(...d.half).setMass(16).setFriction(0.7).setCollisionGroups(GROUPS.door), b); d.off = 0;
    d.pos = new T.Vector3(cx, cy, cz); d.quat = new T.Quaternion(); d.tp = d.pos.clone(); d.tq = d.quat.clone(); d.p0 = d.pos.clone(); d.q0 = d.quat.clone(); d.mat = new T.Matrix4(); d.owner = 0; d.door = true; d.key = 'd' + d.id;
    const post = this.w.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(d.x, cy, d.z)); d.post = post;
    d.joint = this.w.createImpulseJoint(R.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: d.x - cx, y: 0, z: d.z - cz }, UP), post, b, true); d.joint.setLimits(-1.95, 1.95); d.joint.setContactsEnabled(false); d.joint.configureMotorPosition(0, 2.2, 1.6);
    return d;
  }
  unhinge(d) { if (d.off) return; d.off = 1; this.w.removeImpulseJoint(d.joint, true); d.joint = null; d.col3.setCollisionGroups(GROUPS.prop); d.body.setAngularDamping(0.4); d.body.wakeUp(); }

  // ---- loose things
  addObj(kind, pos, quat, vel) {
    const d = DEF[kind], b = this.w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...pos).setRotation({ x: quat[0], y: quat[1], z: quat[2], w: quat[3] }).setLinearDamping(0.08).setAngularDamping(d.round ? 0.7 : 0.35).setCcdEnabled(!d.big));
    if (vel) b.setLinvel({ x: vel[0], y: vel[1], z: vel[2] }, true); const h = d.half;
    this.w.createCollider((d.round ? R.ColliderDesc.cylinder(h[1], Math.min(h[0], h[2])) : R.ColliderDesc.cuboid(...h)).setMass(d.mass).setFriction(0.9).setRestitution(d.mat === M.RUBBER ? 0.45 : 0.12).setCollisionGroups(GROUPS.prop), b);
    return b;
  }
  remove(b) { this.w.removeRigidBody(b); }

  // ---- rays. Nearest hit: { t, n, mat, th (metres of material crossed), gate, plank, glass, door, floor }
  // over: what a thing at this point lies on, and all below that, does not count.
  ray(ox, oy, oz, dx, dy, dz, max, noDoors, over) {
    let best = null, bt = max;
    const slab = (x0, y0, z0, x1, y1, z1, O = [ox, oy, oz], V_ = [dx, dy, dz]) => {
      let a = 0, b = bt + 60, ax = -1, sg = 0; const lo = [x0, y0, z0], hi = [x1, y1, z1];
      for (let i = 0; i < 3; i++) { const d = V_[i], o = O[i]; if (Math.abs(d) < 1e-9) { if (o < lo[i] || o > hi[i]) return null; continue; } let t0 = (lo[i] - o) / d, t1 = (hi[i] - o) / d, s = -1; if (t0 > t1) { const k = t0; t0 = t1; t1 = k; s = 1; } if (t0 > a) { a = t0; ax = i; sg = s; } if (t1 < b) b = t1; if (a > b) return null; }
      return ax < 0 || a >= bt ? null : { t: a, th: b - a, n: [ax === 0 ? sg : 0, ax === 1 ? sg : 0, ax === 2 ? sg : 0] };
    };
    const tube = b => { // upright post
      const h = slab(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1); if (!h) return null; const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, r = (b.x1 - b.x0) / 2, u = ox - cx, w = oz - cz, A = dx * dx + dz * dz; if (A < 1e-9) return h; const B = u * dx + w * dz, k = B * B - A * (u * u + w * w - r * r); if (k < 0) return null;
      const s = Math.sqrt(k), t0 = (-B - s) / A, t1 = (-B + s) / A; if (t0 < h.t) return h.n[1] ? h : null; if (t0 >= bt || t0 > h.t + h.th) return null; const y = oy + dy * t0; if (y < b.y0 || y > b.y1) return null; return { t: t0, th: t1 - t0, n: [(u + dx * t0) / r, 0, (w + dz * t0) / r] };
    };
    const stamp = ++this.stamp; let cx = Math.floor(ox / C), cz = Math.floor(oz / C);
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1, ddx = Math.abs(dx) < 1e-9 ? Infinity : C / Math.abs(dx), ddz = Math.abs(dz) < 1e-9 ? Infinity : C / Math.abs(dz);
    let tx = ddx === Infinity ? Infinity : ((dx > 0 ? (cx + 1) * C : cx * C) - ox) / dx, tz = ddz === Infinity ? Infinity : ((dz > 0 ? (cz + 1) * C : cz * C) - oz) / dz;
    for (let i = 0, t = 0; i < 100 && t <= bt; i++) {
      if (cx >= 0 && cz >= 0 && cx < GW && cz < GD) {
        const k = cx + cz * GW;
        for (const b of this.cells[k]) { if (b.s === stamp) continue; b.s = stamp; if (over && !b.deck && b.y1 < over.y && over.x > b.x0 - 0.08 && over.x < b.x1 + 0.08 && over.z > b.z0 - 0.08 && over.z < b.z1 + 0.08) continue; const h = b.cyl === 1 ? tube(b) : slab(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1); if (h) { bt = h.t; best = h; h.mat = b.mat; h.floor = b.y1 < 0.2 && h.n[1] > 0; } }
        for (const g of this.gcells[k]) {
          for (let p = 0; p < 4; p++) if (g.planks >> p & 1) { const [x, y, z, a, b, c] = boardBox(g, p), h = slab(x - a, y - b, z - c, x + a, y + b, z + c); if (h) { bt = h.t; best = h; h.mat = M.WOOD; h.gate = g; h.plank = p; h.th = Math.min(h.th, 0.1); } }
          if (g.glass) { const w = g.w / 2, h = g.ax ? slab(g.x - 0.015, g.y + 0.05, g.z - w, g.x + 0.015, g.y + g.h, g.z + w) : slab(g.x - w, g.y + 0.05, g.z - 0.015, g.x + w, g.y + g.h, g.z + 0.015); if (h) { bt = h.t; best = h; h.mat = M.GLASS; h.gate = g; h.glass = true; h.th = 0.03; } }
        }
      }
      if (tx < tz) { t = tx; tx += ddx; cx += sx; } else { t = tz; tz += ddz; cz += sz; }
    }
    if (!noDoors) for (const d of this.doors) {
      const rx = d.pos.x - ox, ry = d.pos.y - oy, rz = d.pos.z - oz, k = rx * dx + ry * dy + rz * dz; if (k < -1.3 || k > bt + 1.3 || rx * rx + ry * ry + rz * rz - k * k > 1.8) continue;
      q.copy(d.quat).invert(); const O = v.set(-rx, -ry, -rz).applyQuaternion(q).toArray(), V_ = v.set(dx, dy, dz).applyQuaternion(q).toArray(), h = slab(-d.half[0], -d.half[1], -d.half[2], d.half[0], d.half[1], d.half[2], O, V_);
      if (h) { h.n = v.fromArray(h.n).applyQuaternion(d.quat).toArray(); bt = h.t; best = h; h.mat = M.WOOD; h.door = d; h.th = Math.min(h.th, 0.09); }
    }
    return best;
  }
  // The nearest spot on anything a hand at p could touch, no further than max away: { p, d, col, floor }. skip: what not to count.
  touch(p, max, skip, floor = true) {
    const h = this.w.projectPoint({ x: p.x, y: p.y, z: p.z }, true, undefined, GROUPS.feel, undefined, undefined, c => !this.rim.has(c.handle) && (floor || c.collisionGroups() !== GROUPS.floor) && !skip?.(c)); if (!h) return null;
    const q = new T.Vector3(h.point.x, h.point.y, h.point.z), d = h.isInside ? 0 : q.distanceTo(p); return d > max ? null : { p: q, d, col: h.collider };
  }
  sees(ax, ay, az, bx, by, bz) { // glass does not hide anyone
    const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz) || 1; let o = 0;
    for (let i = 0; i < 4; i++) { const h = this.ray(ax + dx / l * o, ay + dy / l * o, az + dz / l * o, dx / l, dy / l, dz / l, l - 0.05 - o); if (!h) return true; if (!h.glass) return false; o += h.t + 0.06; } return false;
  }
  low(x, z, h) { const l = levelAt(this.w, x, z, h); if (l) return l; let y = 0; this.each(x, z, x, z, c => { for (const b of c) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && b.y1 < 0.4) y = Math.max(y, b.y1); }); return y; }

  // ---- navigation. A storey above has a grid of its own behind the first one, and stairs belong to the one below: ups
  // tells which cells at their top lead on to which.
  grid() {
    this.flowed = ''; const lay = this.lay, n = NW * ND * (lay ? 2 : 1), w = this.wall = new Uint8Array(n), soft = this.soft = new Uint8Array(n), gi = this.gi = new Int16Array(n).fill(-1), m = 0.2, ups = this.ups = new Map();
    const inside = (r, x, z) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
    for (let f = 0, o = 0; o < n; f++, o += NW * ND) {
      const y = f ? lay.y : 0;
      for (const b of this.solids) if (b.y0 < y + 1.6 && b.y1 > y + 0.3 && !(f && b.deck)) for (let z = Math.floor((b.z0 - 0.5) / N); z * N <= b.z1 + 0.5; z++) for (let x = Math.floor((b.x0 - 0.5) / N); x * N <= b.x1 + 0.5; x++) {
        if (x < 0 || z < 0 || x >= NW || z >= ND) continue; const px = (x + 0.5) * N, pz = (z + 0.5) * N, d = Math.hypot(Math.max(b.x0 - px, 0, px - b.x1), Math.max(b.z0 - pz, 0, pz - b.z1)), k = x + z * NW + o; if (d < m) w[k] = 1; else if (d < 0.5) soft[k] = 1;
      }
      if (!f) for (const b of this.solids) if (b.y0 <= 0 && b.y1 > 0.12 && b.y1 <= 0.3) for (let z = Math.floor(b.z0 / N); z * N < b.z1; z++) for (let x = Math.floor(b.x0 / N); x * N < b.x1; x++) if (x >= 0 && z >= 0 && x < NW && z < ND) soft[x + z * NW] = 2; // kerbs are easy to trip on
      for (const g of this.gates) if (g.kind !== 'sash' && (g.y > 1) === !!f) for (let z = Math.floor((g.z - (g.ax ? g.w / 2 : 0.5)) / N); z * N < g.z + (g.ax ? g.w / 2 : 0.5); z++) for (let x = Math.floor((g.x - (g.ax ? 0.5 : g.w / 2)) / N); x * N < g.x + (g.ax ? 0.5 : g.w / 2); x++) {
        const k = x + z * NW + o, u = Math.abs(g.ax ? (z + 0.5) * N - g.z : (x + 0.5) * N - g.x), a = Math.abs(g.ax ? (x + 0.5) * N - g.x : (z + 0.5) * N - g.z); if (a <= 0.26 && u < Math.max(0.26, g.w / 2 - 0.2)) { w[k] = 0; soft[k] = 0; gi[k] = g.id; }
      }
      if (f) for (let z = 0; z < ND; z++) for (let x = 0; x < NW; x++) if (!lay.decks.some(r => inside(r, (x + 0.5) * N, (z + 0.5) * N))) w[x + z * NW + o] = 1;
    }
    if (lay) for (const r of lay.ramps) { const top = r.y0 > r.y1 ? r.z0 : r.z1, s = r.y0 > r.y1 ? -1 : 1; for (let x = Math.ceil(r.x0 / N); (x + 1) * N <= r.x1 + 0.2; x++) { const a = x + Math.floor((top - s * 0.25) / N) * NW, b = x + Math.floor((top + s * 0.25) / N) * NW + NW * ND; if (!w[a] && !w[b]) { ups.set(a, b); ups.set(b, a); } } }
  }
  // Which grid someone at this height is on: 0, or the offset of the one upstairs.
  storey(x, z, y) { const L = this.lay; return !L || !(y > L.y - 0.2) || L.ramps.some(r => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) ? 0 : NW * ND; }
  cost(k) { if (this.wall[k]) return Infinity; const g = this.gi[k]; return 1 + (g >= 0 ? this.gates[g].cost : 0) + (this.soft[k] === 2 ? 5 : this.soft[k] * 0.8); }
  // Walking distance from every cell to the nearest target. All of it at once would be a hitch twice a second, so flow()
  // only starts it, and flowing() does a share every step, on a copy that takes over when it is complete.
  flow(targets) {
    for (const g of this.gates) g.cost = plankCount(g) * 5 + g.glass * 3 + (g.doors.some(i => !this.doors[i].off) ? 2 : 0);
    // Nobody in another spot and nothing opened or boarded up: it would come out the same as last time.
    const at = targets.map(t => this.open(t.x, t.z, t.y)), key = at + '|' + this.gates.map(g => g.cost); if (key === this.flowed) return; this.flowed = key;
    const F = (this.back ||= new Float32Array(this.field.length)).fill(Infinity); this.Q ||= { k: [], v: [], n: 0 }; this.Q.n = 0; this.busy = true;
    for (const k of at) { F[k] = 0; this.queue(k, 0); }
  }
  queue(k, c) { const { k: K, v: V_ } = this.Q; let i = this.Q.n++; while (i) { const p = (i - 1) >> 1; if (V_[p] <= c) break; K[i] = K[p]; V_[i] = V_[p]; i = p; } K[i] = k; V_[i] = c; }
  flowing(share = Infinity) {
    if (!this.busy) return; const F = this.back, Q = this.Q, K = Q.k, V_ = Q.v, S = NW * ND, wall = this.wall;
    while (Q.n && share-- > 0) {
      const c = V_[0], k = K[0], n = --Q.n; if (n) { const lk = K[n], lv = V_[n]; let i = 0; for (;;) { let q = i * 2 + 1; if (q >= n) break; if (q + 1 < n && V_[q + 1] < V_[q]) q++; if (V_[q] >= lv) break; K[i] = K[q]; V_[i] = V_[q]; i = q; } K[i] = lk; V_[i] = lv; }
      if (c > F[k]) continue; const o = k < S ? 0 : S, x = k % NW, z = ((k - o) / NW) | 0, up = this.ups.size ? this.ups.get(k) : undefined; if (up !== undefined) { const n = Math.fround(c + this.cost(up)); if (n < F[up]) { F[up] = n; this.queue(up, n); } }
      for (let i = 0; i < 8; i++) { const u = x + DX[i], w = z + DZ[i]; if (u < 0 || w < 0 || u >= NW || w >= ND) continue; const j = u + w * NW + o; if (wall[j] || i > 3 && (wall[u + z * NW + o] || wall[x + w * NW + o])) continue; const n = Math.fround(c + this.cost(j) * (i > 3 ? 1.414 : 1)); /* same precision as the field, or ties queue forever */ if (n < F[j]) { F[j] = n; this.queue(j, n); } }
    }
    if (!Q.n) { this.busy = false; this.back = this.field; this.field = F; }
  }
  open(x, z, y = 0) { // nearest walkable cell
    const o = this.storey(x, z, y), cx = clamp(Math.floor(x / N), 0, NW - 1), cz = clamp(Math.floor(z / N), 0, ND - 1); let best = cx + cz * NW + o, bd = 1e9;
    if (!this.wall[best]) return best; for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) { const u = cx + a, w = cz + b; if (u < 0 || w < 0 || u >= NW || w >= ND || this.wall[u + w * NW + o]) continue; const d = Math.hypot((u + 0.5) * N - x, (w + 0.5) * N - z); if (d < bd) { bd = d; best = u + w * NW + o; } } return best;
  }
  // Where a walker should head next, and the opening it is about to go through.
  next(x, z, y = 0) {
    let k = this.open(x, z, y), gate = null; const F = this.field; if (F[k] === Infinity) return null; if (this.gi[k] >= 0) gate = this.gates[this.gi[k]];
    for (let s = 0; s < 3; s++) { const o = k < NW * ND ? 0 : NW * ND, cx = k % NW, cz = ((k - o) / NW) | 0, up = this.ups.get(k); let b = F[k], n = -1; for (let i = 0; i < 8; i++) { const u = cx + DX[i], w = cz + DZ[i]; if (u < 0 || w < 0 || u >= NW || w >= ND || (i > 3 && (this.wall[u + cz * NW + o] || this.wall[cx + w * NW + o]))) continue; const f = F[u + w * NW + o]; if (f < b) { b = f; n = u + w * NW + o; } } if (up !== undefined && F[up] < b) n = up; if (n < 0) break; k = n; if (!gate && this.gi[k] >= 0) gate = this.gates[this.gi[k]]; }
    if (gate) { const side = Math.sign(gate.ax ? x - gate.x : z - gate.z) || 1, along = gate.ax ? z - gate.z : x - gate.x, lane = clamp(along, -Math.max(0, gate.w / 2 - 0.45), Math.max(0, gate.w / 2 - 0.45)), o = Math.abs(along - lane) < 0.2 ? -side * 0.9 : side * 0.6; return gate.ax ? { x: gate.x + o, z: gate.z + lane, gate } : { x: gate.x + lane, z: gate.z + o, gate }; }
    return { x: (k % NW + 0.5) * N, z: ((((k % (NW * ND)) / NW) | 0) + 0.5) * N };
  }

  // ---- light. RGB is lamps, alpha is how much open sky reaches a spot
  bake() {
    if (!this.lay) return [this.light(0), NW, ND]; const a = this.light(0), b = this.light(1), out = new Uint8Array(a.length * 2); out.set(a); out.set(b, a.length); return [out, NW, ND * 2]; // upstairs behind the ground floor
  }
  light(f) {
    const Y = f ? this.lay.y : 0, decks = !f && this.lay ? this.lay.decks : [], hi = this.lay ? 7 : 5, wall = new Uint8Array(NW * ND), roof = new Uint8Array(NW * ND), out = new Uint8Array(NW * ND * 4), L = new Float32Array(NW * ND * 3), A = new Float32Array(NW * ND);
    for (const b of this.solids) if (b.y0 < Y + 0.6 && b.y1 > Y + 2.55 && !b.deck) for (let z = Math.round(b.z0 / N - 0.3); z < b.z1 / N + 0.3 - 0.5; z++) for (let x = Math.round(b.x0 / N - 0.3); x < b.x1 / N + 0.3 - 0.5; x++) if (x >= 0 && z >= 0 && x < NW && z < ND) wall[x + z * NW] = 1;
    for (const g of this.gates) if (g.kind !== 'door' && (g.y > 1) === !!f) for (let i = 0; i < g.w / N; i++) for (const s of [-0.25, 0.25]) { const x = Math.floor((g.ax ? g.x + s : g.x - g.w / 2 + (i + 0.5) * N) / N), z = Math.floor((g.ax ? g.z - g.w / 2 + (i + 0.5) * N : g.z + s) / N); wall[x + z * NW] = 0; }
    for (const b of [...this.solids, ...decks.map(d => ({ ...d, y0: 3 }))]) if (b.y0 > Y + (this.map.porch[0] < 3 ? 2.5 : 3) && b.y0 < hi && (b.x1 - b.x0) * (b.z1 - b.z0) > 20) for (let z = Math.max(0, Math.floor(b.z0 / N)); z < Math.min(ND, b.z1 / N); z++) for (let x = Math.max(0, Math.floor(b.x0 / N)); x < Math.min(NW, b.x1 / N); x++) roof[x + z * NW] = Math.max(roof[x + z * NW], b.y0 > this.map.porch[0] && b.y0 < this.map.porch[1] && b.z0 >= this.map.porch[2] - 1 ? 1 : 2);
    // The same walls and lamps give the same light, so a map that comes round again is not worked out again.
    const lamps = JSON.stringify(this.map.lamps), old = LIT.find(l => l.f === f && l.lamps === lamps && l.wall.every((v, i) => v === wall[i]) && l.roof.every((v, i) => v === roof[i])); if (old) return old.out;
    const clear = (ax, az, bx, bz) => { const n = Math.ceil(Math.hypot(bx - ax, bz - az) * 1.3); for (let i = 1; i < n; i++) if (wall[Math.floor(ax + (bx - ax) * i / n) + Math.floor(az + (bz - az) * i / n) * NW]) return false; return true; };
    for (const l of this.map.lamps) if (!this.lay || (l.y > this.lay.y) === !!f) { const lx = l.x / N, lz = l.z / N, r = l.r / N; for (let z = Math.max(0, Math.floor(lz - r)); z < Math.min(ND, lz + r); z++) for (let x = Math.max(0, Math.floor(lx - r)); x < Math.min(NW, lx + r); x++) { const d = Math.hypot(x + 0.5 - lx, z + 0.5 - lz) / r; if (d >= 1 || this.lay && !roof[x + z * NW] || !clear(lx, lz, x + 0.5, z + 0.5)) continue; const f = (1 - d * d) ** 2 * 0.62, k = (x + z * NW) * 3; for (let c = 0; c < 3; c++) L[k + c] += l.c[c] * f; } }
    for (let z = 0; z < ND; z++) for (let x = 0; x < NW; x++) {
      const k = x + z * NW; if (!roof[k]) { A[k] = 1; continue; } let s = 0;
      for (let i = 0; i < 20; i++) for (let d = 1; d < 15; d++) { const n = i * 15 + d, u = x + RX[n], w = z + RZ[n]; if (u < 0 || w < 0 || u >= NW || w >= ND) break; const j = u + w * NW; if (wall[j]) break; if (!roof[j]) { s += 1 - d / 15; break; } } A[k] = Math.min(1, s / 20 * 1.7 + (roof[k] === 1 ? 0.5 : 0));
    }
    for (let k = 0; k < NW * ND; k++) { for (let c = 0; c < 3; c++) out[k * 4 + c] = clamp(L[k * 3 + c], 0, 1) * 255; out[k * 4 + 3] = A[k] * 255; }
    LIT.push({ f, lamps, wall, roof, out }); if (LIT.length > 6) LIT.shift(); return out;
  }
}
const LIT = [];
// Which cells lie 1 to 14 steps away in each of 20 directions.
const RX = new Int8Array(300), RZ = new Int8Array(300); for (let i = 0; i < 20; i++) for (let d = 1; d < 15; d++) { const a = i / 20 * 6.283; RX[i * 15 + d] = Math.floor(0.5 + Math.cos(a) * d); RZ[i * 15 + d] = Math.floor(0.5 + Math.sin(a) * d); }
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1];
export { R, GROUPS, G };
