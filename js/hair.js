// Hair and hats: plain triangle models that sit on the head and move with it. Measured in metres from the middle of the
// head, y up, the face towards -z.
import { T } from './gfx.js';
import { rng } from './util.js';

const MID = 1.522, [HA, HB, HC] = [0.146, 0.156, 0.14], E = 2.5; // the head, as in body.js
const D = Math.PI / 180, TAU = Math.PI * 2;
const skull = d => ((Math.abs(d[0]) / HA) ** E + (Math.abs(d[1]) / HB) ** E + (Math.abs(d[2]) / HC) ** E) ** (-1 / E); // how far out the scalp is that way
const way = (az, ph) => [Math.sin(ph) * Math.sin(az), Math.cos(ph), -Math.sin(ph) * Math.cos(az)]; // az 0 is the face, ph 0 straight up
const len = p => Math.hypot(...p), out = (d, r) => d.map(v => v * r), lerp = (a, b, k) => a + (b - a) * k;
const shade = (h, k) => [16, 8, 0].map(s => Math.min(1, (h >> s & 255) / 255 * k));
// How far down the hair grows, in degrees from the top, at angles away from the face.
const line = pts => az => { const a = Math.abs(((az / D + 540) % 360) - 180); for (let i = 1; i < pts.length; i++) if (a <= pts[i][0]) return D * lerp(pts[i - 1][1], pts[i][1], (a - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0])); return D * pts[pts.length - 1][1]; };
const GROWS = line([[0, 50], [38, 54], [58, 74], [72, 98], [92, 100], [112, 112], [140, 122], [180, 124]]);

// A skin of hair over the scalp: n corners around, m rows down, thick(az, k) deep with k from 0 (top) to 1 (hairline).
function cap(add, n, m, grows, thick, bend, col) {
  const P = []; for (let j = 0; j <= m + 1; j++) P.push(Array.from({ length: n }, (_, i) => { const az = i / n * TAU, k = Math.min(1, j / m), a = j ? az : 0, d = way(a, grows(a) * k); return bend(out(d, skull(d) + (j > m ? -0.006 : thick(a, k, d))), a, j > m ? 2 : k); }));
  for (let j = 0; j <= m; j++) for (let i = 0; i < n; i++) { const a = P[j][i], b = P[j][(i + 1) % n], c = P[j + 1][(i + 1) % n], d = P[j + 1][i]; if (j) add(a, b, c, col(a, i, j)); add(a, c, d, col(d, i, j)); }
}
// Rings around the y axis: [radius, height, colour of the strip up to the next]. bend moves a point.
function turned(add, n, rings, bend = p => p) {
  const P = rings.map(([r, y], j) => Array.from({ length: n }, (_, i) => { const a = i / n * TAU; return bend([Math.sin(a) * r, y, -Math.cos(a) * r], a, j); }));
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < n; i++) { const q = (i + 1) % n, c = rings[j][2]; add(P[j][i], P[j][q], P[j + 1][q], typeof c === 'function' ? c(i, 0) : c); add(P[j][i], P[j + 1][q], P[j + 1][i], typeof c === 'function' ? c(i, 1) : c); }
}

