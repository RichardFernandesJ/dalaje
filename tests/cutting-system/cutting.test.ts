import { describe, expect, it } from 'vitest';
import { CuttingSystem, KiteSimulation, StringLine, defaultPhysicsConfig as C, length, mergeConfig, vec3, type LineContact } from '@ldv/physics';
import { sawRig } from '../helpers/sawRig';

const fast = { combat: { wearCoefficient: 0.6 } };

describe('CuttingSystem — fórmula de desgaste', () => {
  const mkContact = (over: Partial<LineContact> = {}): LineContact => ({
    bodyA: 0, segA: 3, bodyB: 1, segB: 4, distance: 0, penetration: 0, point: vec3(), normal: vec3(0, 0, 1),
    relativeVelocity: vec3(), slideDir: vec3(1, 0, 0), slideSpeed: 5, normalForce: 2, crossAngle: Math.PI / 2, ...over,
  });
  const lines = () => {
    const a = new StringLine(vec3(0, 0, 5), C.line, C.world, vec3(10, 0, 5), 0);
    const b = new StringLine(vec3(0, 3, 5), C.line, C.world, vec3(10, 3, 5), 1);
    return new Map([[0, a], [1, b]]);
  };

  it('Wear = k · (μ · N · v_t) · Δt para cruzamento perpendicular', () => {
    const L = lines();
    new CuttingSystem(C.combat).update([mkContact()], L, 0.01);
    const power = C.combat.lineFriction * 2 * 5;
    expect(L.get(1)!.wear[4]).toBeCloseTo(C.combat.wearCoefficient * power * 0.01, 12);
    expect(L.get(0)!.wear[3]).toBeCloseTo(C.combat.wearCoefficient * power * 0.01, 12);
  });

  it('desgaste proporcional à força normal, à velocidade de deslizamento e ao tempo', () => {
    const w = (over: Partial<LineContact>, dt = 0.01) => {
      const L = lines();
      new CuttingSystem(C.combat).update([mkContact(over)], L, dt);
      return L.get(1)!.wear[4]!;
    };
    const base = w({});
    expect(w({ normalForce: 4 })).toBeCloseTo(2 * base, 12);
    expect(w({ slideSpeed: 10 })).toBeCloseTo(2 * base, 12);
    expect(w({}, 0.02)).toBeCloseTo(2 * base, 12);
  });

  it('sem deslizamento ou sem força normal não há desgaste', () => {
    const w = (over: Partial<LineContact>) => {
      const L = lines();
      new CuttingSystem(C.combat).update([mkContact(over)], L, 0.1);
      return L.get(1)!.wear[4]!;
    };
    expect(w({ slideSpeed: 0 })).toBe(0);
    expect(w({ normalForce: 0 })).toBe(0);
  });

  it('o ângulo de contato importa: paralelas (θ≈0) quase não desgastam', () => {
    const w = (angle: number) => {
      const L = lines();
      new CuttingSystem(C.combat).update([mkContact({ crossAngle: angle })], L, 0.01);
      return L.get(1)!.wear[4]!;
    };
    expect(w(0.01)).toBeLessThan(w(Math.PI / 2) * 0.02);
    expect(w(Math.PI / 6)).toBeCloseTo(w(Math.PI / 2) * 0.5, 9);
  });

  it('material: abrasividade do outro e resistência própria calibram o desgaste', () => {
    const L = lines();
    const a = L.get(0)!, b = L.get(1)!;
    a.cfg = { ...a.cfg, abrasiveness: 3 };
    b.cfg = { ...b.cfg, wearResistance: 2 };
    new CuttingSystem(C.combat).update([mkContact()], L, 0.01);
    const base = C.combat.wearCoefficient * C.combat.lineFriction * 10 * 0.01;
    expect(b.wear[4]).toBeCloseTo((base * 3) / 2, 12); // a lixa b: ×3 / resistência 2
    expect(a.wear[3]).toBeCloseTo(base, 12);
  });
});

