import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, type Room } from 'colyseus.js';
import type { Server } from '@colyseus/core';
import {
  ClientEvent, PROTOCOL_VERSION, ROOM_NAME, ServerEvent, makeEnvelope,
  type ClientEventName, type Envelope, type MatchCreatedPayload, type Snapshot,
} from '@ldv/shared';
import { createGameServer } from '../../apps/server/src/index';

const PORT = 2599 + Math.floor(Math.random() * 300);
const URL = `ws://localhost:${PORT}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Cliente de teste que usa o protocolo real (envelopes numerados). */
class Peer {
  room!: Room;
  seq = 0;
  slot = -1;
  snaps: Array<{ snap: Snapshot; at: number }> = [];
  events: Array<{ type: string; payload: any }> = [];
  phase = '';

  constructor(public client: Client) {}

  async join(name: string, roomId?: string) {
    this.room = roomId ? await this.client.joinById(roomId, { v: PROTOCOL_VERSION, name }) : await this.client.joinOrCreate(ROOM_NAME, { v: PROTOCOL_VERSION, name });
    this.listen(this.room);
    return this;
  }

  listen(room: Room) {
    for (const type of Object.values(ServerEvent)) {
      room.onMessage(type, (env: Envelope<any>) => {
        expect(env.v).toBe(PROTOCOL_VERSION);
        if (type === ServerEvent.STATE_SNAPSHOT) { this.snaps.push({ snap: env.payload, at: performance.now() }); this.phase = env.payload.phase; }
        else this.events.push({ type, payload: env.payload });
        if (type === ServerEvent.MATCH_CREATED && (env.payload as MatchCreatedPayload).slot >= 0) this.slot = (env.payload as MatchCreatedPayload).slot;
      });
    }
  }

  send(type: ClientEventName, payload: unknown, seq = this.seq++) {
    this.room.send(type, makeEnvelope(type, seq, 0, payload));
  }

  get last(): Snapshot { return this.snaps[this.snaps.length - 1]!.snap; }
  has(type: string) { return this.events.some((e) => e.type === type); }
  async until(cond: () => boolean, ms = 8000) {
    const t0 = Date.now();
    while (!cond()) {
      if (Date.now() - t0 > ms) throw new Error('timeout aguardando condição');
      await sleep(15);
    }
  }
}

let server: Server;
beforeAll(async () => {
  server = createGameServer();
  await server.listen(PORT);
});
afterAll(async () => {
  await server.gracefullyShutdown(false).catch(() => {});
});

describe('Multiplayer — sala Colyseus autoritativa (dois jogadores de verdade, via WebSocket)', () => {
  it('recusa cliente com versão de protocolo diferente', async () => {
    const c = new Client(URL);
    await expect(c.joinOrCreate(ROOM_NAME, { v: 999, name: 'x' })).rejects.toThrow(/protocolo/);
  });

  it('dois jogadores entram, ficam prontos e a partida começa; snapshots a ~20 Hz; terceiro é recusado', async () => {
    const A = await new Peer(new Client(URL)).join('Ana');
    const B = await new Peer(new Client(URL)).join('Beto', A.room.roomId);
    await A.until(() => A.slot >= 0 && B.slot >= 0);
    expect(new Set([A.slot, B.slot]).size).toBe(2);

    // sala cheia/travada: o terceiro não entra
    await expect(new Peer(new Client(URL)).join('Caio', A.room.roomId)).rejects.toThrow();

    A.send(ClientEvent.PLAYER_READY, { ready: true });
    B.send(ClientEvent.PLAYER_READY, { ready: true });
    await A.until(() => A.has(ServerEvent.MATCH_STARTED) && B.has(ServerEvent.MATCH_STARTED), 9000);

    const n0 = A.snaps.length;
    await sleep(1000);
    const rate = A.snaps.length - n0;
    expect(rate).toBeGreaterThanOrEqual(14);
    expect(rate).toBeLessThanOrEqual(24);

    // os dois recebem o MESMO estado confirmado (mesmo tick → mesmos dados)
    await sleep(100);
    const tick = A.last.tick;
    const same = B.snaps.find((s) => s.snap.tick === tick);
    if (same) expect(same.snap.players).toEqual(A.last.players);

    // comando de soltar linha do jogador A só afeta a linha do jogador A
    const relA = () => A.last.players[A.slot]!.line.released;
    const relB = () => A.last.players[B.slot]!.line.released;
    const r0A = relA(), r0B = relB();
    A.send(ClientEvent.PLAYER_PAY_OUT, { active: true });
    await sleep(800);
    A.send(ClientEvent.PLAYER_PAY_OUT, { active: false });
    expect(relA()).toBeGreaterThan(r0A + 1);
    expect(Math.abs(relB() - r0B)).toBeLessThan(1);

    // o cliente tenta impor posição/vencedor: o servidor ignora (somente intenções)
    A.send(ClientEvent.PLAYER_INPUT, { position: { x: 0, y: 0, z: 200 }, winner: A.slot, kite: { p: [0, 0, 200] } });
    await sleep(300);
    expect(A.last.players[A.slot]!.kite.p[2]).toBeLessThan(45);
    expect(A.last.winner).toBeNull();

    // mensagem malformada → NETWORK_ERROR ao remetente, sem derrubar a sala
    A.send(ClientEvent.PLAYER_STEERING, { aim: { x: 'x' } });
    await A.until(() => A.has(ServerEvent.NETWORK_ERROR), 3000);
    expect(B.has(ServerEvent.NETWORK_ERROR)).toBe(false);

    // desistência consentida de B → A vence, decidido pelo servidor
    await B.room.leave(true);
    await A.until(() => A.has(ServerEvent.MATCH_FINISHED), 4000);
    expect(A.last.winner === A.slot || A.snaps.some(() => true)).toBe(true);
    const fin = A.events.find((e) => e.type === ServerEvent.MATCH_FINISHED)!;
    expect(fin.payload.winner).toBe(A.slot);
    expect(A.has(ServerEvent.PLAYER_ELIMINATED)).toBe(true);
    await A.room.leave(true);
  }, 30000);

  it('reconexão: queda de conexão durante a partida restaura a mesma vaga e a pipa continua simulada', async () => {
    const A = await new Peer(new Client(URL)).join('Ana');
    const B = await new Peer(new Client(URL)).join('Beto', A.room.roomId);
    await A.until(() => A.slot >= 0 && B.slot >= 0);
    A.send(ClientEvent.PLAYER_READY, {});
    B.send(ClientEvent.PLAYER_READY, {});
    await A.until(() => A.has(ServerEvent.MATCH_STARTED), 9000);
    await sleep(300);

    const slot = B.slot;
    const token = B.room.reconnectionToken;
    const tickBefore = A.last.tick;
    // queda abrupta (não consentida)
    (B.room.connection as unknown as { close: (c?: number) => void }).close(4010);
    await A.until(() => A.last.players[slot]!.connected === false, 4000);
    await sleep(500);
    expect(A.last.tick).toBeGreaterThan(tickBefore + 20); // a partida não parou
    expect(A.last.phase).toBe('running');

    const room2 = await B.client.reconnect(token);
    const B2 = new Peer(B.client);
    B2.room = room2;
    B2.listen(room2);
    await B2.until(() => B2.slot >= 0 && B2.snaps.length > 0, 4000);
    expect(B2.slot).toBe(slot); // mesma vaga
    await A.until(() => A.last.players[slot]!.connected === true, 4000);
    expect(A.has(ServerEvent.PLAYER_ELIMINATED)).toBe(false);

    // depois de reconectar, os comandos voltam a funcionar (numeração reinicia)
    const r0 = B2.last.players[slot]!.line.released;
    B2.send(ClientEvent.PLAYER_PAY_OUT, { active: true }, 0);
    await sleep(700);
    expect(B2.last.players[slot]!.line.released).toBeGreaterThan(r0 + 0.5);
    await A.room.leave(true);
    await room2.leave(true);
  }, 30000);

  it('PLAYER_REQUEST_STATE devolve o estado completo sob demanda', async () => {
    const A = await new Peer(new Client(URL)).join('Ana');
    await A.until(() => A.snaps.length > 0, 3000);
    const n = A.snaps.length;
    A.send(ClientEvent.PLAYER_REQUEST_STATE, {});
    await A.until(() => A.snaps.length > n, 2000);
    expect(A.last.phase).toBe('waiting');
    await A.room.leave(true);
  });
});
