// Characters: a sphere head, a block body, short arms ending in small spheres, stubby legs.
// Every wound is a "mark" stored in the space of one body part and drawn by the shader:
// holes and bites cut through the skin, flesh and bone layers, the rest is painted on.
import { T, U, LIT } from './gfx.js';
import { rng, clamp } from './util.js';

export const PART = { HEAD: 0, BODY: 1, ARML: 2, ARMR: 3, LEGL: 4, LEGR: 5 };
export const MK = { HOLE: 0, BITE: 1, BULLET: 2, SLASH: 3, BRUISE: 4, BLOOD: 5, SKULL: 6 };
export const HEAD_R = 0.27, SH_Y = 1.13, SH_X = 0.385, HAND_Z = -0.44, MAXM = 28;
// Hit boxes per part: centre and half size. The head is a sphere.
export const HB = [[0, 0, 0, HEAD_R, HEAD_R, HEAD_R], [0, 0, 0, 0.3, 0.36, 0.17], [0, 0, -0.27, 0.1, 0.1, 0.29], [0, 0, -0.27, 0.1, 0.1, 0.29], [0, -0.25, 0, 0.11, 0.26, 0.12], [0, -0.25, 0, 0.11, 0.26, 0.12]];

// ---- texture atlas, 512 x 512 pixels
const A = { head: [0, 0, 256, 256], skull: [256, 0, 256, 256], front: [0, 256, 128, 128], back: [128, 256, 128, 128], side: [256, 256, 64, 128], top: [320, 256, 64, 64], arm: [0, 384, 128, 128], hand: [128, 384, 64, 64], leg: [256, 384, 128, 128] };

let GEO;
function buildGeo(layers) {
  const pos = [], nor = [], uv = [], pl = [], idx = [];
  const vert = (p, n, u, part, lay) => { pos.push(...p); nor.push(...n); uv.push(u[0] / 512, u[1] / 512); pl.push(part, lay); return pos.length / 3 - 1; };
  const quad = (a, b, c, d) => idx.push(a, b, c, a, c, d);
  const sphere = (c, r, rect, part, lay, nw = 24, nh = 16) => {
    const base = pos.length / 3;
    for (let j = 0; j <= nh; j++) for (let i = 0; i <= nw; i++) {
      const v = j / nh, th = v * Math.PI, ang = (0.5 - i / nw) * 2 * Math.PI, s = Math.sin(th);
      const n = [s * Math.sin(ang), Math.cos(th), -s * Math.cos(ang)];
      vert([c[0] + n[0] * r, c[1] + n[1] * r, c[2] + n[2] * r], n, [rect[0] + 1 + i / nw * (rect[2] - 2), rect[1] + 1 + v * (rect[3] - 2)], part, lay);
    }
    for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) { const a = base + j * (nw + 1) + i, b = a + nw + 1; quad(a, b, b + 1, a + 1); }
  };
  // rects: front(-z) back(+z) right(+x) left(-x) top bottom
  const block = (c, h, rects, part, lay) => {
    const F = [[[1, 1, -1], [-1, 1, -1], [-1, -1, -1], [1, -1, -1], [0, 0, -1]], [[-1, 1, 1], [1, 1, 1], [1, -1, 1], [-1, -1, 1], [0, 0, 1]], [[1, 1, 1], [1, 1, -1], [1, -1, -1], [1, -1, 1], [1, 0, 0]], [[-1, 1, -1], [-1, 1, 1], [-1, -1, 1], [-1, -1, -1], [-1, 0, 0]], [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1], [0, 1, 0]], [[-1, -1, 1], [1, -1, 1], [1, -1, -1], [-1, -1, -1], [0, -1, 0]]];
    F.forEach((f, k) => {
      const r = rects[k], t = [[0, 0], [1, 0], [1, 1], [0, 1]];
      const v = [0, 1, 2, 3].map(i => vert([c[0] + f[i][0] * h[0], c[1] + f[i][1] * h[1], c[2] + f[i][2] * h[2]], f[4], [r[0] + 0.5 + t[i][0] * (r[2] - 1), r[1] + 0.5 + t[i][1] * (r[3] - 1)], part, lay));
      quad(v[0], v[3], v[2], v[1]);
    });
  };
  const strip = (r, i) => [r[0] + i * r[2] / 4, r[1], r[2] / 4, r[3]], cap = (r, v) => [r[0] + 4, r[1] + v * r[3], 8, 4];
  // tube along -z (arms)
  const tube = (z0, z1, r, rect, part, lay, n = 10) => {
    const base = pos.length / 3;
    for (let j = 0; j < 2; j++) for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, x = Math.cos(a), y = Math.sin(a); vert([x * r, y * r, j ? z1 : z0], [x, y, 0], [rect[0] + 1 + i / n * (rect[2] - 2), rect[1] + 1 + j * (rect[3] - 2)], part, lay); }
    for (let i = 0; i < n; i++) quad(base + i, base + n + 1 + i, base + n + 2 + i, base + i + 1);
  };
  sphere([0, 0, 0], HEAD_R, A.head, 0, 0);
  block([0, 0, 0], [0.3, 0.36, 0.17], [A.front, A.back, A.side, A.side, A.top, A.top], 1, 0);
  for (const p of [2, 3]) { sphere([0, 0, 0], 0.092, strip(A.arm, 0).map((v, i) => i === 3 ? 10 : v), p, 0, 10, 8); tube(0, -0.4, 0.088, A.arm, p, 0); sphere([0, 0, HAND_Z], 0.112, A.hand, p, 0, 14, 10); }
  for (const p of [4, 5]) block([0, -0.25, 0], [0.105, 0.25, 0.115], [0, 1, 2, 3].map(i => strip(A.leg, i)).concat([cap(A.leg, 0), cap(A.leg, 0.95)]), p, 0);
  if (layers) {
    const r = A.top;
    sphere([0, 0, 0], HEAD_R * 0.9, r, 0, 1); sphere([0, 0, 0], HEAD_R * 0.8, A.skull, 0, 2);
    block([0, 0, 0], [0.262, 0.322, 0.132], Array(6).fill(r), 1, 1);
    block([0, 0, 0.05], [0.035, 0.33, 0.035], Array(6).fill(r), 1, 2);
    for (let i = 0; i < 4; i++) block([0, 0.24 - i * 0.12, 0], [0.225, 0.026, 0.105], Array(6).fill(r), 1, 2);
    for (const p of [2, 3]) { tube(0.02, -0.4, 0.068, r, p, 1, 8); sphere([0, 0, HAND_Z], 0.09, r, p, 1, 10, 8); tube(0.04, -0.46, 0.028, r, p, 2, 6); }
    for (const p of [4, 5]) { block([0, -0.25, 0], [0.082, 0.24, 0.09], Array(6).fill(r), p, 1); block([0, -0.25, 0], [0.032, 0.25, 0.032], Array(6).fill(r), p, 2); }
  }
  const g = new T.BufferGeometry();
  const at = (n, a, s) => g.setAttribute(n, new T.BufferAttribute(new Float32Array(a), s));
  at('position', pos, 3); at('normal', nor, 3); at('uv', uv, 2); at('pl', pl, 2); g.setIndex(idx);
  return g;
}

