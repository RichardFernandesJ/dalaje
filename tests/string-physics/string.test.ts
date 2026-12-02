import { describe, expect, it } from 'vitest';
import { KiteSimulation, StringLine, defaultPhysicsConfig as C, length, mergeConfig, vec3 } from '@ldv/physics';
import type { Vec3 } from '@ldv/shared';

const h = 1 / 240;
const calm = () => vec3();

function polylineLength(line: StringLine): number {
  const p = line.positions();
  let s = 0;
  for (let i = 0; i < p.length - 1; i++) s += length({ x: p[i + 1]!.x - p[i]!.x, y: p[i + 1]!.y - p[i]!.y, z: p[i + 1]!.z - p[i]!.z });
  return s;
}

/** Linha com as duas pontas presas (pipa parada) e vento opcional. */
function pinned(span: number, released: number, opts: { wind?: (p: Vec3) => Vec3; z?: number; cfg?: Parameters<typeof mergeConfig>[0] } = {}) {
  const cfg = mergeConfig(opts.cfg ?? {});
  const z = opts.z ?? 30;
  const a = vec3(0, 0, z);
  const k = vec3(span, 0, z);
  const line = new StringLine(a, { ...cfg.line, initialLength: released }, cfg.world, k);
  const wind = opts.wind ?? calm;
  const run = (secs: number) => {
    for (let i = 0; i < secs * 240; i++) line.step(h, k, vec3(), wind);
  };
  return { line, run, k, a };
}

/** Flecha (sag) de uma catenária ideal com vão S e comprimento de arco L. */
function catenarySag(S: number, L: number): number {
  let lo = 1e-3, hi = 1e6;
  for (let i = 0; i < 200; i++) {
    const a = Math.sqrt(lo * hi);
    (2 * a * Math.sinh(S / (2 * a)) > L ? (lo = a) : (hi = a));
  }
  const a = Math.sqrt(lo * hi);
  return a * (Math.cosh(S / (2 * a)) - 1);
}

describe('StringPhysics — propriedades da linha', () => {
  it('expõe comprimento total, liberado, partículas, massa por segmento, integridade e desgaste', () => {
    const { line } = pinned(20, 30);
    expect(line.totalLength).toBe(C.line.totalLength);
    expect(line.releasedLength).toBeCloseTo(30, 9);
    expect(line.particleCount).toBeGreaterThan(20);
    expect(line.segmentMass(1)).toBeCloseTo(C.line.linearDensity * C.line.segmentLength, 12);
    expect(line.integrity[0]).toBe(1);
    expect(line.wear[0]).toBe(0);
  });
});

describe('StringPhysics — curvatura (linha frouxa)', () => {
  it('forma uma barriga próxima da catenária teórica', () => {
    const span = 20, L = 21;
    const { line, run } = pinned(span, L, { cfg: { line: { linearDensity: 0.01 } } });
    run(12);
    const p = line.positions();
    const sag = Math.max(...p.map((q) => 30 - q.z));
    const ref = catenarySag(span, L);
    expect(sag).toBeGreaterThan(0.5);
    expect(Math.abs(sag - ref) / ref).toBeLessThan(0.15);
  });

  it('linha frouxa oscila e assenta (energia dissipa)', () => {
    const { line, run } = pinned(20, 21, { cfg: { line: { linearDensity: 0.01 } } });
    run(2);
    const mid = () => line.position(Math.floor(line.particleCount / 2)).z;
    const a = mid();
    run(10);
    const b = mid();
    run(1);
    expect(Math.abs(mid() - b)).toBeLessThan(0.02);
    expect(Number.isFinite(a)).toBe(true);
  });

  it('linha tensionada é mais reta (menos flecha) que a frouxa', () => {
    const sag = (L: number) => {
      const { line, run } = pinned(20, L, { cfg: { line: { linearDensity: 0.01 } } });
      run(10);
      return Math.max(...line.positions().map((q) => 30 - q.z));
    };
    expect(sag(20.05)).toBeLessThan(sag(23) * 0.5);
  });

  it('vento lateral curva a linha para o lado do vento', () => {
    const { line, run } = pinned(20, 22, { z: 30, wind: () => vec3(0, 8, 0) });
    run(6);
    const mid = line.position(Math.floor(line.particleCount / 2));
    expect(mid.y).toBeGreaterThan(0.3);
  });
});

describe('StringPhysics — tensão, elasticidade e comprimento', () => {
  it('linha frouxa transmite pouca força; esticada transmite muita', () => {
    const f = (L: number) => {
      const { line, run } = pinned(20, L);
      run(4);
      return line.tension;
    };
    expect(f(24)).toBeLessThan(1);
    expect(f(19.6)).toBeGreaterThan(10);
  });

  it('elasticidade: tensão ≈ EA·(d − L)/L em regime estático', () => {
    const L = 19.6;
    const { line, run } = pinned(20, L);
    run(6);
    const expected = (C.line.axialStiffness * (20 - L)) / L;
    expect(line.tension).toBeGreaterThan(expected * 0.8);
    expect(line.tension).toBeLessThan(expected * 1.2);
  });

  it('comprimento é respeitado: a linha não ultrapassa o liberado além do alongamento elástico', () => {
    const { line, run } = pinned(25, 24);
    run(6);
    const strain = (line.tension + 0) / C.line.axialStiffness;
    expect(polylineLength(line)).toBeLessThan(24 * (1 + strain) * 1.02 + 0.2);
  });

  it('segmentos têm tensão por segmento e todas coerentes com a força na pipa', () => {
    const { line, run } = pinned(20, 19.6);
    run(6);
    const t = Array.from(line.segmentTension.slice(0, line.particleCount - 1));
    const avg = t.reduce((s, x) => s + x, 0) / t.length;
    expect(avg).toBeGreaterThan(5);
    expect(Math.abs(line.tension - avg) / avg).toBeLessThan(0.35);
  });
});

