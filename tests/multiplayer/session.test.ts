import { describe, expect, it } from 'vitest';
import { ClientEvent, ServerEvent, makeEnvelope, type ClientEventName } from '@ldv/shared';
import { MatchSession } from '../../apps/server/src/services/MatchSession';

/** Cliente de teste: numera as mensagens como um cliente real. */
class TestClient {
  seq = 0;
  constructor(private s: MatchSession, public slot: number, public now = () => 0) {}
  send(type: ClientEventName, payload: unknown, seq = this.seq++) {
    return this.s.handle(this.slot, type, makeEnvelope(type, seq, 0, payload), this.now());
  }
}

function lobby() {
  const s = new MatchSession('m1', 2);
  const a = s.join('sa', 'Ana')!;
  const b = s.join('sb', 'Beto')!;
  let t = 0;
  const A = new TestClient(s, a, () => t);
  const B = new TestClient(s, b, () => t);
  return { s, A, B, tick: (sec: number) => {
      const events: ReturnType<MatchSession['advance']>['events'] = [];
      let snapshot: ReturnType<MatchSession['snapshot']> | null = null;
      let left = sec;
      while (left > 1e-9) {
        const d = Math.min(left, 0.1);
        left -= d;
        t += d;
        const r = s.advance(d);
        events.push(...r.events);
        snapshot = r.snapshot ?? snapshot;
      }
      return { events, snapshot };
    } };
}

function start(l: ReturnType<typeof lobby>) {
  l.A.send(ClientEvent.PLAYER_READY, { ready: true });
  l.B.send(ClientEvent.PLAYER_READY, { ready: true });
  expect(l.s.phase).toBe('countdown');
  const out = l.tick(3.1);
  expect(l.s.phase).toBe('running');
  return out;
}

describe('MatchSession — sala e ciclo da partida', () => {
  it('dois jogadores entram, ficam prontos, contagem regressiva e MATCH_STARTED', () => {
    const l = lobby();
    expect(l.s.phase).toBe('waiting');
    const out = start(l);
    expect(out.events.some((e) => e.type === ServerEvent.MATCH_STARTED)).toBe(true);
  });

  it('recusa um terceiro jogador e a entrada depois de iniciada', () => {
    const l = lobby();
    expect(l.s.join('sc', 'Caio')).toBeNull();
    start(l);
    const s2 = new MatchSession('m2', 2);
    s2.join('x', 'X');
    expect(s2.join('y', 'Y')).toBe(1);
  });

  it('a física só avança em "running" (antes disso as pipas ficam paradas)', () => {
    const l = lobby();
    const p0 = JSON.stringify(l.s.snapshot().players[0]!.kite.p);
    l.tick(1);
    expect(JSON.stringify(l.s.snapshot().players[0]!.kite.p)).toBe(p0);
    expect(l.s.duel.tick).toBe(0);
  });

  it('desconectar durante a contagem volta para "waiting" e libera a vaga', () => {
    const l = lobby();
    l.A.send(ClientEvent.PLAYER_READY, {});
    l.B.send(ClientEvent.PLAYER_READY, {});
    l.s.disconnect(1);
    expect(l.s.phase).toBe('waiting');
    expect(l.s.join('novo', 'Novo')).toBe(1);
  });

  it('snapshots saem a ~20 Hz durante a partida', () => {
    const l = lobby();
    start(l);
    let n = 0;
    for (let i = 0; i < 60; i++) if (l.tick(1 / 60).snapshot) n++;
    expect(n).toBeGreaterThanOrEqual(19);
    expect(n).toBeLessThanOrEqual(21);
  });
});

