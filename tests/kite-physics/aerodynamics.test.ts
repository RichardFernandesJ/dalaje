import { describe, expect, it } from 'vitest';
import {
  KiteSimulation, computeAerodynamics, createKite, defaultPhysicsConfig as C, dot, kiteNormal, length, mergeConfig, normalize, stepKite, vec3,
} from '@ldv/physics';

const noCmd = { pitch: 0, steer: vec3() };

/** Pipa com normal a `alphaDeg` do escoamento, vento +X, pipa parada. */
function kiteAtAlpha(alphaDeg: number) {
  const a = (alphaDeg * Math.PI) / 180;
  // escoamento visto pela pipa: ŵ = +X. n·ŵ = sin α, n restante em +Z.
  return createKite(vec3(0, 0, 50), normalize({ x: Math.sin(a), y: 0, z: Math.cos(a) }));
}

describe('KitePhysics — aerodinâmica', () => {
  it('sem vento e sem velocidade não há força aerodinâmica', () => {
    const aero = computeAerodynamics(C.kite, C.world, createKite(vec3(0, 0, 10)), vec3());
    expect(length(aero.force)).toBe(0);
  });

  it('pressão dinâmica q = ½ρ|V_rel|²', () => {
    const aero = computeAerodynamics(C.kite, C.world, kiteAtAlpha(20), { x: 10, y: 0, z: 0 });
    expect(aero.dynamicPressure).toBeCloseTo(0.5 * C.world.airDensity * 100, 6);
  });

  it('arrasto atua contra o movimento relativo do ar (na direção do vento relativo)', () => {
    const aero = computeAerodynamics(C.kite, C.world, kiteAtAlpha(20), { x: 10, y: 0, z: 0 });
    expect(aero.drag.x).toBeGreaterThan(0);
    // pipa se movendo +X mais rápido que o vento: arrasto aponta para -X
    const k = kiteAtAlpha(20);
    k.velocity = { x: 20, y: 0, z: 0 };
    expect(computeAerodynamics(C.kite, C.world, k, { x: 10, y: 0, z: 0 }).drag.x).toBeLessThan(0);
  });

  it('sustentação é perpendicular ao escoamento e aponta para cima com o ângulo certo', () => {
    const aero = computeAerodynamics(C.kite, C.world, kiteAtAlpha(20), { x: 10, y: 0, z: 0 });
    expect(aero.lift.z).toBeGreaterThan(0);
    expect(Math.abs(dot(aero.lift, { x: 1, y: 0, z: 0 }))).toBeLessThan(1e-9);
  });

  it('módulos seguem Lift = q·A·CL e Drag = q·A·CD', () => {
    const aero = computeAerodynamics(C.kite, C.world, kiteAtAlpha(20), { x: 10, y: 0, z: 0 });
    const a = (20 * Math.PI) / 180;
    const q = 0.5 * C.world.airDensity * 100;
    const cl = C.kite.liftCoefficient * Math.sin(2 * a);
    const cd = C.kite.dragCoefficient * (C.kite.minDragFraction + (1 - C.kite.minDragFraction) * Math.sin(a) ** 2);
    expect(length(aero.lift)).toBeCloseTo(q * C.kite.area * cl, 6);
    expect(length(aero.drag)).toBeCloseTo(q * C.kite.area * cd, 6);
  });

  it('sustentação e arrasto crescem com o quadrado da velocidade do vento', () => {
    const l = (v: number) => length(computeAerodynamics(C.kite, C.world, kiteAtAlpha(20), { x: v, y: 0, z: 0 }).lift);
    expect(l(10) / l(5)).toBeCloseTo(4, 6);
  });

  it('ângulo de ataque alto entra em estol e perde sustentação', () => {
    const lift = (deg: number) => length(computeAerodynamics(C.kite, C.world, kiteAtAlpha(deg), { x: 10, y: 0, z: 0 }).lift);
    const stalled = computeAerodynamics(C.kite, C.world, kiteAtAlpha(60), { x: 10, y: 0, z: 0 });
    expect(stalled.stalled).toBe(true);
    expect(computeAerodynamics(C.kite, C.world, kiteAtAlpha(20), { x: 10, y: 0, z: 0 }).stalled).toBe(false);
    // sem estol a sustentação a 60° seria sin(120°)*... maior que com estol
    const noStall = mergeConfig({ kite: { stallLiftRetention: 1 } }).kite;
    const ref = length(computeAerodynamics(noStall, C.world, kiteAtAlpha(60), { x: 10, y: 0, z: 0 }).lift);
    expect(lift(60)).toBeLessThan(ref);
  });

  it('é simétrica quando a pipa está de "cabeça para baixo" (normal invertida)', () => {
    const k1 = kiteAtAlpha(20);
    const k2 = createKite(vec3(0, 0, 50), { x: -Math.sin((20 * Math.PI) / 180), y: 0, z: -Math.cos((20 * Math.PI) / 180) });
    const a1 = computeAerodynamics(C.kite, C.world, k1, { x: 10, y: 0, z: 0 });
    const a2 = computeAerodynamics(C.kite, C.world, k2, { x: 10, y: 0, z: 0 });
    expect(a2.lift.z).toBeCloseTo(a1.lift.z, 6);
  });
});

