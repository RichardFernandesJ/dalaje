import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { DEFAULT_SERVER_PORT, ROOM_NAME } from '@ldv/shared';
import { KiteMatchRoom } from './rooms/KiteMatchRoom';

const port = Number(process.env.PORT ?? DEFAULT_SERVER_PORT);
const server = new Server({ transport: new WebSocketTransport() });
server.define(ROOM_NAME, KiteMatchRoom);
server.listen(port).then(() => console.log(`[server] Linha de Vento em ws://localhost:${port}`));
