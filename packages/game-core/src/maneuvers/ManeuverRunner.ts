import { TrajectoryEvent, type TrajectoryEventName, type Vec3 } from '@ldv/shared';
import { neutralInput, type ControlInput, type KiteSimulation } from '@ldv/physics';
import { getManeuver, type Frame, type ManeuverContext, type ManeuverDef } from './catalog';

export interface TrajEvent {
  type: TrajectoryEventName;
  time: number;
  player: number;
  data: Record<string, unknown>;
}

/** Registro por manobra (catálogo §8). */
export interface ManeuverRecord {
  code: string;
  name: string;
  player: number;
  start: Vec3;
  end: Vec3;
  startDir: Vec3;
  endDir: Vec3;
  startSpeed: number;
  endSpeed: number;
  radius: number | null;
  duration: number;
  windSpeed: number;
  windDirDeg: number;
  stability: number; // 0..1
  /** A mira terminou perto do destino? (útil para testes e para o jogo medir execução) */
  reachedTarget: boolean;
}

export interface RunnerLimits {
  /** Velocidade máxima do ponto-alvo (m/s): evita pedir ao controlador movimentos impossíveis. */
  maxTargetSpeed: number;
  minZ: number;
  maxZ: number;
  /** Fração do comprimento TOTAL da linha que o alvo pode ocupar (o jogador solta linha para alcançá-lo). */
  tetherMargin: number;
  /** Tempo extra (s) após o fim do caminho para a pipa chegar antes de a manobra ser dada por concluída. */
  grace: number;
}

export const DEFAULT_LIMITS: RunnerLimits = { maxTargetSpeed: 9, minZ: 3, maxZ: 36, tetherMargin: 0.92, grace: 2.5 };

const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};

/**
 * Executa manobras do catálogo sobre uma KiteSimulation: a cada tick gera uma mira (ponto-alvo contínuo)
 * e devolve um `ControlInput`. O controlador híbrido e a física movem a pipa; o alvo é limitado em
 * velocidade, altura e alcance da linha, então as manobras (e suas combinações em fila) são sempre possíveis.
 */
export class ManeuverRunner {
  readonly records: ManeuverRecord[] = [];
  readonly events: TrajEvent[] = [];
  queue: string[] = [];
  current: { def: ManeuverDef; t: number; T: number; ctx: ManeuverContext; startSpeed: number; startDir: Vec3; windSum: number; windDir: number; stabSum: number; n: number; lastUpdate: number } | null = null;
  target: Vec3 | null = null;
  /** Estabilidade corrente (0..1); o TrajectoryTracker atualiza. */
  stability = 1;

  constructor(readonly sim: KiteSimulation, readonly player = 0, readonly limits: RunnerLimits = DEFAULT_LIMITS, public stableCenter: Vec3 = { x: sim.anchor.x + 14, y: sim.anchor.y, z: sim.anchor.z + 12 }) {}

  get active(): ManeuverDef | null {
    return this.current?.def ?? null;
  }
  get idle(): boolean {
    return !this.current && this.queue.length === 0;
  }

  /** Enfileira manobras por código; começam em sequência, cada uma a partir de onde a pipa estiver. */
  enqueue(...codes: string[]): void {
    for (const c of codes) getManeuver(c); // valida
    this.queue.push(...codes);
  }

  private frame(): Frame {
    const k = this.sim.kite.position, a = this.sim.anchor;
    let fx = k.x - a.x, fy = k.y - a.y;
    const l = Math.hypot(fx, fy);
    if (l < 1e-6) { fx = 1; fy = 0; } else { fx /= l; fy /= l; }
    return { f: { x: fx, y: fy, z: 0 }, r: { x: fy, y: -fx, z: 0 } };
  }

  private begin(code: string, opponent?: Vec3) {
    const def = getManeuver(code);
    // encadeada: continua a partir do último alvo (mira contínua, sem salto); a primeira parte da pipa
    const from = this.target ?? this.sim.kite.position;
    const ctx: ManeuverContext = { start: { ...from }, frame: this.frame(), anchor: this.sim.anchor, opponent, stableCenter: this.stableCenter };
    // duração mínima: em nenhum instante o alvo pode andar mais rápido que maxTargetSpeed (vale p/ qualquer perfil)
    const N = 120;
    let T = def.duration;
    let prev = def.offset(def.profile ? def.profile(0) : 0, ctx);
    for (let i = 1; i <= N; i++) {
      const x = i / N;
      const o = def.offset(Math.min(1, Math.max(0, def.profile ? def.profile(x) : x)), ctx);
      const seg = Math.hypot(o.f - prev.f, o.r - prev.r, o.u - prev.u);
      T = Math.max(T, seg / (this.limits.maxTargetSpeed / N));
      prev = o;
    }
    const v = this.sim.kite.velocity;
    const w = this.sim.wind.sample(this.sim.kite.position, this.sim.time);
    this.current = { def, t: 0, T, ctx, startSpeed: Math.hypot(v.x, v.y, v.z), startDir: unit(v), windSum: 0, windDir: Math.atan2(w.y, w.x), stabSum: 0, n: 0, lastUpdate: 0 };
    this.events.push({ type: TrajectoryEvent.MOVE_STARTED, time: this.sim.time, player: this.player, data: { code: def.code, name: def.name, from: { ...this.sim.kite.position }, duration: T } });
  }

