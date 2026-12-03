/** Frequências iniciais (seção 12 do agents.md). */
export const PHYSICS_HZ = 60;
export const PHYSICS_DT = 1 / PHYSICS_HZ;
export const SNAPSHOT_HZ = 20;
export const PROTOCOL_VERSION = 1;
export const DEFAULT_SERVER_PORT = 2567;
export const ROOM_NAME = 'kite_match';

/** Rede (Etapa 6). */
export const SNAPSHOT_EVERY_TICKS = PHYSICS_HZ / SNAPSHOT_HZ; // 3 ciclos físicos por snapshot
export const INTERPOLATION_DELAY_S = 0.1; // atraso de exibição dos jogadores remotos (2 snapshots)
export const RECONNECT_WINDOW_S = 20;
export const COUNTDOWN_S = 3;
export const MAX_PLAYERS_PROTOTYPE = 2;
/** Proteção de frequência (token bucket) por jogador. */
export const INPUT_RATE_LIMIT = { perSecond: 60, burst: 40, maxViolations: 120 } as const;
/** Limites de validação da mira: nunca aceitar pontos fora da caixa do mundo. */
export const AIM_BOUNDS = { x: [-10, 70], y: [-30, 30], z: [0, 45] } as const;
/** Código de fechamento usado pelo servidor ao expulsar quem excede o limite de mensagens (não colide com os do Colyseus: 4000/4010). */
export const CLOSE_CODE_FLOOD = 4403;
