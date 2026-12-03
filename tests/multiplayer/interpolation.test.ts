import { describe, expect, it } from 'vitest';
import { ClientEvent, makeEnvelope, type Snapshot } from '@ldv/shared';
import { MatchSession } from '../../apps/server/src/services/MatchSession';
import { InputSender } from '../../apps/client/src/network/InputSender';
import { SnapshotBuffer, interpolateSnapshots } from '../../apps/client/src/network/interpolation';
import { viewOfPlayer } from '../../apps/client/src/network/viewOfSnapshot';

/** Partida de verdade no servidor → fonte de snapshots reais. */
function recordMatch(seconds: number): Snapshot[] {
  const s = new MatchSession('t', 2);
  const a = s.join('a', 'A')!, b = s.join('b', 'B')!;
  let seq = 0;
  const send = (slot: number, type: any, payload: unknown) => s.handle(slot, type, makeEnvelope(type, seq++, 0, payload), seq * 0.05);
  send(a, ClientEvent.PLAYER_READY, {});
  send(b, ClientEvent.PLAYER_READY, {});
  const snaps: Snapshot[] = [];
  for (let i = 0; i < (seconds + 3.2) * 60; i++) {
    if (i % 30 === 0) send(a, ClientEvent.PLAYER_STEERING, { aim: { x: 18 + (i % 90) / 6, y: -6, z: 12 + (i % 50) / 10 } });
    const r = s.advance(1 / 60);
    if (r.snapshot && r.snapshot.phase === 'running') snaps.push(r.snapshot);
  }
  return snaps;
}

describe('Interpolação no cliente e latência', () => {
  const snaps = recordMatch(8);

  it('interpolação linear entre dois snapshots (meio do caminho)', () => {
    const a = snaps[10]!, b = snaps[11]!;
    const m = interpolateSnapshots(a, b, 0.5);
    for (let k = 0; k < 3; k++) expect(m.players[0]!.kite.p[k]).toBeCloseTo((a.players[0]!.kite.p[k]! + b.players[0]!.kite.p[k]!) / 2, 9);
    expect(m.t).toBeCloseTo((a.t + b.t) / 2, 9);
    const q = m.players[0]!.kite.q;
    expect(Math.hypot(...(q as [number, number, number, number]))).toBeCloseTo(1, 6); // quaternion continua unitário
  });

  it('com rede ideal, o que se vê coincide com o estado do servidor 100 ms antes', () => {
    const buf = new SnapshotBuffer(0.1);
    for (const s of snaps.slice(0, 26)) buf.push(s, s.t + 0.04); // 40 ms de latência fixa
    // o último snapshot define a referência; amostra em instantes intermediários
    const mid = snaps[20]!.t + 0.025;
    const rt = mid + 0.04 + 0.1; // relógio do cliente que corresponde a "mid" no servidor
    const got = buf.sample(rt)!;
    expect(got.t).toBeCloseTo(mid, 2);
    const a = snaps[20]!.players[1]!.kite.p, b = snaps[21]!.players[1]!.kite.p;
    for (let k = 0; k < 3; k++) {
      const lo = Math.min(a[k]!, b[k]!) - 1e-6, hi = Math.max(a[k]!, b[k]!) + 1e-6;
      expect(got.players[1]!.kite.p[k]!).toBeGreaterThanOrEqual(lo);
      expect(got.players[1]!.kite.p[k]!).toBeLessThanOrEqual(hi);
    }
  });

  it('com latência alta e jitter, o movimento exibido continua contínuo (sem saltos)', () => {
    // gerador pseudoaleatório determinístico para o jitter
    let seed = 7;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const arrivals = snaps.map((s) => ({ s, at: s.t + 0.08 + rnd() * 0.05 })); // 80–130 ms + jitter de 50 ms
    arrivals.sort((x, y) => x.at - y.at);
    const buf = new SnapshotBuffer(0.1);
    let prev: number[] | null = null, maxStep = 0, frames = 0, idx = 0;
    const t0 = arrivals[8]!.at;
    for (let now = 0; now < arrivals[arrivals.length - 1]!.at; now += 1 / 60) {
      while (idx < arrivals.length && arrivals[idx]!.at <= now) { buf.push(arrivals[idx]!.s, arrivals[idx]!.at); idx++; }
      if (now < t0) continue;
      const f = buf.sample(now);
      if (!f) continue;
      const p = f.players[0]!.kite.p;
      if (prev) maxStep = Math.max(maxStep, Math.hypot(p[0]! - prev[0]!, p[1]! - prev[1]!, p[2]! - prev[2]!));
      prev = p;
      frames++;
    }
    expect(frames).toBeGreaterThan(200);
    // velocidade máxima da pipa ~ 15 m/s → ≤ 0,25 m por quadro; sem saltos de teletransporte
    expect(maxStep).toBeLessThan(0.5);
  });

  it('descarta snapshots fora de ordem e repetidos; sem novo snapshot, mantém o último (não extrapola)', () => {
    const buf = new SnapshotBuffer(0.1);
    buf.push(snaps[5]!, 1);
    buf.push(snaps[4]!, 1.05); // antigo
    buf.push(snaps[5]!, 1.06); // repetido
    expect(buf.size).toBe(1);
    buf.push(snaps[6]!, 1.1);
    const far = buf.sample(50)!;
    expect(far.t).toBe(snaps[6]!.t);
  });

  it('a linha muda de nº de partículas ao recolher: usa o snapshot mais próximo, sem quebrar', () => {
    const a = structuredClone(snaps[3]!), b = structuredClone(snaps[4]!);
    b.players[0]!.line = { ...b.players[0]!.line, n: a.players[0]!.line.n + 1, pts: [...a.players[0]!.line.pts, 1, 1, 1], integ: [...a.players[0]!.line.integ, 1], ten: [...a.players[0]!.line.ten, 0] };
    const m = interpolateSnapshots(a, b, 0.2);
    expect(m.players[0]!.line.pts.length).toBe(m.players[0]!.line.n * 3);
  });

  it('o desenho recebe uma visão completa a partir do snapshot', () => {
    const v = viewOfPlayer(snaps[30]!.players[0]!, 60, 110);
    expect(v.line.particleCount).toBeGreaterThan(5);
    const p0 = v.line.position(0);
    expect(Number.isFinite(p0.x + p0.y + p0.z)).toBe(true);
    expect(v.kite.orientation.w).toBeTypeOf('number');
    expect(v.line.totalLength).toBe(60);
  });
});