  private clampTarget(p: Vec3): Vec3 {
    const a = this.sim.anchor;
    let x = p.x, y = p.y, z = Math.min(this.limits.maxZ, Math.max(this.limits.minZ, p.z));
    const reach = this.limits.tetherMargin * this.sim.config.line.totalLength;
    const d = { x: x - a.x, y: y - a.y, z: z - a.z };
    const l = Math.hypot(d.x, d.y, d.z);
    if (l > reach) { const k = reach / l; x = a.x + d.x * k; y = a.y + d.y * k; z = a.z + d.z * k; }
    return { x, y, z };
  }

  update(dt: number, opponent?: Vec3): ControlInput {
    if (!this.current && this.queue.length) this.begin(this.queue.shift()!, opponent);
    const c = this.current;
    const input = neutralInput();
    if (!c) {
      input.aim = this.target; // mantém a última mira (posição estacionária)
      return input;
    }
    c.ctx.opponent = opponent;
    c.t += dt;
    const x = Math.min(1, c.t / c.T);
    const s = c.def.profile ? c.def.profile(x) : x;
    const o = c.def.offset(Math.min(1, Math.max(0, s)), c.ctx);
    const f = c.ctx.frame;
    this.target = this.clampTarget({
      x: c.ctx.start.x + f.f.x * o.f + f.r.x * o.r,
      y: c.ctx.start.y + f.f.y * o.f + f.r.y * o.r,
      z: c.ctx.start.z + o.u,
    });
    input.aim = this.target;
    input.quickPull = !!c.def.quickPull && c.t < 0.4;
    this.manageLine(input);

    const w = this.sim.wind.sample(this.sim.kite.position, this.sim.time);
    c.windSum += Math.hypot(w.x, w.y);
    c.stabSum += this.stability;
    c.n++;
    if (c.t - c.lastUpdate >= 0.5) {
      c.lastUpdate = c.t;
      this.events.push({ type: TrajectoryEvent.MOVE_UPDATED, time: this.sim.time, player: this.player, data: { code: c.def.code, progress: x, position: { ...this.sim.kite.position } } });
    }

    const k = this.sim.kite.position;
    const dist = Math.hypot(k.x - this.target.x, k.y - this.target.y, k.z - this.target.z);
    const reached = dist < 4;
    if (c.t >= c.T && (reached || c.t >= c.T + this.limits.grace)) this.finish(reached);
    return input;
  }

  /**
   * Administra a linha como um jogador faria (W/S): mantém o comprimento liberado perto da distância do alvo
   * ao carretel. Recuar/descer exige recolher; avançar/subir exige soltar. Sem isso a linha limita a manobra.
   */
  private manageLine(input: ControlInput) {
    if (!this.target) return;
    const a = this.sim.anchor, t = this.target;
    const want = Math.hypot(t.x - a.x, t.y - a.y, t.z - a.z) * 1.04 + 1;
    const L = this.sim.line.releasedLength;
    const k0 = this.current?.ctx.start ?? this.sim.kite.position;
    // recolher só ao recuar (alvo mais perto do carretel, na horizontal, que no início da manobra);
    // descer/subir é trabalho do pitch: recolher com a linha esticada faz a pipa subir
    const retreating = Math.hypot(t.x - a.x, t.y - a.y) < Math.hypot(k0.x - a.x, k0.y - a.y) - 2;
    if (L > want + 1 && retreating) input.reelIn = true;
    else if (L < want - 1) input.payOut = true;
  }

  private finish(reached: boolean) {
    const c = this.current!;
    const v = this.sim.kite.velocity;
    const rec: ManeuverRecord = {
      code: c.def.code, name: c.def.name, player: this.player,
      start: { ...c.ctx.start }, end: { ...this.sim.kite.position },
      startDir: c.startDir, endDir: unit(v),
      startSpeed: c.startSpeed, endSpeed: Math.hypot(v.x, v.y, v.z),
      radius: c.def.radius ?? null, duration: c.t,
      windSpeed: c.windSum / Math.max(1, c.n), windDirDeg: (c.windDir * 180) / Math.PI,
      stability: c.stabSum / Math.max(1, c.n), reachedTarget: reached,
    };
    this.records.push(rec);
    this.events.push({ type: TrajectoryEvent.MOVE_COMPLETED, time: this.sim.time, player: this.player, data: { ...rec } });
    this.current = null;
  }
}
