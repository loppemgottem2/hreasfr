// Renderer: sunlight with shadow maps, baked lamp light, the level mesh, glass, decals, particles and items.
import * as T from '../vendor/three.min.js';
import { W, D, M, apart } from './map.js';
import { DEF, KINDS, MARKS } from './items.js';
import { clamp, hex, rand } from './util.js';

T.ColorManagement.enabled = false;
const v3 = (x, y, z) => new T.Vector3(x, y, z);
const white = new T.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); white.needsUpdate = true;
const SUN = v3(-0.46, 0.74, 0.6).normalize(), FAR = 170;
const target = n => { const t = new T.WebGLRenderTarget(n, n, { depthTexture: new T.DepthTexture(n, n, T.UnsignedIntType), minFilter: T.NearestFilter, magFilter: T.NearestFilter }); return t; };

// Uniforms every lit material shares by reference.
export const U = {
  uLM: { value: white }, uMap: { value: new T.Vector2(W, D) }, uTop: { value: v3(38, 4.82, 4) }, uUp: { value: 0 }, // above these heights (behind and in front of a line) the lamps do not reach
  uDP: { value: [0, 1, 2, 3].map(() => new T.Vector4(0, -99, 0, 1)) }, uDC: { value: [0, 1, 2, 3].map(() => v3(0, 0, 0)) },
  uDN: { value: 0 }, uFog: { value: v3(0.83, 0.88, 0.93) }, uTime: { value: 0 }, uSun: { value: SUN },
  uS0: { value: null }, uS1: { value: null }, uM0: { value: new T.Matrix4() }, uM1: { value: new T.Matrix4() },
};
export const LIT = /* glsl */`
uniform sampler2D uLM; uniform vec2 uMap; uniform vec3 uTop; uniform float uUp; uniform vec4 uDP[4]; uniform vec3 uDC[4]; uniform vec3 uFog, uSun; uniform float uTime, uDN; float gSun = 0.; uniform highp sampler2D uS0, uS1; uniform mat4 uM0, uM1;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
float shad(highp sampler2D m, vec3 p, float px, float bias){ if (p.x < .002 || p.y < .002 || p.x > .998 || p.y > .998) return 1.; float s = 0.; for (int i = 0; i < 4; i++) { vec2 o = vec2(i < 2 ? -.6 : .6, i == 0 || i == 2 ? -.6 : .6); s += step(p.z - bias, texture2D(m, p.xy + o * px).r); } return s * .25; }
float sunlight(vec3 wp, vec3 n){ float k = dot(n, uSun); if (k <= 0.) return 0.; vec3 q = wp + n * .05; float s = shad(uS0, (uM0 * vec4(q, 1.)).xyz, 1. / 2048., .0011); return s <= 0. ? 0. : k * min(s, shad(uS1, (uM1 * vec4(q, 1.)).xyz, 1. / 1024., .0009)); }
// Lamps and open sky at a point. With an upstairs (uUp: where it starts) that has the second half of the picture.
vec4 lamps(vec3 wp, vec2 p){ vec2 q = clamp(p / uMap, 0., 1.); if (uUp > 0.) q.y = clamp(q.y, .004, .996) * .5 + (wp.y > uUp ? .5 : 0.); return texture2D(uLM, q); }
vec3 lightAt(vec3 wp, vec3 n){
  vec4 l = lamps(wp, wp.xz + n.xz * .3); if (wp.y > (wp.z < uTop.x ? uTop.y : uTop.z)) l = vec4(0., 0., 0., 1.);
  vec3 c = mix(vec3(.27,.275,.29), mix(vec3(.5,.49,.48), vec3(.62,.67,.74), n.y * .5 + .5), l.a) + l.rgb * (.66 + .2 * n.y) + vec3(1.,.95,.86) * .52 * (gSun = sunlight(wp, n));
  if (uDN > .5) for (int i = 0; i < 4; i++) { vec3 d = uDP[i].xyz - wp; float q = length(d), f = max(0., 1. - q / uDP[i].w); c += uDC[i] * f * f * (.35 + .65 * max(0., dot(n, d / max(q, .01)))); }
  return c;
}
vec3 shade(vec3 col, vec3 wp, vec3 n, float walls){ return col * lightAt(wp, n) * (walls > .5 && abs(n.y) < .5 ? mix(.8, 1., smoothstep(0., .55, wp.y > uUp && uUp > 0. ? wp.y - uUp : wp.y)) : 1.); }
vec3 fogged(vec3 c, vec3 wp){ return mix(c, uFog, smoothstep(34., 120., distance(wp, cameraPosition)) * .75); }
`;
const FLATD = 'void main(){ gl_FragColor = vec4(1.); }';

