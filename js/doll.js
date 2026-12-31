// Active ragdoll. A character is twelve rigid bodies: head and trunk, and each arm and leg in two halves that fold in
// the middle, with hands on the forearms and feet on ankles. Nothing outside the body ever holds it up or moves it.
// Every muscle is a torque between two neighbours, so what goes into a leg comes back into the trunk. Standing is
// two flat feet and stiff ankles, walking is falling and catching yourself, and getting up is arms and legs shoving
// against the floor.
import * as T from '../vendor/three.min.js';
import R from '../vendor/rapier.min.js';
import { clamp, rand, wrapAngle } from './util.js';

export const HEAD = 0, BODY = 1, ARML = 2, ARMR = 3, LEGL = 4, LEGR = 5, FORE = 6, SHIN = 8, FOOT = 10, PARTS = 12;
export const HIP = [0.1, 0.63], LEG = 0.63, SH = [0.2, 1.21], HAND = 0.52, HAND_R = 0.082, HEAD_Y = 1.53, HEAD_R = 0.145, BODY_Y = 0.97;
// Where the halves of an arm and a leg meet, how high the ankle is, the sole (half width, half length, how far its middle
// is ahead of the ankle) and how far a limb folds: until its halves touch.
export const ELB = 0.26, KNEE = 0.2775, ANK = LEG - 2 * KNEE, SOLE = [0.059, 0.103, 0.054], FOLD = 2.45;
// Which part each of the last six hangs on, and where.
export const HANG = { 6: [2, 0, -ELB], 7: [3, 0, -ELB], 8: [4, -KNEE, 0], 9: [5, -KNEE, 0], 10: [8, -KNEE, 0], 11: [9, -KNEE, 0] };
// Collision groups: membership in the high half, filter in the low half.
export const G = { WALL: 1, CHAR: 2, PROP: 4, HELD: 8, BITS: 16, DOOR: 32, LIMB: 64, FLOOR: 128, DEAD: 256 };
const SOLID = G.WALL | G.FLOOR;
const grp = (m, f) => ((m << 16) | f) >>> 0;
export const GROUPS = {
  wall: grp(G.WALL, 0xffff), floor: grp(G.FLOOR, 0xffff), char: grp(G.CHAR, SOLID | G.CHAR | G.LIMB | G.PROP | G.DOOR | G.DEAD), arm: grp(G.LIMB, SOLID | G.CHAR | G.LIMB | G.PROP | G.DOOR | G.DEAD),
  // Legs wade through the dead, or every body on the floor would trip everyone.
  leg: grp(G.LIMB, SOLID | G.CHAR | G.LIMB | G.PROP | G.DOOR),
  prop: grp(G.PROP, SOLID | G.CHAR | G.LIMB | G.PROP | G.HELD | G.DOOR), held: grp(G.HELD, SOLID | G.PROP), bits: grp(G.BITS, SOLID | G.DOOR),
  door: grp(G.DOOR, G.CHAR | G.LIMB | G.PROP | G.BITS | G.DEAD), limp: grp(G.DEAD, SOLID | G.DOOR | G.DEAD | G.CHAR | G.LIMB),
  // A foot in mid-step passes over small litter, but not through the ground, furniture or people.
  lift: grp(G.LIMB, SOLID | G.CHAR | G.LIMB | G.DOOR),
};
// Where each part's frame sits when standing.
export const REST = [[0, HEAD_Y, 0], [0, BODY_Y, 0], [-SH[0], SH[1], 0], [SH[0], SH[1], 0], [-HIP[0], HIP[1], 0], [HIP[0], HIP[1], 0], [-SH[0], SH[1], -ELB], [SH[0], SH[1], -ELB], [-HIP[0], HIP[1] - KNEE, 0], [HIP[0], HIP[1] - KNEE, 0], [-HIP[0], ANK, 0], [HIP[0], ANK, 0]];
// How thoroughly the physics is solved: steps per tick and passes per step. Feet under a heavy trunk need the passes.
export const SOLVE = [4, 6];
const MASS = [3, 24, 1.6, 1.6, 4.4, 4.4, 1.4, 1.4, 2.6, 2.6, 1, 1];
// Learned by trial and error in simulation (see README): how a body places its feet and leans.
export const TUNE = { kp: 583.4, kd: 0.0897, sp: 2603, sd: 0.027, max: 480, T: 0.2473, Tv: 0.00331, fv: -0.137, fe: 0.007495, lat: 0.02951, lv: 0.3958, le: -0.04068, lean: -0.03883, lerr: 0.2895, push: 0.165, pv: -0.037, tuck: 0.96, fd: 0.000941, ld: 0.03571, ki: 0.02282, kl: -0.019, pl: 0.1502, kp2: 0.02824, co: 0.3301 };
// Everyday footwork: how far the hips turn into a sidestep, how much slower a moving body turns, how firmly
// a standing one steps back to its spot, and how quickly it changes its mind about speed.
export const STEP = { hip: 1, slow: 1.6, turn: 4.8, home: 2.784, near: 0.5641, acc: 5.8 };
export const RECOVER = { kp: 1332, kd: 0.131, sp: 2730, sd: 0.04, max: 306.961, T: 0.2915, Tv: 0.0271, fv: -0.08917, fe: -0.0302, lat: 0.02957, lv: -0.2975, le: 0.02473, lean: 0.07729, lerr: 0.189, push: 0.04709, pv: -0.085, tuck: 0.96, fd: -0.1223, ld: -0.1589, ki: 0.1186, kl: 0.148, pl: 0.01767, kp2: 0.1569, co: 0.7585 };
const WALLS = grp(G.LIMB, G.WALL), THROUGH = grp(G.LIMB, G.FLOOR | G.CHAR | G.LIMB | G.PROP | G.DOOR);
const FEEL = grp(G.LIMB, SOLID | G.PROP); // what counts as something to lie or stand on
// When getting up does not work. tries: how long the usual way is tried before it just stands up from however it lies,
// on something raised or leaning on something (lean: on the floor), slump: when a stand that is not getting upright is
// begun again, vary and force: how much more the push changes and how much harder it is with each failure, again: how often,
// roll: when to start rolling off, for how long (over), how high the limbs are held (rise).
export const PERCH = { tries: 1.021, lean: 3.636, slump: 10.53, vary: 0.3037, again: 0.2871, force: 0.08187, roll: 1.471, over: 1.393, rise: 0.201, across: 0.1383, quick: 15.23, hung: 0.5951, cross: 0.3367, row: 6.491, beat: -0.05665, crab: 1.701, flip: 0.748 };
export const RISE = { a1: 0.2712, b1: -0.4284, ls: 0.8697, as: 1.116, kl: 1356, ka: 367.2, ra: 27.05, kd: 0.02923, ml: 370.2, ma: 157.7, kb: 0.8319, kz: 0.7237, kr: 0.1168, kk: 544.3, eb: -0.01452, ez: 1.241, er: 0.2308, ek: 155.6, ak: 107.8, hold: 0.06921, h: 0.3637, u: 0.3865 };
export const SETTLE = { spin: 9, time: 0.2, kd: 5 };
// How far an ankle goes: toes up and down, turning, and rolling sideways, in radians.
export const ANKLE = [0.85, 0.2, 0.45];
// How far a neck goes: turning, nodding and tipping sideways, in radians.
export const NECK = { turn: 0.95, nod: 0.75, tip: 0.5 };
// Choosing a foot and where to put it: the gap kept between the feet; what a stretch, a crossed leg and lifting the
// loaded leg count against a choice; how much better using the same leg again (keep) or changing over mid-step
// (late, after cut) must be; waiting for a foot to touch down, hurrying when falling, arms swinging and balancing.
export const PLAN = { gap: 0.189, reach: 1.216, cross: 2.287, load: -0.02824, keep: 0.3481, late: 0.38, cut: 0.4163, wait: 0.1045, hurry: -9.404e-05, swing: 0.08314, fling: -0.5179 };
// The same for someone who has only just got up and is still finding their feet.
export const REPLAN = { gap: 0.1174, reach: 1.654, cross: 1.847, load: -0.1037, keep: 1.485, late: 2.232, cut: 1.009, wait: 0.1318, hurry: 0.011, swing: 0, fling: 0.235 };
// The legs' own work, whatever the footwork. kn: how far a planted knee stays folded, kk, kd, km: how firmly; lift: how
// high a stepping foot is carried, sw: how early it gets there; af, as: how hard the sole presses back against a fall
// ahead and to the side, av: against going too fast or slow, am at most; toe: the push off the toes; far: the longest step.
export const GAIT = { kn: 0.4776, kk: 255.6, kd: 44.37, km: 344, sk: 613.9, sd: 10.66, sm: 77.48, lift: 0.104, sw: 1.794, af: 171.2, as: 333.8, av: 123.3, am: 73.76, toe: 6.368, far: 0.3471, look: 0.1674 };
// Standing still on both feet, or on one while the other leg is held up. kn: as above, kp, kd, max: hips, ak, ad, am:
// ankles, af, as: pressing back against tipping, in: how soon the weight is brought over the middle; on and off: how far
// towards the edge of the soles the balance may be to begin and to go on, fast: how slow it must be to begin.
export const PLANT = { kn: 0.03025, kp: 1629, kd: 372.6, max: 408.4, kk: 670.7, kq: 84.9, km: 307.9, ak: 2288, ad: 154.8, am: 77.79, af: 255.3, as: 109.6, in: 0.3967, on: 0.2774, off: 2.654, fast: 0.857, len: 0.1698, wid: 0.03515, tilt: -0.4935, near: 0.02504, pace: 2.883, over: 0.9378, quick: 3.864, clear: 1.139, solo: 1085, waist: 0.04234, nerve: 9.485, save: 20.87, see: 0.2885, snap: 0.3, whip: 15.99, stride: -0.03585, heel: 0.07, dare: 0.2, wait: 1.2, up: 0.08, land: 0.02433, rise: 0.005791, shy: 0.09342 };
// Changing direction. The intended speed drops by acc. The body turns at turn rad/s, less the faster it goes (slow),
// leading by at most curve and slowing for sharp turns (sharp), down to least.
export const MOVE = { berth: 0.26, shyly: 3.5, dig: 0.04662, reach: 0.02013, least: 0.3388, acc: 6.079, turn: 3.581, slow: 1.642, curve: 0.4098, sharp: 1.025 };
// Keeping your feet while your limbs are busy. A leg you steer comes back to catch a fall once it tips past
// brace, for at least hold seconds and until it is under back. Arms: how much the trunk leans and the next step
// shifts against where they reach (ab, ao). Loads on the hands: leaning into them, stepping against them
// (ll, lo; lw for weight; bo, bd for things and people
// lying down; bp newtons between two people standing, bi of the pull while neither walks), and how readily someone who is being pulled along walks with it (give). Arms holding something
// still swing a little (sway), and an arm nobody is using goes softer while the body tips (ease). A hand's grip:
// strength in newtons, the same on someone lying down, springiness, damping and how much
// of a thing's weight it may take (grab, low, gk, gd, gv); how the arms are
// held while dragging things or people (ak, po, pc); friction of a dragged thing and of someone lying down (fric, slip), at most edge newtons.
export const BAL = { brace: 1.072, hold: 0.05934, back: -0.01401, tire: -0.3861, tired: 0.243, one: 1.464, fast: 1.015, lb: -0.4195, lk: 672.3, ab: 0.1003, ao: -0.03963, ll: 0.003031, lo: 0.3, lw: 0.5635, bo: 1.586, bp: 14.72, bi: 0.2213, bd: 1, give: 0.0704, sway: 0.2578, hang: 0.3, ease: 0.5095, gd: 91.3763, low: 124.3043, ak: 6.707, po: -0.379, pc: -0.3034, gv: 0.4097, grab: 135.2079, gk: 406.5, fric: 0.4113, slip: 0.15, edge: 24 };
// Shoulders sit inside the chest, so an upper arm ignores its own trunk. Everything else on a body is solid
// to everything else, on that body or another.
const own = new Map(), trunkOf = new Map();
export const HOOKS = { filterContactPair: (a, b) => { const x = trunkOf.get(a), y = trunkOf.get(b); return x !== undefined && own.get(b) === x || y !== undefined && own.get(a) === y ? null : 1; }, filterIntersectionPair: () => true };
let dolls = 0;
const AX = [3, 4, 5];
// The JS wrapper leaves motors off generic joints; the engine underneath has them.
const motor = (j, kp, kd, max) => { for (const x of AX) { j.rawSet.jointConfigureMotorPosition(j.handle, x, 0, kp, kd); j.rawSet.jointSetMotorMaxForce(j.handle, x, max); } };
const v = () => new T.Vector3(), q = () => new T.Quaternion();
const a = v(), e = v(), c_ = v(), X = v(), qa = q(), qb = q(), qc = q(), qn = q(), UP = new T.Vector3(0, 1, 0), DOWN = new T.Vector3(0, -1, 0), FRONT = new T.Vector3(0, 0, -1), RIGHT = new T.Vector3(1, 0, 0);

