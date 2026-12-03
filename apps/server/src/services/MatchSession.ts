import {
  ClientEvent, COUNTDOWN_S, INPUT_RATE_LIMIT, ServerEvent, SNAPSHOT_EVERY_TICKS, checkEnvelope, neutralInputState,
  sanitizeInput, RateLimiter,
  type InputState, type MatchPhase, type NetworkErrorPayload, type PlayerSnapshot, type ServerEventName, type Snapshot,
} from '@ldv/shared';
import { createArenaDuel, type DuelSimulation } from '@ldv/game-core';
import type { DeepPartial, PhysicsConfig } from '@ldv/physics';

/** Mensagem de saída: o transporte (sala Colyseus) a empacota em envelope e entrega a `to`. */
export interface OutMessage {
  to: number | 'all';
  type: ServerEventName;
  payload: unknown;
}

export interface HandleResult {
  ok: boolean;
  error?: NetworkErrorPayload;
  /** Excesso persistente de mensagens: a sala deve desconectar o cliente. */
  kick?: boolean;
  requestState?: boolean;
  leave?: boolean;
}

interface Slot {
  sessionId: string;
  name: string;
  ready: boolean;
  connected: boolean;
  input: InputState;
  lastSeq: number;
  ack: number;
  quickHold: number;
  limiter: RateLimiter;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const round3 = (a: ArrayLike<number>, n = a.length) => {
  const o = new Array<number>(n);
  for (let i = 0; i < n; i++) o[i] = r3(a[i]!);
  return o;
};

/**
 * Sessão autoritativa da partida — independente de Colyseus e de sockets (testável sem rede).
 * Dona da `DuelSimulation`: aplica SOMENTE comandos validados (intenções), avança a física em passo fixo,
 * gera os eventos e os snapshots. O cliente nunca envia posição, velocidade nem resultado.
 */
export class MatchSession {
  readonly duel: DuelSimulation;
  phase: MatchPhase = 'waiting';
  private slots: Array<Slot | null>;
  private countdownLeft = COUNTDOWN_S;
  private accumulator = 0;
  private netTick = 0;
  private windTimer = 0;

  constructor(public readonly matchId: string, public readonly maxPlayers = 2, overrides: DeepPartial<PhysicsConfig> = {}) {
    this.duel = createArenaDuel(maxPlayers, overrides);
    this.slots = Array.from({ length: maxPlayers }, () => null);
  }

  get names(): string[] {
    return this.slots.map((s, i) => s?.name ?? `Jogador ${i + 1}`);
  }

  get playerCount(): number {
    return this.slots.filter((s) => s !== null).length;
  }

  slotOf(sessionId: string): number {
    return this.slots.findIndex((s) => s?.sessionId === sessionId);
  }

  join(sessionId: string, name: string): number | null {
    if (this.phase === 'running' || this.phase === 'finished') return null;
    const slot = this.slots.findIndex((s) => s === null);
    if (slot < 0) return null;
    this.slots[slot] = {
      sessionId, name: name.slice(0, 20) || `Jogador ${slot + 1}`, ready: false, connected: true, input: neutralInputState(),
      lastSeq: -1, ack: -1, quickHold: 0, limiter: new RateLimiter(INPUT_RATE_LIMIT.perSecond, INPUT_RATE_LIMIT.burst),
    };
    return slot;
  }

  /** Conexão perdida: comandos zerados; a pipa continua sendo simulada (a física não para). */
  disconnect(slot: number): void {
    const s = this.slots[slot];
    if (!s) return;
    s.connected = false;
    s.ready = false;
    s.input = neutralInputState();
    if (this.phase === 'countdown') this.setPhase('waiting');
    if (this.phase === 'waiting') this.slots[slot] = null; // antes da partida a vaga é liberada
  }

  /** Reconexão dentro da janela: restaura a vaga (o `sessionId` pode mudar). */
  reconnect(slot: number, sessionId: string): boolean {
    const s = this.slots[slot];
    if (!s) return false;
    s.sessionId = sessionId;
    s.connected = true;
    s.lastSeq = -1; // a nova conexão reinicia a numeração de mensagens
    s.limiter = new RateLimiter(INPUT_RATE_LIMIT.perSecond, INPUT_RATE_LIMIT.burst);
    return true;
  }

