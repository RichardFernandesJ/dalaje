import { Room, ServerError, type Client } from '@colyseus/core';
import {
  CLOSE_CODE_FLOOD, ClientEvent, PHYSICS_DT, PROTOCOL_VERSION, RECONNECT_WINDOW_S, ServerEvent, makeEnvelope,
  type JoinOptions, type MatchCreatedPayload, type NetworkErrorPayload, type ServerEventName,
} from '@ldv/shared';
import { MatchSession, type OutMessage } from '../services/MatchSession';

/**
 * Sala autoritativa: o transporte (Colyseus/WebSocket) é só a casca da `MatchSession`.
 * Recebe comandos (intenções), valida, simula a 60 Hz e publica snapshots a 20 Hz.
 */
export class KiteMatchRoom extends Room {
  maxClients = 2;
  autoDispose = true;
  private session!: MatchSession;
  private seq = 0;
  private bySession = new Map<string, number>();
  private bytesSent = 0;
  private startedAt = Date.now();

  onCreate() {
    this.session = new MatchSession(this.roomId, this.maxClients);
    this.setSimulationInterval((deltaMs) => this.update(deltaMs / 1000), PHYSICS_DT * 1000);
    for (const type of Object.values(ClientEvent)) {
      this.onMessage(type, (client, msg) => this.dispatch(client, type, msg));
    }
    this.onMessage('*', (client, type) => this.sendError(client, { code: 'BAD_MESSAGE', message: `tipo desconhecido: ${String(type)}` }));
  }

  /** Recusa clientes com versão de protocolo diferente antes de ocupar uma vaga. */
  onAuth(_client: Client, options: JoinOptions) {
    if (!options || options.v !== PROTOCOL_VERSION) throw new ServerError(4000, `protocolo incompatível (servidor v${PROTOCOL_VERSION})`);
    return true;
  }

  onJoin(client: Client, options: JoinOptions) {
    const slot = this.session.join(client.sessionId, String(options.name ?? ''));
    if (slot === null) throw new ServerError(4001, 'sala cheia ou partida em andamento');
    this.bySession.set(client.sessionId, slot);
    if (this.session.playerCount === this.maxClients) this.lock();
    this.sendState(client, slot);
    this.broadcastMessage(ServerEvent.MATCH_CREATED, this.created(-1)); // todos atualizam nomes/estado (slot -1 = não é endereçado)
  }

  async onLeave(client: Client, consented?: boolean) {
    const slot = this.bySession.get(client.sessionId);
    this.bySession.delete(client.sessionId);
    if (slot === undefined) return;
    const running = this.session.phase === 'running';
    this.session.disconnect(slot);
    if (!running) return;
    if (consented) return this.publish(this.session.forfeit(slot));
    try {
      const back = await this.allowReconnection(client, RECONNECT_WINDOW_S);
      this.session.reconnect(slot, back.sessionId);
      this.bySession.set(back.sessionId, slot);
      this.sendState(back, slot);
    } catch {
      this.publish(this.session.forfeit(slot));
    }
  }

  private update(dt: number) {
    const { events, snapshot } = this.session.advance(dt);
    this.publish(events);
    if (snapshot) this.broadcastMessage(ServerEvent.STATE_SNAPSHOT, snapshot);
  }

  private created(slot: number): MatchCreatedPayload {
    return {
      matchId: this.roomId, slot, windSeed: this.session.duel.config.wind.seed, stepHz: this.session.duel.config.stepHz,
      names: this.session.names, phase: this.session.phase,
    };
  }

  private sendState(client: Client, slot: number) {
    this.sendTo(client, ServerEvent.MATCH_CREATED, this.created(slot));
    this.sendTo(client, ServerEvent.STATE_SNAPSHOT, this.session.snapshot());
  }

  private dispatch(client: Client, type: string, msg: unknown) {
    const slot = this.bySession.get(client.sessionId);
    if (slot === undefined) return;
    const res = this.session.handle(slot, type, msg, performance.now() / 1000);
    if (res.error && res.error.code !== 'OUT_OF_ORDER') this.sendError(client, res.error);
    if (res.kick) return client.leave(CLOSE_CODE_FLOOD, 'excesso de mensagens');
    if (res.requestState) this.sendState(client, slot);
    if (res.leave) client.leave(1000);
    if (type === ClientEvent.PLAYER_READY && res.ok) this.broadcastMessage(ServerEvent.MATCH_CREATED, this.created(-1));
  }

  private publish(out: OutMessage[]) {
    for (const m of out) this.broadcastMessage(m.type, m.payload);
  }

  private sendError(client: Client, payload: NetworkErrorPayload) {
    this.sendTo(client, ServerEvent.NETWORK_ERROR, payload);
  }

  private sendTo(client: Client, type: ServerEventName, payload: unknown) {
    client.send(type, makeEnvelope(type, this.seq++, this.session.duel.tick, payload));
  }

  private broadcastMessage(type: ServerEventName, payload: unknown) {
    const env = makeEnvelope(type, this.seq++, this.session.duel.tick, payload);
    this.broadcast(type, env);
    if (type === ServerEvent.STATE_SNAPSHOT) this.bytesSent += JSON.stringify(env).length * this.clients.length;
  }

  /** Telemetria simples para o teste de escala (Etapa 7). */
  get stats() {
    return { seconds: (Date.now() - this.startedAt) / 1000, snapshotBytes: this.bytesSent, tick: this.session.duel.tick };
  }
}
