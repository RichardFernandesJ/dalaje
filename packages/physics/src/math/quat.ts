import type { Vec3 } from '@ldv/shared';
import { cross, dot, normalize } from './vec3';

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const quatIdentity = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });

export const quatMul = (a: Quat, b: Quat): Quat => ({
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
});

export function quatNormalize(q: Quat): Quat {
  const l = Math.hypot(q.x, q.y, q.z, q.w);
  return l > 1e-12 ? { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l } : quatIdentity();
}

/** Rotaciona v por q: v + w*t + u×t, com t = 2 u×v. */
export function rotateVec(q: Quat, v: Vec3): Vec3 {
  const u = { x: q.x, y: q.y, z: q.z };
  const t = cross(u, v);
  t.x *= 2;
  t.y *= 2;
  t.z *= 2;
  const ut = cross(u, t);
  return { x: v.x + q.w * t.x + ut.x, y: v.y + q.w * t.y + ut.y, z: v.z + q.w * t.z + ut.z };
}

/** Menor rotação que leva `from` até `to` (vetores unitários). */
export function quatFromTo(from: Vec3, to: Vec3): Quat {
  const d = dot(from, to);
  if (d < -0.999999) {
    const axis = normalize(cross(Math.abs(from.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 }, from));
    return { x: axis.x, y: axis.y, z: axis.z, w: 0 };
  }
  const c = cross(from, to);
  return quatNormalize({ x: c.x, y: c.y, z: c.z, w: 1 + d });
}

/** Integra velocidade angular (referencial do mundo) por dt. */
export function integrateQuat(q: Quat, omega: Vec3, dt: number): Quat {
  const dq = quatMul({ x: omega.x, y: omega.y, z: omega.z, w: 0 }, q);
  return quatNormalize({
    x: q.x + 0.5 * dt * dq.x,
    y: q.y + 0.5 * dt * dq.y,
    z: q.z + 0.5 * dt * dq.z,
    w: q.w + 0.5 * dt * dq.w,
  });
}