// Does the block w stand between the eye E and every corner of the box o?
const behind = (w, o, E) => {
  for (let c = 0; c < 8; c++) { let lo = 0, hi = 1; for (let i = 0; i < 3; i++) { const e = E[i], d = o[c >> i & 1 ? i + 3 : i] - e; if (d < 1e-9 && d > -1e-9) { if (e < w[i] || e > w[i + 3]) return false; continue; } let p = (w[i] - e) / d, q = (w[i + 3] - e) / d; if (p > q) { const k = p; p = q; q = k; } if (p > lo) lo = p; if (q < hi) hi = q; if (lo > hi) return false; } }
  return true;
};
export class Gfx {
  constructor(canvas) {
    this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.outputColorSpace = T.LinearSRGBColorSpace; this.r.autoClear = false;
    this.scene = new T.Scene(); this.cam = new T.PerspectiveCamera(72, 1, 0.04, 220);
    this.scale = Math.min(devicePixelRatio || 1, 2);
    this.cast0 = []; this.cast1 = new Map(); this.sh0 = target(2048); this.sh1 = target(1024); U.uS0.value = this.sh0.depthTexture; U.uS1.value = this.sh1.depthTexture; this.sun0 = this.sunCam(63); this.chunks = []; this.hiders = []; this.walls = []; this.sun1 = this.sunCam(15); this.sun1.layers.set(1);
    this.sky(); this.initDecals(); this.initParticles(); this.initTracers(); this.initItems(); this.initGates(); this.initGlass();
    this.flashN = 0; this.flashes = [0, 1, 2, 3].map(() => ({ t: 0, life: 1, c: [0, 0, 0] })); this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight; this.r.setPixelRatio(this.scale); this.r.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }
  // ---- shadows: one map of the building drawn once, one of everything that moves near the camera
  sunCam(r) { const c = new T.OrthographicCamera(-r, r, r, -r, 1, FAR); c.r = r; return c; }
  depthMat(vertexShader, uniforms = {}) { return new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader: FLATD, side: T.DoubleSide }); }
  caster(mesh, mat) { this.cast1.set(mesh, mat); mesh.layers.enable(1); } // layer 0 is what the camera draws, layer 1 what throws a shadow
  // ---- leaving out what cannot be seen
  // A box is left out only if all of it is off the screen, or all of it is behind one solid block: what one block hides
  // from a point is convex, so if every corner is hidden everything between them is too. Nothing pops in late.
  look(cam, focus) {
    const f = this.fr ||= new T.Frustum(), m = this.pv ||= new T.Matrix4(), e = cam.matrixWorld.elements; f.setFromProjectionMatrix(m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    this.eye = [e[12], e[13], e[14]]; this.fx = focus.x; this.fz = focus.z; const E = this.eye;
    this.walls = this.hiders.filter(b => !(E[0] > b[0] - 0.2 && E[0] < b[3] + 0.2 && E[1] > b[1] - 0.2 && E[1] < b[4] + 0.2 && E[2] > b[2] - 0.2 && E[2] < b[5] + 0.2));
    this.walls = this.walls.filter(b => !f.planes.some(({ normal: n, constant: c }) => n.x * (n.x > 0 ? b[3] : b[0]) + n.y * (n.y > 0 ? b[4] : b[1]) + n.z * (n.z > 0 ? b[5] : b[2]) + c < 0)); // one out of the picture hides nothing in it
    for (const [d, b] of this.chunks) d.visible = !b || this.sees(b);
  }
  // Are these boxes [x0, y0, z0, x1, y1, z1], and whatever lies between them, out of the picture?
  gone(a, b = a) {
    for (const { normal: n, constant: c } of this.fr.planes) if (n.x * (n.x > 0 ? a[3] : a[0]) + n.y * (n.y > 0 ? a[4] : a[1]) + n.z * (n.z > 0 ? a[5] : a[2]) + c < 0 && (a === b || n.x * (n.x > 0 ? b[3] : b[0]) + n.y * (n.y > 0 ? b[4] : b[1]) + n.z * (n.z > 0 ? b[5] : b[2]) + c < 0)) return true;
    const E = this.eye; for (const w of this.walls) if (behind(w, a, E) && (a === b || behind(w, b, E))) return true;
    return false;
  }
  sees(b) { return !this.gone(b); }
  // Its shadow, from where it stands down to the ground, in the picture and near enough to be drawn at all?
  casts(b) {
    const h = Math.max(0, b[4]) / SUN.y, x = -SUN.x * h, z = -SUN.z * h, r = this.sun1.r * 1.5 + 4; if (b[0] > this.fx + r || b[3] < this.fx - r || b[2] > this.fz + r || b[5] < this.fz - r) return false;
    return !this.gone([b[0] - 0.1, b[1], b[2] - 0.1, b[3] + 0.1, b[4], b[5] + 0.1], [b[0] + x - 0.1, 0, b[2] + z - 0.1, b[3] + x + 0.1, 0.1, b[5] + z + 0.1]);
  }
  uncast(mesh) { const m = this.cast1.get(mesh); if (m) this.retire(m); this.cast1.delete(mesh); }
  // The last material of a kind takes its compiled program with it, and compiling it again freezes the game for a
  // moment. So one of each kind is kept.
  retire(m) { const k = m.side + m.vertexShader + m.fragmentShader, s = this.spare ||= new Map(); if (s.has(k) && s.get(k) !== m) m.dispose(); else s.set(k, m); }
  shadowPass(cam, rt, list, mtx, x, y, z) {
    const step = cam.r * 2 / rt.width * 4; cam.position.set(Math.round(x / step) * step, y, Math.round(z / step) * step).addScaledVector(SUN, FAR * 0.55); cam.lookAt(cam.position.clone().sub(SUN)); cam.updateMatrixWorld();
    mtx.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    const vis = this.scene.children.map(o => o.visible), back = []; for (const o of this.scene.children) o.visible = false;
    for (const [m, dm, on] of list) { m.visible = on; back.push([m, m.material, m.geometry]); m.material = dm; if (m.shade) m.geometry = m.shade; }
    this.r.setRenderTarget(rt); this.r.clear(); this.r.render(this.scene, cam); this.r.setRenderTarget(null);
    for (const [m, o, g] of back) { m.material = o; m.geometry = g; } this.scene.children.forEach((o, i) => { o.visible = vis[i]; });
  }
  sky() {
    const m = new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, uniforms: { uFog: U.uFog, uSun: U.uSun },
      vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }`,
      fragmentShader: `varying vec3 vD; uniform vec3 uFog, uSun; void main(){ vec3 d = normalize(vD); float h = clamp(d.y, 0., 1.); vec3 c = mix(uFog, vec3(.66,.79,.92), smoothstep(0., .3, h)); c = mix(c, vec3(.44,.63,.85), smoothstep(.2, 1., h)); float k = max(dot(d, uSun), 0.); c += vec3(.35,.3,.2) * pow(k, 24.) + vec3(1.) * smoothstep(.9985, .9992, k); gl_FragColor = vec4(c, 1.); }`,
    });
    const s = new T.Mesh(new T.SphereGeometry(50, 24, 16), m); s.frustumCulled = false; s.renderOrder = -1; this.scene.add(s);
  }

  // ---- building
  // A unit cube whose corners are rounded off by a fixed distance, whatever size the box is.
  soft() {
    const P = [], N = [], I = [], id = {}, v = (s, n) => { const k = s.join() + '|' + n; if (!(k in id)) { id[k] = P.length / 3; P.push(...s); const q = [0, 0, 0]; q[n] = s[n]; N.push(...q); } return id[k]; };
    const quad = (a, b, c, d, n) => { const g = i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]].map((x, k) => x + N[i * 3 + k] * 0.2), A = g(a), B = g(b), C = g(c), u = B.map((x, i) => x - A[i]), w = C.map((x, i) => x - A[i]), z = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], o = z[0] * n[0] + z[1] * n[1] + z[2] * n[2] > 0; if (d === undefined) I.push(...(o ? [a, b, c] : [a, c, b])); else I.push(...(o ? [a, b, c, a, c, d] : [a, c, b, a, d, c])); };
    const S = [-1, 1]; for (let n = 0; n < 3; n++) { const a = (n + 1) % 3, b = (n + 2) % 3; for (const s of S) { const c = (x, y) => { const p = [0, 0, 0]; p[n] = s; p[a] = x; p[b] = y; return v(p, n); }, o = [0, 0, 0]; o[n] = s; quad(c(-1, -1), c(1, -1), c(1, 1), c(-1, 1), o); } for (const x of S) for (const y of S) { const p = z => { const q = [0, 0, 0]; q[n] = z; q[a] = x; q[b] = y; return q; }, o = [0, 0, 0]; o[a] = x; o[b] = y; quad(v(p(-1), a), v(p(1), a), v(p(1), b), v(p(-1), b), o); } }
    for (const x of S) for (const y of S) for (const z of S) quad(v([x, y, z], 0), v([x, y, z], 1), v([x, y, z], 2), undefined, [x, y, z]);
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array(N), 3)); g.setIndex(I); return g;
  }
  level(map, light, LW, LD) {
    this.map = map;
    for (const [m, d] of this.cast0) { this.scene.remove(m); m.geometry.dispose(); } this.cast0 = []; this.chunks = [];
    // blocks big enough to hide something, a hair smaller than they are for their rounded edges
    this.hiders = map.boxes.filter(b => !b.cyl && b.solid !== 'body').map(b => [b.x0, b.y0, b.z0, b.x1, b.y1, b.z1].map((v, i) => v + (i < 3 ? 1 : -1) * Math.min(0.025, (i % 3 === 0 ? b.x1 - b.x0 : i % 3 === 1 ? b.y1 - b.y0 : b.z1 - b.z0) * 0.45))).filter(b => { const d = [b[3] - b[0], b[4] - b[1], b[5] - b[2]].sort((p, q) => q - p); return d[0] > 1.2 && d[1] > 1; });
    const tex = new T.DataTexture(light, LW, LD); tex.magFilter = tex.minFilter = T.LinearFilter; tex.needsUpdate = true; if (U.uLM.value !== white) U.uLM.value.dispose(); U.uLM.value = tex;
    const pipe = new T.BufferGeometry(), n = 20, P = [], N = [], I = []; for (let i = 0; i <= n; i++) { const a = i / n * 6.28319, c = Math.cos(a), s = Math.sin(a); P.push(c, -1, s, c, 1, s, c, -1, s, c, 1, s); N.push(c, 0, s, c, 0, s, 0, -1, 0, 0, 1, 0); } P.push(0, -1, 0, 0, 1, 0); N.push(0, -1, 0, 0, 1, 0); for (let i = 0; i < n; i++) { const b = i * 4; I.push(b, b + 1, b + 5, b, b + 5, b + 4, b + 2, b + 6, n * 4 + 4, b + 3, n * 4 + 5, b + 7); }
    pipe.setAttribute('position', new T.BufferAttribute(new Float32Array(P), 3)); pipe.setAttribute('normal', new T.BufferAttribute(new Float32Array(N), 3)); pipe.setIndex(I);
    U.uTop.value.set(...map.top); U.uUp.value = map.lay ? map.lay.y - 0.07 : 0; const all = apart(map.boxes), kind = f => all.filter(b => b.solid !== 'body' && f(b.cyl)); this.addBoxes(kind(c => !c || c >= 7), this.soft(), false); this.addBoxes(kind(c => c > 0 && c < 4), pipe, true); this.addBoxes(kind(c => c === 4 || c === 5), this.gable(), true); this.addBoxes(kind(c => c === 6), new T.SphereGeometry(1, 18, 12), true);
    this.shadowPass(this.sun0, this.sh0, this.cast0.map(([m, d]) => [m, d, true]), U.uM0, W / 2, 0, D / 2); this.clearFx();
  }
  // A roof with two slopes, filling the unit cube, its ridge along x.
  gable() {
    const P = [], N = [], I = [], f = (n, ...p) => { const b = P.length / 3; for (const q of p) { P.push(...q); N.push(...n); } for (let i = 2; i < p.length; i++) I.push(b, b + i - 1, b + i); }, k = Math.SQRT1_2;
    for (const s of [-1, 1]) { f([0, k, s * k], [-1, -1, s], [1, -1, s], [1, 1, 0], [-1, 1, 0]); f([s, 0, 0], [s, -1, -1], [s, -1, 1], [s, 1, 0]); } f([0, -1, 0], [-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]);
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array(N), 3)); g.setIndex(I); return g;
  }
  // The building is drawn in squares, so those out of view can be left out. Very long pieces are always drawn.
  addBoxes(list, b, cyl) {
    const S = 10, at = new Map(); for (const o of list) { const k = o.x1 - o.x0 > S || o.z1 - o.z0 > S ? 'long' : Math.floor((o.x0 + o.x1) / 2 / S) + ',' + Math.floor((o.z0 + o.z1) / 2 / S); if (!at.has(k)) at.set(k, []); at.get(k).push(o); }
    for (const [k, l] of at) this.addSquare(l, b, cyl, k === 'long' ? null : [['x0', 0], ['y0', 1], ['z0', 2], ['x1', 3], ['y1', 4], ['z1', 5]].map(([f, i]) => l.reduce((a, o) => i < 3 ? Math.min(a, o[f]) : Math.max(a, o[f]), i < 3 ? 1e9 : -1e9)));
  }
  addSquare(list, b, cyl, box) {
    const g = new T.InstancedBufferGeometry(), n = list.length, P = new Float32Array(n * 3), H = new Float32Array(n * 3), C = new Float32Array(n * 4), A = new Float32Array(n);
    g.index = b.index; g.setAttribute('position', b.attributes.position); g.setAttribute('normal', b.attributes.normal);
    list.forEach((o, i) => { P.set([(o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2, (o.z0 + o.z1) / 2], i * 3); H.set([(o.x1 - o.x0) / 2, (o.y1 - o.y0) / 2, (o.z1 - o.z0) / 2], i * 3); C.set([...hex(o.col), o.look], i * 4); A[i] = o.cyl; });
    g.setAttribute('iP', new T.InstancedBufferAttribute(P, 3)); g.setAttribute('iH', new T.InstancedBufferAttribute(H, 3)); g.setAttribute('iC', new T.InstancedBufferAttribute(C, 4)); g.setAttribute('iA', new T.InstancedBufferAttribute(A, 1)); g.instanceCount = n;
    const VS = `attribute vec3 iP, iH; attribute vec4 iC; attribute float iA; varying vec3 vW, vN; varying vec4 vC;
      vec3 ax(vec3 p){ return iA > 5.5 ? p : iA > 4.5 ? p.zyx : iA > 3.5 ? p : iA > 2.5 ? p.xzy : iA > 1.5 ? p.yxz : p; }
      void main(){ ${cyl ? 'vW = iP + ax(position) * iH; vN = iA > 3.5 ? normalize(ax(normal) / iH) : ax(normal);' : 'float r = min(abs(iC.w - 15.) < .5 ? .002 : .022, min(iH.x, min(iH.y, iH.z)) * .45); vW = iP + position * (iH - r) + normal * r; vN = normalize(normal); if (iA > 6.5) { vW.y -= position.z * (iA - 7.) * .5; vN = normalize(vN + vec3(0., 0., vN.y * (iA - 7.) * .5 / iH.z)); }'} vC = iC; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`;
    const kept = (this.boxMats ||= [])[+cyl], m = kept ? kept[0] : new T.ShaderMaterial({
      uniforms: { ...U }, vertexShader: VS, side: cyl ? T.DoubleSide : T.FrontSide,
      fragmentShader: LIT + /* glsl */`
        varying vec3 vW, vN; varying vec4 vC;
        float ln(float v, float w){ float f = fwidth(v), d = abs(fract(v - .5) - .5); return (1. - smoothstep(w, w + f * 1.2, d)) * clamp(1. - f * 1.6, 0., 1.); }
        void main(){
          vec3 n = normalize(vN), c = vC.rgb, v = normalize(cameraPosition - vW); float m = floor(vC.a + .5), gl = 0., near = 1. - smoothstep(6., 24., distance(cameraPosition, vW));
          vec3 an = abs(n); vec2 q = an.y > .5 ? vW.xz : an.x > .5 ? vW.zy : vW.xy;
          if (m == 9.) { gl_FragColor = vec4(fogged(c, vW), 1.); return; }
          if (m == 0.) { c *= .985 + .03 * vn(q * 26.) * near; c *= 1. - .07 * ln(q.x / 2.4, .0025); c *= .97 + .05 * vn(q * .6); }
          else if (m == 1.) { vec2 g = an.y > .5 ? q : q.yx; c *= .9 + .16 * vn(vec2(g.x * 34., g.y * 1.6)) + .05 * vn(vec2(g.x * 120., g.y * 4.)) * near; c *= 1. - .25 * ln(g.x * 3.2, .012); }
          else if (m == 3.) { c *= .93 + .09 * vn(q * .7) + .05 * vn(q * 38.) * near; c *= 1. - .035 * step(.93, h21(floor(q * 60.))) * near; if (an.y > .5) { c *= 1. - .22 * max(ln(q.x * .25, .0022), ln(q.y * .25, .0022)); float s = vn(q * .33 + 7.); c *= 1. - .12 * smoothstep(.62, .85, s); float k = abs(vn(q * .8) - .5); c *= 1. - .18 * (1. - smoothstep(0., .007, k)) * step(.55, vn(q * .17 + 3.)); } }
          else if (m == 4.) { gl = .35; c *= .985 + .025 * vn(q * vec2(3., 60.)) * near; }
          else if (m == 5.) { c *= .97 + .06 * vn(q * 18.); }
          else if (m == 6.) { gl = .5; vec2 t = floor(q / .6); c *= .97 + .035 * h21(t); c *= 1. - .16 * max(ln(q.x / .6, .008), ln(q.y / .6, .008)); }
          else if (m == 7.) { c *= .84 + .2 * vn(q * 46.) * near + .16 * vn(q * .45); c *= 1. + .25 * step(.965, h21(floor(q * 55.))) * near; }
          else if (m == 8.) { c *= .95 + .06 * vn(q * 30.) * near; c *= 1. - .2 * max(ln(q.x / 1.5, .004), ln(q.y / 1.5, .004)); }
          else if (m == 10.) { c *= .9 + .2 * vn(q * 22.); }
          else if (m == 11.) { gl = .3; if (an.y > .5) c *= 1. - .13 * ln(q.x * 1.6, .02); else c *= 1. - .1 * smoothstep(.0, .06, abs(fract(q.y * 1.4) - .5) - .44); }
          else if (m == 12.) { gl = 1.; }
          else if (m == 14.) { float b_ = vn(q * vec2(60., 14.)) * .5 + vn(q.yx * vec2(47., 11.) + 9.) * .5; c *= .9 + .09 * vn(q * .35) + .07 * vn(q * 2.1); c *= 1. + (b_ - .5) * .34 * near; c = mix(c, c * vec3(1.08, 1.04, .8), .5 * vn(q * .6 + 4.)); }
          // The look of the suburban house. 15 is paint: plain white and nothing on it.
          else if (m == 16.) { gl = .22; float r_ = floor(q.x / .19), o = h21(vec2(r_, 3.)) * 1.9, b_ = floor((q.y + o) / 1.9), t = h21(vec2(r_, b_ + 11.)); c *= .86 + .22 * t; c = mix(c, c * vec3(1.05, .97, .88), h21(vec2(b_, r_ + 5.)) * .7); vec2 g = vec2(q.x * 26. + t * 40., (q.y + t * 7.) * 1.3); c *= .94 + .1 * vn(g + vn(g * .4) * 2.); c *= 1. - .42 * max(ln(q.x / .19, .009), ln((q.y + o) / 1.9, .0011)); }
          else if (m == 17.) { float u = an.x > an.z ? vW.z : vW.x, y_ = length(vec2(vW.y, an.x > an.z ? 0. : 0.)) * 2.9, r_ = floor(y_), k = fract(y_), x_ = u / .34 + .5 * mod(r_, 2.), t = h21(vec2(floor(x_), r_)); if (an.y < .3) { c = mix(c, vec3(.95), .85); } else { c *= .84 + .26 * t; c *= 1. - .45 * smoothstep(.12, 0., k); c *= 1. - .3 * ln(x_, .03); c *= .95 + .1 * vn(q * 30.) * near; } }
          else if (m == 18.) { vec2 p = q / vec2(.22, .075); float r_ = floor(p.y); p.x += .5 * mod(r_, 2.); float t = h21(vec2(floor(p.x), r_)); c *= .8 + .32 * t; c = mix(c, vec3(.82, .8, .76), max(ln(p.x, .03), ln(p.y, .08))); }
          else if (m == 19.) { vec2 g = q * 90.; c *= 1. - .1 * clamp(1.4 - max(fwidth(g.x), fwidth(g.y)), 0., 1.) * abs(sin(g.x) * sin(g.y)); c *= .97 + .05 * vn(q * 5.); }
          else if (m == 20.) { vec2 g = an.y > .5 ? q : q.yx; float w = vn(vec2(g.x * 2.2, g.y * .8)) * 5., bare = step(c.b, .75); c *= 1. - bare * .05 + bare * (.035 * sin(g.x * 34. + w * 2.6) + .05 * vn(vec2(g.x * 90., g.y * 3.)) * near); gl = .14; }
          else if (m == 21.) { gl = .6; vec2 t = floor(q / .45), f = abs(fract(q / .45) - .5); c *= .96 + .05 * h21(t); c *= 1. - .1 * smoothstep(.47, .485, max(f.x, f.y)); c *= 1. - .2 * max(ln(q.x / .45, .006), ln(q.y / .45, .006)); c *= .985 + .03 * vn(q * 3.); }
          else if (m == 13.) { c *= .93 + .09 * vn(q * 14.); c = mix(c, vec3(.6), .25 * smoothstep(.55, .8, vn(q * 5.))); }
          vec3 L = shade(c, vW, n, 1.); if (m == 15.) L = mix(L, c, .4);
          if (gl > 0.) { vec3 h = normalize(v + uSun); float inside = lamps(vW, vW.xz).a, f = pow(1. - max(dot(n, v), 0.), 4.); L += gl * (vec3(.9,.86,.78) * pow(max(dot(n, h), 0.), 90.) * gSun * 1.4 + mix(vec3(.5), vec3(.8,.88,.96), inside) * f * .45); if (m == 12.) L += vec3(.6,.72,.82) * (.1 + .12 * smoothstep(.45, .55, fract((q.x + q.y) * .35))) * (.35 + inside); }
          gl_FragColor = vec4(fogged(L, vW), 1.);
        }`,
    });
    const mesh = new T.Mesh(g, m); mesh.frustumCulled = false; this.scene.add(mesh); this.chunks.push([mesh, box]); const dm = kept ? kept[1] : this.depthMat(VS); this.boxMats[+cyl] = [m, dm]; this.cast0.push([mesh, dm]);
  }

  // ---- small lit things: items, doors, boards
  litMat() {
    const vertexShader = `attribute vec3 vc; attribute float iG; varying vec3 vW, vN, vK, vO; varying float vG; void main(){ mat4 m = modelMatrix * instanceMatrix; vec4 w = m * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(m) * normal); vK = vc; vG = iG; vO = vec3(length(m[0].xyz), length(m[1].xyz), length(m[2].xyz)) * position;
        #ifdef USE_INSTANCING_COLOR
        vK *= instanceColor;
        #endif
        gl_Position = projectionMatrix * viewMatrix * w; }`;
    this.itemDepth ||= this.depthMat(vertexShader);
    return new T.ShaderMaterial({
      uniforms: { ...U }, vertexShader,
      fragmentShader: LIT + `varying vec3 vW, vN, vK, vO; varying float vG; void main(){ vec3 n = normalize(vN), v = normalize(cameraPosition - vW), k = vK; float wood = step(.12, k.r - k.b) * step(k.r, .8) * step(k.g, k.r * .86); vec3 a = abs(vO); vec2 g = vec2(vO.y + vO.z * 1.7, vO.x); k *= mix(.97 + .05 * vn(vO.xy * 60.), .86 + .2 * vn(vec2(vO.x * 3. + vO.y * 40., vO.z * 40. + vO.y * 6.)), wood); vec3 c = shade(k, vW, n, 0.) + vec3(.16) * (1. - wood) * pow(max(dot(n, normalize(v + uSun)), 0.), 40.); c += vG * (.2 + .14 * sin(uTime * 6.)) * vec3(1., .92, .7); gl_FragColor = vec4(fogged(c, vW), 1.); }`,
    });
  }
  // entries: [cx, cy, cz, sx, sy, sz, colour, shape, taper], shape 1 = upright cylinder, 2 = along x, 3 = along z, 9 = a board snapped off at its top, -9 at its bottom
  boxesGeo(boxes) {
    const pos = [], nor = [], col = [], idx = [], b = new T.BoxGeometry(1, 1, 1), p = b.attributes.position, n = b.attributes.normal;
    for (const o of boxes) {
      const c = hex(o[6]), base = pos.length / 3; if (Math.abs(o[7]) === 9) { this.snapped(o, c, pos, nor, col, idx); continue; }
      if (o[7]) { const k = 14, t = o[8] ?? 1, ax = v => (o[7] === 2 ? [v[1], v[0], v[2]] : o[7] === 3 ? [v[0], v[2], v[1]] : v), sz = ax([1, 2, 3]).map(i => o[2 + i]), put = (v, m) => { const q = ax([v[0] * sz[0], v[1] * sz[1], v[2] * sz[2]]), w = ax(m); pos.push(q[0] + o[0], q[1] + o[1], q[2] + o[2]); nor.push(...w); col.push(...c); };
        for (let i = 0; i <= k; i++) { const a = i / k * 6.28319, x = Math.cos(a) / 2, z = Math.sin(a) / 2; put([x, -0.5, z], [x * 2, 0, z * 2]); put([x * t, 0.5, z * t], [x * 2, 0, z * 2]); put([x, -0.5, z], [0, -1, 0]); put([x * t, 0.5, z * t], [0, 1, 0]); } put([0, -0.5, 0], [0, -1, 0]); put([0, 0.5, 0], [0, 1, 0]);
        const f = (a, b2, c2) => (o[7] === 1 ? idx.push(base + a, base + b2, base + c2) : idx.push(base + a, base + c2, base + b2)); for (let i = 0; i < k; i++) { const q = i * 4; f(q, q + 1, q + 5); f(q, q + 5, q + 4); f(q + 2, q + 6, k * 4 + 4); f(q + 3, k * 4 + 5, q + 7); } continue; }
      for (let i = 0; i < 24; i++) { pos.push(p.getX(i) * o[3] + o[0], p.getY(i) * o[4] + o[1], p.getZ(i) * o[5] + o[2]); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(...c); }
      for (let i = 0; i < 36; i++) idx.push(b.index.getX(i) + base);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array(nor), 3)); g.setAttribute('vc', new T.BufferAttribute(new Float32Array(col), 3)); g.setIndex(idx); return g;
  }
  // The same plain board, only with a zigzag for an end. Both halves use the same zigzag, so they fit each other.
  snapped(o, c, pos, nor, col, idx) {
    const [cx, cy, cz, sx, sy, sz, , way] = o, up = Math.sign(way), end = cy + up * sy / 2, foot = cy - up * sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2, x0 = cx - sx / 2, x1 = cx + sx / 2;
    const row = [[0, 0.05], [0.16, -0.05], [0.34, 0.085], [0.48, -0.02], [0.6, 0.045], [0.78, -0.085], [0.9, 0.02], [1, -0.045]].map(([x, y]) => [x0 + x * sx, end + y]);
    const face = (n, ps) => { const b = pos.length / 3, [p, q, r] = ps, u = q.map((v, i) => v - p[i]), w = r.map((v, i) => v - p[i]), x = (u[1] * w[2] - u[2] * w[1]) * n[0] + (u[2] * w[0] - u[0] * w[2]) * n[1] + (u[0] * w[1] - u[1] * w[0]) * n[2]; for (const v of ps) { pos.push(...v); nor.push(...n); col.push(...c); } x > 0 ? idx.push(b, b + 1, b + 2, b, b + 2, b + 3) : idx.push(b, b + 2, b + 1, b, b + 3, b + 2); };
    for (let i = 0; i < row.length - 1; i++) {
      const [xa, ya] = row[i], [xb, yb] = row[i + 1], d = Math.hypot(xb - xa, yb - ya);
      for (const [z, n] of [[z0, -1], [z1, 1]]) face([0, 0, n], [[xa, foot, z], [xb, foot, z], [xb, yb, z], [xa, ya, z]]);
      face([(ya - yb) / d * up, (xb - xa) / d * up, 0], [[xa, ya, z0], [xb, yb, z0], [xb, yb, z1], [xa, ya, z1]]);
    }
    for (const [k, n] of [[0, -1], [row.length - 1, 1]]) { const [x, y] = row[k]; face([n, 0, 0], [[x, foot, z0], [x, y, z0], [x, y, z1], [x, foot, z1]]); }
    face([0, -up, 0], [[x0, foot, z0], [x1, foot, z0], [x1, foot, z1], [x0, foot, z1]]);
  }
  inst(boxes, cap) {
    const g = this.boxesGeo(boxes), glow = new T.InstancedBufferAttribute(new Float32Array(cap), 1); glow.setUsage(T.DynamicDrawUsage); g.setAttribute('iG', glow);
    const m = new T.InstancedMesh(g, this.mat || (this.mat = this.litMat()), cap); m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.count = 0; m.frustumCulled = false; m.glow = glow; m.cap = cap; this.scene.add(m); this.caster(m, this.itemDepth); return m;
  }
  initItems() { this.items = {}; for (const k of KINDS) this.items[k] = this.inst(DEF[k].boxes, k.startsWith('plank') ? 150 : 40); }
  beginItems() { for (const k in this.items) this.items[k].count = 0; this.gm.count = 0; }
  item(kind, mat, glow) { const m = this.items[kind]; if (m.count >= m.cap) return; m.glow.array[m.count] = glow ? 1 : 0; m.setMatrixAt(m.count++, mat); }
  slab(mat, col, glow) { const m = this.gm; if (m.count >= m.cap) return; m.glow.array[m.count] = glow ? 1 : 0; m.setColorAt(m.count, this.col.setHex(col)); m.setMatrixAt(m.count++, mat); }
  endItems() { // only what is there goes to the graphics chip
    const send = (b, n) => { b.clearUpdateRanges(); b.addUpdateRange(0, n * b.itemSize); b.needsUpdate = true; };
    for (const k in this.items) { const m = this.items[k]; if (m.count) { send(m.instanceMatrix, m.count); send(m.glow, m.count); } }
    const g = this.gm; if (g.count) { send(g.instanceMatrix, g.count); send(g.glow, g.count); send(g.instanceColor, g.count); }
  }
  initGates() { this.col = new T.Color(); this.gm = this.inst([[0, 0, 0, 1, 1, 1, 0xffffff]], 420); this.gm.material = this.litMat(); this.gm.setColorAt(0, new T.Color(1, 1, 1)); this.gm.instanceColor.setUsage(T.DynamicDrawUsage); this.caster(this.gm, this.depthMat(this.gm.material.vertexShader)); }

  // ---- window glass and the pieces it breaks into
  initGlass() {
    const g = new T.InstancedBufferGeometry(), b = new T.BoxGeometry(1, 1, 1); g.index = b.index; g.setAttribute('position', b.attributes.position); g.setAttribute('normal', b.attributes.normal); g.setAttribute('uv', b.attributes.uv);
    this.gP = new T.InstancedBufferAttribute(new Float32Array(64 * 4), 4); this.gS = new T.InstancedBufferAttribute(new Float32Array(64 * 4), 4); this.gP.setUsage(T.DynamicDrawUsage); this.gS.setUsage(T.DynamicDrawUsage); g.setAttribute('iP', this.gP); g.setAttribute('iS', this.gS); this.gK = []; this.gM = Array.from({ length: MARKS }, (_, i) => { const a = new T.InstancedBufferAttribute(new Float32Array(64 * 4), 4); a.setUsage(T.DynamicDrawUsage); g.setAttribute('m' + i, a); return a; }); g.instanceCount = 0; this.gg = g;
    const m = new T.Mesh(g, new T.ShaderMaterial({
      uniforms: { ...U }, transparent: true, depthWrite: false, side: T.DoubleSide,
      vertexShader: `attribute vec4 iP, iS, m0, m1, m2, m3, m4, m5; varying vec4 vM[6]; varying vec3 vW, vN; varying vec2 vQ; varying float vK, vI; void main(){ vW = iP.xyz + position * iS.xyz; vN = normal; vQ = iS.x > iS.z ? position.xy * iS.xy : position.zy * iS.zy; vK = iS.w; vI = iP.w; vM[0] = m0; vM[1] = m1; vM[2] = m2; vM[3] = m3; vM[4] = m4; vM[5] = m5; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`,
      fragmentShader: LIT + /* glsl */`varying vec4 vM[6]; varying vec3 vW, vN; varying vec2 vQ; varying float vK, vI;
        void main(){ vec3 n = normalize(vN), v = normalize(cameraPosition - vW); float f = pow(1. - abs(dot(n, v)), 3.); float st = smoothstep(.42, .46, fract((vQ.x + vQ.y) * .38 + vI * .3)) * (1. - smoothstep(.62, .66, fract((vQ.x + vQ.y) * .38 + vI * .3)));
          vec3 c = mix(vec3(.5,.72,.82), vec3(.88,.95,1.), f); float o = .2 + .5 * f + .09 * st;
          // Every hit cracks the pane from exactly where it landed: m = place, size of the hole (0: a blow), and a number of its own.
          if (vK < 1.5) { float k = 0., gone = 0.; for (int i = 0; i < 6; i++) { vec4 m = vM[i]; if (m.w <= 0.) continue; vec2 p = vQ - m.xy; float r = length(p), a = atan(p.y, p.x) * 11. / 6.28318 + m.w * 7., w = abs(fract(a + .25 * sin(r * 9. + m.w * 40.)) - .5) * r; float q = 1. - smoothstep(.002, .006, .5 * r - w > 0. ? w : 1.); q *= 1. - smoothstep(.45, .95, r); float ring = 1. - smoothstep(.004, .012, abs(fract(r * 4.5 + .13 * floor(a)) - .5) / 4.5); q = max(q, ring * step(r, .55)); q = max(q, 1. - smoothstep(.03, .07, r)); k = max(k, q); if (m.z > 0.) gone = max(gone, 1. - smoothstep(m.z * .7, m.z * .85, r)); }
            o = mix(o, .9, k * .8) * (1. - gone); c = mix(c, vec3(.97), k); }
          gl_FragColor = vec4(c * (lightAt(vW, n) * .55 + .5), o); }` })); m.frustumCulled = false; m.renderOrder = 3; this.scene.add(m);
    const s = new T.BufferGeometry(); s.setAttribute('position', new T.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.32, 0, -0.1, 0.6, 0, -0.5, -0.5, 0, -0.1, 0.6, 0, 0.5, -0.32, 0]), 3)); s.setAttribute('normal', new T.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1]), 3));
    this.sm = new T.InstancedMesh(s, new T.ShaderMaterial({ uniforms: { ...U }, transparent: true, depthWrite: false, vertexShader: `varying vec3 vW, vN; void main(){ mat4 m = instanceMatrix; vec4 w = m * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`, fragmentShader: LIT + `varying vec3 vW, vN; void main(){ vec3 n = normalize(vN), v = normalize(cameraPosition - vW); float s = pow(max(dot(reflect(-uSun, n), v), 0.), 12.); gl_FragColor = vec4(vec3(.68,.86,.94) * (lightAt(vW, n) * .7 + .25) + s, .6 + .4 * s); }` }), 420); this.sm.count = 0; this.sm.frustumCulled = false; this.sm.renderOrder = 2; this.scene.add(this.sm); this.shards = []; this.sI = 0;
  }
  panes(gates) { let n = 0; for (const g of gates) if (g.glass) { this.gP.array.set([g.x, g.y + 0.05 + (g.h - 0.05) / 2, g.z, g.id], n * 4); this.gS.array.set(g.ax ? [0.03, g.h - 0.05, g.w, g.glass] : [g.w, g.h - 0.05, 0.03, g.glass], n * 4); if (this.gK[n] !== (g.marks || g)) { this.gK[n] = g.marks || g; this.gM.forEach((a, i) => { const m = g.marks?.[i]; a.array.set(m ? [m[0], m[1], m[2], m[3] + 0.01] : [0, 0, 0, 0], n * 4); a.needsUpdate = true; }); } n++; } this.gg.instanceCount = n; this.gP.needsUpdate = this.gS.needsUpdate = true; }
  shatter(g, dir) {
    for (let i = 0; i < 64; i++) { const u = rand(-0.5, 0.5) * g.w, y = g.y + rand(0.1, g.h), s = { ground: g.y > 1 ? g.y - 0.8 : 0, p: v3(g.x + (g.ax ? 0 : u), y, g.z + (g.ax ? u : 0)), v: v3(dir[0] * rand(0.5, 4) + rand(-0.8, 0.8), rand(-0.5, 1.8), dir[2] * rand(0.5, 4) + rand(-0.8, 0.8)), q: new T.Quaternion().setFromEuler(new T.Euler(rand(-0.4, 0.4), g.ax ? Math.PI / 2 : 0, rand(-3, 3))), a: v3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), w: rand(2, 11), k: rand(0.07, 0.24), down: 0 }; this.shards[this.sI++ % 420] = s; }
  }
  stepShards(dt) {
    const m = new T.Matrix4(), q = new T.Quaternion(), up = v3(0, 0, 1), k = v3(1, 1, 1); this.shards.forEach((s, i) => { if (!s.down) { s.v.y -= 10 * dt; s.p.addScaledVector(s.v, dt); s.q.premultiply(q.setFromAxisAngle(s.a, s.w * dt)); if (s.ground && this.map?.lay && !this.map.lay.decks.some(d => s.p.x > d.x0 && s.p.x < d.x1 && s.p.z > d.z0 && s.p.z < d.z1)) s.ground = 0; if (s.p.y < s.ground + 0.02) { s.p.y = s.ground + 0.014 + (i % 9) * 0.0012; s.down = 1; s.q.setFromUnitVectors(up, v3(rand(-0.06, 0.06), 1, rand(-0.06, 0.06)).normalize()).multiply(q.setFromAxisAngle(up, rand(6))); } s.fresh = 1; } if (s.fresh) { this.sm.setMatrixAt(i, m.compose(s.p, s.q, k.setScalar(s.k))); s.fresh = 0; this.sm.instanceMatrix.needsUpdate = true; } }); this.sm.count = this.shards.length;
  }

  // ---- pieces torn off people: raw on one side, tumbling, left lying about
  chunk(x, y, z, d, r) {
    if (!this.cm) {
      const g = new T.SphereGeometry(1, 9, 6), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.8 + 0.3 * Math.sin(p.getX(i) * 5 + p.getY(i) * 7 + p.getZ(i) * 4); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.6, p.getZ(i) * k); } g.computeVertexNormals();
      this.cm = new T.InstancedMesh(g, new T.ShaderMaterial({ uniforms: { ...U }, vertexShader: `varying vec3 vW, vN, vK; void main(){ vK = position; vec4 w = instanceMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(instanceMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: LIT + `varying vec3 vW, vN, vK; void main(){ float n = vn(vK.xy * 3. + vK.z * 2.); gl_FragColor = vec4(fogged(shade(mix(vec3(.45,.03,.04), vec3(.78,.24,.2), n), vW, normalize(vN), 0.), vW), 1.); }` }), 40);
      this.cm.count = 0; this.cm.frustumCulled = false; this.scene.add(this.cm); this.cs = []; this.cI = 0;
    }
    const s = clamp(r * 0.55, 0.02, 0.055); this.cs[this.cI++ % 40] = { p: v3(x, y, z), v: v3(d[0] * 0.14 + rand(-0.8, 0.8), rand(1, 2.4), d[2] * 0.14 + rand(-0.8, 0.8)), q: new T.Quaternion().random(), a: v3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), w: rand(4, 12), s };
  }
  stepChunks(dt) {
    if (!this.cm) return; const m = new T.Matrix4(), q = new T.Quaternion(), k = v3(1, 1, 1); this.cm.count = this.cs.length;
    this.cs.forEach((c, i) => { if (!c.down) { c.v.y -= 10 * dt; c.p.addScaledVector(c.v, dt); c.q.premultiply(q.setFromAxisAngle(c.a, c.w * dt)); if (c.p.y < c.s * 0.6 && c.v.y < 0) { c.p.y = c.s * 0.6; if (c.v.y < -1.2) { this.decal(1, c.p.x, 0, c.p.z, [0, 1, 0], rand(0.15, 0.3)); c.v.set(c.v.x * 0.4, -c.v.y * 0.25, c.v.z * 0.4); c.w *= 0.4; } else c.down = 1; } } this.cm.setMatrixAt(i, m.compose(c.p, c.q, k.setScalar(c.s))); });
    this.cm.instanceMatrix.needsUpdate = true;
  }

  // ---- marks on walls and floors
  initDecals() {
    const N = this.dN = 420, g = new T.InstancedBufferGeometry(), b = new T.PlaneGeometry(1, 1);
    g.index = b.index; g.setAttribute('position', b.attributes.position);
    this.dP = new T.InstancedBufferAttribute(new Float32Array(N * 4), 4); this.dA = new T.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    g.setAttribute('iP', this.dP); g.setAttribute('iA', this.dA); g.instanceCount = 0; this.dI = 0;
    const m = new T.ShaderMaterial({
      uniforms: { ...U }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: T.DoubleSide,
      vertexShader: `attribute vec4 iP, iA; varying vec3 vW, vN; varying vec2 vQ; varying vec2 vT; void main(){ vec3 n = iA.xyz; vec3 u = normalize(abs(n.y) > .5 ? vec3(1.,0.,0.) : cross(vec3(0.,1.,0.), n)); vec3 v = cross(n, u);
        float a = abs(n.y) > .5 ? iA.w * 17. : 0.; vec2 q = position.xy; q = vec2(q.x*cos(a)-q.y*sin(a), q.x*sin(a)+q.y*cos(a)); vW = iP.xyz + (u * q.x + v * q.y) * iP.w + n * .012; vN = n; vQ = position.xy * 2.; vT = vec2(floor(iA.w), fract(iA.w)); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`,
      fragmentShader: LIT + /* glsl */`
        varying vec3 vW, vN; varying vec2 vQ, vT;
        void main(){ float r = length(vQ), a = atan(vQ.y, vQ.x), s = vT.y * 91.; vec3 c; float o;
          if (vT.x < .5) { float e = r * (1. + .35 * (vn(vec2(a * 2.5 + s, s)) - .5)); o = (1. - smoothstep(.75, .95, e)); c = mix(vec3(.02), vec3(.72,.68,.6), smoothstep(.36, .5, e)); if (r > .5) o *= .8; }
          else if (vT.x < 1.5) { float e = vn(vQ * 2.6 + s) * .75 + vn(vQ * 7. + s * 2.) * .35; o = smoothstep(.02, .1, e - r * .72 - .08); if (h21(floor(vQ * 6. + s)) > .86 && r < .95) o = max(o, .9); c = vec3(.5, .03, .03) * (.75 + .4 * e); }
          else if (vT.x < 2.5) { float x = vQ.x + vQ.y * .5 * (vT.y - .5); float w = .16 * (1. - vQ.y * vQ.y); o = 1. - smoothstep(w * .7, w, abs(x)); c = vec3(.08,.06,.05); }
          else if (vT.x < 3.5) { float e = r * (1. + .5 * (vn(vQ * 3. + s) - .5)); o = .8 * (1. - smoothstep(.25, 1., e)); c = vec3(.05); }
          else { o = .34 * (1. - smoothstep(.1, 1., r)); gl_FragColor = vec4(0., 0., 0., o); return; }
          if (o < .02) discard; gl_FragColor = vec4(fogged(shade(c, vW, vN, 0.) , vW), o); }`,
    });
    const mesh = new T.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 1; this.scene.add(mesh); this.dg = g;
    // soft contact shadows share the shader through a second, per-frame mesh
    const s = new T.InstancedBufferGeometry(); s.index = b.index; s.setAttribute('position', b.attributes.position);
    this.sP = new T.InstancedBufferAttribute(new Float32Array(220 * 4), 4); this.sA = new T.InstancedBufferAttribute(new Float32Array(220 * 4), 4);
    this.sP.setUsage(T.DynamicDrawUsage); this.sA.setUsage(T.DynamicDrawUsage);
    s.setAttribute('iP', this.sP); s.setAttribute('iA', this.sA); s.instanceCount = 0; this.sg = s;
    const sm = new T.Mesh(s, m); sm.frustumCulled = false; sm.renderOrder = 1; this.scene.add(sm);
  }
  // type: 0 bullet hole, 1 blood, 2 axe cut, 3 scorch
  decal(type, x, y, z, n, size) {
    const i = this.dI++ % this.dN;
    this.dP.array.set([x, y, z, size], i * 4); this.dA.array.set([n[0], n[1], n[2], type + rand(0.02, 0.98)], i * 4);
    this.dP.needsUpdate = this.dA.needsUpdate = true; this.dg.instanceCount = Math.min(this.dI, this.dN);
  }
  shadows(list) {
    let n = 0;
    for (const [x, z, s, y = 0] of list) { if (n >= 220) break; this.sP.array.set([x, y, z, s], n * 4); this.sA.array.set([0, 1, 0, 4.5], n * 4); n++; }
    this.sg.instanceCount = n; this.sP.needsUpdate = this.sA.needsUpdate = true;
  }

  // ---- blood, sparks, dust
  initParticles() {
    const N = this.pN = 700, g = new T.BufferGeometry();
    this.pp = new T.BufferAttribute(new Float32Array(N * 3), 3); this.pc = new T.BufferAttribute(new Float32Array(N * 4), 4);
    this.pp.setUsage(T.DynamicDrawUsage); this.pc.setUsage(T.DynamicDrawUsage);
    g.setAttribute('position', this.pp); g.setAttribute('pc', this.pc);
    this.ps = Array.from({ length: N }, () => ({ l: 0 })); this.pI = 0;
    const m = new T.ShaderMaterial({
      uniforms: { ...U, uH: { value: 800 } },
      vertexShader: `attribute vec4 pc; uniform float uH; varying vec3 vC, vW; varying float vS; void main(){ vC = pc.rgb; vW = position; vS = step(1.5, pc.r); vec4 p = viewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = pc.a <= 0. ? 0. : max(1.5, abs(pc.a) * uH / max(.1, -p.z)); if (pc.a <= 0.) gl_Position = vec4(9.,9.,9.,1.); }`,
      fragmentShader: LIT + `varying vec3 vC, vW; varying float vS; void main(){ gl_FragColor = vec4(vS > .5 ? min(vC, 1.) : shade(vC, vW, vec3(0.,1.,0.), 0.) + vC * .12, 1.); }`,
    });
    this.pm = m; const p = new T.Points(g, m); p.frustumCulled = false; this.scene.add(p);
  }
  spray(kind, x, y, z, d, n) {
    for (let i = 0; i < n; i++) {
      const p = this.ps[this.pI++ % this.pN], S = kind === 'spark' || kind === 'fire', F = kind === 'fire', B = kind === 'blood';
      const sp = F ? rand(1, 9) : S ? rand(2, 7) : B ? rand(0.6, 4) : rand(0.4, 2.4), j = S ? 0.9 : 0.6;
      Object.assign(p, { k: kind, x, y, z, vx: (d[0] + rand(-j, j)) * sp, vy: (d[1] + rand(-j, j) + 0.25) * sp, vz: (d[2] + rand(-j, j)) * sp, l: S ? rand(0.15, 0.45) : B ? rand(0.5, 1.1) : rand(0.4, 0.9), s: F ? rand(0.06, 0.22) : S ? 0.02 : B ? rand(0.018, 0.05) : rand(0.025, 0.06) });
      p.c = F ? [2, rand(0.5, 1.5), 0.2] : S ? [2, 1.7, 0.7] : B ? [rand(0.45, 0.7), 0.03, 0.04] : kind === 'wood' ? [0.72, 0.52, 0.31] : [0.88, 0.87, 0.84];
    }
  }
  // ---- bullets in flight
  initTracers() {
    this.tm = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.ShaderMaterial({ vertexShader: `void main(){ gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.); }`, fragmentShader: `void main(){ gl_FragColor = vec4(1., .9, .55, 1.); }` }), 90);
    this.tm.count = 0; this.tm.frustumCulled = false; this.scene.add(this.tm);
  }
  flash(x, y, z, c, r, life) {
    const i = this.flashN++ % 4; Object.assign(this.flashes[i], { t: life, life, c }); U.uDP.value[i].set(x, y, z, r);
  }
  clearFx() { this.cs = []; this.cI = 0; this.shards = []; this.sI = 0; this.dI = 0; this.dg.instanceCount = 0; for (const p of this.ps) p.l = 0; }
  update(dt) {
    U.uTime.value += dt; this.stepShards(dt); this.stepChunks(dt);
    this.flashes.forEach((f, i) => { f.t = Math.max(0, f.t - dt); const k = f.t / f.life; U.uDC.value[i].set(f.c[0] * k, f.c[1] * k, f.c[2] * k); }); U.uDN.value = this.flashes.some(f => f.t > 0) ? 1 : 0;
    const P = this.pp.array, C = this.pc.array, busy = this.ps.some(p => p.l > 0); if (busy || this.fxOn) {
    this.ps.forEach((p, i) => {
      if (p.l <= 0) { C[i * 4 + 3] = 0; return; }
      p.l -= dt; p.vy -= (p.k === 'spark' ? 9 : 11) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.01) { p.y = 0.01; if (p.k === 'spark') { p.vy = -p.vy * 0.45; } else { if (p.k === 'blood' && p.s > 0.036) this.decal(1, p.x, 0, p.z, [0, 1, 0], rand(0.12, 0.3)); p.l = 0; } }
      P[i * 3] = p.x; P[i * 3 + 1] = p.y; P[i * 3 + 2] = p.z; C.set(p.c, i * 4); C[i * 4 + 3] = p.l > 0 ? p.s : 0;
    });
    this.pp.needsUpdate = this.pc.needsUpdate = true; } this.fxOn = busy;
    this.pm.uniforms.uH.value = innerHeight * this.scale / (2 * Math.tan(this.cam.fov * Math.PI / 360));
  }
  // The last few zombies, when nobody can find them: drawn once more over the finished picture, so that no wall hides them.
  // First the bodies in a see-through tint, then the same bodies a few points fatter, of which only the rim is left to see. Close by,
  // whoever the camera follows stays in front of them: body and hair (cover).
  initLone(skin) {
    const mat = (rim, frag, deep) => new T.ShaderMaterial({ colorWrite: +deep > 0, uniforms: { uB: { value: [0, 1, 2, 3, 4, 5, 6].map(() => new T.Matrix4()) }, uPx: { value: new T.Vector2() } }, side: T.DoubleSide, transparent: true, depthFunc: 2 /* less: every spot is tinted once */, vertexShader: skin + `uniform vec2 uPx; void main(){ mat4 m = skinM(); gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.); ${rim ? 'vec2 n = (projectionMatrix * viewMatrix * vec4(mat3(m) * normal, 0.)).xy / uPx; gl_Position.xy += n / max(length(n), 1e-5) * uPx * gl_Position.w;' : ''} }`, fragmentShader: `void main(){ gl_FragColor = ${frag}; gl_FragDepth = ${deep}; }` });
    this.hot = new T.Scene(); this.lone = [...[0, 1].map(() => mat(false, 'vec4(0.)', '0.')), ...[0, 1, 2].map(() => mat(false, 'vec4(1., .42, .08, .42)', '.1')), ...[0, 1, 2].map(() => mat(true, 'vec4(1., .55, .1, 1.)', '.2'))].map((m, i) => { const o = new T.Mesh(new T.BufferGeometry(), m); o.frustumCulled = false; o.renderOrder = i; this.hot.add(o); return o; });
    this.r.compile(this.hot, this.cam); this.hot.visible = false;
  }
  // chs: up to three of them
  reveal(chs, cover) {
    this.hot.visible = chs.length > 0; if (!chs.length) return; const put = (o, mesh, bone) => { o.visible = !!mesh; if (mesh) { o.geometry = mesh.geometry; o.material.uniforms.uB.value = bone; } }, [a, b, ...m] = this.lone;
    put(a, cover?.mesh, cover?.bone); put(b, cover?.top, cover && Array(7).fill(cover.bone[0])); m.forEach((o, i) => { const ch = chs[i % 3]; put(o, ch?.mesh, ch?.bone); o.material.uniforms.uPx.value.set(7 / innerWidth, 7 / innerHeight); });
  }
  // extra: [mesh, drawn?] pairs that also throw shadows this frame
  render(focus) {
    const c = focus || this.cam.position; this.shadowPass(this.sun1, this.sh1, [...this.cast1].map(([m, d]) => [m, d, m.visible && m.count !== 0 && !!(m.layers.mask & 2)]), U.uM1, c.x, 0, c.z);
    this.r.clear(); this.r.render(this.scene, this.cam);
    if (this.hot.visible) { this.r.clearDepth(); this.r.render(this.hot, this.cam); }
  }
}
export { T, M };
