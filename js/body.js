// How a character looks. The head, trunk, arms and legs are one seamless clay skin (meshed once from a soft
// blend of tubes), head included, that bends with the ragdoll. Only the hands are separate spheres.
// Clothes and wounds live in the "bind pose", a paper-doll view of the body, so nothing slides about.
import { T, U, LIT } from './gfx.js';
import { rng, clamp, lerp } from './util.js';
import { headgear, GREEN } from './hair.js';
import { REST, SH, HIP, LEG, HAND, HAND_R, HEAD_R, HEAD_Y, BODY_Y } from './doll.js';

// HOLE (a shot) and BITE really take flesh away, never bone, and what is underneath shows. The rest is painted on.
export const MK = { HOLE: 0, BITE: 1, SLASH: 3, BRUISE: 4, BLOOD: 5, CLAW: 7 };
export const MAXM = 28, HAND_Z = -HAND;
// Hit shapes per part, as capsules: from, to, radius.
const TUBES = [[[[0, 0, 0], [0, 0, 0], HEAD_R], [[0, -0.2, 0], [0, -0.1, 0], 0.075]], [[[0, -0.19, 0], [0, 0.17, 0], 0.15], [[-0.12, 0.22, 0], [0.12, 0.22, 0], 0.085]], ...[0, 1].map(() => [[[0, 0, -0.02], [0, 0, -0.38], 0.074], [[0, 0, -HAND], [0, 0, -HAND], HAND_R]]), ...[0, 1].map(() => [[[0, -0.03, 0], [0, -LEG + 0.09, 0], 0.088]])];

// Where the bones are, for bullets: the same ones build() draws further down, measured on their part.
const BONES = [[[[0, -0.008, 0], [0, -0.008, 0], 0.116]], [[[0, -0.3, 0.05], [0, 0.27, 0.05], 0.026], [[0, 0.27, 0.04], [0, 0.44, 0.008], 0.026],
  ...[-1, 1].flatMap(s => [...[0, 1, 2, 3].flatMap(i => [[[0, 0.17 - i * 0.075, 0.05], [s * 0.115, 0.15 - i * 0.075, 0], 0.013], [[s * 0.115, 0.15 - i * 0.075, 0], [0, 0.13 - i * 0.075, -0.085], 0.013]]),
    [[s * 0.01, 0.242, -0.052], [s * 0.172, 0.252, -0.02], 0.012], [[s * 0.085, 0.2, 0.066], [s * 0.062, 0.12, 0.078], 0.03], [[s * 0.04, -0.2, 0.055], [s * 0.095, -0.19, 0.01], 0.035], [[s * 0.1, -0.245, -0.005], [0, -0.285, -0.068], 0.014]])],
  ...[0, 1].map(() => [[[0, 0, 0.02], [0, 0, -0.4], 0.02], [[0, 0, -HAND], [0, 0, -HAND], 0.03]]), ...[0, 1].map(() => [[[0, 0.03, 0], [0, -LEG + 0.05, 0], 0.026]])];

// ---- bind pose: arms out to the sides, legs slightly apart
const AA = 0.72, LA = 0.07, V = (x, y, z) => new T.Vector3(x, y, z);
const BIND = REST.map((r, i) => {
  const m = new T.Matrix4(), s = i % 2 ? 1 : -1;
  if (i === 2 || i === 3) { const z = V(-s * Math.sin(AA), Math.cos(AA), 0), y = V(0, 0, -1); m.makeBasis(y.clone().cross(z), y, z); }
  if (i > 3) m.makeRotationZ(s * LA);
  return m.setPosition(r[0], r[1], r[2]);
}), IBIND = BIND.map(m => m.clone().invert());
const PW = 0.68, PY = 1.74; // half width and height of the painted view, metres
const CW = 512, CH = Math.round(CW * PY / (PW * 2)), PX = CW / (PW * 2);

const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const cone = (p, a, b, r1, r2, sz = 1) => { const bx = b[0] - a[0], by = b[1] - a[1], x = p[0] - a[0], y = p[1] - a[1], z = p[2] * sz, h = clamp((x * bx + y * by) / (bx * bx + by * by), 0, 1); return Math.hypot(x - bx * h, y - by * h, z) - (r1 + (r2 - r1) * h); };
const limbs = s => ({ arm: [[s * SH[0], SH[1]], [s * (SH[0] + Math.sin(AA) * 0.375), SH[1] - Math.cos(AA) * 0.375]], leg: [[s * HIP[0], HIP[1]], [s * (HIP[0] + Math.sin(LA) * (LEG - 0.085)), HIP[1] - Math.cos(LA) * (LEG - 0.085)]] });
// The head: a rounded block with full cheeks, on a neck half as wide.
const pill = (p, y, a, b, c) => { const e = 2.5, l = ((Math.abs(p[0]) / a) ** e + (Math.abs(p[1] - y) / b) ** e + (Math.abs(p[2]) / c) ** e) ** (1 / e); return (l - 1) * a; };
function shape(p) {
  let d = cone(p, [0, 0.74], [0, 1.1], 0.158, 0.17, 1.22); d = smin(d, cone(p, [-0.13, 1.2], [0.13, 1.2], 0.088, 0.088, 1.02), 0.12); d = smin(d, cone(p, [0, 1.2], [0, 1.4], 0.073, 0.06), 0.085);
  d = smin(d, pill(p, 1.522, 0.146, 0.156, 0.14), 0.03);
  for (const s of [-1, 1]) { const l = limbs(s); d = smin(d, cone(p, ...l.arm, 0.08, 0.07), 0.07); d = smin(d, cone(p, ...l.leg, 0.098, 0.084), s > 0 ? 0.035 : 0.05); }
  return d;
}
// Surface nets over the blend.
function skin(iso, h) {
  const lo = [-0.62, -0.03, -0.24], n = [Math.ceil(1.24 / h), Math.ceil(1.78 / h), Math.ceil(0.48 / h)], I = (i, j, k) => i + n[0] * (j + n[1] * k), F = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) F[I(i, j, k)] = shape([lo[0] + i * h, lo[1] + j * h, lo[2] + k * h]) + iso;
  const id = new Int32Array(F.length).fill(-1), P = [], Q = [];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    let c = 0, x = 0, y = 0, z = 0; const f = (a, b, d) => F[I(i + a, j + b, k + d)];
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) { const e = (p, q, r, u, v, w) => { const s = f(p, q, r), t = f(u, v, w); if (s < 0 !== t < 0) { const m = s / (s - t); x += p + (u - p) * m; y += q + (v - q) * m; z += r + (w - r) * m; c++; } }; e(0, a, b, 1, a, b); e(a, 0, b, a, 1, b); e(a, b, 0, a, b, 1); }
    if (c) { id[I(i, j, k)] = P.length; P.push([lo[0] + (i + x / c) * h, lo[1] + (j + y / c) * h, lo[2] + (k + z / c) * h]); }
  }
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const s = F[I(i, j, k)] < 0, quad = (a, b, c, d) => { if (s) Q.push(a, b, c, a, c, d); else Q.push(a, c, b, a, d, c); };
    if (s !== F[I(i + 1, j, k)] < 0) quad(id[I(i, j - 1, k - 1)], id[I(i, j, k - 1)], id[I(i, j, k)], id[I(i, j - 1, k)]);
    if (s !== F[I(i, j + 1, k)] < 0) quad(id[I(i - 1, j, k - 1)], id[I(i - 1, j, k)], id[I(i, j, k)], id[I(i, j, k - 1)]);
    if (s !== F[I(i, j, k + 1)] < 0) quad(id[I(i - 1, j - 1, k)], id[I(i, j - 1, k)], id[I(i, j, k)], id[I(i - 1, j, k)]);
  }
  const e = 0.004, N = P.map(p => { const g = [0, 1, 2].map(a => { const u = [...p], v = [...p]; u[a] += e; v[a] -= e; return shape(u) - shape(v); }), l = Math.hypot(...g) || 1; return g.map(v => v / l); });
  return { P, N, Q };
}
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
// Which limb a point belongs to and how strongly: the skin stretches across shoulders and hips.
function weight(p) {
  if (p[1] > 1.3 && Math.abs(p[0]) < 0.17) return [0, smooth(1.255, 1.4, p[1])];
  if (p[1] > 1.255 && Math.abs(p[0]) < 0.15) return [0, smooth(1.255, 1.4, p[1]) * (1 - smooth(0.09, 0.15, Math.abs(p[0])))];
  const s = p[0] < 0 ? -1 : 1, l = limbs(s), k = s > 0 ? 1 : 0, along = (a, b) => ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
  const da = cone(p, ...l.arm, 0.08, 0.07), dt = cone(p, [0, 0.74], [0, 1.1], 0.158, 0.17, 1.22);
  const wa = smooth(-0.055, 0.1, along(...l.arm) + (dt - da) * 0.25) * (p[1] > 0.8 && da < 0.05 ? 1 : 0), wl = smooth(-0.075, 0.085, along(...l.leg)) * (Math.abs(p[0]) < 0.24 && p[1] < 0.78 ? 1 : 0);
  return wa > wl ? [2 + k, wa] : [4 + k, wl];
}

