// Renderer, shared lighting shader, level mesh, decals, particles, tracers and item meshes.
import * as T from '../../lib/18785a9-three.min.js';
import { W, D, M } from './map.js';
import { DEF, KINDS } from './items.js';
import { hex, rand } from './util.js';

T.ColorManagement.enabled = false;
const v3 = (x, y, z) => new T.Vector3(x, y, z);
const white = new T.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); white.needsUpdate = true;

// Uniforms every lit material shares by reference.
export const U = {
  uLM: { value: white }, uMap: { value: new T.Vector2(W, D) },
  uDP: { value: [0, 1, 2, 3].map(() => new T.Vector4(0, -99, 0, 1)) }, uDC: { value: [0, 1, 2, 3].map(() => v3(0, 0, 0)) },
  uFog: { value: v3(0.62, 0.45, 0.4) }, uTime: { value: 0 },
};
export const LIT = /* glsl */`
uniform sampler2D uLM; uniform vec2 uMap; uniform vec4 uDP[4]; uniform vec3 uDC[4]; uniform vec3 uFog; uniform float uTime;
vec3 shade(vec3 col, vec3 wp, vec3 n, float walls){
  vec4 l = texture2D(uLM, clamp((wp.xz + n.xz * .3) / uMap, 0., 1.));
  vec3 c = l.rgb * 2.1;
  c *= .72 + .3 * dot(n, vec3(.36, .82, .45));
  c *= mix(1., n.y > .5 ? l.a : mix(.72, 1., smoothstep(0., .7, wp.y)), walls);
  for (int i = 0; i < 4; i++) {
    vec3 d = uDP[i].xyz - wp; float q = length(d), f = max(0., 1. - q / uDP[i].w);
    c += uDC[i] * f * f * (.35 + .65 * max(0., dot(n, d / max(q, .01))));
  }
  return col * c;
}
vec3 fogged(vec3 c, vec3 wp){ return mix(c, uFog, smoothstep(26., 95., distance(wp, cameraPosition)) * .8); }
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
`;

