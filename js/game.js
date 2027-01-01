// The match itself. One machine (the host, or you when solo) decides what zombies, loose objects, damage
// and rounds do. Everyone simulates their own body and reports where it is and what it hits.
import { MAPS, RESIST, M, W, D } from './map.js';
import { World, gateBlocked, plankCount, boardBox, DT, R } from './world.js';
import { Gfx, T, U } from './gfx.js';
import { Char, MK, HAND_Z, paintPlayer, paintZombie, loom, cleanLook, SKIN } from './body.js';
import { Doll, LEG, HAND_R, HOOKS, BAL, NIMBLE } from './doll.js';
import { DEF, GUNS, MELEE, BLUNT, MARKS, FRAIL, PIECES, HEFT, FIST, KICK, HEAL, NAMES } from './items.js';
import { input, readInput, endInput, clearInput } from './input.js';
import { play, ear } from './audio.js';
import { Net } from './net.js';
import { packBody, unpackBody, packDoll, unpackDoll, newPose, place } from './pack.js';
import { rng, clamp, lerp, lerpAngle, wrapAngle, rand, r2, r3 } from './util.js';

// A round starts with this many zombies, and this many more for every player after the first.
const ZOMBIES = 18, EXTRA = 6, V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), $ = id => document.getElementById(id);
const newArms = () => [0, 1].map(i => ({ sw: null, cool: 0, reach: 0, was: false, lock: false, hit: new Map(), side: i ? 1 : -1, ty: 0, tp: 0, kick: 0 }));
const fwd = (yaw, pitch = 0) => V(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
const turned = (yaw, pitch) => new T.Quaternion().setFromEuler(new T.Euler(pitch, yaw, 0, 'YXZ'));
// What can hold on: two hands, and a zombie's mouth.
// The camera circles you at a distance you choose. Closer than NEAR it slips inside your head.
const FAR_ = 8, NEAR = 0.9;
// Friction of a dragged thing: heavy ones are tipped on an edge, so they slide about as easily as light ones.
const grit = o => Math.min(BAL.fric, BAL.edge / (o.d.mass * 9.8));
// Small light things are lifted and carried in front instead of dragged.
const carry = o => o.d.mass < 6.5 && o.d.half[1] < 0.3;
// How far the limb stick takes an arm, in radians: outward, across the chest (club: with something to swing), up, down;
// and the furthest round from where the body faces, outward (wide) and across (far).
// How many cells of the way to the players are worked out in one step.
const FLOW = 2000;
// How a zombie's nails cut: how near the hand has to be, how fast it has to go in a swipe or otherwise, how long it has to
// drag, and the wait before the next.
// The hand must have come at somebody at the speed fly within the last fresh seconds. One that just lies there or slides
// scratches only by rare chance.
const NAILS = { near: 0.09, swipe: 1.9, fling: 3.6, hold: 0.03, rest: 0.75, fresh: 0.22, fly: 2, slide: 0.04 };
// What has no edge hurts by how fast it goes into somebody, not along them: the least speed for a blow with a thing or a
// fist, the speed of a full one, for how long the way in counts, and how rarely a mere rub leaves a small bruise.
const BLUNTLY = { thing: 3, fist: 3.2, load: 2.4, full: 7, late: 0.09, rub: 0.03 };
// The push of something swung in the hand: base, plus its weight times its speed times k, metal a little more, at most
// `most`. The limb it lands on takes up to `limb` of it, and above `fell` it knocks them off their feet.
const BLOW = { base: 8, k: 1.4, metal: 1.12, most: 85, limb: 30, fell: 20 };
const ARM = { out: 1.05, in: 1.25, club: 1.5, up: 1.45, down: 1.45, wide: 1.8, far: 1.7 };
// How much a window pane takes before it falls out: about two pistol shots.
const HIDE = 30, FEW = 3; // seconds one of the last few zombies can stay out of sight before it shows through the walls
// Biting. lean, pull: how hard the head of one that stands is pushed at whoever it is after, and how hard when a hand holds
// on to them (N), skin: how close counts as touching, for the physics (m), press: how long the face is pressed on before the teeth
// close (s), lost: how long it may be off before the bite is over (s), jerk: how hard the head is then thrown back (Ns), and
// rip: how fast it must get away for a piece to come along (m/s).
const BITE = { lean: 30, pull: 70, skin: 0.003, press: 0.25, lost: 0.4, jerk: [8, 34], rip: 4.3 };
// Climbing, with the Grab button held: how firmly a hand keeps hold of a wall or the floor (newtons, for each metre it is
// off, and the damping), and how strong the arm is that hauls the body along.
// Grabbing with a hand (m): how close to it something has to be to count as touched, and how far round it a hold is looked for.
const FEEL = { touch: HAND_R + 0.05, far: 0.42 };
const CLIMB = { max: 1400, k: 3600, d: 90, ak: 1100, ad: 50, am: 525 };
const STRONG = 1.25; // how much harder everybody's hands and arms pull on what they hold than they used to
const MIGHT = { k: 240 * NIMBLE.arm, d: 15, max: 95 * NIMBLE.force }; // a player's arm, and a zombie's just the same
// How far (m) a hand may be dragged off what it holds and for how long (s) before it loses it, and how a hold on a body
// wears out: only strain past "load" counts, at this rate, up to "most". Mouths keep their own, lighter hold.
const FIRM = { far: 0.9, haul: 1.1, z: 0.75, time: 0.35, load: 1.6, rate: 0.5, most: 1.2 };
const LIFT = 1.15; // and how much more of a heavy thing's weight they take, which still leaves it on the ground
const REACH = 0.3; // s a hand taken off a wall has to get somewhere else before it grabs again, and s that tell holding the button from a tap
const FLESH = 1000, BONE = 800; // what a body takes out of a bullet: J for every metre of flesh, and J for a bone in the way
const WIDEST = [0.085, 0.115, 0.07]; // a crater in the head, the trunk, a limb (m)
const JUMP = 3.35; // how fast a player's legs push off (m/s)
// Leaping. Whoever comes this near (near to far, m) is leapt at with this chance, and not thought about again for wait
// seconds. up and over: how fast the legs push off upwards (m/s), on open ground and with something in the way, go: the most
// forwards, air: how long it stays loose (s), slam: what hitting boards at speed does to them, for every m/s.
const LEAP = { near: 1.4, far: 3.1, chance: 0.25, wait: 6, up: 2.3, over: 3.1, go: 4.2, air: 1.1, slam: 9 };
const GLASS = 30, HOLDS = [0, 1, 2], MOUTH = [0, -0.06, -0.135];
const xyz = v => ({ x: v.x, y: v.y, z: v.z }), nums = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite), alive = o => o.alive;
const t0 = V(), t1 = V(), t2 = V(), t3 = V(), q0 = new T.Quaternion(), S1 = V(1, 1, 1);

export class Game {
  constructor(canvas) {
    this.gfx = new Gfx(canvas); this.gfx.initLone(SKIN); this.objs = new Map(); this.players = new Map(); this.zoms = []; this.bullets = []; this.grips = new Map(); this.dead = [];
    this.host = true; this.playing = false; this.zoom = 4; this.first = false; this.time = 0; this.sendT = 0; this.keyPid = new Map(); this.eye = V();
    this.ztex = Array.from({ length: 8 }, (_, i) => paintZombie(i + 1)); this.ptex = new Map();
    this.net = new Net({ intro: () => this.intro(), msg: (k, m) => this.onMsg(k, m), left: k => this.onLeft(k), lost: n => this.onLost(n), orphan: n => this.onLost(n, true) });
    this.me = null; this.dots = [0, 1].map(i => { const m = new T.Mesh(new T.SphereGeometry(1, 8, 6), new T.ShaderMaterial({ depthTest: true, vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `void main(){gl_FragColor=vec4(${i ? '1.,.3,.15' : '.1,.6,.75'},1.);}` })); m.visible = false; this.gfx.scene.add(m); return m; });
  }

  // ---- building a round
  // map: which of MAPS. count: how many zombies, for the players there are.
  crowd(n = this.players.size) { return ZOMBIES + EXTRA * (clamp(n, 1, 10) - 1); }
  build(seed, map, count = 0) {
    for (const c of [...this.players.values(), ...this.zoms]) c.ch?.dispose();
    this.zoms = []; this.objs.clear(); this.bullets = []; this.grips.clear(); this.links = new Map(); this.slick = this.forced = null; this.dead = []; this.lookT = 0; this.over = 0; this.cleared = false; this.time = 0; this.acc = 0; this.seed = seed; this.world?.dispose();
    this.mapNo = MAPS[map] ? map : 0; this.map = MAPS[this.mapNo].make(seed); this.world = new World(this.map); this.doors = this.world.doors; this.gfx.level(this.map, ...this.world.bake());
    this.map.objs.forEach((o, i) => { const flat = o.kind in GUNS || o.kind in MELEE, q = new T.Quaternion().setFromEuler(new T.Euler(o.kind in MELEE && o.kind !== 'plank' ? Math.PI / 2 : o.kind === 'plank' ? Math.PI / 2 : 0, o.yaw, o.kind in GUNS ? Math.PI / 2 : 0, 'YXZ')); this.addObj(i, o.kind, [o.x, flat ? o.y : Math.max(o.y, o.y - 0.05 + DEF[o.kind].half[1]), o.z], [q.x, q.y, q.z, q.w]); });
    this.nextObj = 1000; this.more(clamp(count | 0, 0, ZOMBIES + EXTRA * 9));
  }
  // Zombies up to a total of `count`. Everyone works out the same ones from the seed.
  more(count) {
    for (let i = this.zoms.length; i < count; i++) {
      const G = rng((this.seed ^ 0x5bd1e995) + i * 7919), s = this.den(i), z = { id: i, key: 'z' + i, z: true, drunk: this.sway(i), aid: this.helped(i), x: s.x, y: 1, pz: s.z, yaw: G.range(-3, 3), hp: G.range(75, 130), scale: G.range(0.94, 1.08), spd: G.chance(0.2) ? G.range(2, 2.5) : G.range(1.1, 1.7), alive: true, arms: newArms(), ctl: { yaw: 0, wx: 0, wz: 0, arms: [null, null], legs: null, look: 0 }, st: 0, aware: 0, think: G(), biteT: 0, gateT: 0, moved: 1, fireT: 1, groan: G.range(2, 9), net: newPose(), vx: 0, vz: 0 };
      if (z.drunk === 3) this.lay(z); this.body(z); z.ch = new Char(this.ztex[G.int(0, 7)], this.gfx.scene, false, this.gfx); this.zoms.push(z);
    }
  }
  // How drunk zombie i is, 0 to 3. Of every five one is sober, the others are one of each, and one more of any.
  sway(i) { const G = rng((this.seed ^ 0x2f6e2b1) + ((i / 5) | 0) * 977), a = [0, 1, 2, 3, G.int(1, 3)]; for (let n = 4; n > 0; n--) { const k = G.int(0, n); [a[n], a[k]] = [a[k], a[n]]; } return a[i % 5]; }
  // Where zombie i comes from. Once every place is taken, others stand next to them.
  // A crawler starts out flat on the floor, turned so that there is room for all of it.
  lay(z) { for (let n = 0; n < 8; n++) { const a = z.yaw + n * 0.785, f = fwd(a), h = [0.95, -1.15].some(l => this.world.ray(z.x, 0.35, z.pz, f.x * Math.sign(l), 0, f.z * Math.sign(l), Math.abs(l))); if (!h) { z.yaw = a; return; } } }
  den(i) {
    const all = this.map.zspawns, n = all.length, s = all[i % n]; if (i < n) return s; const W_ = this.world, r = 1.3 * Math.ceil(i / n);
    for (let k = 0; k < 8; k++) { const a = i * 2.4 + k * 0.785, x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r; if (x > 1.5 && z > 1.5 && x < W - 1.5 && z < D - 1.5 && !W_.wall[Math.floor(x * 2) + Math.floor(z * 2) * W * 2]) return { x, z }; } return s;
  }
  // Gives a character its ragdoll. Whoever runs it lets it move by muscle; other machines copy its pose.
  // Two zombies of every five have the unseen hand that every player has; the others walk by their muscles alone.
  helped(i) { const n = rng((this.seed ^ 0x51ab3c7) + ((i / 5) | 0) * 1009).int(0, 4), k = i % 5; return k === n || k === (n + 2) % 5 ? 1 : 0; }
  body(c, x = c.x, z = c.pz) { c.doll = new Doll(this.world.w, x, z, c.yaw, c.scale, c.drunk, c.z ? c.aid : 2); c.vp = c.doll.pos.map(p => p.clone()); c.vr = c.doll.rot.map(r => r.clone()); c.doll.setKin(!this.mine(c)); c.net.got = 0; }
  mine(c) { return c.z ? this.host : c === this.me; }
  chars() { return [...this.zoms, ...this.players.values()]; }
  addObj(id, kind, pos, quat, vel) {
    const o = { id, key: id, kind, d: DEF[kind], pos: V(...pos), quat: new T.Quaternion(...quat), tp: V(...pos), tq: new T.Quaternion(...quat), p0: V(...pos), q0: new T.Quaternion(...quat), vp: V(...pos), vq: new T.Quaternion(...quat), held: null, mat: new T.Matrix4(), owner: 0 };
    if (GUNS[kind]) { o.mag = GUNS[kind].mag; o.res = GUNS[kind].res; }
    this.objs.set(id, o); this.embody(o, vel); return o;
  }
  embody(o, vel) { o.body = this.world.addObj(o.kind, o.pos.toArray(), o.quat.toArray(), vel); o.p0.copy(o.pos); o.q0.copy(o.quat); o.tp.copy(o.pos); o.tq.copy(o.quat); this.own(o, o.owner); }
  disembody(o) { if (o.body) { this.world.remove(o.body); o.body = null; } for (const [k, g] of this.grips) if (g.t === 'o' && g.id === o.id) this.grips.delete(k); }
  // Loose things and doors are simulated by whoever is closest, so pushing them feels immediate.
  own(o, pid) { o.owner = pid; const here = pid ? pid === this.me?.pid : this.host, kin = !here; if (!o.body || o.kin === kin && o.kb === o.body) return; o.kin = kin; o.kb = o.body; o.body.setBodyType(kin ? R.RigidBodyType.KinematicPositionBased : R.RigidBodyType.Dynamic, true); if (kin) { o.tp.copy(o.pos); o.tq.copy(o.quat); } }
  delObj(o) { this.disembody(o); this.objs.delete(o.id); }
  mover(k) { return typeof k === 'string' ? this.doors[+k.slice(1)] : this.objs.get(k); }
  // Pictures of looks nobody wears any more are thrown out.
  // What is painted on a body: everything but the hair and the hat.
  cloth(l) { return JSON.stringify({ ...l, hair: 0, dye: 0, hat: 0 }); }
  trim() { const keep = new Set([this.cloth(this.look), ...[...this.players.values()].map(p => this.cloth(p.look))]); for (const [k, t] of this.ptex) if (!keep.has(k)) { t.dispose(); this.ptex.delete(k); } }
  texFor(look) { const k = this.cloth(look); if (!this.ptex.has(k)) this.ptex.set(k, paintPlayer(look)); return this.ptex.get(k); }
  addPlayer(pid, look, at, mine) {
    const old = this.players.get(pid); old?.ch?.dispose(); old?.doll?.dispose();
    const s = at || this.map.spawns[pid % 10], p = { pid, key: 'p' + pid, look: cleanLook(look), x: s.x, y: 1, pz: s.z, yaw: s.yaw ?? rand(-0.6, 0.6) + Math.PI, pitch: -0.2, vx: 0, vz: 0, alive: true, hp: 100, arms: newArms(), ctl: { yaw: 0, wx: 0, wz: 0, arms: [null, null], legs: null, look: 0 }, struggle: 0, scale: 1, net: newPose(), tyaw: 0, tpitch: 0 };
    if (mine) this.me = p; this.body(p); p.ch = new Char(this.texFor(p.look), this.gfx.scene, true, this.gfx); p.ch.wear(p.look); this.players.set(pid, p); return p;
  }
  removePlayer(pid) { const p = this.players.get(pid); if (!p) return; if (this.host) this.dropAll(p.key); for (const [k, g] of this.grips) if (g.k === p.key || g.id === p.key) this.grips.delete(k); p.ch.dispose(); p.doll?.dispose(); this.dead = this.dead.filter(c => c !== p); this.players.delete(pid); this.trim(); }
  setLook(look) { this.look = cleanLook(look); if (this.me) { this.me.look = this.look; this.me.ch.u.uT.value = this.texFor(this.look); this.me.ch.wear(this.look); } this.trim(); }