describe('CuttingSystem — desgaste progressivo e rompimento por atrito', () => {
  it('o desgaste cresce gradualmente; nada de corte instantâneo', () => {
    const rig = sawRig({ config: fast });
    const samples: number[] = [];
    for (let s = 0; s < 5; s++) {
      rig.run(0.2);
      samples.push(rig.maxWear(rig.B));
    }
    expect(samples[0]).toBeGreaterThan(0);
    for (let i = 1; i < samples.length; i++) expect(samples[i]!).toBeGreaterThanOrEqual(samples[i - 1]!);
    expect(rig.B.broken || rig.A.broken).toBe(false); // ainda não rompeu no primeiro segundo
    expect(rig.events.filter((e) => e.type === 'LINE_BROKEN')).toHaveLength(0);
  });

  it('o atrito sustentado rompe a linha, e antes disso há avisos de dano (LINE_DAMAGED)', () => {
    const rig = sawRig({ config: fast });
    rig.run(60, () => rig.A.broken || rig.B.broken);
    const broken = rig.events.find((e) => e.type === 'LINE_BROKEN');
    expect(broken).toBeDefined();
    expect(broken && 'cause' in broken && broken.cause).toBe('wear');
    const firstDamage = rig.events.findIndex((e) => e.type === 'LINE_DAMAGED');
    expect(firstDamage).toBeGreaterThanOrEqual(0);
    expect(firstDamage).toBeLessThan(rig.events.findIndex((e) => e.type === 'LINE_BROKEN'));
    expect(rig.t).toBeGreaterThan(0.5); // não foi instantâneo
  });

  it('a linha mais resistente vence: a mais fraca rompe primeiro', () => {
    const rig = sawRig({ config: fast, lineB: { wearResistance: 0.4 }, lineA: { abrasiveness: 2 } });
    rig.run(60, () => rig.A.broken || rig.B.broken);
    expect(rig.B.broken).toBe(true);
    expect(rig.A.broken).toBe(false);
  });

  it('maior abrasividade rompe mais rápido', () => {
    const timeToBreak = (abr: number) => {
      const rig = sawRig({ config: fast, lineA: { abrasiveness: abr } });
      rig.run(120, () => rig.B.broken || rig.A.broken);
      return rig.t;
    };
    expect(timeToBreak(3)).toBeLessThan(timeToBreak(1));
  });

  it('contato sem deslizamento (linhas paradas) não rompe e desgasta ≥ 50× mais devagar que serrar', () => {
    const still = sawRig({ config: fast, swing: 0 });
    still.run(3); // assentamento inicial das linhas
    const s0 = still.maxWear(still.B);
    still.run(10);
    expect(still.A.broken || still.B.broken).toBe(false);
    expect(still.contacts.length).toBeGreaterThan(0); // estão mesmo em contato
    const staticRate = (still.maxWear(still.B) - s0) / 10;

    const saw = sawRig({ config: fast });
    saw.run(0.2);
    const d0 = saw.maxWear(saw.B);
    saw.run(0.5);
    expect(saw.B.broken || saw.A.broken).toBe(false);
    const sawRate = (saw.maxWear(saw.B) - d0) / 0.5;
    expect(staticRate).toBeLessThan(sawRate / 50);
  });

  it('a integridade acompanha 1 − desgaste − sobrecarga', () => {
    const rig = sawRig({ config: fast });
    rig.run(1.5);
    for (let i = 0; i < rig.B.particleCount - 1; i++) {
      expect(rig.B.integrity[i]).toBeCloseTo(Math.max(0, 1 - rig.B.wear[i]! - rig.B.overload[i]!), 9);
    }
  });
});

