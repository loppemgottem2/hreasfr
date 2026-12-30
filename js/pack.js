// Squeezes body poses into short strings. A whole ragdoll is 61 characters: where the trunk is, how the
// head and the upper halves of the limbs are turned, how far each limb is folded, and how the feet are turned. Limb positions follow from the joints, so they are never sent.
import * as T from '../vendor/three.min.js';
import { REST, HEAD_Y, BODY_Y, HANG, PARTS, FORE, SHIN, FOOT, FOLD } from './doll.js';
import { clamp } from './util.js';

const RT = new T.Vector3(1, 0, 0), qf = new T.Quaternion();
const AB = Array.from({ length: 92 }, (_, i) => String.fromCharCode(35 + i)).filter(c => c !== '\\').slice(0, 90), IX = Object.fromEntries(AB.map((c, i) => [c, i]));
const put = (v, lo, hi, n) => { const m = 90 ** n - 1; let k = Math.round(clamp((v - lo) / (hi - lo), 0, 1) * m), s = ''; for (let i = 0; i < n; i++) { s = AB[k % 90] + s; k = Math.floor(k / 90); } return s; };
const get = (s, at, lo, hi, n) => { let k = 0; for (let i = 0; i < n; i++) k = k * 90 + (IX[s[at + i]] ?? 0); return lo + k / (90 ** n - 1) * (hi - lo); };
const RANGE = [[-8, 104], [-4, 14], [-8, 94]];
const quat = q => { const s = q.w < 0 ? -1 : 1; return put(q.x * s, -1, 1, 2) + put(q.y * s, -1, 1, 2) + put(q.z * s, -1, 1, 2); };
const unquat = (s, at, o) => { const x = get(s, at, -1, 1, 2), y = get(s, at + 2, -1, 1, 2), z = get(s, at + 4, -1, 1, 2); return o.set(x, y, z, Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z))).normalize(); };
export const packBody = (p, q) => put(p.x, ...RANGE[0], 3) + put(p.y, ...RANGE[1], 3) + put(p.z, ...RANGE[2], 3) + quat(q);
export const unpackBody = (s, p, q) => { if (typeof s !== 'string' || s.length < 15) return false; p.set(get(s, 0, ...RANGE[0], 3), get(s, 3, ...RANGE[1], 3), get(s, 6, ...RANGE[2], 3)); unquat(s, 9, q); return true; };
export const packDoll = d => packBody(d.pos[1], d.rot[1]) + [0, 2, 3, 4, 5, 10, 11].map(i => quat(d.rot[i])).join('') + [6, 7, 8, 9].map(i => put(d.fold(i), 0, FOLD, 1)).join('');
export const newPose = () => ({ p: new T.Vector3(), r: Array.from({ length: PARTS }, () => new T.Quaternion()), got: 0 });
export const unpackDoll = (s, o) => { if (typeof s !== 'string' || s.length < 61) return false; unpackBody(s, o.p, o.r[1]); [0, 2, 3, 4, 5, 10, 11].forEach((i, k) => unquat(s, 15 + k * 6, o.r[i])); for (let i = FORE; i < FOOT; i++) o.r[i].copy(o.r[HANG[i][0]]).multiply(qf.setFromAxisAngle(RT, get(s, 57 + i - FORE, 0, FOLD, 1) * (i < SHIN ? 1 : -1))); o.got++; return true; };
const v = new T.Vector3(), w = new T.Vector3();
// Where part i sits, given the trunk and that part's own rotation.
export function place(i, trunk, r, s, out) {
  if (i === 1) return out.copy(trunk);
  if (i === 0) return out.set(0, (HEAD_Y - BODY_Y - 0.18) * s, 0).applyQuaternion(r[1]).add(trunk).add(v.set(0, 0.18 * s, 0).applyQuaternion(r[0]));
  if (i >= FORE) { const [on, y, z] = HANG[i]; w.set(0, y * s, z * s).applyQuaternion(r[on]); return place(on, trunk, r, s, out).add(on < FORE ? w : v.set(0, y * s, z * s).applyQuaternion(r[on])); }
  return out.set(REST[i][0] * s, (REST[i][1] - BODY_Y) * s, 0).applyQuaternion(r[1]).add(trunk);
}
