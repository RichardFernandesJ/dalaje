import { TrajectoryEvent, type Vec3 } from '@ldv/shared';
import { closestPointsSegments, type KiteSimulation, type StringLine } from '@ldv/physics';
import type { ManeuverRunner, TrajEvent } from './ManeuverRunner';

export type StabilityState = 'stable' | 'unstable' | 'accelerating' | 'decelerating' | 'recovering' | 'gust' | 'out_of_zone';

interface PlayerState {
  state: StabilityState;
  level: number;
  prevSpeed: number;
  prevPos: Vec3;
  windEma: number;
  gustUntil: number;
  unstableSeen: boolean;
}

/**
 * Observa as pipas e emite os eventos do catálogo: estabilidade (§7), rajadas, recuperação de posição,
 * proximidade do adversário e cruzamento de trajetórias. Só lê a simulação.
 */
export class TrajectoryTracker {
  readonly events: TrajEvent[] = [];
  private st: PlayerState[];
  private near = false;
  private crossCooldown = 0;
  proximityRadius = 8;
  crossRadius = 2;

  constructor(private sims: KiteSimulation[], private runners: ManeuverRunner[] = []) {
    this.st = sims.map((s) => ({
      state: 'stable', level: 1, prevSpeed: 0, prevPos: { ...s.kite.position }, windEma: 0, gustUntil: 0, unstableSeen: false,
    }));
  }

  stateOf(i: number): StabilityState {
    return this.st[i]!.state;
  }
  levelOf(i: number): number {
    return this.st[i]!.level;
  }

  update(dt: number): void {
    this.sims.forEach((s, i) => this.player(s, i, dt));
    this.opponent(dt);
    this.runners.forEach((r) => this.events.push(...r.events.splice(0)));
  }

  private emit(type: TrajEvent['type'], player: number, time: number, data: Record<string, unknown>) {
    this.events.push({ type, time, player, data });
  }

  private player(s: KiteSimulation, i: number, dt: number) {
    const p = this.st[i]!;
    const k = s.kite;
    const speed = Math.hypot(k.velocity.x, k.velocity.y, k.velocity.z);
    const acc = (speed - p.prevSpeed) / dt;
    p.prevSpeed = speed;

    // nível de estabilidade: oscilação angular + estol, suavizado
    const w = Math.hypot(k.angularVelocity.x, k.angularVelocity.y, k.angularVelocity.z);
    const raw = Math.max(0, 1 - w / 8 - (s.lastAero?.stalled ? 0.3 : 0));
    p.level += (raw - p.level) * Math.min(1, dt / 0.4);
    if (this.runners[i]) this.runners[i]!.stability = p.level;

    // rajada: vento atual muito acima da média lenta
    const wd = s.wind.sample(k.position, s.time);
    const ws = Math.hypot(wd.x, wd.y);
    p.windEma = p.windEma === 0 ? ws : p.windEma + (ws - p.windEma) * Math.min(1, dt / 2);
    if (ws > p.windEma * 1.25 && s.time > p.gustUntil) {
      p.gustUntil = s.time + 3;
      this.emit(TrajectoryEvent.WIND_GUST, i, s.time, { speed: ws, base: p.windEma });
    }

    const a = s.anchor;
    const dist = Math.hypot(k.position.x - a.x, k.position.y - a.y, k.position.z - a.z);
    const out = !k.connected || dist > 0.97 * s.line.releasedLength || k.position.z < 2.5;
    let next: StabilityState = 'stable';
    if (out) next = 'out_of_zone';
    else if (s.time < p.gustUntil) next = 'gust';
    else if (p.level < 0.55) next = 'unstable';
    else if (p.unstableSeen && p.level < 0.8) next = 'recovering';
    else if (acc > 1.5) next = 'accelerating';
    else if (acc < -1.5) next = 'decelerating';
    if (p.level < 0.55) p.unstableSeen = true;
    if (p.level > 0.8 && next !== 'recovering') p.unstableSeen = false;

    if (next !== p.state) {
      const from = p.state;
      p.state = next;
      this.emit(TrajectoryEvent.STABILITY_CHANGED, i, s.time, { from, to: next, level: p.level });
      if (from === 'out_of_zone' && next !== 'out_of_zone') this.emit(TrajectoryEvent.POSITION_RECOVERED, i, s.time, { position: { ...k.position } });
    }
  }

  private opponent(dt: number) {
    if (this.sims.length < 2) return;
    const [a, b] = [this.sims[0]!, this.sims[1]!];
    const d = Math.hypot(a.kite.position.x - b.kite.position.x, a.kite.position.y - b.kite.position.y, a.kite.position.z - b.kite.position.z);
    const near = d < this.proximityRadius;
    if (near !== this.near) {
      this.near = near;
      this.emit(TrajectoryEvent.OPPONENT_PROXIMITY, 0, a.time, { distance: d, entering: near });
    }
    // cruzamento: os caminhos percorridos neste passo pelas duas pipas passam a menos de crossRadius em 3D
    this.crossCooldown = Math.max(0, this.crossCooldown - dt);
    const pa = this.st[0]!.prevPos, pb = this.st[1]!.prevPos;
    const c = closestPointsSegments(pa, a.kite.position, pb, b.kite.position);
    if (c.distance < this.crossRadius && this.crossCooldown <= 0 && a.kite.connected && b.kite.connected) {
      this.crossCooldown = 3;
      this.emit(TrajectoryEvent.TRAJECTORY_CROSSED, 0, a.time, { point: { x: (c.c1.x + c.c2.x) / 2, y: (c.c1.y + c.c2.y) / 2, z: (c.c1.z + c.c2.z) / 2 }, distance: c.distance });
    }
    this.st[0]!.prevPos = { ...a.kite.position };
    this.st[1]!.prevPos = { ...b.kite.position };
  }
}

export type { StringLine };
