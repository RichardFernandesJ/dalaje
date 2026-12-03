import { INTERPOLATION_DELAY_S, type PlayerSnapshot, type Snapshot } from '@ldv/shared';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpArr = (a: number[], b: number[], t: number) => a.map((x, i) => lerp(x, b[i]!, t));

function lerpQuat(a: number[], b: number[], t: number): number[] {
  const dot = a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]! + a[3]! * b[3]!;
  const sg = dot < 0 ? -1 : 1; // menor caminho
  const q = a.map((x, i) => lerp(x, sg * b[i]!, t));
  const l = Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!) || 1;
  return q.map((x) => x / l);
}

export function interpolatePlayer(a: PlayerSnapshot, b: PlayerSnapshot, t: number): PlayerSnapshot {
  const near = t < 0.5 ? a : b;
  const later = t < 0.5 ? a : b;
  const sameLine = a.line.n === b.line.n;
  return {
    ...later,
    kite: {
      ...later.kite,
      p: lerpArr(a.kite.p, b.kite.p, t),
      v: lerpArr(a.kite.v, b.kite.v, t),
      q: lerpQuat(a.kite.q, b.kite.q, t),
    },
    line: {
      ...near.line,
      // número de partículas muda quando a linha é recolhida/solta: sem correspondência 1:1, usa o mais próximo
      pts: sameLine ? lerpArr(a.line.pts, b.line.pts, t) : near.line.pts,
      released: lerp(a.line.released, b.line.released, t),
    },
  };
}

/** Interpola dois snapshots confirmados pelo servidor (alpha 0..1). Eventos discretos seguem o mais próximo. */
export function interpolateSnapshots(a: Snapshot, b: Snapshot, alpha: number): Snapshot {
  const near = alpha < 0.5 ? a : b;
  return {
    tick: near.tick,
    t: lerp(a.t, b.t, alpha),
    phase: near.phase,
    winner: near.winner,
    players: a.players.map((p, i) => (b.players[i] ? interpolatePlayer(p, b.players[i]!, alpha) : p)),
    contacts: near.contacts,
  };
}

/**
 * Buffer de snapshots dos jogadores (inclusive o local — servidor autoritativo): exibe o mundo
 * `delay` segundos no passado, interpolando entre os dois snapshots que cercam esse instante.
 * Estima o deslocamento entre o relógio do servidor (tempo de simulação) e o do cliente
 * (filtro de mínimo + suavização: a menor latência observada define a base; jitter vira atraso extra, não tremor).
 */
export class SnapshotBuffer {
  private snaps: Snapshot[] = [];
  private offset: number | null = null;

  constructor(private delay = INTERPOLATION_DELAY_S) {}

  get latest(): Snapshot | null {
    return this.snaps[this.snaps.length - 1] ?? null;
  }

  get size(): number {
    return this.snaps.length;
  }

  reset(): void {
    this.snaps = [];
    this.offset = null;
  }

  push(s: Snapshot, arrivalS: number): void {
    const last = this.latest;
    if (last && s.t < last.t) return; // fora de ordem: descarta
    if (last && s.t === last.t) return;
    const est = arrivalS - s.t;
    if (this.offset === null || Math.abs(est - this.offset) > 1) this.offset = est;
    else this.offset = est < this.offset ? est : this.offset + (est - this.offset) * 0.02;
    this.snaps.push(s);
    if (this.snaps.length > 64) this.snaps.shift();
  }

  /** Tempo de simulação que deve ser exibido agora. */
  renderTime(nowS: number): number {
    return nowS - (this.offset ?? nowS) - this.delay;
  }

  sample(nowS: number): Snapshot | null {
    if (this.snaps.length === 0) return null;
    const rt = this.renderTime(nowS);
    const s = this.snaps;
    // descarta o que ficou para trás (mantém um anterior ao instante exibido)
    while (s.length > 2 && s[1]!.t <= rt) s.shift();
    if (rt <= s[0]!.t) return s[0]!;
    if (s.length === 1 || rt >= s[s.length - 1]!.t) return s[s.length - 1]!; // sem snapshot novo: mantém o último (sem extrapolar)
    const a = s[0]!, b = s[1]!;
    return interpolateSnapshots(a, b, (rt - a.t) / (b.t - a.t));
  }
}
