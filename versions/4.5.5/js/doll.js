// Active ragdoll. A character is six rigid bodies on ball joints: head, trunk, two arms, two legs.
// Nothing outside the body ever holds it up or moves it. Every muscle is a torque between the trunk and
// one limb, so what goes into a leg comes back into the trunk. Balance is foot placement, walking is
// falling and catching yourself, and getting up is arms and legs shoving against the floor.
import * as T from '../../lib/6fe5dad-three.min.js';
import R from '../../lib/9bdfd95-rapier.min.js';
import { clamp, rand, wrapAngle } from './util.js';

export const HEAD = 0, BODY = 1, ARML = 2, ARMR = 3, LEGL = 4, LEGR = 5;
export const HIP = [0.1, 0.63], LEG = 0.63, SH = [0.2, 1.21], HAND = 0.52, HAND_R = 0.082, HEAD_Y = 1.53, HEAD_R = 0.145, BODY_Y = 0.97;
// Collision groups: membership in the high half, filter in the low half.
export const G = { WALL: 1, CHAR: 2, PROP: 4, HELD: 8, BITS: 16, DOOR: 32, LIMB: 64, FLOOR: 128, DEAD: 256 };
const SOLID = G.WALL | G.FLOOR;
const grp = (m, f) => ((m << 16) | f) >>> 0;
export const GROUPS = {
  feel: grp(G.LIMB, SOLID | G.PROP | G.DOOR), // what a hand looking for a hold can feel
  wall: grp(G.WALL, 0xffff), floor: grp(G.FLOOR, 0xffff), char: grp(G.CHAR, SOLID | G.CHAR | G.LIMB | G.PROP | G.DOOR | G.DEAD), arm: grp(G.LIMB, SOLID | G.CHAR | G.LIMB | G.PROP | G.DOOR | G.DEAD),
  // Everything is solid to everything: the dead, what lies about, and everybody still walking.
  leg: grp(G.LIMB, SOLID | G.CHAR | G.LIMB | G.PROP | G.DOOR | G.DEAD),
  prop: grp(G.PROP, SOLID | G.CHAR | G.LIMB | G.PROP | G.HELD | G.DOOR | G.DEAD), held: grp(G.HELD, SOLID | G.PROP), bits: grp(G.BITS, SOLID | G.DOOR),
  door: grp(G.DOOR, G.CHAR | G.LIMB | G.PROP | G.BITS | G.DEAD), limp: grp(G.DEAD, SOLID | G.DOOR | G.DEAD | G.CHAR | G.LIMB | G.PROP),
  // A foot in mid-step passes over the ground and steps over the dead, but kicks things aside and stops at furniture and people.
  lift: grp(G.LIMB, G.WALL | G.CHAR | G.LIMB | G.DOOR | G.PROP),
};
// Where each part's frame sits when standing.
export const REST = [[0, HEAD_Y, 0], [0, BODY_Y, 0], [-SH[0], SH[1], 0], [SH[0], SH[1], 0], [-HIP[0], HIP[1], 0], [HIP[0], HIP[1], 0]];
const MASS = [3, 24, 3, 3, 8, 8];
// Learned by trial and error in simulation (see README): how a body places its feet and leans.
export const TUNE = { kp: 692.6, kd: 0.0897, sp: 2010, sd: 0.027, max: 480, T: 0.161, Tv: -0.01477, fv: 0.8076, fe: 0.004033, lat: 0.09208, lv: 0.1891, le: 0.05085, lean: -0.03354, lerr: 0.1455, push: 0.001597, pv: -0.037, tuck: 0.96, fd: 0.002556, ld: -0.003993, ki: 0.03073, kl: 0.006176, pl: 0.09456, kp2: 0.01302, co: 0.4927 };
// Everyday footwork: how far the hips turn into a sidestep, how much slower a moving body turns, how firmly
// a standing one steps back to its spot, and how quickly it changes its mind about speed.
export const STEP = { hip: 1.922, slow: 1.6, turn: 4.8, home: 0.1866, near: 0.522, acc: 3.665 };
export const RECOVER = { kp: 1330.682, kd: 0.131, sp: 5789.198, sd: 0.04, max: 306.961, T: 0.401, Tv: 0.041, fv: 0.269, fe: -0.009, lat: 0.028, lv: 0.06, le: 0.041, lean: 0.021, lerr: 0.165, push: 0.064, pv: -0.085, tuck: 0.96, fd: -0.022, ld: -0.085, ki: 0.046, kl: 0.148, pl: 0.088, kp2: 0.025, co: 1.12 };
const WALLS = grp(G.LIMB, G.WALL), THROUGH = grp(G.LIMB, G.FLOOR | G.CHAR | G.LIMB | G.PROP | G.DOOR | G.DEAD);
const FEEL = grp(G.LIMB, SOLID | G.PROP | G.DEAD); // what counts as something to lie or stand on
// When getting up does not work. tries: how long the usual way is tried before it just stands up from however it lies,
// on something raised or leaning on something (lean: on the floor), slump: when a stand that is not getting upright is
// begun again, vary and force: how much more the push changes and how much harder it is with each failure, again: how often,
// roll: when to start rolling off, for how long (over), how high the limbs are held (rise).
export const PERCH = { tries: 1.2, lean: 2.5, slump: 3.76, vary: 0.2, again: 1.18, force: 0.2, roll: 2.5, over: 1.6, rise: 0.15, across: 0.3, quick: 12 };
export const RISE = { a1: 0.298, b1: -0.385, ls: 0.812, as: 0.76, kl: 809.82, ka: 289.64, ra: 16.774, kd: 0.059, ml: 177.808, ma: 130.558, hold: 0.413, h: 0.422, u: 0.305 };
export const SETTLE = { spin: 9, time: 0.2, kd: 5 };
// A little cheating: an unseen hand steadies whoever has `aid`. It turns the trunk back the way it means to lean (k, d, at
// most max), holds it back when it is about to run out over its feet by more than `free` metres, not counting what
// walking takes (lead) (hold, slow, at most push), and bears it up when it sinks below `sag` (lift, damp, at most bear).
// Upright it leans on its stride less, so it is helped along to the speed it would have had (pace, haste, at most urge).
// All but the first are per kilo. Someone knocked silly gets next to none of it, and a body on the floor none at all.
export const AID = { k: 700, d: 60, max: 480, free: 0.16, lead: 0.34, hold: 26, slow: 5, push: 7, sag: 0.8, lift: 90, damp: 9, bear: 9, pace: 0.9, haste: 4, urge: 5 };
// Players (aid 2) are nimbler too. The hand helps them speed up, stop and change direction alike (pace, haste, urge), and
// turns the body to face its way (yk, yd, at most ym) as fast as `turn` says, slowed by `drag` for its speed. curve, sharp
// and least are MOVE's, for how they walk round a bend; arm and force how much firmer an arm without a gun follows the stick, leg
// the same for a leg, and sure how much further they may tip before a steered leg comes back to catch them, up and
// down how much faster they take stairs than CLIMB says.
export const NIMBLE = { lead: 0.25, pace: 0.95, haste: 6, urge: 6, yk: 60, yd: 8, ym: 45, turn: 7, drag: 0.2, acc: 7, curve: 0.9, sharp: 0.6, least: 0.6, arm: 1.5, force: 1.5, sure: 0.5, leg: 1.4, up: 1.8, down: 2.9 };
export const LET = 0.5; // seconds a leg is held before the body lets itself fall
// How far a neck goes: turning, nodding and tipping sideways, in radians.
export const NECK = { turn: 0.95, nod: 0.75, tip: 0.5 };
// Choosing a foot and where to put it: the gap kept between the feet; what a stretch, a crossed leg and lifting the
// loaded leg count against a choice; how much better using the same leg again (keep) or changing over mid-step
// (late, after cut) must be; waiting for a foot to touch down, hurrying when falling, arms swinging and balancing.
export const PLAN = { gap: 0.1739, reach: 1.466, cross: 1.782, load: -0.029, keep: 0.407, late: 0.1785, cut: 0.4081, wait: 0.07064, hurry: 0, swing: 0.417, fling: 0.6095 };
// The same for someone who has only just got up and is still finding their feet.
export const REPLAN = { gap: 0.071, reach: 1.449, cross: 1.267, load: 0.005, keep: 1.742, late: 2.25, cut: 0.468, wait: 0.01, hurry: 0.011, swing: 0, fling: 0.235 };
// Footwork for standing on the spot: like TUNE, then how strongly it steps back to where it stood (home, near),
// with its own planning. Left as it was before the walking was trained: small wandering is wanted, drifting off is not.
export const STAND = { kp: 736.7, kd: 0.09716, sp: 1402, sd: 0.027, max: 480, T: 0.1573, Tv: -0.004871, fv: 1.169, fe: 0.0546, lat: 0.05766, lv: 0.4422, le: 0.07571, lean: 0.01, lerr: 0.1463, push: 0.006, tuck: 0.96, fd: -0.022, ld: -0.042, ki: -0.03, kl: -0.019, pl: 0.1732, kp2: 0.0328, co: 0.8684, home: 3.107, near: 0.9472 };
export const STAY = { gap: 0.1519, reach: 1.611, cross: 2.043, load: -0.029, keep: 0.1918, late: 0.4585, cut: 0.4241, wait: 0.08873, hurry: 0, swing: 0.8616, fling: 0.9018 };
// Standing still, both feet planted wherever they landed. Round feet without ankles carry a lean along the line between
// them, but across that line the body would topple like a statue. So the hips do what yours do on a narrow beam: tipping
// forward they fold, which throws the hips back and the weight with them. As long as the fall is heading for within edge of
// the feet the soles hold it alone; beyond, the hips fold by hip for each metre. Always: for each metre the weight is off
// the feet (com), each m/s it is moving (vel), the trunk's own tilt (tilt) and how fast it tilts (rate), and for a drift
// that lasts (sum); at most far. It starts when the fall is heading for somewhere between the feet (in, side) and goes on until
// it leaves them (out, wide); the feet may be up to split apart lengthwise. k, d: how firm the hips are.
export const CALM = { edge: 0.1206, hip: 0.6468, com: 0.005203, vel: -1.791, tilt: -1.492, rate: -0.08881, sum: -0.6207, far: 0.7, in: 0.04201, side: 0.1133, out: 0.1304, wide: 0.1162, split: 0.04417, near: 0.1253, k: 442.8, d: 74.39, max: 596.4 };
// Stopping and changing direction. While the body moves more than dead beyond what was asked for, and not that way
// (same: how alike the two directions may be), it walks by its own
// footwork (BRAKE, SWERVE), for at least hold seconds: the foot lands out ahead of the old way (up to far) and the
// planted leg shoves back (shove). Fast walking falls short of what is asked, so it aims a
// little higher (eager). Someone walking one way keeps to a line (line), looking lead seconds ahead. The intended speed itself drops by acc. The body turns at turn rad/s, less the
// faster it goes (slow), leading by at most curve and slowing for sharp turns (sharp), down to least.
export const MOVE = { eager: 0.1, line: 1.083, lead: 0.1812, same: -2, least: 0.3127, dead: 0.5082, hold: 0.07922, far: 0.6045, shove: -0.07207, acc: 4.271, turn: 3.619, slow: 0.5, curve: 0.5515, sharp: 0.8983 };
export const BRAKE = { kp: 390.3052, kd: 0.0897, sp: 1868.5638, sd: 0.027, max: 480, T: 0.2402, Tv: -0.0146, fv: 0.5739, fe: 0.1067, lat: 0.07276, lv: 0.3265, le: -0.005007, lean: -0.018, lerr: 0.1608, push: 0.006, pv: -0.037, tuck: 0.96, fd: -0.1021, ld: -0.0866, ki: 0.0301, kl: -0.019, pl: 0.1213, kp2: 0.0236, co: 0.3792 };
export const SWERVE = { gap: 0.2044, reach: 0.3833, cross: 2.043, load: -0.029, keep: 0.3199, late: 0.2113, cut: 0.3393, wait: 0.1029, hurry: 0, swing: 0.3388, fling: 0.7083 };
// Keeping your feet while your limbs are busy. A leg you steer comes back to catch a fall once it tips past
// brace, for at least hold seconds and until it is under back. Arms: how much the trunk leans and the next step
// shifts against where they reach (ab, ao). Loads on the hands: leaning into them, stepping against them
// (ll, lo; lw for weight; bo, bd for things and people
// lying down; bp newtons between two people standing, bi of the pull while neither walks), and how readily someone who is being pulled along walks with it (give). Arms holding something
// still swing a little (sway), and an arm nobody is using goes softer while the body tips (ease). A hand's grip:
// strength in newtons, the same on someone lying down, springiness, damping and how much
// of a thing's weight it may take (grab, low, gk, gd, gv); how the arms are
// held while dragging things or people (ak, po, pc); friction of a dragged thing and of someone lying down (fric, slip), at most edge newtons.
export const BAL = { brace: 1.388, hold: 0.02, back: 0.0731, tire: 0.02339, tired: 0.3929, one: 0.993, fast: 0.9994, lb: -0.6272, lk: 564.9, ab: 0.03397, ao: 0.01068, ll: 0.0005, lo: 1.071, lw: 0.5635, bo: 2.2, bp: 80, bi: 0.3, bd: 1, give: 0.0763, sway: 1.108, ease: 0.2979, gd: 91.3763, low: 124.3043, ak: 5, po: -0.3986, pc: 0.0476, gv: 0.4097, grab: 135.2079, gk: 400, fric: 0.4113, slip: 0.15, edge: 24 };
// While something pulls (more than pull newtons sideways, and stay seconds after it lets go), a zombie's grip or a thing
// dragged along, the same muscles go by their own numbers, learned for bracing, and turn slower (slow).
export const TUGGED = { pull: 30, stay: 0.5, slow: 2.0483 };
export const TUNE_T = { kp: 776.0388, kd: 0.0897, sp: 2406.9782, sd: 0.027, max: 480, T: 0.16, Tv: -0.0168, fv: 0.665, fe: -0.0046, lat: 0.0988, lv: 0.3089, le: 0.0288, lean: 0.01, lerr: 0.1062, push: 0.006, pv: -0.037, tuck: 0.96, fd: -0.022, ld: -0.042, ki: 0.1103, kl: -0.019, pl: 0.079, kp2: -0.0233, co: 0.6239 };
export const PLAN_T = { gap: 0.1918, reach: 1.586, cross: 2.043, load: -0.029, keep: 0.284, late: 0.2511, cut: 0.4419, wait: 0.0845, hurry: 0, swing: 0.3388, fling: 0.6 };
export const BRAKE_T = { kp: 390.3052, kd: 0.0897, sp: 1868.5638, sd: 0.027, max: 480, T: 0.2395, Tv: -0.0146, fv: 0.6124, fe: 0.1053, lat: 0.0914, lv: 0.4978, le: 0.0413, lean: -0.018, lerr: 0.2154, push: 0.006, pv: -0.037, tuck: 0.96, fd: -0.1021, ld: -0.0866, ki: 0.0301, kl: -0.019, pl: 0.1213, kp2: 0.0236, co: 0.4356 };
export const SWERVE_T = { gap: 0.2186, reach: 0.3833, cross: 2.043, load: -0.029, keep: 0.3732, late: 0.28, cut: 0.3494, wait: 0.1029, hurry: 0, swing: 0.3388, fling: 0.7083 };
export const BAL_T = { brace: 1.2969, hold: 0.02, back: 0.0031, tire: 0.2623, tired: 0.3521, one: 0.799, fast: 1.1404, lb: -0.5068, lk: 560.7408, ab: 0.0045, ao: 0.0026, ll: 0.0005, lo: 0.8, lw: 0.5635, bo: 2.2, bp: 80, bi: 0.3, bd: 1, give: 0.0763, sway: 0.8385, ease: 0.3477, gd: 91.3763, low: 124.3043, ak: 5, po: -0.3986, pc: 0.0476, gv: 0.4097, grab: 135.2079, gk: 400, fric: 0.4113, slip: 0.15, edge: 24 };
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

