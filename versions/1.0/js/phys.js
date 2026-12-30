// Rigid bodies (cannon-es): loose objects on the host, ragdolls and debris on every machine.
import * as C from '../../lib/6e16cc2-cannon-es.min.js';
import { T } from './gfx.js';
import { DEF } from './items.js';
import { M, W, D } from './map.js';
import { GATE_H, gateBlocked } from './world.js';

const G_STATIC = 1, G_OBJ = 2, G_RAG = 4;

// Only awake bodies look for contacts, using the level's own grid for walls.
class LevelBroadphase extends C.Broadphase {
  constructor(phys) { super(); this.p = phys; }
  collisionPairs(world, A, B) {
    const P = this.p, seen = ++P.stamp;
    if (P.floor) for (const b of P.dyn) {
      if (b.sleepState === 2) continue;
      if (b.aabbNeedsUpdate) b.updateAABB();
      const lo = b.aabb.lowerBound, hi = b.aabb.upperBound;
      if (lo.y < 0.1) { A.push(P.floor); B.push(b); }
      P.world.each(lo.x, lo.z, hi.x, hi.z, c => {
        for (const s of c) if (s.body && s.q !== seen * 1000 + b.id && s.x0 < hi.x && s.x1 > lo.x && s.z0 < hi.z && s.z1 > lo.z && s.y0 < hi.y && s.y1 > lo.y) { s.q = seen * 1000 + b.id; A.push(s.body); B.push(b); }
      });
      P.world.each(lo.x, lo.z, hi.x, hi.z, c => { for (const g of c) if (g.body && g.q !== seen * 1000 + b.id && lo.y < GATE_H && gateBlocked(g)) { g.q = seen * 1000 + b.id; if (g.x0 < hi.x && g.x1 > lo.x && g.z0 < hi.z && g.z1 > lo.z) { A.push(g.body); B.push(b); } } }, P.world.gcells);
    }
    const d = P.dyn;
    for (let i = 0; i < d.length; i++) for (let j = i + 1; j < d.length; j++) {
      const a = d[i], b = d[j];
      if ((a.sleepState === 2 && b.sleepState === 2) || !(a.collisionFilterMask & b.collisionFilterGroup) || !(b.collisionFilterMask & a.collisionFilterGroup)) continue;
      if (Math.abs(a.position.x - b.position.x) > 2 || Math.abs(a.position.z - b.position.z) > 2) continue;
      if (a.aabbNeedsUpdate) a.updateAABB(); if (b.aabbNeedsUpdate) b.updateAABB();
      if (a.aabb.overlaps(b.aabb)) { A.push(a); B.push(b); }
    }
  }
}

// Ragdoll: one body per part. off = body centre in part space.
const RP = [
  { sh: () => new C.Sphere(0.25), off: [0, 0, 0], m: 4 },
  { sh: () => new C.Box(new C.Vec3(0.28, 0.34, 0.16)), off: [0, 0, 0], m: 14 },
  { sh: () => new C.Box(new C.Vec3(0.08, 0.08, 0.26)), off: [0, 0, -0.27], m: 2 }, { sh: () => new C.Box(new C.Vec3(0.08, 0.08, 0.26)), off: [0, 0, -0.27], m: 2 },
  { sh: () => new C.Box(new C.Vec3(0.1, 0.25, 0.11)), off: [0, -0.25, 0], m: 4 }, { sh: () => new C.Box(new C.Vec3(0.1, 0.25, 0.11)), off: [0, -0.25, 0], m: 4 },
];
const JOINT = [[0, 0.6, 0], null, [-0.385, 0.27, 0], [0.385, 0.27, 0], [-0.15, -0.36, 0], [0.15, -0.36, 0]];
const p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3(), mm = new T.Matrix4(), o3 = new T.Vector3();