const ease = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
// All but the afro lie close to the head.
const HAIR = {
  // Slept on, white to begin with: thick locks tossed every which way.
  1(add, R, W, hat) {
    const J = Array.from({ length: 300 }, () => R.range(-1, 1)); cap(add, 24, 8, GROWS, (az, k) => (k > 0.9 ? 0.007 : 0.014 + 0.005 * J[(Math.round(az / TAU * 24) * 7 + Math.round(k * 8) * 3) % 300]), p => p, (p, i, j) => shade(W, 0.9 + 0.05 * ((i * 2 + j) % 3)));
    const lock = (az, k, l, w, turn, rise) => {
      const d = way(az, GROWS(az) * k), b = out(d, skull(d) + 0.002); if (hat(b, d)) return;
      // it starts out along the scalp in the direction turn, lifts off and curls over sideways
      const u = [Math.cos(az), 0, Math.sin(az)], v = [d[1] * u[2], d[2] * u[0] - d[0] * u[2], -d[1] * u[0]], go = u.map((q, h) => q * Math.cos(turn) + v[h] * Math.sin(turn)), side = u.map((q, h) => -q * Math.sin(turn) + v[h] * Math.cos(turn)), curl = R.range(-0.5, 0.5);
      const ring = [[0, 1], [0.3, 1.05], [0.62, 0.84], [0.86, 0.5], [1, 0.14]].map(([t, f]) => { const c = b.map((q, h) => q + l * (go[h] * t * 0.75 + side[h] * curl * t * t + d[h] * rise * Math.sin(t * 2.1))); if (hat.low) c[1] = Math.min(c[1], hat.low - 0.02); return Array.from({ length: 6 }, (_, i) => { const a = i / 6 * TAU; return c.map((q, h) => q + (side[h] * Math.cos(a) * 1.2 + d[h] * Math.sin(a) * 0.55) * w * f); }); });
      for (let t = 0; t < 4; t++) for (let i = 0; i < 6; i++) { const n = (i + 1) % 6, c = shade(W, 0.9 + 0.1 * (i % 2)); add(ring[t][i], ring[t][n], ring[t + 1][n], c); add(ring[t][i], ring[t + 1][n], ring[t + 1][i], c); }
    };
    for (const [n, k, l, rise] of [[3, 0.14, 0.12, 0.62], [7, 0.4, 0.115, 0.55], [10, 0.68, 0.1, 0.45], [9, 0.9, 0.085, 0.38]]) for (let i = 0; i < n; i++) lock((i + R.range(-0.3, 0.3)) / n * TAU + k * 5, k + R.range(-0.05, 0.05), l * R.range(0.75, 1.2), R.range(0.024, 0.032), R.range(0, TAU), rise * R.range(0.7, 1.25));
  },
  // Yellow blond, blown up at the front, combed over and slicked back. Only the sides are short.
  2(add) {
    const grows = line([[0, 46], [35, 50], [56, 70], [70, 90], [92, 92], [112, 106], [140, 122], [180, 127]]), Y = 0xe9c04e, slim = d => ease(0.3, 0.68, Math.abs(d[0])) * (1 - ease(0.42, 0.74, d[1]));
    const thick = (az, k, d) => { const f = Math.max(0, Math.cos(az)), s = Math.abs(Math.sin(az)); return lerp(0.03 + 0.034 * f * k ** 0.7 * (k > 0.9 ? 0.75 : 1) + 0.014 * (1 - k) - 0.008 * s * k - (k > 0.9 ? 0.008 : 0), 0.007, slim(d)); };
    const comb = (p, az, k) => { if (k > 1) return p; const f = Math.max(0, Math.cos(az)) ** 1.5 * k, wide = 1 - slim(out(p, 1 / len(p))); return [p[0] * (1 + 0.03 * k * wide) + 0.022 * f, p[1] + 0.012 * f + 0.006 * Math.sin(p[0] * 30 + 1) * wide, p[2] - 0.03 * f + 0.02 * Math.max(0, -Math.cos(az)) * k * wide]; };
    cap(add, 30, 9, grows, thick, comb, (p, i, j) => shade(Y, 0.86 + 0.17 * (Math.sin((p[0] - p[2] * 0.3) * 120) > 0 ? 1 : 0) + 0.04 * (j % 2)));
    // the sweep: long locks from the front over to the side and back
    for (let i = 0; i < 7; i++) { const x = -0.085 + i * 0.027, at = (k, e) => { const q = [x + 0.035 * k + e, 1, lerp(-0.9, 0.95, k) * 0.13], l = Math.min(0.86, len([q[0] / 0.16, 0, q[2] / 0.16])), d = [q[0], Math.sqrt(1 - l * l) * 0.16, q[2]], h = len(d), u = d.map(v => v / h); return out(u, skull(u) + lerp(0.052 + 0.02 * (1 - k), 0.03, slim(u)) + (e ? -0.012 : 0.006)); }; for (let s = 0; s < 6; s++) { const a = s / 6, b = (s + 1) / 6, c = shade(Y, i % 2 ? 1.02 : 0.93), c2 = shade(Y, 0.86); add(at(a, 0), at(b, 0), at(b, 0.02), c); add(at(a, 0), at(b, 0.02), at(a, 0.02), c); add(at(a, 0), at(b, 0), at(b, -0.02), c2); add(at(a, 0), at(b, -0.02), at(a, -0.02), c2); } }
  },
  // Short hair, close to the head, with a side parting.
  3(add, R, c) {
    const J = Array.from({ length: 300 }, () => R.range(-1, 1)), part = -0.052, grows = line([[0, 46], [32, 49], [50, 62], [64, 86], [82, 95], [96, 92], [114, 104], [145, 115], [180, 117]]);
    cap(add, 34, 11, grows, (az, k, d) => { const t = ease(0.45, 0.8, d[1] + 0.1 * Math.max(0, -d[2])); return 0.007 + t * (0.006 + 0.007 * ease(0.1, 0.6, -d[2])) + 0.0012 * J[(Math.round(az / TAU * 34) * 7 + Math.round(k * 11) * 3) % 300]; },
      (p, az, k) => { if (k > 1 || p[1] < 0.07 || p[2] > 0.05) return p; return [p[0], p[1] - 0.005 * Math.exp(-(((p[0] - part) / 0.012) ** 2)), p[2]]; },
      (p, i, j) => shade(c, (p[1] > 0.07 ? 1 : 0.88) + 0.05 * ((i + (j >> 2)) % 3 - 1) - (Math.abs(p[0] - part) < 0.01 && p[1] > 0.07 && p[2] < 0.05 ? 0.14 : 0)));
  },
  // An afro: one big ball.
  4(add, R, c) {
    const J = Array.from({ length: 500 }, () => R.range(-1, 1)), O = [0, 0.08, 0.03], r = 0.222, grows = line([[0, 44], [32, 47], [52, 62], [70, 90], [88, 102], [115, 108], [180, 116]]);
    const ball = d => { const b = d[0] * O[0] + d[1] * O[1] + d[2] * O[2]; return b + Math.sqrt(b * b - len(O) ** 2 + r * r); };
    cap(add, 30, 15, grows, (az, k, d) => (ball(d) - skull(d)) * (1 - 0.8 * ease(0.86, 1.02, k)) + 0.005 * J[(Math.round(az / TAU * 30) * 13 + Math.round(k * 15) * 31) % 500] * (k < 0.99 ? 1 : 0), p => p, (p, i, j) => shade(c, 0.9 + 0.13 * J[(i * 11 + j * 29) % 500]));
  },
};
const TOP = [0.004, 0.019, 0.05, 0.016, 0.144]; // how high the hair stands on the crown

