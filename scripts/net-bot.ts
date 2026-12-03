/**
 * Bot de rede headless: entra na sala como um jogador real (protocolo completo) e se move por um padrão simples.
 * Serve para testar o multiplayer sem segundo navegador e, na Etapa 7, para o teste de escala.
 *   npx tsx scripts/net-bot.ts [url] [nome] [segundos]
 */
import { Client } from 'colyseus.js';
import { ClientEvent, PROTOCOL_VERSION, ROOM_NAME, ServerEvent, makeEnvelope, type ClientEventName, type Snapshot } from '@ldv/shared';

const url = process.argv[2] ?? 'ws://localhost:2567';
const name = process.argv[3] ?? 'Bot';
const seconds = Number(process.argv[4] ?? 60);

const room = await new Client(url).joinOrCreate(ROOM_NAME, { v: PROTOCOL_VERSION, name });
let seq = 0;
let slot = -1;
let last: Snapshot | null = null;
let snaps = 0;
const send = (type: ClientEventName, payload: unknown) => room.send(type, makeEnvelope(type, seq++, last?.tick ?? 0, payload));

room.onMessage(ServerEvent.MATCH_CREATED, (e) => { if (e.payload.slot >= 0) slot = e.payload.slot; });
room.onMessage(ServerEvent.STATE_SNAPSHOT, (e) => { last = e.payload; snaps++; });
room.onMessage(ServerEvent.WIND_UPDATED, () => {});
for (const t of [ServerEvent.MATCH_STARTED, ServerEvent.LINE_BROKEN, ServerEvent.MATCH_FINISHED, ServerEvent.NETWORK_ERROR]) {
  room.onMessage(t, (e) => console.log(`[${name}] ${t}`, JSON.stringify(e.payload)));
}
send(ClientEvent.PLAYER_READY, { ready: true });

const t0 = Date.now();
const timer = setInterval(() => {
  const t = (Date.now() - t0) / 1000;
  if (t > seconds) { clearInterval(timer); void room.leave(true); console.log(`[${name}] fim — ${snaps} snapshots (${(snaps / seconds).toFixed(1)}/s)`); process.exit(0); }
  const y = slot === 0 ? -8 : 8;
  send(ClientEvent.PLAYER_STEERING, { aim: { x: 22 + 10 * Math.sin(t * 0.5), y: y + 6 * Math.sin(t * 0.3), z: 14 + 4 * Math.sin(t * 0.7) }, left: false, right: false, fineAdjust: false });
}, 50);
