import { describe, expect, it } from 'vitest';
import { LineCollisionEngine, closestPointsSegments, type CollisionBody } from '@ldv/physics';
import type { Vec3 } from '@ldv/shared';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** Linha sintética: polilinha com massas unitárias nas partículas internas. */
class PolyBody implements CollisionBody {
  vel: Vec3[];
  constructor(public id: number, public pts: Vec3[], public collisionRadius = 0.05, public cut = -1) {
    this.vel = pts.map(() => v(0, 0, 0));
  }
  get particleCount() { return this.pts.length; }
  position(i: number) { return { ...this.pts[i]! }; }
  velocity(i: number) { return { ...this.vel[i]! }; }
  invMass(i: number) { return i === 0 || i === this.pts.length - 1 ? 0 : 1; }
  nudge(i: number, dx: number, dy: number, dz: number) { const p = this.pts[i]!; p.x += dx; p.y += dy; p.z += dz; }
  addVelocity(i: number, dx: number, dy: number, dz: number) { const q = this.vel[i]!; q.x += dx; q.y += dy; q.z += dz; }
  segmentActive(i: number) { return i !== this.cut; }
}
const poly = (id: number, ...pts: Vec3[]) => new PolyBody(id, pts);
const engine = () => new LineCollisionEngine({ contactMargin: 0.3, cellSize: 2, friction: 0.35, normalForceSmoothingS: 0.001 });
const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe('closestPointsSegments (distância mínima 3D entre segmentos)', () => {
  it('cruzamento real: segmentos que se tocam têm distância 0', () => {
    const c = closestPointsSegments(v(-1, 0, 5), v(1, 0, 5), v(0, -1, 5), v(0, 1, 5));
    expect(c.distance).toBeCloseTo(0, 9);
    expect(c.s).toBeCloseTo(0.5, 9);
    expect(c.t).toBeCloseTo(0.5, 9);
  });
  it('cruzamento apenas visual: alturas diferentes => distância = diferença de altura', () => {
    const c = closestPointsSegments(v(-1, 0, 5), v(1, 0, 5), v(0, -1, 8), v(0, 1, 8));
    expect(c.distance).toBeCloseTo(3, 9);
  });
  it('paralelos: distância = separação lateral e flag parallel', () => {
    const c = closestPointsSegments(v(0, 0, 0), v(10, 0, 0), v(0, 0.5, 0), v(10, 0.5, 0));
    expect(c.distance).toBeCloseTo(0.5, 9);
    expect(c.parallel).toBe(true);
  });
  it('colineares sem sobreposição: distância entre as pontas', () => {
    const c = closestPointsSegments(v(0, 0, 0), v(1, 0, 0), v(3, 0, 0), v(5, 0, 0));
    expect(c.distance).toBeCloseTo(2, 9);
  });
  it('contato tangencial na ponta: distância até a extremidade', () => {
    const c = closestPointsSegments(v(0, 0, 0), v(1, 0, 0), v(1, 0.2, 0), v(1, 5, 0));
    expect(c.distance).toBeCloseTo(0.2, 9);
    expect(c.s).toBeCloseTo(1, 9);
    expect(c.t).toBeCloseTo(0, 9);
  });
  it('segmentos degenerados (pontos)', () => {
    expect(closestPointsSegments(v(0, 0, 0), v(0, 0, 0), v(3, 4, 0), v(3, 4, 0)).distance).toBeCloseTo(5, 9);
  });
  it('é simétrica: trocar os segmentos dá a mesma distância', () => {
    const a = [v(0.3, -1, 2), v(1.2, 2, 3.1)] as const, b = [v(-1, 0.4, 2.5), v(2, 0.7, 2.9)] as const;
    expect(closestPointsSegments(a[0], a[1], b[0], b[1]).distance).toBeCloseTo(closestPointsSegments(b[0], b[1], a[0], a[1]).distance, 12);
  });
});

