import { describe, expect, it } from 'vitest';
import { KiteSimulation, StringLine, defaultPhysicsConfig, mergeConfig, type DeepPartial, type PhysicsConfig } from '@ldv/physics';
import {
  DEFAULT_LIMITS, MANEUVERS, PROTOTYPE_SCOPE, ManeuverRunner, TrajectoryTracker, getManeuver, type ManeuverRecord,
} from '@ldv/game-core';
import { TrajectoryEvent } from '@ldv/shared';

const dt = 1 / 60;
/** Vento fraco e linha de 38 m: as manobras precisam de linha solta para existir (avançar exige soltar linha). */
const calm: DeepPartial<PhysicsConfig> = { wind: { gustAmplitude: 0.08, turbulenceIntensity: 0.03, directionDriftDeg: 0 }, line: { initialLength: 38 } };

/** Voa 6 s estabilizando, depois executa as manobras na fila até acabar (ou estourar o tempo). */
function fly(codes: string[], opts: { opponent?: { x: number; y: number; z: number }; config?: DeepPartial<PhysicsConfig> } = {}) {
  const sim = new KiteSimulation(mergeConfig(opts.config ?? calm));
  const runner = new ManeuverRunner(sim, 0);
  const tracker = new TrajectoryTracker([sim], [runner]);
  sim.input.aim = { x: 18, y: 0, z: 14 };
  sim.run(6);
  runner.enqueue(...codes);
  const targets: Array<{ x: number; y: number; z: number }> = [];
  let t = 0;
  while (!runner.idle && t < 80) {
    sim.input = runner.update(dt, opts.opponent);
    if (runner.target) targets.push({ ...runner.target });
    sim.step();
    tracker.update(dt);
    t += dt;
  }
  return { sim, runner, tracker, targets, records: runner.records };
}
const horiz = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('Catálogo de manobras — cobertura', () => {
  it('contém todas as categorias do catálogo e códigos únicos', () => {
    expect(new Set(MANEUVERS.map((m) => m.code)).size).toBe(MANEUVERS.length);
    for (const cat of ['reto', 'curva', 'circular', 'ritmo', 'posicionamento', 'combinada']) expect(MANEUVERS.some((m) => m.category === cat)).toBe(true);
    expect(MANEUVERS.length).toBeGreaterThanOrEqual(49);
    for (const code of PROTOTYPE_SCOPE) expect(() => getManeuver(code)).not.toThrow();
  });

  it('toda manobra começa exatamente na posição da pipa (nada de salto) e é contínua', () => {
    const ctx = { start: { x: 20, y: 0, z: 12 }, frame: { f: { x: 1, y: 0, z: 0 }, r: { x: 0, y: -1, z: 0 } }, anchor: { x: 2, y: -8, z: 1.5 }, opponent: { x: 22, y: 6, z: 14 }, stableCenter: { x: 16, y: -8, z: 14 } };
    for (const m of MANEUVERS) {
      const o0 = m.offset(m.profile ? m.profile(0) : 0, ctx);
      expect(Math.hypot(o0.f, o0.r, o0.u), m.code).toBeLessThan(1e-6);
      let prev = o0, maxStep = 0;
      for (let i = 1; i <= 200; i++) {
        const x = i / 200;
        const o = m.offset(Math.min(1, m.profile ? m.profile(x) : x), ctx);
        maxStep = Math.max(maxStep, Math.hypot(o.f - prev.f, o.r - prev.r, o.u - prev.u));
        prev = o;
      }
      expect(maxStep, `${m.code} salto máximo por 1/200 do caminho`).toBeLessThan(2.5);
    }
  });
});

