// The match itself. One machine (the host, or you when solo) decides what zombies, loose objects,
// doors, damage and rounds do. Everyone steers their own body and reports hits they land.
import { generate, RESIST, M, W, D } from './map.js';
import { World, gateBlocked, plankCount } from './world.js';
import { Gfx, T, U } from './gfx.js';
import { Char, MK, PART, HAND_Z, SH_X, SH_Y, paintPlayer, paintZombie, cleanLook } from './body.js';
import { Phys } from './phys.js';
import { DEF, GUNS, MELEE, FIST } from './items.js';
import { input, readInput } from './input.js';
import { play, ear } from './audio.js';
import { Net } from './net.js';
import { rng, clamp, lerp, lerpAngle, wrapAngle, rand, r2, r3 } from './util.js';

const ZOMBIES = 24, V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), $ = id => document.getElementById(id);
const newArms = () => [0, 1].map(i => ({ y: 0, p: -1.28, vy: 0, vp: 0, ext: 0, sw: null, cool: 0, reach: 0, was: false, lock: false, hit: new Map(), side: i ? 1 : -1, mag: 0 }));
const fwd = (yaw, pitch = 0) => V(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
const alive = o => o.alive;

export class Game {
  constructor(canvas) {
    this.gfx = new Gfx(canvas); this.objs = new Map(); this.players = new Map(); this.zoms = []; this.bullets = [];
    this.host = true; this.playing = false; this.first = true; this.time = 0; this.sendT = 0; this.keyPid = new Map();
    this.ztex = Array.from({ length: 8 }, (_, i) => paintZombie(i + 1)); this.ptex = new Map();
    this.net = new Net({ intro: () => this.intro(), msg: (k, m) => this.onMsg(k, m), left: k => this.onLeft(k), lost: n => this.onLost(n) });
    this.me = null; this.dots = [0, 1].map(i => { const m = new T.Mesh(new T.SphereGeometry(1, 8, 6), new T.ShaderMaterial({ depthTest: true, vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `void main(){gl_FragColor=vec4(${i ? '1.,.35,.2' : '.35,.95,1.'},1.);}` })); m.visible = false; this.gfx.scene.add(m); return m; });
  }

  // ---- building a round
  build(seed) {
    for (const p of this.players.values()) p.ch?.dispose();
    for (const z of this.zoms) z.ch.dispose();
    this.zoms = []; this.objs.clear(); this.bullets = []; this.over = 0; this.cleared = false; this.time = 0; this.seed = seed;
    this.map = generate(seed); this.world = new World(this.map); this.phys = new Phys(this.world);
    this.gfx.level(this.map, this.world.bake());
    this.map.objs.forEach((o, i) => { const q = new T.Quaternion().setFromEuler(new T.Euler(o.kind in MELEE ? Math.PI / 2 : 0, o.yaw, o.kind in GUNS ? Math.PI / 2 : 0, 'YXZ')); this.addObj(i, o.kind, [o.x, o.y, o.z], [q.x, q.y, q.z, q.w]); });
    this.nextObj = 1000;
    const R = rng(seed ^ 0x5bd1e995);
    for (let i = 0; i < ZOMBIES; i++) {
      const s = this.map.zspawns[i];
      const z = { id: i, key: 'z' + i, z: true, x: s.x, y: 0, z_: 0, zpos: 0, yaw: R.range(-3, 3), hp: R.range(75, 130), scale: R.range(0.92, 1.12), spd: R.chance(0.2) ? R.range(2.7, 3.3) : R.range(1.3, 2.2), alive: true, arms: newArms(), phase: R() * 6, move: 0, st: 0, aware: 0, stun: 0, kx: 0, kz: 0, think: R(), grabT: 0, gateT: 0, stuck: 0, tilt: R.range(-0.16, 0.16), headHurt: 0, fireT: 1, groan: R.range(2, 9), marks: null };
      z.pz = s.z; z.tx = z.x; z.tz = z.pz; z.tyaw = z.yaw;
      z.ch = new Char(this.ztex[R.int(0, 7)], this.gfx.scene, false); this.zoms.push(z);
    }
  }
  addObj(id, kind, pos, quat, vel) {
    const o = { id, kind, d: DEF[kind], pos: V(...pos), quat: new T.Quaternion(...quat), tp: V(...pos), tq: new T.Quaternion(...quat), held: null, mat: new T.Matrix4() };
    if (GUNS[kind]) { o.mag = GUNS[kind].mag; o.res = GUNS[kind].res; }
    this.objs.set(id, o); if (this.host) o.body = this.phys.addObj(kind, pos, quat, vel); return o;
  }
  delObj(o) { if (o.body) this.phys.remove(o.body); this.objs.delete(o.id); }
  texFor(look) { const k = JSON.stringify(look); if (!this.ptex.has(k)) this.ptex.set(k, paintPlayer(look)); return this.ptex.get(k); }
  addPlayer(pid, look) {
    const old = this.players.get(pid); old?.ch?.dispose();
    const s = this.map.spawns[pid % 10], p = { pid, key: 'p' + pid, look: cleanLook(look), x: s.x, pz: s.z, yaw: rand(-3, 3), pitch: 0, vx: 0, vz: 0, alive: true, hp: 100, arms: newArms(), phase: 0, move: 0, lean: 0, struggle: 0, zh: [null, null], scale: 1 };
    p.tx = p.x; p.tz = p.pz; p.tyaw = p.yaw; p.tpitch = 0; p.ch = new Char(this.texFor(p.look), this.gfx.scene, true);
    this.players.set(pid, p); return p;
  }
  removePlayer(pid) { const p = this.players.get(pid); if (!p) return; if (this.host) this.dropAll(p.key); p.ch.dispose(); this.players.delete(pid); }
  setLook(look) { this.look = cleanLook(look); if (this.me) { this.me.look = this.look; this.me.ch.u.uT.value = this.texFor(this.look); } }

  menu() {
    this.net.close(); this.playing = false; this.host = true; this.keyPid.clear(); this.build((Math.random() * 1e9) | 0);
    this.players.clear(); this.me = this.addPlayer(1, this.look); const r = this.world.room(this.me.x, this.me.pz); const s = this.stageSpot(r); this.me.x = s.x; this.me.pz = s.z; this.me.yaw = 0; this.spin = 0;
    for (const z of this.zoms) z.ch.mesh.visible = false;
  }
  // An open spot with the longest view behind the character, for the menu picture.
  stageSpot() {
    let best = null, bs = -1;
    for (const r of this.map.rooms) if (r.type !== 'corridor') for (let i = 0; i < 6; i++) {
      const x = rand(r.x0 + 1.5, r.x1 - 1.5), z = rand(r.z0 + 1.5, r.z1 - 3.4); if (z + 3 > r.z1) continue;
      if (r.rects.some(q => x > q[0] - 1.1 && x < q[2] + 1.1 && z > q[1] - 4 && z < q[3] + 0.8)) continue;
      const h = this.world.ray(x, 1.2, z, 0, 0, -1, 30), s = Math.min(16, h ? h.t : 16) + (r.type === 'court' ? 5 : 0) - (r.dark ? 14 : 0); if (s > bs) { bs = s; best = { x, z }; }
    }
    return best || { x: this.me.x, z: this.me.pz };
  }
  async play(online) {
    this.host = true; this.first = true; this.keep = null;
    const how = online ? await this.net.join() : 'solo';
    if (how !== 'client') { this.host = true; this.players.forEach(p => p.ch.dispose()); this.players.clear(); this.build((Math.random() * 1e9) | 0); this.hostPid = 1; this.me = this.addPlayer(1, this.look); }
    this.playing = true; this.spec = null; return how;
  }
  newRound() { const seed = (Math.random() * 1e9) | 0; this.cast('round', { seed }); }

  // ---- messages. act(): ask for something. cast(): the host makes it true everywhere.
  act(t, d) { if (this.host) this.onAct(this.me?.pid, t, d); else this.net.send({ t: 'a', k: t, d }); }
  cast(t, d) { if (this.net.mode === 'host') this.net.send({ t: 'c', k: t, d }); this.onCast(t, d); }
  intro() { return { t: 'hello', look: this.look, re: this.keep }; }
  onMsg(key, m) {
    if (m.t === 'wel') { if (this.net.mode === 'client') this.enter(m); return; }
    if (this.host) {
      if (m.t === 'hello') return this.welcome(key, m);
      const p = this.players.get(this.keyPid.get(key)); if (!p) return;
      if (m.t === 'p' && Array.isArray(m.a) && m.a.every(Number.isFinite)) this.readPose(p, m.a);
      else if (m.t === 'a' && typeof m.k === 'string' && m.d) { try { this.onAct(p.pid, m.k, m.d); } catch (e) { console.warn('ignored', m.k, e); } }
      return;
    }
    if (!this.map) return;
    if (m.t === 's') this.readSnap(m); else if (m.t === 'c') this.onCast(m.k, m.d);
  }
  welcome(key, m) {
    let pid = 0; const re = m.re && typeof m.re === 'object' ? m.re : null;
    if (re && this.players.get(re.pid)?.ghost) pid = re.pid; else { pid = 1; while (this.players.has(pid)) pid++; }
    let p = this.players.get(pid);
    if (p) { p.ghost = 0; } else p = this.addPlayer(pid, m.look);
    this.keyPid.set(key, pid);
    const w = { t: 'wel', pid, hp: this.me.pid, seed: this.seed, time: this.time, G: this.world.gates.map(g => [g.id, g.door, g.dir, g.planks, g.hp]), O: [...this.objs.values()].map(o => [o.id, o.kind, r3(o.pos.x), r3(o.pos.y), r3(o.pos.z), r3(o.quat.x), r3(o.quat.y), r3(o.quat.z), r3(o.quat.w), o.held ? o.held.k : 0, o.held ? o.held.h : 0, o.mag | 0, o.res | 0]), Z: this.zoms.map(z => [z.id, r2(z.x), r2(z.pz), r2(z.yaw), Math.round(z.hp), z.alive ? 1 : 0, z.ch.marks]), P: [...this.players.values()].map(q => [q.pid, q.look, q.alive ? 1 : 0, q.ch.marks, r2(q.x), r2(q.pz), r2(q.yaw)]) };
    this.net.send(w, key);
    for (const k of this.keyPid.keys()) if (k !== key) this.net.send({ t: 'c', k: 'join', d: { pid, look: p.look, marks: p.ch.marks, alive: p.alive ? 1 : 0, x: p.x, z: p.pz } }, k);
    this.ui();
  }
  enter(m) {
    this.host = false; this.keyPid.clear(); this.build(m.seed); this.players.clear(); this.hostPid = m.hp; this.time = m.time;
    for (const [id, door, dir, planks, hp] of m.G) Object.assign(this.world.gates[id], { door, dir, planks, hp });
    this.objs.clear();
    for (const [id, kind, x, y, z, a, b, c, d, k, h, mag, res] of m.O) { if (!DEF[kind]) continue; const o = this.addObj(id, kind, [x, y, z], [a, b, c, d]); if (k) o.held = { k, h }; o.mag = mag; o.res = res; }
    for (const [id, x, z, yaw, hp, ok, marks] of m.Z) { const q = this.zoms[id]; Object.assign(q, { x, pz: z, tx: x, tz: z, yaw, tyaw: yaw, hp, alive: !!ok }); q.ch.marks = marks; q.ch.sync(); if (!ok) q.ch.mesh.visible = false; }
    for (const [pid, look, ok, marks, x, z, yaw] of m.P) { const p = this.addPlayer(pid, look); Object.assign(p, { x, pz: z, tx: x, tz: z, yaw, tyaw: yaw, alive: !!ok }); p.ch.marks = marks; p.ch.sync(); if (!ok) p.ch.mesh.visible = false; }
    this.me = this.players.get(m.pid); this.playing = true; this.spec = null; this.deadT = this.me.alive ? 0 : 9; this.ui();
  }
  onLeft(key) { const pid = this.keyPid.get(key); this.keyPid.delete(key); if (pid && this.players.has(pid)) this.cast('leave', { pid }); }
  // The host vanished: someone still here takes over the same building.
  async onLost(room) {
    if (!this.playing) return;
    const rest = [...this.players.keys()].filter(p => p !== this.hostPid).sort((a, b) => a - b), rank = Math.max(0, rest.indexOf(this.me.pid)), run = this.run;
    this.moving = true; this.keep = { pid: this.me.pid };
    await new Promise(f => setTimeout(f, 300 + rank * 2200));
    if (this.run !== run) return;
    const how = await this.net.join(room, rank === 0 && this.hostPid !== 0); this.moving = false; if (this.run !== run) return this.net.close();
    if (how !== 'client') this.takeOver(how);
    this.ui();
  }
  takeOver(how) {
    this.host = true; this.keyPid.clear();
    for (const o of this.objs.values()) if (!o.held && !o.body) { o.tp.y = Math.max(0.05, o.tp.y); o.body = this.phys.addObj(o.kind, o.tp.toArray(), o.tq.toArray()); }
    this.nextObj = Math.max(1000, ...this.objs.keys()) + 1;
    this.removePlayer(this.hostPid); this.hostPid = this.me.pid;
    for (const p of [...this.players.values()]) if (p !== this.me) { if (how === 'host') p.ghost = 14; else this.removePlayer(p.pid); }
  }

  who(k) { return typeof k !== 'string' ? null : k[0] === 'z' ? this.zoms[+k.slice(1)] : this.players.get(+k.slice(1)); }
  heldBy(k, h) { for (const o of this.objs.values()) if (o.held && o.held.k === k && (h === undefined || o.held.h === h)) return o; return null; }
  dropAll(k) { for (const o of [...this.objs.values()]) if (o.held?.k === k) this.release(o, null); }
  release(o, d) {
    const p = d && Array.isArray(d.p) && d.p.every(Number.isFinite) ? d.p : o.pos.toArray(), v = d && Array.isArray(d.v) && d.v.every(Number.isFinite) ? d.v.map(x => clamp(x, -16, 16)) : [rand(-1, 1), 1, rand(-1, 1)];
    p[0] = clamp(p[0], 0.4, W - 0.4); p[2] = clamp(p[2], 0.4, D - 0.4); p[1] = clamp(p[1], o.d.half[1] * 0.5 + 0.04, 3);
    const by = o.held?.k; o.held = null; o.pos.fromArray(p); o.body = this.phys.addObj(o.kind, p, o.quat.toArray(), v); o.body.angularVelocity.set(rand(-3, 3), rand(-3, 3), rand(-3, 3)); o.thrown = { by, t: this.time };
    this.cast('free', { o: o.id, p: p.map(r3), mag: o.mag | 0, res: o.res | 0 });
  }

  // Host only: decide requests.
  onAct(pid, t, d) {
    const me = this.players.get(pid), W_ = this.world; if (!me) return;
    if (t === 'shot') { if (!GUNS[d.k]) return; this.noise(d.p[0], d.p[2], GUNS[d.k].loud); this.cast('shot', d); return; }
    if (t === 'hit') return this.hurt(d);
    if (t === 'take') {
      const o = this.objs.get(d.o); if (!o || o.held || !me.alive || this.heldBy(me.key, d.h)) return;
      if (o.body) { this.phys.remove(o.body); o.body = null; } this.cast('held', { o: o.id, k: me.key, h: d.h ? 1 : 0 });
    } else if (t === 'drop') { const o = this.objs.get(d.o); if (o && o.held?.k === me.key) { o.mag = d.mag | 0; o.res = d.res | 0; this.release(o, d); } }
    else if (t === 'load') { const o = this.objs.get(d.o); if (o && o.kind === 'ammo') this.cast('gone', { o: o.id }); }
    else if (t === 'oi') { const o = this.objs.get(d.o); if (o?.body) { o.body.wakeUp(); o.body.velocity.x += clamp(d.i[0] / o.d.mass, -7, 7); o.body.velocity.y += clamp(d.i[1] / o.d.mass, -4, 7) + 0.6; o.body.velocity.z += clamp(d.i[2] / o.d.mass, -7, 7); o.body.angularVelocity.set(rand(-6, 6), rand(-6, 6), rand(-6, 6)); } }
    else if (t === 'gate') this.gate(me, d);
    else if (t === 'zg') { const z = this.zoms[d.z]; if (z?.alive && me.alive && !z.heldP) { z.heldP = { pid, h: d.h, t: 3.2 }; z.grab = 0; this.cast('zh', { z: z.id, pid, h: d.h }); } }
    else if (t === 'zr') { const z = this.zoms[d.z]; if (z?.heldP) { z.heldP = null; z.stun = 0.9; z.kx = clamp(d.v[0], -8, 8); z.kz = clamp(d.v[1], -8, 8); this.cast('zh', { z: z.id, pid: 0, h: 0 }); } }
    else if (t === 'loose') { for (const z of this.zoms) if (z.alive && z.grab === pid) { z.grab = 0; z.stun = 1.1; const dx = z.x - me.x, dz = z.pz - me.pz, l = Math.hypot(dx, dz) || 1; z.kx = dx / l * 4; z.kz = dz / l * 4; } }
  }
  gate(who, d) {
    const g = this.world.gates[d.g]; if (!g) return; let fx = d.op;
    const spawnPlank = v => { const id = this.nextObj++; this.cast('new', { id, kind: 'plank', p: [r3(g.x + v[0] * 0.3), 1.1, r3(g.z + v[1] * 0.3)], q: g.ax ? [0.5, 0.5, 0.5, 0.5] : [0, 0, 0.7071, 0.7071], v: [v[0] * 2.2, 1.5, v[1] * 2.2] }); return this.objs.get(id); };
    const side = [g.ax ? Math.sign(who.x - g.x) || 1 : 0, g.ax ? 0 : Math.sign((who.pz) - g.z) || 1];
    const topPlank = () => { for (let q = 3; q >= 0; q--) if (g.planks >> q & 1) return q; return -1; };
    if (d.op === 'pry') {
      const q = topPlank(); if (q < 0) return; g.planks &= ~(1 << q); const o = spawnPlank(side);
      if (d.h !== undefined && !this.heldBy(who.key, d.h)) { this.phys.remove(o.body); o.body = null; this.cast('held', { o: o.id, k: who.key, h: d.h ? 1 : 0 }); }
    } else if (d.op === 'door') { if (!g.door || plankCount(g) > 0) return; g.dir = g.ax ? (who.x > g.x ? 1 : -1) : (who.pz > g.z ? 1 : -1); g.door = g.door === 1 ? 2 : 1; }
    else if (d.op === 'put') { const o = this.heldBy(who.key, d.h); if (!o || o.kind !== 'plank') return; let q = 0; while (q < 4 && g.planks >> q & 1) q++; if (q > 3) return; g.planks |= 1 << q; this.cast('gone', { o: o.id }); }
    else if (d.op === 'dmg') {
      const n = clamp(+d.n || 0, 0, 200);
      if (g.planks && d.q !== -1) { g.ph = (g.ph || 0) + n; fx = 'knock'; if (g.ph >= 45) { g.ph = 0; const q = d.q >= 0 && g.planks >> d.q & 1 ? d.q : topPlank(); g.planks &= ~(1 << q); spawnPlank([-side[0], -side[1]]); fx = 'break'; } }
      else if (g.door === 1) { g.hp -= n; fx = 'knock'; if (g.hp <= 0) { g.door = 0; fx = 'break'; for (let i = 0; i < 2; i++) spawnPlank([-side[0], -side[1]]); } }
      else return;
    } else return;
    this.cast('gate', { a: [g.id, g.door, g.dir, g.planks, Math.round(g.hp)], fx });
  }
  hurt(d) {
    const c = this.who(d.k); if (!c || !Array.isArray(d.m) || d.m.length > 6 || !d.m.every(m => Array.isArray(m) && m.length === 9 && m.every(Number.isFinite))) return;
    const imp = Array.isArray(d.i) && d.i.every(Number.isFinite) ? d.i.map(v => clamp(v, -60, 60)) : [0, 0, 0], part = clamp(d.pt | 0, 0, 5); let dmg = clamp(+d.d || 0, 0, 400);
    if (c.alive) {
      if (c.z) {
        if (part === 0) { c.headHurt += dmg; if (c.headHurt > 34 && !c.ch.marks.some(m => m[1] === MK.SKULL)) { const m = d.m[0]; d.m.push([0, MK.SKULL, m[2], m[3], m[4], r3(rand(0.15, 0.21)), 0, 0, 0]); } }
        c.aware = 14; const l = Math.hypot(imp[0], imp[2]); if (dmg > 14) { c.stun = Math.max(c.stun, 0.28 + dmg * 0.004); c.kx = imp[0] / (l || 1) * Math.min(4, l * 0.12); c.kz = imp[2] / (l || 1) * Math.min(4, l * 0.12); c.grab = 0; }
      }
      c.hp -= dmg;
    }
    this.cast('mk', { k: d.k, m: d.m, hp: Math.round(c.hp), i: imp.map(r2), pt: part, fx: d.fx });
    if (c.alive && c.hp <= 0) { this.dropAll(c.key); if (c.z && c.heldP) c.heldP = null; this.cast('die', { k: d.k, i: imp.map(r2), pt: part }); }
  }

  // Everywhere: things that have happened.
  onCast(t, d) {
    const g = this.gfx;
    if (t === 'shot') { if (d.o !== this.me?.key || this.me?.auto) this.fireFx(d, this.host && d.o[0] === 'z'); }
    else if (t === 'mk') {
      const c = this.who(d.k); if (!c) return; c.hp = d.hp; const m0 = d.m[0], w = m0 ? c.ch.world(m0[0], m0.slice(2, 5)) : c.ch.c.clone();
      for (const m of d.m) c.ch.mark(m);
      const n = V(...d.i).normalize(), hard = Math.hypot(...d.i);
      if (d.fx !== 'dull') { g.spray('blood', w.x, w.y, w.z, [n.x, n.y, n.z], d.fx === 'rip' ? 16 : 11); if (Math.random() < 0.75) { const a = rand(-0.5, 0.5), dx = n.x + a, dz = n.z - a, l = Math.hypot(dx, dz, 0.2) || 1, h = this.world.ray(w.x, w.y, w.z, dx / l, -0.2 / l, dz / l, 2.8); if (h) g.decal(1, w.x + dx / l * h.t, w.y - 0.2 / l * h.t, w.z + dz / l * h.t, h.n, rand(0.35, 0.95)); } if (Math.random() < 0.6) g.decal(1, w.x + rand(-0.4, 0.4), 0, w.z + rand(-0.4, 0.4), [0, 1, 0], rand(0.3, 0.8)); }
      play(d.fx === 'rip' ? 'rip' : 'flesh', w.x, w.z); if (!c.alive) this.phys.push(c.ch, d.pt, d.i.map(v => v * 0.5)); else if (hard > 4) { c.flinch = 0.22; }
    } else if (t === 'die') this.kill(this.who(d.k), d.i, d.pt);
    else if (t === 'held') { const o = this.objs.get(d.o); if (!o) return; o.held = { k: d.k, h: d.h }; const c = this.who(d.k); if (c) { c.arms[d.h].reach = 0.12; play('grab', c.x, c.pz); } }
    else if (t === 'free') { const o = this.objs.get(d.o); if (!o) return; o.held = null; o.mag = d.mag; o.res = d.res; if (!this.host) { o.tp.fromArray(d.p); } }
    else if (t === 'gone') { const o = this.objs.get(d.o); if (o) this.delObj(o); }
    else if (t === 'new') this.addObj(d.id, d.kind, d.p, d.q, d.v);
    else if (t === 'gate') {
      const q = this.world.gates[d.a[0]]; [, q.door, q.dir, q.planks, q.hp] = d.a;
      for (const o of this.objs.values()) if (o.body && Math.abs(o.pos.x - q.x) < 2 && Math.abs(o.pos.z - q.z) < 2) o.body.wakeUp();
      play({ door: 'door', put: 'wood', knock: 'wood', break: 'crack', pry: 'crack' }[d.fx] || 'wood', q.x, q.z); if (d.fx !== 'door') g.spray('wood', q.x, 1.2, q.z, [0, 0.2, 0], d.fx === 'break' ? 16 : 6);
    } else if (t === 'zh') { const z = this.zoms[d.z]; if (!z) return; for (const p of this.players.values()) p.zh = p.zh.map(q => (q === z.id ? null : q)); const p = this.players.get(d.pid); if (p) p.zh[d.h ? 1 : 0] = z.id; }
    else if (t === 'join') { const p = this.addPlayer(d.pid, d.look); Object.assign(p, { x: d.x, pz: d.z, tx: d.x, tz: d.z, alive: !!d.alive }); p.ch.marks = d.marks; p.ch.sync(); if (!d.alive) p.ch.mesh.visible = false; this.ui(); }
    else if (t === 'leave') { this.removePlayer(d.pid); this.ui(); }
    else if (t === 'round') {
      const ps = [...this.players.values()].map(p => [p.pid, p.look, p.ghost]), mine = this.me.pid; this.build(d.seed); this.players.clear();
      for (const [pid, look, ghost] of ps) this.addPlayer(pid, look).ghost = ghost; this.me = this.players.get(mine); this.spec = null; this.deadT = 0; $('win').hidden = true; $('fade').classList.remove('on');
    } else if (t === 'win') { $('win').hidden = false; $('winText').textContent = d.pid === this.me.pid ? 'You win' : 'Last one standing wins'; setTimeout(() => $('fade').classList.add('on'), 4200); }
    else if (t === 'lost') $('fade').classList.add('on');
    else if (t === 'clear') this.toast('Every zombie is dead. Last player standing wins.');
  }
  kill(c, imp, part) {
    if (!c || !c.alive) return; c.alive = false; c.hp = 0; c.zh = [null, null];
    for (const p of this.players.values()) p.zh = p.zh.map(q => (c.z && q === c.id ? null : q));
    this.phys.ragdoll(c.ch, [c.vx || 0, 0, c.vz || 0], imp || [0, 0, 0], part || 1); this.gfx.decal(1, c.x, 0, c.pz, [0, 1, 0], rand(1, 1.5)); play('thud', c.x, c.pz);
    if (c === this.me) { this.deadT = 0.01; this.spec = null; }
  }

  // ---- per-frame
  tick(dt) {
    dt = Math.min(dt, 0.05); this.time += dt;
    if (!this.playing) return this.menuTick(dt);
    readInput(); const me = this.me;
    if (this.host) this.hostTick(dt);
    for (const p of this.players.values()) if (p !== me) this.remote(p, dt);
    for (const z of this.zoms) this.zombie(z, dt);
    if (me.alive) this.local(me, dt); else this.spectate(dt);
    this.stepBullets(dt); this.phys.step(dt); this.objects(dt); this.sync(dt); this.draw(dt); this.hud();
    input.lookX = input.lookY = 0; input.drop = [false, false]; input.cam = false; input.next = 0;
  }
  menuTick(dt) {
    readInput(); input.lookX = input.lookY = 0; const me = this.me; this.spin += dt; me.phase = 0; me.move = 0;
    const s = Math.sin(this.spin * 0.7); me.arms[0].p = -1.1 + s * 0.12; me.arms[1].p = -0.35 + Math.sin(this.spin * 1.3) * 0.35; me.arms[0].y = 0.15; me.arms[1].y = -0.35;
    me.ch.pose({ x: me.x, z: me.pz, yaw: me.yaw + Math.PI + 0.22 + (this.turn || 0), arms: me.arms, phase: 0, move: 0, look: 0.03 * s }); me.ch.u.uHide.value = 0;
    this.phys.step(dt); this.objects(dt);
    const c = this.gfx.cam, w = innerWidth, h = innerHeight, tall = w < h * 1.05; c.fov = tall ? 64 : 46; c.position.set(me.x, 1.35, me.pz + (tall ? 4.1 : 3.7)); c.lookAt(me.x, tall ? 0.95 : 1.12, me.pz);
    c.setViewOffset(w, h, tall ? 0 : w * 0.2, tall ? h * 0.15 : 0, w, h); c.updateProjectionMatrix();
    U.uDP.value[3].set(me.x - 1.4, 2.4, me.pz + 2.2, 5); this.gfx.flashes[3] = { t: 1, life: 1, c: [0.75, 0.68, 0.58] }; this.draw(dt);
  }

  local(me, dt) {
    const W_ = this.world, grabbed = this.zoms.filter(z => z.alive && z.st === 3 && Math.hypot(z.x - me.x, z.pz - me.pz) < 1.15);
    if (input.cam) this.first = !this.first;
    me.yaw = wrapAngle(me.yaw - input.lookX - input.turn * Math.abs(input.turn) ** 0.4 * 2.5 * dt); me.pitch = clamp(me.pitch - input.lookY, -1.25, 1.2);
    const f = fwd(me.yaw), sp = input.move > 0 ? (input.move > 0.92 ? 4.3 : 3.7 * input.move) : 2.4 * input.move, k = (grabbed.length ? 0.3 : 1) * (me.zh.some(z => z !== null) ? 0.6 : 1);
    const wx = (f.x * sp - f.z * input.strafe * 3) * k, wz = (f.z * sp + f.x * input.strafe * 3) * k, a = Math.min(1, dt * 10);
    me.vx += (wx - me.vx) * a; me.vz += (wz - me.vz) * a; me.x += me.vx * dt; me.pz += me.vz * dt;
    const push = (x, z, r) => { const dx = me.x - x, dz = me.pz - z, d = Math.hypot(dx, dz); if (d < r && d > 0.001) { const q = (r - d) * 0.5 / d; me.x += dx * q; me.pz += dz * q; } };
    for (const z of this.zoms) if (z.alive && z.heldP?.pid !== me.pid && !me.zh.includes(z.id)) push(z.x, z.pz, 0.58);
    for (const p of this.players.values()) if (p !== me && p.alive) push(p.x, p.pz, 0.6);
    for (const o of this.objs.values()) if (!o.held && o.d.mass > 12 && o.pos.y < 1.2) push(o.pos.x, o.pos.z, 0.66);
    const c = { x: me.x, z: me.pz }; W_.collide(c, 0.31); me.x = c.x; me.pz = c.z;
    const v = Math.hypot(me.vx, me.vz); this.gait(me, v, dt, true);
    if (grabbed.length) { me.struggle += dt * (Math.abs(input.move) + Math.abs(input.strafe) + Math.min(2, (Math.abs(input.lookX) + Math.abs(input.turn * dt)) * 12)); if (me.struggle > 1.9) { me.struggle = 0; this.act('loose', {}); } } else me.struggle = Math.max(0, me.struggle - dt);

    // camera and what it points at
    this.camera(me, dt); const cam = this.gfx.cam, o = cam.position, d = fwd(me.yaw, me.pitch), skip = this.first ? 0.2 : 2.4;
    const s = o.clone().addScaledVector(d, skip), wh = W_.ray(s.x, s.y, s.z, d.x, d.y, d.z, 60); let t = wh ? wh.t : 60;
    for (const e of [...this.zoms, ...this.players.values()]) if (e !== me && e.alive) { const h = e.ch.ray(s, d, t); if (h) t = h.t; }
    const aim = s.clone().addScaledVector(d, Math.max(t, 1.6));

    for (let i = 0; i < 2; i++) this.arm(me, i, aim, dt);
    this.pose(me);
    for (let i = 0; i < 2; i++) this.hand(me, i, dt);
    ear.x = me.x; ear.z = me.pz; ear.yaw = me.yaw;
  }
  gait(p, v, dt, mine) { p.move += (clamp(v / 3.4, 0, 1.1) - p.move) * Math.min(1, dt * 9); const a = Math.sin(p.phase); p.phase += dt * (3.5 + v * 2.1) * (v > 0.15 ? 1 : 0); if (Math.sign(a) !== Math.sign(Math.sin(p.phase)) && v > 0.6) play('step', p.x, p.pz, mine ? 0.7 : 1); p.lean = p.move * 0.1; }
  pose(p) { p.flinch = Math.max(0, (p.flinch || 0) - 0.016); p.ch.pose({ x: p.x, z: p.pz, yaw: p.yaw, scale: p.scale, phase: p.phase, move: p.move, lean: p.lean - (p.flinch || 0), look: (p.pitch || 0) * 0.7, arms: p.arms, tilt: p.tilt }); }

  arm(me, i, aim, dt) {
    const a = me.arms[i], held = this.heldBy(me.key, i), st = input.arm[i], gun = held && GUNS[held.kind], weapon = held && (gun || MELEE[held.kind]);
    a.cool = Math.max(0, a.cool - dt); a.reach = Math.max(0, a.reach - dt);
    const S = V(a.side * SH_X, SH_Y, 0).applyAxisAngle(V(0, 1, 0), me.yaw).add(V(me.x, 0, me.pz)), d = aim.clone().sub(S), x = d.x * Math.cos(me.yaw) - d.z * Math.sin(me.yaw), z = d.x * Math.sin(me.yaw) + d.z * Math.cos(me.yaw);
    const ay = clamp(Math.atan2(-x, -z), -1.1, 1.1), ap = Math.atan2(d.y, Math.hypot(x, z)); let ty, tp, k = held ? 260 / (1 + held.d.mass * 0.07) : 260;
    if (st) { ty = ay - st.x * 0.95; tp = ap + st.y * 1.05; }
    else if (weapon || a.reach > 0 || a.sw || me.zh[i] !== null) { ty = ay; tp = ap; if (weapon && !gun && !a.sw) { ty = ay * 0.5 - a.side * 0.1; tp = ap * 0.6 - 0.35; } }
    else if (held) { ty = ay * 0.5; tp = -0.25; }
    else { ty = -a.side * 0.12; tp = -1.28 + Math.sin(me.phase + (i ? 0 : Math.PI)) * 0.55 * me.move; }
    a.ty = ty; a.tp = tp; let ext = a.reach > 0 ? 0.25 : 0;
    if (a.sw) {
      const w = a.sw; w.t += dt; const q = w.t / w.T;
      if (w.fist) { ext = q < 0.2 ? -0.15 : q < 0.6 ? 0.75 : 0; k = 500; }
      else if (q < 0.4) { tp += 1.0; ty -= a.side * 0.35; k = 420; } else if (q < 0.8) { tp -= 0.95; ty += a.side * 0.3; k = 1100; if (!w.s) { w.s = 1; play('swing', me.x, me.pz); } } else k = 160;
      if (q >= 1) a.sw = null;
    }
    tp = clamp(tp, -1.5, 1.5); ty = clamp(ty, -1.9, 1.9); const c = 2 * Math.sqrt(k) * 0.82, n = 3;
    for (let j = 0; j < n; j++) { const h = dt / n; a.vy += (k * (ty - a.y) - c * a.vy) * h; a.vp += (k * (tp - a.p) - c * a.vp) * h; a.y += a.vy * h; a.p += a.vp * h; }
    a.ext += (ext - a.ext) * Math.min(1, dt * 26);
  }
  handPos(p, i, v = V(0, 0, HAND_Z)) { return v.applyMatrix4(p.ch.mats[2 + i]); }
  armDir(p, i) { const e = p.ch.mats[2 + i].elements; return V(-e[8], -e[9], -e[10]).normalize(); }

  // What an empty hand would take hold of right now.
  reach(me, i) {
    const a = me.arms[i], d = fwd(me.yaw + a.ty, a.tp), S = V(me.x, 1.1, me.pz), at = fwd(me.yaw + (input.arm[i] ? a.ty : 0), input.arm[i] ? a.tp : me.pitch); let best = null;
    const see = (x, y, z, l) => { const q = V(x, y, z).sub(S), n = q.length() || 1; q.divideScalar(n); const h = this.world.ray(S.x, S.y, S.z, q.x, q.y, q.z, n - 0.4); return !h || h.gate === l; };
    const offer = (kind, ref, x, y, z, max, wide, bias) => { const q = V(x, y, z).sub(S), l = q.length(), flat = Math.hypot(q.x, q.z); if (flat > max) return; const g = Math.acos(clamp(q.dot(at) / (l || 1), -1, 1)), h = Math.abs(wrapAngle(Math.atan2(-q.x, -q.z) - me.yaw)); if (h > wide && flat > 0.55) return; const s = flat + g * 0.9 + bias; if ((!best || s < best.s) && see(x, y, z, kind === 'gate' ? ref : undefined)) best = { s, kind, ref }; };
    for (const o of this.objs.values()) if (!o.held) offer('obj', o, o.pos.x, o.pos.y, o.pos.z, 1.95, 1.15, (o.d.weapon ? -0.35 : 0) + (o.d.mass > 12 ? 0.5 : 0));
    for (const g of this.world.gates) if (Math.abs(g.x - me.x) < 2 && Math.abs(g.z - me.pz) < 2 && (g.planks || g.door)) offer('gate', g, g.x, 1.2, g.z, 1.8, 0.95, 0.1);
    for (const z of this.zoms) if (z.alive && !z.heldP && !me.zh.includes(z.id)) offer('zom', z, z.x, 1.1, z.pz, 1.25, 0.7, -0.5);
    return best;
  }
  hand(me, i, dt) {
    const a = me.arms[i], use = input.use[i], edge = use && !a.was; a.was = use; if (!use) a.lock = false;
    const o = this.heldBy(me.key, i), zid = me.zh[i]; a.hover = null;
    if (input.drop[i]) { if (o) this.toss(me, i, o, 1.5); else if (zid !== null) this.act('zr', { z: zid, v: this.shove(me, 4) }); return; }
    if (zid !== null) { if (edge) this.act('zr', { z: zid, v: this.shove(me, 7) }); }
    else if (o && GUNS[o.kind]) this.gun(me, i, o, use && !a.lock, edge, dt);
    else if (o && MELEE[o.kind]) {
      if (o.kind === 'plank') { const g = this.nearGate(me); if (g && plankCount(g) < 4 && g.door !== 2) { a.hover = { kind: 'gate', ref: g }; if (edge) { a.lock = true; a.reach = 0.2; this.act('gate', { g: g.id, op: 'put', h: i }); return; } } }
      if (use && !a.lock && !a.sw && a.cool <= 0) { a.sw = { t: 0, T: MELEE[o.kind].time }; a.cool = MELEE[o.kind].time * 1.15; a.hit.clear(); a.wall = false; }
    } else if (o) { if (edge) this.toss(me, i, o, 9); }
    else {
      const h = a.hover = this.reach(me, i);
      if (edge && h) {
        a.reach = 0.25; a.lock = true;
        if (h.kind === 'obj') this.act('take', { o: h.ref.id, h: i }); else if (h.kind === 'zom') this.act('zg', { z: h.ref.id, h: i }); else this.act('gate', { g: h.ref.id, op: h.ref.planks ? 'pry' : 'door', h: i });
      } else if (use && !a.lock && !a.sw && a.cool <= 0) { a.sw = { t: 0, T: FIST.time, fist: true }; a.cool = 0.36; a.hit.clear(); a.wall = false; play('swing', me.x, me.pz, 0.6); }
    }
    this.strike(me, i, o && MELEE[o.kind] ? MELEE[o.kind] : o ? null : FIST, o, dt);
    // a box of rounds in one hand feeds the gun in the other
    if (o && o.kind === 'ammo') { const g = this.heldBy(me.key, 1 - i); if (g && GUNS[g.kind] && !a.loading) { a.loading = true; g.res += GUNS[g.kind].mag * 2; play('reload', me.x, me.pz); this.act('load', { o: o.id }); } } else a.loading = false;
  }
  shove(me, s) { const f = fwd(me.yaw); return [r2(f.x * s), r2(f.z * s)]; }
  nearGate(me) { const f = fwd(me.yaw); let b = null, bd = 1.7; for (const g of this.world.gates) { const dx = g.x - me.x, dz = g.z - me.pz, d = Math.hypot(dx, dz); if (d < bd && (dx * f.x + dz * f.z) / (d || 1) > 0.5) { bd = d; b = g; } } return b; }
  toss(me, i, o, speed) {
    const p = this.handPos(me, i), d = speed > 4 ? fwd(me.yaw, me.pitch + 0.12) : fwd(me.yaw), k = speed > 4 ? speed * Math.min(1.25, 3.4 / Math.sqrt(o.d.mass + 1.5)) + 1.5 : speed;
    const h = this.world.ray(me.x, 1.1, me.pz, ...V(p.x - me.x, p.y - 1.1, p.z - me.pz).normalize().toArray(), 0.9); if (h || o.d.rad > 0.35) { p.set(me.x + d.x * 0.35, clamp(p.y, 0.5, 1.5), me.pz + d.z * 0.35); }
    this.act('drop', { o: o.id, p: [r3(p.x), r3(p.y), r3(p.z)], v: [r2(d.x * k + me.vx), r2(d.y * k + 0.8), r2(d.z * k + me.vz)], mag: o.mag, res: o.res }); play('swing', me.x, me.pz, 0.6);
  }

  // ---- guns
  gun(me, i, o, use, edge, dt) {
    const a = me.arms[i], G = GUNS[o.kind];
    if (a.rel > 0) { a.rel -= dt; a.vp -= dt * 40; if (a.rel <= 0) { const n = Math.min(G.mag - o.mag, o.res); o.mag += n; o.res -= n; } return; }
    if (o.mag <= 0 && o.res > 0) { a.rel = 1.25; play('reload', me.x, me.pz); return; }
    if (!use || a.cool > 0) return; if (o.mag <= 0) { if (edge) play('click', me.x, me.pz); return; }
    o.mag--; a.cool = G.rate; const d = this.armDir(me, i), s = this.handPos(me, i, V(0, DEF[o.kind].muzzle[1] - DEF[o.kind].grip[1], -0.02));
    const shot = { o: me.key, k: o.kind, p: s.toArray().map(r3), d: d.toArray().map(r3), s: (Math.random() * 1e9) | 0, h: i };
    this.fireFx(shot, true); this.act('shot', shot); a.vp += G.kick * 26; a.vy += rand(-1, 1) * G.kick * 9; me.pitch = clamp(me.pitch + G.kick * 0.05, -1.25, 1.2);
  }
  fireFx(s, auth) {
    const G = GUNS[s.k]; if (!G) return; const R = rng(s.s), d = V(...s.d), n = G.pellets || 1, side = V(0, 1, 0).cross(d).normalize(), up = d.clone().cross(side), m = DEF[s.k].muzzle, tip = V(...s.p).addScaledVector(d, -HAND_Z - m[2]);
    for (let i = 0; i < n; i++) { const r = Math.sqrt(R()) * G.spread * (auth && s.o[0] === 'z' ? 3 : 1), q = R() * 6.283; this.bullets.push({ p: V(...s.p), d: d.clone().addScaledVector(side, Math.cos(q) * r).addScaledVector(up, Math.sin(q) * r).normalize(), v: G.v, E: 0.0005 * G.m * G.v * G.v, E0: 0.0005 * G.m * G.v * G.v, G, auth, o: s.o, life: 0, last: null, R, vis: 0 }); }
    this.gfx.flash(tip.x, tip.y, tip.z, [2.2, 1.6, 0.8], 7, 0.07); this.gfx.spray('spark', tip.x, tip.y, tip.z, [d.x, d.y, d.z], 4); play(s.k, tip.x, tip.z);
  }
  stepBullets(dt) {
    const m = this.gfx.tm, mat = new T.Matrix4(), q = new T.Quaternion(), z1 = V(0, 0, 1); m.count = 0;
    this.bullets = this.bullets.filter(b => { const from = b.p.clone(), ok = this.bullet(b, dt); const l = Math.min(from.distanceTo(b.p), 2.6); if (l > 0.05 && m.count < 90) { m.setMatrixAt(m.count++, mat.compose(b.p.clone().addScaledVector(b.d, -l / 2), q.setFromUnitVectors(z1, b.d), V(0.014, 0.014, l))); } return ok; }); m.instanceMatrix.needsUpdate = true;
  }
  // Moves one bullet. Energy left over after each surface decides whether it carries on.
  bullet(b, dt) {
    const g = this.gfx; let left = b.v * dt; b.life += dt;
    const lose = (res, th) => { b.E -= res * th * (600 / b.v) ** 0.8; if (b.E < 25) return true; b.v = Math.sqrt(2000 * b.E / b.G.m); return false; };
    for (let it = 0; it < 12 && left > 0.001; it++) {
      const w = this.world.ray(b.p.x, b.p.y, b.p.z, b.d.x, b.d.y, b.d.z, left); let t = w ? w.t : left, c = null, ch = null, ob = null;
      for (const e of [...this.zoms, ...this.players.values()]) if (e.key !== b.o && e !== b.last && e.ch.mesh.visible) { const h = e.ch.ray(b.p, b.d, t); if (h) { t = h.t; c = e; ch = h; } }
      for (const o of this.objs.values()) if (!o.held && o !== b.last) { const dx = o.pos.x - b.p.x, dy = o.pos.y - b.p.y, dz = o.pos.z - b.p.z, k = dx * b.d.x + dy * b.d.y + dz * b.d.z; if (k < 0 || k > t || dx * dx + dy * dy + dz * dz - k * k > o.d.rad * o.d.rad) continue; const h = this.rayObj(o, b, t); if (h) { t = h.t; ob = o; ob.th = h.th; ob.n_ = h.n; c = null; } }
      b.p.addScaledVector(b.d, t); left -= t; const P = b.p;
      if (c) {
        const th = Math.max(0.05, ch.t1 - ch.t), pow = Math.sqrt(b.E / b.E0); b.last = c;
        if (b.auth) {
          const L = v => v.map(r3), hr = b.G.hole * (0.8 + 0.4 * b.R()), dmg = b.G.dmg * pow * (ch.part === 0 ? 2.3 : ch.part === 1 ? 1 : 0.6) * (c.z && b.o[0] === 'z' ? 0.2 : 1), mk = c.z ? [[ch.part, MK.BULLET, ...L(ch.lp), r3(hr * 0.8), 0, 0, 0]] : [[ch.part, MK.HOLE, ...L(ch.lp), r3(hr), ...L(ch.ld)]];
          const loss = 1500 * th * (600 / b.v) ** 0.8; if (c.z && b.E > loss) mk.push([ch.part, MK.BULLET, ...L(ch.lp1), r3(hr * 1.1), 0, 0, 0]); if (b.R() < 0.5) mk.push([ch.part, MK.BLOOD, ...L(ch.lp), r3(0.08 + b.R() * 0.08), 0, 0, 0]);
          const f = 0.0018 * b.G.m * b.v * 3; this.act('hit', { k: c.key, m: mk, d: dmg, i: [r2(b.d.x * f), r2(b.d.y * f), r2(b.d.z * f)], pt: ch.part });
        }
        if (lose(1500, th)) return false; continue;
      }
      if (ob) {
        b.last = ob; const metal = ob.d.mat === M.METAL; g.spray(metal ? 'spark' : ob.d.mat === M.WOOD ? 'wood' : 'dust', P.x, P.y, P.z, ob.n_, metal ? 8 : 6); play(metal ? 'metal' : 'wood', P.x, P.z, 0.7);
        if (b.auth) { const f = 0.0018 * b.G.m * b.v * 6; this.act('oi', { o: ob.id, i: [r2(b.d.x * f), r2(b.d.y * f), r2(b.d.z * f)] }); } if (metal && this.bounce(b, ob.n_)) continue; if (lose(RESIST[ob.d.mat] * (metal ? 0.1 : 0.35), ob.th)) return false; continue;
      }
      if (!w) break;
      const metal = w.mat === M.METAL, soft = w.mat === M.GRASS || w.mat === M.LEAF; g.spray(metal ? 'spark' : w.mat === M.WOOD ? 'wood' : 'dust', P.x, P.y, P.z, w.n, metal ? 10 : 6); play(metal ? 'metal' : w.mat === M.WOOD ? 'wood' : 'wall', P.x, P.z, 0.8);
      if (!soft && !w.gate) g.decal(0, P.x, P.y, P.z, w.n, b.G.hole * rand(2.2, 3)); if (w.gate && b.auth) this.act('gate', { g: w.gate.id, op: 'dmg', q: w.plank, n: b.G.dmg * 0.3 });
      if (metal && this.bounce(b, w.n)) continue;
      if (lose(RESIST[w.mat], w.th)) return false;
      b.p.addScaledVector(b.d, w.th + 0.004); left -= w.th; b.last = null; if (!soft && !w.gate) g.decal(0, b.p.x, b.p.y, b.p.z, [b.d.x, b.d.y, b.d.z].map((v, i) => (Math.abs(w.n[i]) ? Math.sign(v) : 0)), b.G.hole * rand(2.6, 3.6)); g.spray('dust', b.p.x, b.p.y, b.p.z, [b.d.x, b.d.y, b.d.z], 5);
    }
    return b.life < 0.8 && b.p.x > -20 && b.p.x < W + 20 && b.p.z > -20 && b.p.z < D + 20 && b.p.y < 30;
  }
  // Metal struck at a shallow angle occasionally throws the bullet back out.
  bounce(b, n) {
    const k = b.d.x * n[0] + b.d.y * n[1] + b.d.z * n[2]; if (Math.abs(k) > 0.6 || b.R() > 0.3) return false;
    b.d.set(b.d.x - 2 * k * n[0] + (b.R() - 0.5) * 0.12, b.d.y - 2 * k * n[1] + (b.R() - 0.5) * 0.12, b.d.z - 2 * k * n[2] + (b.R() - 0.5) * 0.12).normalize(); b.p.addScaledVector(b.d, 0.01); b.E *= 0.45; b.v *= 0.67; b.last = null; play('ping', b.p.x, b.p.z); return true;
  }
  rayObj(o, b, max) {
    const iq = o.quat.clone().invert(), p = b.p.clone().sub(o.pos).applyQuaternion(iq), d = b.d.clone().applyQuaternion(iq), h = o.d.half; let t0 = 0, t1 = max + 5, ax = 1, sg = 1;
    for (let i = 0; i < 3; i++) { const a = p.getComponent(i), v = d.getComponent(i); if (Math.abs(v) < 1e-9) { if (Math.abs(a) > h[i]) return null; continue; } let u = (-h[i] - a) / v, w = (h[i] - a) / v, s = -1; if (u > w) { [u, w] = [w, u]; s = 1; } if (u > t0) { t0 = u; ax = i; sg = s; } t1 = Math.min(t1, w); if (t0 > t1) return null; }
    return t0 < max ? { t: t0, th: t1 - t0, n: V(ax === 0 ? sg : 0, ax === 1 ? sg : 0, ax === 2 ? sg : 0).applyQuaternion(o.quat).toArray() } : null;
  }

  // ---- axes, bats and fists: whatever the moving hand actually passes through gets hit
  strike(me, i, w, o, dt) {
    const a = me.arms[i]; if (!w) { a.tipP = null; return; }
    const reach = o ? V(0, w.tip, HAND_Z - 0.12) : V(0, 0, HAND_Z - 0.06), tip = this.handPos(me, i, reach), mid = o ? this.handPos(me, i, V(0, w.tip * 0.55, HAND_Z - 0.04)) : null, old = a.tipP; a.tipP = tip.clone(); if (!old || dt <= 0) return;
    const vel = tip.clone().sub(old).divideScalar(dt).sub(V(me.vx, 0, me.vz)), sp = vel.length(), active = a.sw && a.sw.t / a.sw.T > (o ? 0.36 : 0.15) && a.sw.t / a.sw.T < 0.9; if (sp > 60 || (!active && sp < (o ? 5.5 : 4.5))) return;
    const force = active ? 1 : clamp(sp / 11, 0.3, 1), dir = active ? fwd(me.yaw, -0.15) : vel.clone().normalize();
    for (const e of [...this.zoms, ...this.players.values()]) {
      if (e === me || !e.ch.mesh.visible || (a.hit.get(e) || 0) > this.time || Math.abs(e.x - me.x) > 3 && e.alive) continue;
      let h = null; for (const s of [tip, old.clone().lerp(tip, 0.5), mid]) if (s) { const n = e.ch.near(s); if (n && n.d < (o ? 0.24 : 0.26) && (!h || n.d < h.d)) h = n; } if (!h) continue;
      a.hit.set(e, this.time + 0.45); const e4 = e.ch.inv[h.part].elements, tl = (v => { const q = V(e4[0] * v.x + e4[4] * v.y + e4[8] * v.z, e4[1] * v.x + e4[5] * v.y + e4[9] * v.z, e4[2] * v.x + e4[6] * v.y + e4[10] * v.z).normalize(); return q.toArray().map(r3); })(vel.clone().add(V(rand(-2, 2), 0, rand(-2, 2)))), L = h.lp.map(r3), axe = w.kind === 3;
      const m = [[h.part, w.kind, ...L, r3(w.r * rand(0.85, 1.2)), ...tl]]; if (axe && !e.z) m.unshift([h.part, MK.BITE, ...L, r3(rand(0.06, 0.09)), 0, 0, 0]); if (axe || Math.random() < (o ? 0.5 : 0.2)) m.push([h.part, MK.BLOOD, ...L, r3(rand(0.09, 0.17)), 0, 0, 0]);
      const f = (o ? 20 : 8) * force; this.act('hit', { k: e.key, m, d: w.dmg * force * (h.part === 0 ? 1.9 : 1), i: [r2(dir.x * f), r2(dir.y * f + 2), r2(dir.z * f)], pt: h.part, fx: o ? undefined : 'dull' }); a.vp *= 0.5;
    }
    if (a.wall || !active) return;
    const S = V(me.x, 1.15, me.pz), q = tip.clone().sub(S), l = q.length(); q.divideScalar(l); const h = this.world.ray(S.x, S.y, S.z, q.x, q.y, q.z, l + 0.12);
    if (h && !h.floor) {
      a.wall = true; const P = S.addScaledVector(q, h.t); if (h.gate) this.act('gate', { g: h.gate.id, op: 'dmg', q: h.plank, n: w.gate });
      if (w.metal && h.mat === M.METAL) { this.gfx.spray('spark', P.x, P.y, P.z, h.n, 22); this.gfx.flash(P.x, P.y, P.z, [1.6, 1.1, 0.4], 3.5, 0.1); play('metal', P.x, P.z); if (w.kind === 3) this.gfx.decal(2, P.x, P.y, P.z, h.n, 0.3); }
      else { this.gfx.spray(h.mat === M.WOOD ? 'wood' : 'dust', P.x, P.y, P.z, h.n, 8); play(h.mat === M.WOOD ? 'wood' : 'thud', P.x, P.z); if (w.kind === 3 && !h.gate) this.gfx.decal(2, P.x, P.y, P.z, h.n, 0.34); } if (o) { a.vp *= -0.4; a.sw.t = Math.max(a.sw.t, a.sw.T * 0.8); }
      return;
    }
    for (const ob of this.objs.values()) if (!ob.held && ob.pos.distanceTo(tip) < ob.d.rad + 0.12 && ob.d.mass > 1.5) { a.wall = true; this.act('oi', { o: ob.id, i: [r2(dir.x * 26), 8, r2(dir.z * 26)] }); const me_ = ob.d.mat === M.METAL; if (me_ && w.metal) this.gfx.spray('spark', tip.x, tip.y, tip.z, [-dir.x, 0.4, -dir.z], 18); play(me_ ? 'metal' : 'wood', tip.x, tip.z); break; }
  }

  // ---- other people
  readPose(p, a) { [p.tx, p.tz, p.tyaw, p.tpitch] = a; p.ta = a.slice(4, 10); p.first_ ??= (p.x = p.tx, p.pz = p.tz, 1); if (Math.hypot(p.tx - p.x, p.tz - p.pz) > 4) { p.x = p.tx; p.pz = p.tz; } }
  remote(p, dt) {
    if (!p.alive) return; if (p.ghost) { p.ghost -= dt; if (p.ghost <= 0) { this.cast('leave', { pid: p.pid }); return; } }
    const k = 1 - Math.exp(-dt * 13), ox = p.x, oz = p.pz; p.x = lerp(p.x, p.tx, k); p.pz = lerp(p.pz, p.tz, k); p.yaw = lerpAngle(p.yaw, p.tyaw, k); p.pitch = lerp(p.pitch, p.tpitch, k); p.vx = (p.x - ox) / dt; p.vz = (p.pz - oz) / dt;
    if (p.ta) for (let i = 0; i < 2; i++) { const a = p.arms[i]; a.y = lerp(a.y, p.ta[i * 3], k * 1.3); a.p = lerp(a.p, p.ta[i * 3 + 1], k * 1.3); a.ext = lerp(a.ext, p.ta[i * 3 + 2], k * 1.3); }
    this.gait(p, Math.hypot(p.vx, p.vz), dt); this.pose(p);
  }
  readSnap(m) {
    for (const a of m.P) { const p = this.players.get(a[0]); if (p && p !== this.me) this.readPose(p, a.slice(1)); }
    for (const [id, x, z, yaw, st] of m.Z) { const q = this.zoms[id]; if (q) { q.tx = x; q.tz = z; q.tyaw = yaw; q.st = st; } }
    for (const [id, x, y, z, a, b, c, d] of m.O) { const o = this.objs.get(id); if (o) { o.tp.set(x, y, z); o.tq.set(a, b, c, d); } }
  }
  sync(dt) {
    this.sendT += dt; if (this.sendT < 1 / 15 || this.net.mode === 'solo') return; this.sendT = 0;
    const pose = p => [r2(p.x), r2(p.pz), r2(p.yaw), r2(p.pitch), ...p.arms.flatMap(a => [r2(a.y), r2(a.p), r2(a.ext)])];
    if (this.net.mode === 'client') { this.net.send({ t: 'p', a: pose(this.me) }); return; }
    this.tick15 = (this.tick15 || 0) + 1; const all = this.tick15 % 45 === 0;
    this.net.send({ t: 's', P: [...this.players.values()].filter(alive).map(p => [p.pid, ...pose(p)]), Z: this.zoms.filter(alive).map(z => [z.id, r2(z.x), r2(z.pz), r2(z.yaw), z.st]), O: [...this.objs.values()].filter(o => o.body && (all || o.body.sleepState !== 2)).map(o => [o.id, ...o.pos.toArray().map(r2), ...o.quat.toArray().map(r2)]) });
  }

  // ---- zombies
  noise(x, z, r) { for (const q of this.zoms) if (q.alive && Math.hypot(q.x - x, q.pz - z) < r * 1.3) q.aware = Math.max(q.aware, 12); }
  hostTick(dt) {
    const live = [...this.players.values()].filter(alive), zl = this.zoms.filter(alive).length;
    this.flowT = (this.flowT || 0) - dt; if (this.flowT <= 0 && live.length) { this.flowT = 0.4; this.world.flow(live.map(p => ({ x: p.x, z: p.pz }))); }
    this.wake = (this.wake || 14) - dt; if (this.wake <= 0) { this.wake = 9; const z = this.zoms.filter(q => q.alive && q.aware <= 0); if (z.length) z[(Math.random() * z.length) | 0].aware = 60; }
    for (const z of this.zoms) if (z.alive) this.think(z, live, dt);
    if (this.over) { this.over -= dt; if (this.over <= 0) { this.over = 0; this.newRound(); } return; }
    if (!live.length) { this.over = 6; setTimeout(() => this.over && this.cast('lost', {}), 4200); }
    else if (!zl && live.length === 1) { this.over = 6; this.cast('win', { pid: live[0].pid }); }
    else if (!zl && !this.cleared) { this.cleared = true; this.cast('clear', {}); }
  }
  think(z, live, dt) {
    const W_ = this.world; z.aware -= dt; z.think -= dt; let t = null, d = 1e9; for (const p of live) { const q = Math.hypot(p.x - z.x, p.pz - z.pz); if (q < d) { d = q; t = p; } }
    const kd = Math.exp(-dt * 5); z.x += z.kx * dt; z.pz += z.kz * dt; z.kx *= kd; z.kz *= kd; let mx = 0, mz = 0, face = z.yaw, sp = 0;
    const done = st => { z.st = st; z.yaw = lerpAngle(z.yaw, face, Math.min(1, dt * 6)); const c = { x: z.x + mx * sp * dt, z: z.pz + mz * sp * dt }; for (const o of this.zoms) if (o !== z && o.alive) { const dx = c.x - o.x, dz = c.z - o.pz, l = Math.hypot(dx, dz); if (l < 0.62 && l > 0.001) { c.x += dx / l * (0.62 - l) * 0.4; c.z += dz / l * (0.62 - l) * 0.4; } } for (const p of live) if (z.heldP?.pid !== p.pid) { const dx = c.x - p.x, dz = c.z - p.pz, l = Math.hypot(dx, dz); if (l < 0.6 && l > 0.001) { c.x += dx / l * (0.6 - l) * 0.6; c.z += dz / l * (0.6 - l) * 0.6; } } W_.collide(c, 0.29); z.moved = Math.hypot(c.x - z.x, c.z - z.pz) / dt; z.x = c.x; z.pz = c.z; };
    if (z.heldP) { const p = this.players.get(z.heldP.pid); z.heldP.t -= dt; if (!p?.alive || z.heldP.t <= 0) { z.heldP = null; this.cast('zh', { z: z.id, pid: 0, h: 0 }); } else { const f = fwd(p.yaw + (z.heldP.h ? -0.25 : 0.25)), k = Math.min(1, dt * 12); z.x = lerp(z.x, p.x + f.x * 0.86, k); z.pz = lerp(z.pz, p.pz + f.z * 0.86, k); face = p.yaw + Math.PI; z.grab = 0; return done(5); } }
    if (z.stun > 0) { z.stun -= dt; z.grab = 0; return done(4); }
    if (!t) { z.grab = 0; return this.wander(z, dt, (x, y, s, f) => { mx = x; mz = y; sp = s; face = f; }), done(0); }
    if (z.think <= 0) { z.think = rand(0.25, 0.4); z.los = d < 26 && W_.sees(z.x, 1.45, z.pz, t.x, 1.3, t.pz); const ahead = Math.cos(wrapAngle(Math.atan2(-(t.x - z.x), -(t.pz - z.pz)) - z.yaw)); if ((z.los && d < (ahead > 0.1 ? 20 : 6)) || d < 3.2) z.aware = Math.max(z.aware, 9); if (!z.wep && z.aware > 0) for (const o of this.objs.values()) if (!o.held && (GUNS[o.kind] || MELEE[o.kind]) && o.kind !== 'plank' && Math.hypot(o.pos.x - z.x, o.pos.z - z.pz) < 1.1 && Math.random() < 0.3) { this.phys.remove(o.body); o.body = null; z.wep = o; this.cast('held', { o: o.id, k: z.key, h: 1 }); break; } }
    if (z.wep && z.wep.held?.k !== z.key) z.wep = null;
    const to = Math.atan2(-(t.x - z.x), -(t.pz - z.pz)), gun = z.wep && GUNS[z.wep.kind];
    if (gun && z.los && d < 15 && z.aware > 0) {
      face = to; z.fireT -= dt; if (z.fireT <= 0) { z.fireT = rand(0.9, 2.3) + gun.rate; if (z.wep.mag > 0) { z.wep.mag--; const s = this.handPos(z, 1, V(0, 0.08, 0)), a = V(t.x + rand(-0.45, 0.45), rand(0.4, 1.7), t.pz + rand(-0.45, 0.45)).sub(s).normalize(); this.noise(z.x, z.pz, gun.loud * 0.6); this.cast('shot', { o: z.key, k: z.wep.kind, p: s.toArray().map(r3), d: a.toArray().map(r3), s: (Math.random() * 1e9) | 0, h: 1 }); z.arms[1].vp += 6; } else { this.release(z.wep, null); z.wep = null; } }
      if (d > 5) { mx = -Math.sin(to); mz = -Math.cos(to); sp = z.spd * 0.35; } return done(6);
    }
    const mel = z.wep && MELEE[z.wep.kind];
    if (mel && z.los && d < 1.35) { face = to; z.grabT += dt; if (z.grabT > 1.15) { z.grabT = 0; this.maul(z, t, mel); } return done(7); }
    if (d < 0.98 && z.los && !z.wep) { face = to; z.grab = t.pid; z.grabT += dt; if (d > 0.68) { mx = -Math.sin(to); mz = -Math.cos(to); sp = 2.4; } if (z.grabT > 1.05) { z.grabT = 0; this.maul(z, t, null); } return done(3); }
    z.grab = 0; z.grabT = Math.max(0.35, z.grabT - dt);
    if (z.aware > 0) {
      let n = z.los && d < 5 ? { x: t.x, z: t.pz } : W_.next(z.x, z.pz); if (!n) n = { x: t.x, z: t.pz };
      if (n.gate && gateBlocked(n.gate)) { const g = n.gate, gx = g.x - z.x, gz = g.z - z.pz, l = Math.hypot(gx, gz); if (l < 1) { face = Math.atan2(-gx, -gz); z.gateT += dt; if (z.gateT > 1.35) { z.gateT = 0; this.gate(z, { g: g.id, op: 'dmg', n: g.planks ? 24 : 20 }); } return done(2); } }
      if (z.stuck > 0) { z.stuck -= dt; mx = Math.cos(z.sa); mz = Math.sin(z.sa); } else { const dx = n.x - z.x, dz = n.z - z.pz, l = Math.hypot(dx, dz) || 1; mx = dx / l; mz = dz / l; if (z.moved < z.spd * 0.25) { z.jam = (z.jam || 0) + dt; if (z.jam > 0.9) { z.jam = 0; z.stuck = rand(0.3, 0.8); z.sa = rand(0, 6.28); } } else z.jam = 0; }
      face = Math.atan2(-mx, -mz); sp = z.spd; return done(1);
    }
    this.wander(z, dt, (x, y, s, f) => { mx = x; mz = y; sp = s; face = f; }); done(0);
  }
  wander(z, dt, set) { z.wt = (z.wt || 0) - dt; if (z.wt <= 0) { z.wt = rand(1.5, 5); z.wa = rand(-3.14, 3.14); z.ws = Math.random() < 0.55 ? 0.55 : 0; } if (z.moved < 0.1 && z.ws) z.wa += dt * 3; set(-Math.sin(z.wa), -Math.cos(z.wa), z.ws, z.ws ? z.wa : z.yaw); }
  // A zombie tears a chunk out of whoever it has hold of (or lands its weapon).
  maul(z, p, mel) {
    const f = fwd(z.yaw), s = V(z.x + f.x * 0.45 + rand(-0.32, 0.32), rand(0.35, 1.62), z.pz + f.z * 0.45 + rand(-0.32, 0.32)), h = p.ch.near(s); if (!h) return; const L = h.lp.map(r3), limb = h.part > 1;
    const m = mel ? (mel.kind === 3 ? [[h.part, MK.BITE, ...L, 0.08, 0, 0, 0], [h.part, MK.SLASH, ...L, 0.16, 0.2, -0.95, 0.2]] : [[h.part, MK.BRUISE, ...L, 0.16, 0, 0, 0]]) : [[h.part, MK.BITE, ...L, r3(limb ? rand(0.075, 0.105) : h.part ? rand(0.09, 0.15) : rand(0.07, 0.1)), 0, 0, 0]];
    m.push([h.part, MK.BLOOD, ...L, r3(rand(0.12, 0.2)), 0, 0, 0]); this.hurt({ k: p.key, m, d: mel ? 15 : h.part === 0 ? 12 : 8, i: [f.x * -3, 1, f.z * -3], pt: h.part, fx: 'rip' });
  }
  // Zombie body language, worked out on every machine from its state.
  zombie(z, dt) {
    if (!z.alive) return; const ox = z.x, oz = z.pz; z.key ||= 'z' + z.id;
    if (!this.host) { const k = 1 - Math.exp(-dt * 11); z.x = lerp(z.x, z.tx, k); z.pz = lerp(z.pz, z.tz, k); z.yaw = lerpAngle(z.yaw, z.tyaw, k); z.vx = (z.x - ox) / dt; z.vz = (z.pz - oz) / dt; this.gait(z, Math.hypot(z.vx, z.vz), dt); } else { z.vx = (z.x - (z.lx ?? z.x)) / dt; z.vz = (z.pz - (z.lz ?? z.pz)) / dt; z.lx = z.x; z.lz = z.pz; this.gait(z, Math.min(5, Math.hypot(z.vx, z.vz)), dt); }
    z.groan -= dt; if (z.groan <= 0) { z.groan = z.st ? rand(2.5, 7) : rand(6, 16); play('groan', z.x, z.pz); }
    const w = this.time * 2.2 + z.id * 1.7; let t = null, bd = 3; if (z.st === 3 || z.st === 6 || z.st === 7) { bd = 99; for (const p of this.players.values()) if (p.alive) { const d = Math.hypot(p.x - z.x, p.pz - z.pz); if (d < bd) { bd = d; t = p; } } }
    const armed = this.heldBy(z.key, 1);
    z.lean = (z.st === 1 ? 0.16 : 0.05) + z.move * 0.05; z.pitch = Math.sin(w * 0.7) * 0.12;
    for (let i = 0; i < 2; i++) {
      const a = z.arms[i], s = a.side; let ty = -s * 0.1, tp = -1.25 + Math.sin(z.phase + i * 3.1) * 0.3, k = 70, ext = 0;
      if (z.st === 1) { tp = -0.12 + Math.sin(w + i * 2) * 0.16; ty = s * 0.06 + Math.sin(w * 0.8 + i) * 0.1; }
      if (z.st === 2) { tp = 0.35 + Math.sin(this.time * 9 + i * 2.6 + z.id) * 0.8; k = 240; }
      if (z.st === 3) { tp = 0.02 + Math.sin(this.time * 13 + i * 2) * 0.14; ty = s * 0.38; ext = 0.3; k = 200; }
      if (z.st === 4) { tp = 0.5 + Math.sin(this.time * 15) * 0.2; ty = -s * 0.7; } if (z.st === 5) { tp = -0.2 + Math.sin(this.time * 17 + i * 2.4) * 0.6; k = 200; }
      if (i && t && z.st === 6) { const S = V(SH_X, SH_Y, 0).applyAxisAngle(V(0, 1, 0), z.yaw).add(V(z.x, 0, z.pz)), d = V(t.x, 1, t.pz).sub(S); ty = clamp(wrapAngle(Math.atan2(-d.x, -d.z) - z.yaw), -1, 1); tp = Math.atan2(d.y, Math.hypot(d.x, d.z)) + Math.sin(w) * 0.04; k = 160; }
      if (i && z.st === 7) { tp = Math.sin(this.time * 5.5) * 1.1; k = 300; } if (i && armed && z.st < 2) tp = -0.45;
      const c = 2 * Math.sqrt(k) * 0.7; for (let j = 0; j < 2; j++) { const h = dt / 2; a.vy += (k * (ty - a.y) - c * a.vy) * h; a.vp += (k * (tp - a.p) - c * a.vp) * h; a.y += a.vy * h; a.p += a.vp * h; } a.ext += (ext - a.ext) * Math.min(1, dt * 10);
    }
    this.pose(z);
  }

  // ---- loose things
  objects(dt) {
    for (const o of this.objs.values()) {
      if (o.held) { const c = this.who(o.held.k); if (!c) { if (this.host) this.release(o, null); continue; } if (!c.alive && this.host) { this.release(o, null); continue; } const g = o.d.grip; o.mat.multiplyMatrices(c.ch.mats[2 + o.held.h], new T.Matrix4().makeTranslation(-g[0], -g[1], HAND_Z - g[2])); o.mat.decompose(o.pos, o.quat, V()); continue; }
      if (o.body) {
        const b = o.body; if (b.position.y < -0.5) b.position.y = 0.6;
        if (this.playing) {
          for (const c of [...this.players.values(), ...this.zoms]) if (c.alive) {
            const dx = b.position.x - c.x, dz = b.position.z - c.pz, l = Math.hypot(dx, dz), r = 0.26 + Math.min(0.36, o.d.rad * 0.8); if (l > r + 0.05 || b.position.y > 1.6) continue;
            const v = Math.hypot(b.velocity.x, b.velocity.z), th = o.thrown;
            if (v > 4.2 && !(th && th.by === c.key && this.time - th.t < 0.5) && !(o.hitT > this.time)) { o.hitT = this.time + 0.5; const h = c.ch.near(V(b.position.x, b.position.y, b.position.z)); if (h) { const L = h.lp.map(r3), axe = o.kind === 'axe'; this.hurt({ k: c.key, m: [[h.part, axe ? MK.SLASH : MK.BRUISE, ...L, 0.15, 0, 1, 0]], d: Math.sqrt(o.d.mass) * v * (axe ? 3 : 1.1), i: [b.velocity.x * 2, 2, b.velocity.z * 2], pt: h.part, fx: axe ? undefined : 'dull' }); b.velocity.scale(0.3, b.velocity); } }
            else if (l > 0.001 && l < r && (Math.hypot(c.vx || 0, c.vz || 0) > 0.4)) { const s = Math.min(3, 26 / (o.d.mass + 7)); b.wakeUp(); b.velocity.x = dx / l * s; b.velocity.z = dz / l * s; }
          }
        }
        o.pos.set(b.position.x, b.position.y, b.position.z); o.quat.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w); o.tp.copy(o.pos); o.tq.copy(o.quat);
      } else { const k = 1 - Math.exp(-dt * 14); o.pos.lerp(o.tp, k); o.quat.slerp(o.tq, k); }
      o.mat.makeRotationFromQuaternion(o.quat).setPosition(o.pos);
    }
  }

  // ---- seeing
  camera(p, dt) {
    const c = this.gfx.cam; if (c.view?.enabled) c.clearViewOffset(); if (c.fov !== 74) { c.fov = 74; c.updateProjectionMatrix(); }
    const y = 1.5 + Math.abs(Math.sin(p.phase)) * 0.035 * p.move, d = fwd(p.yaw, p.pitch), h = fwd(p.yaw); this.viewed = p;
    if (this.first) { c.position.set(p.x + h.x * 0.07, y, p.pz + h.z * 0.07); }
    else {
      const o = V(p.x, y + 0.18, p.pz), r = V(-h.z, 0, h.x), cast = (v, l) => { const n = v.clone().normalize(), q = this.world.ray(o.x, o.y, o.z, n.x, n.y, n.z, l + 0.2); return n.multiplyScalar(q ? Math.max(0, q.t - 0.2) : l); };
      o.add(cast(r, 0.5)); o.add(cast(d.clone().negate(), 2.5)); c.position.copy(o);
    }
    c.lookAt(c.position.clone().add(d)); c.updateMatrixWorld();
  }
  spectate(dt) {
    this.deadT += dt; const me = this.me, live = [...this.players.values()].filter(p => p.alive); if (input.cam) this.first = !this.first;
    if (this.deadT < 3 || !live.length) { const b = me.ch.c, c = this.gfx.cam; this.viewed = null; if (c.fov !== 74) { c.fov = 74; c.updateProjectionMatrix(); } const a = me.yaw, d = V(Math.sin(a), 0.75, Math.cos(a)).normalize(), h = this.world.ray(b.x, Math.max(0.4, b.y), b.z, d.x, d.y, d.z, 3.2); c.position.lerp(V(b.x, Math.max(0.4, b.y), b.z).addScaledVector(d, h ? Math.max(0.3, h.t - 0.2) : 3), Math.min(1, dt * 3)); c.lookAt(b.x, b.y + 0.2, b.z); me.yaw += input.lookX * -1; return; }
    let i = live.findIndex(p => p.pid === this.spec); if (i < 0) i = 0; if (input.next) i = (i + input.next + live.length) % live.length; this.spec = live[i].pid; this.camera(live[i], dt); ear.x = live[i].x; ear.z = live[i].pz; ear.yaw = live[i].yaw;
  }
  draw(dt) {
    const g = this.gfx, cam = g.cam; cam.updateMatrixWorld(); const fr = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)), sp = new T.Sphere(V(), 1.35), sh = [];
    const hot = new Set(); let gl = -1; if (this.playing && this.me.alive) for (const a of this.me.arms) { if (a.hover?.kind === 'obj') hot.add(a.hover.ref.id); if (a.hover?.kind === 'gate') gl = a.hover.ref.id; }
    g.beginItems(); for (const o of this.objs.values()) { sp.center.copy(o.pos); if (!fr.intersectsSphere(sp) && !o.held) continue; g.item(o.kind, o.mat, hot.has(o.id)); if (!o.held && o.pos.y < 0.8 && o.pos.distanceToSquared(cam.position) < 500) sh.push([o.pos.x, o.pos.z, Math.max(0.3, o.d.rad * 1.9)]); } g.endItems();
    const hz = this.me.arms.map(a => (a.hover?.kind === 'zom' ? a.hover.ref : null));
    for (const c of [...this.zoms, ...this.players.values()]) { if (!this.playing && c.z) continue; if (c.gone === undefined) c.gone = !c.ch.mesh.visible; if (c.gone) continue; sp.center.copy(c.ch.c); c.ch.mesh.visible = true; c.ch.mesh.layers.mask = fr.intersectsSphere(sp) ? 1 : 0; c.ch.u.uHide.value = this.playing && this.first && c === this.viewed ? 1 : 0; c.ch.u.uGlow.value = hz.includes(c) ? 0.12 : 0; sh.push([c.ch.c.x, c.ch.c.z, 1.15]); }
    g.shadows(sh); g.drawGates(this.world.gates, dt, gl);
    this.dots.forEach((m, i) => { const o = this.playing && this.me.alive && this.heldBy(this.me.key, i); m.visible = false; if (!o || !GUNS[o.kind]) return; const d = this.armDir(this.me, i), s = this.handPos(this.me, i, V(0, o.d.muzzle[1] - o.d.grip[1], -0.02)), w = this.world.ray(s.x, s.y, s.z, d.x, d.y, d.z, 45); let t = w ? w.t : 45; for (const e of this.zoms) if (e.alive) { const h = e.ch.ray(s, d, t); if (h) t = h.t; } if (t < 0.6) return; s.addScaledVector(d, t - 0.02); m.position.copy(s); m.scale.setScalar(0.0032 * s.distanceTo(cam.position) + 0.004); m.visible = true; });
    g.update(dt); g.render();
  }

  // ---- interface text
  toast(s) { const e = $('toast'); e.textContent = s; e.classList.add('on'); clearTimeout(this.tt); this.tt = setTimeout(() => e.classList.remove('on'), 4200); }
  ui() { const n = this.players.size; $('server').textContent = this.moving ? 'Reconnecting' : this.net.mode === 'solo' ? 'Solo' : `Server ${this.net.room}, ${n} of 10 players`; }
  hud() {
    const me = this.me; ['dropL', 'dropR'].forEach((id, i) => { const o = me.alive && this.heldBy(me.key, i), z = me.zh[i] !== null, e = $(id), s = o ? (GUNS[o.kind] ? `Drop ${o.kind}, ${me.arms[i].rel > 0 ? 'loading' : `${o.mag} | ${o.res}`}` : `Drop ${o.kind}`) : z ? 'Let go' : ''; if (e.dataset.s !== s) { e.dataset.s = s; e.textContent = s; e.hidden = !s; } });
    const dead = !me.alive; if (this.wasDead !== dead) { this.wasDead = dead; document.body.classList.toggle('dead', dead); }
  }
}