export class Phys {
  constructor(world) {
    this.world = world; this.stamp = 0; this.dyn = []; this.rags = []; this.acc = 0;
    const w = this.w = new C.World({ gravity: new C.Vec3(0, -13, 0), allowSleep: true });
    // The default matrix is quadratic in body count, and a building has well over a thousand wall bodies.
    w.collisionMatrix = new C.ObjectCollisionMatrix(); w.collisionMatrixPrevious = new C.ObjectCollisionMatrix();
    w.broadphase = new LevelBroadphase(this); w.solver.iterations = 7;
    w.defaultContactMaterial.friction = 0.45; w.defaultContactMaterial.restitution = 0.18;
    const fixed = (shape, x, y, z) => { const b = new C.Body({ mass: 0, shape, collisionFilterGroup: G_STATIC, collisionFilterMask: G_OBJ | G_RAG }); b.position.set(x, y, z); w.addBody(b); return b; };
    this.floor = fixed(new C.Plane(), 0, 0, 0); this.floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    for (const b of world.solids) b.body = fixed(new C.Box(new C.Vec3((b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2, (b.z1 - b.z0) / 2)), (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
    for (const g of world.gates) g.body = fixed(new C.Box(new C.Vec3((g.x1 - g.x0) / 2, GATE_H / 2, (g.z1 - g.z0) / 2)), g.x, GATE_H / 2, g.z);
  }
  addObj(kind, pos, quat, vel) {
    const d = DEF[kind], b = new C.Body({ mass: d.mass, shape: new C.Box(new C.Vec3(...d.half)), collisionFilterGroup: G_OBJ, collisionFilterMask: G_STATIC | G_OBJ, sleepSpeedLimit: 0.25, sleepTimeLimit: 0.6, linearDamping: 0.08, angularDamping: 0.25 });
    b.position.set(pos[0], pos[1], pos[2]); b.quaternion.set(...quat); if (vel) b.velocity.set(...vel);
    this.w.addBody(b); this.dyn.push(b); return b;
  }
  remove(b) { this.w.removeBody(b); const i = this.dyn.indexOf(b); if (i >= 0) this.dyn.splice(i, 1); }
  // Turns a posed character into a ragdoll that keeps driving its part matrices.
  ragdoll(ch, vel, imp, part) {
    if (this.rags.length > 9) this.freeze(this.rags[0]);
    const r = { ch, t: 0, bodies: [], joints: [], sc: ch.mats[1].getMaxScaleOnAxis() };
    RP.forEach((d, i) => {
      ch.mats[i].decompose(p, q, s); o3.set(...d.off).multiplyScalar(r.sc).applyQuaternion(q).add(p);
      const b = new C.Body({ mass: d.m, shape: d.sh(), collisionFilterGroup: G_RAG, collisionFilterMask: G_STATIC, linearDamping: 0.12, angularDamping: 0.45, sleepSpeedLimit: 0.3, sleepTimeLimit: 1 });
      b.position.set(o3.x, Math.max(0.12, o3.y), o3.z); b.quaternion.set(q.x, q.y, q.z, q.w); b.velocity.set(vel[0], vel[1], vel[2]);
      this.w.addBody(b); this.dyn.push(b); r.bodies.push(b);
    });
    for (let i = 0; i < 6; i++) if (JOINT[i]) {
      const j = JOINT[i], d = RP[i].off, k = r.sc;
      const pa = new C.Vec3(j[0] * k, j[1] * k, j[2] * k), pb = i === 0 ? new C.Vec3(0, 0, 0) : new C.Vec3(-d[0] * k, -d[1] * k, -d[2] * k);
      const c = i === 0 ? new C.ConeTwistConstraint(r.bodies[1], r.bodies[0], { pivotA: pa, pivotB: pb, axisA: new C.Vec3(0, 1, 0), axisB: new C.Vec3(0, 1, 0), angle: 0.5, twistAngle: 0.5 }) : new C.PointToPointConstraint(r.bodies[1], pa, r.bodies[i], pb);
      c.collideConnected = false; this.w.addConstraint(c); r.joints.push(c);
    }
    if (imp) { r.bodies[part].applyImpulse(new C.Vec3(imp[0] * 0.45, imp[1] * 0.45, imp[2] * 0.45)); r.bodies[1].applyImpulse(new C.Vec3(imp[0], imp[1] + 8, imp[2]), new C.Vec3(0, 0.25, 0)); }
    ch.rag = r; this.rags.push(r); return r;
  }
  push(ch, part, imp) { const r = ch.rag; if (!r || r.done) return; const b = r.bodies[part]; b.wakeUp(); b.applyImpulse(new C.Vec3(imp[0] * 0.6, imp[1] * 0.6, imp[2] * 0.6)); r.t = Math.min(r.t, 3); }
  freeze(r) { r.done = true; for (const c of r.joints) this.w.removeConstraint(c); for (const b of r.bodies) this.remove(b); const i = this.rags.indexOf(r); if (i >= 0) this.rags.splice(i, 1); }
  step(dt) {
    this.acc = Math.min(this.acc + dt, 0.05);
    while (this.acc >= 1 / 60) { this.w.step(1 / 60); this.acc -= 1 / 60; }
    for (const r of [...this.rags]) {
      r.bodies.forEach((b, i) => {
        const v = b.velocity.length(); if (v > 14) b.velocity.scale(14 / v, b.velocity);
        q.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
        o3.set(...RP[i].off).multiplyScalar(-r.sc).applyQuaternion(q).add(p.set(b.position.x, b.position.y, b.position.z));
        r.ch.mats[i].compose(o3, q, s.set(r.sc, r.sc, r.sc));
      });
      r.ch.done(); r.t += dt; if (r.t > 7) this.freeze(r);
    }
  }
}
export { C, M };