describe('LineCollisionEngine — detecção', () => {
  it('cruzamento real em 3D gera contato', () => {
    const A = poly(0, v(-3, 0, 5), v(0, 0, 5), v(3, 0, 5));
    const B = poly(1, v(0, -3, 5), v(0, 0, 5.02), v(0, 3, 5.02));
    const e = engine();
    e.prepare([A, B]);
    const c = e.resolve(1 / 240);
    expect(c.length).toBeGreaterThan(0);
  });

  it('cruzamento apenas visual (alturas diferentes) NÃO gera contato', () => {
    const A = poly(0, v(-3, 0, 5), v(0, 0, 5), v(3, 0, 5));
    const B = poly(1, v(0, -3, 9), v(0, 0, 9), v(0, 3, 9));
    const e = engine();
    e.prepare([A, B]);
    expect(e.resolve(1 / 240)).toHaveLength(0);
  });

  it('linhas paralelas: contato só se a folga for menor que a soma dos raios', () => {
    const near = [poly(0, v(0, 0, 5), v(5, 0, 5), v(10, 0, 5)), poly(1, v(0, 0.08, 5), v(5, 0.08, 5), v(10, 0.08, 5))];
    const far = [poly(0, v(0, 0, 5), v(5, 0, 5), v(10, 0, 5)), poly(1, v(0, 0.2, 5), v(5, 0.2, 5), v(10, 0.2, 5))];
    const e1 = engine();
    e1.prepare(near);
    expect(e1.resolve(1 / 240).length).toBeGreaterThan(0); // folga 0,08 < raios 0,05+0,05
    const e2 = engine();
    e2.prepare(far);
    expect(e2.resolve(1 / 240)).toHaveLength(0); // folga 0,20 > 0,10
  });

  it('contato tangencial: exatamente na soma dos raios não penetra', () => {
    const A = poly(0, v(-3, 0, 5), v(0, 0, 5), v(3, 0, 5));
    const B = poly(1, v(0, -3, 5.1), v(0, 0, 5.1), v(0, 3, 5.1));
    const e = engine();
    e.prepare([A, B]);
    const c = e.resolve(1 / 240);
    const pen = c.reduce((m, k) => Math.max(m, k.penetration), 0);
    expect(pen).toBeLessThan(1e-6);
  });

  it('múltiplos contatos simultâneos', () => {
    const A = poly(0, v(-8, 0, 5), v(-4, 0, 5), v(0, 0, 5), v(4, 0, 5), v(8, 0, 5));
    // B cruza A em 3 pontos de x
    const B = poly(1, v(-4, -2, 5), v(-4, 0, 5.01), v(0, 0, 5.01), v(4, 0, 5.01), v(4, 2, 5));
    const e = engine();
    e.prepare([A, B]);
    const c = e.resolve(1 / 240);
    expect(c.length).toBeGreaterThanOrEqual(3);
    const segsA = new Set(c.map((k) => k.segA));
    expect(segsA.size).toBeGreaterThanOrEqual(2);
  });

  it('segmentos rompidos (inativos) não colidem', () => {
    const A = new PolyBody(0, [v(-3, 0, 5), v(0, 0, 5), v(3, 0, 5)], 0.05, 0);
    A.cut = 0; A.pts[1] = v(0, 0, 5);
    const B = poly(1, v(-3, 0.01, 4.99), v(-2, 0, 5.0), v(-1, 0.02, 5.0));
    const e = engine();
    e.prepare([A, B]);
    const c = e.resolve(1 / 240);
    expect(c.every((k) => k.segA !== 0)).toBe(true);
  });

  it('broad phase: mesmo resultado que força bruta e candidatos muito menores', () => {
    const mk = (id: number, y: number) => poly(id, ...Array.from({ length: 200 }, (_, i) => v(i * 1, y + 0.1 * Math.sin(i), 5)));
    const A = mk(0, 0), B = mk(1, 0.04);
    const e = engine();
    e.prepare([A, B]);
    const c = e.resolve(1 / 240);
    // força bruta: pares cuja distância inicial < soma dos raios
    let brute = 0;
    const A0 = mk(0, 0), B0 = mk(1, 0.04);
    for (let i = 0; i < 199; i++) for (let j = 0; j < 199; j++) {
      if (closestPointsSegments(A0.pts[i]!, A0.pts[i + 1]!, B0.pts[j]!, B0.pts[j + 1]!).distance < 0.1) brute++;
    }
    expect(c.length).toBeGreaterThan(0);
    expect(c.length).toBeLessThanOrEqual(brute);
    expect(e['pairs'].length).toBeLessThan(199 * 199 / 10);
  });
});