  /** Reconexão expirada: desistência — perde a linha e a rodada. */
  forfeit(slot: number): OutMessage[] {
    const out = this.duel.forfeit(slot).map((e) => this.toMessage(e));
    if (this.duel.status === 'finished') this.phase = 'finished';
    return out;
  }

  private setPhase(p: MatchPhase) {
    this.phase = p;
    this.countdownLeft = COUNTDOWN_S;
  }

  private allReady(): boolean {
    return this.slots.every((s) => s !== null && s.ready && s.connected);
  }

  /** Processa uma mensagem de cliente. Nada além de intenções validadas chega à física. */
  handle(slot: number, type: string, raw: unknown, nowS: number): HandleResult {
    const s = this.slots[slot];
    if (!s) return { ok: false, error: { code: 'BAD_MESSAGE', message: 'jogador fora da partida' } };
    const chk = checkEnvelope(raw);
    if (!chk.ok) return { ok: false, error: { code: chk.code, message: chk.message } };
    const env = chk.env;
    if (env.type !== type) return { ok: false, error: { code: 'BAD_MESSAGE', message: 'tipo do envelope difere do canal' } };
    if (!s.limiter.allow(nowS)) {
      return { ok: false, error: { code: 'RATE_LIMIT', message: 'muitas mensagens' }, kick: s.limiter.violations > INPUT_RATE_LIMIT.maxViolations };
    }
    if (env.seq <= s.lastSeq) return { ok: false, error: { code: 'OUT_OF_ORDER', message: `seq ${env.seq} ≤ ${s.lastSeq}` } };
    s.lastSeq = env.seq;

    const p = (env.payload ?? {}) as Record<string, unknown>;
    const bad = (m: string): HandleResult => ({ ok: false, error: { code: 'BAD_MESSAGE', message: m } });
    switch (type) {
      case ClientEvent.PLAYER_READY: {
        if (this.phase !== 'waiting' && this.phase !== 'countdown') return { ok: true };
        s.ready = p.ready !== false;
        if (this.phase === 'countdown' && !this.allReady()) this.setPhase('waiting');
        else if (this.phase === 'waiting' && this.allReady()) this.setPhase('countdown');
        return { ok: true };
      }
      case ClientEvent.PLAYER_LEAVE:
        return { ok: true, leave: true };
      case ClientEvent.PLAYER_REQUEST_STATE:
        return { ok: true, requestState: true };
      case ClientEvent.PLAYER_JOIN:
        return { ok: true }; // a entrada ocorre na sala (opções de join); a mensagem é apenas informativa
      case ClientEvent.PLAYER_INPUT:
      case ClientEvent.PLAYER_STEERING: {
        // STEERING só pode alterar mira/lateral/ajuste fino; INPUT pode alterar tudo
        const allowed = type === ClientEvent.PLAYER_STEERING ? ['aim', 'left', 'right', 'fineAdjust'] : null;
        const filtered = allowed ? Object.fromEntries(Object.entries(p).filter(([k]) => allowed.includes(k))) : p;
        const next = sanitizeInput(filtered, s.input);
        if (!next) return bad('comando inválido');
        if (type === ClientEvent.PLAYER_INPUT) {
          if (next.quickPull && !s.input.quickPull) s.quickHold = 0.12;
          next.quickPull = false; // puxada é pulso controlado pelo servidor (com recarga na física)
        }
        if (next.reelIn && next.payOut) next.payOut = false;
        s.input = next;
        s.ack = env.seq;
        return { ok: true };
      }
      case ClientEvent.PLAYER_REEL_IN:
      case ClientEvent.PLAYER_PAY_OUT: {
        if (typeof p.active !== 'boolean') return bad('active inválido');
        if (type === ClientEvent.PLAYER_REEL_IN) { s.input.reelIn = p.active; if (p.active) s.input.payOut = false; }
        else { s.input.payOut = p.active; if (p.active) s.input.reelIn = false; }
        s.ack = env.seq;
        return { ok: true };
      }
      case ClientEvent.PLAYER_QUICK_PULL:
        if (this.phase === 'running') s.quickHold = 0.12;
        s.ack = env.seq;
        return { ok: true };
      default:
        return bad(`evento desconhecido: ${type}`);
    }
  }