describe('InputSender — envio somente na mudança, com proteção de frequência', () => {
  const idle = { aim: null, reelIn: false, payOut: false, left: false, right: false, quickPull: false, fineAdjust: false };

  it('sem mudança, não envia nada (além do estado completo periódico)', () => {
    const s = new InputSender();
    s.diff(idle, 0); // sincronização inicial
    let n = 0;
    for (let i = 1; i < 55; i++) n += s.diff(idle, i / 60).length;
    expect(n).toBe(0);
  });

  it('mudanças de tecla viram eventos específicos, uma vez só', () => {
    const s = new InputSender();
    s.diff(idle, 0);
    const a = s.diff({ ...idle, reelIn: true }, 0.1);
    expect(a.map((c) => c.type)).toEqual([ClientEvent.PLAYER_REEL_IN]);
    expect(s.diff({ ...idle, reelIn: true }, 0.12)).toHaveLength(0);
    const b = s.diff({ ...idle, payOut: true }, 0.2);
    expect(b.map((c) => c.type).sort()).toEqual([ClientEvent.PLAYER_PAY_OUT, ClientEvent.PLAYER_REEL_IN].sort());
    const q = s.diff({ ...idle, payOut: true, quickPull: true }, 0.3);
    expect(q.map((c) => c.type)).toEqual([ClientEvent.PLAYER_QUICK_PULL]);
    expect(s.diff({ ...idle, payOut: true, quickPull: true }, 0.31)).toHaveLength(0); // segurar a tecla não repete
  });

  it('a mira é limitada a 30 Hz e a mudança pendente não se perde', () => {
    const s = new InputSender();
    s.diff(idle, 0);
    let sent = 0;
    for (let i = 1; i <= 60; i++) {
      sent += s.diff({ ...idle, aim: { x: 10 + i, y: 0, z: 10 } }, i / 60).filter((c) => c.type === ClientEvent.PLAYER_STEERING).length;
    }
    expect(sent).toBeLessThanOrEqual(31);
    expect(sent).toBeGreaterThanOrEqual(25);
    // parando o mouse, o último valor ainda chega
    const tail = s.diff({ ...idle, aim: { x: 75, y: 0, z: 10 } }, 1.2);
    expect(tail.length + sent).toBeGreaterThan(sent);
  });

  it('nunca inclui posição física nos comandos', () => {
    const s = new InputSender();
    const cmds = [...s.diff({ ...idle, aim: { x: 1, y: 2, z: 3 }, reelIn: true }, 0), ...s.diff({ ...idle, aim: { x: 5, y: 2, z: 3 }, left: true }, 1.5)];
    for (const c of cmds) expect(JSON.stringify(c.payload)).not.toMatch(/position|velocity|kite/);
  });
});