export class Gfx {
  constructor(canvas) {
    this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.outputColorSpace = T.LinearSRGBColorSpace;
    this.scene = new T.Scene();
    this.cam = new T.PerspectiveCamera(72, 1, 0.04, 220);
    this.scale = Math.min(devicePixelRatio || 1, 2);
    this.slow = 0;
    this.sky();
    this.initDecals(); this.initParticles(); this.initTracers(); this.initItems(); this.initGates();
    this.flashN = 0;
    this.flashes = [0, 1, 2, 3].map(() => ({ t: 0, life: 1, c: [0, 0, 0] }));
    this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.r.setPixelRatio(this.scale); this.r.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }
  // Drops the resolution when a device cannot keep up.
  pace(dt) {
    this.slow = this.slow * 0.97 + (dt > 1 / 32 ? 0.03 : 0);
    if (this.slow > 0.72 && this.scale > 0.8) { this.scale = Math.max(0.75, this.scale * 0.8); this.slow = 0; this.resize(); }
  }
  sky() {
    const m = new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, uniforms: { uFog: U.uFog },
      vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }`,
      fragmentShader: `varying vec3 vD; uniform vec3 uFog; void main(){ vec3 d = normalize(vD); float h = clamp(d.y, 0., 1.);
        vec3 c = mix(uFog * 1.12, vec3(.93,.62,.38), smoothstep(0., .16, h)); c = mix(c, vec3(.42,.47,.55), smoothstep(.1, .6, h)); c = mix(c, vec3(.2,.27,.36), smoothstep(.5, 1., h));
        vec3 s = normalize(vec3(.6,.34,-.7)); float k = dot(d, s); c = mix(c, vec3(1.,.93,.74), smoothstep(.9945, .996, k)); c += vec3(.3,.16,.05) * pow(max(k, 0.), 14.);
        gl_FragColor = vec4(c, 1.); }`,
    });
    const s = new T.Mesh(new T.SphereGeometry(50, 24, 16), m); s.frustumCulled = false; s.renderOrder = -1;
    this.scene.add(s);
  }

  // ---- building
  level(map, light) {
    if (this.lv) { this.scene.remove(this.lv); this.lv.geometry.dispose(); this.lv.material.dispose(); U.uLM.value.dispose?.(); }
    const tex = new T.DataTexture(light, map.LW, map.LD); tex.magFilter = tex.minFilter = T.LinearFilter; tex.needsUpdate = true;
    U.uLM.value = tex;
    const g = new T.InstancedBufferGeometry(), b = new T.BoxGeometry(2, 2, 2), n = map.boxes.length;
    g.index = b.index; g.setAttribute('position', b.attributes.position); g.setAttribute('normal', b.attributes.normal);
    const P = new Float32Array(n * 3), H = new Float32Array(n * 3), Cc = new Float32Array(n * 4);
    map.boxes.forEach((o, i) => {
      P.set([(o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2, (o.z0 + o.z1) / 2], i * 3);
      H.set([(o.x1 - o.x0) / 2, (o.y1 - o.y0) / 2, (o.z1 - o.z0) / 2], i * 3);
      Cc.set([...hex(o.col), o.mat], i * 4);
    });
    g.setAttribute('iP', new T.InstancedBufferAttribute(P, 3)); g.setAttribute('iH', new T.InstancedBufferAttribute(H, 3)); g.setAttribute('iC', new T.InstancedBufferAttribute(Cc, 4));
    g.instanceCount = n;
    const m = new T.ShaderMaterial({
      uniforms: { ...U },
      vertexShader: `attribute vec3 iP, iH; attribute vec4 iC; varying vec3 vW, vN; varying vec4 vC; void main(){ vW = iP + position * iH; vN = normal; vC = iC; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`,
      fragmentShader: LIT + /* glsl */`
        varying vec3 vW, vN; varying vec4 vC;
        float ln(float v, float w){ float f = fwidth(v), d = abs(fract(v - .5) - .5); return (1. - smoothstep(w, w + f * 1.2, d)) * clamp(1. - f * 1.6, 0., 1.); }
        void main(){
          vec3 n = normalize(vN), c = vC.rgb; float m = floor(vC.a + .5);
          vec2 q = abs(n.y) > .5 ? vW.xz : abs(n.x) > .5 ? vW.zy : vW.xy;
          if (m == 9.) { gl_FragColor = vec4(fogged(c * 1.08, vW), 1.); return; }
          if (m == 1.) { float b = floor(q.y * 4.); c *= .92 + .16 * h21(vec2(b, 3.)); c *= 1. - .3 * ln(q.y * 4., .03); }
          else if (m == 2.) { float r = floor(q.y * 5.); vec2 u = vec2(q.x * 2. + mod(r, 2.) * .5, q.y * 5.); c *= .88 + .24 * h21(vec2(floor(u.x), r)); c = mix(c, vec3(.79,.72,.62), .6 * max(ln(u.x, .025), ln(u.y, .06))); }
          else if (m == 3.) { c *= .95 + .1 * vn(q * 1.7); c *= 1. - .14 * max(ln(q.x * .5, .006), ln(q.y * .5, .006)); }
          else if (m == 4.) { c *= 1. - .32 * ln(q.x * .8, .012); c *= 1. + .12 * smoothstep(.3, .5, abs(fract(q.x * .8) - .5)); if (abs(n.y) < .5) { vec2 r = fract(vec2(q.x * .8, q.y * 2.)) - vec2(.06, .5); c *= 1. - .35 * (1. - smoothstep(.02, .035, length(r * vec2(1.25, .5)))); } }
          else if (m == 6.) { vec2 t = floor(q); c *= .95 + .07 * mod(t.x + t.y, 2.); c *= 1. - .12 * max(ln(q.x, .008), ln(q.y, .008)); }
          else if (m == 7.) { c *= .86 + .26 * vn(q * .7) ; c *= .94 + .12 * step(.6, h21(floor(q * 5.))); }
          else if (m == 8.) { c *= .95 + .1 * step(.5, fract((q.x + q.y) * .5)); }
          else if (m == 10.) { c *= .85 + .3 * step(.45, h21(floor(q * 4.))); }
          else if (m == 11.) { float b = floor(q.y * 3.); c *= .9 + .18 * h21(vec2(b, floor(q.x * .5 + b * .37))); c *= 1. - .22 * ln(q.y * 3., .02); }
          if (abs(n.y) < .5 && m != 7. && (m < 4. && vW.y < .13)) c *= .72;
          gl_FragColor = vec4(fogged(shade(c, vW, n, 1.), vW), 1.);
        }`,
    });
    this.lv = new T.Mesh(g, m); this.lv.frustumCulled = false; this.scene.add(this.lv);
    this.clearFx();
  }

  // ---- small lit boxes: items, doors, planks
  litMat() {
    return new T.ShaderMaterial({
      uniforms: { ...U },
      vertexShader: `attribute vec3 vc; attribute float iG; varying vec3 vW, vN, vK; varying float vG; void main(){ mat4 m = modelMatrix * instanceMatrix; vec4 w = m * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(m) * normal); vK = vc; vG = iG;
        #ifdef USE_INSTANCING_COLOR
        vK *= instanceColor;
        #endif
        gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: LIT + `varying vec3 vW, vN, vK; varying float vG; void main(){ vec3 c = shade(vK, vW, normalize(vN), 0.); c = max(c, vK * .16); c += vG * (.22 + .16 * sin(uTime * 6.)) * vec3(1., .95, .75); gl_FragColor = vec4(fogged(c, vW), 1.); }`,
    });
  }
  boxesGeo(boxes) {
    const pos = [], nor = [], col = [], idx = [], b = new T.BoxGeometry(1, 1, 1), p = b.attributes.position, n = b.attributes.normal;
    boxes.forEach((o, k) => {
      const c = hex(o[6]);
      for (let i = 0; i < 24; i++) { pos.push(p.getX(i) * o[3] + o[0], p.getY(i) * o[4] + o[1], p.getZ(i) * o[5] + o[2]); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(...c); }
      for (let i = 0; i < 36; i++) idx.push(b.index.getX(i) + k * 24);
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array(nor), 3)); g.setAttribute('vc', new T.BufferAttribute(new Float32Array(col), 3)); g.setIndex(idx);
    return g;
  }
  inst(boxes, cap) {
    const g = this.boxesGeo(boxes), glow = new T.InstancedBufferAttribute(new Float32Array(cap), 1);
    glow.setUsage(T.DynamicDrawUsage); g.setAttribute('iG', glow);
    const m = new T.InstancedMesh(g, this.mat || (this.mat = this.litMat()), cap);
    m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.count = 0; m.frustumCulled = false; m.glow = glow; m.cap = cap;
    this.scene.add(m);
    return m;
  }
  initItems() { this.items = {}; for (const k of KINDS) this.items[k] = this.inst(DEF[k].boxes, k === 'plank' ? 160 : 40); }
  beginItems() { for (const k in this.items) this.items[k].count = 0; }
  item(kind, mat, glow) {
    const m = this.items[kind]; if (m.count >= m.cap) return;
    m.glow.array[m.count] = glow ? 1 : 0; m.setMatrixAt(m.count++, mat);
  }
  endItems() { for (const k in this.items) { const m = this.items[k]; m.instanceMatrix.needsUpdate = true; m.glow.needsUpdate = true; } }
  initGates() { this.gm = this.inst([[0, 0, 0, 1, 1, 1, 0xffffff]], 700); this.gm.setColorAt(0, new T.Color(1, 1, 1)); this.gm.instanceColor.setUsage(T.DynamicDrawUsage); }
  // Doors hang on one side; planks are nailed across both faces.
  drawGates(gates, dt, glowId) {
    const m = this.gm, X = new T.Matrix4(), Y = new T.Matrix4(), c = new T.Color(); m.count = 0;
    const put = (g, loc, col) => { m.glow.array[m.count] = g.id === glowId ? 1 : 0; m.setColorAt(m.count, c.setHex(col)); m.setMatrixAt(m.count++, loc); };
    for (const g of gates) {
      const base = g.ax === 0 ? 0 : Math.PI / 2;
      const want = g.door === 2 ? g.dir * 1.75 : 0; g.ang += (want - g.ang) * Math.min(1, dt * 7);
      X.makeRotationY(base).setPosition(g.x, 0, g.z);
      const frame = (sx, sy, sz, px, py) => put(g, X.clone().multiply(Y.makeScale(sx, sy, sz).setPosition(px, py, 0)), 0x6e5a45);
      frame(0.08, 2.3, g.th + 0.1, -0.79, 1.15); frame(0.08, 2.3, g.th + 0.1, 0.79, 1.15); frame(1.66, 0.09, g.th + 0.1, 0, 2.29);
      if (g.door) {
        const H = X.clone().multiply(Y.makeTranslation(-0.75, 0, 0)).multiply(new T.Matrix4().makeRotationY(g.ang));
        const col = [0xc7683f, 0x4f8d86, 0xd9a441, 0x8c5f3c][g.id % 4];
        put(g, H.clone().multiply(Y.makeScale(1.48, 2.22, 0.07).setPosition(0.75, 1.12, 0)), g.hp < 60 ? 0x8a5b40 : col);
        put(g, H.clone().multiply(Y.makeScale(0.08, 0.08, 0.2).setPosition(1.36, 1.05, 0)), 0xe2d9b8);
      }
      for (let q = 0; q < 4; q++) if (g.planks >> q & 1) {
        const tilt = ((g.id * 7 + q * 13) % 9 - 4) * 0.022, side = (g.th / 2 + 0.05) * (q % 2 ? 1 : -1);
        put(g, X.clone().multiply(new T.Matrix4().makeRotationZ(tilt)).multiply(Y.makeScale(1.95, 0.2, 0.05).setPosition(0, 0.4 + q * 0.5, side)), q % 2 ? 0xb9854f : 0xa87443);
      }
    }
    m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = m.glow.needsUpdate = true;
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
          else { o = .42 * (1. - smoothstep(.2, 1., r)); gl_FragColor = vec4(0., 0., 0., o); return; }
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
  // type: 0 bullet hole, 1 blood, 2 axe cut
  decal(type, x, y, z, n, size) {
    const i = this.dI++ % this.dN;
    this.dP.array.set([x, y, z, size], i * 4); this.dA.array.set([n[0], n[1], n[2], type + rand(0.02, 0.98)], i * 4);
    this.dP.needsUpdate = this.dA.needsUpdate = true; this.dg.instanceCount = Math.min(this.dI, this.dN);
  }
  shadows(list) {
    let n = 0;
    for (const [x, z, s, y = 0] of list) { if (n >= 220) break; this.sP.array.set([x, y, z, s], n * 4); this.sA.array.set([0, 1, 0, 3.5], n * 4); n++; }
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
      const p = this.ps[this.pI++ % this.pN], S = kind === 'spark', B = kind === 'blood';
      const sp = S ? rand(2, 7) : B ? rand(0.6, 4) : rand(0.4, 2.4), j = S ? 0.9 : 0.6;
      Object.assign(p, { k: kind, x, y, z, vx: (d[0] + rand(-j, j)) * sp, vy: (d[1] + rand(-j, j) + 0.25) * sp, vz: (d[2] + rand(-j, j)) * sp, l: S ? rand(0.15, 0.45) : B ? rand(0.5, 1.1) : rand(0.4, 0.9), s: S ? 0.02 : B ? rand(0.018, 0.05) : rand(0.025, 0.06) });
      p.c = S ? [2, 1.7, 0.7] : B ? [rand(0.45, 0.7), 0.03, 0.04] : kind === 'wood' ? [0.62, 0.42, 0.24] : [0.75, 0.72, 0.66];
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
  clearFx() { this.dI = 0; this.dg.instanceCount = 0; for (const p of this.ps) p.l = 0; }
  update(dt) {
    U.uTime.value += dt;
    this.flashes.forEach((f, i) => { f.t = Math.max(0, f.t - dt); const k = f.t / f.life; U.uDC.value[i].set(f.c[0] * k, f.c[1] * k, f.c[2] * k); });
    const P = this.pp.array, C = this.pc.array;
    this.ps.forEach((p, i) => {
      if (p.l <= 0) { C[i * 4 + 3] = 0; return; }
      p.l -= dt; p.vy -= (p.k === 'spark' ? 9 : 11) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.01) { p.y = 0.01; if (p.k === 'spark') { p.vy = -p.vy * 0.45; } else { if (p.k === 'blood' && p.s > 0.036) this.decal(1, p.x, 0, p.z, [0, 1, 0], rand(0.12, 0.3)); p.l = 0; } }
      P[i * 3] = p.x; P[i * 3 + 1] = p.y; P[i * 3 + 2] = p.z; C.set(p.c, i * 4); C[i * 4 + 3] = p.l > 0 ? p.s : 0;
    });
    this.pp.needsUpdate = this.pc.needsUpdate = true;
    this.pm.uniforms.uH.value = innerHeight * this.scale / (2 * Math.tan(this.cam.fov * Math.PI / 360));
  }
  render() { this.r.render(this.scene, this.cam); }
}
export { T, M };
