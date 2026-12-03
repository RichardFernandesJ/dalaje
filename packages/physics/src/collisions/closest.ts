import type { Vec3 } from '@ldv/shared';

export interface SegmentClosest {
  s: number; // parâmetro em [0,1] no segmento 1
  t: number; // parâmetro em [0,1] no segmento 2
  c1: Vec3;
  c2: Vec3;
  distance: number;
  /** true se os segmentos são (quase) paralelos: o ponto mais próximo não é único. */
  parallel: boolean;
}

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Pontos mais próximos entre os segmentos p1→q1 e p2→q2 em 3D (Ericson, Real-Time Collision Detection §5.1.9). */
export function closestPointsSegments(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3): SegmentClosest {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  const EPS = 1e-12;
  let s: number, t: number;
  let parallel = false;

  if (a <= EPS && e <= EPS) {
    s = t = 0;
  } else if (a <= EPS) {
    s = 0;
    t = clamp01(f / e);
  } else {
    const c = dot(d1, r);
    if (e <= EPS) {
      t = 0;
      s = clamp01(-c / a);
    } else {
      const b = dot(d1, d2);
      const denom = a * e - b * b;
      parallel = denom <= 1e-9 * a * e;
      s = parallel ? 0 : clamp01((b * f - c * e) / denom);
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }
  const c1 = { x: p1.x + d1.x * s, y: p1.y + d1.y * s, z: p1.z + d1.z * s };
  const c2 = { x: p2.x + d2.x * t, y: p2.y + d2.y * t, z: p2.z + d2.z * t };
  const d = sub(c2, c1);
  return { s, t, c1, c2, distance: Math.hypot(d.x, d.y, d.z), parallel };
}