describe('LineCollisionEngine — resolução', () => {
  it('separa as linhas até a soma dos raios', () => {
    const A = poly(0, v(-3, 0, 5), v(0, 0, 5), v(3, 0, 5));
    const B = poly(1, v(0, -3, 5.04), v(0, 0, 5.04), v(0, 3, 5.04));
    const e = engine();
    e.prepare([A, B]);
    // passo físico "move" B para dentro de A
    B.pts[1]!.z = 5.0;
    e.resolve(1 / 240);
    const c = closestPointsSegments(A.pts[0]!, A.pts[1]!, B.pts[0]!, B.pts[1]!);
    expect(c.distance).toBeGreaterThanOrEqual(0.1 - 1e-6);
  });

  it('anti-tunneling: linha rápida que atravessou A durante o passo volta ao lado de origem', () => {
    const A = poly(0, v(-3, 0, 5), v(0, 0, 5), v(3, 0, 5));
    const B = poly(1, v(0, -3, 5.2), v(0, 0, 5.2), v(0, 3, 5.2));
    const e = engine();
    e.prepare([A, B]);
    B.pts[1]!.z = 4.6; // atravessou 0,6 m em um passo
    B.vel[1]!.z = -144;
    e.resolve(1 / 240);
    expect(B.pts[1]!.z - A.pts[1]!.z).toBeGreaterThanOrEqual(0.1 - 1e-6); // continua acima de A, separada pelos raios
    expect(B.vel[1]!.z - A.vel[1]!.z).toBeGreaterThanOrEqual(-1e-6); // velocidade relativa de aproximação removida
  });

  it('força normal positiva e direção de deslizamento perpendicular à normal', () => {
    const A = poly(0, v(-3, 0, 5), v(0, 0, 5), v(3, 0, 5));
    const B = poly(1, v(0, -3, 5.2), v(0, 0, 5.2), v(0, 3, 5.2));
    const e = engine();
    e.prepare([A, B]);
    B.pts[1]!.z = 5.0;
    B.vel[1]!.z = -2;
    B.vel[1]!.y = 6; // desliza
    const c = e.resolve(1 / 240)[0]!;
    expect(c.normalForce).toBeGreaterThan(0);
    expect(Math.abs(c.slideDir.x * c.normal.x + c.slideDir.y * c.normal.y + c.slideDir.z * c.normal.z)).toBeLessThan(1e-9);
    expect(c.slideSpeed).toBeGreaterThan(0);
    expect(c.relativeVelocity.y).toBeGreaterThan(0);
  });

  it('atrito de Coulomb reduz a velocidade tangencial, mas não a zera acima do limite μN', () => {
    const A = poly(0, v(-3, 0, 5), v(0, 0, 5), v(3, 0, 5));
    const B = poly(1, v(0, -3, 5.2), v(0, 0, 5.2), v(0, 3, 5.2));
    const e = engine();
    e.prepare([A, B]);
    B.pts[1]!.z = 5.0;
    B.vel[1]!.y = 50;
    e.resolve(1 / 240);
    expect(B.vel[1]!.y).toBeLessThan(50);
    expect(B.vel[1]!.y).toBeGreaterThan(0);
  });

  it('contatos fora de alcance não alteram nada (sem falsos positivos)', () => {
    const A = poly(0, v(-3, 0, 5), v(0, 0, 5), v(3, 0, 5));
    const B = poly(1, v(0, -3, 9), v(0, 0, 9), v(0, 3, 9));
    const before = JSON.stringify([A.pts, B.pts, A.vel, B.vel]);
    const e = engine();
    e.prepare([A, B]);
    e.resolve(1 / 240);
    expect(JSON.stringify([A.pts, B.pts, A.vel, B.vel])).toBe(before);
  });
});