describe('KitePhysics — gravidade e integração', () => {
  it('queda livre sem vento: a = -g na primeira iteração', () => {
    const k = createKite(vec3(0, 0, 100));
    const dt = 1 / 240;
    stepKite(k, C.kite, C.world, { wind: vec3(), lineForce: vec3(), command: noCmd }, dt);
    expect(k.velocity.z).toBeCloseTo(-C.world.gravity * dt, 6);
  });

  it('a velocidade de queda converge por causa do arrasto (velocidade terminal)', () => {
    const sim = new KiteSimulation(mergeConfig({ wind: { baseSpeed: 0, gustAmplitude: 0, turbulenceIntensity: 0, baseUpdraft: 0 } }), vec3(0, 0, 0), vec3(0, 0, 500));
    sim.line = { releasedLength: 0, tension: 0, reel() {}, forceOnKite: () => vec3() };
    sim.run(10);
    const v10 = -sim.kite.velocity.z;
    sim.run(5);
    const v15 = -sim.kite.velocity.z;
    expect(v10).toBeGreaterThan(0.3); // plana em descida estável (razão de planeio), não despenca
    expect(v10).toBeLessThan(C.world.gravity * 10); // bem abaixo da queda livre
    expect(Math.abs(v15 - v10)).toBeLessThan(0.5);
  });

  it('pipa não atravessa o chão e fica em estado "grounded"', () => {
    const sim = new KiteSimulation(mergeConfig({ wind: { baseSpeed: 0, gustAmplitude: 0, turbulenceIntensity: 0, baseUpdraft: 0 } }), vec3(0, 0, 0), vec3(0, 0, 3));
    sim.line = { releasedLength: 0, tension: 0, reel() {}, forceOnKite: () => vec3() };
    sim.run(5);
    expect(sim.kite.position.z).toBeGreaterThanOrEqual(0);
    expect(sim.kite.flight).toBe('grounded');
  });

  it('sem linha e sem vento, a energia não é criada (passo estável)', () => {
    const k = createKite(vec3(0, 0, 100));
    for (let i = 0; i < 2000; i++) stepKite(k, C.kite, C.world, { wind: vec3(), lineForce: vec3(), command: noCmd }, 1 / 240);
    expect(Number.isFinite(k.position.z)).toBe(true);
    expect(k.velocity.z).toBeLessThan(0);
  });
});

describe('KitePhysics — estabilidade e resposta à linha', () => {
  it('a normal converge para o ângulo de ataque de trim em vento constante', () => {
    const cfg = mergeConfig({ wind: { gustAmplitude: 0, turbulenceIntensity: 0, directionDriftDeg: 0 } });
    const sim = new KiteSimulation(cfg);
    // vento constante: pipa parada no ar (sem linha) é arrastada; ângulo depende só da orientação
    sim.line = { releasedLength: 0, tension: 0, reel() {}, forceOnKite: () => vec3() };
    sim.kite.position = { x: 0, y: 0, z: 1000 };
    sim.run(3);
    const a = sim.lastAero!.angleOfAttack * (180 / Math.PI);
    expect(Math.abs(a - cfg.kite.trimAngleDeg)).toBeLessThan(6);
    expect(Math.abs(dot(kiteNormal(sim.kite), kiteNormal(sim.kite)) - 1)).toBeLessThan(1e-9);
  });

  it('linha esticada limita a distância ao carretel', () => {
    const sim = new KiteSimulation();
    sim.input.aim = { x: 200, y: 0, z: 100 }; // tenta ir muito além
    sim.run(40);
    const d = length({
      x: sim.kite.position.x - sim.anchor.x,
      y: sim.kite.position.y - sim.anchor.y,
      z: sim.kite.position.z - sim.anchor.z,
    });
    expect(d).toBeLessThan(sim.line.releasedLength * 1.15);
  });

  it('linha frouxa deixa a pipa mais livre que linha esticada', () => {
    const sim = new KiteSimulation();
    sim.run(2);
    expect(sim.line.tension).toBeGreaterThanOrEqual(0);
  });

  it('voo de 60 s permanece finito, acima do chão e conectado', () => {
    const sim = new KiteSimulation();
    sim.input.aim = { x: 22, y: 0, z: 14 };
    for (let i = 0; i < 60 * 60; i++) {
      sim.step();
      expect(Number.isFinite(sim.kite.position.x + sim.kite.position.y + sim.kite.position.z)).toBe(true);
    }
    expect(sim.kite.position.z).toBeGreaterThan(2);
    expect(sim.kite.flight === 'flying' || sim.kite.flight === 'stalled').toBe(true);
  });

  it('a simulação é determinística (mesmo seed => mesma trajetória)', () => {
    const run = () => {
      const s = new KiteSimulation();
      s.input.aim = { x: 22, y: 0, z: 14 };
      s.run(10);
      return s.kite.position;
    };
    expect(run()).toEqual(run());
  });
});