// Grabbed and tugged at, the legs brace in their own way: the same muscles and the same tables, other numbers. Only while
// something else pulls (sideways, in newtons, and for how long after it lets go), not for what the body itself drags.
export const TUGGED = { pull: 30, stay: 0.5 };
export const TUNE_T = { ...TUNE, fd: 0.01249, Tv: -0.007721, le: -0.02922, co: 0.3965, ld: 0.03664, ki: -0.00217, kp: 636.4, lv: 0.378, lerr: 0.3011, sp: 2164, fe: -0.006089, fv: -0.1364, kp2: 0.009491, push: 0.09099, lean: -0.03807, T: 0.214, pl: 0.1407, lat: 0.04655, max: 550.3 };
export const PLAN_T = { ...PLAN, hurry: -0.09054, reach: 0.9812, fling: -0.5493, swing: 0.05095, keep: 0.3591, wait: 0.1003, cross: 2.319, cut: 0.4782, gap: 0.2081, load: -0.0503, late: 0.3448 };
export const GAIT_T = { ...GAIT, sm: 109.2, af: 153.9, kk: 256.7, lift: 0.1173, kn: 0.443, as: 313.5, kd: 40.47, sd: 9.588, av: 121.6, sw: 1.789, toe: 7.269, look: 0.1745, far: 0.3387, km: 467.7, sk: 618.7, am: 56.82 };
export const BAL_T = { ...BAL, ll: -0.0009336, ab: 0.1768, give: 0.07381, ao: -0.005333, sway: 0.2523, lo: 0.2866, lw: 0.56 };