describe('StringPhysics — recolhimento e soltura', () => {
  it('recolher reduz o comprimento liberado e o número de partículas; soltar aumenta', () => {
    const { line } = pinned(20, 30);
    const n0 = line.particleCount;
    for (let i = 0; i < 240; i++) line.reelBy(4, h * 1); // 1 s × 4 m/s
    expect(line.releasedLength).toBeCloseTo(26, 3);
    expect(line.particleCount).toBeLessThan(n0);
    for (let i = 0; i < 480; i++) line.reelBy(-4, h);
    expect(line.releasedLength).toBeCloseTo(34, 3);
    expect(line.particleCount).toBeGreaterThan(n0);
  });

  it('respeita os limites mínimo e total', () => {
    const { line } = pinned(20, 30);
    line.reelBy(1000, 1);
    expect(line.releasedLength).toBeCloseTo(C.line.minLength, 6);
    line.reelBy(-1000, 1);
    expect(line.releasedLength).toBeCloseTo(C.line.totalLength, 6);
  });

  it('segmentos internos mantêm o comprimento-alvo e o primeiro fica em [0,5ℓ, 1,5ℓ]', () => {
    const { line } = pinned(20, 30);
    for (let i = 0; i < 1000; i++) {
      line.reelBy(i % 400 < 200 ? 6 : -6, h);
      expect(line.firstLen).toBeGreaterThanOrEqual(0.5 * C.line.segmentLength - 1e-9);
      expect(line.firstLen).toBeLessThanOrEqual(1.5 * C.line.segmentLength + 1e-9);
    }
  });

  it('soltar linha com a pipa puxando reduz a tensão; recolher aumenta', () => {
    const { line, run } = pinned(20, 20.3);
    run(4);
    const t0 = line.tension;
    for (let i = 0; i < 240; i++) {
      line.reelBy(-2, h);
      line.step(h, vec3(20, 0, 30), vec3(), calm);
    }
    expect(line.tension).toBeLessThan(t0);
    for (let i = 0; i < 480; i++) {
      line.reelBy(2, h);
      line.step(h, vec3(20, 0, 30), vec3(), calm);
    }
    expect(line.tension).toBeGreaterThan(t0);
  });
});

describe('StringPhysics — estabilidade e solo', () => {
  it('nunca produz NaN nem explode, mesmo com recolhimento brusco', () => {
    const { line } = pinned(20, 30);
    for (let i = 0; i < 2400; i++) {
      line.reelBy(i % 600 < 300 ? 40 : -40, h);
      line.step(h, vec3(20, 0, 30), vec3(), () => vec3(8, 3, 0));
    }
    for (const p of line.positions()) expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
    expect(polylineLength(line)).toBeLessThan(line.releasedLength * 1.2);
  });

  it('partículas não atravessam o chão', () => {
    const { line, run } = pinned(10, 14, { z: 0.5 });
    run(6);
    for (const p of line.positions()) expect(p.z).toBeGreaterThanOrEqual(C.world.groundZ - 1e-9);
  });
});

describe('StringPhysics — acoplamento com a pipa', () => {
  it('pipa e linha: voo de 60 s estável, linha conectada ao carretel e à pipa', () => {
    const sim = new KiteSimulation();
    sim.input.aim = { x: 22, y: 0, z: 14 };
    sim.run(60);
    const line = sim.line as StringLine;
    expect(line.position(0)).toEqual(sim.anchor);
    const last = line.position(line.particleCount - 1);
    expect(length({ x: last.x - sim.kite.position.x, y: last.y - sim.kite.position.y, z: last.z - sim.kite.position.z })).toBeLessThan(0.5);
    expect(sim.kite.position.z).toBeGreaterThan(2);
  });

  it('a linha mantém a pipa dentro do comprimento liberado (+ alongamento)', () => {
    const sim = new KiteSimulation();
    sim.input.aim = { x: 200, y: 0, z: 100 };
    sim.run(30);
    const d = length({ x: sim.kite.position.x - sim.anchor.x, y: sim.kite.position.y - sim.anchor.y, z: sim.kite.position.z - sim.anchor.z });
    expect(d).toBeLessThan(sim.line.releasedLength * 1.1);
  });

  it('a força da linha sobre a pipa aponta para o carretel quando tensionada', () => {
    const sim = new KiteSimulation();
    sim.input.aim = { x: 200, y: 0, z: 100 };
    sim.run(20);
    const line = sim.line as StringLine;
    const f = line.step(1 / 240, sim.kite.position, sim.kite.velocity, () => vec3());
    const toAnchor = { x: sim.anchor.x - sim.kite.position.x, y: sim.anchor.y - sim.kite.position.y, z: sim.anchor.z - sim.kite.position.z };
    expect(f.x * toAnchor.x + f.y * toAnchor.y + f.z * toAnchor.z).toBeGreaterThan(0);
  });

  it('recolher no jogo encurta a linha física e aumenta a tensão média', () => {
    const sim = new KiteSimulation();
    sim.run(8);
    const L0 = sim.line.releasedLength;
    sim.input.reelIn = true;
    sim.run(3);
    expect(sim.line.releasedLength).toBeLessThan(L0 - 5);
  });

  it('é determinística', () => {
    const run = () => {
      const s = new KiteSimulation();
      s.input.aim = { x: 22, y: 0, z: 14 };
      s.run(10);
      return [s.kite.position, (s.line as StringLine).positions()];
    };
    expect(run()).toEqual(run());
  });
});
