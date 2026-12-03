import type { Vec3 } from '@ldv/shared';
import { mergeConfig, type DeepPartial, type PhysicsConfig } from '@ldv/physics';
import { DuelSimulation } from './DuelSimulation';

/** Pontos de partida da primeira arena (carretéis e pipas). Compartilhado por cliente offline e servidor. */
export const FIRST_ARENA_SPAWNS: Array<{ anchor: Vec3; kiteStart: Vec3 }> = [
  { anchor: { x: 2, y: -8, z: 1.5 }, kiteStart: { x: 12, y: -8, z: 14 } },
  { anchor: { x: 2, y: 8, z: 1.5 }, kiteStart: { x: 12, y: 8, z: 14 } },
];

/** Cria o duelo da primeira arena para `players` jogadores (máx. = número de pontos de partida). */
export function createArenaDuel(players = 2, overrides: DeepPartial<PhysicsConfig> = {}): DuelSimulation {
  const spawns = FIRST_ARENA_SPAWNS.slice(0, players);
  return new DuelSimulation(spawns.map((s) => ({ anchor: s.anchor, kiteStart: s.kiteStart })), mergeConfig(overrides));
}