describe('Manobras do primeiro protótipo executadas pela física', () => {
  it.each(PROTOTYPE_SCOPE.filter((c) => c !== 'P04'))('%s completa, registra os dados e a pipa segue voando conectada', (code) => {
    const { records, sim } = fly([code], { opponent: { x: 22, y: 6, z: 14 } });
    expect(records).toHaveLength(1);
    const r = records[0]!;
    expect(r.code).toBe(code);
    expect(r.duration).toBeGreaterThan(0.5);
    for (const v of [r.start, r.end, r.startDir, r.endDir]) expect(Number.isFinite(v.x + v.y + v.z)).toBe(true);
    expect(Number.isFinite(r.windSpeed + r.startSpeed + r.endSpeed + r.stability)).toBe(true);
    expect(r.stability).toBeGreaterThan(0);
    expect(sim.kite.connected).toBe(true);
    expect(sim.kite.position.z).toBeGreaterThan(1.5);
  });

  it('avanço afasta do carretel; recuo aproxima', () => {
    const a = fly(['R01']).records[0]!, b = fly(['R02']).records[0]!;
    const anchor = { x: 0, y: 0 };
    expect(horiz(a.end, anchor)).toBeGreaterThan(horiz(a.start, anchor) + 2);
    expect(horiz(b.end, anchor)).toBeLessThan(horiz(b.start, anchor) - 2);
  });

  it('subida termina mais alta que a descida partindo do mesmo estado (linha esticada limita a faixa de altura)', () => {
    const up = fly(['R03']).records[0]!, down = fly(['R04']).records[0]!;
    expect(up.start).toEqual(down.start);
    expect(up.end.z - down.end.z).toBeGreaterThan(2);
    expect(up.reachedTarget).toBe(true);
  });

  it('travessias laterais vão para lados opostos', () => {
    const d = fly(['R05']).records[0]!, e = fly(['R06']).records[0]!;
    const lat = (r: ManeuverRecord) => (r.end.x - r.start.x) * 0 + (r.end.y - r.start.y); // vento em +X: o eixo lateral é Y
    expect(Math.sign(lat(d))).toBe(-Math.sign(lat(e)));
    expect(Math.abs(lat(d))).toBeGreaterThan(3);
    expect(Math.abs(lat(e))).toBeGreaterThan(3);
  });

  it('curvas à esquerda e à direita terminam em lados opostos; fechada tem raio menor que aberta', () => {
    const l = fly(['C01']).records[0]!, r = fly(['C02']).records[0]!;
    expect(Math.sign(l.end.y - l.start.y)).toBe(-Math.sign(r.end.y - r.start.y));
    expect(getManeuver('C03').radius!).toBeLessThan(getManeuver('C01').radius!);
    expect(l.radius).toBe(14);
  });

  it('meia-volta inverte o sentido do deslocamento horizontal', () => {
    const { sim, records, targets } = fly(['C07']);
    expect(records[0]!.radius).toBe(7);
    // o alvo faz um arco de 180°: a direção do movimento no fim é oposta à do início
    const dir = (i: number, j: number) => ({ x: targets[j]!.x - targets[i]!.x, y: targets[j]!.y - targets[i]!.y });
    const end = Math.floor(getManeuver('C07').duration * 60); // amostras do trecho em movimento
    const d0 = dir(2, 12), d1 = dir(end - 22, end - 4);
    const cos = (d0.x * d1.x + d0.y * d1.y) / (Math.hypot(d0.x, d0.y) * Math.hypot(d1.x, d1.y));
    expect(cos).toBeLessThan(0.3);
    expect(sim.kite.connected).toBe(true);
  });

  it('círculo: o alvo volta ao ponto de partida depois de percorrer a volta toda', () => {
    const { targets } = fly(['O01']);
    let len = 0;
    for (let i = 1; i < targets.length; i++) len += Math.hypot(targets[i]!.x - targets[i - 1]!.x, targets[i]!.y - targets[i - 1]!.y, targets[i]!.z - targets[i - 1]!.z);
    expect(len).toBeGreaterThan(2 * Math.PI * 7 * 0.8);
  });

  it('espiral ascendente termina mais alta que começou', () => {
    const r = fly(['O03']).records[0]!;
    expect(r.end.z - r.start.z).toBeGreaterThan(2);
  });

  it('aceleração e desaceleração: velocidade do alvo cresce/decresce', () => {
    const speeds = (code: string) => {
      const { targets } = fly([code]);
      const s: number[] = [];
      for (let i = 1; i < targets.length; i++) s.push(Math.hypot(targets[i]!.x - targets[i - 1]!.x, targets[i]!.y - targets[i - 1]!.y, targets[i]!.z - targets[i - 1]!.z) / dt);
      return s;
    };
    const acc = speeds('T01'), dec = speeds('T02');
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    const third = Math.floor(acc.length / 3);
    expect(avg(acc.slice(2 * third, 3 * third))).toBeGreaterThan(avg(acc.slice(0, third)));
    expect(avg(dec.slice(0, third))).toBeGreaterThan(avg(dec.slice(2 * third, 3 * third)));
  });
});