  /** Avança em tempo real; devolve eventos e (quando devido) um snapshot. */
  advance(frameSeconds: number): { events: OutMessage[]; snapshot: Snapshot | null } {
    const events: OutMessage[] = [];
    let snapshot: Snapshot | null = null;
    this.accumulator += Math.min(frameSeconds, 0.25);
    const dt = 1 / this.duel.config.stepHz;
    while (this.accumulator >= dt) {
      this.accumulator -= dt;
      this.netTick++;
      if (this.phase === 'countdown') {
        this.countdownLeft -= dt;
        if (this.countdownLeft <= 0) {
          this.phase = 'running';
          events.push({ to: 'all', type: ServerEvent.MATCH_STARTED, payload: { tick: this.duel.tick, windSeed: this.duel.config.wind.seed } });
        }
      } else if (this.phase === 'running') {
        this.stepRunning(dt, events);
      }
      const every = this.phase === 'waiting' || this.phase === 'finished' ? SNAPSHOT_EVERY_TICKS * 4 : SNAPSHOT_EVERY_TICKS;
      if (this.netTick % every === 0) snapshot = this.snapshot();
    }
    return { events, snapshot };
  }

  private stepRunning(dt: number, events: OutMessage[]) {
    this.slots.forEach((s, i) => {
      if (!s) return;
      const sim = this.duel.sims[i]!;
      const inp = s.connected ? s.input : neutralInputState();
      s.quickHold = Math.max(0, s.quickHold - dt);
      sim.input = { ...inp, aim: inp.aim, quickPull: s.quickHold > 0 };
    });
    for (const e of this.duel.step()) events.push(this.toMessage(e));
    this.windTimer += dt;
    if (this.windTimer >= 2) {
      this.windTimer = 0;
      const c = { x: 25, y: 0, z: 15 };
      events.push({ to: 'all', type: ServerEvent.WIND_UPDATED, payload: { tick: this.duel.tick, t: r3(this.duel.time), at: c, wind: this.duel.sims[0]!.wind.sample(c, this.duel.time) } });
    }
    if (this.duel.status === 'finished') this.phase = 'finished';
  }

  private toMessage(e: { type: ServerEventName; tick: number; player?: number; data?: Record<string, unknown> }): OutMessage {
    return { to: 'all', type: e.type, payload: { tick: e.tick, player: e.player, ...e.data } };
  }

  /** Estado confirmado da simulação (compacto, arredondado ao milímetro). */
  snapshot(): Snapshot {
    const players: PlayerSnapshot[] = this.duel.sims.map((sim, i) => {
      const line = sim.line as import('@ldv/physics').StringLine;
      const n = line.particleCount;
      const pts = new Array<number>(n * 3);
      for (let j = 0; j < n; j++) {
        const p = line.position(j);
        pts[j * 3] = r3(p.x); pts[j * 3 + 1] = r3(p.y); pts[j * 3 + 2] = r3(p.z);
      }
      const k = sim.kite;
      const s = this.slots[i];
      return {
        slot: i,
        ack: s?.ack ?? -1,
        kite: {
          p: round3([k.position.x, k.position.y, k.position.z]), v: round3([k.velocity.x, k.velocity.y, k.velocity.z]),
          q: round3([k.orientation.x, k.orientation.y, k.orientation.z, k.orientation.w]), flight: k.flight, connected: k.connected,
        },
        line: { n, pts, cut: line.cutIndex, integ: round3(line.integrity, Math.max(0, n - 1)), ten: round3(line.smoothTension, Math.max(0, n - 1)), released: r3(line.releasedLength) },
        cd: r3(sim.controller.quickPullCooldown),
        connected: s?.connected ?? false,
      };
    });
    return {
      tick: this.duel.tick,
      t: r3(this.duel.time),
      phase: this.phase,
      winner: this.duel.winner,
      players,
      contacts: this.duel.lastContacts.map((c) => ({ p: round3([c.point.x, c.point.y, c.point.z]), slide: r3(c.slideSpeed), force: r3(c.normalForce) })),
    };
  }
}
