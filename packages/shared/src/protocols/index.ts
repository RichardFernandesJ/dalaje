export const ClientEvent = {
  PLAYER_JOIN: 'PLAYER_JOIN',
  PLAYER_LEAVE: 'PLAYER_LEAVE',
  PLAYER_READY: 'PLAYER_READY',
  PLAYER_INPUT: 'PLAYER_INPUT',
  PLAYER_REEL_IN: 'PLAYER_REEL_IN',
  PLAYER_PAY_OUT: 'PLAYER_PAY_OUT',
  PLAYER_STEERING: 'PLAYER_STEERING',
  PLAYER_QUICK_PULL: 'PLAYER_QUICK_PULL',
  PLAYER_REQUEST_STATE: 'PLAYER_REQUEST_STATE',
} as const;

export const ServerEvent = {
  MATCH_CREATED: 'MATCH_CREATED',
  MATCH_STARTED: 'MATCH_STARTED',
  STATE_SNAPSHOT: 'STATE_SNAPSHOT',
  WIND_UPDATED: 'WIND_UPDATED',
  LINE_CONTACT: 'LINE_CONTACT',
  LINE_DAMAGED: 'LINE_DAMAGED',
  LINE_BROKEN: 'LINE_BROKEN',
  KITE_LOST: 'KITE_LOST',
  PLAYER_ELIMINATED: 'PLAYER_ELIMINATED',
  SCORE_UPDATED: 'SCORE_UPDATED',
  MATCH_FINISHED: 'MATCH_FINISHED',
  NETWORK_ERROR: 'NETWORK_ERROR',
} as const;

export type ClientEventName = (typeof ClientEvent)[keyof typeof ClientEvent];
export type ServerEventName = (typeof ServerEvent)[keyof typeof ServerEvent];

/** Envelope comum: versão de protocolo, id, sequência e tick. */
export interface Envelope<T = unknown> {
  v: number;
  id: string;
  seq: number;
  tick: number;
  type: ClientEventName | ServerEventName;
  payload: T;
}
