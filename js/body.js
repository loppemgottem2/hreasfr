// How a character looks. The head, trunk, arms and legs are one seamless clay skin (meshed once from a soft
// blend of tubes), head included, that bends with the ragdoll. Only the hands are separate spheres.
// Clothes and wounds live in the "bind pose", a paper-doll view of the body, so nothing slides about.
import { T, U, LIT } from './gfx.js';
import { rng, clamp, lerp } from './util.js';
import { REST, SH, HIP, LEG, HAND, HAND_R, HEAD_R, HEAD_Y, BODY_Y, ELB, KNEE, ANK, SOLE, PARTS } from './doll.js';

export const MK = { HOLE: 0, BITE: 1, BULLET: 2, SLASH: 3, BRUISE: 4, BLOOD: 5, SKULL: 6, CLAW: 7 };
export const MAXM = 28, HAND_Z = ELB - HAND; // on the forearm
// Hit shapes per part, as capsules: from, to, radius.
const two = f => [f(), f()], TUBES = [[[[0, 0, 0], [0, 0, 0], HEAD_R], [[0, -0.2, 0], [0, -0.1, 0], 0.075]], [[[0, -0.19, 0], [0, 0.17, 0], 0.15], [[-0.12, 0.22, 0], [0.12, 0.22, 0], 0.085]],
  ...two(() => [[[0, 0, -0.02], [0, 0, -ELB], 0.075]]), ...two(() => [[[0, -0.03, 0], [0, -KNEE, 0], 0.09]]), ...two(() => [[[0, 0, 0], [0, 0, 0.38 - ELB].map((v, i) => i === 2 ? -(0.38 - ELB) : v), 0.073], [[0, 0, HAND_Z], [0, 0, HAND_Z], HAND_R]]),
  ...two(() => [[[0, 0, 0], [0, -KNEE + 0.03, 0], 0.085]]), ...two(() => [[[0, 0.012 - ANK, SOLE[1] - SOLE[2] - 0.035], [0, 0.01 - ANK, -SOLE[1] - SOLE[2] + 0.035], 0.04]])];

// ---- bind pose: arms out to the sides, legs slightly apart
const AA = 0.72, LA = 0.07, V = (x, y, z) => new T.Vector3(x, y, z);
const BIND = REST.map((r, i) => {
  const m = new T.Matrix4(), s = i % 2 ? 1 : -1, arm = i === 2 || i === 3 || i === 6 || i === 7;
  if (arm) { const z = V(-s * Math.sin(AA), Math.cos(AA), 0), y = V(0, 0, -1); m.makeBasis(y.clone().cross(z), y, z); }
  else if (i > 3 && i < 10) m.makeRotationZ(s * LA);
  const l = i < 6 ? 0 : arm ? ELB : i < 10 ? KNEE : 2 * KNEE; // feet stand flat and straight in the bind pose
  return arm ? m.setPosition(s * (SH[0] + Math.sin(AA) * l), SH[1] - Math.cos(AA) * l, 0) : i > 3 ? m.setPosition(s * (HIP[0] + Math.sin(LA) * l), HIP[1] - Math.cos(LA) * l, 0) : m.setPosition(r[0], r[1], r[2]);
}), IBIND = BIND.map(m => m.clone().invert());
const PW = 0.68, PY = 1.74; // half width and height of the painted view, metres
const CW = 512, CH = Math.round(CW * PY / (PW * 2)), PX = CW / (PW * 2), FH = 256, FP = 1600; // under the paper doll is a strip for the feet, seen from above and from the side, at FP pixels a metre
const FOOTW = 0.063, FOOTL = 0.108;

const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const cone = (p, a, b, r1, r2, sz = 1) => { const bx = b[0] - a[0], by = b[1] - a[1], x = p[0] - a[0], y = p[1] - a[1], z = p[2] * sz, h = clamp((x * bx + y * by) / (bx * bx + by * by), 0, 1); return Math.hypot(x - bx * h, y - by * h, z) - (r1 + (r2 - r1) * h); };
const limbs = s => ({ arm: [[s * SH[0], SH[1]], [s * (SH[0] + Math.sin(AA) * 0.375), SH[1] - Math.cos(AA) * 0.375]], leg: [[s * HIP[0], HIP[1]], [s * (HIP[0] + Math.sin(LA) * 2 * KNEE), HIP[1] - Math.cos(LA) * 2 * KNEE]] });
// The head: a rounded block with full cheeks, on a neck half as wide.
const pill = (p, y, a, b, c) => { const e = 2.5, l = ((Math.abs(p[0]) / a) ** e + (Math.abs(p[1] - y) / b) ** e + (Math.abs(p[2]) / c) ** e) ** (1 / e); return (l - 1) * a; };
function shape(p) {
  let d = cone(p, [0, 0.74], [0, 1.1], 0.158, 0.17, 1.22); d = smin(d, cone(p, [-0.13, 1.2], [0.13, 1.2], 0.088, 0.088, 1.02), 0.12); d = smin(d, cone(p, [0, 1.2], [0, 1.4], 0.073, 0.06), 0.085);
  d = smin(d, pill(p, 1.522, 0.146, 0.156, 0.14), 0.03);
  for (const s of [-1, 1]) { const l = limbs(s); d = smin(d, cone(p, ...l.arm, 0.08, 0.07), 0.07); d = smin(d, cone(p, l.leg[0], [l.leg[1][0], l.leg[1][1] + 0.024], 0.098, 0.058), s > 0 ? 0.035 : 0.05); }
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
  // Past the middle the skin follows the lower half; round the fold it follows a bone turned halfway.
  return wa > wl ? [2 + k, wa, clamp((along(...l.arm) - ELB) / 0.17 + 0.5, 0, 1)] : [4 + k, wl, clamp((along(...l.leg) - KNEE) / 0.19 + 0.5, 0, 1)];
}