let GEO;
// How far beyond its radius a mark of each kind can still be seen: what is further off is not touched by it.
const REACH = { [MK.HOLE]: 2, [MK.BITE]: 2, [MK.BRUISE]: 1.2, [MK.BLOOD]: 2.8, [MK.CLAW]: 1.4 };
// fine: as smooth as the players are. Zombies, of which there are many, get by with less. far: 1 and 2 are coarser still, for
// bodies so small on the screen that nobody could tell.
function build(layers, fine, far = 0) {
  const pos = [], nor = [], wt = [], idx = [];
  const add = (m, lay, w) => { const b = pos.length / 3; m.P.forEach((p, i) => { pos.push(...p); nor.push(...m.N[i]); wt.push(...(w ? w : weight(p)), lay); }); for (const q of m.Q) idx.push(b + q); };
  const ball = (part, c, r, lay, nw = 22, nh = 14) => { const P = [], N = [], Q = [], o = c.clone().applyMatrix4(BIND[part]); for (let j = 0; j <= nh; j++) for (let i = 0; i <= nw; i++) { const a = j / nh * Math.PI, b = i / nw * 6.28319, q = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]; N.push(q); P.push([o.x + q[0] * r, o.y + q[1] * r, o.z + q[2] * r]); } for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) { const a = j * (nw + 1) + i, b = a + nw + 1; Q.push(a, a + 1, b + 1, a, b + 1, b); } add({ P, N, Q }, lay, [part, 1]); };
  const rod = (part, a, b, r, lay, n = 6, w_ = [part, 1]) => { const P = [], N = [], Q = [], A = V(...a).applyMatrix4(BIND[part]), B = V(...b).applyMatrix4(BIND[part]), d = B.clone().sub(A).normalize(), u = V(0, 0, 1).cross(d).normalize(), w = d.clone().cross(u); for (const c of [A, B]) for (let i = 0; i <= n; i++) { const t = i / n * 6.28319, q = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(w, Math.sin(t)); N.push(q.toArray()); P.push(q.multiplyScalar(r).add(c).toArray()); } for (let i = 0; i < n; i++) Q.push(i, i + 1, i + n + 2, i, i + n + 2, i + n + 1); add({ P, N, Q }, lay, w_); };
  // A flat bone of the trunk: its outline, and how thick it is towards the front or back.
  const plate = (L, t) => {
    const P = [], N = [], Q = [], n = L.length, tri = (a, b, c, d) => { const u = V(...b).sub(V(...a)), w = V(...c).sub(V(...a)), m = u.cross(w).normalize(); if (m.dot(d) < 0) { m.negate(); [b, c] = [c, b]; } for (const p of [a, b, c]) { Q.push(P.length); P.push(p); N.push(m.toArray()); } };
    const M = L.reduce((a, p) => a.add(V(...p)), V(0, 0, 0)).divideScalar(n), F = L.map(p => [p[0], p[1], p[2] - t / 2]), B = L.map(p => [p[0], p[1], p[2] + t / 2]), at = z => [M.x, M.y, M.z + z];
    L.forEach((p, i) => { const j = (i + 1) % n, o = V((p[0] + L[j][0]) / 2 - M.x, (p[1] + L[j][1]) / 2 - M.y, 0); tri(at(-t), F[i], F[j], V(0, 0, -1)); tri(at(t), B[i], B[j], V(0, 0, 1)); tri(F[i], F[j], B[j], o); tri(F[i], B[j], B[i], o); }); add({ P, N, Q }, 2, [1, 1]);
  };
  // The skull: the head's own shape a little further in, narrower at the jaw, with its eyes and nose sunk in a bit.
  // A zombie's (layer 3) has its eyes further up and apart, behind the ones painted on.
  const skull = (nw = 40, nh = 28, lay = 2, ex = 0.053, ey = 0.05) => {
    const at = (a, b) => { const d = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)], e = 2.5, r = ((Math.abs(d[0]) / 0.119) ** e + (Math.abs(d[1]) / 0.129) ** e + (Math.abs(d[2]) / 0.113) ** e) ** (-1 / e), p = d.map(v => v * r), jaw = smooth(0.01, 0.1, -p[1]); p[0] *= 1 - 0.24 * jaw; if (p[2] < 0) p[2] += 0.016 * (1 - smooth(0.6, 1.1, Math.hypot((Math.abs(p[0]) - ex) / 0.034, (p[1] - ey) / 0.036))) + 0.01 * (1 - smooth(0.5, 1.1, Math.hypot(p[0] / 0.017, (p[1] + 0.02) / 0.02))); return [p[0], p[1] + 1.522, p[2]]; };
    const P = [], N = [], Q = [], h = 0.02; for (let j = 0; j <= nh; j++) for (let i = 0; i <= nw; i++) { const a = clamp(j / nh * Math.PI, 0.001, Math.PI - 0.001), b = i / nw * 6.28319, u = V(...at(a + h, b)).sub(V(...at(a - h, b))), w = V(...at(a, b + h)).sub(V(...at(a, b - h))), n = w.cross(u).normalize(); P.push(at(a, b)); N.push(n.toArray()); }
    for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) { const a = j * (nw + 1) + i, b = a + nw + 1; Q.push(a, a + 1, b + 1, a, b + 1, b); } add({ P, N, Q }, lay, [0, 1]);
  };
  // (big triangles cut corners, so those bodies start out a hair thicker)
  add(skin(far > 1 ? -0.0035 : far ? -0.0012 : 0, far > 1 ? 0.066 : far ? 0.04 : fine ? 0.021 : 0.025), 0); for (const p of [2, 3]) ball(p, V(0, 0, -HAND), HAND_R, 0, far > 1 ? 8 : far ? 12 : 16, far > 1 ? 6 : far ? 8 : 11); const outer = idx.length;
  if (layers) {
    add(skin(0.02, far ? 0.05 : fine ? 0.026 : 0.036), 1); fine ? far ? skull(26, 18) : skull() : far ? skull(20, 14, 3, 0.06, 0.063) : skull(26, 18, 3, 0.06, 0.063);
    rod(1, [0, -0.3, 0.05], [0, 0.27, 0.05], 0.026, 2); for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { rod(1, [0, 0.17 - i * 0.075, 0.05], [s * 0.115, 0.15 - i * 0.075, 0], 0.013, 2, 5); rod(1, [s * 0.115, 0.15 - i * 0.075, 0], [0, 0.13 - i * 0.075, -0.085], 0.013, 2, 5); }
    // the spine goes on up through the neck into the skull, and bends with the skin there
    for (let i = 0; i < 4; i++) { const at = k => [0, lerp(1.2, 1.43, k / 4) - BODY_Y, lerp(0.05, 0.008, Math.min(1, k / 3))]; rod(1, at(i), at(i + 1), 0.026, 2, 6, null); }
    // collar bones from the top of the chest out to the shoulders, shoulder blades on the back, and the pelvis: two wings that meet at the spine and close in front
    for (const s of [-1, 1]) {
      rod(1, [s * 0.008, 1.212 - BODY_Y, -0.052], [s * 0.09, 1.228 - BODY_Y, -0.046], 0.012, 2); rod(1, [s * 0.09, 1.228 - BODY_Y, -0.046], [s * 0.172, 1.222 - BODY_Y, -0.006], 0.012, 2);
      plate([[0.04, 1.185, 0.074], [0.082, 1.2, 0.068], [0.128, 1.195, 0.046], [0.118, 1.15, 0.058], [0.07, 1.055, 0.08], [0.048, 1.1, 0.082]].map(([x, y, z]) => [s * x, y, z]), 0.012);
      plate([[0.014, 0.73, 0.06], [0.03, 0.79, 0.062], [0.075, 0.825, 0.04], [0.116, 0.805, 0.0], [0.114, 0.755, -0.01], [0.09, 0.7, 0.0], [0.05, 0.69, 0.035]].map(([x, y, z]) => [s * x, y, z]), 0.018);
      rod(1, [s * 0.1, 0.725 - BODY_Y, -0.005], [s * 0.05, 0.69 - BODY_Y, -0.06], 0.014, 2); rod(1, [s * 0.05, 0.69 - BODY_Y, -0.06], [0, 0.685 - BODY_Y, -0.068], 0.014, 2);
    }
    for (const p of [2, 3]) { ball(p, V(0, 0, -HAND), HAND_R * 0.82, 1, 10, 8); rod(p, [0, 0, 0.02], [0, 0, -0.4], 0.02, 2); ball(p, V(0, 0, -HAND), 0.03, 2, 8, 6); }
    for (const p of [4, 5]) rod(p, [0, 0.03, 0], [0, -LEG + 0.05, 0], 0.026, 2);
  }
  const g = new T.BufferGeometry(), at = (n, a, s) => g.setAttribute(n, new T.BufferAttribute(new Float32Array(a), s)); at('position', pos, 3); at('normal', nor, 3); at('wt', wt, 3); g.setIndex(idx);
  // How many of the corners belong to the skin, the longest side of its triangles and the flesh's, and where every triangle inside is.
  const P = i => V(pos[idx[i] * 3], pos[idx[i] * 3 + 1], pos[idx[i] * 3 + 2]), inner = []; let pad = 0;
  for (let i = 0; i < idx.length; i += 3) { const a = P(i), b = P(i + 1), c = P(i + 2); if (wt[idx[i] * 3 + 2] < 1.5) pad = Math.max(pad, a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)); if (i >= outer) { const m = a.clone().add(b).add(c).divideScalar(3); inner.push(m.x, m.y, m.z, Math.max(m.distanceTo(a), m.distanceTo(b), m.distanceTo(c))); } }
  g.skin = outer; g.pad = pad; g.inner = new Float32Array(inner); return g;
}
// The same body with a list of triangles of its own: all of the skin, and only as much of the flesh and the bones as there are
// holes to see them through.
function own(base) { const g = new T.BufferGeometry(); for (const n of ['position', 'normal', 'wt']) g.setAttribute(n, base.getAttribute(n)); g.setIndex(new T.BufferAttribute(base.index.array.slice(), 1)); g.setDrawRange(0, base.skin); g.base = base; g.pad = base.pad; return g; }

export const SKIN = `attribute vec3 wt; uniform mat4 uB[7]; mat4 bone(float p){ return p < .5 ? uB[0] : p < 1.5 ? uB[1] : p < 2.5 ? uB[2] : p < 3.5 ? uB[3] : p < 4.5 ? uB[4] : uB[5]; } mat4 skinM(){ return wt.y > .999 ? bone(wt.x) : wt.x < .5 ? (wt.y < .5 ? uB[1] * (1. - wt.y * 2.) + uB[6] * wt.y * 2. : uB[6] * (2. - wt.y * 2.) + uB[0] * (wt.y * 2. - 1.)) : uB[1] * (1. - wt.y) + bone(wt.x) * wt.y; }`;
const PLAIN = SKIN + `void main(){ gl_Position = projectionMatrix * viewMatrix * (skinM() * vec4(position, 1.)); }`; // for its shadow
// vMk: which marks can reach into this triangle at all, a bit for each, so that nothing else has to be looked at for every pixel.
const VERT = SKIN + `
#define NM ${MAXM}
uniform vec4 uMA[NM], uMB[NM]; uniform float uMR[NM], uPad; uniform int uN; flat varying highp uint vMk; varying vec3 vL, vW, vN, vM; varying vec3 vP;
void main(){ vMk = 0u; if (wt.z < 1.5) for (int i = 0; i < NM; i++) { if (i >= uN) break; if (wt.z > .5 && mod(uMB[i].w, 16.) > 1.5) continue; if (distance(position, uMA[i].xyz) < uMR[i] + uPad) vMk |= 1u << uint(i); }
  mat4 m = skinM(); vL = position; vM = normal; vP = wt; vec4 w = m * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAG = LIT + /* glsl */`
