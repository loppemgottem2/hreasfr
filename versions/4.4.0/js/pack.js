// Squeezes body poses into short strings. A whole ragdoll is 45 characters: where the trunk is, then how
// each of the six parts is turned, and on stairs two more for how far each leg is drawn up. Limb positions follow from the joints, so they are never sent.
import * as T from '../../lib/6fe5dad-three.min.js';
import { REST, HEAD_Y, BODY_Y } from './doll.js';
import { clamp } from './util.js';

const AB = Array.from({ length: 92 }, (_, i) => String.fromCharCode(35 + i)).filter(c => c !== '\\').slice(0, 90), IX = Object.fromEntries(AB.map((c, i) => [c, i]));
const put = (v, lo, hi, n) => { const m = 90 ** n - 1; let k = Math.round(clamp((v - lo) / (hi - lo), 0, 1) * m), s = ''; for (let i = 0; i < n; i++) { s = AB[k % 90] + s; k = Math.floor(k / 90); } return s; };
const get = (s, at, lo, hi, n) => { let k = 0; for (let i = 0; i < n; i++) k = k * 90 + (IX[s[at + i]] ?? 0); return lo + k / (90 ** n - 1) * (hi - lo); };
const RANGE = [[-8, 104], [-4, 14], [-8, 94]];
const quat = q => { const s = q.w < 0 ? -1 : 1; return put(q.x * s, -1, 1, 2) + put(q.y * s, -1, 1, 2) + put(q.z * s, -1, 1, 2); };
const unquat = (s, at, o) => { const x = get(s, at, -1, 1, 2), y = get(s, at + 2, -1, 1, 2), z = get(s, at + 4, -1, 1, 2); return o.set(x, y, z, Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z))).normalize(); };
export const packBody = (p, q) => put(p.x, ...RANGE[0], 3) + put(p.y, ...RANGE[1], 3) + put(p.z, ...RANGE[2], 3) + quat(q);
export const unpackBody = (s, p, q) => { if (typeof s !== 'string' || s.length < 15) return false; p.set(get(s, 0, ...RANGE[0], 3), get(s, 3, ...RANGE[1], 3), get(s, 6, ...RANGE[2], 3)); unquat(s, 9, q); return true; };
export const packDoll = d => packBody(d.pos[1], d.rot[1]) + [0, 2, 3, 4, 5].map(i => quat(d.rot[i])).join('') + (d.bent ? put(d.bent[0], 0, 0.5, 1) + put(d.bent[1], 0, 0.5, 1) : '');
export const newPose = () => ({ p: new T.Vector3(), r: Array.from({ length: 6 }, () => new T.Quaternion()), b: [0, 0], got: 0 });
export const unpackDoll = (s, o) => { if (typeof s !== 'string' || s.length < 45) return false; unpackBody(s, o.p, o.r[1]); [0, 2, 3, 4, 5].forEach((i, k) => unquat(s, 15 + k * 6, o.r[i])); for (let i = 0; i < 2; i++) o.b[i] = s.length > 46 ? get(s, 45 + i, 0, 0.5, 1) : 0; o.got++; return true; };
const v = new T.Vector3();
// Where part i sits, given the trunk and that part's own rotation.
// b: how far the legs are drawn up.
export function place(i, trunk, r, s, out, b) {
  if (i === 1) return out.copy(trunk);
  if (i === 0) return out.set(0, (HEAD_Y - BODY_Y - 0.18) * s, 0).applyQuaternion(r[1]).add(trunk).add(v.set(0, 0.18 * s, 0).applyQuaternion(r[0]));
  out.set(REST[i][0] * s, (REST[i][1] - BODY_Y) * s, 0).applyQuaternion(r[1]).add(trunk);
  return b && i > 3 && b[i - 4] ? out.add(v.set(0, b[i - 4], 0).applyQuaternion(r[i])) : out;
}