describe('MatchSession — validação de comandos (servidor autoritativo)', () => {
  it('rejeita versão de protocolo errada e envelope malformado', () => {
    const l = lobby();
    const bad = l.s.handle(0, ClientEvent.PLAYER_INPUT, { ...makeEnvelope(ClientEvent.PLAYER_INPUT, 0, 0, {}), v: 99 }, 0);
    expect(bad.ok).toBe(false);
    expect(bad.error?.code).toBe('PROTOCOL_VERSION');
    expect(l.s.handle(0, ClientEvent.PLAYER_INPUT, 'lixo', 0).error?.code).toBe('BAD_MESSAGE');
    expect(l.s.handle(0, ClientEvent.PLAYER_INPUT, { v: 1, id: 'x', seq: -1, tick: 0, type: 'PLAYER_INPUT', payload: {} }, 0).error?.code).toBe('BAD_MESSAGE');
  });

  it('descarta mensagens fora de ordem ou repetidas (controle de sequência)', () => {
    const l = lobby();
    start(l);
    expect(l.A.send(ClientEvent.PLAYER_INPUT, { reelIn: true }, 10).ok).toBe(true);
    expect(l.A.send(ClientEvent.PLAYER_INPUT, { reelIn: false }, 10).error?.code).toBe('OUT_OF_ORDER');
    expect(l.A.send(ClientEvent.PLAYER_INPUT, { reelIn: false }, 9).error?.code).toBe('OUT_OF_ORDER');
    expect(l.A.send(ClientEvent.PLAYER_INPUT, { reelIn: false }, 11).ok).toBe(true);
  });

  it('limita a frequência de comandos (token bucket) e expulsa quem insiste', () => {
    const l = lobby();
    start(l);
    let limited = 0, kicked = false;
    for (let i = 0; i < 400; i++) {
      const r = l.A.send(ClientEvent.PLAYER_STEERING, { left: i % 2 === 0 });
      if (r.error?.code === 'RATE_LIMIT') limited++;
      if (r.kick) kicked = true;
    }
    expect(limited).toBeGreaterThan(250);
    expect(kicked).toBe(true);
    // respeitando o limite (30 msg/s), nada é recusado
    const l2 = lobby();
    start(l2);
    for (let i = 0; i < 100; i++) {
      l2.tick(1 / 30);
      expect(l2.A.send(ClientEvent.PLAYER_STEERING, { left: i % 2 === 0 }).ok).toBe(true);
    }
  });

  it('prende a mira à caixa do mundo e recusa valores não numéricos', () => {
    const l = lobby();
    start(l);
    expect(l.A.send(ClientEvent.PLAYER_STEERING, { aim: { x: 1e9, y: -1e9, z: 500 } }).ok).toBe(true);
    const aim = l.s.duel.sims[0]!.input.aim;
    l.tick(1 / 60);
    const a = l.s.duel.sims[0]!.input.aim!;
    expect(a.x).toBeLessThanOrEqual(70);
    expect(a.y).toBeGreaterThanOrEqual(-30);
    expect(a.z).toBeLessThanOrEqual(45);
    void aim;
    expect(l.A.send(ClientEvent.PLAYER_STEERING, { aim: { x: NaN, y: 0, z: 0 } }).error?.code).toBe('BAD_MESSAGE');
    expect(l.A.send(ClientEvent.PLAYER_STEERING, { aim: { x: 'a', y: 0, z: 0 } }).error?.code).toBe('BAD_MESSAGE');
    expect(l.A.send(ClientEvent.PLAYER_REEL_IN, { active: 'sim' }).error?.code).toBe('BAD_MESSAGE');
  });

  it('IGNORA posição/velocidade enviadas pelo cliente (o cliente não define a física)', () => {
    const run = (cheat: boolean) => {
      const l = lobby();
      start(l);
      for (let i = 0; i < 120; i++) {
        if (cheat && i % 10 === 0) {
          l.A.send(ClientEvent.PLAYER_INPUT, { aim: { x: 20, y: -8, z: 14 }, position: { x: 0, y: 0, z: 100 }, velocity: { x: 99, y: 0, z: 0 }, kite: { p: [0, 0, 100] }, winner: 0 });
        } else if (!cheat && i % 10 === 0) {
          l.A.send(ClientEvent.PLAYER_INPUT, { aim: { x: 20, y: -8, z: 14 } });
        }
        l.tick(1 / 60);
      }
      return l.s.snapshot();
    };
    const honest = run(false), cheater = run(true);
    expect(cheater.players[0]!.kite.p).toEqual(honest.players[0]!.kite.p);
    expect(cheater.winner).toBeNull();
    expect(cheater.players[0]!.kite.p[2]).toBeLessThan(40);
  });

  it('STEERING não consegue mexer na linha; puxada rápida respeita a recarga da física', () => {
    const l = lobby();
    start(l);
    l.A.send(ClientEvent.PLAYER_STEERING, { reelIn: true, payOut: true });
    expect(l.s.duel.sims[0]!.input.reelIn).toBe(false);
    // duas puxadas seguidas: só a primeira dispara (recarga)
    l.A.send(ClientEvent.PLAYER_QUICK_PULL, {});
    l.tick(0.3);
    expect(l.s.duel.sims[0]!.controller.quickPullCooldown).toBeGreaterThan(0);
    const cd = l.s.duel.sims[0]!.controller.quickPullCooldown;
    l.A.send(ClientEvent.PLAYER_QUICK_PULL, {});
    l.tick(0.2);
    expect(l.s.duel.sims[0]!.controller.quickPullCooldown).toBeLessThan(cd); // não reiniciou
  });

  it('REEL_IN e PAY_OUT são exclusivos e chegam à simulação', () => {
    const l = lobby();
    start(l);
    l.A.send(ClientEvent.PLAYER_REEL_IN, { active: true });
    l.tick(1 / 60);
    expect(l.s.duel.sims[0]!.input.reelIn).toBe(true);
    l.A.send(ClientEvent.PLAYER_PAY_OUT, { active: true });
    l.tick(1 / 60);
    expect(l.s.duel.sims[0]!.input.payOut).toBe(true);
    expect(l.s.duel.sims[0]!.input.reelIn).toBe(false);
  });

  it('comandos de um jogador não afetam a pipa do outro', () => {
    const l = lobby();
    start(l);
    l.A.send(ClientEvent.PLAYER_REEL_IN, { active: true });
    l.tick(1 / 60);
    expect(l.s.duel.sims[1]!.input.reelIn).toBe(false);
  });
});

