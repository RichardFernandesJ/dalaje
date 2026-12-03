import type { Vec3 } from '@ldv/shared';
import { closestPointsSegments } from './closest';

/** O que o motor precisa de uma linha (StringLine implementa). */
export interface CollisionBody {
  readonly id: number;
  readonly particleCount: number;
  readonly collisionRadius: number;
  position(i: number, out?: Vec3): Vec3;
  velocity(i: number, out?: Vec3): Vec3;
  invMass(i: number): number;
  nudge(i: number, dx: number, dy: number, dz: number): void;
  addVelocity(i: number, dx: number, dy: number, dz: number): void;
  segmentActive(i: number): boolean;
}

export interface CollisionOptions {
  contactMargin: number;
  cellSize: number;
  friction: number;
  /** s, constante de tempo do filtro da força normal. */
  normalForceSmoothingS: number;
}

export interface LineContact {
  bodyA: number;
  segA: number;
  bodyB: number;
  segB: number;
  /** Distância mínima entre os eixos dos segmentos (após a resolução). */
  distance: number;
  penetration: number;
  point: Vec3;
  /** Normal de contato, de A para B. */
  normal: Vec3;
  /** Velocidade de B relativa a A no ponto de contato. */
  relativeVelocity: Vec3;
  /** Direção do deslizamento (unitária, tangente à superfície de contato). */
  slideDir: Vec3;
  slideSpeed: number;
  /** Força normal de contato (N), filtrada no tempo. */
  normalForce: number;
  /** Ângulo agudo entre as direções das duas linhas (rad). 0 = paralelas. */
  crossAngle: number;
}

interface Pair {
  a: CollisionBody;
  sa: number;
  b: CollisionBody;
  sb: number;
  n0: Vec3;
}

const key = (v: number) => v;
const hash3 = (x: number, y: number, z: number) => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) | 0;

/**
 * LineCollisionEngine — colisão 3D entre segmentos com espessura (cápsulas).
 *
 * 1. `prepare()` (antes do subpasso físico): broad phase em grade espacial 3D e, para cada par de
 *    segmentos de linhas diferentes a menos de `contactMargin`, guarda a normal de contato n₀ (A→B).
 * 2. `resolve(h)` (depois do subpasso): se a folga (cB − cA)·n₀ < rA + rB — inclusive se o par se
 *    cruzou durante o passo (folga negativa) — separa as linhas por correção de posição ponderada pelas
 *    massas inversas, anula a velocidade normal de aproximação e aplica atrito de Coulomb.
 * A normal vem do instante anterior, então linhas rápidas não "atravessam" uma à outra (anti-tunneling).
 * Só há contato quando a distância 3D é pequena: cruzamento apenas visual na projeção não conta.
 */
export class LineCollisionEngine {
  contacts: LineContact[] = [];
  private pairs: Pair[] = [];
  private forces = new Map<string, number>();
  private seen = new Set<string>();

  constructor(public opts: CollisionOptions) {}