#define NM ${MAXM}
uniform sampler2D uT; uniform vec4 uMA[NM], uMB[NM]; uniform int uN; uniform float uHide, uGlow;
flat varying highp uint vMk; varying vec3 vL, vW, vN, vM, vP;
void main(){
  float lay = floor(vP.z + .5), part = vP.y < .5 ? 1. : floor(vP.x + .5);
#ifndef SHUT
  if (uHide > .5 && part < .5) discard;
  if (lay > .5) { float q = 9.; for (int i = 0; i < NM; i++) { if (i >= uN) break; if (mod(uMB[i].w, 16.) < 1.5) q = min(q, length(vL - uMA[i].xyz) - uMA[i].w); } if (q > .3) discard; }
#endif
  vec3 n = normalize(vN);
  vec2 uv = vec2((vL.x + ${PW}) / ${PW * 2}, vL.y / ${PY}); vec2 gx = dFdx(uv) * vec2(.5, 1.), gy = dFdy(uv) * vec2(.5, 1.); uv.x = vM.z < 0. ? .5 - uv.x * .5 : .5 + uv.x * .5; uv.y = 1. - uv.y;
  vec3 c = textureGrad(uT, uv, gx, gy).rgb;
  float nz = .5; if (lay > .5 || vMk != 0u || !gl_FrontFacing) nz = vn(vL.xy * 34. + vL.z * 27.) * .6 + vn(vL.zy * 71. + vL.x * 40.) * .4;
  if (lay > 1.5) { c = vec3(.88,.83,.7) * (.85 + .25 * nz); // bone; on the skull black eyes, nose and gaps between the teeth
    if (part < .5 && vL.z < 0.) { vec2 f = vec2(abs(vL.x), vL.y - 1.522); float o = min(length((f - (lay > 2.5 ? vec2(.06, .063) : vec2(.053, .05))) / vec2(.031, .034)), length(vec2(f.x + max(0., f.y + .02) * .5, f.y + .02) / vec2(.014, .018))); if (abs(f.y + .076) < .014 && f.x < .047) o = min(o, abs(fract(f.x / .0157 + .5) - .5) > .11 ? 2. : 0.); c = mix(vec3(.015), c, smoothstep(.93, 1.03, o)); } }
  else if (lay > .5) c = mix(vec3(.62,.07,.07), vec3(.82,.24,.2), nz);
  highp uint left = vMk;
  for (int i = 0; i < NM; i++) {
    if (left == 0u) break; bool on = (left & 1u) != 0u; left >>= 1; if (!on) continue;
    vec4 a = uMA[i], b = uMB[i]; float mp = floor(b.w / 16.), k = b.w - mp * 16.;
    vec3 d = vL - a.xyz; float r = a.w, L = length(d);
    if (L > .45 || (abs(mp - part) > .5 && L > .16)) continue;
    if (k < 1.5) { float e = L * (1. + .7 * (nz - .5)); 
#ifndef SHUT
      if (lay < 1.5 && e < r * (lay < .5 ? 1. : k < .5 ? .85 : .68)) discard;
#endif
      if (lay < .5) c = mix(vec3(.4,.02,.02), c, smoothstep(r * 1.02, r * (1.25 + .5 * nz), e)); }
    else if (lay < .5) {
      if (k < 3.5) { float t = dot(d, b.xyz); float w = r * .3 * max(0., 1. - t * t / (r * r)); float e = length(d - t * b.xyz) + (nz - .5) * .012; c = mix(vec3(.55,.05,.05), c, smoothstep(w, w + .022, e)); c = mix(vec3(.16,.0,.0), c, smoothstep(w * .35, w * .55, e)); }
      else if (k < 4.5) { float e = L / r + (nz - .5) * .3; c = mix(c, c * vec3(.5,.36,.55) + vec3(.05,.0,.07), .85 * (1. - smoothstep(.45, 1., e))); c = mix(c, vec3(.36,.05,.12), .5 * (1. - smoothstep(.1, .45, e))); }
      else if (k < 5.5) { vec3 q = d; if (q.y < 0.) q.y *= .45; float e = length(q) / r + (nz - .5) * 1.1; c = mix(vec3(.47,.03,.03) * (.8 + .3 * nz), c, smoothstep(.55, .68, e)); }
      else { // four nails dragged across, each a little longer or shorter than the next
        float q = dot(d, b.xyz), x = q / (r * .23) + .12 * (nz - .5), i4 = clamp(floor(x + 2.), 0., 3.), t = sqrt(max(0., L * L - q * q)) / (r * (.72 + .4 * fract(i4 * .618))), w = .34 * max(0., 1. - t * t), e = w > .01 ? abs(x - (i4 - 1.5)) + (nz - .5) * .14 : 9.;
        c = mix(vec3(.58,.05,.05), c, smoothstep(w, w + .2, e)); c = mix(vec3(.2,.0,.01), c, smoothstep(w * .3, w * .6, e)); }
    }
  }
  if (!gl_FrontFacing) { n = -n; if (lay < .5 && uN > 0) c = mix(vec3(.4,.03,.04), vec3(.62,.12,.1), nz); }
  c = shade(c, vW, n, 0.) + c * uGlow;
  gl_FragColor = vec4(fogged(c, vW), 1.);
}`;

// Hair and hat: flat coloured triangles on the head. What takes a piece out of the head takes it out of them too.
const TOPV = `attribute vec3 tint; uniform mat4 uB[7]; varying vec3 vL, vW, vN, vC; void main(){ vL = position; vC = tint; vec4 w = uB[0] * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(uB[0]) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;
const TOPF = LIT + `
#define NM ${MAXM}
uniform vec4 uMA[NM], uMB[NM]; uniform int uN; uniform float uHide, uGlow; varying vec3 vL, vW, vN, vC;
void main(){
  if (uHide > .5) discard;
  for (int i = 0; i < NM; i++) { if (i >= uN) break; vec4 a = uMA[i], b = uMB[i]; float mp = floor(b.w / 16.), k = b.w - mp * 16.; if (mp > .5) continue; vec3 d = vL - a.xyz;
    if (k < 1.5) { if (length(d) < a.w * 1.1) discard; } }
  vec3 n = normalize(vN); if (dot(n, cameraPosition - vW) < 0.) n = -n;
  gl_FragColor = vec4(fogged(shade(vC, vW, n, 0.) + vC * uGlow, vW), 1.);
}`;

const NECK_Y = HEAD_Y - 0.18, qn = new T.Quaternion(), m4 = new T.Matrix4(), va = V(0, 0, 0), vb = V(0, 0, 0), vc = V(0, 0, 0), S1 = V(1, 1, 1);
export class Char {
  constructor(tex, scene, layered, gfx) {
    GEO ||= { full: [0, 1, 2].map(f => build(true, true, f)), skin: [0, 1, 2].map(f => build(false, false, f)), open: [0, 1, 2].map(f => build(true, false, f)) };
    this.mats = REST.map(() => new T.Matrix4()); this.inv = REST.map(() => new T.Matrix4()); this.bone = [...REST, 0].map(() => new T.Matrix4()); /* the seventh is the neck */ this.marks = []; this.c = V(0, 0, 0); this.scene = scene; this.s = 1; this.opened = layered; this.geo = layered ? GEO.full : GEO.skin; this.own = []; this.stale = []; this.level = 0;
    const four = () => Array.from({ length: MAXM }, () => new T.Vector4());
    this.u = { ...U, uT: { value: tex }, uB: { value: this.bone }, uN: { value: 0 }, uHide: { value: 0 }, uGlow: { value: 0 }, uMA: { value: four() }, uMB: { value: four() }, uMR: { value: new Float32Array(MAXM) }, uPad: { value: 0 } };
    this.mesh = new T.Mesh(GEO.skin[0], new T.ShaderMaterial({ uniforms: this.u, defines: layered ? {} : { SHUT: 1 }, vertexShader: VERT, fragmentShader: FRAG, side: layered ? T.DoubleSide : T.FrontSide })); this.mesh.shade = GEO.skin[1]; this.detail(1e9);
    this.mesh.frustumCulled = false; scene.add(this.mesh); this.gfx = gfx; gfx?.caster(this.mesh, gfx.depthMat(PLAIN, { uB: this.u.uB }));
  }
  // Puts on the hair and the hat of a look.
  wear(l) {
    const g = headgear(l.hair, HAIRDYES[l.dye], l.hat); if (this.top) { this.top.geometry = g; return; }
    const u = this.u; this.top = new T.Mesh(g, new T.ShaderMaterial({ uniforms: u, vertexShader: TOPV, fragmentShader: TOPF, side: T.DoubleSide })); this.top.frustumCulled = false; this.scene.add(this.top); this.gfx?.caster(this.top, this.gfx.depthMat(TOPV, { uB: u.uB }));
  }
  // They are seen, and throw a shadow, whenever the body does.
  match() { if (this.top) { this.top.visible = this.mesh.visible; this.top.layers.mask = this.mesh.layers.mask; } }
  // Picks the coarsest body that looks the same at this size: px is how many pixels a metre of it covers.
  detail(px) {
    const l = px > 125 ? 0 : px > 45 ? 1 : 2; this.level = l; this.u.uPad.value = this.geo[l].pad; if (!this.opened) { this.mesh.geometry = this.geo[l]; return; }
    const g = this.own[l] ||= (this.stale[l] = true, own(this.geo[l])); this.mesh.geometry = g; if (!this.stale[l]) return; this.stale[l] = false;
    const holes = this.marks.map((m, i) => m[1] <= MK.BITE ? this.u.uMA.value[i] : null).filter(Boolean), b = g.base, B = b.index.array, A = g.index.array, N = b.inner; let n = b.skin;
    if (holes.length) for (let i = 0, k = b.skin; i < N.length; i += 4, k += 3) for (const h of holes) { const x = N[i] - h.x, y = N[i + 1] - h.y, z = N[i + 2] - h.z, r = N[i + 3] + h.w + 0.3; if (x * x + y * y + z * z < r * r) { A[n++] = B[k]; A[n++] = B[k + 1]; A[n++] = B[k + 2]; break; } }
    g.setDrawRange(0, n); g.index.clearUpdateRanges(); g.index.addUpdateRange(b.skin, Math.max(1, n - b.skin)); g.index.needsUpdate = true;
  }
  dispose() {
    for (const g of this.own) if (g) { for (const n of Object.keys(g.attributes)) g.deleteAttribute(n); g.dispose(); } this.own = []; // the corners themselves are everybody's
    if (this.top) { this.gfx?.uncast(this.top); this.scene.remove(this.top); this.gfx ? this.gfx.retire(this.top.material) : this.top.material.dispose(); }
    this.gfx?.uncast(this.mesh); this.scene.remove(this.mesh); this.gfx ? this.gfx.retire(this.mesh.material) : this.mesh.material.dispose();
  }
  // The box all of it is in, with every limb wherever it points.
  box() { const o = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; this.mats.forEach((m, i) => { const e = m.elements, r = (i < 2 ? 0.42 : 0.72) * Math.hypot(e[0], e[1], e[2]); for (let k = 0; k < 3; k++) { o[k] = Math.min(o[k], e[12 + k] - r); o[k + 3] = Math.max(o[k + 3], e[12 + k] + r); } }); o[1] = Math.max(0, o[1]); return o; }
  // mark: [part, kind, x, y, z, radius, ax, ay, az] measured on that part
  mark(m) {
    // Chewing on the same spot makes one bite bigger instead of adding another.
    if (m[1] === MK.BITE) { const o = this.marks.find(o => o[1] === MK.BITE && o[0] === m[0] && Math.hypot(o[2] - m[2], o[3] - m[3], o[4] - m[4]) < 0.045); if (o) { o[5] = Math.max(o[5], m[5]); return this.sync(); } }
    if (this.marks.length >= MAXM) { let i = this.marks.findIndex(o => o[1] === MK.BLOOD || o[1] === MK.BRUISE); if (i < 0) i = this.marks.findIndex(o => o[1] === MK.CLAW); this.marks.splice(Math.max(0, i), 1); }
    this.marks.push(m); this.sync();
  }
  // Flesh and bones are only drawn once there is a hole to see them through.
  open() { this.opened = true; this.geo = GEO.open; this.mesh.material.defines = {}; this.mesh.material.side = T.DoubleSide; this.mesh.material.needsUpdate = true; }
  sync() { if (!this.opened && this.marks.some(m => m[1] <= MK.BITE)) this.open(); this.marks.forEach((m, i) => { va.set(m[2], m[3], m[4]).applyMatrix4(BIND[m[0]]); vb.set(m[6], m[7], m[8]).transformDirection(BIND[m[0]]); this.u.uMA.value[i].set(va.x, va.y, va.z, m[5]); this.u.uMB.value[i].set(vb.x || 0, vb.y || 0, vb.z || 0, m[0] * 16 + m[1]); this.u.uMR.value[i] = Math.min(0.45, m[5] * (REACH[m[1]] ?? 99)); }); this.u.uN.value = this.marks.length;
    // What shows inside is worked out when it is next drawn, once for all the holes of that moment.
    const k = this.marks.filter(m => m[1] <= MK.BITE).join(';'); if (k !== this.holes) { this.holes = k; this.stale = [true, true, true]; } }
  // Follows the ragdoll. A leg passing under the body squashes shorter rather than sinking in the floor.
  pose(pos, rot, s, floor = 0) {
    this.s = s; vc.set(s, s, s);
    for (let i = 0; i < 6; i++) {
      if (i > 3) { va.set(0, -LEG * s, 0).applyQuaternion(rot[i]); const tip = pos[i].y + va.y - floor, k = tip < 0.01 && va.y < -0.05 ? clamp(1 - (0.01 - tip) / -va.y, 0.45, 1) : 1; this.mats[i].compose(pos[i], rot[i], vb.set(s / Math.sqrt(k), s * k, s / Math.sqrt(k))); }
      else this.mats[i].compose(pos[i], rot[i], vc);
      this.inv[i].copy(this.mats[i]).invert(); this.bone[i].multiplyMatrices(this.mats[i], IBIND[i]);
    }
    // The neck turns and leans halfway between the chest and the head, so it bends along instead of wringing.
    va.set(0, NECK_Y - BODY_Y, 0).applyMatrix4(this.mats[1]).add(vb.set(0, NECK_Y - HEAD_Y, 0).applyMatrix4(this.mats[0])).multiplyScalar(0.5); this.bone[6].compose(va, qn.copy(rot[1]).slerp(rot[0], 0.5), vc).multiply(m4.makeTranslation(0, -NECK_Y, 0));
    this.c.copy(pos[1]);
  }
  // Ray against every part. Returns { t, t1, part, lp, lp1, ld } with lp and ld in part space.
  ray(o, d, max) {
    va.subVectors(this.c, o); const along = va.dot(d); if (along < -1.4 || along > max + 1.4 || va.lengthSq() - along * along > 1.9) return null;
    let best = null;
    for (let i = 0; i < 6; i++) {
      const p = va.copy(o).applyMatrix4(this.inv[i]), e = this.inv[i].elements, r = [e[0] * d.x + e[4] * d.y + e[8] * d.z, e[1] * d.x + e[5] * d.y + e[9] * d.z, e[2] * d.x + e[6] * d.y + e[10] * d.z], l = Math.hypot(...r), n = r.map(v => v / l), O = [p.x, p.y, p.z];
      for (const c of TUBES[i]) { const h = capsule(O, n, c); if (!h || h[1] < 0) continue; const t = Math.max(0, h[0]) / l; if (t < max && (!best || t < best.t)) best = { t, t1: h[1] / l, part: i, lp: O.map((v, q) => v + n[q] * Math.max(0, h[0])), lp1: O.map((v, q) => v + n[q] * h[1]), ld: n }; }
    }
    return best;
  }
  // Closest body part to a world point: { d, part, lp } where lp lies on the surface.
  near(p, only) {
    if (this.c.distanceToSquared(p) > 3) return null; let best = null;
    for (let i = 0; i < 6; i++) if (only === undefined || only === i) { const l = va.copy(p).applyMatrix4(this.inv[i]);
      for (const [a, b, r] of TUBES[i]) { const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], q = x * x + y * y + z * z, h = q ? clamp(((l.x - a[0]) * x + (l.y - a[1]) * y + (l.z - a[2]) * z) / q, 0, 1) : 0, c = [a[0] + x * h, a[1] + y * h, a[2] + z * h], u = l.x - c[0], v = l.y - c[1], w = l.z - c[2], n = Math.hypot(u, v, w) || 1e-6, d = Math.max(0, n - r) * this.s; if (!best || d < best.d) best = { d, part: i, lp: [c[0] + u / n * r, c[1] + v / n * r, c[2] + w / n * r], n: [u / n, v / n, w / n] }; } }
    return best;
  }
  // Does what ray() found run into a bone on its way through?
  bony(h) { const n = Math.hypot(h.lp1[0] - h.lp[0], h.lp1[1] - h.lp[1], h.lp1[2] - h.lp[2]); return BONES[h.part].some(c => { const q = capsule(h.lp, h.ld, c); return q && q[1] > 0 && q[0] < n; }); }
  world(part, lp) { return V(lp[0], lp[1], lp[2]).applyMatrix4(this.mats[part]); }
}
function capsule(o, d, [a, b, r]) {
  let t0 = 1e9, t1 = -1e9; const see = t => { if (t < t0) t0 = t; if (t > t1) t1 = t; }, dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], ba = sub(b, a), L = dot(ba, ba), oa = sub(o, a);
  if (L > 0) { const bd = dot(ba, d), bo = dot(ba, oa), A = L - bd * bd, B = L * dot(oa, d) - bo * bd, C = L * dot(oa, oa) - bo * bo - r * r * L, q = B * B - A * C; if (q < 0) return null; if (A > 1e-9) for (const s of [-1, 1]) { const t = (-B + s * Math.sqrt(q)) / A, y = bo + t * bd; if (y >= 0 && y <= L) see(t); } }
  for (const [c, end] of [[a, -1], [b, 1]]) { const w = sub(o, c), B = dot(w, d), q = B * B - dot(w, w) + r * r; if (q >= 0) for (const s of [-1, 1]) { const t = -B + s * Math.sqrt(q); if (!L || (end < 0 ? dot(ba, sub(o, a)) + t * dot(ba, d) <= 0 : dot(ba, sub(o, a)) + t * dot(ba, d) >= L)) see(t); } }
  return t1 < t0 ? null : [t0, t1];
}