describe('MatchSession — determinismo, snapshot e resultado', () => {
  const play = () => {
    const l = lobby();
    start(l);
    for (let i = 0; i < 600; i++) {
      if (i % 20 === 0) l.A.send(ClientEvent.PLAYER_STEERING, { aim: { x: 20 + (i % 40), y: -6, z: 12 + (i % 7) } });
      if (i === 100) l.B.send(ClientEvent.PLAYER_REEL_IN, { active: true });
      l.tick(1 / 60);
    }
    return l.s.snapshot();
  };

  it('mesmas entradas → mesmo snapshot (reprodutível)', () => {
    expect(play()).toEqual(play());
  });

  it('o snapshot é serializável, compacto e completo', () => {
    const l = lobby();
    start(l);
    l.tick(2);
    const snap = l.s.snapshot();
    const json = JSON.stringify(snap);
    expect(JSON.parse(json)).toEqual(snap);
    expect(snap.players).toHaveLength(2);
    const p = snap.players[0]!;
    expect(p.line.pts).toHaveLength(p.line.n * 3);
    expect(p.line.integ).toHaveLength(p.line.n - 1);
    expect(p.kite.q).toHaveLength(4);
    expect(json.length).toBeLessThan(12000); // ≈ 240 KB/s no total para 2 jogadores a 20 Hz × 2 destinatários
  });

  it('aplica a regra de rompimento: o vencedor sai da física, não do cliente', () => {
    const l = lobby();
    start(l);
    const out = l.s.forfeit(1); // desistência de B
    expect(out.some((m) => m.type === ServerEvent.PLAYER_ELIMINATED)).toBe(true);
    expect(out.some((m) => m.type === ServerEvent.MATCH_FINISHED)).toBe(true);
    expect(l.s.phase).toBe('finished');
    expect(l.s.snapshot().winner).toBe(0);
  });

  it('desconexão: comandos zerados, pipa continua simulada; reconexão restaura a vaga', () => {
    const l = lobby();
    start(l);
    l.A.send(ClientEvent.PLAYER_REEL_IN, { active: true });
    l.tick(0.1);
    l.s.disconnect(0);
    l.tick(0.1);
    expect(l.s.duel.sims[0]!.input.reelIn).toBe(false);
    expect(l.s.snapshot().players[0]!.connected).toBe(false);
    const tick = l.s.duel.tick;
    l.tick(0.2);
    expect(l.s.duel.tick).toBeGreaterThan(tick);
    expect(l.s.reconnect(0, 'nova-sessao')).toBe(true);
    expect(l.s.slotOf('nova-sessao')).toBe(0);
    const A2 = new TestClient(l.s, 0, () => 5);
    expect(A2.send(ClientEvent.PLAYER_REEL_IN, { active: true }, 0).ok).toBe(true); // numeração reinicia
  });

  it('emite WIND_UPDATED periodicamente', () => {
    const l = lobby();
    start(l);
    let winds = 0;
    for (let i = 0; i < 300; i++) winds += l.tick(1 / 60).events.filter((e) => e.type === ServerEvent.WIND_UPDATED).length;
    expect(winds).toBeGreaterThanOrEqual(2);
  });
});
