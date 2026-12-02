import { describe, expect, it } from 'vitest';
import { HybridController, KiteSimulation, defaultPhysicsConfig as C, length, mergeConfig, neutralInput, vec3 } from '@ldv/physics';

const anchor = vec3(0, 0, 1.5);
const kitePos = vec3(20, 0, 15);
const dt = 1 / 60;

describe('HybridController', () => {
  it('o mouse não teletransporta: comandos mudam no máximo commandSlewPerSecond/s', () => {
    const c = new HybridController(C.control);
    const input = { ...neutralInput(), aim: vec3(20, 40, 60) };
    const out = c.update(input, kitePos, anchor, dt);
    expect(Math.abs(out.command.pitch)).toBeLessThanOrEqual(C.control.commandSlewPerSecond * dt + 1e-9);
    expect(length(out.command.steer)).toBeLessThanOrEqual(C.control.commandSlewPerSecond * dt * 1.5);
  });

  it('comandos saturam em ±1', () => {
    const c = new HybridController(C.control);
    let out = c.update(neutralInput(), kitePos, anchor, dt);
    for (let i = 0; i < 300; i++) out = c.update({ ...neutralInput(), aim: vec3(500, 500, 500) }, kitePos, anchor, dt);
    expect(out.command.pitch).toBeLessThanOrEqual(1);
    expect(length(out.command.steer)).toBeLessThanOrEqual(1 + 1e-9);
  });

  it('W recolhe, S solta', () => {
    const c = new HybridController(C.control);
    expect(c.update({ ...neutralInput(), reelIn: true }, kitePos, anchor, dt).reel).toBe(1);
    expect(c.update({ ...neutralInput(), payOut: true }, kitePos, anchor, dt).reel).toBe(-1);
  });

  it('ajuste fino reduz o comando', () => {
    const run = (fine: boolean) => {
      const c = new HybridController(C.control);
      let o = c.update(neutralInput(), kitePos, anchor, dt);
      for (let i = 0; i < 120; i++) o = c.update({ ...neutralInput(), aim: vec3(20, 8, 15), fineAdjust: fine }, kitePos, anchor, dt);
      return length(o.command.steer);
    };
    expect(run(true)).toBeLessThan(run(false));
  });

  it('puxada rápida tem duração limitada e cooldown', () => {
    const c = new HybridController(C.control);
    const q = { ...neutralInput(), quickPull: true };
    let active = 0;
    let t = 0;
    // segura a tecla por 1 s: só uma puxada
    for (; t < 1; t += dt) if (c.update(q, kitePos, anchor, dt).quickPullReel > 0) active += dt;
    expect(active).toBeCloseTo(C.control.quickPull.durationS, 1);
    // solta e tenta de novo durante o cooldown: não dispara
    c.update(neutralInput(), kitePos, anchor, dt);
    expect(c.update(q, kitePos, anchor, dt).quickPullReel).toBe(0);
    // depois do cooldown dispara de novo
    for (let i = 0; i < 60 * 3; i++) c.update(neutralInput(), kitePos, anchor, dt);
    expect(c.update(q, kitePos, anchor, dt).quickPullReel).toBeGreaterThan(0);
  });
});

describe('Controle em voo (integração)', () => {
  const fly = (aim: { x: number; y: number; z: number }, secs = 20) => {
    const cfg = mergeConfig({ wind: { gustAmplitude: 0.1, turbulenceIntensity: 0.03, directionDriftDeg: 0 } });
    const s = new KiteSimulation(cfg);
    s.input.aim = aim;
    s.run(secs);
    return s;
  };

  it('mira à esquerda e à direita desloca a pipa lateralmente em sentidos opostos', () => {
    const left = fly({ x: 12, y: 18, z: 14 }, 25);
    const right = fly({ x: 12, y: -18, z: 14 }, 25);
    expect(left.kite.position.y).toBeGreaterThan(right.kite.position.y + 5);
  });

  it('mirar mais alto leva a pipa a mais altura', () => {
    const hi = fly({ x: 15, y: 0, z: 24 }, 25);
    const lo = fly({ x: 15, y: 0, z: 6 }, 25);
    expect(hi.kite.position.z).toBeGreaterThan(lo.kite.position.z);
  });

  it('recolher linha encurta a linha liberada; soltar a alonga', () => {
    const s = new KiteSimulation();
    const L0 = s.line.releasedLength;
    s.input.reelIn = true;
    s.run(2);
    expect(s.line.releasedLength).toBeLessThan(L0);
    s.input.reelIn = false;
    s.input.payOut = true;
    s.run(4);
    expect(s.line.releasedLength).toBeGreaterThan(L0 - 8);
  });

  it('puxada rápida recolhe linha de forma limitada', () => {
    const s = new KiteSimulation();
    const L0 = s.line.releasedLength;
    s.input.quickPull = true;
    s.run(1);
    const dL = L0 - s.line.releasedLength;
    expect(dL).toBeGreaterThan(0.5);
    expect(dL).toBeLessThanOrEqual(C.control.quickPull.reelBoost * C.control.quickPull.durationS + C.control.quickPull.reelBoost / C.stepHz * 2);
  });
});