// Dragging itself along on the floor: the arms reach out one after the other and pull, the legs push. always: it never
// tries its feet. The rest is strokes, and how hard.
export const CRAWL = { always: 0, rate: 6.97, fore: -0.662, amp: 1.6, lift: 0.241, press: 0.706, down: 0.884, turns: 0.478, lag: -0.0891, wide: 0, leg: 0, spread: 0.685, push: 0.287, ka: 218, ma: 190, kl: 522, ml: 280,
  roll: -1, near: 1.02, hook: -1.5, over: 1.48, under: -0.317, ra: 80, rm: 130, rk: 513, rl: 171 };
// The help it gets with that: pace (m/s), how eagerly and how hard it is pushed (m/s²), when it counts as held up, and the lift then.
export const SHOVE = { pace: 0.6, haste: 8, urge: 5, slow: 0.15, wait: 0.35, lift: 9, rise: 0.5, top: 0.55, climb: 14 };
// On stairs a leg is drawn up, set down on the next step and pushes the body up from there, or lets it down: the muscle that
// bends and straightens a leg. low: how far it stands with its legs bent, most: how short a leg gets, lift: how far a foot is
// raised in mid-step, speed and push: how fast a leg moves up and down in the air, and with the body on it (m/s). u (going up) and d (down), per metre of rise: how much further
// uphill the feet are set (f), the trunk leans into it (l) and the hip shoves (p).
export const CLIMB = { K: { ...TUNE, T: 0.1373, fv: 0.724, lat: 0.06981, lerr: 0.1503, ki: 0.01954, co: 0.4169, push: 0.08289, fe: 0.04268 }, low: 0.09139, most: 0.32, lift: 0, stiff: 40000, damp: 2500, force: 1800, edge: 0.04908, more: 0.05328, climb: 1.024, go: 0.6, ease: 1.308, speed: 2.09, push: 3.425, fu: -0.012, fd: 0.1992, lu: -0.05061, ld: 0.1206, pu: 0.04541, pd: -0.01932 };
// How high the floor of the storey, or the stairs, is under a point. w.lay: { y, decks: [rects], ramps: [rects climbing from y0 at z0 to y1 at z1] }.
const onRamp = (r, x, z, m = 0) => x > r.x0 && x < r.x1 && z > r.z0 - m && z < r.z1 + m, plane = (r, z) => clamp(r.y0 + (r.y1 - r.y0) * (z - r.z0) / (r.z1 - r.z0), Math.min(r.y0, r.y1), Math.max(r.y0, r.y1));
// The top of the step under a point; between the steps' edges the slope runs through the middle of each.
const stepAt = (r, z) => { if (!r.n) return plane(r, z); const k = (z - r.z0) / (r.z1 - r.z0); return k <= 0 ? r.y0 : k >= 1 ? r.y1 : r.y0 + (r.y1 - r.y0) * (Math.floor(k * r.n) + 0.5) / r.n; };
// It sees the stairs coming this far off, and its middle goes over the corner at either end in a curve.
const SEES = 0.45, glide = (r, z) => (plane(r, z - SEES * 0.66) + plane(r, z) + plane(r, z + SEES * 0.66)) / 3;
export const levelAt = (w, x, z, y) => { const L = w.lay; if (!L) return 0; for (const r of L.ramps) if (onRamp(r, x, z)) { const h = plane(r, z); return y > h - 0.35 ? h : 0; } if (y > L.y - 0.15) for (const r of L.decks) if (onRamp(r, x, z)) return L.y; return 0; };
// The numbers a body moves by. Everyone has the same muscles; the drunk ones only learned less.
const LEARNED = { TUNE, PLAN, RECOVER, REPLAN, RISE, STAND, STAY, BRAKE, SWERVE, STEP, BAL, MOVE, CALM, TUNE_T, PLAN_T, BRAKE_T, SWERVE_T, BAL_T, CRAWL, CLIMB };
// How drunk: not at all, small, medium, large. They walk the way version 3.4 had learned to, with less and less feel for the
// leg they stand on. The most drunk do not walk at all: they start out on the floor, crawl, and never get up.
const EARLIER = { ...LEARNED, PLAN: PLAN_T, BRAKE: BRAKE_T, SWERVE: SWERVE_T, BAL: BAL_T, CALM: { ...CALM, side: -9, wide: -9 },
  STEP: { hip: 1, slow: 1.6, turn: 4.8, home: 0.1866, near: 0.522, acc: 3.5 },
  MOVE: { ...{ same: -2, least: 0.3921, dead: 0.4988, hold: 0.0919, far: 0.4633, shove: 0.036, acc: 4.092, turn: 3.6255, slow: 2.0483, curve: 0.4527, sharp: 1.1482 }, eager: 0, line: 0, lead: 0 },
  STAND: { kp: 1360.889, kd: 0.099, sp: 1582.502, sd: 0.027, max: 480, T: 0.16, Tv: -0.004, fv: 0.665, fe: 0.013, lat: 0.073, lv: 0.231, le: 0.049, lean: 0.01, lerr: 0.182, push: 0.006, tuck: 0.96, fd: -0.022, ld: -0.042, ki: 0.077, kl: -0.019, pl: 0.132, kp2: -0.042, co: 0.647, home: 1.979, near: 0.518 },
  STAY: { gap: 0.191, reach: 1.586, cross: 2.043, load: -0.029, keep: 0.284, late: 0.31, cut: 0.312, wait: 0.086, hurry: 0, swing: 0.805, fling: 1.014 } };
