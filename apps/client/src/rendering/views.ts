import type { Vec3 } from '@ldv/shared';
import type { KiteSimulation, KiteState, StringLine } from '@ldv/physics';

/** O que o desenho precisa saber de uma linha — vem da simulação local ou de um snapshot do servidor. */
export interface RenderLine {
  particleCount: number;
  position(i: number, out?: Vec3): Vec3;
  cutIndex: number;
  integrity: ArrayLike<number>;
  smoothTension: ArrayLike<number>;
  releasedLength: number;
  totalLength: number;
  maxStrength: number;
}

export interface RenderKite {
  kite: KiteState;
  line: RenderLine;
  quickPullCooldown: number;
}

export interface RenderContact {
  point: Vec3;
  slideSpeed: number;
  normalForce: number;
}

export type WindAt = (p: Vec3, t: number) => Vec3;

/** Adaptador da simulação local (modo offline contra o bot). */
export function viewOfSim(sim: KiteSimulation): RenderKite {
  const line = sim.line as StringLine;
  return {
    kite: sim.kite,
    quickPullCooldown: sim.controller.quickPullCooldown,
    line: {
      get particleCount() { return line.particleCount; },
      position: (i, out) => line.position(i, out),
      get cutIndex() { return line.cutIndex; },
      get integrity() { return line.integrity; },
      get smoothTension() { return line.smoothTension; },
      get releasedLength() { return line.releasedLength; },
      get totalLength() { return line.totalLength; },
      get maxStrength() { return line.cfg.maxStrength; },
    },
  };
}