const whole = part => part < 6 ? [part, 1, 0] : part < 10 ? [part - 4, 1, 1] : [part - 6, 1, 2];
// A foot: a low slab, a rounded rectangle from above, the same height from heel to toe, with only its top edge rounded.
// k shrinks it.
function footMesh(part, k = 1, ns = 32, nr = 5) {
  const P = [], N = [], Q = [], o = V(0, 0.001 - ANK, -SOLE[2]).applyMatrix4(BIND[part]), hi = 0.05, rt = 0.022, rc = 0.04;
  // Rings: the middle of the sole, out to its edge, up the side, over the rounded edge and back to the middle of the top.
  const ring = [[1, 0], [0.06, 0], [0.004, 0], [0, 0.004], [0, hi - rt]]; for (let i = 1; i <= nr; i++) { const a = i / nr * Math.PI / 2; ring.push([rt * (1 - Math.cos(a)), hi - rt + rt * Math.sin(a)]); } ring.push([0.045, hi], [1, hi]);
  for (const [q, y] of ring) for (let i = 0; i <= ns; i++) { // walk round the four corner arcs
    const t = i % ns, c = Math.floor(t / (ns / 4)), a = (c + (t % (ns / 4)) / (ns / 4 - 1)) * Math.PI / 2, sx = c === 0 || c === 3 ? 1 : -1, sz = c < 2 ? 1 : -1, r = Math.max(0, rc - q), w = Math.max(0, FOOTW - rc - Math.max(0, q - rc)), l = Math.max(0, FOOTL - rc - Math.max(0, q - rc)), f = q === 1 ? 0 : 1;
    P.push([o.x + (sx * w + Math.cos(a) * r) * f * k, o.y + y * k + (1 - k) * 0.025, o.z + (sz * l + Math.sin(a) * r) * f * k]);
  }
  for (let j = 0; j < ring.length - 1; j++) for (let i = 0; i < ns; i++) { const a = j * (ns + 1) + i, b = a + ns + 1; Q.push(a, b + 1, a + 1, a, b, b + 1); }
  const n = P.map(() => V(0, 0, 0)), A = V(0, 0, 0), B = V(0, 0, 0); for (let i = 0; i < Q.length; i += 3) { const [a, b, c] = [Q[i], Q[i + 1], Q[i + 2]].map(q => P[q]); A.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(B.set(c[0] - a[0], c[1] - a[1], c[2] - a[2])); for (let q = 0; q < 3; q++) n[Q[i + q]].add(A); }
  for (let j = 0; j < ring.length; j++) { const a = n[j * (ns + 1)], b = n[j * (ns + 1) + ns]; a.add(b); b.copy(a); } n.forEach((v, i) => { if (i <= ns) v.set(0, -1, 0); if (i >= n.length - ns - 1) v.set(0, 1, 0); N.push(v.normalize().toArray()); });
  return { P, N, Q };
}
let GEO;
function build(layers) {
  const pos = [], nor = [], wt = [], idx = [];
  const add = (m, lay, w) => { const b = pos.length / 3; m.P.forEach((p, i) => { pos.push(...p); nor.push(...m.N[i]); const q = w ? w : weight(p); wt.push(q[0], q[1], lay, q[2] || 0); }); for (const q of m.Q) idx.push(b + q); };
  const ball = (part, c, r, lay, nw = 22, nh = 14) => { const P = [], N = [], Q = [], o = c.clone().applyMatrix4(BIND[part]); for (let j = 0; j <= nh; j++) for (let i = 0; i <= nw; i++) { const a = j / nh * Math.PI, b = i / nw * 6.28319, q = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]; N.push(q); P.push([o.x + q[0] * r, o.y + q[1] * r, o.z + q[2] * r]); } for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) { const a = j * (nw + 1) + i, b = a + nw + 1; Q.push(a, a + 1, b + 1, a, b + 1, b); } add({ P, N, Q }, lay, whole(part)); };
  const rod = (part, a, b, r, lay, n = 6) => { const P = [], N = [], Q = [], A = V(...a).applyMatrix4(BIND[part]), B = V(...b).applyMatrix4(BIND[part]), d = B.clone().sub(A).normalize(), u = V(0, 0, 1).cross(d).normalize(), w = d.clone().cross(u); for (const c of [A, B]) for (let i = 0; i <= n; i++) { const t = i / n * 6.28319, q = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(w, Math.sin(t)); N.push(q.toArray()); P.push(q.multiplyScalar(r).add(c).toArray()); } for (let i = 0; i < n; i++) Q.push(i, i + 1, i + n + 2, i, i + n + 2, i + n + 1); add({ P, N, Q }, lay, whole(part)); };
  add(skin(0, layers ? 0.021 : 0.025), 0); for (const p of [6, 7]) ball(p, V(0, 0, HAND_Z), HAND_R, 0, 16, 11); for (const p of [10, 11]) add(footMesh(p), 0, whole(p));
  if (layers) {
    add(skin(0.02, 0.026), 1); ball(0, V(0, 0, 0), HEAD_R * 0.88, 1); ball(0, V(0, 0, 0), HEAD_R * 0.76, 2);
    rod(1, [0, -0.3, 0.05], [0, 0.27, 0.05], 0.026, 2); for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { rod(1, [0, 0.17 - i * 0.075, 0.05], [s * 0.115, 0.15 - i * 0.075, 0], 0.013, 2, 5); rod(1, [s * 0.115, 0.15 - i * 0.075, 0], [0, 0.13 - i * 0.075, -0.085], 0.013, 2, 5); }
    for (const p of [2, 3]) rod(p, [0, 0, 0.02], [0, 0, -ELB], 0.02, 2); for (const p of [6, 7]) { ball(p, V(0, 0, HAND_Z), HAND_R * 0.82, 1, 10, 8); rod(p, [0, 0, 0], [0, 0, HAND_Z + 0.12], 0.02, 2); ball(p, V(0, 0, HAND_Z), 0.03, 2, 8, 6); }
    for (const p of [4, 5]) rod(p, [0, 0.03, 0], [0, -KNEE, 0], 0.026, 2); for (const p of [8, 9]) rod(p, [0, 0, 0], [0, -KNEE + 0.02, 0], 0.026, 2);
    for (const p of [10, 11]) { add(footMesh(p, 0.8, 18, 5), 1, whole(p)); rod(p, [0, 0.025 - ANK, 0.05], [0, 0.021 - ANK, -SOLE[1] - 0.01], 0.011, 2); }
  }
  const g = new T.BufferGeometry(), at = (n, a, s) => g.setAttribute(n, new T.BufferAttribute(new Float32Array(a), s)); at('position', pos, 3); at('normal', nor, 3); at('wt', wt, 4); g.setIndex(idx); return g;
}

// Bones: twelve parts, the neck (12), then elbows and knees turned halfway (13 to 16).
// wt: which limb, how much of it rather than the trunk, the layer, and how far down it (0 upper half, 1 lower, 2 foot).
export const SKIN = `attribute vec4 wt; uniform mat4 uB[17];
mat4 skinM(){ int i = int(wt.x + .5); if (i == 1) return uB[1]; if (i == 0) return wt.y < .5 ? uB[1] * (1. - wt.y * 2.) + uB[12] * wt.y * 2. : uB[12] * (2. - wt.y * 2.) + uB[0] * (wt.y * 2. - 1.);
  mat4 l = wt.w > 1.5 ? uB[i + 6] : wt.w < .5 ? uB[i] * (1. - wt.w * 2.) + uB[i + 11] * wt.w * 2. : uB[i + 11] * (2. - wt.w * 2.) + uB[i + 4] * (wt.w * 2. - 1.); return wt.y > .999 ? l : uB[1] * (1. - wt.y) + l * wt.y; }`;