const drunk = (kp, always = 0) => { const t = { ...TUNE_T, kp }; return { ...EARLIER, TUNE: t, TUNE_T: t, CRAWL: { ...CRAWL, always } }; };
export const SKILL = [LEARNED, drunk(430), drunk(350), drunk(280, 1)];

export class Doll {
  constructor(world, x, z, yaw, scale = 1, drunk = 0, aid = 0) { this.k = SKILL[drunk]; this.aid = aid; this.base = 0;
    this.w = world; this.s = scale; this.bodies = []; this.joints = []; this.cols = []; this.feet = [];
    this.power = 1; this.stun = 0; this.lvl = 0; this.slope = null; this.kin = false; this.st = 0; this.t = 0; this.stance = 0; this.up = 0; this.calm = 0; this.vel = v(); this.com = v(); this.cv = v(); this.tuck = [false, false]; this.walk = 0; this.cmd = Array.from({ length: 6 }, q); this.gt = 0; this.yaw = yaw; this.fresh = 0; this.eff = { f: 0, s: 0 }; this.load = v(); this.pullv = v(); this.brace = 0;
    this.pos = Array.from({ length: 6 }, v); this.rot = Array.from({ length: 6 }, q); this.p0 = Array.from({ length: 6 }, v); this.r0 = Array.from({ length: 6 }, q);
    const Y = qa.setFromAxisAngle(UP, yaw).clone(), s = scale, me = ++dolls, flat = this.k.CRAWL.always; if (flat) Y.multiply(qb.setFromAxisAngle(RIGHT, -Math.PI / 2)); // face down
    for (let i = 0; i < 6; i++) {
      const r = REST[i], o = a.set(r[0] * s, (r[1] - (flat ? BODY_Y : 0)) * s + 0.005, r[2] * s).applyQuaternion(Y), rot = Y.clone(); if (flat) o.y += 0.28 * s;
      if (i === ARML || i === ARMR) rot.multiply(qb.setFromAxisAngle(RIGHT, -1.4));
      const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(o.x + x, o.y, o.z + z).setRotation(rot).setLinearDamping(0.02).setAngularDamping(0.3).setCanSleep(false));
      const add = (desc, m) => { const k = world.createCollider(desc.setMass(m * s ** 3).setCollisionGroups(i < 2 ? GROUPS.char : i < 4 ? GROUPS.arm : GROUPS.leg).setFriction(1).setRestitution(0), body); this.cols.push(k); return k; };
      if (i === HEAD) add(R.ColliderDesc.ball(HEAD_R * s), MASS[0]);
      else if (i === BODY) trunkOf.set(add(R.ColliderDesc.capsule(0.17 * s, 0.155 * s), MASS[1]).handle, me);
      else if (i < 4) {
        const tube = (z, m) => add(R.ColliderDesc.capsule(0.07 * s, 0.066 * s).setTranslation(0, 0, z * s).setRotation(qb.setFromAxisAngle(RIGHT, Math.PI / 2)), m), k = tube(-0.14, MASS[i] * 0.35); tube(-0.3, MASS[i] * 0.35); k.setActiveHooks(R.ActiveHooks.FILTER_CONTACT_PAIRS); own.set(k.handle, me); add(R.ColliderDesc.ball(HAND_R * s).setTranslation(0, 0, -HAND * s), MASS[i] * 0.3); }
      else { add(R.ColliderDesc.capsule(0.15 * s, 0.075 * s).setTranslation(0, -0.26 * s, 0), MASS[i] * 0.85); this.feet.push(add(R.ColliderDesc.roundCylinder(0.06 * s, 0.062 * s, 0.024 * s).setTranslation(0, (-LEG + 0.084) * s, 0), MASS[i] * 0.15)); }
      this.bodies.push(body);
    }
    const B = this.bodies[BODY], join = (i, x1, y1, y2) => { const j = world.createImpulseJoint(R.JointData.spherical({ x: x1 * s, y: y1 * s, z: 0 }, { x: 0, y: y2 * s, z: 0 }), B, this.bodies[i], true); j.setContactsEnabled(i === ARML || i === ARMR); for (const x of AX) j.rawSet.jointConfigureMotorModel(j.handle, x, 1); this.joints[i] = j; };
    join(HEAD, 0, HEAD_Y - BODY_Y - 0.18, -0.18);
    // Ligaments: the neck stops before it could wring itself round, awake, knocked out or dead.
    { const j = world.createImpulseJoint(R.JointData.generic({ x: 0, y: (HEAD_Y - BODY_Y - 0.18) * s, z: 0 }, { x: 0, y: -0.18 * s, z: 0 }, { x: 1, y: 0, z: 0 }, 0), B, this.bodies[HEAD], true); j.setContactsEnabled(false); for (const [x, l] of [[3, NECK.nod], [4, NECK.turn], [5, NECK.tip]]) j.rawSet.jointSetLimits(j.handle, x, -l, l); this.lig = j; }
    for (const i of [2, 3]) join(i, REST[i][0], SH[1] - BODY_Y, 0);
    for (const i of [4, 5]) join(i, REST[i][0], HIP[1] - BODY_Y, 0);
    this.mass = this.bodies.reduce((m, k) => m + k.mass(), 0);
    this.read(); this.save();
  }
  read() {
    let M = 0; this.com.set(0, 0, 0); this.cv.set(0, 0, 0);
    for (let i = 0; i < 6; i++) { const o = this.bodies[i], t = o.translation(), r = o.rotation(), k = o.mass(), m = o.worldCom(), l = o.linvel(); M += k; this.pos[i].set(t.x, t.y, t.z); this.rot[i].set(r.x, r.y, r.z, r.w); this.com.x += m.x * k; this.com.y += m.y * k; this.com.z += m.z * k; this.cv.x += l.x * k; this.cv.y += l.y * k; this.cv.z += l.z * k; if (i === BODY) this.vel.set(l.x, l.y, l.z); }
    this.com.divideScalar(M || 1); this.cv.divideScalar(M || 1); // by what was really added up: a total that is off by a hair moves the balance point centimetres at the far side of the map
  }
  save() { for (let i = 0; i < 6; i++) { this.p0[i].copy(this.pos[i]); this.r0[i].copy(this.rot[i]); } }
  foot(i, o = v()) { return o.set(0, -LEG * this.s, 0).applyQuaternion(this.rot[LEGL + i]).add(this.pos[LEGL + i]); }
  // One muscle group: turns a limb to `rel`, its orientation measured from the trunk. Joint motors are
  // solved together with the contacts, and always push the trunk the other way.
  muscle(i, rel, kp, kd, max) {
    // The joint measures from `rel`, and near half a turn away from it the engine's damping reverses and spins the
    // limb like a propeller. So a slack limb measures from where it is, and a far target is approached the short way.
    const s5 = this.s ** 4; qn.copy(this.rot[BODY]).invert().multiply(this.rot[i]); if (!kp) rel = qn; else if (qn.angleTo(rel) > 1.6) rel = qn.rotateTowards(rel, 1.6);
    this.joints[i].setFrameX1(rel); motor(this.joints[i], kp * s5, kd * s5, max * s5); }
  rel(want, out = qc) { return out.copy(this.rot[BODY]).invert().multiply(want); }
  legTo(i, dir, Y, kp, kd, max) { qb.setFromUnitVectors(DOWN, dir).multiply(Y); this.muscle(LEGL + i, this.rel(qb), kp, kd, max); }

  // The storey it is on, and how steep the stairs under it are: up per metre along x and z.
  level() {
    const w = this.w, x = this.com.x, z = this.com.z; this.lvl = levelAt(w, x, z, this.com.y); this.slope = null; this.near = 9; if (!w.lay) return;
    for (const r of w.lay.ramps) if (x > r.x0 - 0.1 && x < r.x1 + 0.1 && Math.abs(this.com.y - plane(r, z) - 0.8) < 1) { this.near = Math.max(r.z0 - z, z - r.z1, 0); this.toward = z < r.z0 ? 1 : -1; }
    for (const r of w.lay.ramps) if (x > r.x0 - 0.1 && x < r.x1 + 0.1 && z > r.z0 - SEES && z < r.z1 + SEES && this.com.y > plane(r, z) - 0.35 && this.com.y < plane(r, z) + 1.8) { const g = (plane(r, z + SEES) - plane(r, z - SEES)) / (2 * SEES); if (g) this.slope = { r, z: g }; }
  }
  under(o) { return this.slope && this.slope.r.x0 < o.x && this.slope.r.x1 > o.x ? stepAt(this.slope.r, o.z) : this.lvl; }
  // Near stairs the legs can be drawn up and pushed out along their length by a muscle of their own, with a limit to its
  // strength: what it lifts the body with, it presses on the step with. On flat ground they are straight and this is off.
  limber(on) {
    if (!!this.bent === on) return; this.bent = on ? [0, 0] : null; const s = this.s, B = this.bodies[BODY];
    for (const i of [LEGL, LEGR]) { const p1 = { x: REST[i][0] * s, y: (HIP[1] - BODY_Y) * s, z: 0 }, o = { x: 0, y: 0, z: 0 }; this.w.removeImpulseJoint(this.joints[i], true); const j = this.joints[i] = this.w.createImpulseJoint(on ? R.JointData.generic(p1, o, { x: 1, y: 0, z: 0 }, 5) : R.JointData.spherical(p1, o), B, this.bodies[i], true); j.setContactsEnabled(false); for (const x of on ? [1, ...AX] : AX) j.rawSet.jointConfigureMotorModel(j.handle, x, 1); }
  }
  // Draws leg i up by `to`, no faster than v.
  bend(i, to, dt, v = this.k.CLIMB.speed) {
    if (!this.bent) return; const b = this.bent, C = this.k.CLIMB, d = clamp(clamp(to, 0, C.most * this.s) - b[i], -v * dt, v * dt), j = this.joints[LEGL + i], m = this.s ** 3; b[i] += d;
    j.rawSet.jointConfigureMotor(j.handle, 1, b[i], d / dt, C.stiff * m, C.damp * m); j.rawSet.jointSetMotorMaxForce(j.handle, 1, C.force * m);
  }
  hip(i, o = v()) { return o.set(REST[LEGL + i][0] * this.s, (HIP[1] - BODY_Y) * this.s, 0).applyQuaternion(this.rot[BODY]).add(this.pos[BODY]); }
  feel() {
    if ((this.felt = (this.felt || 0) - 1) <= 0) {
      const lying = !this.up || this.fresh; this.felt = lying ? 3 : 6; const H = []; const ray = this.ray ||= new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
      for (let i = 0; i < (lying ? 5 : 1); i++) { ray.origin.x = this.com.x + (i === 1 ? 0.15 : i === 2 ? -0.15 : 0); ray.origin.y = this.com.y + 0.05; ray.origin.z = this.com.z + (i === 3 ? 0.15 : i === 4 ? -0.15 : 0); const h = this.w.castRay(ray, 2.4, false, undefined, FEEL); H.push(h && h.timeOfImpact > 0.02 ? ray.origin.y - h.timeOfImpact : 0); }
      // On the thing, not beside it: most of the body has to be over it.
      // The open side: which way is there least of anything, a little further out?
      if (lying) { let x = 0, z = 0; ray.origin.y = this.com.y + 0.25; for (let i = 0; i < 8; i++) { const a_ = i * 0.7854, cx = Math.cos(a_), cz = Math.sin(a_); ray.origin.x = this.com.x + cx * 0.55; ray.origin.z = this.com.z + cz * 0.55; const h = this.w.castRay(ray, 2.4, true, undefined, FEEL), k = h ? h.timeOfImpact : 2.4; x += cx * k; z += cz * k; } const l = Math.hypot(x, z); this.open = l > 0.15 ? [x / l, z / l] : null; }
      const m = H.sort((p, q) => p - q)[H.length >> 1] - this.lvl; this.base = m < 0.3 ? 0 : m; this.high = lying && this.com.y - H[H.length - 1] > 1.35 * this.s;
    }
    return this.lvl + (this.up && this.base ? Math.max(0, Math.min(this.base, this.foot(0, a).y - this.lvl, this.foot(1, a).y - this.lvl)) : this.base);
  }

  // c: { yaw, wx, wz (wished ground speed), arms:[{q,k,d,max}|null], legs:[dir|null], look }
  drive(dt, c) {
    if (!Number.isFinite(c.wx + c.wz)) c.wx = c.wz = 0; // a body told to go nowhere sensible would be torn apart by it
    this.level(); if (this.slope) this.limber(true); else if (this.bent && !this.bent[0] && !this.bent[1] && (this.even = (this.even || 0) + dt) > 0.15) { this.even = 0; this.limber(false); } this.stun = Math.max(0, this.stun - dt); const goal = this.stun > 0 ? 0.03 : 1; this.power += clamp(goal - this.power, -dt * 9, dt * 2.5); this.t += dt;
    const P = this.power, up = a.set(0, 1, 0).applyQuaternion(this.rot[BODY]).y, h = (this.pos[BODY].y - this.feel() + (this.bent ? (this.bent[0] + this.bent[1]) / 2 : 0)) / this.s, Y = qa.setFromAxisAngle(UP, c.yaw).clone();
    this.slack = !!c.limp && h > 0.5 && up > 0.2; // gone limp, but not down yet: the legs can still push off
    this.perch = P > 0.5 && !this.up ? (this.perch || 0) + dt : 0; const low = this.fresh ? (!this.base && h < 0.4) || up < -0.3 || this.high : h < 0.62 || up < 0.4;
    // A leg kept on the stick, not just a quick kick: the body stops stepping in to save itself, so it goes down if you
    // let it, and gives up getting up. Someone who is walking at the same time still wants to stay on their feet. With the
    // unseen hand it takes both legs.
    const led = c.legs && (c.legs[0] || c.legs[1]); this.kept = led ? (this.kept || 0) + dt : 0; this.lax = this.kept > LET && Math.hypot(c.wx, c.wz) < 0.3 && (!this.aid || !!(c.legs[0] && c.legs[1]));
    if (this.hop && ((this.hop += dt) > 2 || !this.up && !c.limp || this.hop > 0.15 && this.footing())) this.hop = 0; this.air = Math.max(0, (this.air || 0) - dt); if (this.up && (this.air || c.limp || low || P < 0.3 || this.fresh && this.kept > 0.12 && (!this.aid || this.lax))) { this.up = 0; this.gt = 0; this.ready = 0; this.fresh = 0; }
    else if (!this.up && !this.air && !c.limp && !this.k.CRAWL.always && P > 0.5 && !led && (this.ready > this.k.RISE.hold || this.perch > (this.base ? PERCH.tries : PERCH.lean) || (h > 0.8 && up > 0.75))) {
      // Face whichever way standing straight up from here would leave the chest pointing.
      this.up = 1; this.calm = 0; this.eff.f = this.eff.s = 0; this.go = null; this.fresh = 1; this.good = 0; const n = a.set(0, 1, 0).applyQuaternion(this.rot[BODY]).clone(); a.set(0, 0, -1).applyQuaternion(qb.setFromUnitVectors(n, UP).multiply(this.rot[BODY])); this.yaw = Math.atan2(-a.x, -a.z);
      this.stance = this.foot(0, a).distanceTo(this.com) < this.foot(1, X).distanceTo(this.com) ? 0 : 1; this.t = 0;
    }
    if (this.fresh && this.up) { this.good = up > 0.92 && h > 0.88 ? this.good + dt : 0; if (this.good > 0.35) this.fresh = this.fails = 0; else if ((this.trying = (this.trying || 0) + dt) > PERCH.slump && up < 0.7) { this.up = this.fresh = this.gt = this.ready = 0; this.fails = (this.fails || 0) + 1; } } else this.trying = 0;
    if (this.up) { if (!this.fresh) {
        const w = Math.hypot(c.wx, c.wz), sn = Math.sin(c.yaw), cs = Math.cos(c.yaw), f = -c.wx * sn - c.wz * cs, l = -c.wx * cs + c.wz * sn, to = c.yaw + (w > 0.3 ? clamp(f > -0.2 ? Math.atan2(l, Math.max(f, 0)) : Math.atan2(-l, -f), -this.k.STEP.hip, this.k.STEP.hip) : 0), k = this.aid > 1 && !(this.tug > 0) ? dt * NIMBLE.turn / (1 + NIMBLE.drag * this.cv.length()) : dt * this.k.MOVE.turn / (1 + (this.tug > 0 ? TUGGED.slow : this.k.MOVE.slow) * this.cv.length());
        this.yaw += clamp(wrapAngle(to - this.yaw), -k, k);
      } qa.setFromAxisAngle(UP, this.yaw); Y.copy(qa); }
    if (this.up || c.jaw) {
      // The head looks where it is told, but only as far as the neck goes from wherever the chest points.
      const f = a.set(0, 0, -1).applyQuaternion(this.rot[BODY]), by = Math.hypot(f.x, f.z) > 0.3 ? Math.atan2(-f.x, -f.z) : c.yaw, far = NECK.turn * 0.85, y = by + clamp(wrapAngle(c.yaw + (c.turn || 0) - by), -far, far), k = c.jaw ? 2.4 : 1;
      this.muscle(HEAD, this.rel(qb.setFromAxisAngle(a.set(Math.cos(y), 0, -Math.sin(y)), clamp(c.look || 0, -0.65, 0.65)).multiply(qn.setFromAxisAngle(UP, y))), 26 * P * k, 1.6 * P * k + 0.3, 14 * k);
    }
    else this.muscle(HEAD, qb.identity(), (c.limp ? 5 : 20) * P, 1.6 * P + 0.3, 12); // on the floor the neck just follows the back
    if (this.up) this.stand(dt, c, Y, P); else { for (const i of [0, 1]) this.bend(i, 0, dt); this.rise(dt, c, Y, P); }
    if (this.aid && this.up && !this.lax) this.steady(dt, P, h);
    this.unpin(P);
  }
  // A limb squeezed right through a thin wall or shelf would pin the whole body there. If the line from its joint to its
  // end goes through something solid, it slips back out on the side the body is on, and is solid again once it is clear.
  unpin(P) {
    const look = (this.pinT = (this.pinT || 0) + 1) % 5 === 0; this.pin ||= [0, 0, 0, 0, 0, 0];
    for (let i = 2; i < 6; i++) {
      if (!look && this.pin[i] < 3) continue;
      const leg = i > 3, l = (leg ? LEG : HAND) * this.s, d = a.copy(leg ? DOWN : FRONT).applyQuaternion(this.rot[i]), o = this.pos[i], ray = this.ray ||= new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }), was = this.pin[i] >= 3;
      ray.origin.x = o.x; ray.origin.y = o.y; ray.origin.z = o.z; ray.dir.x = d.x; ray.dir.y = d.y; ray.dir.z = d.z; const h = this.w.castRayAndGetNormal(ray, was ? l + 0.04 * this.s : l - 0.05 * this.s, false, undefined, WALLS); ray.dir.x = ray.dir.z = 0; ray.dir.y = -1;
      if (look) this.pin[i] = h ? this.pin[i] + 1 : 0; const now = this.pin[i] >= 3;
      if (now !== was) for (const k of leg ? [2 * i, 2 * i + 1] : [3 * i - 4, 3 * i - 3, 3 * i - 2]) this.cols[k].setCollisionGroups(now ? THROUGH : k % 2 && leg && this.tuck[i - 4] ? GROUPS.lift : leg ? GROUPS.leg : GROUPS.arm);
      if (now && h) { const n = h.normal, k = d.x * n.x + d.y * n.y + d.z * n.z; e.set(d.x - 2 * k * n.x, d.y - 2 * k * n.y, d.z - 2 * k * n.z).applyQuaternion(qb.copy(this.rot[BODY]).invert()); this.muscle(i, qc.setFromUnitVectors(leg ? DOWN : FRONT, e.normalize()), 300 * P, 18 * P, 120 * P); }
    }
  }
  armsTo(c, P) {
    if (this.fresh && a.set(0, 1, 0).applyQuaternion(this.rot[BODY]).y < 0.75) { for (let i = 0; i < 2; i++) { const b = e.copy(DOWN).applyQuaternion(qb.copy(this.rot[BODY]).invert()); b.x += (i ? 1 : -1) * 0.35; this.muscle(ARML + i, qc.setFromUnitVectors(FRONT, b.normalize()), this.k.RISE.ka * P, this.k.RISE.ka * this.k.RISE.kd * P + 0.4, this.k.RISE.ma * P); } return; }
 for (let i = 0; i < 2; i++) { const t = c.arms?.[i], k = this.up && t && !t.firm && !this.rests ? P * (1 - this.k.BAL.ease * clamp((this.tip || 0) * 5 - 0.5, 0, 1)) : P; if (t) this.muscle(ARML + i, this.rel(t.soft && this.up && this.sway && !this.rests ? qn.setFromUnitVectors(a.copy(FRONT).applyQuaternion(t.q), e.copy(this.sway[i]).applyQuaternion(this.rot[BODY]).lerp(a, 1 - this.k.BAL.sway).normalize()).multiply(t.q) : t.q), t.k * k, t.d * k + 0.4, (t.max || 60) * k); else if (this.sway && this.up) this.muscle(ARML + i, qc.setFromUnitVectors(FRONT, this.sway[i]), 45 * P, 4 * P + 0.4, 28 * P); else this.muscle(ARML + i, qc.identity(), 0, 1.2, 10); } }
  tucked(i, on) { if (on !== this.tuck[i]) { this.tuck[i] = on; if (!(this.pin?.[i + 4] >= 3)) this.feet[i].setCollisionGroups(on ? GROUPS.lift : GROUPS.leg); } }

  // Someone walking one way for a while keeps to a line: nudged or swayed off it, the wish itself bends back a little.
  keepLine(dt, wx, wz) {
    const o = this.aside ||= { x: 0, z: 0 }, w = Math.hypot(wx, wz); o.x = o.z = 0; if (w < 0.5 || this.fresh || this.led) { this.path = null; return; }
    const x = wx / w, z = wz / w, A = this.path; if (!A || A.x * x + A.z * z < 0.99) { this.path = { x, z, px: this.com.x, pz: this.com.z, t: 0 }; return; }
    if ((A.t += dt) < 0.5) { A.px = this.com.x; A.pz = this.com.z; return; }
    let d = (this.com.x - A.px) * -A.z + (this.com.z - A.pz) * A.x; const far = d - clamp(d, -0.5, 0.5); A.px -= A.z * far; A.pz += A.x * far; d -= far;
    const v = clamp(-(d + (this.cv.x * -A.z + this.cv.z * A.x) * this.k.MOVE.lead) * this.k.MOVE.line, -0.5, 0.5); o.x = -A.z * v; o.z = A.x * v;
  }
  // Upright: the planted leg's hip steers the trunk, the free leg goes where the fall can be caught.
  stand(dt, c, Y, P) {
    this.tug = this.hauls || Math.hypot(this.load.x, this.load.z) > TUGGED.pull ? TUGGED.stay : Math.max(0, (this.tug || 0) - dt); this.hauls = false; const tug = this.tug > 0, B_ = tug ? this.k.BAL_T : this.k.BAL;
    const s = this.s, L = LEG * s, V = this.cv, f0 = this.foot(0), f1 = this.foot(1), fwd = X.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).clone(), side = X.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).clone();
    this.pullv.lerp(this.load, 1 - Math.exp(-dt * 12)); const pull = this.pullv.clampLength(0, 250), led = this.led ? B_.give : 0, wx = c.wx + clamp(pull.x * led, -1.8, 1.8), wz = c.wz + clamp(pull.z * led, -1.8, 1.8);
    // Just standing has its own footwork, and arms that hold things up; not while a leg is steered or a hand holds someone or something, nor right after.
    this.keepLine(dt, wx, wz); const go = this.go ||= { x: 0, z: 0 }, idle = Math.hypot(wx, wz) < 0.15, rest = idle && !this.fresh && !(this.busy = c.legs && (c.legs[0] || c.legs[1]) || this.load.lengthSq() > 100 ? 0.6 : Math.max(0, (this.busy || 0) - dt)) && (this.rests || Math.hypot(V.x, V.z) < 0.6), ab = rest ? 0 : B_.ab, ao = rest ? 0 : B_.ao; this.rests = rest; const hurry = 1 + this.k.MOVE.eager * Math.max(0, Math.hypot(wx, wz) - 1.6); let gx = wx * hurry + this.aside.x, gz = wz * hurry + this.aside.z;
    if (!idle || this.fresh) this.home = null; else if (this.home || Math.hypot(V.x, V.z) < 0.35) { this.home ||= this.com.clone(); const hx = this.home.x - this.com.x, hz = this.home.z - this.com.z, l = Math.hypot(hx, hz); if (l > 0.9) this.home = null; else { gx = clamp(hx * this.k.STAND.home, -this.k.STAND.near, this.k.STAND.near); gz = clamp(hz * this.k.STAND.home, -this.k.STAND.near, this.k.STAND.near); } }
    if (this.near < 3 && (this.slope || gz * this.toward > 0)) { const l = Math.hypot(gx, gz), m = ((this.slope ? gz * this.slope.z < 0 : this.lvl > 0) ? this.k.CLIMB.go * (this.aid > 1 ? NIMBLE.down : this.aid ? 1.3 : 1) : this.k.CLIMB.climb * (this.aid > 1 ? NIMBLE.up : 1)) + Math.max(0, this.near - 0.5) * this.k.CLIMB.ease; // it takes the last steps before the stairs, and the stairs, slower
      if (l > m) { gx *= m / l; gz *= m / l; } }
    const ax = gx - go.x, az = gz - go.z, al = Math.hypot(ax, az), acc = ax * V.x + az * V.z < 0 && !this.fresh ? this.k.MOVE.acc : this.aid > 1 && !this.fresh && this.near > 3 ? NIMBLE.acc : this.k.STEP.acc, am = al > acc * dt ? acc * dt / al : 1; go.x += ax * am; go.z += az * am;
    const vf = V.dot(fwd), vs = V.dot(side), wf = go.x * fwd.x + go.z * fwd.z, ws = go.x * side.x + go.z * side.z, want = Math.hypot(wf, ws), xl = Math.hypot(vf - wf, vs - ws), over = !this.fresh && !this.busy && !rest && xl > this.k.MOVE.dead && (gx * V.x + gz * V.z < this.k.MOVE.same * Math.hypot(gx, gz) * Math.hypot(V.x, V.z) || Math.hypot(gx, gz) < 0.5) && (vf - wf) * vf + (vs - ws) * vs > 0.3 * xl * Math.hypot(vf, vs), rush = this.near > 0.2 && V.z * this.toward > 0 && this.near < 3 && !this.fresh && !this.busy && Math.hypot(V.x, V.z) > want + 0.15, brk = this.brk = over || rush ? this.k.MOVE.hold : this.fresh || rest || this.busy ? 0 : Math.max(0, (this.brk || 0) - dt), CL = this.slope ? this.k.CLIMB : null, gz_ = clamp(go.z, -1, 1), gw = CL ? this.slope.z * gz_ : 0, gs_ = Math.sign(gz_), slopes = (u, d) => CL ? gs_ * (CL[u] * Math.max(gw, 0) - CL[d] * Math.max(-gw, 0)) : 0, fz = slopes('fu', 'fd'), lz_ = slopes('lu', 'ld'), pz = slopes('pu', 'pd'), /* along the stairs, not along the chest */ K = this.fresh ? this.k.RECOVER : rest ? this.k.STAND : tug ? brk ? this.k.BRAKE_T : this.k.TUNE_T : brk ? this.k.BRAKE : CL ? CL.K : this.k.TUNE, far = brk ? this.k.MOVE.far : 0.42, w0 = Math.sqrt(9.8 / (0.95 * s));
    // Which way the arms reach and the load on them, along and across where the body faces. A load moves the balance
    // point: a pull by how high the hands are, a weight by how far out they are.
    const A_ = c_.set(0, 0, 0); for (let i = 2; i < 4; i++) A_.add(a.copy(FRONT).applyQuaternion(this.rot[i])); const af = A_.dot(fwd), as = A_.dot(side), pf = pull.x * fwd.x + pull.z * fwd.z, ps = pull.x * side.x + pull.z * side.z, lo = B_.lo, dn = Math.max(0, -pull.y) * 0.26 * B_.lw, lx = clamp((pull.x * lo + A_.x * dn) / 505, -0.35, 0.35), lz = clamp((pull.z * lo + A_.z * dn) / 505, -0.35, 0.35);
    // Where the fall is heading, compared with the middle of the feet.
    // On a slope a foot touches with its uphill rim, not its middle: that is where it carries.
    const hill = CL ? Math.sign(this.slope.z) : 0, rim = CL ? hill * Math.min(1, Math.abs(this.slope.z) * 10) * (CL.edge + CL.more * Math.min(1, Math.abs(go.z))) * s : 0, mx = (f0.x + f1.x) / 2 - this.com.x - V.x / w0, mz = (f0.z + f1.z) / 2 + rim - this.com.z - V.z / w0, ox_ = lx * fwd.x + lz * fwd.z, os_ = lx * side.x + lz * side.z, ef = ox_ - (mx * fwd.x + mz * fwd.z), es = os_ - (mx * side.x + mz * side.z), split = Math.abs((f0.x - f1.x) * fwd.x + (f0.z - f1.z) * fwd.z), wide = (f1.x - f0.x) * side.x + (f1.z - f0.z) * side.z;
    // A steered leg goes where you want until the body is really tipping. Then it catches the fall and lifts again.
    const steer = !this.fresh && c.legs && (c.legs[0] || c.legs[1]), one = steer && !(c.legs[0] && c.legs[1]) ? B_.one : 0, so = c.legs?.[0] ? 1 : 0, sx_ = (so ? f1.x - f0.x : f0.x - f1.x) / 2 * one, sz_ = (so ? f1.z - f0.z : f0.z - f1.z) / 2 * one, tip = this.tip = Math.hypot(ef - sx_ * fwd.x - sz_ * fwd.z, es - sx_ * side.x - sz_ * side.z); this.brace = steer ? Math.max(0, this.brace - dt) : 0; this.out = steer && !this.brace ? (this.out || 0) + dt : 0; const sure = this.aid > 1 ? NIMBLE.sure : 0; if (steer && (this.brace ? tip > B_.back + sure : tip > sure + (this.out > B_.tire ? B_.tired : B_.brace))) this.brace = Math.max(this.brace, this.brace ? 0.03 : B_.hold); if (this.lax) this.brace = 0;
    const free = steer && !this.brace, C = this.k.CALM, was = this.calm, ok = !this.fresh && idle && Math.abs(ef) < (was ? C.out : C.in) * s + split / 2 && Math.abs(es) < (was ? C.wide : C.side) * s + (wide - 0.2 * s) / 2 && split < C.split * s && Math.abs(wide / s - 0.2) < C.near && (was || Math.abs(f0.y - f1.y) < 0.05) && !this.slope;
    this.calm = ok && !free ? 1 : 0; this.walk += clamp((this.calm ? 0 : 1) - this.walk, -dt * 6, dt * 6);
    // The trunk leans away from a leg that is held out.
    const lg = free ? c.legs[0] || c.legs[1] : null, gf = lg ? lg.dot(fwd) : 0, gs = lg ? lg.dot(side) : 0;
    const tl = clamp(wf * K.lean + (wf - vf) * K.lerr - af * ab - pf * B_.ll - gf * B_.lb + lz_ * fwd.z, -0.4, CL ? 0.7 : 0.45), ts = clamp(ws * K.lean + (ws - vs) * K.lerr - as * ab - ps * B_.ll - gs * B_.lb + lz_ * side.z, -0.32, 0.32), trunk = X.copy(UP).addScaledVector(fwd, tl).addScaledVector(side, ts).normalize(); if (this.aid) { (this.aim ||= v()).copy(trunk); (this.lean ||= v()).set(ef * fwd.x + es * side.x, 0, ef * fwd.z + es * side.z); }
    const TW = q().setFromUnitVectors(UP, trunk).multiply(Y), TI = TW.clone().invert();
    if (this.calm) {
      const lx_ = f1.x - f0.x, lz_ = f1.z - f0.z, l_ = Math.hypot(lx_, lz_) || 1, nx = -lz_ / l_, nz = lx_ / l_, av = this.bodies[BODY].angvel(), tr = a.set(0, 1, 0).applyQuaternion(this.rot[BODY]);
      const off_ = lx * nx + lz * nz - ((f0.x + f1.x) / 2 - this.com.x) * nx - ((f0.z + f1.z) / 2 - this.com.z) * nz; this.sums = was ? clamp((this.sums || 0) + off_ * dt, -0.1, 0.1) : 0;
      const vn = V.x * nx + V.z * nz, xi = off_ + vn / w0, fold = clamp(C.hip * (xi - clamp(xi, -C.edge, C.edge)) + C.com * off_ + C.vel * vn + C.tilt * (tr.x * nx + tr.z * nz) + C.rate * (av.x * nz - av.z * nx) + C.sum * this.sums, -C.far, C.far), cf = fold * (nx * fwd.x + nz * fwd.z), cs = fold * (nx * side.x + nz * side.z), ap = ((f1.x - f0.x) * fwd.x + (f1.z - f0.z) * fwd.z) / 2, Yi = Y.clone().invert();
      for (let i = 0; i < 2; i++) { const n = i ? 1 : -1; this.tucked(i, false); e.copy(DOWN).addScaledVector(side, n * (wide / 2 - HIP[0] * s) / L + cs).addScaledVector(fwd, n * ap / L + cf).normalize(); qb.setFromUnitVectors(DOWN, e).multiply(Y); this.muscle(LEGL + i, qc.copy(Yi).multiply(qb), C.k * P, C.d * P, C.max * P); }
      this.t = 0; this.sway = null; this.armsTo(c, P); return;
    }
    // Effort builds while the body is slower than intended, whatever the reason.
    // It is remembered as a direction in the world, so turning does not swing it round.
    const I = this.eff; { const da = wrapAngle(this.yaw - (I.yaw ?? this.yaw)), cc = Math.cos(da), ss = Math.sin(da), f = I.f, l = I.s; I.f = f * cc - l * ss; I.s = l * cc + f * ss; I.yaw = this.yaw; }
    I.f = want > 0.15 ? clamp(I.f + (wf - vf) * dt, -1.2, 1.2) : I.f * 0.95; I.s = want > 0.15 ? clamp(I.s + (ws - vs) * dt, -1.2, 1.2) : I.s * 0.95;
    const Q = this.fresh ? this.k.REPLAN : rest ? this.k.STAY : tug ? brk ? this.k.SWERVE_T : this.k.PLAN_T : brk ? this.k.SWERVE : this.k.PLAN, off = Math.hypot(ef, es), T_ = (steer ? B_.fast : 1) * (K.T - K.Tv * want) * clamp(1 - Q.hurry * Math.max(0, off - 0.15), 0.55, 1), hs = 0.5 * T_, k = clamp(this.t / T_, 0, 1), feet = [f0, f1], ground = this.base ? Math.max(0, Math.min(this.base, f0.y - this.lvl, f1.y - this.lvl)) : 0, up_ = o => o.y - this.under(o) - ground;
    // Each leg works out where it would have to land, measured from its own hip: under the fall, clear of the other
    // foot. A spot out of reach, a crossed leg, or having to lift the leg that carries the weight all count against it.
    const hips = this.slope ? [this.hip(0), this.hip(1)] : [this.pos[4], this.pos[5]], ox = (this.com.x - (hips[0].x + hips[1].x) / 2) * K.co, oz = (this.com.z - (hips[0].z + hips[1].z) / 2) * K.co, bx = ox * fwd.x + oz * fwd.z + vf * hs * (1 + K.fv) + K.fe * (vf - wf) - K.fd * wf - K.ki * I.f + af * ao + ox_ - rim * fwd.z + fz * fwd.z, bs = ox * side.x + oz * side.z + vs * hs * (1 + K.lv) + K.le * (vs - ws) - K.ld * ws - K.kl * I.s + as * ao + os_ - rim * side.z + fz * side.z;
    const spot = i => {
      const sn = i ? 1 : -1, o = feet[1 - i], me = feet[i], h = hips[i], of = (o.x - h.x) * fwd.x + (o.z - h.z) * fwd.z, os = (o.x - h.x) * side.x + (o.z - h.z) * side.z; let f = bx, l = bs + sn * K.lat;
      const gap = Q.gap * s * clamp(1.6 - Math.abs(f - of) / 0.2, 0, 1), short = Math.max(0, gap - sn * (l - os)); l += sn * short;
      const len = Math.hypot(f, l), dx = o.x - me.x, dz = o.z - me.z, on = clamp(((this.com.x + V.x * 0.1 - me.x) * dx + (this.com.z + V.z * 0.1 - me.z) * dz) / (dx * dx + dz * dz + 0.01), 0, 1), air = up_(o) > 0.07 * s ? 1 : 0;
      return { f, l, cost: Q.reach * Math.max(0, len - 0.38) + Q.cross * short + Q.load * (1 - on) + air };
    };
    // The step ends when its time is up and the foot is down, sooner if the other leg is far better placed.
    let W = 1 - this.stance, at = spot(W); const other = spot(1 - W), down = up_(feet[W]) < 0.045 * s || this.t > T_ + Q.wait;
    if ((this.t > T_ && down) || (this.t > T_ * 0.6 && Math.abs(ef) > 0.4)) { if (free ? !c.legs[W] || c.legs[1 - W] : other.cost < at.cost + Q.keep) { this.stance = W; W = 1 - W; at = other; } this.t = 0; }
    else if (!free && k > Q.cut && other.cost + Q.late < at.cost) { this.stance = W; W = 1 - W; at = other; this.t = 0; }
    if (this.aid > 1 && free && !c.legs[W] && c.legs[1 - W] && idle) { this.stance = W; W = 1 - W; at = spot(W); this.t = 0; }
    const S = this.stance;
    // Arms swing against the legs, and are thrown round when tipping so the trunk is turned the other way.
    const un = qn.copy(this.rot[BODY]).invert(); this.sway ||= [v(), v()]; for (let i = 0; i < 2; i++) { const lg = a.copy(DOWN).applyQuaternion(this.rot[LEGR - i]), sw = (lg.x * fwd.x + lg.z * fwd.z) * Q.swing, m = clamp(off - 0.08, 0, 0.8) / (off + 1e-4) * Q.fling; this.sway[i].copy(DOWN).addScaledVector(fwd, sw - ef * m).addScaledVector(side, (i ? 0.16 : -0.16) - es * m).normalize().applyQuaternion(un); }
    if (free && c.legs[W]) { this.tucked(W, false); { const m = this.aid > 1 ? NIMBLE.leg : 1; this.legTo(W, c.legs[W], Y, B_.lk * m * P, B_.lk * 0.062 * m * P, 200 * m * P); } this.t = Math.min(this.t, T_ * 0.5); if (c.legs[S]) this.t = T_ + 1; }
    else {
      const g = Math.min(1, this.t / T_ * 1.7);
      e.copy(DOWN).multiplyScalar(CL ? L - (this.bent?.[W] || 0) : L).addScaledVector(fwd, clamp(at.f, -far, far) * g).addScaledVector(side, clamp(at.l, 0.02 - far, far - 0.02)).normalize();
      this.tucked(W, this.t / T_ < K.tuck); this.legTo(W, e, Y, K.sp * P, K.sp * K.sd * P, K.max * P);
    }
    // On stairs: each leg as long as it takes to have the body the same height above the slope as on the flat, only a little lower.
    if (CL) { const r = this.slope.r, low = CL.low * s * Math.min(1, Math.abs(this.slope.z) * 5), at_ = glide(r, this.com.z), h = hips[W], t = clamp(this.t / T_, 0, 1), to = a.set(h.x + fwd.x * at.f + side.x * at.l, 0, h.z + fwd.z * at.f + side.z * at.l), y = this.under(to); this.bend(S, low + this.under(feet[S]) - at_, dt, CL.push); this.bend(W, low + y - at_ + CL.lift * Math.sin(Math.PI * t), dt); } else for (const i of [0, 1]) this.bend(i, 0, dt, i === S ? this.k.CLIMB.push : undefined);
    // Planted leg: no target of its own. It turns the trunk upright and shoves the ground back.
    this.tucked(S, false); const axis = X.copy(side).multiplyScalar(K.push * wf + pz * fwd.z + K.kp2 * I.f - (brk ? this.k.MOVE.shove * (vf - wf) : 0)).addScaledVector(fwd, -K.pl * ws - pz * side.z - K.kp2 * I.s + (brk ? this.k.MOVE.shove * (vs - ws) : 0)), pl = axis.length(); qb.copy(this.rot[LEGL + S]); if (pl > 1e-4) qb.premultiply(qc.setFromAxisAngle(axis.divideScalar(pl), clamp(-pl, -0.6, 0.6)));
    // Keep the leg's own twist following where the body faces.
    this.muscle(LEGL + S, qc.copy(TI).multiply(qb), K.kp * P, K.kp * K.kd * P, K.max * P);
    this.armsTo(c, P);
  }
  // Moves a limb's target there gradually, starting from wherever the limb is, so nothing is yanked.
  ease(i, to, step, kp, kd, max) { const g = this.cmd[i]; if (this.gt < 0.03) g.copy(this.rot[BODY]).invert().multiply(this.rot[i]); g.rotateTowards(to, step); this.muscle(i, g, kp, kd, max); }
  // On the floor: hands and feet press down until the trunk is off the ground, then the hips swing it up
  // over the feet. If that topples, the body flops, shifts its limbs a little and has another go.
  rise(dt, c, Y, P) {
    // Somebody who went limp on purpose (c.limp) lies as they fall, and only moves what is steered.
    // A leg on the stick means staying down: that leg goes where it is steered, the other rests, and the arms do as they are
    // told. Letting go of the stick is what starts getting up.
    if (this.air > 0 || c.limp || c.legs && (c.legs[0] || c.legs[1])) {
      this.gt = this.ready = this.perch = this.lain = 0; const un = qa.copy(this.rot[BODY]).invert().clone();
      for (let i = 0; i < 2; i++) { this.tucked(i, false); const l = c.legs?.[i]; if (l) { qb.setFromUnitVectors(DOWN, l).multiply(Y); this.muscle(LEGL + i, qc.copy(un).multiply(qb), 90 * P, 9 * P, 60 * P); } else this.muscle(LEGL + i, qc.identity(), 0, SETTLE.kd, 30); }
      this.armsTo(c, P); return;
    }
    if (!this.base !== !this.onto) { this.onto = this.base; this.fails = 0; } const K = this.k.RISE, C = this.k.CRAWL, r = this.rot[BODY], U_ = X.set(0, 1, 0).applyQuaternion(r).clone(); if (P < 0.5) this.gt = 0; this.gt += dt;
    // Tumbling, or clinging high up with nothing underneath: go loose until the world stops spinning, then start again.
    const w = this.bodies[BODY].angvel(); if (Math.hypot(w.x, w.y, w.z) > SETTLE.spin && (this.loose || 0) < 1 || this.high) this.rest = SETTLE.time; this.loose = this.rest > 0 ? (this.loose || 0) + dt : Math.max(0, (this.loose || 0) - dt * 0.5);
    if (this.rest > 0) { this.rest -= dt; this.gt = 0; this.ready = 0; for (let i = 2; i < 6; i++) { if (i > 3) this.tucked(i - 4, false); this.muscle(i, qc.identity(), 0, SETTLE.kd, 30); } return; }
    if (this.gt > (this.fails ? PERCH.again : 2.2)) { this.gt = 0; this.fails = (this.fails || 0) + 1; this.jit = [rand(-1, 1), rand(-1, 1)]; }
    const tough = Math.min(3, Math.max(0, (this.fails || 0) - 1)), more = tough * PERCH.vary, F = 1 + tough * PERCH.force;
    const j = this.jit || [0, 0], flat = Math.hypot(U_.x, U_.z);
    // Level heading from hips to shoulders, and the way across it.
    const hx = flat > 0.05 ? U_.x / flat : -Math.sin(c.yaw), hz = flat > 0.05 ? U_.z / flat : -Math.cos(c.yaw), sx = -hz, sz = hx, acr = X.set(1, 0, 0).applyQuaternion(r).clone(), sg = acr.x * sx + acr.z * sz < 0 ? -1 : 1;
    // On stairs "down" is square to the slope it lies on, for the limbs that push and for how level the trunk is.
    const TI = q().copy(r).invert(), sl = this.slope?.z || 0, uy = sl ? (U_.y - U_.z * sl) / Math.hypot(1, sl) : U_.y; if (sl) TI.multiply(qb.setFromUnitVectors(UP, a.set(0, 1, -sl).normalize()));
    const level = (this.base || this.pos[BODY].y - this.lvl > K.h * this.s) && Math.abs(uy) < K.u && this.cv.length() < 0.9; this.ready = level ? (this.ready || 0) + dt : 0;
    // No room to get up here: the limbs reach out over the open side, their weight rolls the body off, and it gets up from
    // the floor. A trunk is round, and rolls far easier than it slides.
    this.lain = this.base ? (this.lain || 0) + dt : 0;
    if (this.base && this.open && this.lain > PERCH.roll && flat > 0.5) {
      const [ox, oz] = this.open, d = ox * hx + oz * hz, k = 1 - PERCH.across; let x = ox - hx * d * k, z = oz - hz * d * k; const l = Math.hypot(x, z) + 1e-4; x /= l; z /= l; if (this.lain > PERCH.roll + PERCH.over) this.lain = 0;
      this.ready = this.perch = 0; const o = e.set(x, PERCH.rise, z).normalize().applyQuaternion(TI).clone(); for (let i = 0; i < 2; i++) { this.tucked(i, false); this.ease(LEGL + i, qc.setFromUnitVectors(DOWN, o), PERCH.quick * dt, 800, 45, 280); this.ease(ARML + i, qc.setFromUnitVectors(FRONT, o), PERCH.quick * dt, 340, 18, 160); }
      return;
    }
    if (C.always) {
      const go = Math.hypot(c.wx, c.wz), back = a.set(0, 0, -1).applyQuaternion(r).y > 0.1; if (P > 0.5 && (go > 0.1 || back)) { this.crawl(dt, go > 0.1 ? c.wx / go : hx, go > 0.1 ? c.wz / go : hz, hx, hz, TI, P); return; }
      for (let i = 0; i < 2; i++) { this.tucked(i, false); this.muscle(LEGL + i, qc.identity(), 0, SETTLE.kd, 30); } this.armsTo(c, P); return;
    }
    for (let i = 0; i < 2; i++) {
      const n = (i ? 1 : -1) * sg, la = K.b1 + j[0] * (0.12 + more), aa = K.a1 + j[1] * (0.15 + more); this.tucked(i, false);
      const dir = (ang, sp, o) => o.set(hx * Math.sin(ang) + sx * n * sp, -Math.cos(ang), hz * Math.sin(ang) + sz * n * sp).normalize().applyQuaternion(TI);
      this.ease(LEGL + i, qc.setFromUnitVectors(DOWN, dir(la, K.ls, e)), K.ra * dt, K.kl * P * F, K.kl * K.kd * P * F + 0.4, K.ml * P * F);
      this.ease(ARML + i, qc.setFromUnitVectors(FRONT, dir(aa, K.as, e)), K.ra * dt, K.ka * P * F, K.ka * K.kd * P * F + 0.4, K.ma * P * F);
    }
  }

  // Towards (gx, gz) on the belly. An arm swings out ahead just off the ground, comes down and is drawn back; the legs shove
  // the same way in turn. Only the grip of hands and feet on the floor moves the body.
  crawl(dt, gx, gz, hx, hz, TI, P) {
    const C = this.k.CRAWL, up_ = a.set(0, 0, -1).applyQuaternion(this.rot[BODY]).y; this.ready = this.perch = this.gt = 0; this.beat = (this.beat || 0) + dt * C.rate;
    // On its back it first throws all limbs over to one side.
    if (up_ > (this.over ? -0.45 : 0.1)) {
      if (!this.over) { const l = a.set(1, 0, 0).applyQuaternion(this.rot[BODY]); this.over = (l.x * -hz + l.z * hx) * (l.y < 0 ? 1 : -1) > 0 ? 1 : -1; }
      const o = this.over; for (let i = 0; i < 2; i++) { // the far arm and leg are thrown across, the near ones get out of the way and hook the floor
        const n = i ? 1 : -1, out = this.rot[BODY], m = a.set(n, 0, 0).applyQuaternion(out), near = (m.x * -hz + m.z * hx) * o > 0, k = near ? C.near : 1, y = near ? C.hook : C.roll; this.tucked(i, false);
        this.muscle(ARML + i, qc.setFromUnitVectors(FRONT, e.set(-hz * o * k + hx * C.over, y, hx * o * k + hz * C.over).normalize().applyQuaternion(TI)), C.ra * P, C.ra * 0.07 * P, C.rm * P);
        this.muscle(LEGL + i, qc.setFromUnitVectors(DOWN, e.set(-hz * o * k - hx * C.under, y, hx * o * k - hz * C.under).normalize().applyQuaternion(TI)), C.rk * P, C.rk * 0.06 * P, C.rl * P);
      } this.gt = 1; return;
    }
    this.over = 0; if (C.always) this.shove(dt, gx, gz, P);
    for (let i = 0; i < 2; i++) {
      const n = i ? 1 : -1, w = this.beat + i * Math.PI * C.turns, f = Math.cos(w), up = Math.sin(w) < 0, v_ = this.beat + (i * C.turns + C.lag) * Math.PI; // reaching, or pulling
      const A = C.fore + C.amp * f, y = up ? C.lift : -C.press; this.tucked(i, false);
      this.muscle(ARML + i, qc.setFromUnitVectors(FRONT, e.set(gx * Math.sin(A) - gz * n * C.wide, y - Math.max(0, Math.cos(A)) * (up ? 0 : C.down), gz * Math.sin(A) + gx * n * C.wide).normalize().applyQuaternion(TI)), C.ka * P, C.ka * 0.07 * P, C.ma * P);
      const B = C.spread - C.leg * Math.cos(v_); this.muscle(LEGL + i, qc.setFromUnitVectors(DOWN, e.set(-hx - hz * n * B, Math.sin(v_) > 0 ? -C.push : 0.05, -hz + hx * n * B).normalize().applyQuaternion(TI)), C.kl * P, C.kl * 0.06 * P, C.ml * P);
    }
  }
  // An unseen hand for those who only crawl: along with them when they are slow, and up over a kerb or the next step when
  // they are held up.
  shove(dt, gx, gz, P) {
    const V = this.cv, v = V.x * gx + V.z * gz, S = SHOVE, m = dt * this.mass * P, up = this.slope ? gz * this.slope.z : 0; this.held = v < S.slow ? Math.min(1, (this.held || 0) + dt) : Math.max(0, (this.held || 0) - dt * 2);
    const e = clamp((S.pace - v) * S.haste, 0, S.urge + Math.max(0, up) * S.climb), y = Math.max(0, up) * S.climb + (this.held > S.wait && V.y < S.rise && this.pos[BODY].y - this.lvl < S.top ? S.lift : 0), d = this.nudge ||= { x: 0, y: 0, z: 0 }; d.x = gx * e * m; d.y = y * m; d.z = gz * e * m;
    this.bodies[BODY].applyImpulse(d, true);
  }
  steady(dt, g, h) {
    const B = this.bodies[BODY], s = this.s, w = B.angvel(), u = a.set(0, 1, 0).applyQuaternion(this.rot[BODY]), t = this.aim, o = this.lean, V = this.cv;
    let x = (u.y * t.z - u.z * t.y) * AID.k - w.x * AID.d, z = (u.x * t.y - u.y * t.x) * AID.k - w.z * AID.d, k = Math.min(1, AID.max / (Math.hypot(x, z) || 1)) * g * dt * s ** 5;
    B.applyTorqueImpulse({ x: x * k, y: 0, z: z * k }, true);
    if (this.hop) return;
    const N = this.aid > 1 && !this.fresh && !(this.tug > 0) ? NIMBLE : null; o.addScaledVector(this.go, -(N || AID).lead); const far = Math.hypot(o.x, o.z), n = Math.max(0, far - AID.free * s) / (far || 1), on = Math.min(1, n * 4), sink = AID.sag - h;
    x = -o.x * n * AID.hold - (V.x - this.go.x) * AID.slow * on; z = -o.z * n * AID.hold - (V.z - this.go.z) * AID.slow * on; g *= dt * this.mass; k = Math.min(1, AID.push / (Math.hypot(x, z) || 1)) * g; x *= k; z *= k;
    if (N) { // speed and direction both, and facing the right way
      let ex = (this.go.x * N.pace - V.x) * N.haste, ez = (this.go.z * N.pace - V.z) * N.haste; if (this.calm || this.busy && Math.hypot(this.go.x, this.go.z) < 0.15) ex = ez = 0; const q_ = Math.min(1, N.urge / (Math.hypot(ex, ez) || 1)) * g; x += ex * q_; z += ez * q_;
      const f = a.set(0, 0, -1).applyQuaternion(this.rot[BODY]), off = wrapAngle(this.yaw - Math.atan2(-f.x, -f.z)); if (Math.hypot(f.x, f.z) > 0.5 && !this.calm) B.applyTorqueImpulse({ x: 0, y: clamp(off * N.yk - w.y * N.yd, -N.ym, N.ym) * g / this.mass * s ** 5, z: 0 }, true);
      B.applyImpulse({ x, y: sink > 0 ? clamp(sink * AID.lift - V.y * AID.damp, 0, AID.bear) * g : 0, z }, true); return;
    }
    const v = Math.hypot(this.go.x, this.go.z), gx = this.go.x / (v || 1), gz = this.go.z / (v || 1), e = this.fresh || v < 0.3 ? 0 : clamp((v * AID.pace - V.x * gx - V.z * gz) * AID.haste, 0, AID.urge) * g;
    B.applyImpulse({ x: x + gx * e, y: sink > 0 ? clamp(sink * AID.lift - V.y * AID.damp, 0, AID.bear) * g : 0, z: z + gz * e }, true);
  }
  // What a hand carries weighs on the arm: its m kilos sit where the thing is, so it takes more to get going and to stop.
  // o: what is held (see DEF), or null; z: how far down the arm the palm is.
  weigh(i, o, z, m) {
    if ((this.bag ||= [null, null])[i] === o) return; this.bag[i] = o; const h = o ? o.half : [0, 0, 0], g = o ? o.grip : [0, 0, 0], n = k => m / 3 * (h[(k + 1) % 3] ** 2 + h[(k + 2) % 3] ** 2);
    this.bodies[ARML + i].setAdditionalMassProperties(m, { x: -g[0], y: -g[1], z: z - g[2] }, { x: n(0), y: n(1), z: n(2) }, { x: 0, y: 0, z: 0, w: 1 }, true);
  }
  // Is a foot on something?
  footing() { const ray = this.ray ||= new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }); return [0, 1].some(i => { const f = this.foot(i, a); ray.origin.x = f.x; ray.origin.y = f.y + 0.12; ray.origin.z = f.z; return !!this.w.castRay(ray, 0.2, true, undefined, FEEL); }); }
  // A jump on the spot or while walking: one push of the legs against whatever the feet are on, upwards at v (m/s). Up in the
  // air nothing pushes it along or holds it up any more, until a foot is down again.
  spring(v) { if (!this.up && !this.slack || this.fresh || this.hop || this.power < 0.7 || !this.footing()) return false; this.nap(false); const y = Math.max(0, v - Math.max(0, this.cv.y)); for (const o of this.bodies) o.applyImpulse({ x: 0, y: y * o.mass(), z: 0 }, true); this.hop = 1e-3; return true; }
  // Jumps: the legs push the whole body off the ground at once, by so much (m/s). Until air has run out it does not try to
  // stand or get up, so it flies, tumbles and lands as it happens to; only the arms and the neck still do something.
  jump(x, y, z, air) { this.nap(false); for (const o of this.bodies) { const m = o.mass(); o.applyImpulse({ x: x * m, y: y * m, z: z * m }, true); } this.air = air; }
  hit(part, imp, point) { this.nap(false); if (this.parked) this.park(false); const o = this.bodies[part]; if (point) o.applyImpulseAtPoint({ x: imp[0], y: imp[1], z: imp[2] }, point, true); else o.applyImpulse({ x: imp[0], y: imp[1], z: imp[2] }, true); }
  setKin(k) { this.nap(false); if (this.kin === k) return; this.kin = k; for (const o of this.bodies) o.setBodyType(k ? R.RigidBodyType.KinematicPositionBased : R.RigidBodyType.Dynamic, true); }
  limp() { this.nap(false); this.setKin(false); this.cols.forEach(k => k.setCollisionGroups(GROUPS.limp)); for (const j of this.joints) if (j) motor(j, 0, 0, 0); for (const o of this.bodies) o.setAngularDamping(2.5); }
  // Someone dead who has come to rest is parked: still solid, but nothing to work out until something comes near.
  park(on) { if (!!this.parked === on) return; this.parked = on; for (const o of this.bodies) o.setBodyType(on ? R.RigidBodyType.Fixed : R.RigidBodyType.Dynamic, true); this.read(); this.save(); }
  teleport(x, z) { this.nap(false); const dx = x - this.pos[BODY].x, dz = z - this.pos[BODY].z; for (const o of this.bodies) { const t = o.translation(); o.setTranslation({ x: t.x + dx, y: t.y, z: t.z + dz }, true); o.setLinvel({ x: 0, y: 0, z: 0 }, true); } this.read(); this.save(); }
  // Takes note of something held in n hands that slides along the ground: f is the grip's force, drag the friction it
  // costs. Someone who walks off with a thing leans against that friction the way they mean to go. The grip alone
  // misleads: a crate hugged against the shins pulls on the arms just as hard as it is pushed by the legs.
  bear(f, c, drag, n, still = 1) {
    this.hauls = still === 1;
    const l = Math.hypot(c.wx, c.wz), k = Math.min(1, l / 0.5) / (l || 1), r = (1 - k * l) * still; drag /= n;
    this.load.y += f.y; this.load.x += f.x * r - c.wx * k * drag; this.load.z += f.z * r - c.wz * k * drag;
  }
  // Out of the simulation for a while, exactly as it stands.
  nap(on) { if (!!this.off === on || !this.bodies.length) return; this.off = on; for (const o of this.bodies) o.setEnabled(!on); }
  dispose() { for (const k of this.cols) { own.delete(k.handle); trunkOf.delete(k.handle); } for (const o of this.bodies) this.w.removeRigidBody(o); this.bodies = []; }
}
export { R };