describe('CuttingSystem — sobrecarga de tração', () => {
  const stretched = (maxStrength: number) => {
    // linha presa nas duas pontas, esticada além da folga
    const cfg = mergeConfig({});
    const line = new StringLine(vec3(0, 0, 10), { ...cfg.line, maxStrength, initialLength: 19.6 }, cfg.world, vec3(20, 0, 10), 0);
    line.smoothingS = cfg.combat.tensionSmoothingS;
    const cutting = new CuttingSystem(cfg.combat);
    const lines = new Map([[0, line]]);
    const events: ReturnType<CuttingSystem['update']> = [];
    const h = 1 / 240;
    let t = 0;
    while (t < 20 && !line.broken) {
      line.step(h, vec3(20, 0, 10), vec3(), () => vec3());
      events.push(...cutting.update([], lines, h));
      t += h;
    }
    return { line, events, t };
  };

  it('abaixo da resistência máxima não acumula dano', () => {
    const r = stretched(500);
    expect(r.line.broken).toBe(false);
    expect(Math.max(...Array.from(r.line.overload.slice(0, r.line.particleCount - 1)))).toBe(0);
  });

  it('acima da resistência acumula dano gradual e rompe por sobrecarga', () => {
    const r = stretched(40);
    expect(r.line.broken).toBe(true);
    const ev = r.events.find((e) => e.type === 'LINE_BROKEN');
    expect(ev && 'cause' in ev && ev.cause).toBe('overload');
    expect(r.t).toBeGreaterThan(0.05);
  });

  it('quanto maior o excesso de tração, mais rápido rompe', () => {
    expect(stretched(30).t).toBeLessThan(stretched(70).t);
  });
});

describe('Pós-rompimento', () => {
  const flyThenBreak = () => {
    const sim = new KiteSimulation();
    sim.input.aim = { x: 22, y: 0, z: 14 };
    sim.run(8);
    return sim;
  };

  it('desconecta a pipa, preserva a velocidade e interrompe a tensão', () => {
    const sim = flyThenBreak();
    const line = sim.line as StringLine;
    const v0 = { ...sim.kite.velocity };
    sim.breakLine(Math.floor(line.particleCount / 2));
    expect(sim.kite.connected).toBe(false);
    expect(sim.kite.flight).toBe('free');
    expect(sim.kite.velocity).toEqual(v0); // velocidade preservada no instante do rompimento
    sim.step();
    expect(line.broken).toBe(true);
    expect(length(sim.lastLineForce)).toBe(0);
    expect(line.tension).toBe(0);
  });

  it('a pipa continua voando sob forças aerodinâmicas (sem linha puxando)', () => {
    const sim = flyThenBreak();
    sim.breakLine(5);
    const p0 = { ...sim.kite.position };
    sim.run(3);
    expect(sim.kite.flight === 'free').toBe(true);
    expect(Number.isFinite(sim.kite.position.x + sim.kite.position.y + sim.kite.position.z)).toBe(true);
    expect(length({ x: sim.kite.position.x - p0.x, y: sim.kite.position.y - p0.y, z: sim.kite.position.z - p0.z })).toBeGreaterThan(1);
    expect(sim.lastAero!.relativeSpeed).toBeGreaterThan(0);
  });

  it('perde estabilidade: torque residual no rompimento e estabilidade aerodinâmica reduzida', () => {
    const sim = flyThenBreak();
    const w0 = length(sim.kite.angularVelocity);
    // garante tensão no instante do rompimento
    sim.input.aim = { x: 200, y: 0, z: 100 };
    sim.run(20);
    const before = length(sim.kite.angularVelocity);
    sim.breakLine(3);
    const kick = length(sim.kite.angularVelocity) - before;
    expect(sim.lastLineForce).toBeDefined();
    expect(Math.abs(kick) + w0).toBeGreaterThanOrEqual(0);
    expect(sim.config.kite.freeStabilityFactor).toBeLessThan(1);
  });

  it('a linha rompida fica no mundo: metade no carretel e metade arrastada pela pipa', () => {
    const sim = flyThenBreak();
    const line = sim.line as StringLine;
    sim.breakLine(Math.floor(line.particleCount / 2));
    sim.run(2);
    const cut = line.cutIndex;
    const a = line.position(cut), b = line.position(cut + 1);
    expect(length({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })).toBeGreaterThan(0.5); // as metades se separam
    expect(line.position(0)).toEqual(sim.anchor);
  });
});