const VERT = SKIN + `varying vec3 vL, vW, vN, vM; varying vec4 vP;
void main(){ mat4 m = skinM(); vL = position; vM = normal; vP = wt; vec4 w = m * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAG = LIT + /* glsl */`
#define NM ${MAXM}
uniform sampler2D uT; uniform vec4 uMA[NM], uMB[NM]; uniform int uN; uniform float uHide, uGlow;
varying vec3 vL, vW, vN, vM; varying vec4 vP;
void main(){
  float lay = floor(vP.z + .5), part = vP.y < .5 ? 1. : floor(vP.x + .5);
  if (uHide > .5 && part < .5) discard;
  vec3 n = normalize(vN);
  vec2 uv = vec2((vL.x + ${PW}) / ${PW * 2}, vL.y / ${PY}); vec2 gx = dFdx(uv) * vec2(.5, 1.), gy = dFdy(uv) * vec2(.5, 1.); uv.x = vM.z < 0. ? .5 - uv.x * .5 : .5 + uv.x * .5; uv.y = (1. - uv.y) * ${(CH / (CH + FH)).toFixed(6)}; gy.y *= ${(CH / (CH + FH)).toFixed(6)}; gx.y *= ${(CH / (CH + FH)).toFixed(6)};
  vec3 c = textureGrad(uT, uv, gx, gy).rgb;
  if (vP.w > 1.9) { // a foot: painted from above and from the side
    vec2 f = vec2(vL.z + ${SOLE[2]}, abs(vL.x) - ${HIP[0] + Math.sin(LA) * 2 * KNEE}), S = vec2(${CW * 2}., ${CH + FH}.), A = (vec2(${CW / 2}., ${CH + FH / 2}.) + f * ${FP}.) / S, B = (vec2(${CW * 1.5}., ${CH + FH - 8}.) + vec2(f.x, -vL.y) * ${FP}.) / S;
    c = mix(textureGrad(uT, B, dFdx(B), dFdy(B)).rgb, textureGrad(uT, A, dFdx(A), dFdy(A)).rgb, smoothstep(.52, .62, vM.y)); if (vM.y < -.8) c = vec3(.13,.12,.11); }
  float nz = vn(vL.xy * 34. + vL.z * 27.) * .6 + vn(vL.zy * 71. + vL.x * 40.) * .4;
  if (lay > 1.5) c = vec3(.88,.83,.7) * (.85 + .25 * nz);
  else if (lay > .5) c = mix(vec3(.62,.07,.07), vec3(.82,.24,.2), nz);
  if (lay > .5) { float q = 9.; for (int i = 0; i < NM; i++) { if (i >= uN) break; q = min(q, length(vL - uMA[i].xyz) - uMA[i].w); } if (q > .3) discard; }
  for (int i = 0; i < NM; i++) {
    if (i >= uN) break;
    vec4 a = uMA[i], b = uMB[i]; float mp = floor(b.w / 16.), k = b.w - mp * 16.;
    vec3 d = vL - a.xyz; float r = a.w, L = length(d);
    if (L > .45 || (abs(mp - part) > .5 && L > .16)) continue;
    if (k < .5) { vec3 q = d - dot(d, b.xyz) * b.xyz; float e = length(q) * (1. + .5 * (nz - .5)); if (e < r) discard; c = mix(mix(vec3(.26,.0,.01), vec3(.6,.05,.05), nz), c, smoothstep(r * 1.15, r * (1.6 + nz), e)); }
    else if (k < 1.5) { float e = L * (1. + .7 * (nz - .5)); if (lay < 1.5 && e < r * (lay < .5 ? 1. : .68)) discard; if (lay < .5) c = mix(vec3(.4,.02,.02), c, smoothstep(r * 1.02, r * (1.25 + .5 * nz), e)); }
    else if (lay < .5) {
      if (k < 2.5) { float s = L * (1. + .8 * (nz - .5)); c = mix(vec3(.5,.03,.03), c, smoothstep(r * 1.4, r * 2.4, s)); c = mix(vec3(.05,.0,.0), c, smoothstep(r * .75, r, L)); }
      else if (k < 3.5) { float t = dot(d, b.xyz); float w = r * .3 * max(0., 1. - t * t / (r * r)); float e = length(d - t * b.xyz) + (nz - .5) * .012; c = mix(vec3(.55,.05,.05), c, smoothstep(w, w + .022, e)); c = mix(vec3(.16,.0,.0), c, smoothstep(w * .35, w * .55, e)); c = mix(c, vec3(.86,.8,.66), (1. - smoothstep(0., w * .16, e)) * step(.4, w / (r * .3))); }
      else if (k < 4.5) { float e = L / r + (nz - .5) * .3; c = mix(c, c * vec3(.5,.36,.55) + vec3(.05,.0,.07), .85 * (1. - smoothstep(.45, 1., e))); c = mix(c, vec3(.36,.05,.12), .5 * (1. - smoothstep(.1, .45, e))); }
      else if (k < 5.5) { vec3 q = d; if (q.y < 0.) q.y *= .45; float e = length(q) / r + (nz - .5) * 1.1; c = mix(vec3(.47,.03,.03) * (.8 + .3 * nz), c, smoothstep(.55, .68, e)); }
      else if (k > 6.5) { // four nails dragged across, each a little longer or shorter than the next
        float q = dot(d, b.xyz), x = q / (r * .23) + .12 * (nz - .5), i4 = clamp(floor(x + 2.), 0., 3.), t = sqrt(max(0., L * L - q * q)) / (r * (.72 + .4 * fract(i4 * .618))), w = .34 * max(0., 1. - t * t), e = w > .01 ? abs(x - (i4 - 1.5)) + (nz - .5) * .14 : 9.;
        c = mix(vec3(.58,.05,.05), c, smoothstep(w, w + .2, e)); c = mix(vec3(.2,.0,.01), c, smoothstep(w * .3, w * .6, e)); }
      else { float e = L / r + (nz - .5) * .55; vec2 f = vec2(abs(vL.x), vL.y - ${HEAD_Y}); vec3 sk = vec3(.89,.85,.73) * (.86 + .2 * nz); if (vM.z < 0.) { sk = mix(vec3(.08,.03,.03), sk, smoothstep(.024, .03, length((f - vec2(.07, .012)) * vec2(1., .85)))); sk = mix(vec3(.08,.03,.03), sk, smoothstep(.008, .013, length((f - vec2(0., -.03)) * vec2(1.4, 1.)))); if (abs(f.y + .073) < .02 && f.x < .055) sk = mix(vec3(.15,.05,.04), vec3(.95,.91,.8), step(.22, fract(f.x * 62.)) * step(.004, abs(f.y + .073))); } c = mix(sk, mix(vec3(.5,.05,.05), c, smoothstep(.95, 1.12, e)), smoothstep(.78, .86, e)); }
    }
  }
  if (!gl_FrontFacing) { n = -n; if (lay < .5 && uN > 0) c = mix(vec3(.4,.03,.04), vec3(.62,.12,.1), nz); }
  c = shade(c, vW, n, 0.) + c * uGlow;
  gl_FragColor = vec4(fogged(c, vW), 1.);
}`;

const NECK_Y = HEAD_Y - 0.18, qn = new T.Quaternion(), m4 = new T.Matrix4(), va = V(0, 0, 0), vb = V(0, 0, 0), vc = V(0, 0, 0), S1 = V(1, 1, 1);
export class Char {
  constructor(tex, scene, layered, gfx) {
    GEO ||= { full: build(true), skin: build(false) };
    this.mats = REST.map(() => new T.Matrix4()); this.inv = REST.map(() => new T.Matrix4()); this.bone = Array.from({ length: 17 }, () => new T.Matrix4()); this.marks = []; this.c = V(0, 0, 0); this.scene = scene; this.s = 1;
    const four = () => Array.from({ length: MAXM }, () => new T.Vector4());
    this.u = { ...U, uT: { value: tex }, uB: { value: this.bone }, uN: { value: 0 }, uHide: { value: 0 }, uGlow: { value: 0 }, uMA: { value: four() }, uMB: { value: four() } };
    this.mesh = new T.Mesh(layered ? GEO.full : GEO.skin, new T.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, side: layered ? T.DoubleSide : T.FrontSide }));
    this.mesh.frustumCulled = false; scene.add(this.mesh); this.gfx = gfx; gfx?.caster(this.mesh, gfx.depthMat(VERT, { uB: this.u.uB }));
  }
  dispose() { this.gfx?.uncast(this.mesh); this.scene.remove(this.mesh); this.gfx ? this.gfx.retire(this.mesh.material) : this.mesh.material.dispose(); }
  // The box all of it is in, with every limb wherever it points.
  box() { const o = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; this.mats.forEach((m, i) => { const e = m.elements, r = 0.42 * Math.hypot(e[0], e[1], e[2]); for (let k = 0; k < 3; k++) { o[k] = Math.min(o[k], e[12 + k] - r); o[k + 3] = Math.max(o[k + 3], e[12 + k] + r); } }); o[1] = Math.max(0, o[1]); return o; }
  // mark: [part, kind, x, y, z, radius, ax, ay, az] measured on that part
  mark(m) {
    // Chewing on the same spot makes one bite bigger instead of adding another.
    if (m[1] === MK.BITE) { const o = this.marks.find(o => o[1] === MK.BITE && o[0] === m[0] && Math.hypot(o[2] - m[2], o[3] - m[3], o[4] - m[4]) < 0.045); if (o) { o[5] = Math.max(o[5], m[5]); return this.sync(); } }
    if (this.marks.length >= MAXM) { let i = this.marks.findIndex(o => o[1] === MK.BLOOD || o[1] === MK.BRUISE); if (i < 0) i = this.marks.findIndex(o => o[1] === MK.CLAW); if (i < 0) i = this.marks.findIndex(o => o[1] !== MK.SKULL); this.marks.splice(Math.max(0, i), 1); }
    this.marks.push(m); this.sync();
  }
  sync() { this.marks.forEach((m, i) => { va.set(m[2], m[3], m[4]).applyMatrix4(BIND[m[0]]); vb.set(m[6], m[7], m[8]).transformDirection(BIND[m[0]]); this.u.uMA.value[i].set(va.x, va.y, va.z, m[5]); this.u.uMB.value[i].set(vb.x || 0, vb.y || 0, vb.z || 0, (m[0] < 6 ? m[0] : m[0] < 10 ? m[0] - 4 : m[0] - 6) * 16 + m[1]); }); this.u.uN.value = this.marks.length; }
  // Follows the ragdoll.
  pose(pos, rot, s) {
    this.s = s; vc.set(s, s, s);
    for (let i = 0; i < PARTS; i++) { this.mats[i].compose(pos[i], rot[i], vc); this.inv[i].copy(this.mats[i]).invert(); this.bone[i].multiplyMatrices(this.mats[i], IBIND[i]); }
    // The neck turns and leans halfway between the chest and the head, so it bends along instead of wringing. The middle of
    // an arm or a leg does the same between its halves, which makes the fold soft and round.
    va.set(0, NECK_Y - BODY_Y, 0).applyMatrix4(this.mats[1]).add(vb.set(0, NECK_Y - HEAD_Y, 0).applyMatrix4(this.mats[0])).multiplyScalar(0.5); this.bone[12].compose(va, qn.copy(rot[1]).slerp(rot[0], 0.5), vc).multiply(m4.makeTranslation(0, -NECK_Y, 0));
    for (let i = 0; i < 4; i++) this.bone[13 + i].compose(pos[6 + i], qn.copy(rot[2 + i]).slerp(rot[6 + i], 0.5), vc).multiply(IBIND[6 + i]);
    this.c.copy(pos[1]);
  }
  // Ray against every part. Returns { t, t1, part, lp, lp1, ld } with lp and ld in part space.
  ray(o, d, max) {
    va.subVectors(this.c, o); const along = va.dot(d); if (along < -1.4 || along > max + 1.4 || va.lengthSq() - along * along > 1.9) return null;
    let best = null;
    for (let i = 0; i < PARTS; i++) {
      const p = va.copy(o).applyMatrix4(this.inv[i]), e = this.inv[i].elements, r = [e[0] * d.x + e[4] * d.y + e[8] * d.z, e[1] * d.x + e[5] * d.y + e[9] * d.z, e[2] * d.x + e[6] * d.y + e[10] * d.z], l = Math.hypot(...r), n = r.map(v => v / l), O = [p.x, p.y, p.z];
      for (const c of TUBES[i]) { const h = capsule(O, n, c); if (!h || h[1] < 0) continue; const t = Math.max(0, h[0]) / l; if (t < max && (!best || t < best.t)) best = { t, t1: h[1] / l, part: i, lp: O.map((v, q) => v + n[q] * Math.max(0, h[0])), lp1: O.map((v, q) => v + n[q] * h[1]), ld: n }; }
    }
    return best;
  }
  // Closest body part to a world point: { d, part, lp } where lp lies on the surface.
  near(p, only) {
    if (this.c.distanceToSquared(p) > 3) return null; let best = null;
    for (let i = 0; i < PARTS; i++) if (only === undefined || only === i) { const l = va.copy(p).applyMatrix4(this.inv[i]);
      for (const [a, b, r] of TUBES[i]) { const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], q = x * x + y * y + z * z, h = q ? clamp(((l.x - a[0]) * x + (l.y - a[1]) * y + (l.z - a[2]) * z) / q, 0, 1) : 0, c = [a[0] + x * h, a[1] + y * h, a[2] + z * h], u = l.x - c[0], v = l.y - c[1], w = l.z - c[2], n = Math.hypot(u, v, w) || 1e-6, d = Math.max(0, n - r) * this.s; if (!best || d < best.d) best = { d, part: i, lp: [c[0] + u / n * r, c[1] + v / n * r, c[2] + w / n * r], n: [u / n, v / n, w / n] }; } }
    return best;
  }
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
export const DYES = [0xf1efe9, 0x2f3338, 0x7d8791, 0x35527a, 0x7fa3c4, 0x4d6b4a, 0x8a3b36, 0xc9a765];
export const LEGDYES = [0x34445e, 0x2f3135, 0x8a8069, 0x5b6148, 0x6b6e73, 0x5d4636];
export const LOOK = {
  tone: { label: 'Skin', colors: TONES }, fit: { label: 'Outfit', names: ['T-shirt and shorts', 'Dress shirt', 'Suit', 'Hoodie and jeans', 'Flannel and jeans', 'Field jacket', 'Tank top', 'Work vest'] },
  top: { label: 'Top colour', colors: DYES }, legs: { label: 'Bottoms colour', colors: LEGDYES },
  shoe: { label: 'Shoes', names: ['Brown shoes', 'Dress shoes', 'Loafers', 'White sneakers', 'Running shoes', 'High-tops', 'Work boots', 'Rain boots', 'Slippers', 'Barefoot'] },
};
export const LOOK_KEYS = Object.keys(LOOK), optCount = k => (LOOK[k].names || LOOK[k].colors).length;
export const randomLook = () => { const o = {}; for (const k of LOOK_KEYS) o[k] = Math.floor(Math.random() * optCount(k)); return o; };
export const cleanLook = l => { const o = {}; for (const k of LOOK_KEYS) { const v = l && l[k] | 0; o[k] = v >= 0 && v < optCount(k) ? v : 0; } return o; };

// ---- painting. Everything is drawn on the paper doll in metres: x to the wearer's left-right, y up.
function sheet(tone) {
  const e = document.createElement('canvas'); e.width = CW * 2; e.height = CH + FH; const c = e.getContext('2d'); c.fillStyle = css(tone); c.fillRect(0, 0, CW * 2, CH + FH); c.lineCap = c.lineJoin = 'round';
  // side 0 is the front (mirrored so it reads correctly from outside), side 1 the back
  const on = (side, fn) => { c.save(); c.beginPath(); c.rect(side ? CW : 0, 0, CW, CH); c.clip(); c.translate(side ? CW * 1.5 : CW / 2, CH); c.scale(side ? PX : -PX, -PX); fn(c); c.restore(); }, both = fn => { on(0, fn); on(1, fn); };
  return { e, c, on, both };
}
const poly = (c, p, col) => { c.fillStyle = col; c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill(); };
const line = (c, w, col, ...p) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke(); };
const dot = (c, x, y, r, col) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
// A band across both arms between two distances from the shoulder.
const sleeve = (c, a, b, col) => { for (const s of [-1, 1]) { const dx = s * Math.sin(AA), dy = -Math.cos(AA), nx = -dy * s, ny = dx * s, P = (t, w) => [s * SH[0] + dx * t + nx * w, SH[1] + dy * t + ny * w]; poly(c, [P(a, -0.13), P(b, -0.13), P(b, 0.13), P(a, 0.13)], col); } };
const trunk = (c, y0, y1, col) => poly(c, [[-0.24, y0], [0.24, y0], [0.24, y1], [-0.24, y1]], col);
const leg = (c, a, b, col) => { for (const s of [-1, 1]) { const x = t => s * (HIP[0] + Math.sin(LA) * t), y = t => HIP[1] - t; poly(c, [[s * -0.002, y(a)], [x(a) + s * 0.14, y(a)], [x(b) + s * 0.14, y(b)], [s * -0.002, y(b)]], col); } };
const WAIST = 0.735, ARM_END = 0.4, LEG_END = LEG + 0.02;
function folds(c, R, col, area, n) { c.globalAlpha = 0.35; for (let i = 0; i < n; i++) { const [x0, y0, x1, y1] = area, x = R.range(x0, x1), y = R.range(y0, y1), l = R.range(0.03, 0.09); c.strokeStyle = col; c.lineWidth = R.range(0.004, 0.009); c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + R.range(-0.03, 0.03), y - l / 2, x + R.range(-0.02, 0.02), y - l); c.stroke(); } c.globalAlpha = 1; }
function weave(c, e, R, k) { const d = c.getImageData(0, 0, e.width, e.height), a = d.data; for (let i = 0; i < a.length; i += 4) { const x = (i >> 2) % e.width, y = (i >> 2) / e.width | 0, n = (R() - 0.5) * k + ((x ^ y) & 2 ? 1.5 : -1.5); a[i] += n; a[i + 1] += n; a[i + 2] += n; } c.putImageData(d, 0, 0); }

// Shoes are only paint on the foot. Toe at the left, metres from the middle of the foot; the sole is at the bottom.
const SHOES = [
  { up: 0x7a4b2a, sole: 0x3a2a1e, h: 0.017, lace: 0x3d2716, toe: 0x6d4224, seam: 1 }, { up: 0x1d1b1c, sole: 0x0e0d0d, h: 0.013, lace: 0x0b0a0a, cap: 1, shine: 1 }, { up: 0x5a2a22, sole: 0x1f1513, h: 0.013, strap: 1, shine: 1 },
  { up: 0xf0efeb, sole: 0xffffff, h: 0.026, lace: 0xd9d8d4, stripe: 0x3f7a55, heel: 0x3f7a55 }, { up: 0x2f6fb0, sole: 0xf2f2ee, h: 0.03, lace: 0xf2f2ee, stripe: 0xffffff, toe: 0x255a91, heel: 0xe8763a }, { up: 0xa8322f, sole: 0xf3f1ea, h: 0.024, lace: 0xf6f4ee, rub: 0xf3f1ea, dot: 1 },
  { up: 0xb98345, sole: 0x2b2622, h: 0.026, lace: 0x4a3319, toe: 0xa87338, seam: 1 }, { up: 0xd9b52c, sole: 0x3a3a34, h: 0.02, shine: 1, band: 0xb8961c }, { up: 0x6b7280, sole: 0x3c3f45, h: 0.016, open: 1 }, null];
function shoes(S, R, kind, tone) {
  const c = S.c, k = SHOES[kind], B = css(k ? k.up : tone), dk = (h, q) => css(mix(h, q)), view = (x, y, fn) => { c.save(); c.beginPath(); c.rect(x - CW / 2, CH, CW, FH); c.clip(); c.translate(x, y); c.scale(FP * 0.76, FP * 0.875); fn(); c.restore(); }, box = (x0, y0, x1, y1, col) => { c.fillStyle = col; c.fillRect(x0, y0, x1 - x0, y1 - y0); };
  const over = CH + FH / 2, base = CH + FH - 8, X = x => x; // from above: x along the foot, y across; from the side: y down
  if (!k) { // bare toes
    view(CW / 2, over, () => { for (let i = 0; i < 5; i++) { const y = -0.052 + i * 0.026; line(c, 0.003, dk(tone, -0.35), -0.15, y + 0.013, -0.098, y + 0.013); c.fillStyle = dk(tone, 0.35); c.beginPath(); c.ellipse(-0.122, y, 0.007, 0.0075, 0, 0, 7); c.fill(); } }); view(CW * 1.5, base, () => { line(c, 0.003, dk(tone, -0.3), -0.105, -0.02, -0.105, -0.05); box(-0.2, -0.004, 0.2, 0.01, dk(tone, -0.4)); }); return;
  }
  const U = k.up, D = dk(U, -0.3), H = k.h;
  view(CW / 2, over, () => {
    box(-0.2, -0.1, 0.2, 0.1, B); if (k.toe) { c.fillStyle = css(k.toe); c.beginPath(); c.ellipse(-0.145, 0, 0.065, 0.085, 0, 0, 7); c.fill(); } if (k.rub) { c.fillStyle = css(k.rub); c.beginPath(); c.ellipse(-0.15, 0, 0.055, 0.08, 0, 0, 7); c.fill(); }
    if (k.toe || k.rub) { c.strokeStyle = D; c.lineWidth = 0.0025; c.beginPath(); c.ellipse(-0.147, 0, 0.068, 0.088, 0, -1.4, 1.4); c.stroke(); }
    if (k.cap) { line(c, 0.004, dk(U, 0.28), -0.078, -0.1, -0.078, 0.1); line(c, 0.002, '#000', -0.074, -0.1, -0.074, 0.1); for (let y = -0.066; y <= 0.07; y += 0.012) dot(c, -0.083, y, 0.0016, dk(U, 0.4)); }
    if (k.shine) { c.globalAlpha = 0.5; c.fillStyle = dk(U, 0.55); c.beginPath(); c.ellipse(-0.112, -0.02, 0.012, 0.022, 0.2, 0, 7); c.fill(); c.globalAlpha = 1; }
    if (k.strap) { box(-0.055, -0.1, -0.012, 0.1, D); box(-0.045, -0.026, -0.022, 0.026, dk(U, 0.25)); line(c, 0.002, dk(U, 0.35), -0.092, -0.045, -0.105, 0, -0.092, 0.045); }
    if (k.open) { c.fillStyle = css(tone); c.beginPath(); c.ellipse(0.085, 0, 0.075, 0.062, 0, 0, 7); c.fill(); line(c, 0.01, dk(U, 0.3), 0.012, -0.045, 0.006, 0, 0.012, 0.045); }
    if (k.lace !== undefined) { box(-0.066, -0.026, 0.06, 0.026, D); line(c, 0.0028, dk(U, -0.45), 0.06, -0.027, -0.066, -0.027, -0.072, 0, -0.066, 0.027, 0.06, 0.027); for (let i = 0; i < 5; i++) { const x = -0.056 + i * 0.022; line(c, 0.0062, css(k.lace), x, -0.03, x + 0.007, 0.03); line(c, 0.0062, css(k.lace), x + 0.007, -0.03, x, 0.03); } line(c, 0.0055, css(k.lace), 0.045, 0, 0.026, -0.036); line(c, 0.0055, css(k.lace), 0.045, 0, 0.026, 0.036); }
    if (k.heel) box(0.105, -0.1, 0.2, 0.1, css(k.heel));
  });
  view(CW * 1.5, base, () => {
    c.scale(1, 0.55); box(-0.2, -0.16, 0.2, 0.02, B); if (k.toe) { c.fillStyle = css(k.toe); c.beginPath(); c.ellipse(-0.14, -0.01, 0.06, 0.075, 0, 0, 7); c.fill(); } if (k.rub) { c.fillStyle = css(k.rub); c.beginPath(); c.ellipse(-0.143, -0.01, 0.045, 0.06, 0, 0, 7); c.fill(); }
    if (k.heel) poly(c, [[0.1, 0], [0.12, -0.16], [0.2, -0.16], [0.2, 0]], css(k.heel)); if (k.cap) { line(c, 0.004, dk(U, 0.28), -0.078, -0.13, -0.082, 0); line(c, 0.002, '#000', -0.074, -0.13, -0.078, 0); } if (k.strap) poly(c, [[-0.055, -0.13], [-0.012, -0.13], [-0.004, 0], [-0.062, 0]], D);
    if (k.stripe) for (const x of [-0.012, 0.018, 0.048]) line(c, 0.011, css(k.stripe), x, -0.03, x + 0.024, -0.078); if (k.dot) { dot(c, 0.06, -0.065, 0.021, '#f3f1ea'); dot(c, 0.06, -0.065, 0.012, dk(U, -0.2)); }
    if (k.seam) { line(c, 0.0025, D, 0.045, -0.12, 0.028, -0.055, 0.0, -0.045, -0.06, -0.07); line(c, 0.0025, D, 0.095, 0, 0.088, -0.12); } if (k.band) box(-0.2, -H - 0.012, 0.2, -H, css(k.band)); if (k.shine) { c.globalAlpha = 0.35; line(c, 0.006, dk(U, 0.55), -0.12, -0.055, -0.095, -0.066, -0.05, -0.072); c.globalAlpha = 1; } if (k.open) poly(c, [[0.02, -0.16], [0.03, -0.045], [0.2, -0.045], [0.2, -0.16]], css(tone));
    box(-0.2, -H, 0.2, 0.02, css(k.sole)); line(c, 0.0025, dk(k.sole, k.sole > 0x808080 ? -0.25 : 0.3), -0.2, -H, 0.2, -H); if (kind === 1 || kind === 0 || kind === 6) box(0.035, -H * 1.5, 0.045, 0.02, dk(k.sole, -0.3)); if (kind === 6) for (let x = -0.14; x < 0.15; x += 0.018) box(x, -0.008, x + 0.007, 0.02, '#141210');
  });
}
function dress(S, R, fit, topC, legC, tone, shoe) {
  const { on, both } = S, T_ = css(topC), D = css(mix(topC, -0.25)), DD = css(mix(topC, -0.45)), Lt = css(mix(topC, topC > 0xd00000 ? 0.5 : 0.28)), P = css(legC), PD = css(mix(legC, -0.28)), PL = css(mix(legC, 0.18)), skinC = css(tone), W = '#efece4';
  const shorts = fit === 0 || fit === 6;
  both(c => {
    leg(c, -0.16, shorts ? 0.3 : LEG_END, P); trunk(c, 0.5, WAIST + 0.02, P); line(c, 0.006, PD, 0, 0.7, 0, 0.52);
    if (shorts) leg(c, 0.285, 0.302, PD); else leg(c, LEG_END - 0.095, LEG_END - 0.083, PD);
    if (shorts && shoe !== 9) leg(c, shoe === 6 || shoe === 7 ? 9 : LEG_END - 0.17, LEG_END, W);
    folds(c, R, PD, [-0.2, 0.2, 0.2, 0.6], 12);
    trunk(c, WAIST, 1.325, T_); sleeve(c, -0.12, [0.17, ARM_END, ARM_END, ARM_END, ARM_END, ARM_END, -0.02, 0.17][fit], T_); folds(c, R, D, [-0.15, 0.8, 0.15, 1.1], 14); line(c, 0.01, D, -0.2, WAIST + 0.004, 0.2, WAIST + 0.004);
  });
  const belt = (col = '#33291f') => { both(c => trunk(c, WAIST - 0.026, WAIST + 0.004, col)); on(0, c => { c.strokeStyle = '#cdb878'; c.lineWidth = 0.006; c.strokeRect(-0.017, WAIST - 0.024, 0.034, 0.026); }); };
  const pockets = () => { on(0, c => { for (const s of [-1, 1]) line(c, 0.006, PD, s * 0.16, 0.7, s * 0.1, 0.665); }); on(1, c => { for (const s of [-1, 1]) { c.strokeStyle = PD; c.lineWidth = 0.005; c.strokeRect(s * 0.1 - 0.04, 0.59, 0.08, 0.08); } }); };
  const buttons = (col, x = 0, y0 = 0.78, y1 = 1.18) => on(0, c => { line(c, 0.005, D, x, WAIST, x, 1.28); for (let y = y0; y <= y1; y += 0.075) dot(c, x + 0.012, y, 0.0075, col); });
  const collar = (col, edge) => { on(0, c => { poly(c, [[-0.075, 1.32], [0, 1.2], [0.075, 1.32]], skinC); for (const s of [-1, 1]) { poly(c, [[s * 0.1, 1.33], [s * 0.012, 1.215], [s * 0.07, 1.175], [s * 0.125, 1.27]], col); line(c, 0.004, edge, s * 0.012, 1.215, s * 0.07, 1.175, s * 0.125, 1.27); } }); on(1, c => poly(c, [[-0.1, 1.25], [0.1, 1.25], [0.09, 1.34], [-0.09, 1.34]], col)); };
  const neck = r => both(c => { c.fillStyle = D; c.beginPath(); c.ellipse(0, 1.31, r + 0.014, 0.075, 0, 0, 7); c.fill(); c.fillStyle = skinC; c.beginPath(); c.ellipse(0, 1.315, r, 0.062, 0, 0, 7); c.fill(); });
  if (fit === 0) { neck(0.085); both(c => sleeve(c, 0.158, 0.172, D)); on(0, c => { c.strokeStyle = D; c.lineWidth = 0.005; c.strokeRect(0.045, 1.03, 0.075, 0.08); }); }
  if (fit === 1) { collar(Lt, D); buttons(W); belt(); pockets(); both(c => { sleeve(c, ARM_END - 0.06, ARM_END, Lt); sleeve(c, ARM_END - 0.064, ARM_END - 0.058, D); }); on(0, c => { c.strokeStyle = D; c.lineWidth = 0.005; c.strokeRect(0.045, 1.02, 0.075, 0.085); line(c, 0.005, D, 0.045, 1.09, 0.12, 1.09); }); on(1, c => line(c, 0.005, D, -0.18, 1.18, 0.18, 1.18)); }
  if (fit === 2) { on(0, c => { poly(c, [[-0.085, 1.33], [0.085, 1.33], [0.012, 0.93], [-0.012, 0.93]], W); poly(c, [[-0.016, 1.25], [0.016, 1.25], [0.024, 1.0], [0, 0.965], [-0.024, 1.0]], '#7a2b2f'); for (const s of [-1, 1]) { poly(c, [[s * 0.1, 1.34], [s * 0.01, 0.92], [s * 0.085, 1.09], [s * 0.075, 1.13], [s * 0.125, 1.16]], D); line(c, 0.004, DD, s * 0.01, 0.92, s * 0.085, 1.09, s * 0.075, 1.13, s * 0.125, 1.16); poly(c, [[s * 0.07, 0.83], [s * 0.15, 0.83], [s * 0.15, 0.855], [s * 0.07, 0.855]], D); } line(c, 0.005, DD, 0, 0.92, 0, WAIST); dot(c, 0.012, 0.88, 0.009, DD); dot(c, 0.012, 0.81, 0.009, DD); poly(c, [[0.075, 1.1], [0.115, 1.1], [0.11, 1.125], [0.08, 1.125]], W); }); on(1, c => { line(c, 0.005, D, 0, 1.28, 0, WAIST); }); both(c => { sleeve(c, ARM_END - 0.02, ARM_END, W); line(c, 0.004, PL, -0.11, 0.6, -0.13, 0.1); line(c, 0.004, PL, 0.11, 0.6, 0.13, 0.1); }); }
  if (fit === 3) { neck(0.07); on(0, c => { poly(c, [[-0.11, 0.76], [0.11, 0.76], [0.085, 0.9], [-0.085, 0.9]], D); line(c, 0.007, W, -0.035, 1.25, -0.04, 1.1); line(c, 0.007, W, 0.035, 1.25, 0.042, 1.13); }); on(1, c => { c.fillStyle = D; c.beginPath(); c.ellipse(0, 1.23, 0.125, 0.1, 0, 0, 7); c.fill(); c.fillStyle = DD; c.beginPath(); c.ellipse(0, 1.28, 0.08, 0.045, 0, 0, 7); c.fill(); }); both(c => { sleeve(c, ARM_END - 0.05, ARM_END, D); trunk(c, WAIST, WAIST + 0.035, D); }); pockets(); }
  if (fit === 4) { both(c => { c.save(); c.globalAlpha = 0.55; for (let x = -0.62; x < 0.62; x += 0.075) line(c, 0.026, DD, x, 0.76, x, 1.4); for (let y = 0.79; y < 1.35; y += 0.075) line(c, 0.026, DD, -0.62, y, 0.62, y); c.globalAlpha = 0.6; for (let x = -0.58; x < 0.62; x += 0.075) line(c, 0.005, Lt, x, 0.76, x, 1.4); for (let y = 0.827; y < 1.35; y += 0.075) line(c, 0.005, Lt, -0.62, y, 0.62, y); c.restore(); }); collar(D, DD); buttons(W); pockets(); belt(); both(c => { trunk(c, 0.5, WAIST - 0.026, P); leg(c, 0.05, LEG_END - 0.085, P); line(c, 0.006, PD, 0, 0.7, 0, 0.52); folds(c, R, PL, [-0.18, 0.2, 0.18, 0.5], 10); }); pockets(); }
  if (fit === 5) { collar(D, DD); on(0, c => { line(c, 0.012, DD, 0, WAIST, 0, 1.24); for (const s of [-1, 1]) for (const [y, h] of [[1.0, 0.085], [0.79, 0.1]]) { poly(c, [[s * 0.045, y], [s * 0.145, y], [s * 0.145, y + h], [s * 0.045, y + h]], D); poly(c, [[s * 0.04, y + h * 0.68], [s * 0.15, y + h * 0.68], [s * 0.15, y + h], [s * 0.04, y + h]], css(mix(topC, -0.35))); dot(c, s * 0.095, y + h * 0.78, 0.006, '#cdb878'); } }); both(c => { sleeve(c, ARM_END - 0.045, ARM_END, D); for (const s of [-1, 1]) { const x = s * 0.155; poly(c, [[x - 0.045, 0.29], [x + 0.045, 0.29], [x + 0.045, 0.4], [x - 0.045, 0.4]], PD); line(c, 0.005, css(mix(legC, -0.45)), x - 0.045, 0.37, x + 0.045, 0.37); } }); belt('#4b4334'); on(1, c => { line(c, 0.022, '#4b4334', -0.12, 1.3, -0.1, 0.76); line(c, 0.022, '#4b4334', 0.12, 1.3, 0.1, 0.76); }); }
  if (fit === 6) { both(c => { for (const s of [-1, 1]) poly(c, [[s * 0.3, 1.4], [s * 0.13, 1.4], [s * 0.115, 1.2], [s * 0.15, 1.06], [s * 0.3, 1.02]], skinC); c.fillStyle = skinC; c.beginPath(); c.ellipse(0, 1.33, 0.085, 0.13, 0, 0, 7); c.fill(); line(c, 0.007, D, -0.085, 1.33, -0.06, 1.24, 0, 1.2, 0.06, 1.24, 0.085, 1.33); }); }
  if (fit === 7) { neck(0.08); both(c => { for (const s of [-1, 1]) poly(c, [[s * 0.25, WAIST], [s * 0.035, WAIST], [s * 0.05, 1.18], [s * 0.1, 1.36], [s * 0.19, 1.33], [s * 0.215, 1.15], [s * 0.25, 1.0]], '#d8762b'); line(c, 0.03, '#e9e6d2', -0.25, 0.86, -0.04, 0.86); line(c, 0.03, '#e9e6d2', 0.04, 0.86, 0.25, 0.86); line(c, 0.024, '#e9e6d2', -0.13, 1.35, -0.12, 0.88); line(c, 0.024, '#e9e6d2', 0.13, 1.35, 0.12, 0.88); }); on(1, c => { poly(c, [[-0.06, WAIST], [0.06, WAIST], [0.06, 1.2], [-0.06, 1.2]], '#d8762b'); line(c, 0.03, '#e9e6d2', -0.1, 0.86, 0.1, 0.86); }); belt(); pockets(); }
  both(c => poly(c, [[-0.2, 1.32], [0.2, 1.32], [0.2, 1.75], [-0.2, 1.75]], skinC));
}
const hands = (c, tone) => { for (const s of [-1, 1]) dot(c, s * (SH[0] + Math.sin(AA) * HAND), SH[1] - Math.cos(AA) * HAND, HAND_R + 0.012, css(tone)); };
const eyes = (c, x, y, r) => { for (const s of [-1, 1]) { c.fillStyle = '#232629'; c.beginPath(); c.ellipse(s * x, HEAD_Y + y, r, r * 1.18, 0, 0, 7); c.fill(); } };
// A serious mouth: one flat brush stroke, corners a touch lower than the middle.
const mouth = (c, col) => { const y = HEAD_Y - 0.056; c.strokeStyle = col; c.lineWidth = 0.0095; c.beginPath(); c.moveTo(-0.033, y - 0.004); c.quadraticCurveTo(0, y + 0.004, 0.033, y - 0.004); c.stroke(); };
const texOf = e => { const t = new T.CanvasTexture(e); t.flipY = false; t.colorSpace = T.NoColorSpace; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.anisotropy = 4; return t; };

export function paintPlayer(lk) {
  const tone = TONES[lk.tone], S = sheet(tone), R = rng(77);
  dress(S, R, lk.fit, DYES[lk.top], LEGDYES[lk.legs], tone, lk.shoe); shoes(S, R, lk.shoe, tone); S.both(c => hands(c, tone)); S.on(0, c => { eyes(c, 0.054, 0.042, 0.0205); mouth(c, css(mix(tone, -0.72))); }); weave(S.c, S.e, R, 7); return texOf(S.e);
}
export function paintZombie(seed) {
  const R = rng(seed * 991 + 5), tone = R.pick([0xb7d79a, 0xa9d8b0, 0xc3dca0, 0x9fd2a8, 0xb0d6a4]), S = sheet(tone), { on, both } = S, dirt = css(mix(tone, -0.2)), dark = css(mix(tone, -0.38)), kind = [9, 1, 1, 9, 0, 0, 9, 9][seed % 8] /* half go barefoot, the rest wear brown or black shoes */;
  dress(S, R, seed % 8, mix(R.pick([0xe4e0d6, 0x7d8791, 0x4a6584, 0x7a3f3a, 0x5d7458, 0xa08c62]), -0.14), mix(R.pick(LEGDYES), -0.1), tone, kind); shoes(S, R, kind, tone);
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