  prepare(bodies: CollisionBody[]): void {
    this.pairs = [];
    const { cellSize, contactMargin } = this.opts;
    const grid = new Map<number, Array<{ body: number; seg: number }>>();
    const segCache: Array<Array<[Vec3, Vec3] | null>> = bodies.map((b) => {
      const pts: Vec3[] = [];
      for (let i = 0; i < b.particleCount; i++) pts.push(b.position(i));
      return pts.slice(0, -1).map((p, i) => (b.segmentActive(i) ? ([p, pts[i + 1]!] as [Vec3, Vec3]) : null));
    });

    for (let bi = 0; bi < bodies.length; bi++) {
      const m = contactMargin + bodies[bi]!.collisionRadius;
      segCache[bi]!.forEach((seg, si) => {
        if (!seg) return;
        const [p, q] = seg;
        const x0 = Math.floor((Math.min(p.x, q.x) - m) / cellSize), x1 = Math.floor((Math.max(p.x, q.x) + m) / cellSize);
        const y0 = Math.floor((Math.min(p.y, q.y) - m) / cellSize), y1 = Math.floor((Math.max(p.y, q.y) + m) / cellSize);
        const z0 = Math.floor((Math.min(p.z, q.z) - m) / cellSize), z1 = Math.floor((Math.max(p.z, q.z) + m) / cellSize);
        for (let x = x0; x <= x1; x++)
          for (let y = y0; y <= y1; y++)
            for (let z = z0; z <= z1; z++) {
              const k = key(hash3(x, y, z));
              let cell = grid.get(k);
              if (!cell) grid.set(k, (cell = []));
              cell.push({ body: bi, seg: si });
            }
      });
    }

    const done = new Set<string>();
    for (const cell of grid.values()) {
      for (let i = 0; i < cell.length; i++)
        for (let j = i + 1; j < cell.length; j++) {
          let A = cell[i]!, B = cell[j]!;
          if (A.body === B.body) continue;
          if (A.body > B.body) [A, B] = [B, A];
          const id = `${A.body}:${A.seg}|${B.body}:${B.seg}`;
          if (done.has(id)) continue;
          done.add(id);
          const [p1, q1] = segCache[A.body]![A.seg]!;
          const [p2, q2] = segCache[B.body]![B.seg]!;
          const c = closestPointsSegments(p1, q1, p2, q2);
          const limit = contactMargin + bodies[A.body]!.collisionRadius + bodies[B.body]!.collisionRadius;
          if (c.distance > limit) continue;
          let n: Vec3;
          if (c.distance > 1e-9) n = { x: (c.c2.x - c.c1.x) / c.distance, y: (c.c2.y - c.c1.y) / c.distance, z: (c.c2.z - c.c1.z) / c.distance };
          else {
            const t1 = { x: q1.x - p1.x, y: q1.y - p1.y, z: q1.z - p1.z };
            const t2 = { x: q2.x - p2.x, y: q2.y - p2.y, z: q2.z - p2.z };
            const cr = { x: t1.y * t2.z - t1.z * t2.y, y: t1.z * t2.x - t1.x * t2.z, z: t1.x * t2.y - t1.y * t2.x };
            const l = Math.hypot(cr.x, cr.y, cr.z);
            n = l > 1e-12 ? { x: cr.x / l, y: cr.y / l, z: cr.z / l } : { x: 0, y: 0, z: 1 };
          }
          this.pairs.push({ a: bodies[A.body]!, sa: A.seg, b: bodies[B.body]!, sb: B.seg, n0: n });
        }
    }
  }