export const GREEN = 0x4d6b4a; // the militant's cap and jacket
const UP = 0.034, lift = l => l.map(([r, y, c]) => [r, y + UP, c]);
const HATS = {
  // Pinched crown, a band, a brim that dips at the front.
  1(add) {
    const B = shade(0x1e1e22, 1), B2 = shade(0x26262b, 1), N = shade(0x4a4a52, 1), long = p => [p[0], p[1], p[2] * 1.07];
    turned(add, 28, lift([[0.146, 0.066, B2], [0.2, 0.069, B], [0.25, 0.073, B2], [0.25, 0.066, B], [0.2, 0.061, B], [0.116, 0.058]]), (p, a, j) => { const k = [0, 0.45, 1, 1, 0.45, 0][j], f = Math.cos(a); return long([p[0], p[1] + k * (0.034 * Math.sin(a) ** 2 - 0.014 * Math.max(0, f) ** 2 + 0.018 * Math.max(0, -f) ** 2), p[2]]); });
    turned(add, 28, lift([[0.152, 0.062, N], [0.152, 0.1, N], [0.148, 0.1, B], [0.146, 0.145, B2], [0.136, 0.192, B], [0.12, 0.212, B2], [0.066, 0.205, B], [0, 0.198]]), (p, a, j) => {
      const f = Math.max(0, Math.cos(a)), dent = j > 2 ? Math.exp(-(((Math.abs(Math.atan2(p[0], -p[2])) - 0.62) / 0.3) ** 2)) * [0, 0, 0, 0.35, 1, 1, 0.5, 0][j] : 0, top = j > 3 ? Math.exp(-((p[0] / 0.034) ** 2)) * (j > 4 ? 0.032 : 0.008) : 0;
      return long([p[0] * (1 - 0.2 * dent), p[1] - top + (j > 3 ? 0.012 * f : 0), p[2] * (1 - 0.08 * dent)]); });
    const bow = (x, y, z) => long([x + 0.003, y + UP, z]); add(bow(-0.156, 0.066, -0.02), bow(-0.163, 0.082, 0), bow(-0.157, 0.1, -0.028), N); add(bow(-0.156, 0.066, 0.03), bow(-0.163, 0.082, 0), bow(-0.157, 0.1, 0.036), N);
  },
  // Tall, a little wider at the top, with a satin band.
  2(add) {
    const B = shade(0x1c1c20, 1), B2 = shade(0x232328, 1), N = shade(0x50505a, 1);
    turned(add, 28, lift([[0.146, 0.068, B2], [0.19, 0.07, B], [0.228, 0.074, B2], [0.231, 0.07, B2], [0.226, 0.066, B], [0.19, 0.062, B], [0.116, 0.06]]), (p, a, j) => [p[0], p[1] + [0, 0.35, 1, 1, 1, 0.35, 0][j] * (0.03 * Math.sin(a) ** 2 - 0.008 * Math.cos(a) ** 2), p[2] * 1.06]);
    turned(add, 28, lift([[0.152, 0.064, N], [0.151, 0.112, N], [0.147, 0.112, B], [0.144, 0.2, B2], [0.148, 0.28, B], [0.158, 0.344, B2], [0.154, 0.35, B], [0, 0.35]]), p => [p[0], p[1], p[2] * 1.02]);
  },
  // A kippah: a small shallow cap of six panels, resting on the back of the crown.
  3(add, R, tall) {
    const r = Math.asin(0.094 / (0.15 + tall)), tilt = 0.25, n = 24, lay = (a, k, h) => { const ph = r * k, d = way(a, ph), c = Math.cos(tilt), s = Math.sin(tilt), q = [d[0], d[1] * c - d[2] * s, d[1] * s + d[2] * c]; return out(q, skull(q) + tall + h); };
    const W = 0xf7f6f1, H = [0.013, 0.0125, 0.0105, 0.008, 0.0055]; for (let j = 0; j < 4; j++) for (let i = 0; i < n; i++) { const a = i / n * TAU, b = (i + 1) / n * TAU, seam = i % 4 === 0 ? 0.9 : 1, c = shade(W, j === 3 ? 0.87 : seam), A = lay(a, j / 4, H[j]), B = lay(b, j / 4, H[j]), C = lay(b, (j + 1) / 4, H[j + 1]), G = lay(a, (j + 1) / 4, H[j + 1]); if (j) add(A, B, C, c); add(A, C, G, c); if (j === 3) { const u = lay(a, 1.01, -0.006), v = lay(b, 1.01, -0.006); add(G, C, v, shade(W, 0.8)); add(G, v, u, shade(W, 0.8)); } }
    HATS.where = { r, tilt };
  },
  // A soldier's cap: a low drum a little higher in front, a sewn band, and a short curved peak.
  4(add) {
    const G = shade(GREEN, 0.98), G2 = shade(GREEN, 0.9), S = shade(GREEN, 0.6), T_ = shade(GREEN, 1.06), y0 = 0.088, drum = p => [p[0], p[1] + Math.max(0, (p[1] - y0) * 1.4) * (-p[2] * 0.9), p[2] * 1.03];
    turned(add, 32, [[0.15, y0 - 0.002, S], [0.1535, y0, G2], [0.1545, y0 + 0.03, S], [0.154, y0 + 0.033, G], [0.157, y0 + 0.07, (i, k) => shade(GREEN, i % 8 === 0 ? 0.9 : 1)], [0.155, y0 + 0.106, S], [0.1515, y0 + 0.111, T_], [0.08, y0 + 0.119, T_], [0, y0 + 0.121]], drum);
    const m = 14, w = 1.14, at = (i, k, h) => { const u = i / m * 2 - 1, a = u * w, f = Math.sqrt(Math.max(0, 1 - Math.abs(u) ** 2.6)) * k; return [Math.sin(a) * (0.151 + 0.006 * f), y0 + 0.006 + h - f * 0.02 - 0.012 * k * u * u, -Math.cos(a) * 0.155 - 0.074 * f]; };
    for (let i = 0; i < m; i++) for (const [a, b, c] of [[0, 0.82, G], [0.82, 1, G2]]) { for (const [h, q] of [[0.004, c], [-0.003, S]]) { const A = at(i, a, h), B = at(i + 1, a, h), C = at(i + 1, b, h), D_ = at(i, b, h); add(A, B, C, q); add(A, C, D_, q); } if (b === 1) { const A = at(i, 1, 0.004), B = at(i + 1, 1, 0.004), C = at(i + 1, 1, -0.003), D_ = at(i, 1, -0.003); add(A, B, C, S); add(A, C, D_, S); } }
    for (const s of [-1, 1]) for (const z of [-0.03, 0.03]) { const a = Math.atan2(s, -z * 7), q = (e, f) => drum([Math.sin(a + e) * 0.1585, y0 + 0.075 + f, -Math.cos(a + e) * 0.1585]); add(q(-0.025, 0), q(0.025, 0), q(0, 0.008), S); add(q(-0.025, 0), q(0.025, 0), q(0, -0.008), S); } // air holes
  },
};
const BRIM = [0, 0.096, 0.096, 0, 0.1]; // where a hat that covers the top of the head begins