const VERT = `attribute vec2 pl; uniform mat4 uB[6]; varying vec3 vL, vW, vN; varying vec2 vUv, vP;
void main(){ mat4 m = pl.x < .5 ? uB[0] : pl.x < 1.5 ? uB[1] : pl.x < 2.5 ? uB[2] : pl.x < 3.5 ? uB[3] : pl.x < 4.5 ? uB[4] : uB[5];
  vL = position; vP = pl; vUv = uv; vec4 w = m * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAG = LIT + /* glsl */`
#define NM ${MAXM}
uniform sampler2D uT; uniform vec4 uMA[NM], uMB[NM]; uniform int uN; uniform float uHide, uGlow;
varying vec3 vL, vW, vN; varying vec2 vUv, vP;
void main(){
  float part = floor(vP.x + .5), lay = floor(vP.y + .5);
  if (uHide > .5 && part < .5) discard;
  vec3 n = normalize(vN); vec3 c = texture2D(uT, vUv).rgb;
  float nz = vn(vL.xy * 34. + vL.z * 27.) * .6 + vn(vL.zy * 71. + vL.x * 40.) * .4;
  if (lay > 1.5) { if (part > .5) c = vec3(.88,.83,.7) * (.85 + .25 * nz); }
  else if (lay > .5) c = mix(vec3(.62,.07,.07), vec3(.82,.24,.2), nz);
  for (int i = 0; i < NM; i++) {
    if (i >= uN) break;
    vec4 a = uMA[i], b = uMB[i]; float mp = floor(b.w / 16.), k = b.w - mp * 16.;
    if (abs(mp - part) > .5) continue;
    vec3 d = vL - a.xyz; float r = a.w, L = length(d);
    if (k < .5) { vec3 q = d - dot(d, b.xyz) * b.xyz; float e = length(q) * (1. + .5 * (nz - .5)); if (e < r) discard; c = mix(mix(vec3(.26,.0,.01), vec3(.6,.05,.05), nz), c, smoothstep(r * 1.15, r * (1.6 + nz), e)); }
    else if (k < 1.5) { float e = L * (1. + .7 * (nz - .5)); if (lay < 1.5 && e < r * (lay < .5 ? 1. : .68)) discard; if (lay < .5) c = mix(vec3(.4,.02,.02), c, smoothstep(r * 1.02, r * (1.25 + .5 * nz), e)); }
    else if (lay < .5) {
      if (k < 2.5) { float s = L * (1. + .8 * (nz - .5)); c = mix(vec3(.5,.03,.03), c, smoothstep(r * 1.4, r * 2.4, s)); c = mix(vec3(.05,.0,.0), c, smoothstep(r * .75, r, L)); }
      else if (k < 3.5) { float t = dot(d, b.xyz); float w = r * .3 * max(0., 1. - t * t / (r * r)); float e = length(d - t * b.xyz) + (nz - .5) * .012; c = mix(vec3(.55,.05,.05), c, smoothstep(w, w + .022, e)); c = mix(vec3(.16,.0,.0), c, smoothstep(w * .35, w * .55, e)); c = mix(c, vec3(.86,.8,.66), (1. - smoothstep(0., w * .16, e)) * step(.4, w / (r * .3))); }
      else if (k < 4.5) { float e = L / r + (nz - .5) * .3; c = mix(c, c * vec3(.5,.36,.55) + vec3(.05,.0,.07), .85 * (1. - smoothstep(.45, 1., e))); c = mix(c, vec3(.36,.05,.12), .5 * (1. - smoothstep(.1, .45, e))); }
      else if (k < 5.5) { vec3 q = d; if (q.y < 0.) q.y *= .45; float e = length(q) / r + (nz - .5) * 1.1; c = mix(vec3(.47,.03,.03) * (.8 + .3 * nz), c, smoothstep(.55, .68, e)); }
      else { float e = L / r + (nz - .5) * .55; vec3 sk = texture2D(uT, vUv + vec2(.5, 0.)).rgb; c = mix(sk, mix(vec3(.5,.05,.05), c, smoothstep(.95, 1.12, e)), smoothstep(.78, .86, e)); }
    }
  }
  if (!gl_FrontFacing) { n = -n; if (lay < .5) c = mix(vec3(.4,.03,.04), vec3(.62,.12,.1), nz) ; }
  c = shade(c, vW, n, 0.) + c * uGlow;
  gl_FragColor = vec4(fogged(c, vW), 1.);
}`;

const m4 = new T.Matrix4(), q4 = new T.Quaternion(), eu = new T.Euler(0, 0, 0, 'YXZ'), va = new T.Vector3(), vb = new T.Vector3(), one = new T.Vector3(1, 1, 1);
const local = (x, y, z, rx, ry, rz, sz = 1) => { eu.set(rx, ry, rz); return m4.compose(va.set(x, y, z), q4.setFromEuler(eu), vb.set(1, 1, sz)); };

export class Char {
  constructor(tex, scene, layered) {
    GEO ||= { full: buildGeo(true), skin: buildGeo(false) };
    this.mats = Array.from({ length: 6 }, () => new T.Matrix4()); this.inv = this.mats.map(() => new T.Matrix4());
    this.base = new T.Matrix4(); this.marks = []; this.c = new T.Vector3(); this.scene = scene;
    this.u = { ...U, uT: { value: tex }, uB: { value: this.mats }, uN: { value: 0 }, uHide: { value: 0 }, uGlow: { value: 0 }, uMA: { value: Array.from({ length: MAXM }, () => new T.Vector4()) }, uMB: { value: Array.from({ length: MAXM }, () => new T.Vector4()) } };
    this.mesh = new T.Mesh(layered ? GEO.full : GEO.skin, new T.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, side: layered ? T.DoubleSide : T.FrontSide }));
    this.mesh.frustumCulled = false; scene.add(this.mesh);
  }
  dispose() { this.scene.remove(this.mesh); this.mesh.material.dispose(); }
  // mark: [part, kind, x, y, z, radius, ax, ay, az]
  mark(m) {
    if (this.marks.length >= MAXM) { let i = this.marks.findIndex(o => o[1] === MK.BLOOD || o[1] === MK.BRUISE); if (i < 0) i = this.marks.findIndex(o => o[1] !== MK.SKULL); this.marks.splice(Math.max(0, i), 1); }
    this.marks.push(m); this.sync();
  }
  sync() { this.marks.forEach((m, i) => { this.u.uMA.value[i].set(m[2], m[3], m[4], m[5]); this.u.uMB.value[i].set(m[6], m[7], m[8], m[0] * 16 + m[1]); }); this.u.uN.value = this.marks.length; }
  // s: { x, z, yaw, scale, phase, move, lean, look, arms:[{y,p,ext},{...}], tilt }
  pose(s) {
    const B = this.base.compose(va.set(s.x, s.y || 0, s.z), q4.setFromAxisAngle(vb.set(0, 1, 0), s.yaw), one.set(s.scale || 1, s.scale || 1, s.scale || 1)); one.set(1, 1, 1);
    const bob = Math.abs(Math.sin(s.phase)) * 0.035 * s.move, l = s.lean || 0, t = s.tilt || 0, sw = Math.sin(s.phase) * 0.75 * s.move;
    this.mats[0].multiplyMatrices(B, local(Math.sin(t) * -0.9, 1.47 + bob, -Math.sin(l) * 0.75, s.look || 0, 0, t));
    this.mats[1].multiplyMatrices(B, local(Math.sin(t) * -0.35, 0.86 + bob, -Math.sin(l) * 0.3, -l, 0, t));
    for (let i = 0; i < 2; i++) {
      const a = s.arms[i];
      this.mats[2 + i].multiplyMatrices(B, local((i ? 1 : -1) * SH_X - Math.sin(t) * 0.6, SH_Y + bob, -Math.sin(l) * 0.5, a.p, a.y, 0, 1 + (a.ext || 0)));
      this.mats[4 + i].multiplyMatrices(B, local((i ? 1 : -1) * 0.15, 0.5, 0, i ? sw : -sw, 0, 0));
    }
    this.done();
  }
  done() { for (let i = 0; i < 6; i++) this.inv[i].copy(this.mats[i]).invert(); this.c.setFromMatrixPosition(this.mats[1]); }
  // Ray against every part. Returns { t, t1, part, lp, ld } with lp and ld in part space.
  ray(o, d, max) {
    va.subVectors(this.c, o); const along = va.dot(d);
    if (along < -1.2 || along > max + 1.2 || va.lengthSq() - along * along > 1.7) return null;
    let best = null;
    for (let i = 0; i < 6; i++) {
      // Keep the direction unnormalised so the ray parameter stays in world metres.
      const lo = va.copy(o).applyMatrix4(this.inv[i]), e = this.inv[i].elements, h = HB[i]; let a = 0, b = 1e9;
      const ld = vb.set(e[0] * d.x + e[4] * d.y + e[8] * d.z, e[1] * d.x + e[5] * d.y + e[9] * d.z, e[2] * d.x + e[6] * d.y + e[10] * d.z);
      if (i === 0) {
        const Q = ld.lengthSq(), B = lo.dot(ld) / Q, q = B * B - (lo.lengthSq() - HEAD_R * HEAD_R) / Q; if (q < 0) continue; const r = Math.sqrt(q); a = -B - r; b = -B + r; if (b < 0) continue; a = Math.max(0, a);
      } else {
        let miss = false;
        for (const [p, v, c, e] of [[lo.x, ld.x, h[0], h[3]], [lo.y, ld.y, h[1], h[4]], [lo.z, ld.z, h[2], h[5]]]) {
          if (Math.abs(v) < 1e-9) { if (Math.abs(p - c) > e) miss = true; continue; }
          let t0 = (c - e - p) / v, t1 = (c + e - p) / v; if (t0 > t1) [t0, t1] = [t1, t0]; a = Math.max(a, t0); b = Math.min(b, t1);
        }
        if (miss || a > b) continue;
      }
      if (a < max && (!best || a < best.t)) { const n = ld.length(); best = { t: a, t1: b, part: i, lp: [lo.x + ld.x * a, lo.y + ld.y * a, lo.z + ld.z * a], lp1: [lo.x + ld.x * b, lo.y + ld.y * b, lo.z + ld.z * b], ld: [ld.x / n, ld.y / n, ld.z / n] }; }
    }
    return best;
  }
  // Closest body part to a world point: { d, part, lp } where lp lies on the surface.
  near(p) {
    if (this.c.distanceToSquared(p) > 2.6) return null;
    let best = null;
    for (let i = 0; i < 6; i++) {
      const l = va.copy(p).applyMatrix4(this.inv[i]), h = HB[i]; let q, d;
      if (i === 0) { const n = l.length() || 1; d = Math.max(0, n - HEAD_R); q = [l.x / n * HEAD_R, l.y / n * HEAD_R, l.z / n * HEAD_R]; }
      else {
        q = [clamp(l.x, h[0] - h[3], h[0] + h[3]), clamp(l.y, h[1] - h[4], h[1] + h[4]), clamp(l.z, h[2] - h[5], h[2] + h[5])]; d = Math.hypot(l.x - q[0], l.y - q[1], l.z - q[2]);
        if (d === 0) { const f = i === 1 ? 2 : 0; q[f] = l[f ? 'z' : 'x'] < h[f] ? h[f] - h[f + 3] : h[f] + h[f + 3]; }
      }
      if (!best || d < best.d) best = { d, part: i, lp: q };
    }
    return best;
  }
  world(part, lp) { return new T.Vector3(lp[0], lp[1], lp[2]).applyMatrix4(this.mats[part]); }
}

// ---- customisation
const css = h => '#' + h.toString(16).padStart(6, '0');
const mix = (h, k) => { const f = v => clamp(Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k), 0, 255); return (f(h >> 16 & 255) << 16) | (f(h >> 8 & 255) << 8) | f(h & 255); };
export const TONES = [0xf6d3b3, 0xe9b98f, 0xd29a6b, 0xa9713f, 0x7a4b2a, 0x4e2f1d, 0x8fc4e8, 0x9ad18b, 0xc9a3e0, 0xf2e15c, 0xe8e6e0, 0x8d9298];
export const DYES = [0xd8432f, 0xe88a2d, 0xf0c53a, 0x5fa24a, 0x2f8f86, 0x2f6fb5, 0x4b4a9c, 0xa1488f, 0xf0ede4, 0x9a9da0, 0x3a3d43, 0x7b5232];
export const LOOK = {
  tone: { label: 'Skin colour', colors: TONES }, skin: { label: 'Skin texture', names: ['Plain', 'Freckles', 'Scars', 'War paint', 'Tiger', 'Camo', 'Stone', 'Robot'] },
  face: { label: 'Face', names: ['Calm', 'Happy', 'Angry', 'Scared', 'Tired', 'Shades', 'Mask'] },
  hair: { label: 'Hair and hats', names: ['None', 'Short', 'Long', 'Mohawk', 'Beanie', 'Cap', 'Headband', 'Bun cut'] }, hairC: { label: 'Hair colour', colors: DYES },
  shirt: { label: 'Top', names: ['T-shirt', 'Hoodie', 'Stripes', 'Plaid', 'Suit', 'Work vest', 'Jersey', 'Overalls', 'Tank top'] }, shirtC: { label: 'Top colour', colors: DYES },
  pants: { label: 'Bottoms', names: ['Trousers', 'Jeans', 'Shorts', 'Cargo', 'Tracksuit'] }, pantsC: { label: 'Bottoms colour', colors: DYES },
  shoeC: { label: 'Shoe colour', colors: DYES }, glove: { label: 'Hands', names: ['Bare', 'Gloves', 'Wraps'] },
};
export const LOOK_KEYS = Object.keys(LOOK);
export const optCount = k => (LOOK[k].names || LOOK[k].colors).length;
export const randomLook = () => { const o = {}; for (const k of LOOK_KEYS) o[k] = Math.floor(Math.random() * optCount(k)); return o; };
export const cleanLook = l => { const o = {}; for (const k of LOOK_KEYS) { const v = l && l[k] | 0; o[k] = v >= 0 && v < optCount(k) ? v : 0; } return o; };

function skinFill(c, R, tone, skin, [x, y, w, h]) {
  c.fillStyle = css(tone); c.fillRect(x, y, w, h);
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  const dot = (n, col, a, b) => { c.fillStyle = col; for (let i = 0; i < n; i++) { c.beginPath(); c.arc(x + R() * w, y + R() * h, R.range(a, b), 0, 7); c.fill(); } };
  const area = w * h / 65536;
  if (skin === 1) dot(170 * area, css(mix(tone, -0.28)), 1, 2.4);
  if (skin === 2) { c.strokeStyle = css(mix(tone, 0.4)); c.lineWidth = 3; for (let i = 0; i < 9 * area + 2; i++) { const a = x + R() * w, b = y + R() * h; c.beginPath(); c.moveTo(a, b); c.lineTo(a + R.range(-26, 26), b + R.range(10, 30)); c.stroke(); } }
  if (skin === 3) { c.fillStyle = '#2b2d31'; for (let i = 0; i < h; i += 44) c.fillRect(x, y + i + 22, w, 9); c.fillStyle = '#d8432f'; for (let i = 0; i < h; i += 44) c.fillRect(x, y + i + 33, w, 4); }
  if (skin === 4) { c.fillStyle = css(mix(tone, -0.62)); for (let i = 0; i < h; i += 24) for (let j = 0; j < w; j += 64) { c.beginPath(); c.moveTo(x + j + (i % 48), y + i); c.lineTo(x + j + 40 + (i % 48), y + i + 7); c.lineTo(x + j + (i % 48), y + i + 11); c.fill(); } }
  if (skin === 5) for (const col of [mix(tone, -0.45), 0x5c6b3c, 0x3d4a30]) dot(26 * area, css(col), 8, 20);
  if (skin === 6) { dot(90 * area, css(mix(tone, -0.18)), 3, 9); c.strokeStyle = css(mix(tone, -0.5)); c.lineWidth = 2; for (let i = 0; i < 12 * area + 1; i++) { let a = x + R() * w, b = y + R() * h; c.beginPath(); c.moveTo(a, b); for (let k = 0; k < 4; k++) c.lineTo(a += R.range(-14, 14), b += R.range(4, 14)); c.stroke(); } }
  if (skin === 7) { c.strokeStyle = css(mix(tone, -0.45)); c.lineWidth = 2; for (let i = 0; i < w; i += 42) for (let j = 0; j < h; j += 42) { c.strokeRect(x + i, y + j, 42, 42); c.fillStyle = css(mix(tone, -0.45)); c.fillRect(x + i + 5, y + j + 5, 4, 4); c.fillRect(x + i + 33, y + j + 33, 4, 4); } }
  c.restore();
}
const canvas = () => { const e = document.createElement('canvas'); e.width = e.height = 512; return e; };
const texOf = e => { const t = new T.CanvasTexture(e); t.flipY = false; t.colorSpace = T.NoColorSpace; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; return t; };

function paintSkull(c) {
  const [x, y] = A.skull, cx = x + 128;
  c.fillStyle = '#e4dcc3'; c.fillRect(x, y, 256, 256); c.fillStyle = '#cdbf9c'; for (let i = 0; i < 26; i++) c.fillRect(x + (i * 73) % 250, y + (i * 41) % 250, 12, 3);
  c.fillStyle = '#1c0f0d'; for (const s of [-1, 1]) { c.beginPath(); c.ellipse(cx + s * 25, y + 116, 15, 17, 0, 0, 7); c.fill(); }
  c.beginPath(); c.moveTo(cx, y + 130); c.lineTo(cx + 9, y + 147); c.lineTo(cx - 9, y + 147); c.fill();
  c.fillRect(cx - 34, y + 158, 68, 26); c.fillStyle = '#f3ecd6'; for (let i = 0; i < 7; i++) { c.fillRect(cx - 32 + i * 9.4, y + 159, 7.4, 11); c.fillRect(cx - 32 + i * 9.4, y + 172, 7.4, 11); }
  c.strokeStyle = '#8f7f5e'; c.lineWidth = 2; c.beginPath(); c.moveTo(cx - 40, y + 70); c.lineTo(cx - 20, y + 82); c.lineTo(cx + 6, y + 68); c.lineTo(cx + 30, y + 80); c.stroke();
}

export function paintPlayer(lk) {
  const e = canvas(), c = e.getContext('2d'), R = rng(77), tone = TONES[lk.tone], S = DYES[lk.shirtC], P = DYES[lk.pantsC], H = DYES[lk.hairC], SC = css(S), dark = css(mix(S, -0.3)), light = css(mix(S, 0.35));
  for (const k of ['head', 'arm', 'hand', 'leg', 'front', 'back', 'side']) skinFill(c, R, tone, lk.skin, A[k]);
  paintSkull(c);
  // face: centre of the head cell looks forward
  const cx = 128, ink = '#23211f', eye = (dx, y, w, h, pup = 5) => { c.fillStyle = '#fff'; c.beginPath(); c.ellipse(cx + dx, y, w, h, 0, 0, 7); c.fill(); c.fillStyle = ink; c.beginPath(); c.arc(cx + dx, y + 1, pup, 0, 7); c.fill(); };
  const line = (w, col, ...p) => { c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke(); };
  const mouth = (y, a, b, flip) => { c.strokeStyle = ink; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.arc(cx, y, a, flip ? Math.PI + b : b, flip ? -b : Math.PI - b); c.stroke(); };
  const f = lk.face;
  if (f === 5) { c.fillStyle = '#17181b'; c.fillRect(cx - 44, 102, 88, 8); for (const s of [-1, 1]) { c.beginPath(); c.roundRect(cx + s * 22 - 17, 102, 34, 25, 8); c.fill(); } mouth(140, 16, 0.6); }
  else {
    const h = f === 3 ? 14 : f === 4 ? 5 : 10; eye(-22, 114, 10, h, f === 3 ? 3 : 5); eye(22, 114, 10, h, f === 3 ? 3 : 5);
    if (f === 2) { line(5, ink, cx - 36, 93, cx - 12, 102); line(5, ink, cx + 36, 93, cx + 12, 102); mouth(166, 15, 0.5, true); }
    else if (f === 1) { c.fillStyle = '#7a2320'; c.beginPath(); c.arc(cx, 144, 18, 0, Math.PI); c.fill(); c.fillStyle = '#fff'; c.fillRect(cx - 15, 144, 30, 5); }
    else if (f === 3) { c.fillStyle = '#4a1715'; c.beginPath(); c.ellipse(cx, 156, 9, 13, 0, 0, 7); c.fill(); }
    else if (f === 4) { line(3, css(mix(tone, -0.35)), cx - 31, 124, cx - 14, 125); line(3, css(mix(tone, -0.35)), cx + 31, 124, cx + 14, 125); line(4, ink, cx - 11, 153, cx + 11, 153); }
    else if (f === 0) mouth(142, 14, 0.75);
    if (f === 6) { c.fillStyle = '#dfe9ea'; c.beginPath(); c.roundRect(cx - 40, 132, 80, 46, 12); c.fill(); line(4, '#b5c8ca', cx - 80, 138, cx - 40, 142); line(4, '#b5c8ca', cx + 80, 138, cx + 40, 142); line(2, '#b5c8ca', cx - 30, 146, cx + 30, 146); line(2, '#b5c8ca', cx - 30, 158, cx + 30, 158); }
  }
  const h = lk.hair, hc = css(H), wrap = (y0, y1) => c.fillRect(0, y0, 256, y1 - y0); c.fillStyle = hc;
  const sides = y => { c.fillRect(0, 0, 66, y); c.fillRect(190, 0, 66, y); };
  if (h === 1) { wrap(0, 66); sides(122); c.beginPath(); for (let i = 0; i < 9; i++) c.rect(62 + i * 15, 60, 10, 14 + (i % 3) * 5); c.fill(); }
  if (h === 2) { wrap(0, 70); sides(206); c.beginPath(); c.moveTo(66, 60); c.lineTo(128, 62); c.lineTo(66, 104); c.fill(); }
  if (h === 3) { c.fillRect(110, 0, 36, 82); c.fillRect(0, 0, 18, 150); c.fillRect(238, 0, 18, 150); wrap(0, 14); }
  if (h === 4) { wrap(0, 78); c.fillStyle = css(mix(H, -0.28)); wrap(68, 88); for (let i = 0; i < 256; i += 12) { c.fillStyle = css(mix(H, -0.4)); c.fillRect(i, 68, 3, 20); } }
  if (h === 5) { wrap(0, 76); c.fillStyle = css(mix(H, -0.4)); c.beginPath(); c.ellipse(cx, 82, 52, 11, 0, 0, 7); c.fill(); c.fillStyle = css(mix(H, 0.5)); c.fillRect(cx - 12, 44, 24, 18); }
  if (h === 6) { wrap(0, 52); sides(112); c.fillStyle = '#e9e5da'; wrap(68, 84); }
  if (h === 7) { wrap(0, 74); sides(92); c.fillStyle = css(mix(H, -0.35)); c.beginPath(); c.arc(4, 60, 24, 0, 7); c.arc(252, 60, 24, 0, 7); c.fill(); }

  // top: front, back, sides and sleeves
  const s = lk.shirt, areas = [A.front, A.back, A.side], [fx, fy] = A.front, [bx, by] = A.back, arm = A.arm, sleeve = (k, col) => { c.fillStyle = col; c.fillRect(arm[0], arm[1], 128, 128 * k); };
  const each = fn => { for (const a of areas) { c.save(); c.beginPath(); c.rect(...a); c.clip(); fn(a); c.restore(); } };
  const cloth = col => { c.fillStyle = col; each(a => c.fillRect(...a)); c.fillRect(...A.top); };
  cloth(SC); const long = [1, 3, 4, 7].includes(s); sleeve(s === 8 || s === 5 ? 0 : long ? 1 : 0.42, s === 7 ? '#f0ede4' : SC);
  if (s === 0) { c.fillStyle = dark; c.beginPath(); c.arc(fx + 64, fy, 20, 0, 7); c.fill(); c.fillStyle = light; c.beginPath(); c.arc(fx + 64, fy + 62, 17, 0, 7); c.fill(); c.fillStyle = dark; c.fillRect(0, arm[1] + 48, 128, 6); }
  if (s === 1) { c.fillStyle = dark; c.fillRect(fx + 26, fy + 74, 76, 38); c.fillRect(fx, fy + 118, 320, 10); c.beginPath(); c.arc(fx + 64, fy - 4, 34, 0, 7); c.fill(); c.beginPath(); c.arc(bx + 64, by, 44, 0, 7); c.fill(); c.fillStyle = '#f0ede4'; c.fillRect(fx + 50, fy + 22, 4, 34); c.fillRect(fx + 74, fy + 22, 4, 28); c.fillStyle = dark; c.fillRect(0, arm[1] + 114, 128, 14); }
  if (s === 2) { c.fillStyle = '#f0ede4'; each(a => { for (let i = 10; i < 128; i += 26) c.fillRect(a[0], a[1] + i, a[2], 12); }); for (let i = 8; i < 50; i += 26) c.fillRect(0, arm[1] + i, 128, 12); }
  if (s === 3) { const pl = a => { c.fillStyle = dark; for (let i = 6; i < a[2]; i += 32) c.fillRect(a[0] + i, a[1], 12, a[3]); c.globalAlpha = 0.55; for (let i = 6; i < a[3]; i += 32) c.fillRect(a[0], a[1] + i, a[2], 12); c.fillStyle = light; c.globalAlpha = 0.7; for (let i = 26; i < a[3]; i += 32) c.fillRect(a[0], a[1] + i, a[2], 2); for (let i = 26; i < a[2]; i += 32) c.fillRect(a[0] + i, a[1], 2, a[3]); c.globalAlpha = 1; }; each(pl); pl(arm); c.fillStyle = '#f0ede4'; for (let i = 14; i < 120; i += 24) c.fillRect(fx + 62, fy + i, 5, 5); }
  if (s === 4) { c.fillStyle = '#f0ede4'; c.beginPath(); c.moveTo(fx + 34, fy); c.lineTo(fx + 94, fy); c.lineTo(fx + 64, fy + 80); c.fill(); c.fillStyle = '#b3282d'; c.beginPath(); c.moveTo(fx + 58, fy); c.lineTo(fx + 70, fy); c.lineTo(fx + 72, fy + 56); c.lineTo(fx + 64, fy + 68); c.lineTo(fx + 56, fy + 56); c.fill(); line(3, dark, fx + 34, fy, fx + 64, fy + 80, fx + 94, fy); line(2, dark, fx + 64, fy + 80, fx + 64, fy + 128); c.fillStyle = '#f0ede4'; c.fillRect(0, arm[1] + 118, 128, 10); }
  if (s === 5) { c.fillStyle = '#f2ea4a'; each(a => { c.fillRect(a[0], a[1] + 52, a[2], 14); }); c.fillRect(fx + 26, fy, 14, 128); c.fillRect(fx + 88, fy, 14, 128); c.fillRect(bx + 26, by, 14, 128); c.fillRect(bx + 88, by, 14, 128); line(3, dark, fx + 64, fy, fx + 64, fy + 128); }
  if (s === 6) { c.fillStyle = '#f0ede4'; c.font = 'bold 74px Arial, sans-serif'; c.textAlign = 'center'; c.fillText('10', bx + 64, by + 88); c.font = 'bold 40px Arial, sans-serif'; c.fillText('10', fx + 64, fy + 64); c.fillRect(0, arm[1] + 44, 128, 9); c.fillRect(256, 256, 8, 128); c.fillRect(312, 256, 8, 128); }
  if (s === 7) { c.fillStyle = '#f0ede4'; each(a => c.fillRect(a[0], a[1], a[2], 52)); c.fillRect(...A.top); c.fillStyle = SC; for (const x of [fx, bx]) { c.fillRect(x + 22, fy, 14, 60); c.fillRect(x + 92, fy, 14, 60); } c.fillRect(fx + 22, fy + 34, 84, 40); c.fillStyle = dark; c.fillRect(fx + 44, fy + 46, 40, 22); }
  if (s === 8) { skinFill(c, R, tone, lk.skin, [fx, fy, 24, 58]); skinFill(c, R, tone, lk.skin, [fx + 104, fy, 24, 58]); skinFill(c, R, tone, lk.skin, [bx, by, 24, 58]); skinFill(c, R, tone, lk.skin, [bx + 104, by, 24, 58]); skinFill(c, R, tone, lk.skin, [256, 256, 64, 58]); }
  c.fillStyle = '#2c2622'; if (s !== 7) { c.fillRect(0, 374, 320, 10); c.fillStyle = '#d8b04a'; c.fillRect(fx + 55, 374, 18, 10); }

  // bottoms and shoes
  const [lx, ly] = A.leg, p = lk.pants, pk = p === 2 ? 0.45 : 0.86, seam = css(mix(P, -0.3)); c.fillStyle = css(P); c.fillRect(lx, ly, 128, 128 * pk);
  c.fillStyle = seam;
  if (p === 1) { c.fillStyle = css(mix(P, 0.2)); for (let i = 0; i < 4; i++) { c.fillRect(lx + i * 32 + 9, ly + 20, 14, 70); } c.fillStyle = '#d9a441'; for (let i = 0; i < 4; i++) c.fillRect(lx + i * 32, ly, 2, 104); }
  if (p === 2) c.fillRect(lx, ly + 50, 128, 7);
  if (p === 3) for (let i = 2; i < 4; i++) { c.fillRect(lx + i * 32 + 4, ly + 40, 24, 28); c.fillStyle = css(mix(P, -0.5)); c.fillRect(lx + i * 32 + 4, ly + 40, 24, 7); c.fillStyle = seam; }
  if (p === 4) { c.fillStyle = '#f0ede4'; for (let i = 2; i < 4; i++) { c.fillRect(lx + i * 32 + 10, ly, 4, 110); c.fillRect(lx + i * 32 + 18, ly, 4, 110); } }
  c.fillStyle = css(DYES[lk.shoeC]); c.fillRect(lx, ly + 104, 128, 24); c.fillStyle = '#efece2'; c.fillRect(lx, ly + 121, 128, 7); c.fillRect(lx + 8, ly + 108, 16, 3); c.fillRect(lx + 8, ly + 114, 16, 3);
  if (lk.glove === 1) { c.fillStyle = '#33353a'; c.fillRect(...A.hand); c.fillRect(0, arm[1] + 112, 128, 16); c.fillStyle = '#5a5d63'; c.fillRect(128, 384 + 30, 64, 6); }
  if (lk.glove === 2) { c.fillStyle = '#e9e2cf'; c.fillRect(...A.hand); c.fillStyle = '#c9bfa4'; for (let i = 4; i < 64; i += 10) c.fillRect(128, 384 + i, 64, 2); c.fillStyle = '#e9e2cf'; c.fillRect(0, arm[1] + 100, 128, 28); }
  return texOf(e);
}

export function paintZombie(seed) {
  const e = canvas(), c = e.getContext('2d'), R = rng(seed * 991 + 5), tone = R.pick([0x8fae6e, 0x7c9c78, 0x9aa57f, 0x6f9088, 0xa8b08a]);
  const S = R.pick([0x8c4a3f, 0x4e6c7d, 0xc0b9a5, 0x8d7f3e, 0x5e5470, 0x4f7058]), P = R.pick([0x3d4654, 0x5a4a3a, 0x46503f, 0x6b6a66]);
  for (const k of ['head', 'arm', 'hand', 'leg', 'front', 'back', 'side', 'top']) {
    const [x, y, w, h] = A[k]; c.fillStyle = css(tone); c.fillRect(x, y, w, h);
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
    for (let i = 0; i < w * h / 1500; i++) { c.fillStyle = css(mix(tone, R.range(-0.28, 0.16))); c.beginPath(); c.arc(x + R() * w, y + R() * h, R.range(3, 13), 0, 7); c.fill(); }
    c.restore();
  }
  paintSkull(c);
  const cx = 128, ink = '#1a1512', evil = R.pick(['#f4e36b', '#f2f0e2', '#ff8a4c']);
  for (const s of [-1, 1]) { c.fillStyle = css(mix(tone, -0.55)); c.beginPath(); c.ellipse(cx + s * 23, 113, 17, 16, 0, 0, 7); c.fill(); c.fillStyle = evil; c.beginPath(); c.arc(cx + s * 23, 113, s > 0 ? 9 : 7, 0, 7); c.fill(); c.fillStyle = ink; c.beginPath(); c.arc(cx + s * 21, 114, 2.6, 0, 7); c.fill(); }
  c.fillStyle = '#3a0f0e'; c.beginPath(); c.ellipse(cx, 156, 24, R.range(9, 16), R.range(-0.2, 0.2), 0, 7); c.fill(); c.fillStyle = '#e0d5a8'; for (let i = 0; i < 6; i++) if (R.chance(0.75)) c.fillRect(cx - 19 + i * 6.6, 147, 4.5, 7);
  if (R.chance(0.7)) { c.fillStyle = css(R.pick([0x2e2723, 0x5d4a36, 0x8a8578])); for (let i = 0; i < 60; i++) { const x = R() * 256; c.fillRect(x, 0, R.range(4, 11), R.range(30, x > 70 && x < 186 ? 70 : 128)); } }
  const tear = (x, y, w, h) => { c.fillStyle = css(mix(tone, -0.1)); for (let i = 0; i < 3; i++) { const a = x + R() * w, b = y + R() * h; c.beginPath(); c.moveTo(a, b); c.lineTo(a + R.range(8, 22), b + R.range(-6, 10)); c.lineTo(a + R.range(2, 16), b + R.range(14, 30)); c.fill(); } };
  for (const k of ['front', 'back', 'side', 'top']) { const a = A[k]; c.fillStyle = css(S); c.fillRect(...a); c.save(); c.beginPath(); c.rect(...a); c.clip(); c.fillStyle = css(mix(S, -0.2)); for (let i = 0; i < 7; i++) c.fillRect(a[0] + R() * a[2], a[1] + R() * a[3], R.range(8, 30), R.range(4, 12)); if (k !== 'top') tear(...a); c.fillStyle = css(tone); for (let i = 0; i < a[2]; i += 10) { c.beginPath(); c.moveTo(a[0] + i, a[1] + a[3]); c.lineTo(a[0] + i + 5, a[1] + a[3] - R.range(3, 14)); c.lineTo(a[0] + i + 10, a[1] + a[3]); c.fill(); } c.restore(); }
  c.fillStyle = css(S); c.fillRect(0, 384, 128, 50); c.fillStyle = css(tone); for (let i = 0; i < 128; i += 10) { c.beginPath(); c.moveTo(i, 435); c.lineTo(i + 5, 435 - R.range(6, 20)); c.lineTo(i + 10, 435); c.fill(); }
  c.fillStyle = css(P); c.fillRect(256, 384, 128, 108); tear(256, 390, 110, 70); c.fillStyle = '#2c2722'; c.fillRect(256, 490, 128, 22);
  c.fillStyle = 'rgba(110,16,14,.75)'; for (let i = 0; i < 9; i++) { c.beginPath(); c.arc(R() * 60 + 98, 160 + R() * 24, R.range(2, 7), 0, 7); c.fill(); c.beginPath(); c.arc(R() * 128, 256 + R() * 90, R.range(2, 9), 0, 7); c.fill(); }
  return texOf(e);
}
