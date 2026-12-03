import { ServerEvent, type ServerEventName, type Vec3 } from '@ldv/shared';
import {
  CuttingSystem, KiteSimulation, LineCollisionEngine, StringLine, defaultPhysicsConfig, mergeConfig,
  type DeepPartial, type LineContact, type PhysicsConfig,
} from '@ldv/physics';

export interface DuelPlayerSetup {
  id?: string;
  anchor: Vec3;
  kiteStart?: Vec3;
  /** Material/equipamento do jogador (linha, pipa). NÃO altere `wind`: o vento é comum à partida. */
  overrides?: DeepPartial<PhysicsConfig>;
}

export interface DuelEvent {
  type: ServerEventName;
  tick: number;
  player?: number;
  data?: Record<string, unknown>;
}

export type DuelStatus = 'running' | 'finished';

/**
 * DuelSimulation — duas (ou mais) pipas e linhas no mesmo mundo, sem renderização.
 * Por ciclo fixo: controladores → [para cada subpasso: captura de contatos → física de todas as pipas e
 * linhas → resolução de colisão → atrito/desgaste/rompimento]. Todo o resultado nasce da física; é o
 * núcleo que a sala autoritativa do servidor (Etapa 6) vai executar.
 */
export class DuelSimulation {
  readonly sims: KiteSimulation[];
  readonly lines = new Map<number, StringLine>();
  readonly collisions: LineCollisionEngine;
  readonly cutting: CuttingSystem;
  readonly events: DuelEvent[] = [];
  status: DuelStatus = 'running';
  /** Índice do vencedor; null em empate ou partida em andamento. */
  winner: number | null = null;
  tick = 0;
  lastContacts: LineContact[] = [];
  private touching = new Set<string>();
  private accumulator = 0;

  constructor(setups: DuelPlayerSetup[], public readonly config: PhysicsConfig = defaultPhysicsConfig) {
    this.sims = setups.map((s, i) => new KiteSimulation(mergeConfig(s.overrides ?? {}, config), s.anchor, s.kiteStart, 'xpbd', i));
    for (const sim of this.sims) this.lines.set((sim.line as StringLine).id, sim.line as StringLine);
    this.collisions = new LineCollisionEngine({
      contactMargin: config.combat.contactMargin,
      cellSize: config.combat.cellSize,
      friction: config.combat.lineFriction,
      normalForceSmoothingS: config.combat.normalForceSmoothingS,
    });
    this.cutting = new CuttingSystem(config.combat);
  }

  get time(): number {
    return this.sims[0]!.time;
  }

  step(): DuelEvent[] {
    const out: DuelEvent[] = [];
    const h = 1 / this.config.stepHz / this.config.substeps;
    const bodies = [...this.lines.values()];
    for (const s of this.sims) s.beginTick();

    for (let i = 0; i < this.config.substeps; i++) {
      this.collisions.prepare(bodies);
      for (const s of this.sims) s.substep(h);
      this.lastContacts = this.collisions.resolve(h);
      this.track(this.lastContacts, out);
      for (const ev of this.cutting.update(this.lastContacts, this.lines, h)) {
        if (ev.type === 'LINE_DAMAGED') {
          out.push({ type: ServerEvent.LINE_DAMAGED, tick: this.tick, player: ev.lineId, data: { segment: ev.segment, integrity: ev.integrity } });
        } else {
          this.sims[ev.lineId]!.breakLine(ev.segment);
          out.push({ type: ServerEvent.LINE_BROKEN, tick: this.tick, player: ev.lineId, data: { segment: ev.segment, cause: ev.cause, tension: ev.tension } });
          out.push({ type: ServerEvent.KITE_LOST, tick: this.tick, player: ev.lineId });
          out.push({ type: ServerEvent.PLAYER_ELIMINATED, tick: this.tick, player: ev.lineId });
        }
      }
    }
    for (const s of this.sims) s.endTick();
    this.tick++;
    this.evaluate(out);
    this.events.push(...out);
    return out;
  }

  /**
   * Abandono: o jogador que desiste perde a linha (cortada no carretel) e, portanto, a rodada.
   * Usado pelo servidor quando a reconexão expira.
   */
  forfeit(player: number): DuelEvent[] {
    const sim = this.sims[player];
    if (!sim || !sim.kite.connected || this.status !== 'running') return [];
    const out: DuelEvent[] = [];
    sim.breakLine(0);
    out.push({ type: ServerEvent.LINE_BROKEN, tick: this.tick, player, data: { segment: 0, cause: 'forfeit', tension: 0 } });
    out.push({ type: ServerEvent.KITE_LOST, tick: this.tick, player });
    out.push({ type: ServerEvent.PLAYER_ELIMINATED, tick: this.tick, player });
    this.evaluate(out);
    this.events.push(...out);
    return out;
  }

  /** Acumulador de tempo real: executa quantos ciclos fixos couberem em `frameSeconds` (cliente local / servidor). */
  advance(frameSeconds: number): DuelEvent[] {
    this.accumulator += Math.min(frameSeconds, 0.25);
    const dt = 1 / this.config.stepHz;
    const out: DuelEvent[] = [];
    while (this.accumulator >= dt && this.status === 'running') {
      out.push(...this.step());
      this.accumulator -= dt;
    }
    if (this.status !== 'running') this.accumulator = 0;
    return out;
  }

  run(seconds: number): void {
    const n = Math.round(seconds * this.config.stepHz);
    for (let i = 0; i < n && this.status === 'running'; i++) this.step();
  }

  /** LINE_CONTACT na borda de subida de cada par de linhas. */
  private track(contacts: LineContact[], out: DuelEvent[]) {
    const now = new Set<string>();
    for (const c of contacts) {
      const k = `${Math.min(c.bodyA, c.bodyB)}:${Math.max(c.bodyA, c.bodyB)}`;
      now.add(k);
      if (!this.touching.has(k)) {
        this.touching.add(k);
        out.push({ type: ServerEvent.LINE_CONTACT, tick: this.tick, data: { lines: [c.bodyA, c.bodyB], point: c.point, normalForce: c.normalForce } });
      }
    }
    for (const k of [...this.touching]) if (!now.has(k)) this.touching.delete(k);
  }

  /** Regra mínima da Etapa 4: quem perde a linha perde a rodada. Regras completas na Etapa 8. */
  private evaluate(out: DuelEvent[]) {
    if (this.status !== 'running') return;
    const alive = this.sims.map((s, i) => (s.kite.connected ? i : -1)).filter((i) => i >= 0);
    if (alive.length === this.sims.length) return;
    if (alive.length <= 1) {
      this.status = 'finished';
      this.winner = alive.length === 1 ? alive[0]! : null;
      out.push({ type: ServerEvent.MATCH_FINISHED, tick: this.tick, data: { winner: this.winner } });
    }
  }
}
