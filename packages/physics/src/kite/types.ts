import type { Vec3 } from '@ldv/shared';
import type { Quat } from '../math/index';

/** Estado de voo da pipa. */
export type FlightState = 'flying' | 'stalled' | 'grounded' | 'free';
// flying: voo normal conectado; stalled: α acima do limite de estol; grounded: no chão;
// free: linha rompida, voo livre (Etapa 4).

export interface KiteState {
  position: Vec3; // m, mundo: X horizontal, Y profundidade, Z altura
  velocity: Vec3; // m/s
  orientation: Quat; // eixo local Z = normal da superfície, eixo local Y = ponta (nariz)
  angularVelocity: Vec3; // rad/s, referencial do mundo
  flight: FlightState;
  /** Conexão com a linha: false depois do rompimento. */
  connected: boolean;
}

/** Comando de controle já limitado (saída do controlador). */
export interface KiteCommand {
  /** -1..1: variação do ângulo de ataque em torno do trim. */
  pitch: number;
  /** Direção horizontal desejada para a sustentação (módulo 0..1 = fração do banking máximo). */
  steer: Vec3;
}

/** Resultado da aerodinâmica, útil para telemetria, testes e efeitos visuais. */
export interface AeroResult {
  force: Vec3; // N, sustentação + arrasto
  lift: Vec3;
  drag: Vec3;
  dynamicPressure: number; // Pa
  relativeSpeed: number; // m/s
  angleOfAttack: number; // rad
  stalled: boolean;
}