const made = new Map();
// The model for this hair, hair colour and hat. Hair under a hat is pressed flat.
export function headgear(hair, color, hat) {
  const key = `${hair},${hair === 1 || hair > 2 ? color : 0},${hat}`; if (made.has(key)) return made.get(key);
  const P = [], N = [], C = [], add = (a, b, c, col) => {
    const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = len(n); if (l < 1e-9) return; const s = (n[0] * (a[0] + b[0] + c[0]) + n[1] * (a[1] + b[1] + c[1]) + n[2] * (a[2] + b[2] + c[2]) < 0 ? -1 : 1) / l;
    for (const p of [a, b, c]) { const o = add.soft / len(p), f = (1 - add.soft) * s; P.push(p[0], p[1] + MID, p[2]); N.push(n[0] * f + p[0] * o, n[1] * f + p[1] * o, n[2] * f + p[2] * o); C.push(...col); }
  }; add.soft = 0; // soft: how far the light treats it as one round shape rather than as facets
  const R = rng(4242), low = BRIM[hat] || 0, tall = TOP[hair]; if (hat) HATS[hat](add, R, tall); const k = hat === 3 ? HATS.where : null, axis = k && [0, Math.cos(k.tilt), Math.sin(k.tilt)];
  // Is this spot of the head under the hat?
  const under = (p, d = out(p, 1 / len(p))) => (low ? p[1] > low - 0.014 : k ? d[1] * axis[1] + d[2] * axis[2] > Math.cos(k.r * 1.12) : false); under.low = low;
  const flat = p => { const l = len(p), d = out(p, 1 / l), s = skull(d); if (under(p, d)) return out(d, Math.min(l, s + (k ? tall + 0.002 : 0.002))); return low ? out(d, Math.min(l, s + 0.016 + Math.max(0, low - 0.014 - p[1]) * 1.1)) : p; };
  add.soft = 0.55; if (hair) HAIR[hair]((a, b, c, col) => add(flat(a), flat(b), flat(c), col), rng(77 + hair), color, under);
  if (!P.length) { P.push(0, MID, 0, 0, MID, 0, 0, MID, 0); N.push(0, 1, 0, 0, 1, 0, 0, 1, 0); C.push(0, 0, 0, 0, 0, 0, 0, 0, 0); }
  const g = new T.BufferGeometry(), at = (n, a) => g.setAttribute(n, new T.BufferAttribute(new Float32Array(a), 3)); at('position', P); at('normal', N); at('tint', C); made.set(key, g); return g;
}
