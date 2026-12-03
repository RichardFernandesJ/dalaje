import { Client, type Room } from 'colyseus.js';
import {
  CLOSE_CODE_FLOOD, ClientEvent, PROTOCOL_VERSION, RECONNECT_WINDOW_S, ROOM_NAME, ServerEvent, makeEnvelope,
  type ClientEventName, type Envelope, type InputState, type MatchCreatedPayload, type MatchPhase, type NetworkErrorPayload,
  type Snapshot,
} from '@ldv/shared';
import { InputSender } from './InputSender';
import { SnapshotBuffer } from './interpolation';

export type NetStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'closed' | 'error';

export type ServerMessageHandler = (type: string, payload: unknown, env: Envelope<unknown>) => void;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Cliente de rede: entra na sala autoritativa, envia intenções e recebe snapshots.
 * Não simula nada: o estado exibido vem do servidor (interpolado no `SnapshotBuffer`).
 */
export class NetClient {
  status: NetStatus = 'idle';
  error = '';
  slot = -1;
  matchId = '';
  windSeed = 1;
  names: string[] = [];
  phase: MatchPhase = 'waiting';
  readonly buffer = new SnapshotBuffer();
  readonly sender = new InputSender();
  /** Notificações de eventos de jogo (LINE_BROKEN, MATCH_FINISHED, ...). */
  onGameEvent: ServerMessageHandler = () => {};
  private client: Client;
  private room: Room | null = null;
  private seq = 0;
  private tick = 0;
  private reconnectToken = '';

  constructor(url: string) {
    this.client = new Client(url);
  }

  async connect(name: string): Promise<void> {
    this.status = 'connecting';
    try {
      const room = await this.client.joinOrCreate(ROOM_NAME, { v: PROTOCOL_VERSION, name });
      this.attach(room);
      this.status = 'connected';
      this.send(ClientEvent.PLAYER_READY, { ready: true });
    } catch (e) {
      this.status = 'error';
      this.error = e instanceof Error ? e.message : String(e);
      throw e;
    }
  }

  leave(): void {
    if (this.room) this.send(ClientEvent.PLAYER_LEAVE, {});
    this.status = 'closed';
    void this.room?.leave(true);
    this.room = null;
  }

  private attach(room: Room) {
    this.room = room;
    this.seq = 0;
    this.reconnectToken = room.reconnectionToken;
    this.matchId = room.roomId;
    this.sender.reset();
    this.buffer.reset();
    for (const type of Object.values(ServerEvent)) {
      room.onMessage(type, (env: Envelope<unknown>) => this.receive(type, env));
    }
    room.onLeave((code) => {
      if (this.status === 'closed') return;
      if (code === 1000 || code === 4000 || code === CLOSE_CODE_FLOOD) { this.status = 'closed'; this.error = code === CLOSE_CODE_FLOOD ? 'expulso por excesso de mensagens' : ''; return; }
      void this.tryReconnect();
    });
    room.onError((code, msg) => { this.error = `${code}: ${msg ?? ''}`; });
  }

  /** Conexão perdida: tenta reentrar na mesma vaga durante a janela de reconexão do servidor. */
  private async tryReconnect() {
    this.status = 'reconnecting';
    const deadline = Date.now() + RECONNECT_WINDOW_S * 1000;
    while (Date.now() < deadline && this.status === 'reconnecting') {
      try {
        const room = await this.client.reconnect(this.reconnectToken);
        this.attach(room);
        this.status = 'connected';
        return;
      } catch {
        await wait(1000);
      }
    }
    if (this.status === 'reconnecting') { this.status = 'closed'; this.error = 'não foi possível reconectar'; }
  }

  private receive(type: string, env: Envelope<unknown>) {
    if (!env || env.v !== PROTOCOL_VERSION) return;
    this.tick = env.tick;
    switch (type) {
      case ServerEvent.STATE_SNAPSHOT: {
        const snap = env.payload as Snapshot;
        this.phase = snap.phase;
        this.buffer.push(snap, performance.now() / 1000);
        return;
      }
      case ServerEvent.MATCH_CREATED: {
        const m = env.payload as MatchCreatedPayload;
        if (m.slot >= 0) this.slot = m.slot; // -1 = atualização geral, não endereçada a este jogador
        this.names = m.names;
        this.windSeed = m.windSeed;
        this.phase = m.phase;
        return;
      }
      case ServerEvent.NETWORK_ERROR:
        console.warn('[net] erro do servidor', env.payload as NetworkErrorPayload);
        break;
    }
    this.onGameEvent(type, env.payload, env);
  }

  send(type: ClientEventName, payload: unknown): void {
    if (!this.room || this.status !== 'connected') return;
    this.room.send(type, makeEnvelope(type, this.seq++, this.tick, payload));
  }

  /** Chamar a cada quadro: envia só o que mudou. */
  pushInput(input: InputState, nowS: number): void {
    for (const c of this.sender.diff(input, nowS)) this.send(c.type, c.payload);
  }
}