// ---- customisation: skin, one outfit, two colours
const css = h => '#' + h.toString(16).padStart(6, '0');
const mix = (h, k) => { const f = v => clamp(Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k), 0, 255); return (f(h >> 16 & 255) << 16) | (f(h >> 8 & 255) << 8) | f(h & 255); };
export const TONES = [0xf3d2b8, 0xe6b893, 0xcf9a70, 0xb07a50, 0x855535, 0x5a3825];
export const DYES = [0xf1efe9, 0x2f3338, 0x7d8791, 0x35527a, 0x7fa3c4, 0x4d6b4a, 0x8a3b36, 0xc9a765, 0xffd60a, 0xe3170f, 0x34445e, 0x8a8069, 0x5b6148, 0x6b6e73, 0x5d4636];
export const LEGDYES = [0x34445e, 0x2f3135, 0x8a8069, 0x5b6148, 0x6b6e73, 0x5d4636, 0xffd60a, 0xe3170f, 0xf1efe9, 0x7d8791, 0x35527a, 0x7fa3c4, 0x4d6b4a, 0x8a3b36, 0xc9a765];
const RAIN = 8, COAT = 9, LAB = 10, CAMO = 11, MILITANT = 12, LONG = { 8: 0.615, 9: 0.6, 10: 0.595, 12: 0.6 }, OVERALLS = 8, OUTER = [2, 5, 7, 8, 9, 10, 11, 12], BOOTS = 3; // the coats, and how far down they hang; what is worn over overalls
export const HAIRDYES = [0x6b4226, 0x3a2519, 0x1f1b1a, 0xd9b25f, 0xa94f24, 0x8d8f92, 0x3f6fb5, 0xc65a8e, 0xeee9da, 0xffffff];
export const LOOK = {
  tone: { label: 'Skin', colors: TONES },
  hair: { label: 'Hairs', names: ['Bald', 'Crazy scientist', 'Presidential', 'Normal', 'Afro'] }, dye: { label: 'Hair colour', colors: HAIRDYES, when: l => l.hair === 1 || l.hair > 2 },
  hat: { label: 'Hats', names: ['None', 'Black fedora', 'Black top hat', 'White kippah', 'Militant cap'] },
  shirt: { label: 'Shirts', names: ['T-shirt', 'Dress shirt', 'Suit jacket', 'Hoodie', 'Flannel', 'Field jacket', 'Tank top', 'Work vest', 'Raincoat', 'Coat', 'Lab coat', 'Camo army jacket', 'Militant jacket'] }, top: { label: 'Shirt colour', colors: DYES, when: l => l.shirt !== CAMO && l.shirt !== MILITANT }, tail: { label: 'Wear the shirt', names: ['Over the pants', 'Tucked in'] },
  pants: { label: 'Pants', names: ['Shorts', 'Dress pants', 'Suit pants', 'Jeans', 'Belted jeans', 'Cargo pants', 'Camo army pants', 'Sweatpants', 'Farmers overalls'] }, legs: { label: 'Pants colour', colors: LEGDYES, when: l => l.pants !== 6 && l.pants !== OVERALLS }, cuff: { label: 'Wear the pants', names: ['Over the shoes', 'Tucked into the shoes'] },
  shoes: { label: 'Shoes', names: ['Sneakers', 'Dress shoes', 'Brown boots', 'Military boots'] },
};
// What used to be whole outfits: shirt, pants, shoes. The shirt ended at the waist.
const OUTFITS = [[0, 0, 0], [1, 1, 1], [2, 2, 1], [3, 3, 2], [4, 4, 2], [5, 5, 2], [6, 0, 0], [7, 1, 2]];
export const LOOK_KEYS = Object.keys(LOOK), optCount = k => (LOOK[k].names || LOOK[k].colors).length;
export const randomLook = () => { const o = {}; for (const k of LOOK_KEYS) o[k] = Math.floor(Math.random() * optCount(k)); return o; };
export const cleanLook = l => {
  const o = {}, was = l && l.shirt === undefined && OUTFITS[l.fit]; if (was) l = { ...l, shirt: was[0], tail: 1, pants: was[1], shoes: was[2] };
  for (const k of LOOK_KEYS) { const v = l && l[k] | 0; o[k] = v >= 0 && v < optCount(k) ? v : 0; } return o;
};

