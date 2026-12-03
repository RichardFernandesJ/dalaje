import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { DEFAULT_SERVER_PORT, ROOM_NAME } from '@ldv/shared';
import { KiteMatchRoom } from './rooms/KiteMatchRoom';

export function createGameServer(): Server {
  const server = new Server({ transport: new WebSocketTransport() });
  server.define(ROOM_NAME, KiteMatchRoom);
  return server;
}

/** Só inicia quando executado diretamente (`npm run dev:server`); os testes importam `createGameServer`. */
if (process.argv[1] && /index\.[tj]s$/.test(process.argv[1].split('\\').join('/'))) {
  const port = Number(process.env.PORT ?? DEFAULT_SERVER_PORT);
  createGameServer().listen(port).then(() => console.log(`[server] Linha de Vento em ws://localhost:${port}`));
}
