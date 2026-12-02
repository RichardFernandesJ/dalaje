import { describe, expect, it } from 'vitest';
import { WindEngine, defaultPhysicsConfig, mergeConfig, length } from '@ldv/physics';

const calm = (over = {}) => mergeConfig({ wind: { gustAmplitude: 0, turbulenceIntensity: 0, directionDriftDeg: 0, baseUpdraft: 0, ...over } }).wind;

describe('WindEngine', () => {
  it('vento constante na direção configurada', () => {
    const w = new WindEngine(calm({ baseSpeed: 8, directionDeg: 90 }));
    const v = w.sample({ x: 3, y: 4, z: 10 }, 5);
    expect(v.x).toBeCloseTo(0, 6);
    expect(v.y).toBeCloseTo(8, 6);
    expect(v.z).toBeCloseTo(0, 6);
  });

  it('é determinístico e compartilhado: mesma posição/tempo/seed => mesmo vento', () => {
    const a = new WindEngine(defaultPhysicsConfig.wind).sample({ x: 5, y: 2, z: 9 }, 12.3);
    const b = new WindEngine({ ...defaultPhysicsConfig.wind }).sample({ x: 5, y: 2, z: 9 }, 12.3);
    expect(a).toEqual(b);
  });

  it('rajadas variam a velocidade no tempo', () => {
    const w = new WindEngine(mergeConfig({ wind: { gustAmplitude: 0.5, turbulenceIntensity: 0 } }).wind);
    const speeds = Array.from({ length: 70 }, (_, i) => length({ ...w.sample({ x: 0, y: 0, z: 10 }, i * 0.1), z: 0 }));
    expect(Math.max(...speeds) - Math.min(...speeds)).toBeGreaterThan(1);
  });

  it('a direção muda lentamente (deriva), sem saltos', () => {
    const w = new WindEngine(mergeConfig({ wind: { directionDriftDeg: 20, gustAmplitude: 0, turbulenceIntensity: 0 } }).wind);
    let prev = w.direction(0);
    let maxStep = 0;
    for (let t = 0.1; t < 60; t += 0.1) {
      const d = w.direction(t);
      maxStep = Math.max(maxStep, Math.abs(d - prev));
      prev = d;
    }
    expect(maxStep).toBeLessThan(0.02);
  });

  it('turbulência é contínua no espaço (sem descontinuidade)', () => {
    const w = new WindEngine(mergeConfig({ wind: { gustAmplitude: 0, turbulenceIntensity: 0.3 } }).wind);
    let max = 0;
    let prev = w.sample({ x: 0, y: 0, z: 10 }, 1);
    for (let x = 0.05; x < 30; x += 0.05) {
      const v = w.sample({ x, y: 0, z: 10 }, 1);
      max = Math.max(max, length({ x: v.x - prev.x, y: v.y - prev.y, z: v.z - prev.z }));
      prev = v;
    }
    expect(max).toBeLessThan(0.3);
  });

  it('correntes ascendentes só existem na zona e se dissipam com a altura', () => {
    const w = new WindEngine(calm({ updrafts: [{ x: 10, y: 10, radius: 5, falloff: 3, strength: 4, maxHeight: 30 }] }));
    expect(w.sample({ x: 10, y: 10, z: 5 }, 0).z).toBeCloseTo(4, 6);
    expect(w.sample({ x: 40, y: 10, z: 5 }, 0).z).toBeCloseTo(0, 6);
    expect(w.sample({ x: 10, y: 10, z: 40 }, 0).z).toBeCloseTo(0, 6);
  });

  it('regiões protegidas reduzem o vento, com borda suave', () => {
    const w = new WindEngine(calm({ baseSpeed: 10, directionDeg: 0, shelters: [{ min: { x: 10, y: -5, z: 0 }, max: { x: 20, y: 5, z: 8 }, factor: 0.2, falloff: 4 }] }));
    expect(w.sample({ x: 15, y: 0, z: 4 }, 0).x).toBeCloseTo(2, 6);
    expect(w.sample({ x: -20, y: 0, z: 4 }, 0).x).toBeCloseTo(10, 6);
    const edge = w.sample({ x: 8, y: 0, z: 4 }, 0).x; // 2 m de distância: transição
    expect(edge).toBeGreaterThan(2);
    expect(edge).toBeLessThan(10);
  });

  it('vento mais forte aumenta a sustentação/altura de equilíbrio da pipa', async () => {
    const { KiteSimulation } = await import('@ldv/physics');
    const alt = (speed: number) => {
      const s = new KiteSimulation(mergeConfig({ wind: { baseSpeed: speed, gustAmplitude: 0, turbulenceIntensity: 0, directionDriftDeg: 0 } }));
      s.run(25);
      return s.kite.position.z;
    };
    expect(alt(9)).toBeGreaterThan(alt(2.5));
  });
});