// ---- painting. Everything is drawn on the paper doll in metres: x to the wearer's left-right, y up.
function sheet(tone) {
  const e = document.createElement('canvas'); e.width = CW * 2; e.height = CH; const c = e.getContext('2d'); c.fillStyle = css(tone); c.fillRect(0, 0, CW * 2, CH); c.lineCap = c.lineJoin = 'round';
  // side 0 is the front (mirrored so it reads correctly from outside), side 1 the back
  const on = (side, fn) => { c.save(); c.beginPath(); c.rect(side ? CW : 0, 0, CW, CH); c.clip(); c.translate(side ? CW * 1.5 : CW / 2, CH); c.scale(side ? PX : -PX, -PX); fn(c); c.restore(); }, both = fn => { on(0, fn); on(1, fn); };
  // The same sheet, but nothing gets painted below this edge (x, y, x, y ...).
  const within = p => { const in_ = (side, fn) => on(side, c => { c.beginPath(); c.moveTo(-0.9, p[1]); for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.lineTo(0.9, p[p.length - 1]); c.lineTo(0.9, 2); c.lineTo(-0.9, 2); c.clip(); fn(c); }); return { on: in_, both: fn => { in_(0, fn); in_(1, fn); } }; };
  return { e, c, on, both, within };
}
const poly = (c, p, col) => { c.fillStyle = col; c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill(); };
const line = (c, w, col, ...p) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke(); };
const dot = (c, x, y, r, col) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
// A band across both arms between two distances from the shoulder.
const sleeve = (c, a, b, col) => { for (const s of [-1, 1]) { const dx = s * Math.sin(AA), dy = -Math.cos(AA), nx = -dy * s, ny = dx * s, P = (t, w) => [s * SH[0] + dx * t + nx * w, SH[1] + dy * t + ny * w]; poly(c, [P(a, -0.13), P(b, -0.13), P(b, 0.13), P(a, 0.13)], col); } };
const trunk = (c, y0, y1, col) => poly(c, [[-0.24, y0], [0.24, y0], [0.24, y1], [-0.24, y1]], col);
const leg = (c, a, b, col) => { for (const s of [-1, 1]) { const x = t => s * (HIP[0] + Math.sin(LA) * t), y = t => HIP[1] - t; poly(c, [[s * -0.002, y(a)], [x(a) + s * 0.14, y(a)], [x(b) + s * 0.14, y(b)], [s * -0.002, y(b)]], col); } };
const WAIST = 0.735, OPEN = 1.175, ARM_END = 0.4, LEG_END = LEG + 0.02;
// Wrinkles: thrown first, in the order they always were, and drawn when their cloth is.
const creases = (R, [x0, y0, x1, y1], n) => Array.from({ length: n }, () => { const x = R.range(x0, x1), y = R.range(y0, y1), l = R.range(0.03, 0.09); return [x, y, l, R.range(0.004, 0.009), x + R.range(-0.03, 0.03), x + R.range(-0.02, 0.02)]; });
function folds(c, col, list) { c.globalAlpha = 0.35; for (const [x, y, l, w, a, b] of list) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(a, y - l / 2, b, y - l); c.stroke(); } c.globalAlpha = 1; }
// Army camouflage: the same blotches front and back, so they run on around the sides.
const ARMY = 0x6f7148, blotches = (R, x, y0, y1, n) => ['#a79c6e', '#414d2d', '#5b4631', '#414d2d', '#24271d'].flatMap((col, j) => Array.from({ length: j > 3 ? n * 0.8 | 0 : n }, () => { const q = (j > 3 ? 0.6 : 1) * R.range(0.03, 0.055), u = R.range(-x, x), v = R.range(y0, y1), m = 7, t = R.range(-0.5, 0.5); return [col, Array.from({ length: m }, (_, i) => { const a = (i + R.range(-0.3, 0.3)) / m * 6.283, l = q * R.range(0.55, 1.35), e = Math.cos(a) * l * 1.35, f = Math.sin(a) * l * 0.8; return [u + e * Math.cos(t) - f * Math.sin(t), v + e * Math.sin(t) + f * Math.cos(t)]; })]; }));
const camo = (c, list) => { for (const [col, p] of list) { const n = p.length, h = i => [(p[i % n][0] + p[(i + 1) % n][0]) / 2, (p[i % n][1] + p[(i + 1) % n][1]) / 2]; c.fillStyle = col; c.beginPath(); c.moveTo(...h(0)); for (let i = 1; i <= n; i++) c.quadraticCurveTo(...p[i % n], ...h(i)); c.fill(); } };
// The numbers are those of R (see rng in util.js), worked out on the spot: half a million calls froze the game for a moment
// whenever somebody joined.
// It can also be woven a few rows at a time, by whoever calls loom(): true when that is all.
function weaver(c, e, R, k) {
  const W_ = e.width, H = e.height; let d = null, s = R.at(), i = 0, y = 0;
  return rows => {
    if (!d) { d = c.getImageData(0, 0, W_, H); if (rows < H) return false; } const p = d.data;
    for (const to = Math.min(H, y + rows); y < to; y++) for (let x = 0; x < W_; x++, i += 4) {
      s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      const n = (((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5) * k + ((x ^ y) & 2 ? 1.5 : -1.5); p[i] += n; p[i + 1] += n; p[i + 2] += n;
    }
    if (y < H) return false; c.putImageData(d, 0, 0); return true;
  };
}
const weave = (...a) => weaver(...a)(1e9), looms = [];
export const loom = (rows = 70) => { const l = looms[0]; if (l && l.go(rows)) { l.tex.needsUpdate = true; looms.shift(); } return looms.length; };

const SOLES = [0x3b3d42, 0x2b2523, 0x4a3a2e, 0x1d1d20], SHAFT = [0.105, 0.1, 0.16, 0.25];
// w: shirt, pants and shoes by number. tail 0: the shirt hangs over the pants, 1: it is tucked in. cuff 0: the pants end on
// the shoes, 1: they are tucked into them.
function dress(S, R, w, dyeC, legDye, tone) {
  const topC = { [CAMO]: ARMY, [MILITANT]: GREEN }[w.shirt] ?? dyeC, legC = { 6: ARMY, [OVERALLS]: 0x3f6296 }[w.pants] ?? legDye, bib = w.pants === OVERALLS && (w.tail !== 0 || !OUTER.includes(w.shirt));
  const { on, both } = S, T_ = css(topC), D = css(mix(topC, -0.25)), DD = css(mix(topC, -0.45)), Lt = css(mix(topC, topC > 0xd00000 ? 0.5 : 0.28)), P = css(legC), PD = css(mix(legC, -0.28)), PL = css(mix(legC, 0.18)), skinC = css(tone), W = '#efece4';
  const fit = w.shirt, shorts = !w.pants, shoe = css(SOLES[w.shoes]), over = w.tail === 0 && !bib, hem = over ? LONG[w.shirt] ?? WAIST - 0.045 : WAIST, wrinkles = [0, 1].map(() => [creases(R, [-0.2, 0.2, 0.2, 0.6], 12), creases(R, [-0.15, 0.8, 0.15, 1.1], 14)]);
  const belt = (col = '#33291f') => { both(c => trunk(c, WAIST - 0.026, WAIST + 0.004, col)); on(0, c => { c.strokeStyle = '#cdb878'; c.lineWidth = 0.006; c.strokeRect(-0.017, WAIST - 0.024, 0.034, 0.026); }); };
  const pockets = () => { on(0, c => { for (const s of [-1, 1]) line(c, 0.006, PD, s * 0.16, 0.7, s * 0.1, 0.665); }); on(1, c => { for (const s of [-1, 1]) { c.strokeStyle = PD; c.lineWidth = 0.005; c.strokeRect(s * 0.1 - 0.04, 0.59, 0.08, 0.08); } }); };
  const spots = w.pants === 6 && blotches(R, 0.24, 0.04, 0.76, 20);
  // Pants and shoes, whichever goes over the other last.
  both(c => {
    leg(c, -0.16, shorts ? 0.3 : LEG_END, P); trunk(c, 0.5, WAIST + 0.02, P); if (spots) camo(c, spots); line(c, 0.006, PD, 0, 0.7, 0, 0.52);
    if (shorts && w.shoes !== BOOTS) { leg(c, 0.285, 0.302, PD); leg(c, LEG_END - 0.15, LEG_END - 0.07, W); leg(c, LEG_END - 0.075, LEG_END, shoe); }
    else if (w.cuff === 1) { const t = LEG_END - SHAFT[w.shoes]; if (!w.shoes) leg(c, t - 0.028, t + 0.01, W); else leg(c, t - 0.014, t, PD); leg(c, t, LEG_END, shoe); leg(c, t, t + 0.009, css(mix(SOLES[w.shoes], 0.16))); }
    else { leg(c, LEG_END - 0.075, LEG_END, shoe); leg(c, LEG_END - 0.085, LEG_END - 0.073, PD); }
  });
  for (const k of [0, 1]) on(k, c => folds(c, PD, wrinkles[k][0]));
  if (w.pants === 2) both(c => { line(c, 0.004, PL, -0.11, 0.6, -0.13, 0.1); line(c, 0.004, PL, 0.11, 0.6, 0.13, 0.1); });
  if (w.pants === 5) both(c => { for (const s of [-1, 1]) { const x = s * 0.155; poly(c, [[x - 0.045, 0.29], [x + 0.045, 0.29], [x + 0.045, 0.4], [x - 0.045, 0.4]], PD); line(c, 0.005, css(mix(legC, -0.45)), x - 0.045, 0.37, x + 0.045, 0.37); } });
  if (w.pants === 1 || w.pants === 3 || w.pants === OVERALLS) pockets();
  if (w.pants === 4) { both(c => { trunk(c, 0.5, WAIST - 0.026, P); leg(c, 0.05, LEG_END - (w.cuff === 1 ? SHAFT[w.shoes] + 0.02 : 0.085), P); line(c, 0.006, PD, 0, 0.7, 0, 0.52); folds(c, PL, creases(R, [-0.18, 0.2, 0.18, 0.5], 10)); }); pockets(); }
  if (w.pants === 6) { both(c => { for (const s of [-1, 1]) { const x = s * 0.15, o = css(mix(ARMY, -0.62)); c.strokeStyle = o; c.lineWidth = 0.006; c.strokeRect(x - 0.045, 0.3, 0.09, 0.115); line(c, 0.006, o, x - 0.045, 0.375, x + 0.045, 0.375); dot(c, x - 0.03, 0.386, 0.005, o); dot(c, x + 0.03, 0.386, 0.005, o); line(c, 0.005, o, s * 0.05, 0.27, s * 0.17, 0.265); } }); pockets(); }
  if (w.pants === 7) {
    both(c => { folds(c, PL, creases(R, [-0.19, 0.16, 0.19, 0.55], 16)); folds(c, PD, creases(R, [-0.19, 0.14, 0.19, 0.24], 12)); trunk(c, WAIST - 0.04, WAIST + 0.02, PD); for (let x = -0.2; x < 0.2; x += 0.014) line(c, 0.003, P, x, WAIST - 0.036, x, WAIST + 0.02); });
    const t = LEG_END - (w.cuff === 1 ? SHAFT[w.shoes] + 0.014 : 0.085); both(c => { leg(c, t - 0.05, t, PD); for (const s of [-1, 1]) for (let x = 0.02; x < 0.22; x += 0.014) line(c, 0.003, P, s * x, HIP[1] - t + 0.046, s * x, HIP[1] - t + 0.004); });
    on(0, c => { for (const s of [-1, 1]) { line(c, 0.007, W, s * 0.008, 0.705, s * 0.02, 0.65, s * 0.016, 0.61); line(c, 0.007, PD, s * 0.165, 0.69, s * 0.125, 0.6); } });
  }
  if (w.pants === OVERALLS) both(c => { for (const s of [-1, 1]) { line(c, 0.004, PL, s * 0.04, 0.33, s * 0.17, 0.33); line(c, 0.004, PL, s * 0.04, 0.215, s * 0.17, 0.215); } });
  // Tall black boots, laced up the front. With the pants over them only the feet show.
  if (w.shoes === BOOTS) {
    const B = SOLES[BOOTS], hi = css(mix(B, 0.2)), lo = '#0c0c0e', t = LEG_END - (shorts || w.cuff === 1 ? SHAFT[BOOTS] : 0.085), y = d => HIP[1] - d, x = (s, d) => s * (HIP[0] + Math.sin(LA) * d);
    both(c => { leg(c, t, LEG_END, css(B)); if (t < 0.5) { if (!shorts) leg(c, t - 0.016, t, PD); leg(c, t, t + 0.012, hi); } leg(c, LEG_END - 0.022, LEG_END, lo); });
    if (t < 0.5) on(0, c => { for (const s of [-1, 1]) { line(c, 0.03, lo, x(s, t + 0.02), y(t + 0.02), x(s, LEG_END - 0.075), y(LEG_END - 0.075)); for (let d = t + 0.026; d < LEG_END - 0.08; d += 0.02) { const X = x(s, d), Y = y(d); line(c, 0.0045, '#8b8b90', X - 0.015, Y, X + 0.015, Y - 0.011); line(c, 0.0045, '#8b8b90', X + 0.015, Y, X - 0.015, Y - 0.011); } line(c, 0.005, hi, x(s, t) - 0.045, y(LEG_END - 0.07), x(s, t), y(LEG_END - 0.062), x(s, t) + 0.05, y(LEG_END - 0.07)); } });
    if (t < 0.5) on(1, c => { for (const s of [-1, 1]) line(c, 0.006, hi, x(s, t), y(t), x(s, LEG_END - 0.03), y(LEG_END - 0.03)); });
  }
  // The shirt, no further down than its hem. Shirt tails are longer in the middle.
  const round = over && (fit === 1 || fit === 4) ? 0.015 : 0, edge = [-0.24, -0.16, -0.08, 0, 0.08, 0.16, 0.24].flatMap(x => [x, hem + round * (x / 0.17) ** 2]);
  if (over) both(c => { c.globalAlpha = 0.45; line(c, 0.02, css(mix(legC, -0.6)), ...edge.map((v, i) => (i % 2 ? v - 0.006 : v))); c.globalAlpha = 1; });
  const shirt = over || LONG[w.shirt] ? S.within(edge) : S; wearShirt(shirt, { R, fit, over, wrinkles, hem, edge, T_, D, DD, Lt, skinC, W, topC });
  if (!over) { if (w.pants === 1 || w.pants === 4) belt(); else if (w.pants === 5 || w.pants === 6) belt('#4b4334'); }
  if (bib) {
    // The bib and straps of the overalls go over the shirt.
    const st = css(mix(legC, 0.45)), brass = '#d9b64e';
    on(0, c => {
      for (const s of [-1, 1]) { line(c, 0.036, PD, s * 0.092, 1.1, s * 0.118, 1.34); line(c, 0.03, P, s * 0.092, 1.1, s * 0.118, 1.34); }
      const e = [[-0.24, 0.715], [-0.24, 0.8], [-0.165, 0.825], [-0.122, 0.89], [-0.108, 1.1], [0.108, 1.1], [0.122, 0.89], [0.165, 0.825], [0.24, 0.8], [0.24, 0.715]]; poly(c, e, P); line(c, 0.007, PD, ...e.slice(1, 9).flat()); line(c, 0.0035, st, -0.1, 1.088, 0.1, 1.088);
      poly(c, [[-0.06, 1.05], [0.06, 1.05], [0.06, 0.96], [0, 0.94], [-0.06, 0.96]], css(mix(legC, -0.08))); line(c, 0.004, st, -0.06, 1.05, 0.06, 1.05, 0.06, 0.96, 0, 0.94, -0.06, 0.96, -0.06, 1.05); line(c, 0.004, st, 0.03, 1.05, 0.03, 0.95);
      line(c, 0.005, st, -0.24, 0.76, 0.24, 0.76); for (const s of [-1, 1]) { c.strokeStyle = brass; c.lineWidth = 0.006; c.strokeRect(s * 0.092 - 0.016, 1.082, 0.032, 0.03); dot(c, s * 0.092, 1.072, 0.009, brass); dot(c, s * 0.155, 0.79, 0.008, brass); dot(c, s * 0.158, 0.735, 0.008, brass); }
    });
    on(1, c => {
      for (const s of [-1, 1]) { line(c, 0.036, PD, s * 0.118, 1.34, s * 0.03, 0.98); line(c, 0.03, P, s * 0.118, 1.34, s * 0.03, 0.98); }
      const e = [[-0.24, 0.715], [-0.24, 0.8], [-0.14, 0.82], [-0.05, 0.99], [0.05, 0.99], [0.14, 0.82], [0.24, 0.8], [0.24, 0.715]]; poly(c, e, P); line(c, 0.007, PD, ...e.slice(1, 7).flat()); line(c, 0.005, st, -0.24, 0.76, 0.24, 0.76);
    });
  }
  both(c => poly(c, [[-0.2, 1.32], [0.2, 1.32], [0.2, 1.75], [-0.2, 1.75]], skinC));
}
function wearShirt({ on, both }, { R, fit, over, wrinkles, hem, edge, T_, D, DD, Lt, skinC, W, topC }) {
  both(c => { trunk(c, hem, 1.325, T_); sleeve(c, -0.12, [0.17, ARM_END, ARM_END, ARM_END, ARM_END, ARM_END, -0.02, 0.17][fit] ?? ARM_END, T_); });
  for (const k of [0, 1]) on(k, c => { folds(c, D, wrinkles[k][1]); if (!over) line(c, 0.01, D, -0.2, WAIST + 0.004, 0.2, WAIST + 0.004); });
  // The button line stops where the collar opens.
  const buttons = (col, x = 0, y0 = 0.78, y1 = 1.18) => on(0, c => { line(c, 0.005, D, x, hem, x, OPEN); for (let y = y0; y <= y1; y += 0.075) dot(c, x + 0.012, y, 0.0075, col); });
  const collar = (col, edge) => { on(0, c => { poly(c, [[-0.075, 1.32], [0, 1.2], [0.075, 1.32]], skinC); for (const s of [-1, 1]) { poly(c, [[s * 0.1, 1.33], [s * 0.012, 1.215], [s * 0.07, 1.175], [s * 0.125, 1.27]], col); line(c, 0.004, edge, s * 0.012, 1.215, s * 0.07, 1.175, s * 0.125, 1.27); } }); on(1, c => poly(c, [[-0.1, 1.25], [0.1, 1.25], [0.09, 1.34], [-0.09, 1.34]], col)); };
  const neck = r => both(c => { c.fillStyle = D; c.beginPath(); c.ellipse(0, 1.31, r + 0.014, 0.075, 0, 0, 7); c.fill(); c.fillStyle = skinC; c.beginPath(); c.ellipse(0, 1.315, r, 0.062, 0, 0, 7); c.fill(); });
  if (fit === 0) { neck(0.085); both(c => sleeve(c, 0.158, 0.172, D)); on(0, c => { c.strokeStyle = D; c.lineWidth = 0.005; c.strokeRect(0.045, 1.03, 0.075, 0.08); }); }
  if (fit === 1) { collar(Lt, D); buttons(W); both(c => { sleeve(c, ARM_END - 0.06, ARM_END, Lt); sleeve(c, ARM_END - 0.064, ARM_END - 0.058, D); }); on(0, c => { c.strokeStyle = D; c.lineWidth = 0.005; c.strokeRect(0.045, 1.02, 0.075, 0.085); line(c, 0.005, D, 0.045, 1.09, 0.12, 1.09); }); on(1, c => line(c, 0.005, D, -0.18, 1.18, 0.18, 1.18)); }
  if (fit === 2) { on(0, c => { poly(c, [[-0.085, 1.33], [0.085, 1.33], [0.012, 0.93], [-0.012, 0.93]], W); poly(c, [[-0.016, 1.25], [0.016, 1.25], [0.024, 1.0], [0, 0.965], [-0.024, 1.0]], '#7a2b2f'); for (const s of [-1, 1]) { poly(c, [[s * 0.1, 1.34], [s * 0.01, 0.92], [s * 0.085, 1.09], [s * 0.075, 1.13], [s * 0.125, 1.16]], D); line(c, 0.004, DD, s * 0.01, 0.92, s * 0.085, 1.09, s * 0.075, 1.13, s * 0.125, 1.16); poly(c, [[s * 0.07, 0.83], [s * 0.15, 0.83], [s * 0.15, 0.855], [s * 0.07, 0.855]], D); } line(c, 0.005, DD, 0, 0.92, 0, hem); dot(c, 0.012, 0.88, 0.009, DD); dot(c, 0.012, 0.81, 0.009, DD); poly(c, [[0.075, 1.1], [0.115, 1.1], [0.11, 1.125], [0.08, 1.125]], W); }); on(1, c => { line(c, 0.005, D, 0, 1.28, 0, hem); }); both(c => sleeve(c, ARM_END - 0.02, ARM_END, W)); }
  if (fit === 3) { neck(0.07); on(0, c => { poly(c, [[-0.11, 0.76], [0.11, 0.76], [0.085, 0.9], [-0.085, 0.9]], D); line(c, 0.007, W, -0.035, 1.25, -0.04, 1.1); line(c, 0.007, W, 0.035, 1.25, 0.042, 1.13); }); on(1, c => { c.fillStyle = D; c.beginPath(); c.ellipse(0, 1.23, 0.125, 0.1, 0, 0, 7); c.fill(); c.fillStyle = DD; c.beginPath(); c.ellipse(0, 1.28, 0.08, 0.045, 0, 0, 7); c.fill(); }); both(c => { sleeve(c, ARM_END - 0.05, ARM_END, D); trunk(c, hem, hem + 0.035, D); }); }
  if (fit === 4) { both(c => { c.save(); c.globalAlpha = 0.55; for (let x = -0.62; x < 0.62; x += 0.075) line(c, 0.026, DD, x, hem + 0.025, x, 1.4); for (let y = hem < WAIST ? 0.64 : 0.79; y < 1.35; y += 0.075) line(c, 0.026, DD, -0.62, y, 0.62, y); c.globalAlpha = 0.6; for (let x = -0.58; x < 0.62; x += 0.075) line(c, 0.005, Lt, x, hem + 0.025, x, 1.4); for (let y = hem < WAIST ? 0.677 : 0.827; y < 1.35; y += 0.075) line(c, 0.005, Lt, -0.62, y, 0.62, y); c.restore(); }); collar(D, DD); buttons(W); }
  if (fit === 5) { collar(D, DD); on(0, c => { line(c, 0.012, DD, 0, hem, 0, OPEN - 0.005); for (const s of [-1, 1]) for (const [y, h] of [[1.0, 0.085], [0.79, 0.1]]) { poly(c, [[s * 0.045, y], [s * 0.145, y], [s * 0.145, y + h], [s * 0.045, y + h]], D); poly(c, [[s * 0.04, y + h * 0.68], [s * 0.15, y + h * 0.68], [s * 0.15, y + h], [s * 0.04, y + h]], css(mix(topC, -0.35))); dot(c, s * 0.095, y + h * 0.78, 0.006, '#cdb878'); } }); both(c => sleeve(c, ARM_END - 0.045, ARM_END, D)); on(1, c => { line(c, 0.022, '#4b4334', -0.12, 1.3, -0.1, 0.76); line(c, 0.022, '#4b4334', 0.12, 1.3, 0.1, 0.76); }); }
  if (fit === 6) { both(c => { for (const s of [-1, 1]) poly(c, [[s * 0.3, 1.4], [s * 0.13, 1.4], [s * 0.115, 1.2], [s * 0.15, 1.06], [s * 0.3, 1.02]], skinC); c.fillStyle = skinC; c.beginPath(); c.ellipse(0, 1.33, 0.085, 0.13, 0, 0, 7); c.fill(); line(c, 0.007, D, -0.085, 1.33, -0.06, 1.24, 0, 1.2, 0.06, 1.24, 0.085, 1.33); }); }
  if (fit === 7) { neck(0.08); both(c => { for (const s of [-1, 1]) poly(c, [[s * 0.25, hem], [s * 0.035, hem], [s * 0.05, 1.18], [s * 0.1, 1.36], [s * 0.19, 1.33], [s * 0.215, 1.15], [s * 0.25, 1.0]], '#d8762b'); line(c, 0.03, '#e9e6d2', -0.25, 0.86, -0.04, 0.86); line(c, 0.03, '#e9e6d2', 0.04, 0.86, 0.25, 0.86); line(c, 0.024, '#e9e6d2', -0.13, 1.35, -0.12, 0.88); line(c, 0.024, '#e9e6d2', 0.13, 1.35, 0.12, 0.88); }); on(1, c => { poly(c, [[-0.06, hem], [0.06, hem], [0.06, 1.2], [-0.06, 1.2]], '#d8762b'); line(c, 0.03, '#e9e6d2', -0.1, 0.86, 0.1, 0.86); }); }
  // Long coats, and the army jacket. Both open coats show the neck of the shirt below.
  const flaps = (y, a, col) => on(0, c => { for (const s of [-1, 1]) { poly(c, [[s * 0.065, y], [s * 0.165, y + 0.012], [s * 0.165, y + 0.05], [s * 0.065, y + 0.038]], col); line(c, 0.004, a, s * 0.065, y + 0.038, s * 0.065, y, s * 0.165, y + 0.012, s * 0.165, y + 0.05); } });
  const lapels = (low, col, edge_, inner) => on(0, c => { poly(c, [[-0.085, 1.33], [0.085, 1.33], [0.012, low], [-0.012, low]], css(inner)); for (const s of [-1, 1]) { const p = [[s * 0.1, 1.34], [s * 0.008, low - 0.01], [s * 0.098, low + 0.17], [s * 0.08, low + 0.205], [s * 0.135, low + 0.235], [s * 0.13, 1.3]]; poly(c, p, col); line(c, 0.005, edge_, ...p.slice(0, 5).flat()); } c.globalAlpha = 0.35; line(c, 0.01, '#1c1e20', -0.06, 1.3, 0, 1.262, 0.06, 1.3); c.globalAlpha = 1; poly(c, [[-0.066, 1.34], [0.066, 1.34], [0.05, 1.295], [0, 1.275], [-0.05, 1.295]], skinC); });
  if (fit === RAIN) {
    both(c => { c.globalAlpha = 0.4; for (const [x, y, l] of [[-0.15, 1.22, 0.3], [0.15, 1.15, 0.36], [-0.13, 0.78, 0.22], [0.14, 0.72, 0.18]]) line(c, 0.014, Lt, x, y, x * 1.06, y - l / 2, x, y - l); for (const s of [-1, 1]) line(c, 0.013, Lt, s * (SH[0] + 0.1), SH[1] - 0.05, s * (SH[0] + 0.21), SH[1] - 0.18); c.globalAlpha = 1; sleeve(c, ARM_END - 0.055, ARM_END - 0.046, D); trunk(c, hem + 0.022, hem + 0.027, D); });
    on(1, c => { line(c, 0.006, D, -0.2, 1.1, 0.2, 1.1); c.fillStyle = D; c.beginPath(); c.ellipse(0, 1.225, 0.135, 0.115, 0, 0, 7); c.fill(); c.fillStyle = T_; c.beginPath(); c.ellipse(0, 1.235, 0.122, 0.1, 0, 0, 7); c.fill(); c.fillStyle = DD; c.beginPath(); c.ellipse(0, 1.295, 0.085, 0.04, 0, 0, 7); c.fill(); line(c, 0.006, D, 0, hem, 0, 0.74); });
    on(0, c => { poly(c, [[-0.11, 1.34], [0.11, 1.34], [0.085, 1.235], [0, 1.2], [-0.085, 1.235]], D); poly(c, [[-0.07, 1.34], [0.07, 1.34], [0, 1.255]], skinC); poly(c, [[-0.026, hem], [0.026, hem], [0.026, 1.215], [-0.026, 1.215]], T_); line(c, 0.005, D, -0.026, hem, -0.026, 1.21); line(c, 0.005, D, 0.026, hem, 0.026, 1.21); for (let y = 0.7; y < 1.2; y += 0.11) { dot(c, 0, y, 0.0125, DD); dot(c, 0, y + 0.002, 0.007, W); } for (const s of [-1, 1]) line(c, 0.006, W, s * 0.05, 1.235, s * 0.056, 1.14); });
    flaps(0.735, D, css(mix(topC, -0.12)));
  }
  if (fit === COAT) {
    lapels(1.0, css(mix(topC, -0.16)), DD, 0xefece4); on(0, c => { for (const s of [-1, 1]) for (const y of [0.96, 0.87, 0.78]) { dot(c, s * 0.048, y, 0.0135, DD); dot(c, s * 0.048 + 0.003, y + 0.003, 0.0045, Lt); } line(c, 0.006, DD, 0.082, 1.0, 0.082, hem); });
    flaps(0.69, DD, css(mix(topC, -0.16))); on(1, c => { line(c, 0.006, D, 0, 1.28, 0, 0.72); line(c, 0.007, DD, 0, 0.72, 0, hem); poly(c, [[-0.1, 0.775], [0.1, 0.775], [0.1, 0.815], [-0.1, 0.815]], css(mix(topC, -0.16))); for (const s of [-1, 1]) dot(c, s * 0.085, 0.795, 0.0105, DD); poly(c, [[-0.1, 1.24], [0.1, 1.24], [0.09, 1.34], [-0.09, 1.34]], css(mix(topC, -0.16))); });
    both(c => { sleeve(c, ARM_END - 0.075, ARM_END - 0.068, DD); });
  }
  if (fit === LAB) {
    const g = D, gg = DD; lapels(0.98, css(mix(topC, 0.2)), g, topC === DYES[0] ? 0x7fa3c4 : 0xefece4); on(0, c => { line(c, 0.006, gg, 0.012, hem, 0.012, 0.975); for (const y of [0.93, 0.84, 0.75]) dot(c, 0.03, y, 0.0095, gg);
      c.strokeStyle = g; c.lineWidth = 0.005; c.strokeRect(0.064, 1.0, 0.07, 0.085); for (const [x, col] of [[0.08, '#2c5fb8'], [0.096, '#c2352c'], [0.112, '#25282b']]) { line(c, 0.008, col, x, 1.07, x, 1.108); } for (const s of [-1, 1]) { c.strokeStyle = g; c.lineWidth = 0.005; c.strokeRect(s * 0.115 - 0.045, 0.64, 0.09, 0.1); line(c, 0.006, gg, s * 0.115 - 0.045, 0.74, s * 0.115 + 0.045, 0.74); } });
    on(1, c => { line(c, 0.005, g, 0, 1.28, 0, 0.72); line(c, 0.007, gg, 0, 0.72, 0, hem); c.strokeStyle = g; c.lineWidth = 0.005; c.strokeRect(-0.1, 0.785, 0.2, 0.035); for (const s of [-1, 1]) dot(c, s * 0.085, 0.802, 0.009, gg); line(c, 0.005, g, -0.1, 1.255, 0.1, 1.255); }); both(c => sleeve(c, ARM_END - 0.045, ARM_END - 0.039, g));
  }
  if (fit === CAMO) {
    const b = blotches(R, 0.6, hem - 0.02, 1.36, 46), o = css(mix(ARMY, -0.62)); both(c => { camo(c, b); sleeve(c, ARM_END, ARM_END + 0.16, skinC); }); collar(css(mix(ARMY, -0.25)), o);
    on(0, c => { line(c, 0.012, o, 0, hem, 0, OPEN - 0.005); for (const s of [-1, 1]) for (const [y, h] of [[1.0, 0.09], [0.79, 0.1]]) { c.strokeStyle = o; c.lineWidth = 0.006; c.strokeRect(s * 0.095 - 0.05, y, 0.1, h); line(c, 0.006, o, s * 0.045, y + h * 0.66, s * 0.095, y + h * 0.54, s * 0.145, y + h * 0.66); dot(c, s * 0.095, y + h * 0.66, 0.006, o); } for (const s of [-1, 1]) { poly(c, [[s * 0.045, 1.1], [s * 0.145, 1.1], [s * 0.145, 1.122], [s * 0.045, 1.122]], '#3d4230'); line(c, 0.006, '#a79c6e', s * 0.062, 1.111, s * 0.128, 1.111); } });
    both(c => { sleeve(c, ARM_END - 0.045, ARM_END - 0.038, o); for (const s of [-1, 1]) line(c, 0.006, o, s * 0.15, 1.3, s * 0.155, 1.12); }); on(1, c => line(c, 0.006, o, -0.17, 1.17, 0.17, 1.17));
  }
  if (fit === MILITANT) {
    const M = css(mix(topC, -0.13)); collar(M, DD);
    on(0, c => {
      line(c, 0.005, DD, -0.022, hem, -0.022, OPEN - 0.01); line(c, 0.005, DD, 0.022, hem, 0.022, OPEN + 0.015);
      for (const s of [-1, 1]) {
// four pockets with flaps, all above the belt: pointed ones on the chest, square ones below
        const pocket = (x, w, y0, y1, f) => { c.fillStyle = css(mix(topC, -0.05)); c.fillRect(s * x - w, y0, w * 2, y1 - y0); c.strokeStyle = DD; c.lineWidth = 0.0055; c.strokeRect(s * x - w, y0, w * 2, y1 - y0); const e = w + 0.005, p = f.map(([u, v]) => [s * x + u * e, y1 + v]); poly(c, p, M); line(c, 0.0055, DD, ...p.flat(), ...p[0]); };
        const square = d => [[-1, 0.006], [1, 0.006], [1, -d], [-1, -d]];
        pocket(0.096, 0.054, 0.935, 1.1, [[-1, 0.006], [1, 0.006], [1, -0.042], [0, -0.07], [-1, -0.042]]);
        pocket(0.096, 0.054, over ? 0.787 : 0.765, 0.905, square(0.045));
      }
    });
    both(c => {
      sleeve(c, ARM_END - 0.055, ARM_END, M); sleeve(c, ARM_END - 0.06, ARM_END - 0.054, DD); for (const s of [-1, 1]) { line(c, 0.034, DD, s * 0.135, 1.3, s * 0.205, 1.272); line(c, 0.026, M, s * 0.135, 1.3, s * 0.205, 1.272); dot(c, s * 0.14, 1.294, 0.006, DD); }
      if (over) { trunk(c, WAIST - 0.006, WAIST + 0.038, '#2f3a26'); trunk(c, WAIST, WAIST + 0.032, '#6a6a42'); }
    });
    if (over) on(0, c => { c.strokeStyle = '#d4d7da'; c.lineWidth = 0.0075; c.strokeRect(-0.02, WAIST - 0.002, 0.04, 0.036); line(c, 0.006, '#d4d7da', 0, WAIST, 0, WAIST + 0.032); });
  }
  if (over) both(c => line(c, 0.01, D, ...edge.map((v, i) => (i % 2 ? v + 0.004 : v))));
}
const hands = (c, tone) => { for (const s of [-1, 1]) dot(c, s * (SH[0] + Math.sin(AA) * HAND), SH[1] - Math.cos(AA) * HAND, HAND_R + 0.012, css(tone)); };
const eyes = (c, x, y, r) => { for (const s of [-1, 1]) { c.fillStyle = '#232629'; c.beginPath(); c.ellipse(s * x, HEAD_Y + y, r, r * 1.18, 0, 0, 7); c.fill(); } };
// A serious mouth: one flat brush stroke, corners a touch lower than the middle.
const mouth = (c, col) => { const y = HEAD_Y - 0.056; c.strokeStyle = col; c.lineWidth = 0.0095; c.beginPath(); c.moveTo(-0.033, y - 0.004); c.quadraticCurveTo(0, y + 0.004, 0.033, y - 0.004); c.stroke(); };
const texOf = e => { const t = new T.CanvasTexture(e); t.flipY = false; t.colorSpace = T.NoColorSpace; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.anisotropy = 4; return t; };

export function paintPlayer(lk) {
  const tone = TONES[lk.tone], S = sheet(tone), R = rng(77);
  dress(S, R, lk, DYES[lk.top], LEGDYES[lk.legs], tone); S.both(c => hands(c, tone)); S.on(0, c => { eyes(c, 0.054, 0.042, 0.0205); mouth(c, css(mix(tone, -0.72))); }); const tex = texOf(S.e); looms.push({ tex, go: weaver(S.c, S.e, R, 7) }); return tex; // the cloth gets its grain over the next few frames
}
export function paintZombie(seed) {
  const R = rng(seed * 991 + 5), tone = R.pick([0xb7d79a, 0xa9d8b0, 0xc3dca0, 0x9fd2a8, 0xb0d6a4]), S = sheet(tone), { on, both } = S, dirt = css(mix(tone, -0.2)), dark = css(mix(tone, -0.38));
  const [shirt, pants, shoes] = OUTFITS[seed % 8]; dress(S, R, { shirt, pants, shoes }, mix(R.pick([0xe4e0d6, 0x7d8791, 0x4a6584, 0x7a3f3a, 0x5d7458, 0xa08c62]), -0.14), mix(R.pick(LEGDYES.slice(0, 6)), -0.1), tone);
  both(c => {
    hands(c, tone);
    for (let i = 0; i < 60; i++) { c.globalAlpha = 0.22; dot(c, R.range(-0.6, 0.6), R.range(0, 1.7), R.range(0.008, 0.035), R.chance(0.5) ? dirt : '#5d5647'); } c.globalAlpha = 1;
    // rips: skin showing through jagged holes, with a dark frayed edge
    const rip = (x, y, r) => { const n = R.int(5, 8), sk = R.range(-0.6, 0.6), p = Array.from({ length: n }, (_, i) => { const a = (i + R.range(-0.3, 0.3)) / n * 6.283, q = r * R.range(0.6, 1.25) * (1 + sk * Math.sin(a)); return [x + Math.cos(a) * q * 0.8, y + Math.sin(a) * q * 1.25]; }); poly(c, p.map(([u, v]) => [x + (u - x) * 1.2, y + (v - y) * 1.2]), 'rgba(35,28,24,.75)'); poly(c, p, css(tone)); line(c, 0.004, dark, x - r * 0.3, y - r * 0.2, x + r * 0.2, y + r * 0.3); };
    for (let i = 0; i < 5; i++) rip(R.range(-0.14, 0.14), R.range(0.8, 1.18), R.range(0.022, 0.05)); for (let i = 0; i < 4; i++) rip(R.pick([-1, 1]) * R.range(0.07, 0.17), R.range(0.18, 0.56), R.range(0.022, 0.045));
    // torn hems on the sleeves and trouser legs
    for (const s of [-1, 1]) { const cut = R.range(0.2, 0.36), dx = s * Math.sin(AA), dy = -Math.cos(AA), nx = -dy, ny = dx; const e = []; for (let i = 0; i <= 8; i++) { const w = -0.13 + i * 0.0325, t = cut + (i % 2 ? R.range(0.02, 0.07) : 0); e.push([s * SH[0] + dx * t + nx * w, SH[1] + dy * t + ny * w]); } poly(c, [...e, [s * SH[0] + dx * 0.46 + nx * 0.13, SH[1] + dy * 0.46 + ny * 0.13], [s * SH[0] + dx * 0.46 - nx * 0.13, SH[1] + dy * 0.46 - ny * 0.13]], css(tone));
      const y = R.range(0.07, 0.24), h = []; for (let i = 0; i <= 8; i++) h.push([s * (0.004 + i * 0.032), y + (i % 2 ? R.range(-0.06, -0.015) : 0)]); poly(c, [...h, [s * 0.27, -0.05], [s * 0.004, -0.05]], css(tone)); }
    for (let i = 0; i < 7; i++) { const x = R.range(-0.16, 0.16), y = R.range(0.75, 1.25), r = R.range(0.012, 0.04); c.globalAlpha = 0.75; dot(c, x, y, r, '#7a1f1c'); line(c, r * 0.5, '#7a1f1c', x, y, x + 0.004, y - R.range(0.03, 0.1)); c.globalAlpha = 1; }
  });
  on(0, c => {
    eyes(c, 0.064, 0.058, 0.0225);
    // painted mouth: one open brush shape, slightly crooked, with two plain teeth
    const y = HEAD_Y - 0.058, w = R.range(0.044, 0.054), k = R.range(-0.006, 0.006), h = R.range(0.03, 0.04);
    c.fillStyle = '#3d1517'; c.beginPath(); c.moveTo(-w, y - h * 0.75 + k); c.quadraticCurveTo(-w * 0.8, y + 0.012, 0, y + 0.012); c.quadraticCurveTo(w * 0.8, y + 0.012, w, y - h * 0.75 - k); c.quadraticCurveTo(w * 0.6, y - h * 1.15, 0, y - h * 0.85); c.quadraticCurveTo(-w * 0.6, y - h * 1.15, -w, y - h * 0.75 + k); c.fill();
    c.fillStyle = '#ece7cf'; for (const x of [-w * 0.42, w * R.range(0.12, 0.4)]) c.fillRect(x, y - 0.007, 0.014, 0.015);
  });
  weave(S.c, S.e, R, 10); return texOf(S.e);
}
