import { AIM_BOUNDS, PROTOCOL_VERSION } from '../constants/index';
import type { Vec3 } from '../types/index';
import type { ClientEventName, Envelope, ServerEventName } from './index';

/** Comando de controle enviado pelo cliente. NUNCA contém posições físicas — só intenções. */
export interface InputState {
  aim: Vec3 | null;
  reelIn: boolean;
  payOut: boolean;
  left: boolean;
  right: boolean;
  quickPull: boolean;
  fineAdjust: boolean;
}

export const neutralInputState = (): InputState => ({
  aim: null, reelIn: false, payOut: false, left: false, right: false, quickPull: false, fineAdjust: false,
});

export interface JoinOptions {
  v: number;
  name?: string;
}

/** Estado completo da pipa/linha de um jogador num snapshot (valores em unidades do mundo). */
export interface PlayerSnapshot {
  slot: number;
  /** Última sequência de entrada processada (base para previsão/reconciliação futura). */
  ack: number;
  kite: { p: number[]; v: number[]; q: number[]; flight: string; connected: boolean };
  line: { n: number; pts: number[]; cut: number; integ: number[]; ten: number[]; released: number };
  /** Recarga da puxada rápida (s). */
  cd: number;
  connected: boolean;
}

export interface ContactSnapshot {
  p: number[];
  slide: number;
  force: number;
}

export interface Snapshot {
  tick: number;
  /** Tempo de simulação (s): referência da interpolação. */
  t: number;
  phase: MatchPhase;
  winner: number | null;
  players: PlayerSnapshot[];
  contacts: ContactSnapshot[];
}

export type MatchPhase = 'waiting' | 'countdown' | 'running' | 'finished';

export interface MatchCreatedPayload {
  matchId: string;
  slot: number;
  windSeed: number;
  stepHz: number;
  names: string[];
  phase: MatchPhase;
}

export interface NetworkErrorPayload {
  code: 'PROTOCOL_VERSION' | 'BAD_MESSAGE' | 'RATE_LIMIT' | 'OUT_OF_ORDER' | 'ROOM_FULL';
  message: string;
}

export const makeEnvelope = <T>(type: ClientEventName | ServerEventName, seq: number, tick: number, payload: T, id = `${type}:${seq}`): Envelope<T> => ({
  v: PROTOCOL_VERSION, id, seq, tick, type, payload,
});

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const clamp = (x: number, [a, b]: readonly [number, number]) => Math.min(b, Math.max(a, x));

export type EnvelopeCheck = { ok: true; env: Envelope<unknown> } | { ok: false; code: NetworkErrorPayload['code']; message: string };

/** Valida o envelope (versão do protocolo, id, sequência inteira não negativa). */
export function checkEnvelope(raw: unknown): EnvelopeCheck {
  if (!isObj(raw)) return { ok: false, code: 'BAD_MESSAGE', message: 'mensagem não é um objeto' };
  if (raw.v !== PROTOCOL_VERSION) return { ok: false, code: 'PROTOCOL_VERSION', message: `protocolo ${String(raw.v)} ≠ ${PROTOCOL_VERSION}` };
  if (typeof raw.id !== 'string' || raw.id.length > 64) return { ok: false, code: 'BAD_MESSAGE', message: 'id inválido' };
  if (!Number.isInteger(raw.seq) || (raw.seq as number) < 0) return { ok: false, code: 'BAD_MESSAGE', message: 'seq inválida' };
  if (!Number.isInteger(raw.tick)) return { ok: false, code: 'BAD_MESSAGE', message: 'tick inválido' };
  return { ok: true, env: raw as unknown as Envelope<unknown> };
}

/** Mira: números finitos, presos à caixa do mundo. Retorna `undefined` se inválida, `null` se explicitamente sem mira. */
export function sanitizeAim(a: unknown): Vec3 | null | undefined {
  if (a === null) return null;
  if (!isObj(a) || !isNum(a.x) || !isNum(a.y) || !isNum(a.z)) return undefined;
  return { x: clamp(a.x, AIM_BOUNDS.x), y: clamp(a.y, AIM_BOUNDS.y), z: clamp(a.z, AIM_BOUNDS.z) };
}

/**
 * Lista branca: apenas os campos de intenção são lidos; qualquer outro campo (por exemplo `position`,
 * `velocity`) é descartado. Campos ausentes mantêm o valor anterior (`prev`).
 */
export function sanitizeInput(payload: unknown, prev: InputState): InputState | null {
  if (!isObj(payload)) return null;
  const next = { ...prev };
  if ('aim' in payload) {
    const a = sanitizeAim(payload.aim);
    if (a === undefined) return null;
    next.aim = a;
  }
  for (const k of ['reelIn', 'payOut', 'left', 'right', 'quickPull', 'fineAdjust'] as const) {
    if (k in payload) {
      if (typeof payload[k] !== 'boolean') return null;
      next[k] = payload[k] as boolean;
    }
  }
  return next;
}

/** Limitador de frequência (token bucket) por jogador. */
export class RateLimiter {
  private tokens: number;
  private last = 0;
  violations = 0;

  constructor(private perSecond: number, private burst: number) {
    this.tokens = burst;
  }

  /** `nowS` em segundos (qualquer origem monotônica). */
  allow(nowS: number): boolean {
    this.tokens = Math.min(this.burst, this.tokens + (nowS - this.last) * this.perSecond);
    this.last = nowS;
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }
    this.violations++;
    return false;
  }
}