  /** Resolve os pares capturados em `prepare` depois do passo físico de duração h. */
  resolve(h: number): LineContact[] {
    this.contacts = [];
    this.seen.clear();
    const mu = this.opts.friction;
    const kS = 1 - Math.exp(-h / Math.max(this.opts.normalForceSmoothingS, 1e-6));

    for (const { a, sa, b, sb, n0 } of this.pairs) {
      const pA0 = a.position(sa), pA1 = a.position(sa + 1), pB0 = b.position(sb), pB1 = b.position(sb + 1);
      const c = closestPointsSegments(pA0, pA1, pB0, pB1);
      const rSum = a.collisionRadius + b.collisionRadius;
      const gap = (c.c2.x - c.c1.x) * n0.x + (c.c2.y - c.c1.y) * n0.y + (c.c2.z - c.c1.z) * n0.z;
      if (gap >= rSum) continue;

      const { s, t } = c;
      const wa0 = a.invMass(sa), wa1 = a.invMass(sa + 1), wb0 = b.invMass(sb), wb1 = b.invMass(sb + 1);
      const wA = (1 - s) * (1 - s) * wa0 + s * s * wa1;
      const wB = (1 - t) * (1 - t) * wb0 + t * t * wb1;
      const wSum = wA + wB;
      if (wSum <= 0) continue;

      // posição: empurra A para −n e B para +n
      const pen = rSum - gap;
      const dl = pen / wSum;
      a.nudge(sa, -n0.x * wa0 * (1 - s) * dl, -n0.y * wa0 * (1 - s) * dl, -n0.z * wa0 * (1 - s) * dl);
      a.nudge(sa + 1, -n0.x * wa1 * s * dl, -n0.y * wa1 * s * dl, -n0.z * wa1 * s * dl);
      b.nudge(sb, n0.x * wb0 * (1 - t) * dl, n0.y * wb0 * (1 - t) * dl, n0.z * wb0 * (1 - t) * dl);
      b.nudge(sb + 1, n0.x * wb1 * t * dl, n0.y * wb1 * t * dl, n0.z * wb1 * t * dl);

      // velocidades no ponto de contato
      const vA0 = a.velocity(sa), vA1 = a.velocity(sa + 1), vB0 = b.velocity(sb), vB1 = b.velocity(sb + 1);
      let rv = {
        x: (1 - t) * vB0.x + t * vB1.x - ((1 - s) * vA0.x + s * vA1.x),
        y: (1 - t) * vB0.y + t * vB1.y - ((1 - s) * vA0.y + s * vA1.y),
        z: (1 - t) * vB0.z + t * vB1.z - ((1 - s) * vA0.z + s * vA1.z),
      };
      const vn = rv.x * n0.x + rv.y * n0.y + rv.z * n0.z;
      const relBefore = rv;
      let jn = 0;
      if (vn < 0) {
        jn = -vn / wSum;
        this.impulse(a, sa, b, sb, s, t, { x: n0.x * jn, y: n0.y * jn, z: n0.z * jn }, wa0, wa1, wb0, wb1);
        rv = { x: rv.x + n0.x * -vn, y: rv.y + n0.y * -vn, z: rv.z + n0.z * -vn };
      }
      // força normal: correção de posição (Δλ/h²) + impulso de velocidade (j/h)
      const nInst = dl / (h * h) + jn / h;
      const k = `${a.id}:${sa}|${b.id}:${sb}`;
      const nF = (this.forces.get(k) ?? 0) + kS * (nInst - (this.forces.get(k) ?? 0));
      this.forces.set(k, nF);
      this.seen.add(k);

      // atrito de Coulomb: reduz a velocidade tangencial relativa até μ·N·h
      const vnow = rv.x * n0.x + rv.y * n0.y + rv.z * n0.z;
      const vt = { x: rv.x - n0.x * vnow, y: rv.y - n0.y * vnow, z: rv.z - n0.z * vnow };
      const vtMag = Math.hypot(vt.x, vt.y, vt.z);
      let slideDir: Vec3 = { x: 0, y: 0, z: 0 };
      if (vtMag > 1e-9) {
        slideDir = { x: vt.x / vtMag, y: vt.y / vtMag, z: vt.z / vtMag };
        const jf = Math.min(vtMag / wSum, mu * nF * h);
        this.impulse(a, sa, b, sb, s, t, { x: -slideDir.x * jf, y: -slideDir.y * jf, z: -slideDir.z * jf }, wa0, wa1, wb0, wb1);
      }

      const tA = { x: pA1.x - pA0.x, y: pA1.y - pA0.y, z: pA1.z - pA0.z };
      const tB = { x: pB1.x - pB0.x, y: pB1.y - pB0.y, z: pB1.z - pB0.z };
      const cosA = Math.abs(tA.x * tB.x + tA.y * tB.y + tA.z * tB.z) / (Math.hypot(tA.x, tA.y, tA.z) * Math.hypot(tB.x, tB.y, tB.z) || 1);
      this.contacts.push({
        bodyA: a.id, segA: sa, bodyB: b.id, segB: sb,
        distance: gap, penetration: pen,
        point: { x: 0.5 * (c.c1.x + c.c2.x), y: 0.5 * (c.c1.y + c.c2.y), z: 0.5 * (c.c1.z + c.c2.z) },
        normal: { ...n0 }, relativeVelocity: relBefore, slideDir, slideSpeed: vtMag,
        normalForce: nF, crossAngle: Math.acos(Math.min(1, cosA)),
      });
    }
    for (const k of this.forces.keys()) if (!this.seen.has(k)) this.forces.delete(k);
    return this.contacts;
  }

  /** Aplica o impulso J (vetor) sobre B (+) e A (−), distribuído pelas massas inversas e pesos s,t. */
  private impulse(a: CollisionBody, sa: number, b: CollisionBody, sb: number, s: number, t: number, J: Vec3, wa0: number, wa1: number, wb0: number, wb1: number) {
    a.addVelocity(sa, -J.x * wa0 * (1 - s), -J.y * wa0 * (1 - s), -J.z * wa0 * (1 - s));
    a.addVelocity(sa + 1, -J.x * wa1 * s, -J.y * wa1 * s, -J.z * wa1 * s);
    b.addVelocity(sb, J.x * wb0 * (1 - t), J.y * wb0 * (1 - t), J.z * wb0 * (1 - t));
    b.addVelocity(sb + 1, J.x * wb1 * t, J.y * wb1 * t, J.z * wb1 * t);
  }
}