export class Doll {
  constructor(world, x, z, yaw, scale = 1) { this.w = world; this.base = 0;
    this.w = world; this.s = scale; this.bodies = []; this.joints = []; this.cols = []; this.feet = [];
    this.power = 1; this.stun = 0; this.kin = false; this.st = 0; this.t = 0; this.stance = 0; this.up = 0; this.calm = 0; this.vel = v(); this.com = v(); this.cv = v(); this.tuck = [false, false]; this.walk = 0; this.cmd = Array.from({ length: PARTS }, q); this.gt = 0; this.yaw = yaw; this.fresh = 0; this.eff = { f: 0, s: 0 }; this.load = v(); this.pullv = v(); this.brace = 0;
    this.pos = Array.from({ length: PARTS }, v); this.rot = Array.from({ length: PARTS }, q); this.p0 = Array.from({ length: PARTS }, v); this.r0 = Array.from({ length: PARTS }, q); this.skin = Array.from({ length: PARTS }, () => []);
    const Y = qa.setFromAxisAngle(UP, yaw).clone(), s = scale, me = ++dolls;
    const bent = q().setFromAxisAngle(RIGHT, -1.4);
    for (let i = 0; i < PARTS; i++) {
      const arm = i === ARML || i === ARMR, fore = i === FORE || i === FORE + 1, r = fore ? REST[i - 4] : REST[i], o = a.set(r[0], r[1], r[2]), rot = Y.clone(); if (fore) o.add(e.set(0, 0, -ELB).applyQuaternion(bent));
      o.multiplyScalar(s).applyQuaternion(Y); o.y += 0.005; if (arm || fore) rot.multiply(bent);
      const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(o.x + x, o.y, o.z + z).setRotation(rot).setLinearDamping(0.02).setAngularDamping(0.3).setCanSleep(false));
      const add = (desc, m) => { const k = world.createCollider(desc.setMass(m * s ** 3).setCollisionGroups(this.group(i)).setFriction(1).setRestitution(0), body); this.cols.push(k); this.skin[i].push(k); return k; }, lie = qb.setFromAxisAngle(RIGHT, Math.PI / 2);
      if (i === HEAD) add(R.ColliderDesc.ball(HEAD_R * s), MASS[0]);
      else if (i === BODY) trunkOf.set(add(R.ColliderDesc.capsule(0.17 * s, 0.155 * s), MASS[1]).handle, me);
      else if (arm) { const k = add(R.ColliderDesc.capsule(0.075 * s, 0.066 * s).setTranslation(0, 0, -0.135 * s).setRotation(lie), MASS[i]); k.setActiveHooks(R.ActiveHooks.FILTER_CONTACT_PAIRS); own.set(k.handle, me); }
      else if (fore) { add(R.ColliderDesc.capsule(0.05 * s, 0.062 * s).setTranslation(0, 0, -0.1 * s).setRotation(lie), MASS[i] * 0.6); add(R.ColliderDesc.ball(HAND_R * s).setTranslation(0, 0, (ELB - HAND) * s), MASS[i] * 0.4); }
      else if (i < SHIN) add(R.ColliderDesc.capsule(0.085 * s, 0.075 * s).setTranslation(0, -0.13 * s, 0), MASS[i]);
      else if (i < FOOT) add(R.ColliderDesc.capsule(0.09 * s, 0.066 * s).setTranslation(0, -0.125 * s, 0), MASS[i]);
      else this.feet.push(add(R.ColliderDesc.roundCuboid((SOLE[0] - 0.012) * s, 0.009 * s, (SOLE[1] - 0.012) * s, 0.01 * s).setTranslation(0, (0.019 - ANK) * s, -SOLE[2] * s), MASS[i]));
      // Light feet under a heavy trunk would leave the muscles limp, so the small parts turn a little more sluggishly.
      if (i > BODY) { const n = (i < LEGL || i === FORE || i === FORE + 1 ? 0.012 : 0.03) * s ** 5; body.setAdditionalMassProperties(0.001, { x: 0, y: 0, z: 0 }, { x: n, y: n, z: n }, { x: 0, y: 0, z: 0, w: 1 }, true); }
      this.bodies.push(body);
    }
    const B = this.bodies[BODY], keep = (i, j) => { for (const x of AX) j.rawSet.jointConfigureMotorModel(j.handle, x, 1); this.joints[i] = j; }, join = (i, x1, y1, y2) => { const j = world.createImpulseJoint(R.JointData.spherical({ x: x1 * s, y: y1 * s, z: 0 }, { x: 0, y: y2 * s, z: 0 }), B, this.bodies[i], true); j.setContactsEnabled(i === ARML || i === ARMR); keep(i, j); };
    join(HEAD, 0, HEAD_Y - BODY_Y - 0.18, -0.18);
    // Ligaments: the neck stops before it could wring itself round, awake, knocked out or dead.
    { const j = world.createImpulseJoint(R.JointData.generic({ x: 0, y: (HEAD_Y - BODY_Y - 0.18) * s, z: 0 }, { x: 0, y: -0.18 * s, z: 0 }, { x: 1, y: 0, z: 0 }, 0), B, this.bodies[HEAD], true); j.setContactsEnabled(false); for (const [x, l] of [[3, NECK.nod], [4, NECK.turn], [5, NECK.tip]]) j.rawSet.jointSetLimits(j.handle, x, -l, l); this.lig = j; }
    for (const i of [2, 3]) join(i, REST[i][0], SH[1] - BODY_Y, 0);
    for (const i of [4, 5]) join(i, REST[i][0], HIP[1] - BODY_Y, 0);
    // The middle of a limb folds one way only. An ankle tilts a little in every direction.
    for (const i in HANG) {
      const [on, y, z_] = HANG[i], ankle = i >= FOOT, j = world.createImpulseJoint(R.JointData.generic({ x: 0, y: y * s, z: z_ * s }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, ankle ? 7 : 55), this.bodies[on], this.bodies[i], true); j.setContactsEnabled(false);
      if (ankle) for (const x of AX) j.rawSet.jointSetLimits(j.handle, x, -ANKLE[x - 3], ANKLE[x - 3]); else if (i < SHIN) j.rawSet.jointSetLimits(j.handle, 3, 0, FOLD); else j.rawSet.jointSetLimits(j.handle, 3, -FOLD, 0);
      keep(i, j);
    }
    this.mass = this.bodies.reduce((m, k) => m + k.mass(), 0);
    this.read(); this.save();
  }
  read() {
    const was = this.cv.y; this.com.set(0, 0, 0); this.cv.set(0, 0, 0); let M = 0;
    for (let i = 0; i < PARTS; i++) { const o = this.bodies[i], t = o.translation(), r = o.rotation(), k = o.mass(), m = o.worldCom(), l = o.linvel(); this.pos[i].set(t.x, t.y, t.z); this.rot[i].set(r.x, r.y, r.z, r.w); this.com.x += m.x * k; this.com.y += m.y * k; this.com.z += m.z * k; this.cv.x += l.x * k; this.cv.y += l.y * k; this.cv.z += l.z * k; if (i === BODY) this.vel.set(l.x, l.y, l.z); M += k; }
    this.com.divideScalar(M || 1); this.cv.divideScalar(M || 1); // by what was really added up: a total that is off by a hair moves the balance point centimetres out at the far side of the map
    // A foot that lands a little inside the ground gets shoved out of it: do not let that launch the whole body.
    if (this.up && !this.kin && this.stun <= 0 && this.cv.y > 1.6 && this.cv.y - was > 1.6) { const k = this.cv.y - 1.6; this.cv.y = 1.6; this.vel.y -= k; for (const o of this.bodies) { const l = o.linvel(); o.setLinvel({ x: l.x, y: l.y - k, z: l.z }, true); } }
  }
  save() { for (let i = 0; i < PARTS; i++) { this.p0[i].copy(this.pos[i]); this.r0[i].copy(this.rot[i]); } }
  // The middle of a sole.
  foot(i, o = v()) { return o.set(0, -ANK * this.s, -SOLE[2] * this.s).applyQuaternion(this.rot[FOOT + i]).add(this.pos[FOOT + i]); }
  group(i) { return i < 2 ? GROUPS.char : i < 4 || i === FORE || i === FORE + 1 ? GROUPS.arm : i >= FOOT && this.tuck[i - FOOT] ? GROUPS.lift : GROUPS.leg; }
  // How far a limb is folded, and the muscle that folds it. i is a forearm or a shin.
  fold(i) { const o = qn.copy(this.rot[HANG[i][0]]).invert().multiply(this.rot[i]); return Math.abs(wrapAngle(2 * Math.atan2(o.x, o.w))); }
  bend(i, to, kp, kd, max) { const s5 = this.s ** 4, j = this.joints[i]; j.rawSet.jointConfigureMotorPosition(j.handle, 3, i < SHIN ? to : -to, kp * s5, kd * s5); j.rawSet.jointSetMotorMaxForce(j.handle, 3, max * s5); }
  // An ankle: how it should be tilted against the shin, plus a push (newton metres) on top.
  ankle(i, x, z, kp, kd, max, px = 0, pz = 0) { const s5 = this.s ** 4, j = this.joints[FOOT + i]; [[3, x, px], [4, 0, 0], [5, z, pz]].forEach(([n, to, p]) => { j.rawSet.jointConfigureMotorPosition(j.handle, n, kp ? to + p / kp : 0, kp * s5, kd * s5); j.rawSet.jointSetMotorMaxForce(j.handle, n, max * s5); }); }
  // The tilt of an ankle that puts the foot at `want` in the world, from wherever the shin is now; and the tilt it has.
  flat(i, want, o) { const k = qn.copy(this.rot[SHIN + i]).invert().multiply(want), g = k.w < 0 ? -2 : 2; return o.set(clamp(k.x * g, -ANKLE[0], ANKLE[0]), 0, clamp(k.z * g, -ANKLE[2], ANKLE[2])); }
  // One muscle group: turns a limb to `rel`, its orientation measured from the trunk. Joint motors are
  // solved together with the contacts, and always push the trunk the other way.
  muscle(i, rel, kp, kd, max) {
    // The joint measures from `rel`, and near half a turn away from it the engine's damping reverses and spins the
    // limb like a propeller. So a slack limb measures from where it is, and a far target is approached the short way.
    const s5 = this.s ** 4; qn.copy(this.rot[BODY]).invert().multiply(this.rot[i]); if (!kp) rel = qn; else if (qn.angleTo(rel) > 1.6) rel = qn.rotateTowards(rel, 1.6);
    this.joints[i].setFrameX1(rel); motor(this.joints[i], kp * s5, kd * s5, max * s5); }
  rel(want, out = qc) { return out.copy(this.rot[BODY]).invert().multiply(want); }

  // How high is the thing it lies or stands on? Feels straight down from the middle, and round it when lying.
  feel() {
    if ((this.felt = (this.felt || 0) - 1) <= 0) {
      const lying = !this.up || this.fresh; this.felt = lying ? 3 : 6; const H = []; const ray = this.ray ||= new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
      for (let i = 0; i < (lying ? 5 : 1); i++) { ray.origin.x = this.com.x + (i === 1 ? 0.15 : i === 2 ? -0.15 : 0); ray.origin.y = this.com.y + 0.05; ray.origin.z = this.com.z + (i === 3 ? 0.15 : i === 4 ? -0.15 : 0); const h = this.w.castRay(ray, 2.4, false, undefined, FEEL); H.push(h && h.timeOfImpact > 0.02 ? ray.origin.y - h.timeOfImpact : 0); }
      // On the thing, not beside it: most of the body has to be over it.
      // The open side: which way is there least of anything, a little further out?
      if (lying) { let x = 0, z = 0; ray.origin.y = this.com.y + 0.25; for (let i = 0; i < 8; i++) { const a_ = i * 0.7854, cx = Math.cos(a_), cz = Math.sin(a_); ray.origin.x = this.com.x + cx * 0.55; ray.origin.z = this.com.z + cz * 0.55; const h = this.w.castRay(ray, 2.4, true, undefined, FEEL), k = h ? h.timeOfImpact : 2.4; x += cx * k; z += cz * k; } const l = Math.hypot(x, z); this.open = l > 0.15 ? [x / l, z / l] : null; }
      const m = H.sort((p, q) => p - q)[H.length >> 1]; this.base = m < 0.3 ? 0 : m; this.high = lying && this.com.y - H[H.length - 1] > 1.35 * this.s;
      // Draped over an edge: held up well off the ground by something that is not under most of it.
      this.over = lying && !this.base && this.com.y - m > 0.55 * this.s && a.set(0, 1, 0).applyQuaternion(this.rot[BODY]).y < 0.5;
    }
    return this.up && this.base ? Math.max(0, Math.min(this.base, this.foot(0, a).y, this.foot(1, a).y)) : this.base;
  }

  // c: { yaw, wx, wz (wished ground speed), arms:[{q,k,d,max}|null], legs:[dir|null], look }
  drive(dt, c) {
    this.stun = Math.max(0, this.stun - dt); const goal = this.stun > 0 ? 0.03 : 1; this.power += clamp(goal - this.power, -dt * 9, dt * 2.5); this.t += dt;
    const P = this.power, up = a.set(0, 1, 0).applyQuaternion(this.rot[BODY]).y, h = (this.pos[BODY].y - this.feel()) / this.s, Y = qa.setFromAxisAngle(UP, c.yaw).clone();
    this.crab = this.up && this.fresh && up < 0.45 && a.set(0, 0, -1).applyQuaternion(this.rot[BODY]).y > 0.5 ? (this.crab || 0) + dt : 0;
    if (this.crab > PERCH.crab) { this.crab = this.up = this.fresh = this.gt = this.ready = 0; this.flip = PERCH.flip; this.flipTo = -(this.flipTo || (Math.random() < 0.5 ? 1 : -1)); }
    this.hung = this.over ? (this.hung || 0) + dt : 0; this.perch = P > 0.5 && !this.up && !this.over ? (this.perch || 0) + dt : 0; const low = this.fresh ? (!this.base && h < 0.4) || up < -0.3 || this.high || this.hung > PERCH.hung : h < 0.62 || up < 0.4;
    if (this.up && (low || P < 0.3)) { this.up = 0; this.gt = 0; this.ready = 0; this.fresh = 0; }
    else if (!this.up && P > 0.5 && !(c.legs && (c.legs[0] || c.legs[1])) && (this.ready > RISE.hold || this.perch > (this.base ? PERCH.tries : PERCH.lean) || (h > 0.8 && up > 0.75))) {
      // Face whichever way standing straight up from here would leave the chest pointing.
      this.up = 1; this.calm = 0; this.eff.f = this.eff.s = 0; this.go = null; this.fresh = 1; this.good = 0; const n = a.set(0, 1, 0).applyQuaternion(this.rot[BODY]).clone(); a.set(0, 0, -1).applyQuaternion(qb.setFromUnitVectors(n, UP).multiply(this.rot[BODY])); this.yaw = Math.atan2(-a.x, -a.z);
      this.stance = this.foot(0, a).distanceTo(this.com) < this.foot(1, X).distanceTo(this.com) ? 0 : 1; this.t = 0;
    }
    if (this.fresh && this.up) { this.good = up > 0.92 && h > 0.88 ? this.good + dt : 0; if (this.good > 0.35) this.fresh = this.fails = 0; else if ((this.trying = (this.trying || 0) + dt) > PERCH.slump && up < 0.7) { this.up = this.fresh = this.gt = this.ready = 0; this.fails = (this.fails || 0) + 1; } } else this.trying = 0;
    if (this.up) { if (!this.fresh) {
        const w = Math.hypot(c.wx, c.wz), sn = Math.sin(c.yaw), cs = Math.cos(c.yaw), f = -c.wx * sn - c.wz * cs, l = -c.wx * cs + c.wz * sn, to = c.yaw + (w > 0.3 ? clamp(f > -0.2 ? Math.atan2(l, Math.max(f, 0)) : Math.atan2(-l, -f), -STEP.hip, STEP.hip) : 0), k = dt * MOVE.turn / (1 + MOVE.slow * this.cv.length());
        this.yaw += clamp(wrapAngle(to - this.yaw), -k, k);
      } qa.setFromAxisAngle(UP, this.yaw); Y.copy(qa); }
    if (this.up || c.jaw) {
      // The head looks where it is told, but only as far as the neck goes from wherever the chest points.
      const f = a.set(0, 0, -1).applyQuaternion(this.rot[BODY]), by = Math.hypot(f.x, f.z) > 0.3 ? Math.atan2(-f.x, -f.z) : c.yaw, far = NECK.turn * 0.85, y = by + clamp(wrapAngle(c.yaw + (c.turn || 0) - by), -far, far), k = c.jaw ? 2.4 : 1;
      this.muscle(HEAD, this.rel(qb.setFromAxisAngle(a.set(Math.cos(y), 0, -Math.sin(y)), clamp(c.look || 0, -0.65, 0.65)).multiply(qn.setFromAxisAngle(UP, y))), 26 * P * k, 1.6 * P * k + 0.3, 14 * k);
    }
    else this.muscle(HEAD, qb.identity(), 20 * P, 1.6 * P + 0.3, 12); // on the floor the neck just follows the back
    this.lie = !this.up && !!c.legs && !!(c.legs[0] || c.legs[1]); if (this.lie) this.perch = this.ready = 0;
    if (this.up) this.stand(dt, c, Y, P); else if (this.lie) this.stay(c, Y, P); else if (this.flip > 0) this.turnOver(dt); else this.rise(dt, c, Y, P);
    this.unpin(P);
  }
  // A limb squeezed right through a thin wall or shelf would pin the whole body there. If the line from a joint to the next
  // goes through something solid, it slips back out on the side the body is on, and is solid again once it is clear.
  unpin(P) {
    const look = (this.pinT = (this.pinT || 0) + 1) % 5 === 0; this.pin ||= Array(PARTS).fill(0);
    for (let i = 2; i < FOOT; i++) {
      if (!look && this.pin[i] < 3) continue;
      const leg = i === LEGL || i === LEGR || i >= SHIN, low = i >= FORE, l = (leg ? low ? KNEE + 0.02 : KNEE : low ? HAND - ELB : ELB) * this.s, d = a.copy(leg ? DOWN : FRONT).applyQuaternion(this.rot[i]), o = this.pos[i], ray = this.ray ||= new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }), was = this.pin[i] >= 3;
      ray.origin.x = o.x; ray.origin.y = o.y; ray.origin.z = o.z; ray.dir.x = d.x; ray.dir.y = d.y; ray.dir.z = d.z; const h = this.w.castRayAndGetNormal(ray, was ? l + 0.04 * this.s : l - 0.05 * this.s, false, undefined, WALLS); ray.dir.x = ray.dir.z = 0; ray.dir.y = -1;
      if (look) this.pin[i] = h ? this.pin[i] + 1 : 0; const now = this.pin[i] >= 3;
      if (now !== was) for (const n of leg ? low ? [i, i + 2] : [i, i + 4, i + 6] : low ? [i] : [i, i + 4]) for (const k of this.skin[n]) k.setCollisionGroups(now ? THROUGH : this.group(n));
      if (now && h) { if (low) { this.bend(i, FOLD, 60 * P, 6 * P, 60 * P); continue; } const n = h.normal, k = d.x * n.x + d.y * n.y + d.z * n.z; e.set(d.x - 2 * k * n.x, d.y - 2 * k * n.y, d.z - 2 * k * n.z).applyQuaternion(qb.copy(this.rot[BODY]).invert()); this.muscle(i, qc.setFromUnitVectors(leg ? DOWN : FRONT, e.normalize()), 300 * P, 18 * P, 120 * P); }
    }
  }
  armsTo(c, P) {
    if (this.fresh && a.set(0, 1, 0).applyQuaternion(this.rot[BODY]).y < 0.75) { for (let i = 0; i < 2; i++) { const b = e.copy(DOWN).applyQuaternion(qb.copy(this.rot[BODY]).invert()); b.x += (i ? 1 : -1) * 0.35; this.muscle(ARML + i, qc.setFromUnitVectors(FRONT, b.normalize()), RISE.ka * P, RISE.ka * RISE.kd * P + 0.4, RISE.ma * P); this.bend(FORE + i, RISE.eb, RISE.ek * P, RISE.ek * 0.05 * P + 0.4, RISE.ma * P); } return; }
    for (let i = 0; i < 2; i++) {
      const t = c.arms?.[i], k = this.up && t && !t.firm && !this.rests ? P * (1 - BAL.ease * clamp((this.tip || 0) * 5 - 0.5, 0, 1)) : P, b = t ? t.bend || 0 : BAL.hang, half = qa.setFromAxisAngle(RIGHT, -b / 2); // a folded arm still has its hand where it was meant to go
      if (t) { const to = qb.copy(t.soft && this.up && this.sway && !this.rests ? qn.setFromUnitVectors(a.copy(FRONT).applyQuaternion(t.q), e.copy(this.sway[i]).applyQuaternion(this.rot[BODY]).lerp(a, 1 - BAL.sway).normalize()).multiply(t.q) : t.q).multiply(half); this.muscle(ARML + i, qc.copy(this.rot[BODY]).invert().multiply(to), t.k * k, t.d * k + 0.4, (t.max || 60) * k); this.bend(FORE + i, b, t.k * 0.7 * k, t.d * 0.5 * k + 0.2, (t.max || 60) * 0.8 * k); }
      else if (this.sway && this.up) { this.muscle(ARML + i, qc.setFromUnitVectors(FRONT, this.sway[i]).multiply(half), 45 * P, 4 * P + 0.4, 28 * P); this.bend(FORE + i, b, 24 * P, 2 * P + 0.2, 18 * P); }
      else { this.muscle(ARML + i, qc.identity(), 0, 1.2, 10); this.bend(FORE + i, b, 6 * P, 1, 8); }
    }
  }
  tucked(i, on) { if (on !== this.tuck[i]) { this.tuck[i] = on; if (!(this.pin?.[i + LEGL] >= 3 || this.pin?.[i + SHIN] >= 3)) this.feet[i].setCollisionGroups(this.group(FOOT + i)); } }
  // Puts an ankle at `to`, measured from the hip: the thigh turns there and the knee folds until it fits. un: the trunk the
  // hip should count from, backwards. Leaves how the shin will be turned in this.shin.
  leg(i, to, Y, un, kp, kd, max, kk, kq, km) {
    const m = 2 * KNEE * this.s, l = to.length(), f = Math.min(FOLD, 2 * Math.acos(clamp(l / m, 0, 1))), t = (this.shin ||= q()).setFromUnitVectors(DOWN, e.copy(to).divideScalar(l || 1)).multiply(Y).multiply(qb.setFromAxisAngle(RIGHT, f / 2));
    this.muscle(LEGL + i, qc.copy(un).multiply(t), kp, kd, max); this.bend(SHIN + i, f, kk, kq, km); t.multiply(qb.setFromAxisAngle(RIGHT, -f)); return f;
  }
  // Limp on the floor for as long as you hold a leg: that leg and your arms still go where you point them.
  stay(c, Y, P) {
    this.gt = 0; const un = q().copy(this.rot[BODY]).invert();
    for (let i = 0; i < 2; i++) { this.tucked(i, false); const l = c.legs[i], f = c.folds?.[i] || 0; if (l) { qb.setFromUnitVectors(DOWN, l).multiply(Y).multiply(qa.setFromAxisAngle(RIGHT, f / 2)); this.muscle(LEGL + i, qc.copy(un).multiply(qb), 90 * P, 9 * P, 60 * P); this.bend(SHIN + i, f, 60 * P, 5 * P, 45 * P); } else { this.muscle(LEGL + i, qc.identity(), 0, SETTLE.kd, 30); this.bend(SHIN + i, 0, 0, 3, 20); } this.ankle(i, 0, 0, 6, 1, 8); }
    this.sway = null; this.armsTo(c, P);
  }

  // Upright: the planted leg's hip steers the trunk, the free leg goes where the fall can be caught.
  stand(dt, c, Y, P) {
    this.tug = !this.mine && Math.hypot(this.load.x, this.load.z) > TUGGED.pull ? TUGGED.stay : Math.max(0, (this.tug || 0) - dt); this.mine = 0; const tug = this.tug > 0, B_ = tug ? BAL_T : BAL, G_ = tug ? GAIT_T : GAIT;
    const s = this.s, V = this.cv, f0 = this.foot(0), f1 = this.foot(1), fwd = X.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).clone(), side = X.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).clone();
    this.pullv.lerp(this.load, 1 - Math.exp(-dt * 12)); const pull = this.pullv.clampLength(0, 250), led = this.led ? B_.give : 0, wx = c.wx + clamp(pull.x * led, -1.8, 1.8), wz = c.wz + clamp(pull.z * led, -1.8, 1.8);
    // Just standing: arms that hold things up do not shift the feet; not while a leg is steered or a hand holds someone or something, nor right after.
    const go = this.go ||= { x: 0, z: 0 }, idle = Math.hypot(wx, wz) < 0.15, rest = idle && !this.fresh && !(this.busy = c.legs && (c.legs[0] || c.legs[1]) || this.load.lengthSq() > 100 ? 0.6 : Math.max(0, (this.busy || 0) - dt)) && (this.rests || Math.hypot(V.x, V.z) < 0.6), ab = rest ? 0 : B_.ab, ao = rest ? 0 : B_.ao; this.rests = rest; let gx = wx, gz = wz;
    if (!idle || this.fresh) this.home = null; else if (this.home || Math.hypot(V.x, V.z) < 0.35) { this.home ||= this.com.clone(); const hx = this.home.x - this.com.x, hz = this.home.z - this.com.z, l = Math.hypot(hx, hz); if (l > 0.9) this.home = null; else { gx = clamp(hx * STEP.home, -STEP.near, STEP.near); gz = clamp(hz * STEP.home, -STEP.near, STEP.near); } }
    // It feels a wall coming at shin height: no shoving on into it, only along it, and no toes jammed against it.
    const gl = Math.hypot(gx, gz); if (gl > 0.2) {
      if ((this.felt_ = (this.felt_ || 0) - 1) <= 0) { this.felt_ = 4; let near = null; const r2 = this.ray2 ||= new R.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }), dx = gx / gl, dz = gz / gl; r2.origin.x = this.com.x; r2.origin.y = Math.min(f0.y, f1.y) + 0.24 * s; r2.origin.z = this.com.z; for (const q of [0, 0.6, -0.6]) { const cc = Math.cos(q), ss = Math.sin(q); r2.dir.x = dx * cc - dz * ss; r2.dir.z = dz * cc + dx * ss; const h = this.w.castRayAndGetNormal(r2, 0.8 * s, false, undefined, WALLS); if (!h || Math.abs(h.normal.y) > 0.5) continue; const n = h.normal, d = -(r2.dir.x * n.x + r2.dir.z * n.z) * h.timeOfImpact; if (d > 0 && (!near || d < near.d)) near = { x: n.x, z: n.z, d }; } this.wall = near; }
      const W = this.wall; if (W) { const into = -(gx * W.x + gz * W.z), ok = Math.max(0, (W.d - MOVE.berth * s) * MOVE.shyly); if (into > ok) { gx += W.x * (into - ok); gz += W.z * (into - ok); } }
    } else this.wall = null;
    const ax = gx - go.x, az = gz - go.z, al = Math.hypot(ax, az), acc = ax * V.x + az * V.z < 0 && !this.fresh ? MOVE.acc : STEP.acc, am = al > acc * dt ? acc * dt / al : 1; go.x += ax * am; go.z += az * am;
    const vf = V.dot(fwd), vs = V.dot(side), wf = go.x * fwd.x + go.z * fwd.z, ws = go.x * side.x + go.z * side.z, want = Math.hypot(wf, ws), K = this.fresh ? RECOVER : tug ? TUNE_T : TUNE, far = G_.far, w0 = Math.sqrt(9.8 / (0.95 * s));
    // Told to stop: it digs in, and steps further ahead of itself, for just as long as that lasts.
    const sp_ = Math.hypot(vf, vs), dig = this.dig = (this.dig || 0) + (clamp((sp_ - (vf * wf + vs * ws) / (sp_ + 0.01) - 0.35) / 0.5, 0, 1) * (this.fresh || Math.hypot(c.wx, c.wz) > 0.3 ? 0 : 1) - (this.dig || 0)) * (1 - Math.exp(-dt * 20)), kp2_ = K.kp2 + MOVE.dig * dig, fe_ = K.fe + MOVE.reach * dig;
    // What is under each sole, and how far.
    const ray = this.ray ||= new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }), gap = this.gap ||= [0, 0]; for (let i = 0; i < 2; i++) { const o = i ? f1 : f0; ray.origin.x = o.x; ray.origin.y = o.y + 0.2; ray.origin.z = o.z; const h = this.w.castRay(ray, 1.2, false, undefined, FEEL); gap[i] = h ? h.timeOfImpact - 0.2 : 1; }
    // Which way the arms reach and the load on them, along and across where the body faces. A load moves the balance
    // point: a pull by how high the hands are, a weight by how far out they are.
    const A_ = c_.set(0, 0, 0); for (let i = 2; i < 4; i++) A_.add(a.copy(FRONT).applyQuaternion(this.rot[i])); const af = A_.dot(fwd), as = A_.dot(side), pf = pull.x * fwd.x + pull.z * fwd.z, ps = pull.x * side.x + pull.z * side.z, lo = B_.lo, dn = Math.max(0, -pull.y) * 0.26 * B_.lw, lx = clamp((pull.x * lo + A_.x * dn) / 505, -0.35, 0.35), lz = clamp((pull.z * lo + A_.z * dn) / 505, -0.35, 0.35);
    // Where the fall is heading, compared with the middle of the feet.
    const mx = (f0.x + f1.x) / 2 - this.com.x - V.x / w0, mz = (f0.z + f1.z) / 2 - this.com.z - V.z / w0, ox_ = lx * fwd.x + lz * fwd.z, os_ = lx * side.x + lz * side.z, ef = ox_ - (mx * fwd.x + mz * fwd.z), es = os_ - (mx * side.x + mz * side.z), split = Math.abs((f0.x - f1.x) * fwd.x + (f0.z - f1.z) * fwd.z), wide = (f1.x - f0.x) * side.x + (f1.z - f0.z) * side.z;
    // A flick of the stick is a kick: the leg snaps out at once, and the fall is caught afterwards. Pushed slowly it is a hold.
    // On the move it waits for the moment that leg is off the ground anyway.
    const on1 = c.legs && !!c.legs[0] !== !!c.legs[1] ? (c.legs[0] ? 1 : 0) : -1; this.asked = on1 >= 0 ? (this.asked || 0) + dt : 0; if (on1 < 0) this.kicked = this.snap = 0;
    else if (this.asked < 0.2 && !this.kicked && !this.fresh && c.legs[1 - on1].y > -0.36) { this.snap = this.calm ? PLANT.snap : PLANT.stride; this.kicked = 1; } else if (this.calm || this.stance === on1 || this.asked > 1) this.snap = Math.max(0, (this.snap || 0) - dt);
    const mid = this.snap > 0 && !this.calm && this.stance === on1;
    // Standing still, a steered leg is up to `plant`: after a wobble both feet go down first, and then it lifts again.
    // On the move, a steered leg goes where you want until the body is really tipping. Then it catches the fall and lifts again.
    const steer = !this.fresh && c.legs && (c.legs[0] || c.legs[1]) && !(idle && !led && !mid && !(c.legs[0] && c.legs[1])), one = steer && !(c.legs[0] && c.legs[1]) ? B_.one : 0, so = c.legs?.[0] ? 1 : 0, sx_ = (so ? f1.x - f0.x : f0.x - f1.x) / 2 * one, sz_ = (so ? f1.z - f0.z : f0.z - f1.z) / 2 * one, tip = this.tip = Math.hypot(ef - sx_ * fwd.x - sz_ * fwd.z, es - sx_ * side.x - sz_ * side.z); this.brace = steer ? Math.max(0, this.brace - dt) : 0; this.out = steer && !this.brace ? (this.out || 0) + dt : 0; if (steer && (this.brace ? tip > B_.back : tip > (this.out > B_.tire ? B_.tired : B_.brace))) this.brace = Math.max(this.brace, this.brace ? 0.03 : B_.hold);
    if (mid) this.brace = 0; const free = steer && !this.brace;
    // The trunk leans away from a leg that is held out.
    const lg = free ? c.legs[0] || c.legs[1] : null, gf = lg ? lg.dot(fwd) : 0, gs = lg ? lg.dot(side) : 0;
    const tl = clamp(wf * K.lean + (wf - vf) * K.lerr - af * ab - pf * B_.ll - gf * B_.lb, -0.4, 0.45), ts = clamp(ws * K.lean + (ws - vs) * K.lerr - as * ab - ps * B_.ll - gs * B_.lb, -0.32, 0.32), trunk = X.copy(UP).addScaledVector(fwd, tl).addScaledVector(side, ts).normalize();
    const TW = q().setFromUnitVectors(UP, trunk).multiply(Y), TI = TW.clone().invert();
    const still = this.calm; this.calm = this.plant(dt, c, Y, idle && !led ? 1 : 0, f0, f1, fwd, side, w0, P); this.walk += clamp((this.calm ? 0 : 1) - this.walk, -dt * 6, dt * 6);
    if (this.calm) { this.t = 0; this.go.x = this.go.z = 0; this.armsTo(c, P); return; }
    // Setting off: the foot on the side it is heading for goes first, pushed off the other one.
    if (still && !steer) { const l = vs + clamp(gx * side.x + gz * side.z, -1, 1) * 0.4; if (Math.abs(l) > 0.08) this.stance = l > 0 ? 0 : 1; this.from = null; }
    // Effort builds while the body is slower than intended, whatever the reason.
    // It is remembered as a direction in the world, so turning does not swing it round.
    const I = this.eff; { const da = wrapAngle(this.yaw - (I.yaw ?? this.yaw)), cc = Math.cos(da), ss = Math.sin(da), f = I.f, l = I.s; I.f = f * cc - l * ss; I.s = l * cc + f * ss; I.yaw = this.yaw; }
    I.f = want > 0.15 ? clamp(I.f + (wf - vf) * dt, -1.2, 1.2) : I.f * 0.95; I.s = want > 0.15 ? clamp(I.s + (ws - vs) * dt, -1.2, 1.2) : I.s * 0.95;
    const Q = this.fresh ? REPLAN : tug ? PLAN_T : PLAN, off = Math.hypot(ef, es), T_ = (steer ? B_.fast : 1) * (K.T - K.Tv * want) * clamp(1 - Q.hurry * Math.max(0, off - 0.15), 0.55, 1), hs = 0.5 * T_, k = clamp(this.t / T_, 0, 1), feet = [f0, f1];
    // Each leg works out where it would have to land, measured from its own hip: under the fall, clear of the other
    // foot. A spot out of reach, a crossed leg, or having to lift the leg that carries the weight all count against it.
    const ox = (this.com.x - (this.pos[4].x + this.pos[5].x) / 2) * K.co, oz = (this.com.z - (this.pos[4].z + this.pos[5].z) / 2) * K.co, bx = ox * fwd.x + oz * fwd.z + vf * hs * (1 + K.fv) + fe_ * (vf - wf) - K.fd * wf - K.ki * I.f + af * ao + ox_, bs = ox * side.x + oz * side.z + vs * hs * (1 + K.lv) + K.le * (vs - ws) - K.ld * ws - K.kl * I.s + as * ao + os_;
    const spot = i => {
      const sn = i ? 1 : -1, o = feet[1 - i], me = feet[i], h = this.pos[LEGL + i], of = (o.x - h.x) * fwd.x + (o.z - h.z) * fwd.z, os = (o.x - h.x) * side.x + (o.z - h.z) * side.z; let f = bx, l = bs + sn * K.lat;
      const gap = Q.gap * s * clamp(1.6 - Math.abs(f - of) / 0.2, 0, 1), short = Math.max(0, gap - sn * (l - os)); l += sn * short;
      const len = Math.hypot(f, l), dx = o.x - me.x, dz = o.z - me.z, on = clamp(((this.com.x + V.x * 0.1 - me.x) * dx + (this.com.z + V.z * 0.1 - me.z) * dz) / (dx * dx + dz * dz + 0.01), 0, 1), air = gap[1 - i] > 0.05 * s ? 1 : 0;
      return { f, l, cost: Q.reach * Math.max(0, len - 0.38) + Q.cross * short + Q.load * (1 - on) + air };
    };
    // The step ends when its time is up and the foot is down, sooner if the other leg is far better placed.
    let W = 1 - this.stance, at = spot(W); const other = spot(1 - W), down = gap[W] < 0.025 * s || this.t > T_ + Q.wait;
    if ((this.t > T_ && down) || (this.t > T_ * 0.6 && Math.abs(ef) > 0.4)) { if (free ? !c.legs[W] || c.legs[1 - W] : other.cost < at.cost + Q.keep) { this.stance = W; W = 1 - W; at = other; } this.t = 0; this.from = null; }
    else if (!free && k > Q.cut && other.cost + Q.late < at.cost) { this.stance = W; W = 1 - W; at = other; this.t = 0; this.from = null; }
    const S = this.stance;
    // Arms swing against the legs, and are thrown round when tipping so the trunk is turned the other way.
    const un = qn.copy(this.rot[BODY]).invert(); this.sway ||= [v(), v()]; for (let i = 0; i < 2; i++) { const lg = a.copy(DOWN).applyQuaternion(this.rot[LEGR - i]), sw = (lg.x * fwd.x + lg.z * fwd.z) * Q.swing, m = clamp(off - 0.08, 0, 0.8) / (off + 1e-4) * Q.fling; this.sway[i].copy(DOWN).addScaledVector(fwd, sw - ef * m).addScaledVector(side, (i ? 0.16 : -0.16) - es * m).normalize().applyQuaternion(un); }
    const N = G_, un_ = q().copy(this.rot[BODY]).invert(), hip = this.pos[LEGL + W];
    if (free && c.legs[W]) { this.tucked(W, false); this.hold(W, c, Y, un_, P); this.t = Math.min(this.t, T_ * 0.5); if (c.legs[S]) this.t = T_ + 1; }
    else {
      // The foot travels from where it left the ground to its spot, carried over it by folding the knee.
      const k_ = this.t / T_, g = clamp(k_ * N.sw, 0, 1), m = g * g * (3 - 2 * g), from = this.from ||= this.pos[FOOT + W].clone(), ah = SOLE[2] * s, x = hip.x + fwd.x * (clamp(at.f, -far, far) - ah) + side.x * clamp(at.l, 0.02 - far, far - 0.02), z = hip.z + fwd.z * (clamp(at.f, -far, far) - ah) + side.z * clamp(at.l, 0.02 - far, far - 0.02);
      // It looks where it is going: a curb or a step at the toes, or where it will come down, lifts the whole path.
      let low = feet[W].y - gap[W]; if (N.look > 0) { const rx = x - feet[W].x, rz = z - feet[W].z, rl = Math.hypot(rx, rz), base = low; if (rl > 0.03) for (let i = 0; i < 3; i++) { const n = i === 0 ? N.look * s : i === 1 ? rl : rl + N.look * s; ray.origin.x = feet[W].x + rx / rl * n; ray.origin.y = base + 0.3 * s; ray.origin.z = feet[W].z + rz / rl * n; const h = this.w.castRay(ray, 0.6, false, undefined, FEEL); if (h && h.timeOfImpact > 0.02) low = Math.max(low, ray.origin.y - h.timeOfImpact); } }
      const y = low + ANK * s + N.lift * s * Math.sin(Math.PI * Math.min(1, k_)) - (k_ > 0.85 ? 0.015 : 0);
      this.tucked(W, k_ < 0.9); this.leg(W, a.set(from.x + (x - from.x) * m - hip.x, Math.min(y - hip.y, -0.2 * s), from.z + (z - from.z) * m - hip.z), Y, un_, K.sp * P, K.sp * K.sd * P, K.max * P, N.sk * P, N.sd * P, N.sm * P);
      const t = this.flat(W, Y, a); this.ankle(W, t.x, t.z, 60 * P, 3 * P, 30 * P);
    }
    // Planted leg: no target of its own. It turns the trunk upright and shoves the ground back.
    this.tucked(S, false); const axis = X.copy(side).multiplyScalar(K.push * wf + kp2_ * I.f).addScaledVector(fwd, -K.pl * ws - kp2_ * I.s), pl = axis.length(); qb.copy(this.rot[LEGL + S]); if (pl > 1e-4) qb.premultiply(qc.setFromAxisAngle(axis.divideScalar(pl), clamp(-pl, -0.6, 0.6)));
    // Keep the leg's own twist following where the body faces.
    this.muscle(LEGL + S, qc.copy(TI).multiply(qb), K.kp * P, K.kp * K.kd * P, K.max * P);
    this.bend(SHIN + S, N.kn, N.kk * P, N.kd * P, N.km * P);
    // Its sole presses back against the fall, as far as the foot is long and wide.
    const fs = feet[S], cx = this.com.x + V.x / w0 - fs.x, cz = this.com.z + V.z / w0 - fs.z, now = this.flat(S, this.rot[FOOT + S], a), grip = clamp(1 - gap[S] / 0.04, 0, 1);
    if (grip) this.ankle(S, now.x, now.z, 100, 6 * P, 90 * P, clamp(-N.af * (cx * fwd.x + cz * fwd.z - wf * T_ * 0.5) - N.av * (vf - wf), -N.am, N.am) * P * grip - N.toe * want * clamp(k * 2 - 1, 0, 1) * P, clamp(-N.as * (cx * side.x + cz * side.z), -N.am * 0.6, N.am * 0.6) * P * grip); else { const t = this.flat(S, Y, a); this.ankle(S, t.x, t.z, 60 * P, 3 * P, 30 * P); }
    this.armsTo(c, P);
  }
  // A leg you steer.
  hold(i, c, Y, un, P, rate = 0) {
    // rate: how fast the leg may swing out, radians a step, so that the body has time to balance it
    let to = c.legs[i]; if (rate) { const g = this.lead ||= v(), k = this.leadOn ? Math.min(1, rate / (g.angleTo(to) + 1e-4)) : 0; if (!k) g.copy(this.foot(i, a)).sub(this.pos[LEGL + i]).normalize(); else g.lerp(to, k).normalize(); this.leadOn = 1; to = g; }
    // It folds to clear the floor, and only then goes as straight as it is asked to.
    const f = Math.max(c.folds?.[i] || 0, rate ? PLANT.clear * clamp(1 - Math.acos(clamp(-to.y, -1, 1)) / 0.8, 0, 1) : 0); qb.setFromUnitVectors(DOWN, to).multiply(Y).multiply(qa.setFromAxisAngle(RIGHT, f / 2)); this.muscle(LEGL + i, qc.copy(un).multiply(qb), BAL.lk * P, BAL.lk * 0.062 * P, 200 * P); this.bend(SHIN + i, f, BAL.lk * 0.6 * P, BAL.lk * 0.03 * P, 120 * P); this.ankle(i, 0, 0, 60 * P, 3 * P, 30 * P);
  }
  // Standing still: both soles flat on the ground, every joint holding its pose, and the ankles pressing back whichever way
  // the weight goes. With one leg held up, the weight is first brought over the other foot. Gives up, and steps, once the
  // balance leaves the soles.
  plant(dt, c, Y, idle, f0, f1, fwd, side, w0, P) {
    const N = PLANT, s = this.s, V = this.cv, was = this.calm, G = this.gap, st = c.legs && !!c.legs[0] !== !!c.legs[1] ? (c.legs[0] ? 1 : 0) : -1, both = c.legs && c.legs[0] && c.legs[1]; let up = this.lifted; if (!idle || both || P < 0.6) { this.lifted = 0; return 0; }
    // Asked to kick while still finding its feet: it goes off the standing foot as soon as that one is down.
    const now = !was && st >= 0 && this.kicked && this.asked < 0.6 && !this.fresh && G[st] < 0.04 * s && Math.hypot(this.com.x + V.x / w0 - (st ? f1 : f0).x, this.com.z + V.z / w0 - (st ? f1 : f0).z) < N.dare * s; if (now) this.snap = N.snap;
    const snap = (was || now) && this.snap > 0; if (snap) up = this.lifted = 1;
    const one = st >= 0 && up, px = this.com.x + V.x / w0, pz = this.com.z + V.z / w0, dx = f1.x - f0.x, dz = f1.z - f0.z, dd = dx * dx + dz * dz, t = one ? st : clamp(((px - f0.x) * dx + (pz - f0.z) * dz) / (dd || 1), 0, 1), ox = px - f0.x - dx * t, oz = pz - f0.z - dz * t, of = ox * fwd.x + oz * fwd.z, os = ox * side.x + oz * side.z, sh = (this.ledge || 0) * N.shy * s, edge = Math.hypot((of - sh) / ((sh ? N.len * 0.6 : N.len) * s), os / (N.wid * s)), low = i => G[i] < (was ? 0.05 : N.land) * s;
    // Half over an edge there is less foot to stand on: the weight goes over the part that has ground under it.
    if ((this.brink = (this.brink || 0) - 1) <= 0) { this.brink = 5; const ray = this.ray; let F = 0; for (let j = -1; j < 2; j += 2) { let n = 0; for (let i = 0; i < 2; i++) { if (one && i !== st) continue; const o = i ? f1 : f0; ray.origin.x = o.x + fwd.x * j * N.heel * s; ray.origin.y = o.y + 0.05; ray.origin.z = o.z + fwd.z * j * N.heel * s; const h = this.w.castRay(ray, 0.6, false, undefined, FEEL); if (!h || h.timeOfImpact > 0.05 + ANK * s + 0.035) n++; } if (n === (one ? 1 : 2)) F -= j; } this.ledge = F; }
    const wide = dx * side.x + dz * side.z, turn = i => { const o = a.copy(FRONT).applyQuaternion(this.rot[FOOT + i]); return Math.abs(wrapAngle(Math.atan2(-o.x, -o.z) - this.yaw)); };
    if (was || now ? !snap && (edge > N.off || !(one ? low(st) : low(0) && low(1)) || !one && (turn(0) > 0.75 || turn(1) > 0.75)) : edge > N.on || Math.hypot(V.x, V.z) > N.fast || !low(0) || !low(1) || wide < 0.13 * s || wide > 0.42 * s || Math.abs(dx * fwd.x + dz * fwd.z) > 0.2 * s || turn(0) > 0.45 || turn(1) > 0.45) { this.lifted = 0; return 0; }
    const hx = (this.pos[4].x + this.pos[5].x) / 2, hz = (this.pos[4].z + this.pos[5].z) / 2, F = this.set ||= { x: hx, z: hz, a: 0, b: 0 }; if (!was) { F.x = hx; F.z = hz; F.a = F.b = 0; F.m = clamp(((this.com.x - f0.x) * dx + (this.com.z - f0.z) * dz) / (dd || 1), 0.2, 0.8); }
    // Over the middle of the feet, or of the one it stands on.
    F.m += clamp((st >= 0 ? st : 0.5) - F.m, -dt * (snap ? 9 : N.pace), dt * (snap ? 9 : N.pace)); const m = F.m, busy = st >= 0 || Math.abs(m - 0.5) > 0.02, shy = this.ledge * N.shy * s, mx = f0.x + dx * m + fwd.x * shy, mz = f0.z + dz * m + fwd.z * shy, k = 1 - Math.exp(-dt * (busy ? N.save : 7)), cx = this.com.x + V.x * N.see, cz = this.com.z + V.z * N.see; F.a = clamp(F.a - (this.com.x - mx) * dt * N.in, -0.16, 0.16); F.b = clamp(F.b - (this.com.z - mz) * dt * N.in, -0.16, 0.16); const ov = busy ? N.over : 0; F.x += (mx + F.a + (hx - cx) * ov - F.x) * k; F.z += (mz + F.b + (hz - cz) * ov - F.z) * k; // a leg held out is balanced by the hips going the other way
    if (st >= 0 && !up && m === st && Math.abs((px - mx) * side.x + (pz - mz) * side.z) < N.near * s && Math.abs((px - mx) * fwd.x + (pz - mz) * fwd.z) < N.len * 0.7 * s) this.lifted = 1; if (st < 0) this.lifted = 0;
    // The trunk stays upright while the weight moves over, then leans a little away from the leg that is out. On one narrow foot the
    // ankle alone does not save a wobble: the waist bends towards the fall, which pushes the hips back under.
    const out = st >= 0 && this.lifted ? c.legs[1 - st] : null, bk = this.bow ||= { f: 0, s: 0 }, kb = 1 - Math.exp(-dt * N.nerve); if (!was) bk.f = bk.s = 0; bk.f += ((out ? clamp(-out.dot(fwd) * N.tilt + of * N.waist, -0.5, 0.5) : 0) - bk.f) * kb; bk.s += ((out ? clamp(-out.dot(side) * N.tilt + os * N.waist, -0.5, 0.5) : 0) - bk.s) * kb;
    const TI = q().setFromUnitVectors(UP, a.copy(UP).addScaledVector(fwd, bk.f).addScaledVector(side, bk.s).normalize()).multiply(Y).invert();
    const gy = i => (i ? f1 : f0).y - G[i], full = (one ? gy(st) : Math.min(gy(0), gy(1))) + (ANK + 2 * KNEE * Math.cos(N.kn / 2)) * s, n = one ? 1 : 2;
    // Out of a walk it comes up from bent knees smoothly: legs that snap straight hop off the floor.
    if (!was) { this.tall = Math.min(full, (this.pos[4].y + this.pos[5].y) / 2); this.steady = 0; } this.steady += dt; this.tall += clamp(full - this.tall, -dt, dt * (this.steady > N.wait ? N.up : N.rise)); const high = snap ? full : this.tall;
    for (let i = 0; i < 2; i++) {
      this.tucked(i, false); if (st >= 0 && i !== st && this.lifted) { this.hold(i, c, Y, TI, P, (snap ? N.whip : N.quick) * dt); continue; }
      const o = this.pos[FOOT + i], sd = (i ? 1 : -1) * HIP[0] * s; this.leg(i, X.set(o.x - F.x - side.x * sd, o.y - high, o.z - F.z - side.z * sd), Y, TI, N.kp * P, N.kd * P, N.max * P, N.kk * P, N.kq * P, N.km * P);
      // The foot stays as it was put down, flat, and the ankle is set for the shin it is going to have.
      const w = a.copy(FRONT).applyQuaternion(this.rot[FOOT + i]), y = Math.atan2(-w.x, -w.z), g = qn.copy(this.shin).invert().multiply(qb.setFromAxisAngle(UP, y)), h = g.w < 0 ? -2 : 2; this.ankle(i, g.x * h, g.z * h, N.ak * P, N.ad * P, N.am * P, -(one ? N.solo : N.af) * of * P, -(one ? N.solo : N.as) * os * P);
    }
    if (!this.lifted) this.leadOn = 0; this.sway = null; return 1;
  }
  // Moves a limb's target there gradually, starting from wherever the limb is, so nothing is yanked.
  ease(i, to, step, kp, kd, max) { const g = this.cmd[i]; if (this.gt < 0.03) g.copy(this.rot[BODY]).invert().multiply(this.rot[i]); g.rotateTowards(to, step); this.muscle(i, g, kp, kd, max); }
  // On the floor: hands and feet press down until the trunk is off the ground, then the hips swing it up
  // over the feet. If that topples, the body flops, shifts its limbs a little and has another go.
  // On its back and stuck there: one arm and one leg swing across and roll it onto its front.
  turnOver(dt) {
    this.flip -= dt; this.gt = this.ready = this.perch = 0; const r = this.rot[BODY], TI = q().copy(r).invert(), U_ = X.set(0, 1, 0).applyQuaternion(r), l = Math.hypot(U_.x, U_.z) + 1e-4, k = this.flipTo;
    const o = e.set(-U_.z / l * k, 0.35, U_.x / l * k).normalize().applyQuaternion(TI).clone(); if (a.set(0, 0, -1).applyQuaternion(r).y < 0.1) this.flip = 0;
    for (let i = 0; i < 2; i++) { this.tucked(i, false); this.ease(LEGL + i, qc.setFromUnitVectors(DOWN, o), PERCH.quick * dt, 800, 45, 280); this.ease(ARML + i, qc.setFromUnitVectors(FRONT, o), PERCH.quick * dt, 340, 18, 160); this.bend(SHIN + i, 0, 300, 15, 120); this.bend(FORE + i, 0, 200, 10, 90); this.ankle(i, 0, 0, 40, 3, 30); }
  }
  rise(dt, c, Y, P) {
    if (!this.base !== !this.onto) { this.onto = this.base; this.fails = 0; } const K = RISE, r = this.rot[BODY], U_ = X.set(0, 1, 0).applyQuaternion(r).clone(); if (P < 0.5) this.gt = 0; this.gt += dt;
    // Tumbling, or clinging high up with nothing underneath: go loose until the world stops spinning, then start again.
    const w = this.bodies[BODY].angvel(); if (Math.hypot(w.x, w.y, w.z) > SETTLE.spin && (this.loose || 0) < 1 || this.high) this.rest = SETTLE.time; this.loose = this.rest > 0 ? (this.loose || 0) + dt : Math.max(0, (this.loose || 0) - dt * 0.5);
    if (this.rest > 0) { this.rest -= dt; this.gt = 0; this.ready = 0; for (let i = 2; i < 6; i++) { this.muscle(i, qc.identity(), 0, SETTLE.kd, 30); this.bend(i + 4, 0, 0, 3, 25); } for (let i = 0; i < 2; i++) { this.tucked(i, false); this.ankle(i, 0, 0, 10, 1, 10); } return; }
    if (this.gt > (this.fails ? PERCH.again : 2.2)) { this.gt = 0; this.fails = (this.fails || 0) + 1; this.jit = [rand(-1, 1), rand(-1, 1)]; }
    const tough = Math.min(3, Math.max(0, (this.fails || 0) - 1)), more = tough * PERCH.vary, F = 1 + tough * PERCH.force;
    const j = this.jit || [0, 0], flat = Math.hypot(U_.x, U_.z);
    // Level heading from hips to shoulders, and the way across it.
    const hx = flat > 0.05 ? U_.x / flat : -Math.sin(c.yaw), hz = flat > 0.05 ? U_.z / flat : -Math.cos(c.yaw), sx = -hz, sz = hx, acr = X.set(1, 0, 0).applyQuaternion(r).clone(), sg = acr.x * sx + acr.z * sz < 0 ? -1 : 1;
    const TI = q().copy(r).invert(), level = (this.base || this.pos[BODY].y > K.h * this.s) && !this.over && Math.abs(U_.y) < K.u && this.cv.length() < 0.9; this.ready = level ? (this.ready || 0) + dt : 0;
    // No room to get up here: the limbs reach out over the open side, their weight rolls the body off, and it gets up from
    // the floor. A trunk is round, and rolls far easier than it slides.
    this.lain = this.base ? (this.lain || 0) + dt : this.over ? Math.max(this.lain || 0, PERCH.roll) + dt : 0;
    if ((this.base || this.over) && this.open && this.lain > PERCH.roll && flat > 0.5) {
      const [ox, oz] = this.open, d = ox * hx + oz * hz, k = 1 - PERCH.across; let x = ox - hx * d * k, z = oz - hz * d * k; const l = Math.hypot(x, z) + 1e-4; x /= l; z /= l; if (this.lain > PERCH.roll + PERCH.over) this.lain = 0;
      this.ready = this.perch = 0; const o = e.set(x, PERCH.rise, z).normalize().applyQuaternion(TI).clone(), o2 = o.clone();
      // Lying across it there is nothing to roll over: the limbs row it off instead, sweeping back underneath and forward above.
      if (Math.abs(d) > PERCH.cross) { const t = this.lain * PERCH.row; o.set(ox * Math.cos(t), -Math.sin(t), oz * Math.cos(t)).applyQuaternion(TI); o2.set(ox * Math.cos(t + PERCH.beat), -Math.sin(t + PERCH.beat), oz * Math.cos(t + PERCH.beat)).applyQuaternion(TI); }
      for (let i = 0; i < 2; i++) { this.tucked(i, false); this.ease(LEGL + i, qc.setFromUnitVectors(DOWN, o), PERCH.quick * dt, 800, 45, 280); this.ease(ARML + i, qc.setFromUnitVectors(FRONT, o2), PERCH.quick * dt, 340, 18, 160); this.bend(SHIN + i, 0, 300, 15, 120); this.bend(FORE + i, 0, 200, 10, 90); this.ankle(i, 0, 0, 40, 3, 30); }
      return;
    }
    for (let i = 0; i < 2; i++) {
      const n = (i ? 1 : -1) * sg, la = K.b1 + j[0] * (0.12 + more), aa = K.a1 + j[1] * (0.15 + more); this.tucked(i, false);
      const dir = (ang, sp, o) => o.set(hx * Math.sin(ang) + sx * n * sp, -Math.cos(ang), hz * Math.sin(ang) + sz * n * sp).normalize().applyQuaternion(TI);
      // Knees and elbows start folded and push out straighter.
      const kf = clamp(K.kb + K.kz * Math.max(0, 1 - this.gt / K.kr), 0, FOLD), ef = clamp(K.eb + K.ez * Math.max(0, 1 - this.gt / K.er), 0, FOLD);
      this.ease(LEGL + i, qc.setFromUnitVectors(DOWN, dir(la, K.ls, e)).multiply(qn.setFromAxisAngle(RIGHT, kf / 2)), K.ra * dt, K.kl * P * F, K.kl * K.kd * P * F + 0.4, K.ml * P * F);
      this.ease(ARML + i, qc.setFromUnitVectors(FRONT, dir(aa, K.as, e)).multiply(qn.setFromAxisAngle(RIGHT, -ef / 2)), K.ra * dt, K.ka * P * F, K.ka * K.kd * P * F + 0.4, K.ma * P * F);
      this.bend(SHIN + i, kf, K.kk * P * F, K.kk * 0.05 * P * F, K.ml * P * F); this.bend(FORE + i, ef, K.ek * P * F, K.ek * 0.05 * P * F, K.ma * P * F); const t = this.flat(i, Y, a); this.ankle(i, t.x, t.z, K.ak * P, K.ak * 0.07 * P, 40 * P);
    }
  }

  hit(part, imp, point) { this.nap(false); const o = this.bodies[part]; if (point) o.applyImpulseAtPoint({ x: imp[0], y: imp[1], z: imp[2] }, point, true); else o.applyImpulse({ x: imp[0], y: imp[1], z: imp[2] }, true); }
  setKin(k) { this.nap(false); if (this.kin === k) return; this.kin = k; for (const o of this.bodies) o.setBodyType(k ? R.RigidBodyType.KinematicPositionBased : R.RigidBodyType.Dynamic, true); }
  limp() { this.nap(false); this.setKin(false); this.cols.forEach(k => k.setCollisionGroups(GROUPS.limp)); this.joints.forEach((j, i) => { if (!j) return; if (i < 6) motor(j, 0, 0, 0); else if (i < FOOT) this.bend(i, 0, 0, 0.6, 4); else this.ankle(i - FOOT, 0, 0, 4, 0.5, 5); }); for (const o of this.bodies) o.setAngularDamping(2.5); }
  teleport(x, z) { this.nap(false); const dx = x - this.pos[BODY].x, dz = z - this.pos[BODY].z; for (const o of this.bodies) { const t = o.translation(); o.setTranslation({ x: t.x + dx, y: t.y, z: t.z + dz }, true); o.setLinvel({ x: 0, y: 0, z: 0 }, true); } this.read(); this.save(); }
  // Takes note of something held in n hands that slides along the ground: f is the grip's force, drag the friction it
  // costs. Someone who walks off with a thing leans against that friction the way they mean to go. The grip alone
  // misleads: a crate hugged against the shins pulls on the arms just as hard as it is pushed by the legs.
  bear(f, c, drag, n, still = 1) {
    this.mine = 1;    const l = Math.hypot(c.wx, c.wz), k = Math.min(1, l / 0.5) / (l || 1), r = (1 - k * l) * still; drag /= n;
    this.load.y += f.y; this.load.x += f.x * r - c.wx * k * drag; this.load.z += f.z * r - c.wz * k * drag;
  }
  // Out of the simulation for a while, exactly as it stands.
  nap(on) { if (!!this.off === on || !this.bodies.length) return; this.off = on; for (const o of this.bodies) o.setEnabled(!on); }
  dispose() { for (const k of this.cols) { own.delete(k.handle); trunkOf.delete(k.handle); } for (const o of this.bodies) this.w.removeRigidBody(o); this.bodies = []; }
}
export { R };