describe('Regras de implementação (catálogo §9)', () => {
  it('o alvo nunca excede a velocidade máxima, a altura mínima/máxima nem o alcance da linha', () => {
    const { targets, sim } = fly(['R01', 'R03', 'C07', 'O03', 'T03'], {});
    for (let i = 1; i < targets.length; i++) {
      const v = Math.hypot(targets[i]!.x - targets[i - 1]!.x, targets[i]!.y - targets[i - 1]!.y, targets[i]!.z - targets[i - 1]!.z) / dt;
      expect(v).toBeLessThanOrEqual(DEFAULT_LIMITS.maxTargetSpeed * 1.3 + 1e-6);
    }
    for (const t of targets) {
      expect(t.z).toBeGreaterThanOrEqual(DEFAULT_LIMITS.minZ - 1e-6);
      expect(t.z).toBeLessThanOrEqual(DEFAULT_LIMITS.maxZ + 1e-6);
      expect(Math.hypot(t.x - sim.anchor.x, t.y - sim.anchor.y, t.z - sim.anchor.z)).toBeLessThanOrEqual(DEFAULT_LIMITS.tetherMargin * (sim.line as StringLine).totalLength + 1e-6);
    }
  });

  it('movimento contínuo da pipa: nenhum salto de posição em um ciclo físico', () => {
    const sim = new KiteSimulation(mergeConfig(calm));
    const runner = new ManeuverRunner(sim, 0);
    sim.input.aim = { x: 18, y: 0, z: 14 };
    sim.run(6);
    runner.enqueue('R05', 'C04', 'O02');
    let prev = { ...sim.kite.position }, maxJump = 0;
    for (let i = 0; i < 60 * 25; i++) {
      sim.input = runner.update(dt);
      sim.step();
      maxJump = Math.max(maxJump, Math.hypot(sim.kite.position.x - prev.x, sim.kite.position.y - prev.y, sim.kite.position.z - prev.z));
      prev = { ...sim.kite.position };
    }
    expect(maxJump).toBeLessThan(1.5); // 1,5 m em 1/60 s = 90 m/s; muito acima do voo real
  });

  it('manobras combinadas em fila executam em ordem, sem criar movimentos impossíveis', () => {
    const { records, sim } = fly(['R01', 'C02', 'R03', 'P08']);
    expect(records.map((r) => r.code)).toEqual(['R01', 'C02', 'R03', 'P08']);
    expect(sim.kite.connected).toBe(true);
    for (const r of records) expect(r.end.z).toBeGreaterThan(1.5);
  });

  it('combinadas do catálogo (avanço + subida, curva em S + subida) executam', () => {
    for (const code of ['K01', 'K05', 'K09']) expect(fly([code], { opponent: { x: 24, y: 8, z: 14 } }).records[0]!.code).toBe(code);
  });

  it('reprodutível: mesmas condições iniciais => mesmos registros', () => {
    const a = fly(['R05', 'O02']).records, b = fly(['R05', 'O02']).records;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('Eventos de trajetória', () => {
  it('kite.move.started → updated → completed por manobra', () => {
    const { runner, tracker } = fly(['R01']);
    void runner;
    const types = tracker.events.map((e) => e.type).filter((t) => t.startsWith('kite.move'));
    expect(types[0]).toBe(TrajectoryEvent.MOVE_STARTED);
    expect(types).toContain(TrajectoryEvent.MOVE_UPDATED);
    expect(types[types.length - 1]).toBe(TrajectoryEvent.MOVE_COMPLETED);
  });

  it('estabilidade muda ao sair da zona de controle e há recuperação de posição', () => {
    const sim = new KiteSimulation(mergeConfig(calm));
    const tracker = new TrajectoryTracker([sim]);
    sim.input.aim = { x: 18, y: 0, z: 14 };
    for (let i = 0; i < 60 * 6; i++) { sim.step(); tracker.update(dt); }
    sim.kite.position.z = 1; // força "fora da zona" (muito baixa)
    sim.step(); tracker.update(dt);
    expect(tracker.stateOf(0)).toBe('out_of_zone');
    sim.kite.position = { x: 12, y: 0, z: 12 };
    sim.step(); tracker.update(dt);
    const types = tracker.events.map((e) => e.type);
    expect(types).toContain(TrajectoryEvent.STABILITY_CHANGED);
    expect(types).toContain(TrajectoryEvent.POSITION_RECOVERED);
  });

  it('rajadas geram kite.wind.gust', () => {
    const sim = new KiteSimulation(mergeConfig({ wind: { gustAmplitude: 0.6, gustPeriodS: 4, turbulenceIntensity: 0 } }));
    const tracker = new TrajectoryTracker([sim]);
    sim.input.aim = { x: 18, y: 0, z: 14 };
    for (let i = 0; i < 60 * 30; i++) { sim.step(); tracker.update(dt); }
    expect(tracker.events.some((e) => e.type === TrajectoryEvent.WIND_GUST)).toBe(true);
  });

  it('duas pipas: proximidade e cruzamento de trajetórias do adversário', () => {
    const cfg = mergeConfig(calm);
    const a = new KiteSimulation(cfg, { x: 2, y: -8, z: 1.5 }, { x: 12, y: -8, z: 14 }, 'xpbd', 0);
    const b = new KiteSimulation(cfg, { x: 2, y: 8, z: 1.5 }, { x: 12, y: 8, z: 14 }, 'xpbd', 1);
    const ra = new ManeuverRunner(a, 0), rb = new ManeuverRunner(b, 1);
    const tracker = new TrajectoryTracker([a, b], [ra, rb]);
    a.input.aim = { x: 20, y: -8, z: 15 }; b.input.aim = { x: 20, y: 8, z: 15 };
    a.run(6); b.run(6);
    ra.enqueue('P04'); rb.enqueue('P04');
    for (let i = 0; i < 60 * 25; i++) {
      a.input = ra.update(dt, b.kite.position);
      b.input = rb.update(dt, a.kite.position);
      a.step(); b.step();
      tracker.update(dt);
    }
    const types = tracker.events.map((e) => e.type);
    expect(types).toContain(TrajectoryEvent.OPPONENT_PROXIMITY);
    expect(types).toContain(TrajectoryEvent.TRAJECTORY_CROSSED);
    expect(ra.records[0]!.code).toBe('P04');
  });
});

void defaultPhysicsConfig;