  menu() {
    this.net.close(); this.playing = this.moving = false; this.keep = this.gone = null; clearInput(); this.host = true; this.keyPid.clear(); this.build((Math.random() * 1e9) | 0, this.anyMap()); this.players.clear(); this.hostPid = 1; this.wait = 0; $('place').classList.remove('on');
    this.addPlayer(1, this.look, { ...this.map.menu, yaw: Math.PI }, true); this.spin = 0; this.trim(); $('tagline').textContent = `${MAPS[this.mapNo].name}, with zombies.`;
  }
  async play(online) {
    this.host = true; this.zoom = 4; this.first = false; this.keep = null;
    const how = online ? await this.net.join() : 'solo';
    if (how !== 'client') { this.host = true; this.build((Math.random() * 1e9) | 0, this.mapNo, this.crowd(1)); this.players.clear(); this.hostPid = 1; this.addPlayer(1, this.look, null, true); }
    this.playing = true; this.spec = null; this.arrive(); return how;
  }
  anyMap() { return (Math.random() * MAPS.length) | 0; }
  newRound() { this.cast('round', { seed: (Math.random() * 1e9) | 0, map: this.anyMap(), n: this.crowd() }); }
  // The name of a map, shown at the start of every round and when you come into one. It waits, behind the black if there is
  // any, until the new round has been drawn a few times: that is the slow part, and it would swallow the first of it.
  arrive() { this.wait = 4; }
  title() { const e = $('place'); e.textContent = MAPS[this.mapNo].name; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); }

  // ---- messages. act(): ask for something. cast(): the host makes it true everywhere.
  act(t, d) { if (this.host) this.onAct(this.me?.pid, t, d); else this.net.send({ t: 'a', k: t, d }); }
  cast(t, d) { if (this.net.mode === 'host') this.net.send({ t: 'c', k: t, d }); this.onCast(t, d); }
  intro() { return { t: 'hello', look: this.look, re: this.keep }; }
  onMsg(key, m) {
    if (m.t === 'wel') { if (this.net.mode === 'client') this.enter(m); return; }
    if (this.host) {
      if (m.t === 'hello') return this.welcome(key, m);
      const p = this.players.get(this.keyPid.get(key)); if (!p) return; if (m.t === 'away') { p.ghost = 14; return; }
      if (m.t === 'p') this.readPose(p, m); else if (m.t === 'a' && typeof m.k === 'string' && m.d) { try { this.onAct(p.pid, m.k, m.d); } catch (e) { console.warn('ignored', m.k, e); } }
      return;
    }
    if (!this.map) return;
    if (m.t === 's') this.readSnap(m); else if (m.t === 'c') this.onCast(m.k, m.d);
  }
  welcome(key, m) {
    let pid = 0; const re = m.re && typeof m.re === 'object' ? m.re : null;
    if (re && this.players.get(re.pid)?.ghost) pid = re.pid; else { pid = 1; while (this.players.has(pid)) pid++; }
    let p = this.players.get(pid);
    if (p) { p.ghost = 0; } else { p = this.addPlayer(pid, m.look); if (re && re.out === this.seed) { p.alive = false; p.hp = 0; p.doll.dispose(); p.doll = null; p.ch.mesh.visible = false; } } // died in this very round
    if (this.zoms.length < this.crowd() && !this.over && this.zoms.some(alive)) this.cast('more', { n: this.crowd() });
    this.keyPid.set(key, pid); const pose = c => (c.doll ? packDoll(c.doll) : '');
    const w = { t: 'wel', pid, hp: this.me.pid, seed: this.seed, map: this.mapNo, time: this.time, lit: this.zoms.filter(z => z.lit).map(z => z.id), G: this.world.gates.map(g => [g.id, g.planks, g.glass, g.marks || []]), D: this.doors.map(d => [d.id, r2(d.hp), d.off, packBody(d.pos, d.quat)]), O: [...this.objs.values()].map(o => [o.id, o.kind, packBody(o.pos, o.quat), o.held ? o.held.k : 0, o.held ? o.held.h : 0, o.mag | 0, o.res | 0]), Z: this.zoms.map(z => [z.id, pose(z), r2(z.x), r2(z.pz), Math.round(z.hp), z.alive ? 1 : 0, z.ch.marks]), P: [...this.players.values()].map(q => [q.pid, q.look, q.alive ? 1 : 0, q.ch.marks, r2(q.x), r2(q.pz), r2(q.yaw), pose(q)]) };
    this.net.send(w, key);
    for (const k of this.keyPid.keys()) if (k !== key) this.net.send({ t: 'c', k: 'join', d: { pid, look: p.look, marks: p.ch.marks, alive: p.alive ? 1 : 0, x: p.x, z: p.pz } }, k);
    this.ui();
  }
  enter(m) {
    const was = this.keep && this.me?.alive && this.me.doll && this.seed === m.seed ? { d: packDoll(this.me.doll), yaw: this.me.yaw, pitch: this.me.pitch } : null;
    this.host = false; this.keyPid.clear(); this.me = null; this.build(m.seed, m.map, m.Z.length); this.players.clear(); this.hostPid = m.hp; this.time = m.time;
    for (const [id, planks, glass, marks] of m.G) { const g = this.world.gates[id]; Object.assign(g, { planks, glass, marks }); this.world.refresh(g); }
    for (const [id, hp, off, s] of m.D) { const d = this.doors[id]; d.hp = hp; if (off) this.world.unhinge(d); this.jump(d, s); this.own(d, 0); }
    for (const o of [...this.objs.values()]) this.delObj(o);
    for (const [id, kind, s, k, h, mag, res] of m.O) { if (!DEF[kind]) continue; const p = V(), q = new T.Quaternion(); if (!unpackBody(s, p, q)) continue; const o = this.addObj(id, kind, p.toArray(), q.toArray()); if (k) { o.held = { k, h }; this.disembody(o); } o.mag = mag; o.res = res; }
    const arrive = (c, x, z, ok, s, marks) => { c.x = x; c.pz = z; c.ch.marks = marks; c.ch.sync(); c.alive = !!ok; if (!ok && unpackDoll(s, c.net)) { this.snapTo(c); c.doll.limp(); c.hp = 0; c.deadAt = this.time; this.dead.push(c); return; } if (!ok) { c.doll.dispose(); c.doll = null; c.ch.mesh.visible = false; return; } if (this.mine(c)) return c.doll.teleport(x, z); if (unpackDoll(s, c.net)) this.snapTo(c); };
    for (const [id, s, x, z, hp, ok, marks] of m.Z) { const q = this.zoms[id]; q.hp = hp; arrive(q, x, z, ok, s, marks); }
    if (Array.isArray(m.lit)) for (const i of m.lit) if (this.zoms[i]) this.zoms[i].lit = true;
    for (const [pid, look, ok, marks, x, z, yaw, s] of m.P) arrive(this.addPlayer(pid, look, { x, z, yaw }, pid === m.pid), x, z, ok, s, marks);
    if (was && this.me.alive && unpackDoll(was.d, this.me.net)) { this.snapTo(this.me); this.me.yaw = this.me.face = was.yaw; this.me.pitch = was.pitch; }
    this.playing = true; this.spec = null; this.deadT = this.me.alive ? 0 : 9; if (!this.keep) this.arrive(); else $('fade').classList.remove('on'); this.ui();
  }
  onLeft(key) { const pid = this.keyPid.get(key); this.keyPid.delete(key); if (pid && this.players.has(pid) && !this.players.get(pid).ghost && ![...this.keyPid.values()].includes(pid)) this.cast('leave', { pid }); }
  // The host vanished. Everyone goes on with the round on their own at once, so that nothing stands still, until whoever is
  // next in line has gathered the others.
  // ids: who to ask first, for one who was away.
  async onLost(room, anew, ids) {
    if (!this.playing || this.moving) return; const run = this.run; this.moving = true; this.keep = { pid: this.me.pid, out: this.me.alive ? null : this.seed }; if (!this.host) this.takeOver(); else if (ids) { this.keyPid.clear(); this.haunt(); } this.ui();
    const how = await (ids ? this.net.back(room, ids) : anew ? this.net.join(room) : this.net.succeed(room)); if (this.run !== run) return; this.moving = false;
    if (how === 'solo') for (const p of [...this.players.values()]) if (p !== this.me) this.removePlayer(p.pid);
    this.ui();
  }
  takeOver() {
    this.host = true; this.keyPid.clear();
    for (const o of this.objs.values()) if (!o.held && !o.body) this.embody(o);
    for (const o of [...this.objs.values(), ...this.doors]) this.own(o, 0);
    for (const z of this.zoms) if (z.alive && z.doll) z.doll.setKin(false);
    this.nextObj = Math.max(1000, ...this.objs.keys()) + 1;
    this.removePlayer(this.hostPid); this.hostPid = this.me.pid;
    this.haunt();
  }
  // The others have a while to report back before they are taken out.
  haunt() { for (const p of this.players.values()) if (p !== this.me) p.ghost = 14; }
  // Off the screen the game stands still. Online the others carry on: whoever goes away hangs up at once, so that nobody
  // waits for them, and goes back to where the others are when the game is on the screen again.
  hidden(on) {
    if (on) { clearInput(); if (!this.playing || this.net.mode === 'solo' && !this.moving) return; this.run = (this.run || 0) + 1; this.moving = false; this.gone = this.net.away(); }
    else if (this.gone) { const g = this.gone; this.gone = null; if (this.playing) this.onLost(g.room, false, g.ids); }
  }
  // Woken up after a sleep: if the others have moved on, go after them.
  woke() { if (this.net.mode !== 'host' || !this.net.conns.size) return; const net = this.net, heirs = net.heirs, run = this.run; setTimeout(() => { if (this.run === run && net.mode === 'host' && !net.conns.size) { net.heirs = heirs; net.mode = 'solo'; clearInterval(net.beat); this.onLost(net.room); } }, 1500); }

  who(k) { return typeof k !== 'string' ? null : k[0] === 'z' ? this.zoms[+k.slice(1)] : this.players.get(+k.slice(1)); }
  heldBy(k, h) { for (const o of this.objs.values()) if (o.held && o.held.k === k && (h === undefined || o.held.h === h)) return o; return null; }
  grip(k, h) { return this.grips.get(k + ':' + h); }
  dropAll(k) { for (const o of [...this.objs.values()]) if (o.held?.k === k) this.release(o, null); for (const g of [...this.grips.values()]) if (g.k === k || g.id === k) this.cast('let', { k: g.k, h: g.h }); }
  release(o, d) {
    const p = d && nums(d.p, 3) ? d.p : o.pos.toArray(), v = d && nums(d.v, 3) ? d.v.map(x => clamp(x, -18, 18)) : [rand(-1, 1), 1, rand(-1, 1)];
    p[0] = clamp(p[0], 0.7, W - 0.7); p[2] = clamp(p[2], 0.7, D - 1.2); p[1] = clamp(p[1], this.world.low(p[0], p[2], p[1] + 0.3) + 0.1, (this.map.lay?.y || 0) + 3);
    const by = o.held?.k; o.held = null; o.pos.fromArray(p); o.owner = 0; this.embody(o, v); o.body.setAngvel({ x: rand(-4, 4), y: rand(-4, 4), z: rand(-4, 4) }, true); o.thrown = { by, t: this.time };
    this.cast('free', { o: o.id, s: packBody(o.pos, o.quat), mag: o.mag | 0, res: o.res | 0 });
  }

  // Host only: something breaks in the hand. Its halves drop where they were, the far one thrown on by the swing.
  snap(me, o) {
    const f = fwd(me.face ?? me.yaw ?? 0), C = V(me.x, me.y + 0.2, me.pz), P = o.pos.clone(), Q = o.quat.clone(); this.cast('snap', { p: V(0, PIECES[o.kind] ? DEF[PIECES[o.kind][1]].off[1] - DEF[PIECES[o.kind][1]].half[1] : 0, 0).applyQuaternion(Q).add(P).toArray().map(r2) }); this.cast('gone', { o: o.id });
    (PIECES[o.kind] || []).forEach((k, i) => {
      const p = V(...DEF[k].off).applyQuaternion(Q).add(P), q = p.clone().sub(C), n = q.length() || 1; q.divideScalar(n); const h = this.world.ray(C.x, C.y, C.z, q.x, q.y, q.z, n + 0.1); if (h) p.copy(C).addScaledVector(q, Math.max(0.1, h.t - 0.1)); // never on the far side of a wall
      const b = this.spawn(k, p.toArray(), Q.toArray(), [f.x * (i ? 2.4 : 0.7) + rand(-0.4, 0.4), i ? 2.2 : 0.6, f.z * (i ? 2.4 : 0.7) + rand(-0.4, 0.4)]).body; b?.setAngvel({ x: rand(-5, 5), y: rand(-4, 4), z: rand(-5, 5) }, true);
    });
  }
  // Host only: decide requests.
  onAct(pid, t, d) {
    const me = this.players.get(pid); if (!me) return;
    if (t === 'shot') { if (!GUNS[d.k]) return; this.noise(d.p[0], d.p[2], GUNS[d.k].loud); this.cast('shot', d); return; }
    if (t === 'hit') return this.hurt(d);
    if (t === 'take') {
      const o = this.objs.get(d.o); if (!o || o.held || o.d.big || o.d.scrap || !me.alive || this.heldBy(me.key, d.h)) return;
      this.cast('held', { o: o.id, k: me.key, h: d.h ? 1 : 0 });
    } else if (t === 'drop') { const o = this.objs.get(d.o); if (o && o.held?.k === me.key) { o.mag = d.mag | 0; o.res = d.res | 0; this.release(o, d); } }
    else if (t === 'wear') { const o = this.objs.get(d.o); if (!o || o.held?.k !== me.key || !FRAIL[o.kind]) return; o.worn = (o.worn || 0) + 1; if (o.worn >= FRAIL[o.kind]) this.snap(me, o); }
    else if (t === 'load') { const o = this.objs.get(d.o); if (o && o.kind === 'ammo') this.cast('gone', { o: o.id }); }
    else if (t === 'heal') { const o = this.objs.get(d.o), h = o && HEAL[o.kind]; if (!h || o.held?.k !== me.key || !me.alive) return; me.hp = Math.min(100, me.hp + h.hp); this.cast('heal', { k: me.key, n: h.n, hp: Math.round(me.hp) }); this.cast('gone', { o: o.id }); }
    else if (t === 'oi') { const o = this.mover(d.o); if (!o?.body || !nums(d.i, 3)) return; if (d.b && o.d?.boom) { o.hot = (o.hot || 0) + 1; if (o.hot >= (o.kind === 'jerry' ? 1 : 2)) return this.boom(o); } this.cast('oi', { o: d.o, i: d.i.map(v => clamp(v, -60, 60)), p: nums(d.p, 3) ? d.p : undefined }); }
    else if (t === 'gate') this.gate(me, d);
    else if (t === 'door') this.doorHit(d);
    else if (t === 'grip') { if (!me.alive || !['o', 'd', 'c', 'b', 'w'].includes(d.t) || !nums(d.l, 3)) return; const g = { k: me.key, h: d.h ? 1 : 0, t: d.t, id: d.id, part: clamp(d.part | 0, 0, 5), l: d.l }; if (g.t === 'c' && !this.who(g.id)?.alive || g.t === 'o' && (!this.objs.get(g.id)?.body || this.objs.get(g.id).d.scrap) || g.t === 'd' && !this.doors[+String(g.id).slice(1)]) return; if (g.t === 'o' || g.t === 'd') this.mover(g.id).own = pid; this.cast('grip', g); }
    else if (t === 'let') { const g = this.grip(me.key, d.h ? 1 : 0); if (!g) return; const c = g.t === 'c' && this.who(g.id), v = nums(d.v, 3) ? d.v.map(x => clamp(x, -70, 70)) : null; this.cast('let', { k: me.key, h: g.h }); if (v && c?.alive) { this.cast('shove', { k: g.id, i: v }); } else if (v && (g.t === 'o' || g.t === 'd')) { this.cast('oi', { o: g.id, i: v }); const o = this.mover(g.id); o.thrown = { by: me.key, t: this.time }; } }
    else if (t === 'loose') { for (const g of [...this.grips.values()]) if (g.k[0] === 'z' && g.id === me.key) { const z = this.who(g.k); this.cast('let', { k: g.k, h: g.h }); if (z?.alive) { const dx = z.x - me.x, dz = z.pz - me.pz, l = Math.hypot(dx, dz) || 1; this.cast('shove', { k: z.key, i: [dx / l * 45, 5, dz / l * 45] }); z.noGrab = 1.6; z.biteT = 1.6; z.chew = 0; } } }
  }
  spawn(kind, p, q, v) { const id = this.nextObj++; this.cast('new', { id, kind, p: p.map(r3), q: q.map(r3), v: v.map(r2) }); return this.objs.get(id); }
  gate(who, d) {
    const g = this.world.gates[d.g]; if (!g) return; let fx = d.op; const s = g.ax ? Math.sign(who.x - g.x) || 1 : Math.sign(who.pz - g.z) || 1, side = g.ax ? [s, 0] : [0, s];
    const board = (q, v) => { const b = boardBox(g, q); return this.spawn('plank', [b[0] + v[0] * 0.12, b[1], b[2] + v[1] * 0.12], g.ax ? [0.5, 0.5, 0.5, 0.5] : [0, 0, 0.7071, 0.7071], [v[0] * 1.8, 0.8, v[1] * 1.8]); };
    const top = () => { if (d.q >= 0 && g.planks >> d.q & 1) return d.q; for (let q = 3; q >= 0; q--) if (g.planks >> q & 1) return q; return -1; }; // the board asked for, or else the highest
    if (d.op === 'pry') { const q = top(); if (q < 0) return; g.planks &= ~(1 << q); const o = board(q, side); this.cast('gate', { a: [g.id, g.planks, g.glass, g.marks || []], fx }); if (d.h !== undefined && !this.heldBy(who.key, d.h)) this.cast('held', { o: o.id, k: who.key, h: d.h ? 1 : 0 }); return; }
    if (d.op === 'put') { const o = this.heldBy(who.key, d.h); if (!o || o.kind !== 'plank') return; let q = 0; while (q < 4 && g.planks >> q & 1) q++; if (q > 3) return; g.planks |= 1 << q; g.ph = 0; this.cast('gone', { o: o.id }); }
    else if (d.op === 'dmg') {
      const n = clamp(+d.n || 0, 0, 300);
      if (g.planks && !d.gl) { g.ph = (g.ph || 0) + n; fx = 'knock'; if (g.ph >= 45) { g.ph = 0; const q = top(); g.planks &= ~(1 << q); board(q, [-side[0], -side[1]]); fx = 'break'; } }
      else if (g.glass) {
        g.gd = (g.gd ?? (g.glass === 1 ? GLASS / 2 : 0)) + n; g.glass = g.gd >= GLASS ? 0 : 1; fx = g.glass ? 'crack' : 'shatter'; if (!g.glass) { this.noise(g.x, g.z, 14); g.marks = []; }
        else { const m = nums(d.m, 3) ? d.m : [0, 0, 0], w = g.w / 2 - 0.03, h = g.h / 2 - 0.05; g.marks = [...(g.marks || []), [r3(clamp(m[0], -w, w)), r3(clamp(m[1], -h, h)), clamp(m[2], 0, 0.06), r2(Math.random())]].slice(-MARKS); }
      }
      else return;
    } else return;
    this.cast('gate', { a: [g.id, g.planks, g.glass, g.marks || []], fx, v: [-side[0], 0, -side[1]] });
  }
  // Where on a pane something hit: along it and up from its middle, and how big a hole it left.
  onPane(g, p, hole = 0) { return [r3(g.ax ? p.z - g.z : p.x - g.x), r3(p.y - g.y - 0.025 - g.h / 2), r3(hole)]; }
  doorHit(d) { const o = this.doors[d.d]; if (!o || o.off) return; o.hp -= clamp(+d.n || 0, 0, 300); this.cast('door', { d: o.id, hp: r2(o.hp), off: o.hp <= 0 ? 1 : 0, i: nums(d.i, 3) ? d.i.map(v => clamp(v, -80, 80)) : [0, 0, 0] }); }
  boom(o) {
    const p = o.pos.clone(), P = p.toArray(); this.cast('gone', { o: o.id }); this.cast('boom', { p: P.map(r2) }); this.noise(p.x, p.z, 45);
    for (const c of this.chars()) if (c.alive) { const h = c.ch.near(p); const d = Math.hypot(c.x - p.x, c.y - p.y, c.pz - p.z); if (d > 5.5 || !this.world.sees(p.x, p.y + 0.4, p.z, c.x, c.y, c.pz)) continue; const k = (1 - d / 5.5), part = h ? h.part : 1, l = h ? h.lp.map(r3) : [0, 0, -0.15]; this.hurt({ k: c.key, m: [[part, MK.BRUISE, ...l, 0.2, 0, 0, 0], [part, c.z ? MK.BLOOD : MK.BITE, ...l, r3(0.05 + k * 0.07), 0, 0, 0]], d: 190 * k * k, i: [(c.x - p.x) / d * 60 * k, 40 * k, (c.pz - p.z) / d * 60 * k], pt: part, fx: 'rip' }); }
    for (const g of this.world.gates) { const d = Math.hypot(g.x - p.x, g.z - p.z); if (Math.abs(g.y + 1 - p.y) > 2.6) continue; if (d < 6 && g.glass) { this.gate({ x: p.x, pz: p.z }, { g: g.id, op: 'dmg', gl: 1, n: 99 }); } if (d < 3.6) for (let i = 0; i < 4 && g.planks; i++) this.gate({ x: p.x, pz: p.z }, { g: g.id, op: 'dmg', n: 60 }); }
    for (const q of this.doors) { const d = q.pos.distanceTo(p); if (d < 3.6) this.doorHit({ d: q.id, n: 160 - d * 25 }); }
    for (const q of [...this.objs.values()]) if (q !== o && q.d.boom && !q.held && q.pos.distanceTo(p) < 3.4) setTimeout(() => { if (this.host && this.objs.get(q.id) === q) this.boom(q); }, rand(90, 300));
  }
  hurt(d) {
    const c = this.who(d.k); if (!c || !Array.isArray(d.m) || d.m.length > 6 || !d.m.every(m => nums(m, 9))) return;
    const imp = nums(d.i, 3) ? d.i.map(v => clamp(v, -90, 90)) : [0, 0, 0], part = clamp(d.pt | 0, 0, 5), dmg = clamp(+d.d || 0, 0, 400);
    if (c.alive) {
      if (c.z) { c.aware = 14; for (const h of HOLDS) { const g = this.grip(c.key, h); if (g && (dmg > 20 || (g.ow = (g.ow || 0) + dmg * 0.03) > 0.45)) this.cast('let', { k: c.key, h }); } }
      c.hp -= dmg;
    }
    this.cast('mk', { k: d.k, m: d.m, hp: Math.round(c.hp), i: imp.map(r2), pt: part, fx: d.fx, d: Math.round(dmg), kn: Number.isFinite(d.kn) ? clamp(d.kn, 0, BLOW.most) : undefined });
    if (c.alive && c.hp <= 0) { this.dropAll(c.key); this.cast('die', { k: d.k, i: imp.map(r2), pt: part }); }
  }

  // Everywhere: things that have happened.
  onCast(t, d) {
    const g = this.gfx;
    if (t === 'shot') { if (d.o !== this.me?.key) this.fireFx(d, this.host && d.o[0] === 'z'); }
    else if (t === 'mk') {
      const c = this.who(d.k); if (!c) return; c.hp = d.hp; const m0 = d.m[0], w = m0 ? c.ch.world(m0[0], m0.slice(2, 5)) : c.ch.c.clone(); for (const m of d.m) c.ch.mark(m);
      const n = V(...d.i).normalize();
      if (d.fx !== 'dull') { g.spray('blood', w.x, w.y, w.z, [n.x, n.y, n.z], d.fx === 'rip' ? 16 : d.fx === 'tear' ? 24 : d.fx === 'chew' ? 5 : 11); if (d.fx === 'tear') g.chunk(w.x, w.y, w.z, d.i, m0?.[5] || 0.05); if (Math.random() < 0.75) { const a = rand(-0.5, 0.5), dx = n.x + a, dz = n.z - a, l = Math.hypot(dx, dz, 0.2) || 1, h = this.world.ray(w.x, w.y, w.z, dx / l, -0.2 / l, dz / l, 2.8, true); if (h && !h.gate) g.decal(1, w.x + dx / l * h.t, w.y - 0.2 / l * h.t, w.z + dz / l * h.t, h.n, rand(0.3, 0.8)); } if (Math.random() < 0.6) g.decal(1, w.x + rand(-0.4, 0.4), this.world.low(w.x, w.z, w.y), w.z + rand(-0.4, 0.4), [0, 1, 0], rand(0.25, 0.65)); }
      play({ rip: 'rip', tear: 'rip', chew: 'chew', claw: 'claw' }[d.fx] || 'flesh', w.x, w.z);
      // The blow lands on that very limb. A bad one makes the legs give way for a moment.
      if (c.doll && !c.doll.kin && d.kn !== undefined) { // a thing in the hand: a light tap only shoves, a heavy one takes the legs away. What the limb cannot take goes into the trunk
        const k = Math.min(1, BLOW.limb / (d.kn || 1)), i = d.i; c.doll.hit(d.pt, i.map(v => v * k), xyz(w)); if (k < 1) c.doll.hit(1, i.map(v => v * (1 - k))); if (c.alive && d.kn > BLOW.fell) c.doll.stun = Math.max(c.doll.stun, Math.min(1.3, (c.z ? 0.1 : 0.02) + (d.kn - BLOW.fell) * (c.z ? 0.012 : 0.004)));
      } else if (c.doll && !c.doll.kin) { c.doll.hit(d.pt, d.i, xyz(w)); if (c.alive) c.doll.stun = Math.max(c.doll.stun, d.d > 16 ? Math.min(1.3, (c.z ? 0.12 : 0.02) + d.d * (c.z ? 0.007 : 0.004)) : 0); }
    } else if (t === 'shove') { const c = this.who(d.k); if (c?.doll && !c.doll.kin) { c.doll.hit(1, d.i); c.doll.stun = Math.max(c.doll.stun, 0.18); } if (c) play('thud', c.x, c.pz, 0.6); }
    else if (t === 'die') this.kill(this.who(d.k), d.i, d.pt);
    else if (t === 'heal') { const c = this.who(d.k); if (!c) return; c.hp = d.hp; const bad = [MK.HOLE, MK.BITE]; for (let i = 0; i < d.n; i++) { let j = c.ch.marks.findIndex(m => bad.includes(m[1])); if (j < 0) j = c.ch.marks.length - 1; if (j >= 0) c.ch.marks.splice(j, 1); } c.ch.sync(); play('grab', c.x, c.pz); }
    else if (t === 'held') { const o = this.objs.get(d.o), c = this.who(d.k); if (!o || !c) return; this.disembody(o); o.held = { k: d.k, h: d.h }; o.fly = 0.16; o.from = o.vp.clone(); o.fromQ = o.vq.clone(); c.arms[d.h].reach = 0.15; play('grab', c.x, c.pz); }
    else if (t === 'free') { const o = this.objs.get(d.o); if (!o) return; o.held = null; o.mag = d.mag; o.res = d.res; if (!this.host) { unpackBody(d.s, o.pos, o.quat); o.owner = 0; if (!o.body) this.embody(o); } }
    else if (t === 'snap') { for (let i = 0; i < 3; i++) g.spray('wood', d.p[0], d.p[1], d.p[2], [rand(-1, 1), 0.6, rand(-1, 1)], 12); play('crack', d.p[0], d.p[2]); }
    else if (t === 'gone') { const o = this.objs.get(d.o); if (o) this.delObj(o); }
    else if (t === 'new') this.addObj(d.id, d.kind, d.p, d.q, d.v);
    else if (t === 'oi') { const o = this.mover(d.o); if (o?.body && !o.kin) { const m = o.body.mass(), i = V(...d.i).clampLength(0, m * 9); d.p ? o.body.applyImpulseAtPoint(xyz(i), { x: d.p[0], y: d.p[1], z: d.p[2] }, true) : o.body.applyImpulse(xyz(i), true); } }
    else if (t === 'grip') { this.grips.set(d.k + ':' + d.h, { ...d, T: 0, far: 0, pull: 0 }); const c = this.who(d.k); if (c) play('grab', c.x, c.pz); if (d.t === 'o' || d.t === 'd') this.own(this.mover(d.id), d.k[0] === 'p' ? +d.k.slice(1) : 0); }
    else if (t === 'let') this.grips.delete(d.k + ':' + d.h);
    else if (t === 'gate') {
      const q = this.world.gates[d.a[0]]; [, q.planks, q.glass, q.marks] = d.a; this.world.refresh(q); for (const o of this.objs.values()) if (o.body && !o.kin && Math.hypot(o.pos.x - q.x, o.pos.z - q.z) < 2) o.body.wakeUp();
      play({ put: 'wood', knock: 'wood', break: 'crack', pry: 'crack', crack: 'glass1', shatter: 'glass' }[d.fx] || 'wood', q.x, q.z);
      if (d.fx === 'shatter') g.shatter(q, d.v); else if (d.fx === 'crack') { const m = d.a[3].at(-1); if (m) g.spray('dust', q.x + (q.ax ? 0 : m[0]), q.y + 0.025 + q.h / 2 + m[1], q.z + (q.ax ? m[0] : 0), d.v, 7); } else g.spray('wood', q.x, q.y + 1.2, q.z, [0, 0.2, 0], d.fx === 'break' ? 16 : 6);
    } else if (t === 'door') { const o = this.doors[d.d]; o.hp = d.hp; play(d.off ? 'crack' : 'wood', o.pos.x, o.pos.z); g.spray('wood', o.pos.x, o.pos.y, o.pos.z, [0, 0.2, 0], d.off ? 20 : 6); if (d.off) this.world.unhinge(o); if (!o.kin) o.body.applyImpulse({ x: d.i[0], y: d.i[1], z: d.i[2] }, true); }
    else if (t === 'boom') {
      const p = V(...d.p); play('boom', p.x, p.z); g.flash(p.x, p.y + 0.6, p.z, [4.5, 2.6, 1], 13, 0.45); g.spray('fire', p.x, p.y + 0.3, p.z, [0, 0.7, 0], 90); g.spray('dust', p.x, p.y, p.z, [0, 0.4, 0], 50); g.decal(3, p.x, this.world.low(p.x, p.z, p.y), p.z, [0, 1, 0], 4.6); this.shake = Math.max(0, 1 - this.eye.distanceTo(p) / 18);
      for (const o of [...this.objs.values(), ...this.doors]) if (o.body && !o.kin) { const r = o.pos.clone().sub(p), l = r.length(); if (l > 6) continue; const k = (1 - l / 6) * 9 * o.body.mass(); r.divideScalar(l || 1); o.body.applyImpulse({ x: r.x * k, y: (r.y + 0.5) * k * 0.7, z: r.z * k }, true); }
      for (const c of this.dead) if (c.doll) { const r = c.doll.pos[1].clone().sub(p), l = r.length(); if (l < 5) c.doll.hit(1, [r.x / l * 90, 60, r.z / l * 90]); }
    } else if (t === 'join') { const p = this.addPlayer(d.pid, d.look, { x: d.x, z: d.z }); p.ch.marks = d.marks; p.ch.sync(); if (!d.alive) { p.alive = false; p.doll.dispose(); p.doll = null; p.ch.mesh.visible = false; } this.ui(); }
    else if (t === 'leave') { this.removePlayer(d.pid); this.ui(); }
    else if (t === 'groan') { const z = this.zoms[d.z]; if (z) play('groan', z.x, z.pz); }
    else if (t === 'burst') { play('glass1', d.p[0], d.p[2]); g.spray('dust', ...d.p, [0, 0.3, 0], 14); }
    else if (t === 'round') {
      const ps = [...this.players.values()].map(p => [p.pid, p.look, p.ghost]), mine = this.me.pid; this.build(d.seed, d.map, d.n); this.players.clear();
      for (const [pid, look, ghost] of ps) this.addPlayer(pid, look, null, pid === mine).ghost = ghost; this.spec = null; this.deadT = 0; $('win').hidden = true; this.arrive();
    } else if (t === 'more') this.more(clamp(d.n | 0, 0, ZOMBIES + EXTRA * 9));
    else if (t === 'win') { $('win').hidden = false; $('winText').textContent = d.pid === this.me.pid ? 'You win' : 'Last one standing wins'; const w = this.world; setTimeout(() => { if (this.playing && this.world === w) $('fade').classList.add('on'); }, 4200); }
    else if (t === 'lost') $('fade').classList.add('on');
    else if (t === 'clear') this.toast('Every zombie is dead. Last player standing wins.');
  }
  kill(c, imp, part) {
    if (!c || !c.alive) return; c.alive = false; c.hp = 0; for (const [k, g] of this.grips) if (g.k === c.key || g.id === c.key) this.grips.delete(k);
    c.doll.limp(); c.doll.hit(part ?? 1, (imp || [0, 0, 0]).map(v => v * 0.6)); c.deadAt = this.time; this.dead.push(c); this.gfx.decal(1, c.x, this.world.low(c.x, c.pz, c.y), c.pz, [0, 1, 0], rand(0.8, 1.2)); play('thud', c.x, c.pz);
    if (c === this.me) { this.deadT = 0.01; this.spec = null; }
  }

  // ---- per-frame
  tick(dt) {
    dt = Math.min(dt, 0.1); this.time += dt; loom();
    if (!this.playing) return this.menuTick(dt);
    readInput(); const me = this.me;
    if (this.host) this.hostTick(dt);
    for (const p of this.players.values()) if (p !== me) this.remote(p, dt);
    if (me.alive) this.steer(me, dt);
    this.physics(dt); if (me.alive) { this.camera(me, dt); for (let i = 0; i < 2; i++) this.hand(me, i, dt); if (input.grab || input.grabbing) this.grabAny(me, input.grab); for (let i = 0; i < 2; i++) me.arms[i].on = !!input.arm[i]; this.kicks(me, dt); } else this.spectate(dt);
    this.stepBullets(dt); this.sync(dt); this.draw(dt); this.hud(); endInput();
    if (this.wait && !--this.wait) { $('fade').classList.remove('on'); this.title(); }
  }
  menuTick(dt) {
    readInput(); endInput(); const me = this.me, c = me.ctl; this.spin += dt; const s = Math.sin(this.spin * 0.9); me.yaw = Math.PI + 0.2 + (this.turn || 0); c.yaw = me.yaw; c.wx = c.wz = 0;
    c.arms = [null, null]; c.look = 0.04 * s; this.physics(dt); me.ch.u.uHide.value = 0;
    const cam = this.gfx.cam, w = innerWidth, h = innerHeight, tall = w < h * 1.05, { x, z } = this.map.menu; cam.fov = tall ? 58 : 40; cam.position.set(x, 1.25, z + (tall ? 4.4 : 4)); cam.lookAt(x, tall ? 0.8 : 0.98, z);
    cam.setViewOffset(w, h, tall ? 0 : w * 0.2, tall ? h * 0.15 : 0, w, h); cam.updateProjectionMatrix(); this.draw(dt);
  }

  // ---- physics. Fixed steps; the picture is blended between the last two.
  physics(dt) {
    this.acc = Math.min(this.acc + dt, DT * 4); const live = this.chars().filter(c => c.doll && !c.still && !c.doll.off && !c.doll.parked), mv = [...this.objs.values(), ...this.doors].filter(o => o.body);
    while (this.acc >= DT) {
      this.acc -= DT; for (const c of live) { c.doll.save(); if (!c.alive) continue; if (c.doll.kin) this.follow(c); else c.doll.drive(DT, c.ctl); }
      for (const o of mv) { o.p0.copy(o.pos); o.q0.copy(o.quat); if (o.kin) { const k = 1 - Math.exp(-DT * 15); t0.copy(o.pos).lerp(o.tp, k); q0.copy(o.quat).slerp(o.tq, k); if (o.pos.distanceToSquared(o.tp) > 1e-6 || Math.abs(o.quat.dot(o.tq)) < 0.99999) { o.body.setNextKinematicTranslation(xyz(t0)); o.body.setNextKinematicRotation(q0); } } }
      this.pull(live, mv); this.world.w.step(undefined, HOOKS);
      for (const c of live) c.doll.read(); for (const o of mv) if (o.kin || !o.body.isSleeping()) { const p = o.body.translation(), r = o.body.rotation(); o.pos.set(p.x, p.y, p.z); o.quat.set(r.x, r.y, r.z, r.w); if (p.y < -3 && !o.kin) { o.body.setTranslation({ x: this.map.spawns[0].x, y: 1, z: this.map.spawns[0].z }, true); o.body.setLinvel({ x: 0, y: 0, z: 0 }, true); } }
    }
    const k = this.acc / DT; for (const c of live) this.view(c, k, dt);
    for (const o of mv) { o.mat.compose((o.vp ||= V()).copy(o.p0).lerp(o.pos, k), (o.vq ||= new T.Quaternion()).copy(o.q0).slerp(o.quat, k), S1); if (this.host && !o.kin && this.playing) this.collide(o); if (o.door) this.creak(o); }
    for (const o of this.objs.values()) if (o.held) this.carry(o, dt);
    if (this.me?.doll && this.playing) for (const i of [0, 1]) { const o = this.heldBy(this.me.key, i); const m = o && HEFT[o.kind] || 0; this.me.doll.weigh(i, m ? o.d : null, HAND_Z, m); } // guns stay out of it, so aiming is as it was
    this.panes(live); this.bury();
  }
  view(c, k, dt) {
    const d = c.doll, m = d.pos[1]; for (let i = 0; i < 6; i++) { c.vp[i].copy(d.p0[i]).lerp(d.pos[i], k); c.vr[i].copy(d.r0[i]).slerp(d.rot[i], k); }
    if (!(m.y > -3) && this.mine(c) && c.alive) { console.warn('lost body', c.key, m.toArray().map(r2).join(), d.p0[1].toArray().map(r2).join(), d.cv.length()); d.dispose(); const s = c.z ? this.den(c.id) : this.map.spawns[c.pid % 10]; this.body(c, s.x, s.z); return; }
    c.x = d.com.x; c.y = d.com.y; c.pz = d.com.z; c.vx = d.cv.x; c.vz = d.cv.z; c.ch.pose(c.vp, c.vr, c.scale, this.world.low(c.x, c.pz, c.y));
    // footsteps and falls, heard from how the feet and trunk move
    if (!c.alive) return; for (let i = 0; i < 2; i++) { const y = d.foot(i, t0).y, on = y < 0.09 + this.world.low(t0.x, t0.z, c.y) && !d.tuck[i]; c.air ||= [0, 0]; if (on && c.air[i] > 0.13 && this.playing) play('step', c.x, c.pz, c === this.me ? 0.6 : 0.9); c.air[i] = on ? 0 : c.air[i] + dt; }
    const low = m.y - this.world.low(c.x, c.pz, c.y) < 0.5; if (low && !c.low && this.playing) play('thud', c.x, c.pz, 0.8); c.low = low;
  }
  snapTo(c) { const d = c.doll, n = c.net; for (let i = 0; i < 6; i++) { place(i, n.p, n.r, c.scale, t0, n.b); d.bodies[i].setTranslation(xyz(t0), true); d.bodies[i].setRotation(n.r[i], true); } d.read(); d.save(); }
  follow(c) {
    const n = c.net, d = c.doll; if (!n.got) return; if (d.pos[1].distanceToSquared(n.p) > 9) return this.snapTo(c); const k = 1 - Math.exp(-DT * 14); c.fr ||= n.r.map(r => r.clone()); for (let i = 0; i < 6; i++) c.fr[i].copy(d.rot[i]).slerp(n.r[i], k); t1.copy(d.pos[1]).lerp(n.p, k); c.fb ||= [0, 0]; for (let i = 0; i < 2; i++) c.fb[i] += (n.b[i] - c.fb[i]) * k;
    for (let i = 0; i < 6; i++) { place(i, t1, c.fr, c.scale, t0, c.fb); d.bodies[i].setNextKinematicTranslation(xyz(t0)); d.bodies[i].setNextKinematicRotation(c.fr[i]); }
  }
  // Hands that hold something pull on it with a spring, and it pulls back just as hard.
  pull(live, mv) {
    if (this.forced) for (const b of this.forced) if (b.isValid()) { b.resetForces(false); b.resetTorques(false); } for (const c of live) { c.doll.load.set(0, 0, 0); c.doll.led = false; } const slick = new Set(); const F = this.forced = new Set(), P = (b, l) => t3.set(...l).applyQuaternion(q0.copy(b.rotation())).add(b.translation());
    for (const [key, g] of this.grips) {
      const c = this.who(g.k); if (!c?.doll || !c.alive) { this.grips.delete(key); continue; } const jaw = g.h === 2, arm = c.doll.bodies[jaw ? 0 : 2 + g.h], hl = jaw ? MOUTH.map(v => v * c.scale) : [0, 0, HAND_Z * c.scale], H = P(arm, hl).clone(), hv = arm.velocityAtPoint(xyz(H)); let b = null, Q, qv = { x: 0, y: 0, z: 0 };
      if (g.t === 'c') { const o = this.who(g.id); if (!o?.doll || !o.alive) { this.grips.delete(key); continue; } b = o.doll.bodies[g.part]; Q = P(b, g.l.map(v => v * o.scale)); } else if (g.t === 'o' || g.t === 'd') { b = this.mover(g.id)?.body; if (!b) { this.grips.delete(key); continue; } Q = P(b, g.l); } else Q = t3.set(...g.l);
      if (b) qv = b.velocityAtPoint(xyz(Q)); g.T += DT; const z = c.z, haul = !z && (g.t === 'o' || g.t === 'c'), max = Math.min(1, 0.25 + g.T * 2.2) * (jaw ? 95 : z ? BAL.grab * STRONG : haul ? g.t === 'c' && !this.who(g.id).doll?.up ? BAL.low * STRONG : BAL.grab * STRONG : g.t === 'w' && c === this.me && input.grabbing ? CLIMB.max : 330 * STRONG), firm = g.t === 'w' && c === this.me && input.grabbing, kp = haul ? BAL.gk : firm ? CLIMB.k : 700, kd = haul ? BAL.gd : firm ? CLIMB.d : 24, f = V(Q.x - H.x, Q.y - H.y, Q.z - H.z), l = f.length(); f.multiplyScalar(kp); f.x += (qv.x - hv.x) * kd; f.y += (qv.y - hv.y) * kd; f.z += (qv.z - hv.z) * kd;
      f.clampLength(0, max); if (haul) { const o = g.t === 'c' ? this.who(g.id) : this.mover(g.id); slick.add(o); this.link(g, c.doll, arm, hl, b, g.t === 'c' ? g.l.map(v => v * o.scale) : g.l, max, o.doll ? o.doll.up ? 200 * BAL.gv : max : carry(o) ? max : o.d.mass * 9.8 * BAL.gv * LIFT); }
      const o = !haul ? null : g.t === 'c' ? this.who(g.id) : this.mover(g.id), both = this.grips.get(g.k + ':' + (1 - g.h)), n = both && both.id === g.id ? 2 : 1;
      if (!haul || !o.doll && carry(o)) c.doll.load.add(f); else if (o.doll?.up) c.doll.bear(f, c.ctl, BAL.bp, n, BAL.bi); else c.doll.bear(f, c.ctl, o.doll ? BAL.bd * BAL.slip * 490 : BAL.bo * grit(o) * o.d.mass * 9.8, n);
      // Someone taken hold of feels the tug the way the other walks, and goes along with it.
      if (g.t === 'c') { const d = this.who(g.id).doll; if (haul) { d.bear(f.clone().negate(), { wx: -c.ctl.wx, wz: -c.ctl.wz }, BAL.bp, n, BAL.bi); d.led = true; } else d.load.sub(f); }
      if (!haul && arm.isDynamic()) { arm.addForceAtPoint(xyz(f), xyz(H), true); F.add(arm); } if (!haul && b?.isDynamic()) { b.addForceAtPoint({ x: -f.x, y: -f.y, z: -f.z }, xyz(Q), true); F.add(b); } g.l_ = l; g.at = [Q.x, Q.y, Q.z];
      const boss = z ? this.host : c === this.me; if (!boss) continue;
      g.far = l > (g.T < 0.6 ? 1.5 : jaw ? 0.42 : z ? FIRM.z : haul ? FIRM.haul : FIRM.far) ? g.far + DT : 0; if (g.ow) g.ow = Math.max(0, g.ow - DT * 0.8); if (g.far > (jaw ? 0.12 : FIRM.time)) { this.act2(g); continue; }
      // A hold on a body slips: straining it wears it out, hard strain quickly, and a rest lets it firm up again.
      if (g.t === 'c' && g.T > 0.5 && !g.yank) { const load = l * kp / max * (haul ? 0.5 : 1); g.slip = Math.max(0, (g.slip || 0) + DT * (jaw ? load > 0.8 ? Math.min(load - 0.6, 1.6) * 1.5 : -0.8 : load > FIRM.load ? Math.min(load - 0.6, 1.6) * FIRM.rate : -0.8)); if (g.slip > (jaw ? 0.45 : FIRM.most)) { this.act2(g); this.slipped = (this.slipped || 0) + 1; if (z) { if (jaw) { c.biteT = rand(0.6, 1.1); c.chew = 0; } else if (c.hands) Object.assign(c.hands[g.h], { m: 0, t: 0, rake: 1 }); } continue; } }
      if (g.t === 'b' && g.T > 0.3) { const q = this.world.gates[g.id]; if (!(q.planks >> g.part & 1)) { this.act2(g); continue; } g.pull += DT * Math.max(0, f.length() - 40) / 240; if (g.pull > 0.55) { this.act2(g); this.act('gate', { g: g.id, op: 'pry', q: g.part, h: g.h }); } }
    }
    for (const [g, k] of this.links) if (this.grips.get(g.k + ':' + g.h) !== g) { this.unlink(k); this.links.delete(g); }
    this.slide(slick);
  }
  // A person dragging something holds it with a spring in the physics engine itself, which stays steady whatever it
  // weighs. A force added from outside every step shook light things loose and threw both of them over.
  // It lifts only part of the weight (lift, newtons), so things slide along instead of being hugged off the floor.
  link(g, d, arm, hl, b, l, max, lift) {
    let k = this.links.get(g); if (k && (k.arm !== arm || k.b !== b || !k.j.isValid())) { this.unlink(k); k = null; }
    if (!arm.isDynamic() && !b.isDynamic()) return; const fresh = !k;
    if (!k) { const j = this.world.w.createImpulseJoint(R.JointData.generic({ x: l[0], y: l[1], z: l[2] }, { x: hl[0], y: hl[1], z: hl[2] }, { x: 1, y: 0, z: 0 }, 0), b, arm, true); j.setContactsEnabled(true); k = { j, arm, b, max: -1, free: [] }; this.links.set(g, k);
      // A wide thing dragged along would trip the feet that brace against it, so it lets its own carrier's legs by.
      if (g.t === 'o' && !carry(this.mover(g.id))) for (const x of [4, 5]) { const n = this.world.w.createImpulseJoint(R.JointData.generic({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, 0), b, d.bodies[x], true); n.setContactsEnabled(false); k.free.push(n); } }
    if (Math.abs(max - k.max) > 1 || lift !== k.lift) { k.max = max; k.lift = lift; for (const x of [0, 1, 2]) { if (fresh) { k.j.rawSet.jointConfigureMotorModel(k.j.handle, x, 1); k.j.rawSet.jointConfigureMotorPosition(k.j.handle, x, 0, BAL.gk, BAL.gd); } k.j.rawSet.jointSetMotorMaxForce(k.j.handle, x, x === 1 ? Math.min(max, lift) : max); } }
  }
  // Friction of whatever is being dragged, put back when it is let go.
  unlink(k) { for (const j of [k.j, ...k.free]) if (j.isValid()) this.world.w.removeImpulseJoint(j, true); }
  slide(now) {
    const was = this.slick || new Set(), set = (o, k) => { if (!o) return; const cols = o.doll ? o.doll.up && k < 1 ? [] : o.doll.cols : o.body && !o.door ? [o.body.collider(0)] : []; for (const c of cols) if (c?.isValid()) c.setFriction(k); };
    for (const o of now) if (!was.has(o) || o.doll && o.doll.up !== o.wasUp) { set(o, o.doll ? o.doll.up ? 1 : BAL.slip : grit(o)); if (o.doll) o.wasUp = o.doll.up; } for (const o of was) if (!now.has(o) && (!o.doll || o.doll.bodies.length)) set(o, o.doll ? 1 : 0.9); this.slick = now;
  }
  act2(g) { if (g.gone) return; g.gone = true; if (g.k[0] === 'z') this.cast('let', { k: g.k, h: g.h }); else this.act('let', { h: g.h }); }
  // Bodies and thrown things that go through a window break it.
  panes(live) {
    const loose = []; if (this.host) for (const o of this.objs.values()) if (o.body && !o.kin && !o.d.scrap && ((o.sp || 0) > 0.05 || !o.body.isSleeping())) loose.push(o);
    for (const g of this.world.gates) if (g.glass && !(g.gt > this.time)) {
      const near = (p, r) => Math.abs((g.ax ? p.x - g.x : p.z - g.z)) < r && Math.abs(g.ax ? p.z - g.z : p.x - g.x) < g.w / 2 + 0.1 && p.y < g.y + g.h && p.y > g.y;
      for (const c of live) if (c.alive && this.mine(c) && Math.hypot(c.x - g.x, c.pz - g.z) < 2) { let v = 0, i = -1; c.doll.bodies.forEach((b, n) => { if (near(c.doll.pos[n], n === 1 ? 0.36 : n < 2 ? 0.3 : 0.62)) { const l = b.linvel(), s = Math.abs(g.ax ? l.x : l.z); if (s > v) { v = s; i = n; } } }); const sp = Math.abs(g.ax ? c.pvx || 0 : c.pvz || 0); if (Math.max(v * 0.55, sp) > 2.3) { g.gt = this.time + 0.35; if (c.z) this.gate(c, { g: g.id, op: 'dmg', gl: 1, n: 16, m: this.onPane(g, c.doll.pos[i < 0 ? 1 : i]) }); else { this.act('gate', { g: g.id, op: 'dmg', gl: 1, n: sp > 2.8 ? 40 : 16, m: this.onPane(g, c.doll.pos[i < 0 ? 1 : i]) }); } } }
      for (const o of loose) if (near(o.pos, 0.2 + o.d.rad)) { const l = o.body.linvel(), s = Math.abs(g.ax ? l.x : l.z), was = o.sp || 0; if (Math.max(s, was) * Math.sqrt(o.d.mass) > 4.6) { g.gt = this.time + 0.3; this.gate({ x: g.ax ? g.x - Math.sign(l.x || 1) : g.x, pz: g.ax ? g.z : g.z - Math.sign(l.z || 1) }, { g: g.id, op: 'dmg', gl: 1, n: o.d.mass > 2 ? 40 : 16, m: this.onPane(g, o.pos) }); } }
    }
    for (const c of live) { c.pvx = lerp(c.pvx || 0, c.vx, 0.25); c.pvz = lerp(c.pvz || 0, c.vz, 0.25); }
  }
  // Fast loose things hurt whoever they meet; bottles burst and a clatter draws zombies.
  collide(o) {
    if (o.door) return; const l = o.body.linvel(), v = Math.hypot(l.x, l.y, l.z), was = o.sp || 0; o.sp = v; if (was < 3.2 && v < 3.2) return; const th = o.thrown;
    if (was - v > 2.2 && !(o.nt > this.time)) { o.nt = this.time + 0.4; this.noise(o.pos.x, o.pos.z, 5 + was); if (o.kind === 'bottle') { this.cast('burst', { o: o.id, p: o.pos.toArray().map(r2) }); this.cast('gone', { o: o.id }); return; } play(o.d.mat === M.METAL ? 'metal' : 'wood', o.pos.x, o.pos.z, 0.5); }
    if (was < 4.4 || o.hitT > this.time || o.d.scrap) return; for (const c of this.chars()) if (c.alive && !(th && th.by === c.key && this.time - th.t < 0.6) && Math.hypot(c.x - o.pos.x, c.pz - o.pos.z) < 1.3) { const h = c.ch.near(o.pos); if (!h || h.d > o.d.half[0] + 0.12) continue; o.hitT = this.time + 0.5; const L = h.lp.map(r3), cut = MELEE[o.kind]?.kind === 3 || o.kind === 'bottle'; this.hurt({ k: c.key, m: [[h.part, cut ? MK.SLASH : MK.BRUISE, ...L, 0.11, 0, 1, 0]], d: Math.min(60, Math.sqrt(MELEE[o.kind] ? Math.min(o.d.mass, 2.2) : o.d.mass) * was * (cut ? 3 : 1.2)), i: [l.x * o.d.mass * 0.8, 2, l.z * o.d.mass * 0.8], pt: h.part, fx: cut ? undefined : 'dull' }); break; }
  }
  creak(d) { if (d.off || d.kin) return; const w = Math.abs(d.body.angvel().y); if (w > 0.9 && !(d.ct > this.time)) { d.ct = this.time + 0.9; play('door', d.pos.x, d.pos.z, 0.7); } }
  carry(o, dt) {
    const c = this.who(o.held.k); if (!c || !c.alive) { if (this.host) this.release(o, null); return; } const g = o.d.grip; o.mat.multiplyMatrices(c.ch.mats[2 + o.held.h], new T.Matrix4().makeTranslation(-g[0], -g[1], HAND_Z - g[2])); o.mat.decompose(o.vp, o.vq, t2);
    if (o.fly > 0) { o.fly -= dt; const k = clamp(o.fly / 0.16, 0, 1); o.vp.lerp(o.from, k); o.vq.slerp(o.fromQ, k); o.mat.compose(o.vp, o.vq, S1); } o.pos.copy(o.vp); o.quat.copy(o.vq);
  }
  // Corpses stop being simulated once they have settled.
  // The dead stay solid for the whole round. Once they lie still, with nobody and nothing moving near, they are parked.
  bury() {
    if (!this.dead.length) return; const busy = []; for (const c of this.chars()) if (c.doll && !c.still && !c.doll.off && !c.doll.parked && c.doll.cv.length() > 0.25) busy.push(c); const loose = []; for (const o of this.objs.values()) if (o.body && !o.d.scrap && (o.kin ? o.pos.distanceToSquared(o.tp) > 1e-4 : !o.body.isSleeping() && (o.sp || 0) > 0.4)) loose.push(o.pos);
    for (const c of this.dead) { const d = c.doll; if (!d) continue; const m = d.pos[1], near = busy.some(q => q !== c && Math.hypot(q.x - m.x, q.pz - m.z) < 1.45 && Math.abs(q.doll.pos[1].y - m.y) < 1.8) || loose.some(p => p.distanceToSquared(m) < 2.2);
      if (d.parked) { if (near) d.park(false); } else { c.lain = !near && d.cv.length() < (this.time - c.deadAt > 14 ? 0.35 : 0.1) ? (c.lain || 0) + 1 : 0; if (c.lain > 40) { c.lain = 0; d.park(true); } } }
  }

  // ---- you
  steer(me, dt) {
    if (input.limp) me.limp = !me.limp; me.ctl.limp = !!me.limp; // the Ragdoll button: no balance and no getting up until it is pressed again
    const held = [0, 1].map(i => this.heldBy(me.key, i)), c = me.ctl, tight = [...this.grips.values()].some(g => g.id === me.key && g.k[0] === 'z');
    this.gaze(me, dt); const body = me.doll.yaw, busy = input.use.some(Boolean) || input.arm.some(Boolean) || input.leg.some(Boolean) || me.arms.some(a => a.want > 0 || a.sw);
    // me.yaw is where the camera looks, me.face where the body does. The body turns to where it walks, and
    // only turns to where you look when you are using your hands or feet, or looking out of its eyes.
    me.aimT = busy ? 1.1 : Math.max(0, (me.aimT || 0) - dt); const mag = Math.min(1, Math.hypot(input.move, input.strafe)), sa = Math.atan2(input.strafe, input.move);
    // Which way is "forward" is settled when the stick is pushed. Circling the camera afterwards does not
    // steer: the body walks on, and takes a new heading once the stick itself goes another way.
    if (this.first || me.aimT > 0 || mag < 0.05 || me.steer === undefined || Math.abs(wrapAngle(sa - me.sa)) > 0.6) { me.steer = me.yaw; me.sa = sa; }
    const going = wrapAngle(me.steer - sa), gs = [0, 1].map(h => this.grip(me.key, h)).filter(q => q?.at).map(q => { const o = q.t === 'o' ? this.mover(q.id)?.pos : q.t === 'c' ? this.who(q.id)?.doll?.com : null; return o ? [o.x, o.z] : [q.at[0], q.at[2]]; }), gx = gs.reduce((a, q) => a + q[0], 0) / gs.length, gz = gs.reduce((a, q) => a + q[1], 0) / gs.length; // face the middle of what the hands hold
    me.face ??= me.yaw; if (!me.doll.up || me.doll.fresh) me.face = body; let to = me.face; if (gs.length) to = Math.hypot(gx - me.x, gz - me.pz) < 0.2 ? me.face : Math.atan2(-(gx - me.x), -(gz - me.pz)); else if (this.first || me.aimT > 0) to = me.yaw; else if (mag > 0.05) to = going;
    me.face = wrapAngle(me.face + clamp(wrapAngle(to - me.face), -10 * dt, 10 * dt)); const f = fwd(me.face), off = wrapAngle(me.yaw - me.face); let dir = going, sp;
    // Changing direction it walks round in a curve, slowing down for sharp turns, instead of stepping sideways.
    if (to === going) { const t = wrapAngle(going - body); dir = body + clamp(t, -NIMBLE.curve, NIMBLE.curve); sp = mag * lerp(NIMBLE.least, 2.6, clamp(1.12 - Math.abs(t) * NIMBLE.sharp, 0, 1)); } else { const fr = Math.cos(wrapAngle(going - me.face)); sp = mag * (fr > 0 ? lerp(1.6, 2.6, fr) : lerp(1.6, 1.4, -fr)); }
    c.yaw = me.face; c.look = me.pitch * 0.8; c.turn = lerp(c.turn || 0, Math.abs(off) < 2 ? clamp(off, -1, 1) * (mag > 0.05 ? 0.4 : 0.75) : 0, 1 - Math.exp(-dt * 10)); { const m = held.reduce((n, o) => n + (o && HEFT[o.kind] || 0), 0); sp *= 1 - Math.max(0, m - 1) * 0.04; } c.wx = -Math.sin(dir) * sp; c.wz = -Math.cos(dir) * sp;
    if (tight) { me.struggle += dt * (Math.abs(input.move) + Math.abs(input.strafe) + Math.min(2, Math.abs(input.lookX) * 12) + input.arm.filter(Boolean).length * 0.4); if (me.struggle > 1.7) { me.struggle = 0; this.act('loose', {}); } } else me.struggle = Math.max(0, me.struggle - dt);
    // what the camera points at
    const cam = this.gfx.cam, d = fwd(me.yaw, me.pitch), s = (this.first ? this.eye : this.piv || this.eye).clone().addScaledVector(d, 0.25), wh = this.world.ray(s.x, s.y, s.z, d.x, d.y, d.z, 60); let t = wh ? wh.t : 60;
    for (const e of this.chars()) if (e !== me && e.alive) { const h = e.ch.ray(s, d, t); if (h) t = h.t; } const aim = s.addScaledVector(d, Math.max(t, 1.3)); me.aim = aim;
    c.arms = [0, 1].map(i => this.arm(me, i, aim, held[i], dt));
    if ((input.jump || input.jumping && me.doll.cv.y > -0.5) && me.doll.spring(JUMP)) play('swing', me.x, me.pz, 0.4);
    // legs: up on the stick lifts the leg forward, sideways swings it out
    const L = input.leg; c.legs = L[0] || L[1] ? L.map(l => { if (!l) return null; const a = clamp(Math.hypot(l.x, l.y), 0, 1) * 1.75; return V(0, -Math.cos(a), 0).addScaledVector(f, Math.sin(a) * l.y / (Math.hypot(l.x, l.y) || 1)).addScaledVector(V(-f.z, 0, f.x), Math.sin(a) * l.x / (Math.hypot(l.x, l.y) || 1)).normalize(); }) : null;
  }
  // Turning, tilting and zooming the camera. It answers to you alone, never to how the body moves.
  gaze(me, dt) {
    me.yaw = wrapAngle(me.yaw - input.lookX - input.turn * 2.5 * dt); me.pitch = clamp(me.pitch - input.lookY, -1.35, 1.25);
    if (input.cam) { if (this.zoom) { this.back = this.zoom; this.zoom = 0; } else this.zoom = this.back || 3; }
    if (input.zoom) { const z = this.zoom || (input.zoom > 0 ? NEAR : 0), n = z * Math.exp(input.zoom * 0.16) + input.zoom * 0.05; this.zoom = n < NEAR ? 0 : Math.min(FAR_, n); }
    this.first = !this.zoom;
  }
  arm(me, i, aim, held, dt) {
    const a = me.arms[i], st = input.arm[i], gun = held && GUNS[held.kind], weapon = held && (gun || MELEE[held.kind]), g = this.grip(me.key, i);
    a.cool = Math.max(0, a.cool - dt); a.reach = Math.max(0, a.reach - dt); a.kick *= Math.exp(-dt * 9); a.busy = false;
    if (me.limp && !st && !a.sw && !(a.reach > 0) && !input.use[i]) { a.haul = null; return null; }
    const S = t0.copy(me.ch.world(2 + i, [0, 0, 0])), to = a.reach > 0 && a.target ? a.target : aim, d = t1.copy(to).sub(S), turn = wrapAngle(Math.atan2(-d.x, -d.z) - me.face), behind = !(a.reach > 0) && Math.abs(turn) > 1.9, ay = me.face + (behind ? 0 : clamp(turn, -1.5, 1.5)), ap = behind ? -0.25 : Math.atan2(d.y, Math.hypot(d.x, d.z)); let ty, tp, k = 240, dm = 15, max = 95, soft = 0;
    if (st) {
      // The stick takes an arm all the way up and down but not over the top, where it would flip and point backwards,
      // and less far to the sides, so it is not wrung round the back.
      const club = held && MELEE[held.kind], o = -st.x * a.side; ty = ay + a.side * o * (o < 0 ? ARM.out : club ? ARM.club : ARM.in); tp = clamp(ap + st.y * (club ? 1.9 : 1.5), -ARM.down, ARM.up); ty = me.face + a.side * clamp(wrapAngle(ty - me.face) * a.side, -ARM.wide, ARM.far);
      if (club) { k = 480; dm = 18; max = 170; } else if (!gun) { const s = g ? STRONG : 1; k *= NIMBLE.arm * s; max *= NIMBLE.force * s; }
    }
    else if (a.reach > 0 || a.sw) { ty = ay; tp = ap; }
    else if (gun) { ty = ay; tp = ap; k = 380; dm = 21; max = 130; } else if (held && MELEE[held.kind] && held.kind !== 'plank') { soft = 1; ty = me.face - a.side * 0.05; tp = -0.55 + (behind ? 0 : me.pitch * 0.4); } else if (held) { soft = 1; ty = me.face + a.side * 0.1; tp = -0.5; k = 130; }
    else if (g && (g.t === 'o' || g.t === 'c')) { ty = me.face; tp = clamp((g.t === 'o' ? BAL.po : BAL.pc) + me.pitch * 0.5, -1.2, 0.7); k = BAL.ak; if (g.t === 'o' && carry(this.mover(g.id))) { tp = -0.45 + me.pitch * 0.3; k = 130; } }
    else if (g) { ty = me.face; tp = clamp(ap, -0.9, 0.7); k = 150; }
    else return null; // an empty, idle arm just hangs
    // Holding on to climb or to crawl: the arm hauls with all it has, and stays as it is while its stick is let go.
    if (g?.t === 'w' && input.grabbing && !held && !a.sw) { k = CLIMB.ak; dm = CLIMB.ad; max = CLIMB.am; const led = !st && input.arm[1 - i] && this.grip(me.key, 1 - i)?.t === 'w';
      if (led || !a.haul && !st) { const e = this.armDir(me, i); a.haul = [Math.atan2(-e.x, -e.z), Math.asin(clamp(e.y, -1, 1))]; } // while the other arm hauls, this one just goes along
      if (st) a.haul = [ty, tp]; else [ty, tp] = a.haul; if (led) { k = 20; dm = 4; max = 20; } } else a.haul = null;
    if (a.sw) {
      const w = a.sw; w.t += dt; const q = w.t / w.T; max = 190;
      if (w.fist) { if (q < 0.34) { tp = -1.9; k = 300; } else { tp = ap + 0.12; k = 620; dm = 17; } } else if (q < 0.42) { tp = Math.min(ap + 1.7, 2.3); ty -= a.side * 0.3; k = 330; dm = 16; } else if (q < 0.85) { tp = ap - 0.75; ty += a.side * 0.35; k = 700; dm = 18; if (!w.s) { w.s = 1; play('swing', me.x, me.pz); } } else k = 160;
      const eff = 1 + (held && HEFT[held.kind] || 0) * 0.7; k *= eff; dm *= Math.sqrt(eff); max *= eff; // the heavier, the more goes into the swing
      if (q >= 1) a.sw = null;
    }
    a.ty = ty; a.tp = clamp(tp, -1.95, 2.4); return { q: turned(ty, a.tp + a.kick + 9 * Math.cos(tp) / k), k, d: dm, max, soft: soft && !a.sw, firm: !!(gun || st || a.sw) };
  }
  handPos(p, i, v = V(0, 0, HAND_Z)) { return v.applyMatrix4(p.ch.mats[2 + i]); }
  armDir(p, i) { const e = p.ch.mats[2 + i].elements; return V(-e[8], -e[9], -e[10]).normalize(); }

  // Where a gun really shoots: along the barrel, steadied towards what you look at once it is nearly there.
  bore(p, i) { const d = this.armDir(p, i); if (!p.aim || input.arm[i]) return d; const t = p.aim.clone().sub(this.handPos(p, i)), l = t.length(), k = d.dot(t.divideScalar(l || 1)); return l > 1 && k > 0.985 ? d.lerp(t, 0.75).normalize() : d; }

  // Nothing solid, glass included, between somebody's chest and a point.
  clear(c, p) { const q = V(p.x - c.x, p.y - c.y - 0.2, p.z - c.pz), n = q.length() || 1; q.divideScalar(n); return !this.world.ray(c.x, c.y + 0.2, c.pz, q.x, q.y, q.z, n - 0.02); }
  // What an empty hand would take hold of right now. A thing lying about has to be in a straight line from that very hand,
  // wherever it is, with nothing in between; only what the thing lies on does not count. The rest goes by the chest.
  // items: only what can be picked up and used. any: the floor will do as well.
  reach(me, i, items, any) {
    // Climbing or crawling, a hand on its stick goes for the furthest hold where it points, for a long pull. Only when there is
    // none for a while does it make do with what is near.
    if (any === true && input.arm[i] && (this.grip(me.key, 1 - i)?.t === 'w' || me.arms[i].by > this.time)) { const f = this.ahead(me, i, items, true); if (f?.kind === 'wall') return f; if (me.arms[i].by > this.time) return null; }
    // What the hand touches comes first. Otherwise a hold close to it beats something else a good deal further off.
    const n = any && this.feel(me, i, any); if (n && n.d < FEEL.touch) return n; const h = this.ahead(me, i, items, any === true); if (!n || !h) return h || n;
    const small = h.kind === 'obj' && !h.ref.d.big; return h.p.distanceTo(this.handPos(me, i)) > n.d + (small ? any === true ? 0.45 : 9 : 0.2) ? n : h;
  }
  // The nearest thing round a hand that it could hold on to, whichever way it points: somebody, or any wall, furniture, window,
  // board, door or loose thing. any: true for a hand in use, which takes the floor as well, 2 for one that hangs idle.
  feel(me, i, any) {
    const H = this.handPos(me, i); let best = null; for (const z of this.chars()) if (z !== me && z.alive && Math.hypot(z.x - me.x, z.pz - me.pz) < 1.5) { const h = z.ch.near(H); if (h && h.d < FEEL.touch && (!best || h.d < best.d)) best = { kind: 'char', ref: z, d: h.d, part: h.part, l: h.lp, p: z.ch.world(h.part, h.lp) }; } if (best) return best;
    const find = c => { const b = c.parent(); return b && [...this.objs.values()].find(o => o.body?.handle === b.handle); }, n = this.world.touch(H, FEEL.far, c => { const o = find(c); return !!o && (!!o.held || !!o.d.scrap); }, any === true || !me.doll.up); if (!n) return null;
    const p = n.d > 0.06 ? n.p.clone().lerp(H, 0.05 / n.d) : H.clone(), d = n.d, door = this.doors.find(q => q.col3?.handle === n.col.handle); if (door) return { kind: 'door', ref: door, d, p, l: n.p.clone().sub(door.pos).applyQuaternion(door.quat.clone().invert()).toArray() };
    const o = find(n.col); if (o) return { kind: 'obj', ref: o, d, p }; const g = this.world.gates.find(q => q.cols?.some(c => c.handle === n.col.handle)); if (!g) return { kind: 'wall', d, p };
    let k = g.cols.findIndex(c => c.handle === n.col.handle); for (let q = 0; q < 4; q++) if (g.planks >> q & 1 && k-- === 0) return { kind: 'gate', ref: g, q, d, p }; return { kind: 'wall', d, p, pane: g };
  }
  ahead(me, i, items, any) {
    const st = input.arm[i], at = st ? this.armDir(me, i) : Math.abs(wrapAngle(me.yaw - me.face)) < 0.8 ? fwd(me.yaw, me.pitch) : fwd(me.face, -0.5), S = st ? me.ch.world(2 + i, [0, 0, 0]) : this.first ? this.eye : me.ch.world(0, [0, 0, 0]), C = V(me.x, me.y + 0.2, me.pz), H = this.handPos(me, i), J = me.ch.world(2 + i, [0, 0, 0]); let best = null;
    const open = (a, p, over, less = 0.02) => { const q = p.clone().sub(a), n = q.length(); if (n < less + 0.01) return true; q.divideScalar(n); return !this.world.ray(a.x, a.y, a.z, q.x, q.y, q.z, n - less, false, over); };
    const see = (p, k) => { const q = p.clone().sub(C), n = q.length() || 1; q.divideScalar(n); const h = this.world.ray(C.x, C.y, C.z, q.x, q.y, q.z, n - 0.02); return !h || h.gate && h.gate === k && !h.glass || h.door && h.door === k; };
    const pick = o => {
      const p = o.vp.clone(), l = p.distanceTo(C), n = p.distanceTo(H); if (l > (o.d.big ? 1.25 + o.d.half[0] : 1.75)) return;
      // roughly where you look or point, more freely up and down than sideways; or simply close to the hand
      const q = p.clone().sub(S), g = Math.acos(clamp(q.dot(at) / (q.length() || 1), -1, 1)), side = Math.abs(wrapAngle(Math.atan2(-q.x, -q.z) - Math.atan2(-at.x, -at.z))), tall = Math.abs(Math.atan2(q.y, Math.hypot(q.x, q.z)) - Math.asin(clamp(at.y, -1, 1)));
      if (g > (Math.hypot(p.x - me.x, p.z - me.pz) < 0.6 ? 1.2 : 0.75) && !(side < 0.75 && tall < 1.2) && !(st && n < 0.5)) return;
      const s = (st ? n : l) * 0.6 + g * 1.7 + (st && n < 0.5 ? -0.6 : 0) + (o.d.weapon ? -0.35 : 0) + (o.d.big ? 0.35 : 0); if ((!best || s < best.s) && open(H, p, p) && open(J, H, p, 0)) best = { s, kind: 'obj', ref: o, p };
    };
    const offer = (kind, ref, p, max, bias, x = {}) => { const l = p.distanceTo(C); if (l > max) return; const q = p.clone().sub(S), g = Math.acos(clamp(q.dot(at) / (q.length() || 1), -1, 1)), flat = Math.hypot(p.x - me.x, p.z - me.pz); if (g > (flat < 0.6 ? 1.2 : 0.75)) return; const s = l * 0.6 + g * 1.7 + bias; if ((!best || s < best.s) && see(p, ref)) best = { s, kind, ref, p, ...x }; };
    for (const o of this.objs.values()) if (!o.held && !o.d.scrap && !(items && o.d.big) && Math.abs(o.pos.x - me.x) < 2.2 && Math.abs(o.pos.z - me.pz) < 2.2) pick(o);
    if (items) return best;
    for (const g of this.world.gates) if (g.planks && Math.abs(g.x - me.x) < 2 && Math.abs(g.z - me.pz) < 2) for (let q = 0; q < 4; q++) if (g.planks >> q & 1) { const b = boardBox(g, q), p = V(b[0], b[1], b[2]); if (g.ax) p.z = clamp(S.z + at.z * 0.7, b[2] - b[5], b[2] + b[5]); else p.x = clamp(S.x + at.x * 0.7, b[0] - b[3], b[0] + b[3]); offer('gate', g, p, 1.2, 0.1, { q }); }
    for (const d of this.doors) if (d.pos.distanceTo(C) < 2) { const l = C.clone().sub(d.pos).applyQuaternion(d.quat.clone().invert()), h = d.half, e = h[0] > h[2] ? 0 : 2, far = d.ax ? d.dir * d.w * 0.4 : d.dir * d.w * 0.4; l.set(e === 0 ? far : clamp(l.x, -h[0], h[0]), 0.02, e === 2 ? far : clamp(l.z, -h[2], h[2])); offer('door', d, l.clone().applyQuaternion(d.quat).add(d.pos), 1.25, 0.15, { l: l.toArray() }); }
    for (const z of this.chars()) if (z !== me && z.alive && Math.hypot(z.x - me.x, z.pz - me.pz) < 1.5) { const h = z.ch.near(S.clone().addScaledVector(at, 0.75)); if (h) offer('char', z, z.ch.world(h.part, h.lp), 1.05, -0.3, { part: h.part, l: h.lp }); }
    // a surface: where the arm points, or else straight ahead
    // and, for an arm held up or down along a wall, as near to where it points as it gets there
    if (!best) for (const q of any ? [0, 0.25, 0.5, 0.75, 1].map(n => at.clone().lerp(fwd(me.face), n).normalize()) : [at]) { const A = me.ch.world(2 + i, [0, 0, 0]), h = this.world.ray(A.x, A.y, A.z, q.x, q.y, q.z, any ? 0.8 : 0.72, true); if (h && !h.glass && (any || !h.floor)) { best = { kind: 'wall', p: A.addScaledVector(q, h.t - 0.05) }; break; } }
    return best;
  }
  take(me, i, h) {
    const a = me.arms[i]; a.lock = true; a.reach = 0.35; a.target = h.p.clone(); a.pane = h.pane || null;
    if (h.kind === 'obj' && !h.ref.d.big) return this.act('take', { o: h.ref.id, h: i });
    const L = v => v.map(r3); if (h.kind === 'obj') { const o = h.ref, H = this.handPos(me, i).sub(o.pos).applyQuaternion(o.quat.clone().invert()), n = o.d.half; this.act('grip', { h: i, t: 'o', id: o.id, l: L([clamp(H.x, -n[0], n[0]), clamp(H.y, -n[1], n[1]), clamp(H.z, -n[2], n[2])]) }); }
    else if (h.kind === 'door') this.act('grip', { h: i, t: 'd', id: h.ref.key, l: L(h.l) }); else if (h.kind === 'char') this.act('grip', { h: i, t: 'c', id: h.ref.key, part: h.part, l: L(h.l) }); else if (h.kind === 'gate') this.act('grip', { h: i, t: 'b', id: h.ref.id, part: h.q, l: L(h.p.toArray()) }); else this.act('grip', { h: i, t: 'w', id: 0, l: L(h.p.toArray()) });
  }
  // The Grab button. A hand that is in use, on its stick or on the ring, grabs whatever it is at, and both do if both are.
  // With neither in use, whichever hand is free takes what is in front. For as long as the button is held they keep trying,
  // so a hand catches hold of whatever comes within its reach. Pressing it with nothing new to take lets go. To climb or to
  // crawl, keep it held: putting a finger on the stick of a hand that has hold of a wall or the floor takes that hand off,
  // to reach for the next spot, and moving the stick after that pulls.
  grabAny(me, first) {
    const open = i => !me.arms[i].shut && !this.heldBy(me.key, i) && !this.grip(me.key, i), used = [0, 1].filter(i => (input.arm[i] || input.use[i]) && !this.heldBy(me.key, i)); let got = false;
    if (first) { me.letGo = false; for (const a of me.arms) a.shut = false; } else if (me.letGo) return; // a hand told to let go or drop stays empty until the button is pressed again
    if (!first) for (const i of [0, 1]) if (input.arm[i] && !me.arms[i].on && this.grip(me.key, i)?.t === 'w') { this.act('let', { h: i }); me.arms[i].next = this.time + REACH; me.arms[i].by = this.time + REACH * 3; }
    for (const i of used) if (open(i) && (first || me.arms[i].reach <= 0 && !(me.arms[i].next > this.time))) { const h = this.reach(me, i, false, true); if (h) { this.take(me, i, h); got = true; } }
    if (first) me.press = this.time; if (!used.length && (first || this.time - me.press > REACH)) { const had = this.grip(me.key, 0) || this.grip(me.key, 1), free = [1, 0].filter(i => open(i) && (first || me.arms[i].reach <= 0)); for (const i of free) { let h = first && !got && this.reach(me, i); if (h?.kind !== 'obj') h = this.reach(me, i, false, 2); if (!h || first && (got && h.kind === 'obj' && !h.ref.d.big || had && h.kind === 'wall')) continue; this.take(me, i, h); got = true; } }
    if (first && !got) for (const i of used.length ? used : [0, 1]) if (this.grip(me.key, i)) { this.act('let', { h: i }); me.letGo = true; }
  }
  hand(me, i, dt) {
    const a = me.arms[i], raw = input.use[i], o = this.heldBy(me.key, i), g = this.grip(me.key, i); let edge = raw && !a.was, use = raw; a.was = raw; if (!raw) a.lock = false; a.hover = null;
    // Looking elsewhere, the body has to come round first. A tap is remembered until it has.
    a.want = edge ? 1.7 : Math.max(0, (a.want || 0) - dt); if (!g && (raw || a.want > 0) && !a.held) {
      const by = Math.abs(wrapAngle(me.yaw - (me.doll.up ? me.doll.yaw : me.face))), t = me.aim && me.aim.clone().sub(this.handPos(me, i)).normalize(); a.late = (a.late || 0) + dt;
      if (a.late < 1.6 && (by > 1.2 || o && GUNS[o.kind] && !input.arm[i] && t && this.armDir(me, i).dot(t) < 0.985)) use = edge = false; else if (by > 1.2 && !raw) { use = edge = false; a.want = 0; } else { if (a.want > 0) use = edge = true; a.want = 0; }
    } else a.late = 0;
    if (g?.t === 'w' && a.pane && !a.pane.glass) this.act('let', { h: i }); // the window it held on to is gone
    if (input.drop[i]) { a.shut = true; if (o) this.toss(me, i, o, 1.5); else if (g) this.act('let', { h: i }); return; }
    if (g) { if (edge) { if (g.t === 'b') { g.pull += 0.35; me.doll.hit(1, fwd(me.face).multiplyScalar(-16).toArray()); } else { const f = fwd(me.face, 0.15).multiplyScalar(g.t === 'c' ? 48 : g.t === 'o' ? 34 : 20); a.sw = { t: 0.12, T: FIST.time, fist: true }; this.act('let', { h: i, v: g.t === 'w' ? undefined : f.toArray().map(r2) }); } } }
    else if (o && GUNS[o.kind]) {
      if (o.mag <= 0 && o.res <= 0 && !(a.rel > 0)) { if (use && !a.lock && !a.sw && a.cool <= 0) { a.sw = { t: 0, T: BLUNT[o.kind].time }; a.cool = BLUNT[o.kind].time * 1.15; a.hit.clear(); a.wall = false; } }
      else this.gun(me, i, o, use && !a.lock && (GUNS[o.kind].auto || edge || a.held), edge, dt);
    }
    else if (o && MELEE[o.kind]) {
      if (o.kind === 'plank') { const n = this.nearGate(me); if (n && plankCount(n) < 4) { a.hover = { kind: 'gate', ref: n }; if (edge) { a.lock = true; a.reach = 0.3; a.target = V(n.x, n.y + 1.2, n.z); this.act('gate', { g: n.id, op: 'put', h: i }); return; } } }
      if (use && !a.lock && !a.sw && a.cool <= 0) { a.sw = { t: 0, T: MELEE[o.kind].time }; a.cool = MELEE[o.kind].time * 1.15; a.hit.clear(); a.wall = false; }
    } else if (o && HEAL[o.kind]) { if (edge) { a.lock = true; a.reach = 0.3; a.target = me.ch.world(1, [0, 0.1, -0.2]); this.act('heal', { o: o.id }); } }
    else if (o) { if (edge) this.toss(me, i, o, 9); }
    else {
      const h = a.hover = this.reach(me, i), n = edge && !input.let[i] ? this.reach(me, i, true) : h; if (n && (input.let[i] || edge)) this.take(me, i, n); // the ring only picks things up
      else if (use && !a.lock && !a.sw && a.cool <= 0) { a.sw = { t: 0, T: FIST.time, fist: true }; a.cool = 0.4; a.hit.clear(); a.wall = false; play('swing', me.x, me.pz, 0.6); }
    }
    a.held = use; if (g) this.heave(me, i, g, dt); else this.strike(me, i, o ? MELEE[o.kind] || BLUNT[o.kind] : FIST, o, dt);
    // a box of rounds in one hand feeds the gun in the other
    if (o && o.kind === 'ammo') { const n = this.heldBy(me.key, 1 - i); if (n && GUNS[n.kind] && !a.loading) { a.loading = true; n.res += GUNS[n.kind].mag * 2; play('reload', me.x, me.pz); this.act('load', { o: o.id }); } } else a.loading = false;
  }
  nearGate(me) { const f = fwd(me.face); let b = null, bd = 1.5; for (const g of this.world.gates) { const dx = g.x - me.x, dz = g.z - me.pz, d = Math.hypot(dx, dz); if (g.kind !== 'sash' && Math.abs(me.y - g.y - 0.8) < 1.6 && d < bd && (dx * f.x + dz * f.z) / (d || 1) > 0.4) { bd = d; b = g; } } return b; }
  toss(me, i, o, speed) {
    const p = this.handPos(me, i), d = speed > 4 ? fwd(me.yaw, me.pitch + 0.12) : fwd(me.face), k = speed > 4 ? speed * Math.min(1.35, 3.4 / Math.sqrt(o.d.mass + 1.5)) + 1.5 : speed, C = V(me.x, me.y + 0.2, me.pz), q = p.clone().sub(C), l = q.length() || 1; q.divideScalar(l);
    if (this.world.ray(C.x, C.y, C.z, q.x, q.y, q.z, l + 0.1)) p.copy(C).addScaledVector(d, 0.1); if (speed > 4) { me.arms[i].sw = { t: 0.1, T: FIST.time, fist: true }; me.arms[i].hit.clear(); }
    this.act('drop', { o: o.id, p: p.toArray().map(r3), v: [r2(d.x * k + me.vx), r2(d.y * k + 0.8), r2(d.z * k + me.vz)], mag: o.mag, res: o.res }); play('swing', me.x, me.pz, 0.6);
  }

  // ---- guns
  gun(me, i, o, use, edge, dt) {
    const a = me.arms[i], K = GUNS[o.kind];
    if (a.rel > 0) { a.rel -= dt; a.kick = -0.35; if (a.rel <= 0) { const n = Math.min(K.mag - o.mag, o.res); o.mag += n; o.res -= n; } return; }
    if (o.mag <= 0 && o.res > 0) { a.rel = o.kind === 'sawnoff' ? 1 : 1.25; play('reload', me.x, me.pz); return; }
    if (!use || a.cool > 0) return; if (o.mag <= 0) { if (edge) play('click', me.x, me.pz); return; }
    o.mag--; a.cool = K.rate; const d = this.bore(me, i), s = this.handPos(me, i, V(0, DEF[o.kind].muzzle[1] - DEF[o.kind].grip[1], -0.02));
    const shot = { o: me.key, k: o.kind, p: s.toArray().map(r3), d: d.toArray().map(r3), s: (Math.random() * 1e9) | 0, h: i };
    this.fireFx(shot, true); this.act('shot', shot); a.kick = Math.min(0.9, a.kick + K.kick * 0.022);
    // The kick goes through the hand into the whole body.
    me.doll.hit(2 + i, [-d.x * K.kick * 0.3, K.kick * 0.12, -d.z * K.kick * 0.3], xyz(s)); me.doll.hit(1, [-d.x * K.kick * 0.7, 0, -d.z * K.kick * 0.7]); me.pitch = clamp(me.pitch + K.kick * 0.003, -1.35, 1.25);
  }
  fireFx(s, auth) {
    const K = GUNS[s.k]; if (!K || !nums(s.p, 3) || !nums(s.d, 3)) return; const G = rng(s.s), d = V(...s.d), n = K.pellets || 1, side = V(0, 1, 0).cross(d).normalize(), up = d.clone().cross(side), m = DEF[s.k].muzzle, tip = V(...s.p).addScaledVector(d, -HAND_Z - m[2] + DEF[s.k].grip[2]);
    for (let i = 0; i < n; i++) { const r = Math.sqrt(G()) * K.spread * (s.o[0] === 'z' ? 4 : 1), q = G() * 6.283; this.bullets.push({ p: V(...s.p), d: d.clone().addScaledVector(side, Math.cos(q) * r).addScaledVector(up, Math.sin(q) * r).normalize(), v: K.v, E: 0.0005 * K.m * K.v * K.v, E0: 0.0005 * K.m * K.v * K.v, G: K, auth, o: s.o, life: 0, last: null, R: G }); }
    this.gfx.flash(tip.x, tip.y, tip.z, [2.2, 1.6, 0.8], 7, 0.07); this.gfx.spray('spark', tip.x, tip.y, tip.z, [d.x, d.y, d.z], 4); play(s.k === 'sawnoff' ? 'shotgun' : s.k, tip.x, tip.z);
  }
  stepBullets(dt) {
    const m = this.gfx.tm, mat = new T.Matrix4(), q = new T.Quaternion(), z1 = V(0, 0, 1); m.count = 0;
    this.bullets = this.bullets.filter(b => { const from = b.p.clone(), ok = this.bullet(b, dt); const l = Math.min(from.distanceTo(b.p), 2.6); if (l > 0.05 && m.count < 90) { m.setMatrixAt(m.count++, mat.compose(b.p.clone().addScaledVector(b.d, -l / 2), q.setFromUnitVectors(z1, b.d), V(0.012, 0.012, l))); } return ok; }); m.instanceMatrix.needsUpdate = true;
  }
  // Moves one bullet. Energy left over after each surface decides whether it carries on.
  bullet(b, dt) {
    const g = this.gfx; let left = b.v * dt; b.life += dt;
    const lose = (res, th, more = 0) => { b.E -= res * th * (600 / b.v) ** 0.8 + more; if (b.E < 25) return true; b.v = Math.sqrt(2000 * b.E / b.G.m); return false; }, push = f => [r2(b.d.x * f), r2(b.d.y * f), r2(b.d.z * f)];
    for (let it = 0; it < 14 && left > 0.001; it++) {
      const w = this.world.ray(b.p.x, b.p.y, b.p.z, b.d.x, b.d.y, b.d.z, left); let t = w ? w.t : left, c = null, ch = null, ob = null;
      for (const e of this.chars()) if (e.key !== b.o && e !== b.last && e.ch.mesh.visible) { const h = e.ch.ray(b.p, b.d, t); if (h) { t = h.t; c = e; ch = h; } }
      for (const o of this.objs.values()) if (!o.held && o !== b.last) { const dx = o.pos.x - b.p.x, dy = o.pos.y - b.p.y, dz = o.pos.z - b.p.z, k = dx * b.d.x + dy * b.d.y + dz * b.d.z; if (k < -o.d.rad || k > t + o.d.rad || dx * dx + dy * dy + dz * dz - k * k > o.d.rad * o.d.rad) continue; const h = this.rayObj(o, b, t); if (h) { t = h.t; ob = o; ob.th = h.th; ob.n_ = h.n; c = null; } }
      b.p.addScaledVector(b.d, t); left -= t; const P = b.p, mom = b.G.m * b.v * 0.001;
      if (c) {
        const th = Math.max(0.05, ch.t1 - ch.t), pow = Math.sqrt(b.E / b.E0), bone = c.ch.bony(ch), stop = bone ? BONE : 0; b.last = c;
        if (b.auth) {
          const L = v => v.map(r3), hr = b.G.wound * (0.8 + 0.4 * b.R()), dmg = b.G.dmg * pow * (ch.part === 0 ? 2.3 : ch.part === 1 ? 1 : 0.6) * (c.z && b.o[0] === 'z' ? 0.2 : 1), mk = [];
          // It takes flesh away where it goes in, more of it where it comes out, and now and then a whole chunk there.
          // Flesh alone hardly stops it. A bone does, unless there is enough behind it to go on through; the bone itself stays whole.
          const out = b.E - FLESH * th * (600 / b.v) ** 0.8 - stop >= 25, big = Math.random() < b.G.burst[0] * pow ? b.G.burst[1] * rand(0.85, 1.1) : 0, W_ = (l, r) => mk.push([ch.part, MK.HOLE, ...L(l), r3(Math.min(r, WIDEST[ch.part > 1 ? 2 : ch.part])), 0, 0, 0]);
          W_(ch.lp, out ? hr : Math.max(hr, big)); if (out) W_(ch.lp1, Math.max(hr * 1.2, big)); if (b.R() < 0.5) mk.push([ch.part, MK.BLOOD, ...L(ch.lp), r3(0.055 + b.R() * 0.06), 0, 0, 0]);
          this.act('hit', { k: c.key, m: mk, d: dmg, i: push(mom * 6), pt: ch.part });
        }
        if (lose(FLESH, th, stop)) return false; continue;
      }
      if (ob) {
        b.last = ob; const metal = ob.d.mat === M.METAL; g.spray(metal ? 'spark' : ob.d.mat === M.WOOD ? 'wood' : 'dust', P.x, P.y, P.z, ob.n_, metal ? 8 : 6); play(metal ? 'metal' : 'wood', P.x, P.z, 0.7);
        if (b.auth) this.act('oi', { o: ob.id, i: push(mom * 5), p: P.toArray().map(r2), b: 1 }); if (metal && this.bounce(b, ob.n_)) continue; if (lose(RESIST[ob.d.mat] * (metal ? 0.1 : 0.35), ob.th)) return false; continue;
      }
      if (!w) break;
      const metal = w.mat === M.METAL, wood = w.mat === M.WOOD; g.spray(metal ? 'spark' : wood ? 'wood' : 'dust', P.x, P.y, P.z, w.n, w.glass ? 3 : metal ? 10 : 6); if (!w.glass) play(metal ? 'metal' : wood ? 'wood' : 'wall', P.x, P.z, 0.8);
      if (!w.gate && !w.door) g.decal(0, P.x, P.y, P.z, w.n, b.G.hole * rand(2.4, 3.2)); if (b.auth) { if (w.door) { this.act('door', { d: w.door.id, n: b.G.dmg * 0.22, i: push(mom * 6) }); } else if (w.gate) this.act('gate', { g: w.gate.id, op: 'dmg', q: w.plank, gl: w.glass ? 1 : 0, n: w.glass ? b.G.dmg * 0.5 : b.G.dmg * 0.3, m: w.glass ? this.onPane(w.gate, P, b.G.hole) : undefined }); }
      if (metal && this.bounce(b, w.n)) continue;
      if (lose(RESIST[w.mat], w.th)) return false;
      b.p.addScaledVector(b.d, w.th + 0.004); left -= w.th; b.last = null; if (!w.gate && !w.door) g.decal(0, b.p.x, b.p.y, b.p.z, [b.d.x, b.d.y, b.d.z].map((v, i) => (Math.abs(w.n[i]) > 0.5 ? Math.sign(v) : 0)), b.G.hole * rand(2.8, 3.8)); if (!w.glass) g.spray(wood ? 'wood' : 'dust', b.p.x, b.p.y, b.p.z, [b.d.x, b.d.y, b.d.z], 5);
    }
    return b.life < 0.8 && b.p.x > -20 && b.p.x < W + 20 && b.p.z > -20 && b.p.z < D + 20 && b.p.y < 30;
  }
  // Metal struck at a shallow angle occasionally throws the bullet back out.
  bounce(b, n) {
    const k = b.d.x * n[0] + b.d.y * n[1] + b.d.z * n[2]; if (Math.abs(k) > 0.6 || b.R() > 0.35) return false;
    b.d.set(b.d.x - 2 * k * n[0] + (b.R() - 0.5) * 0.12, b.d.y - 2 * k * n[1] + (b.R() - 0.5) * 0.12, b.d.z - 2 * k * n[2] + (b.R() - 0.5) * 0.12).normalize(); b.p.addScaledVector(b.d, 0.01); b.E *= 0.45; b.v *= 0.67; b.last = null; play('ping', b.p.x, b.p.z); return true;
  }
  rayObj(o, b, max) {
    const iq = o.quat.clone().invert(), p = b.p.clone().sub(o.pos).applyQuaternion(iq), d = b.d.clone().applyQuaternion(iq), h = o.d.half; let t0 = 0, t1 = max + 5, ax = 1, sg = 1;
    for (let i = 0; i < 3; i++) { const a = p.getComponent(i), v = d.getComponent(i); if (Math.abs(v) < 1e-9) { if (Math.abs(a) > h[i]) return null; continue; } let u = (-h[i] - a) / v, w = (h[i] - a) / v, s = -1; if (u > w) { [u, w] = [w, u]; s = 1; } if (u > t0) { t0 = u; ax = i; sg = s; } t1 = Math.min(t1, w); if (t0 > t1) return null; }
    return t0 < max ? { t: t0, th: t1 - t0, n: V(ax === 0 ? sg : 0, ax === 1 ? sg : 0, ax === 2 ? sg : 0).applyQuaternion(o.quat).toArray() } : null;
  }

  // ---- axes, bats, fists and feet: whatever the moving limb actually passes through gets hit
  wound(me, e, h, w, vel, dir, force, o, sp = 0) {
    const e4 = e.ch.inv[h.part].elements, v = vel.clone().add(V(rand(-2, 2), 0, rand(-2, 2))), tl = V(e4[0] * v.x + e4[4] * v.y + e4[8] * v.z, e4[1] * v.x + e4[5] * v.y + e4[9] * v.z, e4[2] * v.x + e4[6] * v.y + e4[10] * v.z).normalize().toArray().map(r3), L = h.lp.map(r3), cut = w.kind === 3;
    const m = [[h.part, w.kind, ...L, r3(w.r * rand(0.85, 1.2)), ...tl]]; if (cut) m.unshift([h.part, MK.BITE, ...L, r3(rand(0.04, 0.06)), 0, 0, 0]); if (cut || Math.random() < (o ? 0.5 : 0.2)) m.push([h.part, MK.BLOOD, ...L, r3(rand(0.06, 0.12)), 0, 0, 0]);
    const kn = o ? clamp(BLOW.base + o.d.mass * sp * BLOW.k * (o.d.mat === M.METAL ? BLOW.metal : 1), 0, BLOW.most) : undefined, f = kn ?? (w === KICK ? 38 : 13) * force; this.act('hit', { k: e.key, m, d: w.dmg * force * (h.part === 0 ? 1.9 : 1), i: [r2(dir.x * f), r2(dir.y * f + 2), r2(dir.z * f)], pt: h.part, kn: kn && r2(kn), fx: cut || o && Math.random() < 0.5 ? undefined : 'dull' });
  }
  // How fast something goes into a body at the spot h, at most, over the last moment.
  press(a, vel, e, h, k = 1) {
    const n = V(...h.n).transformDirection(e.ch.mats[h.part]), l = (a.vs ||= []); if (a.vsT !== this.time) { a.vsT = this.time; l.push([this.time, vel.clone()]); while (l[0][0] < this.time - BLUNTLY.late) l.shift(); }
    let m = 0; for (const [, v] of l) m = Math.max(m, -v.dot(n)); return m * k;
  }
  strike(me, i, w, o, dt) {
    const a = me.arms[i], blunt = w && w.kind !== 3; if (!w) { a.tipP = null; return; } if (blunt && a.vs?.length && a.vsO !== o) a.vs = []; a.vsO = o;
    const at = w.at, tip = this.handPos(me, i, at ? V(at[0], at[1], HAND_Z + at[2]) : o ? V(0, w.tip, HAND_Z) : V(0, 0, HAND_Z - 0.06)), mid = at ? this.handPos(me, i, V(at[0], at[1], HAND_Z + at[2] * 0.4)) : o ? this.handPos(me, i, V(0, w.tip * 0.55, HAND_Z)) : null, wide = 0.08 + (w.wide || 0.05), old = a.tipP; a.tipP = tip.clone(); if (!old || dt <= 0) return;
    const vel = tip.clone().sub(old).divideScalar(dt).sub(V(me.vx, 0, me.vz)), sp = vel.length(), q = a.sw ? a.sw.t / a.sw.T : 0, active = a.sw && q > (o ? 0.42 : 0.34) && sp > 1.6, need = o ? 5.2 : 4.6, was = a.spd || 0; a.spd = sp;
    if (sp > 60) return; if (a.vs) a.vsT = 0; if (blunt && (input.arm[i] || a.sw && q > 0.3)) this.thump(me, a, w, o, vel, [tip, old.clone().lerp(tip, 0.5), mid], wide, sp);
    // Only held, not swung or moved by the player: it just touches. A hand that was flying and is stopped by a pane or a door has hit it.
    const hard = active || input.arm[i] && sp >= need, knock = hard || input.arm[i] && was >= need && was < 60; if (sp > 60 || !knock) return;
    const force = active ? clamp(sp / 7, 0.55, 1.15) : clamp(Math.max(sp, hard ? 0 : was) / 11, 0.3, 1), dir = active ? fwd(me.face, -0.1).lerp(vel.clone().normalize(), 0.4).normalize() : vel.clone().normalize();
    if (hard && !blunt) for (const e of this.chars()) {
      if (e === me || !e.ch.mesh.visible || (a.hit.get(e) || 0) > this.time || Math.hypot(e.x - me.x, e.pz - me.pz) > 3) continue;
      let h = null; for (const s of [tip, old.clone().lerp(tip, 0.5), mid]) if (s) { const n = e.ch.near(s); if (n && n.d < (o ? wide : 0.1) && (!h || n.d < h.d)) h = n; } if (!h) continue; a.hit.set(e, this.time + 0.45); this.wound(me, e, h, w, vel, dir, force, o, sp); if (o) this.wear(a, o);
    }
    // Boards, doors and glass take it from a swing of the stick as well, but not from something merely pushed against them.
    if (active ? a.wall : a.wallT > this.time) return; const S = me.ch.world(2 + i, [0, 0, 0]), r = tip.clone().sub(S), l = r.length(); r.divideScalar(l); const h = this.world.ray(S.x, S.y, S.z, r.x, r.y, r.z, l + (active ? 0.08 : 0.15));
    if (!active && !(h && (h.gate || h.door))) return;
    if (h && !h.floor) {
      a.wall = true; a.wallT = this.time + 0.35; if (o) this.wear(a, o); const P = S.addScaledVector(r, h.t); if (h.gate) this.act('gate', { g: h.gate.id, op: 'dmg', q: h.plank, gl: h.glass ? 1 : 0, n: h.glass ? (o && o.d.mass > 0.7 && o.d.mat !== M.CLOTH ? 40 : 16) : w.gate * force, m: h.glass ? this.onPane(h.gate, P) : undefined }); if (h.door) this.act('door', { d: h.door.id, n: w.gate * force, i: [r2(dir.x * 26), 0, r2(dir.z * 26)] });
      const wood = h.mat === M.WOOD; if (w.metal && h.mat === M.METAL) { this.gfx.spray('spark', P.x, P.y, P.z, h.n, 22); this.gfx.flash(P.x, P.y, P.z, [1.6, 1.1, 0.4], 3.5, 0.1); play('metal', P.x, P.z); } else if (!h.glass) { this.gfx.spray(wood ? 'wood' : 'dust', P.x, P.y, P.z, h.n, 8); play(wood ? 'wood' : 'thud', P.x, P.z); }
      if (w.kind === 3 && !h.gate && !h.door) this.gfx.decal(2, P.x, P.y, P.z, h.n, 0.3); if (o && active) { a.sw.t = Math.max(a.sw.t, a.sw.T * 0.85); me.doll.hit(2 + i, [-dir.x * 5, 1, -dir.z * 5]); } return;
    }
    for (const ob of this.objs.values()) if (ob.body && ob.pos.distanceTo(tip) < ob.d.rad + 0.08 && ob.d.mass > 1.2) { a.wall = true; if (o) this.wear(a, o); this.act('oi', { o: ob.id, i: [r2(dir.x * 26), 8, r2(dir.z * 26)], p: tip.toArray().map(r2) }); const me_ = ob.d.mat === M.METAL; if (me_ && w.metal) this.gfx.spray('spark', tip.x, tip.y, tip.z, [-dir.x, 0.4, -dir.z], 18); play(me_ ? 'metal' : 'wood', tip.x, tip.z); break; }
  }
  // A blow with a fist or anything else that has no edge.
  thump(me, a, w, o, vel, at, wide, sp) {
    const need = o ? BLUNTLY.thing : BLUNTLY.fist; (a.vs ||= []).push([this.time, vel.clone()]); while (a.vs[0][0] < this.time - BLUNTLY.late) a.vs.shift(); a.vsT = this.time;
    for (const e of this.chars()) {
      if (e === me || !e.ch.mesh.visible || (a.hit.get(e) || 0) > this.time || Math.hypot(e.x - me.x, e.pz - me.pz) > 3) continue;
      let h = null, k = 1; at.forEach((s, j) => { const n = s && e.ch.near(s); if (n && n.d < (o ? wide : 0.1) && (!h || n.d < h.d)) { h = n; k = j === 2 ? 0.6 : 1; } }); if (!h) { a.rub?.delete(e); continue; }
      let v = this.press(a, vel, e, h, k); if (v < (a.sw ? need * 0.7 : need)) { if (sp < need || (a.rub ||= new Map()).get(e) > this.time) continue; a.rub.set(e, this.time + 0.6); if (Math.random() > BLUNTLY.rub) continue; v = 0; }
      a.hit.set(e, this.time + 0.45); this.wound(me, e, h, w, vel, fwd(me.face, -0.1).lerp(vel.clone().normalize(), 0.6).normalize(), v ? clamp(v / BLUNTLY.full, 0.4, 1.3) : 0.2, o, v); if (o && v) this.wear(a, o);
    }
  }
  // Something carried in the arms and swung with the stick hits with its weight. Walking into people with it does nothing.
  heave(me, i, g, dt) {
    const a = me.arms[i], o = g.t === 'o' && this.mover(g.id); a.tipP = null; if (!o || !input.arm[i] || o.door) { a.hv = null; return; }
    const old = a.hv; a.hv = o.pos.clone(); if (!old || dt <= 0) return; const vel = o.pos.clone().sub(old).divideScalar(dt).sub(V(me.vx, 0, me.vz)), sp = vel.length(); if (sp < 2.4 || sp > 40) return;
    const w = { dmg: clamp(12 + o.d.mass * 1.8, 14, 34), kind: 4, r: 0.12 }, force = clamp(sp / 5, 0.5, 1.15), dir = vel.clone().normalize();
    if (!(a.wallT > this.time)) { const p = o.pos, b = this.world.ray(p.x, p.y, p.z, dir.x, dir.y, dir.z, o.d.rad + 0.12), n = clamp(o.d.mass * 0.8, 1, 12) * force; if (b && (b.gate || b.door)) { for (const q of me.arms) q.wallT = this.time + 0.4; if (b.gate) this.act('gate', { g: b.gate.id, op: 'dmg', q: b.plank, gl: b.glass ? 1 : 0, n: b.glass ? 40 : n }); if (b.door) this.act('door', { d: b.door.id, n, i: [r2(dir.x * 30), 0, r2(dir.z * 30)] }); } }
    for (const e of this.chars()) { if (e === me || !e.ch.mesh.visible || (a.hit.get(e) || 0) > this.time || Math.hypot(e.x - o.pos.x, e.pz - o.pos.z) > 1.6) continue; const h = e.ch.near(o.pos); if (!h || h.d > (o.d.half[0] + o.d.half[2]) / 2 + 0.1) continue; const v = this.press(a, vel, e, h); if (v < BLUNTLY.load) continue; for (const q of me.arms) q.hit.set(e, this.time + 0.45); this.wound(me, e, h, w, vel, dir, clamp(v / 5, 0.5, 1.2), o, v); }
  }
  // Some things only take so many blows.
  wear(a, o) { if (FRAIL[o.kind] && !(a.worn > this.time)) { a.worn = this.time + 0.4; this.act('wear', { o: o.id }); } }
  kicks(me, dt) {
    me.legHit ||= new Map(); for (let i = 0; i < 2; i++) {
      const tip = me.ch.world(4 + i, [0, -LEG + 0.05, 0]), old = me['tip' + i]; me['tip' + i] = tip; if (!input.leg[i] || !old) continue; const vel = tip.clone().sub(old).divideScalar(dt || 1).sub(V(me.vx, 0, me.vz)), sp = vel.length(); if (sp < 3 || sp > 40) continue; const force = clamp(sp / 6, 0.5, 1.4), dir = vel.clone().normalize();
      for (const e of this.chars()) if (e !== me && e.ch.mesh.visible && !((me.legHit.get(e) || 0) > this.time) && Math.hypot(e.x - me.x, e.pz - me.pz) < 1.8) { let h = null; for (const q of [tip, old.clone().lerp(tip, 0.5), me.ch.world(4 + i, [0, -LEG * 0.7, 0])]) { const n = e.ch.near(q); if (n && n.d < 0.16 && (!h || n.d < h.d)) h = n; } if (h) { me.legHit.set(e, this.time + 0.4); this.wound(me, e, h, KICK, vel, dir, force, null); } }
      if (me.legWall > this.time) continue; const S = me.ch.world(4 + i, [0, 0, 0]), r = tip.clone().sub(S), l = r.length(); r.divideScalar(l); const h = this.world.ray(S.x, S.y, S.z, r.x, r.y, r.z, l + 0.1); if (!h || h.floor) continue; me.legWall = this.time + 0.4; play('thud', tip.x, tip.z);
      if (h.gate) this.act('gate', { g: h.gate.id, op: 'dmg', q: h.plank, gl: h.glass ? 1 : 0, n: h.glass ? 40 : KICK.gate * force, m: h.glass ? this.onPane(h.gate, tip) : undefined }); if (h.door) this.act('door', { d: h.door.id, n: KICK.gate * force, i: [r2(dir.x * 40), 0, r2(dir.z * 40)] });
    }
  }

  // ---- other people
  readPose(p, m) {
    if (!unpackDoll(m.d, p.net) || !Number.isFinite(m.y) || !Number.isFinite(m.x)) return; p.tyaw = m.y; p.tpitch = m.x; { const w = nums(m.w, 2) ? m.w : [0, 0]; p.ctl.wx = clamp(w[0], -3, 3); p.ctl.wz = clamp(w[1], -3, 3); } if (p.net.got === 1 && p.doll) this.snapTo(p);
    if (this.host && Array.isArray(m.B)) for (const [k, s] of m.B.slice(0, 40)) { const o = this.mover(k); if (o?.body && o.owner === p.pid) unpackBody(s, o.tp, o.tq); }
  }
  remote(p, dt) { if (p.ghost) { p.ghost -= dt; if (p.ghost <= 0) return this.cast('leave', { pid: p.pid }); } const k = 1 - Math.exp(-dt * 13); p.yaw = lerpAngle(p.yaw, p.tyaw, k); p.pitch = lerp(p.pitch, p.tpitch, k); }
  jump(o, s) { if (!unpackBody(s, o.tp, o.tq)) return; o.pos.copy(o.tp); o.quat.copy(o.tq); o.p0.copy(o.tp); o.q0.copy(o.tq); o.body.setTranslation(xyz(o.tp), true); o.body.setRotation(o.tq, true); }
  readSnap(m) {
    for (const [pid, d, y, x, w] of m.P) { const p = this.players.get(pid); if (p && p !== this.me) this.readPose(p, { d, y, x, w }); }
    for (const [id, st, s] of m.Z) { const q = this.zoms[id]; if (q?.alive) { q.st = st; unpackDoll(s, q.net); if (q.net.got === 1) this.snapTo(q); } }
    for (const [k, owner, s] of m.B) { const o = this.mover(k); if (!o?.body) continue; if (o.owner !== owner) this.own(o, owner); if (o.kin) unpackBody(s, o.tp, o.tq); }
  }
  // Which way someone holding a person means to walk: whoever simulates that person needs it to be pulled along.
  tug(p) { return [0, 1].some(h => this.grip(p.key, h)?.t === 'c') ? [r2(p.ctl.wx), r2(p.ctl.wz)] : 0; }
  sync(dt) {
    if (this.host) this.share(dt); this.sendT += dt; if (this.sendT < 1 / 15 || this.net.mode === 'solo') return; this.sendT = 0; const me = this.me, mv = [...this.objs.values(), ...this.doors].filter(o => o.body);
    if (this.net.mode === 'client') { if (!me.alive) { if (!(this.hereT > this.time && this.hereT < this.time + 1)) { this.hereT = this.time + 0.5; this.net.send({ t: 'here' }); } } /* the dead who watch stay in the room: a host lets go of whoever it hears nothing from */ else if (me.doll) this.net.send({ t: 'p', d: packDoll(me.doll), y: r2(me.yaw), x: r2(me.pitch), w: this.tug(me), B: mv.filter(o => !o.kin && !o.body.isSleeping()).map(o => [o.key, packBody(o.pos, o.quat)]) }); return; }
    this.tick15 = (this.tick15 || 0) + 1; const all = this.tick15 % 45 === 0;
    this.net.send({ t: 's', P: [...this.players.values()].filter(p => p.alive && p.doll).map(p => [p.pid, packDoll(p.doll), r2(p.yaw), r2(p.pitch), this.tug(p)]), Z: this.zoms.filter(z => z.alive && z.doll).map(z => [z.id, z.st, packDoll(z.doll)]), B: mv.filter(o => all || o.moved || (o.kin ? o.pos.distanceToSquared(o.tp) > 1e-5 || Math.abs(o.quat.dot(o.tq)) < 0.9999 : !o.body.isSleeping())).map(o => { o.moved = false; return [o.key, o.owner, packBody(o.kin ? o.tp : o.pos, o.kin ? o.tq : o.quat)]; }) });
  }
  // Host: hand each loose thing and door to the closest player.
  share(dt) {
    this.shareT = (this.shareT || 0) - dt; if (this.shareT > 0 || this.net.mode === 'solo') return; this.shareT = 0.2; const mute = new Set(); for (const [k, pid] of this.keyPid) if (this.net.quiet(k)) mute.add(pid); const ps = [...this.players.values()].filter(p => alive(p) && !p.ghost && !mute.has(p.pid));
    for (const o of [...this.objs.values(), ...this.doors]) if (o.body) { let to = 0, bd = o.door ? 1.7 : 1.3; const g = [...this.grips.values()].find(q => (q.t === 'o' || q.t === 'd') && q.id === o.key); if (g) to = g.k[0] === 'p' && !mute.has(+g.k.slice(1)) ? +g.k.slice(1) : 0; else if (!(o.thrown && this.time - o.thrown.t < 1)) for (const p of ps) { const d = Math.hypot(p.x - o.pos.x, p.pz - o.pos.z) - (o.owner === p.pid ? 0.3 : 0); if (d < bd) { bd = d; to = p.pid; } } if (to === this.me.pid) to = 0; if (to !== o.owner) { this.own(o, to); o.moved = true; } }
  }

  // ---- zombies
  // When only a few zombies are left, each of them that you have not had in sight for a while shows through the walls, and
  // goes on doing so. Everybody's own screen counts. sees: is this spot on it?
  found(sees) {
    const few = this.zoms.filter(alive); if (!few.length || few.length > FEW) { for (const z of few) { z.hid = undefined; z.lit = false; } return []; }
    const look = !(this.lookT > this.time && this.lookT < this.time + 1), E = this.gfx.cam.position; if (look) this.lookT = this.time + 0.2;
    for (const z of few) if (!z.lit) { z.hid ??= this.time; if (look && [0, 1, 4, 5].some(i => { const p = z.ch.world(i, [0, 0, 0]); return sees(p, 0.1) && this.world.sees(p.x, p.y, p.z, E.x, E.y, E.z); })) z.hid = this.time; z.lit = this.time - z.hid > HIDE; }
    return few.filter(z => z.lit).map(z => z.ch);
  }
  noise(x, z, r) { for (const q of this.zoms) if (q.alive && Math.hypot(q.x - x, q.pz - z) < r * 1.3) q.aware = Math.max(q.aware, 12); }
  hostTick(dt) {
    const live = [...this.players.values()].filter(alive), zl = this.zoms.filter(alive).length;
    this.flowT = (this.flowT || 0) - dt; this.world.flowing(FLOW); if (this.flowT <= 0 && live.length && !this.world.busy) { this.flowT = 0.5; this.world.flow(live.map(p => ({ x: p.x, z: p.pz, y: p.y }))); }
    this.wake = (this.wake ?? 12) - dt; if (this.wake <= 0) { this.wake = 8; const z = this.zoms.filter(q => q.alive && q.aware <= 0); if (z.length) z[(Math.random() * z.length) | 0].aware = 70; }
    for (const z of this.zoms) if (z.alive) this.think(z, live, dt);
    if (this.over) { this.over -= dt; if (this.over <= 0) { this.over = 0; this.newRound(); } return; }
    if (!live.length) { this.over = 6; const w = this.world; setTimeout(() => { if (this.playing && this.world === w && this.over) this.cast('lost', {}); }, 4200); }
    else if (!zl && live.length === 1) { this.over = 6; this.cast('win', { pid: live[0].pid }); }
    else if (!zl && !this.cleared) { this.cleared = true; this.cast('clear', {}); }
  }
  // Could this player have a far-off zombie on the screen? Only this device's own camera is known; for the others it is
  // taken to be a bit above the head.
  inView(z, p) {
    const q = Math.hypot(p.x - z.x, p.pz - z.pz); if (q < 20) return true; if (q > 90) return false; const W_ = this.world, E = p === this.me ? this.gfx.cam.position : null, B = z.doll.pos;
    for (const i of [0, 1, 4]) { const b = B[i]; if (W_.sees(b.x, b.y, b.z, p.x, p.y + 0.6, p.pz) || (E ? W_.sees(b.x, b.y, b.z, E.x, E.y, E.z) : W_.sees(b.x, b.y, b.z, p.x, p.y + 1.6, p.pz))) return true; }
    return false;
  }
  // Decides where a zombie wants to go and what its arms do. Its muscles have to manage the rest.
  think(z, live, dt) {
    const W_ = this.world, c = z.ctl, d_ = z.doll, w = this.time * 2.1 + z.id * 1.7; z.aware -= dt; z.think -= dt; z.noGrab = Math.max(0, (z.noGrab || 0) - dt); z.biteT = Math.max(0, z.biteT - dt); z.groan -= dt; if (z.groan <= 0) { z.groan = z.st ? rand(2.5, 7) : rand(6, 16); this.cast('groan', { z: z.id }); }
    let t = null, d = 1e9; for (const p of live) { const q = Math.hypot(p.x - z.x, p.pz - z.pz); if (q < d) { d = q; t = p; } } const up = d_.up && !d_.fresh; z.moved = lerp(z.moved, Math.hypot(z.vx, z.vz), 1 - Math.exp(-dt * 3));
    const A = (i, yaw, pitch, k = 70) => { const g = i < 2 && this.grip(z.key, i), s = g ? STRONG : 1, d = g ? MIGHT.d : k * 0.09 + 1; if (g) k = Math.max(k, MIGHT.k * s); c.arms[i] = { q: turned(yaw, pitch + 7 / k), k, d, max: MIGHT.max * s }; }, out = (st, vx, vz, yaw) => { z.st = st; c.wx = vx; c.wz = vz; z.yaw = c.yaw = yaw; c.look = Math.sin(w * 0.6) * 0.16; };
    const go = (x, zz, sp, yaw) => { const a = Math.atan2(-(x - z.x), -(zz - z.pz)) + Math.sin(w * 0.9) * 0.3, s = sp * (0.85 + 0.25 * Math.sin(w * 1.3)); out(1, -Math.sin(a) * s, -Math.cos(a) * s, yaw ?? a); }; c.arms = [null, null];
    // Nobody noticed: off to somewhere with room to walk, turning into it gradually, now and then standing about for a
    // moment. The fast ones run some of the way.
    const pick = (y, back = 1.6) => {
      z.wt = (z.wt || 0) - dt; z.wj = z.moved < 0.12 && z.ws ? (z.wj || 0) + dt : 0; if (z.wt > 0 && z.wj < 1.2) return;
      const rest = z.ws && z.wj < 1.2 && Math.random() < 0.18; z.wj = 0; z.ws = rest ? 0 : z.spd >= 2 && Math.random() < 0.4 ? z.spd * rand(0.75, 1) : rand(0.5, 0.85); let far = -1;
      for (let n = 0; n < 6 && far < 3; n++) { const a = z.yaw + rand(-1, 1) * (n < 2 ? back : 3.14), h = W_.ray(z.x, y, z.pz, -Math.sin(a), 0, -Math.cos(a), 9), k = h ? h.t : 9; if (k > far) { far = k; z.wa = a; } }
      z.wt = rest ? rand(1, 3) : clamp((far - 0.5) / z.ws, 0.8, rand(3, 9));
    };
    const roam = () => { pick(z.y - 0.3);
      z.wy = (z.wy ?? z.yaw) + clamp(wrapAngle(z.wa - (z.wy ?? z.yaw)), -2.2 * dt, 2.2 * dt); const a = z.wy + (z.ws ? Math.sin(w * 0.5) * 0.25 : Math.sin(w * 0.35) * 0.4); out(0, -Math.sin(a) * z.ws, -Math.cos(a) * z.ws, a);
    };
    if (!t) return roam();
    // One that has noticed nobody, far off and where nobody can see any of it, waits where it is instead of wearing the
    // device out. What counts is what is on the screen, so from the camera, not from the player's head.
    z.napT = (z.napT || rand(0, 0.3)) - dt; if (z.aware > 0 || d < 20) d_.nap(false); else if (z.napT <= 0) { z.napT = 0.3; if (live.some(p => this.inView(z, p))) z.seenT = this.time + 2; d_.nap((up || z.drunk && !d_.up) && !(z.seenT > this.time)); } if (d_.off) return;
    if (z.think <= 0) {
      z.think = rand(0.25, 0.4); z.los = d < 28 && W_.sees(z.x, z.y + 0.5, z.pz, t.x, t.y + 0.35, t.pz); const ahead = Math.cos(wrapAngle(Math.atan2(-(t.x - z.x), -(t.pz - z.pz)) - z.yaw)); if ((z.los && d < (ahead > 0.1 ? 20 : 6)) || d < 3) z.aware = Math.max(z.aware, 9);
      z.wep = this.heldBy(z.key, 1); if (!z.wep && z.aware > 0 && up) for (const o of this.objs.values()) if (o.body && o.d.weapon && Math.hypot(o.pos.x - z.x, o.pos.z - z.pz) < 1 && Math.random() < 0.25 && this.clear(z, o.pos)) { this.cast('held', { o: o.id, k: z.key, h: 1 }); z.wep = o; break; }
    }
    if (z.wep && z.wep.held?.k !== z.key) z.wep = null; const to = Math.atan2(-(t.x - z.x), -(t.pz - z.pz)), gun = z.wep && GUNS[z.wep.kind], mel = z.wep && MELEE[z.wep.kind], point = (i, p) => { const S = z.ch.world(2 + i, [0, 0, 0]); return [Math.atan2(-(p.x - S.x), -(p.z - S.z)), Math.atan2(p.y - S.y, Math.hypot(p.x - S.x, p.z - S.z))]; };
    c.turn = 0; c.jaw = 0;
    if (z.leap) { if (this.fly(z, t, d, to, dt, point, A)) return; z.leap = null; } else if (up && !gun && z.aware > 0 && this.leaps(z, t, d, to, dt)) return;
    if (!up) { // even on the floor it scratches and bites whoever is close enough
      z.st = 4; c.wx = c.wz = 0; c.yaw = to;
      if (z.drunk === 3) this.creep(z, t, d, to, dt, pick, point, A);
      for (const h of HOLDS) if (this.grip(z.key, h) && d_.power < 0.5) this.cast('let', { k: z.key, h }); if (d < 1.2 && d_.power > 0.5) { this.jaws(z, t, dt); for (const h of [0, 1]) this.rake(z, t, h, dt); } return;
    }
    if (gun && z.los && d < 15 && z.aware > 0) {
      if (d > 5) go(t.x, t.pz, z.spd * 0.4, to); else out(6, 0, 0, to); z.st = 6; const [y, p] = point(1, V(t.x, t.y + 0.1, t.pz)); z.off ||= [0.1, 0.04]; A(1, y + z.off[0] + Math.sin(w * 1.7) * 0.07, p + z.off[1] + Math.sin(w) * 0.06, 160);
      z.fireT -= dt; if (z.fireT <= 0) { z.fireT = rand(0.9, 2.3) + gun.rate; if (z.wep.mag > 0) { z.wep.mag--; const e = () => rand(-1, 1) + rand(-1, 1); z.off = [e() * 0.105, e() * 0.06]; /* where the next shot goes astray */ const s = this.handPos(z, 1, V(0, 0.06, 0)), a = this.armDir(z, 1); this.noise(z.x, z.pz, gun.loud * 0.6); this.cast('shot', { o: z.key, k: z.wep.kind, p: s.toArray().map(r3), d: a.toArray().map(r3), s: (Math.random() * 1e9) | 0, h: 1 }); d_.hit(3, [-a.x * gun.kick, gun.kick * 0.3, -a.z * gun.kick], xyz(s)); } else { this.release(z.wep, null); z.wep = null; } }
      return;
    }
    if (d < (mel ? 1.5 : 1.25) && z.los && !gun) {
      // Hands grab hold and rip, or rake with the nails, while the mouth clamps on and chews.
      const press = clamp((d - 0.32) * 3.2, 0.3, 1.5); out(3, -Math.sin(to) * press + t.vx * 0.6, -Math.cos(to) * press + t.vz * 0.6, to); if (mel) z.st = 7; const low = t.y < 0.6, hs = z.hands ||= [{ t: 0 }, { t: 0 }];
      for (const h of [0, 1]) {
        if (h && mel) { // a weapon in the right hand: raise it, swing, and leave the grabbing to the left
          z.swT = ((z.swT || 0) + dt) % 1.5; const [y, q] = point(1, V(t.x, t.y + 0.3, t.pz)); A(1, y, z.swT < 0.85 ? 1.9 : q - 0.5, z.swT < 0.85 ? 120 : 420);
          const P = this.handPos(z, 1, V(0, mel.tip * 0.7, HAND_Z)), o = z.wepP, S = z.wepS ||= {}; z.wepP = P; if (!o || dt <= 0) continue; const vel = P.clone().sub(o).divideScalar(dt).sub(V(z.vx, 0, z.vz)); if (vel.length() > 60) { S.vs = []; continue; }
          if (z.swT > 0.9 && z.swT < 1.25 && !(z.hitT > this.time)) { const n = t.ch.near(P); if (n && n.d < 0.2) { const v = mel.kind === 3 ? 7 : this.press(S, vel, t, n); if (v > 2.2) { z.hitT = this.time + 0.9; this.maul(z, t, n, mel, clamp(v / 6, 0.4, 1.2)); } } else this.press(S, vel, t, n || { n: [0, 0, 1], part: 1 }); } continue;
        }
        const g = this.grip(z.key, h), s = h ? 1 : -1, H = hs[h]; H.t -= dt;
        if (g) {
          H.m = 0; const [y, q] = point(h, V(...(g.at || [t.x, t.y, t.pz]))); g.rip ||= rand(1.1, 2.2);
          if (g.T < g.rip) { A(h, y, q, 90); continue; }
          g.yank = 1; A(h, y - s * 0.5, q - 0.9, 420); if (g.T > g.rip + 0.22) { this.cast('let', { k: z.key, h }); H.t = 0; H.rake = 1; this.tear(z, t, { part: g.part, lp: g.l }, 0, 4); } continue;
        }
        if (H.t <= 0) { H.m = H.rake || z.noGrab > 0 || Math.random() < 0.6 ? 2 : 1; H.rake = 0; H.T = H.t = H.m === 2 ? 0.9 : rand(0.7, 1.3); H.p = [rand(-0.1, 0.1), rand(-0.05, 0.42), 0]; H.hit = 0; }
        const p = low ? V(t.x, t.y, t.pz) : t.ch.world(1, H.m === 2 ? H.p : [-s * 0.12, 0.12 + Math.sin(w * 2 + h) * 0.08, 0]), [y, q] = point(h, p);
        if (H.m === 2) { const k = 1 - H.t / H.T; if (k < 0.45) A(h, y - s * 0.6, q + 1.2, 220); else { A(h, y + s * 0.45, q - 0.7, 460); this.rake(z, t, h, dt, H); } continue; }
        A(h, y - s * 0.05, q + Math.sin(this.time * 9 + h * 2) * 0.12, 110); if (z.noGrab > 0) continue; const n = t.ch.near(this.handPos(z, h)); if (n && n.d < 0.14) this.cast('grip', { k: z.key, h, t: 'c', id: t.key, part: n.part, l: n.lp.map(r3) });
      }
      // Someone lying down is out of reach: drop on top of them.
      z.dive = (z.dive ?? rand(0.2, 1)) - dt; if (low && d < 0.75 && z.dive <= 0) { z.dive = rand(5, 8); d_.stun = 0.3; }
      this.jaws(z, t, dt); return;
    }
    if (z.aware > 0) {
      z.wy = z.yaw; z.wt = 0; const near = z.los && d < 6 && (!this.map.lay || Math.abs(t.y - z.y) < 1) ? { x: t.x, z: t.pz } : null; let n = W_.next(z.x, z.pz, z.y) || { x: t.x, z: t.pz }; const g = n.gate; z.chew = 0; for (const h of HOLDS) if (this.grip(z.key, h)) this.cast('let', { k: z.key, h });
      if (near && !g) n = near; if (z.stuck > 0) { z.stuck -= dt; go(z.x + Math.cos(z.sa), z.pz + Math.sin(z.sa), 1.2); }
      else {
        go(n.x, n.z, z.spd); if (z.moved < 0.25) z.jam = (z.jam || 0) + dt; else z.jam = Math.max(0, (z.jam || 0) - dt * 2); const shut = g && (gateBlocked(g) || g.doors.some(i => !this.doors[i].off));
        if (shut && Math.abs(g.ax ? z.x - g.x : z.pz - g.z) < 1.15 && (gateBlocked(g) || z.jam > 0.7)) { // pound on whatever is in the way
          const yaw = g.ax ? (z.x > g.x ? Math.PI / 2 : -Math.PI / 2) : (z.pz > g.z ? 0 : Math.PI); go(n.x, n.z, 0.9, yaw); z.st = 2; for (const h of [0, 1]) A(h, yaw, 0.35 + Math.sin(this.time * 8 + h * 2.6 + z.id) * 0.95, 190); this.pound(z, g, yaw, dt); return;
        }
        if (z.jam > 1.4) { z.jam = 0; z.stuck = rand(0.5, 1.1); z.sa = rand(0, 6.28); }
      }
      if (d < 9 && z.los) for (const h of [0, 1]) if (!(h && z.wep)) A(h, z.yaw + (h ? -0.06 : 0.06) + Math.sin(w * 0.8 + h) * 0.12, -0.12 + Math.sin(w + h * 2) * 0.2, 45); return;
    }
    roam();
  }
  // The most drunk never get up. They crawl about, crawl after whoever they have noticed, batter what is in the way from
  // down there, and claw at the legs of whoever they reach.
  creep(z, t, d, to, dt, pick, point, A) {
    const c = z.ctl, W_ = this.world, near = z.los && (!this.map.lay || Math.abs(this.world.low(t.x, t.pz, t.y) - this.world.low(z.x, z.pz, z.y)) < 0.3); let a = to, go = 1;
    if (z.aware <= 0) { pick(z.y + 0.15, 1); a = z.wa ?? z.yaw; go = z.ws ? 1 : 0; }
    else if (near && d < 0.6) go = 0;
    else if (z.stuck > 0) { z.stuck -= dt; a = z.sa; }
    else {
      const n = !(near && d < 6) && W_.next(z.x, z.pz, z.y), g = n && n.gate; if (n) a = Math.atan2(-(n.x - z.x), -(n.z - z.pz)); z.jam = z.moved < 0.12 ? (z.jam || 0) + dt : Math.max(0, (z.jam || 0) - dt * 2);
      if (g && (gateBlocked(g) || g.doors.some(i => !this.doors[i].off) && z.jam > 0.7) && Math.abs(g.ax ? z.x - g.x : z.pz - g.z) < 1.3) {
        a = g.ax ? (z.x > g.x ? Math.PI / 2 : -Math.PI / 2) : (z.pz > g.z ? 0 : Math.PI); go = 0; for (const h of [0, 1]) A(h, a, 0.5 + Math.sin(this.time * 8 + h * 2.6 + z.id) * 0.8, 190); this.pound(z, g, a, dt);
      } else if (z.jam > 2) { z.jam = 0; z.stuck = rand(0.8, 1.6); z.sa = a + rand(1, 2) * (Math.random() < 0.5 ? 1 : -1); }
    }
    z.yaw = a; c.yaw = a; c.wx = -Math.sin(a) * go; c.wz = -Math.cos(a) * go;
    if (z.aware > 0 && near && d < 0.9) { c.yaw = to; for (const h of [0, 1]) { const H = (z.hands ||= [{ t: 0 }, { t: 0 }])[h], s = h ? 1 : -1, k = (this.time * 1.1 + z.id * 0.37 + h * 0.5) % 1, [y, q] = point(h, t.ch.world(4 + h, [0, -0.2, 0])); H.m = 2; if (k < 0.45) A(h, y - s * 0.5, q + 0.9, 220); else A(h, y + s * 0.4, q - 0.2, 460); } }
  }
  // Now and then one leaps at somebody in front of it: over what lies in between, or into the boards.
  leaps(z, t, d, to, dt) {
    z.leapT = Math.max(0, (z.leapT ?? rand(0, 3)) - dt); if (z.leapT > 0 || d < LEAP.near || d > LEAP.far || t.y - z.y > 0.7 || z.y - t.y > 0.9 || HOLDS.some(h => this.grip(z.key, h)) || Math.abs(wrapAngle(z.doll.yaw - to)) > 0.45) return false;
    z.leapT = LEAP.wait * rand(0.7, 1.3); if (Math.random() > LEAP.chance) return false; const f = fwd(to), W_ = this.world, high = W_.ray(z.x, z.y + 0.35, z.pz, f.x, 0, f.z, d - 0.2); if (high && !high.gate) { z.leapT = 1; return false; } // a wall
    const low = W_.ray(z.x, z.y - 0.45, z.pz, f.x, 0, f.z, d - 0.2) || this.dead.some(c => c.doll && c !== z && c.doll.pos.some(p => { const x = p.x - z.x, y = p.z - z.pz, k = x * f.x + y * f.z; return k > 0.2 && k < d && Math.abs(x * f.z - y * f.x) < 0.3; })), up = high || low ? LEAP.over : LEAP.up, go = clamp((d - 0.1) / (up / 4.9 + 0.12), 2.4, LEAP.go);
    z.leap = { t: 0, v: 0, hit: 0 }; z.doll.jump(f.x * go - z.vx, up, f.z * go - z.vz, LEAP.air); this.cast('groan', { z: z.id }); return true;
  }
  // In the air, and for a moment after: loose, but the hands reach out, hold, rip and claw, and the mouth bites what it meets.
  fly(z, t, d, to, dt, point, A) {
    const J = z.leap, c = z.ctl, b = z.doll.bodies[1].linvel(), v = Math.hypot(b.x, b.z); J.t += dt; if (!z.doll.air && J.t > 0.2) return false; z.st = 5; z.yaw = c.yaw = to; c.wx = c.wz = 0;
    if (J.hit < 1) for (const g of this.world.gates) if (g.planks && Math.hypot(g.x - z.x, g.z - z.pz) < g.w / 2 + 0.8 && Math.abs(g.ax ? z.x - g.x : z.pz - g.z) < 0.75 && J.v > 2 && v < J.v * 0.6) { J.hit = 1; this.gate(z, { g: g.id, op: 'dmg', n: J.v * LEAP.slam, gl: 0 }); break; } // slammed into the boards
    J.v = Math.max(v, J.v - dt * 4); if (d > 1.6) { for (const h of [0, 1]) { const [y, p] = point(h, V(t.x, t.y + 0.1, t.pz)); A(h, y, p, 90); } return true; }
    for (const h of [0, 1]) {
      const g = this.grip(z.key, h), s = h ? 1 : -1, [y, q] = point(h, g?.at ? V(...g.at) : V(t.x, t.y + 0.05, t.pz)); if (h && z.wep) { A(h, y, q, 90); continue; }
      if (g) { g.rip ||= rand(0.7, 1.3); if (g.T < g.rip) A(h, y, q, 90); else { g.yank = 1; A(h, y - s * 0.5, q - 0.9, 420); if (g.T > g.rip + 0.22) { this.cast('let', { k: z.key, h }); this.tear(z, t, { part: g.part, lp: g.l }, 0, 4); } } continue; }
      A(h, y - s * 0.05, q, 110); const n = z.noGrab > 0 ? null : t.ch.near(this.handPos(z, h)); if (n && n.d < 0.14) this.cast('grip', { k: z.key, h, t: 'c', id: t.key, part: n.part, l: n.lp.map(r3) }); else this.rake(z, t, h, dt);
    }
    this.jaws(z, t, dt); return true;
  }
  // Pounding on whatever closes an opening.
  pound(z, g, yaw, dt) {
    z.gateT += dt; if (z.gateT < 1.25) return; z.gateT = 0; if (gateBlocked(g)) return this.gate(z, { g: g.id, op: 'dmg', n: g.planks ? 22 : 40, gl: g.planks ? 0 : 1 });
    const o = g.doors.map(i => this.doors[i]).filter(o => !o.off)[0]; if (o) this.doorHit({ d: o.id, n: 15, i: [-Math.sin(yaw) * 22, 0, -Math.cos(yaw) * 22] });
  }
  // Where the face of z is really up against the body of p right now: { part, lp }, or null. No distance counts here, only
  // what the physics found to be touching: the head itself, not a hand or the trunk.
  touch(z, p) {
    const w = this.world.w, head = z.doll?.cols[0]; if (!head || !p.doll) return null; const by = []; w.contactPairsWith(head, c => by.push(c)); let best = null;
    for (const c of by) {
      const b = c.parent(), part = b ? p.doll.bodies.findIndex(q => q.handle === b.handle) : -1; if (part < 0) continue;
      w.contactPair(head, c, (m, flip) => { for (let k = 0; k < m.numContacts(); k++) { const e = m.contactDist(k), l = flip ? m.localContactPoint2(k) : m.localContactPoint1(k); if (e > BITE.skin || !l || l.z > -0.02 || best && best.e <= e) continue; best = { e, part, l: [l.x, l.y, l.z] }; } });
    }
    if (!best) return null; const P = t0.set(...best.l).applyQuaternion(q0.copy(head.rotation())).add(head.translation()), n = p.ch.near(P, best.part); return n && { part: best.part, lp: n.lp };
  }
  // The mouth has to be pressed on for a moment before it clamps down. It works its way in with the head shaking, for as long
  // as it stays on, then lets go and jerks back. Only a hard jerk takes a piece along.
  jaws(z, p, dt) {
    const c = z.ctl, g = this.grip(z.key, 2), on = this.touch(z, p), now = this.time; if (on) z.onT = now;
    if (!g) {
      z.chew = 0; const J = z.jerk;
      if (J) { // the jerk: how fast the mouth gets away from where it bit
        c.jaw = 1; c.look = 0.65; J.t -= dt; const b = p.doll?.bodies[J.part], Q = b && p.ch.world(J.part, J.lp), M = z.ch.world(0, MOUTH); if (!b) { z.jerk = null; return; }
        const u = z.doll.bodies[0].velocityAtPoint(xyz(M)), v = b.velocityAtPoint(xyz(Q)); J.v = Math.max(J.v, Math.hypot(u.x - v.x, u.y - v.y, u.z - v.z)); const torn = J.v > BITE.rip; if (!torn && J.t > 0) return; z.jerk = null; z.biteT = rand(0.7, 1.5); if (torn) this.tear(z, p, J, J.n, J.part === 0 ? 9 : 7); return;
      }
      z.press = on ? (z.press || 0) + dt : Math.max(0, (z.press || 0) - dt * 2); if (z.biteT > 0 || z.noGrab > 0) { z.press = 0; return; } const m = p.ch.near(z.ch.world(0, MOUTH)); if (!m || m.d > 0.5) return; c.jaw = 1; const H = z.ch.world(0, [0, 0, 0]), M = p.ch.world(m.part, m.lp); c.look = clamp(Math.atan2(M.y - H.y, Math.hypot(M.x - H.x, M.z - H.z) + 0.05), -0.8, 0.4);
      c.turn = clamp(wrapAngle(Math.atan2(-(M.x - H.x), -(M.z - H.z)) - c.yaw), -0.7, 0.7);
      if (z.doll.up) { const F = (this.grip(z.key, 0) || this.grip(z.key, 1) ? BITE.pull : BITE.lean) * dt / (M.distanceTo(H) || 1); z.doll.hit(0, [(M.x - H.x) * F, (M.y - H.y) * F, (M.z - H.z) * F]); }
      if (on && z.press > BITE.press) { z.press = 0; this.cast('grip', { k: z.key, h: 2, t: 'c', id: p.key, part: on.part, l: on.lp.map(r3) }); z.chewT = 0.12; z.chews = 3 + (Math.random() * 3 | 0); } return;
    }
    const w = now * 11 + z.id, q = z.chewT -= dt; c.jaw = 1; if (now - z.onT > BITE.lost) { this.cast('let', { k: z.key, h: 2 }); z.biteT = 0.5; z.chew = 0; return; } // it has slipped off
    c.look = -0.12 + Math.sin(w) * 0.28; c.turn = Math.sin(w * 0.63) * 0.45; if (q > 0) return;
    if (z.chew >= z.chews) { this.cast('let', { k: z.key, h: 2 }); z.jerk = { t: 0.3, v: 0, part: g.part, lp: g.l, n: z.chew }; const B = z.ch.world(0, [0, 0, 0]).sub(p.ch.world(g.part, g.l)).normalize().multiplyScalar(rand(...BITE.jerk)); z.doll.hit(0, [B.x, B.y * 0.5, B.z]); return; }
    if (on) { z.chew++; z.chewT = rand(0.4, 0.6); this.hurt({ k: p.key, m: [this.bite(g.part, g.l, z.chew), [g.part, MK.BLOOD, ...g.l, r3(0.07 + z.chew * 0.012), 0, 0, 0]], d: 2, i: [rand(-6, 6), 1, rand(-6, 6)], pt: g.part, fx: 'chew' }); }
  }
  // How far in the teeth are. Arms, legs and heads lose pieces but always stay attached.
  bite(part, l, n) { return [part, MK.BITE, ...l, r3(Math.min(0.03 + n * 0.011, part > 1 ? 0.07 : part ? 0.105 : 0.066)), 0, 0, 0]; }
  tear(z, p, h, n, d) { const f = fwd(z.yaw), L = h.lp.map(r3); this.hurt({ k: p.key, m: [this.bite(h.part, L, n + rand(2, 4)), [h.part, MK.BLOOD, ...L, r3(rand(0.09, 0.15)), 0, 0, 0]], d, i: [f.x * -9, 2, f.z * -9], pt: h.part, fx: 'tear' }); }
  // Nails: wherever a moving hand meets the body it leaves four lines along the way it went.
  rake(z, p, i, dt, H = (z.hands ||= [{ t: 0 }, { t: 0 }])[i]) {
    const P = this.handPos(z, i), o = H.at, now = this.time, n = p.ch.near(P); H.at = P.clone(); if (!n || n.d > NAILS.near + 0.05) H.slid = 0; if (n && H.d !== undefined && dt > 0 && (H.d - n.d) / dt > NAILS.fly) H.came = now; H.d = n ? n.d : undefined; if (!o || now - (H.seen || 0) > 0.1) { H.seen = now; return; } H.seen = now; if (now < (H.next || 0) || dt <= 0) return;
    // A hand that is not swiping only touches, whoever is moving. One that is has to come flying in, press close, and drag for a moment.
    const v = P.clone().sub(o), go = Math.min(v.length() / dt, Math.hypot(v.x / dt - p.vx, v.y / dt, v.z / dt - p.vz)); if (!n || n.d > NAILS.near || go < (H.m === 2 ? NAILS.swipe : NAILS.fling)) { H.on = 0; return; } if ((H.on = (H.on || 0) + dt) < NAILS.hold) return; H.on = 0;
    if (now - (H.came ?? -9) > NAILS.fresh) { if (H.slid) return; H.slid = 1; if (Math.random() > NAILS.slide) return; } H.next = now + NAILS.rest; v.normalize(); const l = v.clone().transformDirection(p.ch.inv[n.part]), L = n.lp.map(r3), a = l.cross(V(...n.n)); if (a.length() < 0.2) return; const m = [[n.part, MK.CLAW, ...L, r3(rand(0.08, 0.12)), ...a.normalize().toArray().map(r3)]]; // the mark remembers the way across the four lines
    if (Math.random() < 0.4) m.push([n.part, MK.BITE, ...L, r3(rand(0.024, 0.036)), 0, 0, 0]); this.hurt({ k: p.key, m, d: r2(3 * clamp(go / 4, 0.6, 1.7)), i: [v.x * 12, v.y * 4, v.z * 12], pt: n.part, fx: 'claw' });
  }
  // A zombie lands the weapon it carries.
  maul(z, p, h, mel, k = 1) {
    if (mel.kind === 3) k = 1; const f = fwd(z.yaw), F = 14 * k + Math.min(4, z.wep?.d.mass || 1) * 7, L = h.lp.map(r3), m = mel.kind === 3 ? [[h.part, MK.BITE, ...L, 0.055, 0, 0, 0], [h.part, MK.SLASH, ...L, 0.12, 0.2, -0.95, 0.2]] : [[h.part, MK.BRUISE, ...L, 0.11, 0, 0, 0]];
    m.push([h.part, MK.BLOOD, ...L, r3(rand(0.08, 0.14)), 0, 0, 0]); this.hurt({ k: p.key, m, d: r2(15 * k), i: [f.x * F, 2, f.z * F], pt: h.part, fx: 'rip' });
  }

  // ---- seeing
  camera(p, dt) {
    const c = this.gfx.cam, me = this.me; if (c.view?.enabled) c.clearViewOffset(); if (c.fov !== 74) { c.fov = 74; c.updateProjectionMatrix(); } this.viewed = p; const own = p === me || !this.first, yaw = own ? me.yaw : p.yaw, d = fwd(yaw, own ? me.pitch : p.pitch), head = p.ch.world(0, [0, 0.04, 0]), b = p.ch.c;
    if (this.eyeOf !== p || this.eye.distanceToSquared(head) > 4) { this.eye.copy(head); (this.piv ||= V()).set(b.x, b.y + 0.85, b.z); this.eyeOf = p; } else {
      const k = 1 - Math.exp(-dt * 16), v = 1 - Math.exp(-dt * 9), s = 1 - Math.exp(-dt * 14); this.eye.x = lerp(this.eye.x, head.x, k); this.eye.z = lerp(this.eye.z, head.z, k); this.eye.y = lerp(this.eye.y, head.y, v);
      // The middle of the circle glides after the trunk, so a wobbling head does not shake the picture.
      this.piv.x = lerp(this.piv.x, b.x, s); this.piv.z = lerp(this.piv.z, b.z, s); this.piv.y = lerp(this.piv.y, b.y + 0.85, 1 - Math.exp(-dt * 4));
    }
    if (this.first) { this.gap = 0; c.position.copy(this.eye).addScaledVector(fwd(yaw), 0.1); }
    else {
      // Straight back from there, stopping short of walls, floors and ceilings.
      const o = this.piv, n = t1.copy(d).negate(), q = this.world.ray(o.x, o.y, o.z, n.x, n.y, n.z, this.zoom + 0.25), want = q ? clamp(q.t - 0.22, 0.05, this.zoom) : this.zoom; this.gap = want < (this.gap ?? 0) ? Math.max(want, lerp(this.gap, want, q ? 1 : 1 - Math.exp(-dt * 14))) : lerp(this.gap || 0, want, 1 - Math.exp(-dt * 9)); c.position.copy(o).addScaledVector(n, this.gap);
    }
    c.lookAt(t0.copy(c.position).add(d)); if (this.shake > 0.01) { this.shake *= Math.exp(-dt * 5); c.rotateZ(rand(-1, 1) * this.shake * 0.05); c.rotateX(rand(-1, 1) * this.shake * 0.04); } c.updateMatrixWorld(); ear.x = p.x; ear.z = p.pz; ear.yaw = yaw;
  }
  spectate(dt) {
    this.deadT += dt; const me = this.me, live = [...this.players.values()].filter(p => p.alive); this.gaze(me, dt);
    if (this.deadT < 3 || !live.length) { const f = this.first, z = this.zoom; this.first = false; this.zoom = Math.max(2.5, z); this.camera(me, dt); this.first = f; this.zoom = z; return; }
    let i = live.findIndex(p => p.pid === this.spec); if (i < 0) i = 0; if (input.next) i = (i + input.next + live.length) % live.length; this.spec = live[i].pid; this.camera(live[i], dt);
  }
  draw(dt) {
    const g = this.gfx, cam = g.cam; cam.updateMatrixWorld(); g.look(cam, this.viewed?.ch.c || this.me.ch.c); const sh = [], box = (x, y, z, r) => [x - r, Math.max(0, y - r), z - r, x + r, y + r, z + r], seen = (p, r, b = box(p.x, p.y, p.z, r)) => g.sees(b) || g.casts(b);
    const hot = new Set(), hz = new Set(); let gl = -1, gq = -1; if (this.playing && this.me.alive) for (const a of this.me.arms) { const h = a.hover; if (h?.kind === 'obj' && h.ref.kind !== 'chair') hot.add(h.ref.id); if (h?.kind === 'door') hot.add(h.ref.key); if (h?.kind === 'gate') { gl = h.ref.id; gq = h.q ?? -1; } if (h?.kind === 'char') hz.add(h.ref); }
    g.beginItems(); for (const o of this.objs.values()) if (seen(t0.setFromMatrixPosition(o.mat), o.d.rad + 0.3) && t0.distanceToSquared(cam.position) < 4900) g.item(o.kind, o.mat, hot.has(o.id));
    const mm = new T.Matrix4(), part = (m, x, y, z, a, b, c, col, glow) => g.slab(mm.makeScale(a, b, c).setPosition(x, y, z).premultiply(m), col, glow), solid = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler();
    for (const d of this.doors) if (seen(d.vp || d.pos, 1.5)) {
      const h = d.half, f = hot.has(d.key), X = (u, y, n, a, b, c, col) => (d.ax ? part(d.mat, n, y, u, c, b, a, col, f) : part(d.mat, u, y, n, a, b, c, col, f)), L = (d.ax ? h[2] : h[0]) * 2, H = h[1] * 2; X(0, 0, 0, L, H, 0.044, d.col); X(0, -H / 2 + 0.16, 0, L - 0.08, 0.22, 0.05, 0xc3c8cb); X(0, 0.42, 0, L * 0.5, 0.62, 0.05, 0xd7e6ec); X(0, 0.42, 0, L * 0.5 + 0.05, 0.02, 0.054, 0xf0efeb); for (const s of [-1, 1]) X(d.dir * L * 0.38, -0.08, s * 0.05, 0.03, 0.2, 0.05, 0x33383d);
    }
    for (const a of this.world.gates) if (a.planks && seen(t0.set(a.x, a.y + 1.2, a.z), 1.6)) for (let i = 0; i < 4; i++) if (a.planks >> i & 1) { const b = boardBox(a, i), tilt = Math.sin(a.id * 7.1 + i * 3.3) * 0.045; solid.compose(t0.set(b[0], b[1], b[2]), q.setFromEuler(e.set(a.ax ? tilt : 0, 0, a.ax ? 0 : tilt)), t1.set(b[3] * 2, 0.2, b[5] * 2)); g.slab(solid, i % 2 ? 0xb9854f : 0xc6935c, gl === a.id && (gq < 0 || gq === i)); }
    g.endItems(); g.panes(this.world.gates);
    for (const c of this.chars()) { const m = c.ch.mesh; if (!c.alive && !c.still && !c.doll) { c.ch.match(); continue; } const p = c.ch.c, b = c.ch.box(), near = p.distanceToSquared(cam.position) < 8100; m.layers.mask = (near && g.sees(b) ? 1 : 0) + (near && g.casts(b) ? 2 : 0); if (m.layers.mask & 1) c.ch.detail(innerHeight * g.scale / (2 * Math.tan(cam.fov * Math.PI / 360) * Math.max(0.1, Math.sqrt(p.distanceToSquared(cam.position)) - 0.6))); c.ch.u.uHide.value = this.playing && c === this.viewed && (this.gap || 0) < 0.45 ? 1 : 0; c.ch.u.uGlow.value = hz.has(c) ? 0.14 : 0; c.ch.match(); if (near && g.sees([p.x - 1, 0, p.z - 1, p.x + 1, 0.5, p.z + 1])) sh.push([p.x, p.z, 0.95, this.world.low(p.x, p.z, p.y)]); }
    g.shadows(sh);
    this.dots.forEach((m, i) => { const o = this.playing && this.me.alive && this.heldBy(this.me.key, i); m.visible = false; if (!o || !GUNS[o.kind]) return; const d = this.bore(this.me, i), s = this.handPos(this.me, i, V(0, o.d.muzzle[1] - o.d.grip[1], -0.02)), w = this.world.ray(s.x, s.y, s.z, d.x, d.y, d.z, 45); let t = w ? w.t : 45; for (const z of this.zoms) if (z.alive) { const h = z.ch.ray(s, d, t); if (h) t = h.t; } if (t < 0.6) return; s.addScaledVector(d, t - 0.02); m.position.copy(s); m.scale.setScalar(0.0032 * s.distanceTo(cam.position) + 0.004); m.visible = true; });
    { const f = this.playing ? this.found((p, r) => g.sees(box(p.x, p.y, p.z, r))) : [], v = this.viewed?.ch; g.reveal(f, v && !v.u.uHide.value && f.some(c => v.c.distanceToSquared(c.c) < 36) ? v : null); } g.update(dt); g.render(this.viewed?.ch.c || this.me.ch.c);
  }

  // ---- interface text
  toast(s) { const e = $('toast'); e.textContent = s; e.classList.add('on'); clearTimeout(this.tt); this.tt = setTimeout(() => e.classList.remove('on'), 4200); }
  ui() { const n = this.players.size; $('server').textContent = this.moving ? 'Reconnecting' : this.net.mode === 'solo' ? 'Solo' : `Server ${this.net.room}, ${n} of 10 players`; }
  hud() {
    const me = this.me; ['dropL', 'dropR'].forEach((id, i) => { const o = me.alive && this.heldBy(me.key, i), z = this.grip(me.key, i), e = $(id), n = o && (NAMES[o.kind] || o.kind), s = o ? (GUNS[o.kind] ? `Drop ${n}, ${me.arms[i].rel > 0 ? 'loading' : `${o.mag} | ${o.res}`}` : `Drop ${n}`) : z ? 'Let go' : ''; if (e.dataset.s !== s) { e.dataset.s = s; e.textContent = s; e.hidden = !s; } });
    const dead = !me.alive; if (this.wasDead !== dead) { this.wasDead = dead; document.body.classList.toggle('dead', dead); } if (dead) me.limp = false; if (this.wasLimp !== !!me.limp) { this.wasLimp = !!me.limp; $('limp').classList.toggle('on', this.wasLimp); $('limp').setAttribute('aria-pressed', this.wasLimp); }
  }
}
