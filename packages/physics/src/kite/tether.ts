import type { Vec3 } from '@ldv/shared';
import type { TetherConfig } from '../config/index';
import { clamp, dot, length, scale, sub, vec3 } from '../math/index';

/**
 * Linha PROVISÓRIA da Etapa 2: uma única mola-amortecedor unilateral (só puxa quando esticada).
 * Existe apenas para dar à pipa um ponto de ancoragem testável; NÃO é a linha física do jogo.
 * Será substituída pelo StringPhysics (XPBD) na Etapa 3 através da mesma interface: LineForceSource.
 */
export interface LineForceSource {
  /** Força da linha sobre a pipa. */
  forceOnKite(kitePos: Vec3, kiteVel: Vec3): Vec3;
  /** Recolhe (+) ou solta (−) linha. */
  reel(rate: number, dt: number): void;
  readonly releasedLength: number;
  readonly tension: number;
}

export class SimpleTether implements LineForceSource {
  releasedLength: number;
  tension = 0;
  broken = false;

  constructor(public anchor: Vec3, private cfg: TetherConfig) {
    this.releasedLength = cfg.initialLength;
  }

  reel(rate: number, dt: number): void {
    this.releasedLength = clamp(this.releasedLength - rate * this.cfg.reelSpeed * dt, this.cfg.minLength, this.cfg.maxLength);
  }

  /** Recolhimento direto em m/s (puxada rápida). */
  reelBy(metersPerSecond: number, dt: number): void {
    this.releasedLength = clamp(this.releasedLength - metersPerSecond * dt, this.cfg.minLength, this.cfg.maxLength);
  }

  forceOnKite(kitePos: Vec3, kiteVel: Vec3): Vec3 {
    if (this.broken) {
      this.tension = 0;
      return vec3();
    }
    const d = sub(this.anchor, kitePos); // aponta da pipa ao carretel
    const dist = length(d);
    const stretch = dist - this.releasedLength;
    if (stretch <= 0 || dist < 1e-9) {
      this.tension = 0;
      return vec3();
    }
    const dir = scale(d, 1 / dist);
    const closing = -dot(kiteVel, dir); // >0 quando a pipa se afasta do carretel
    const t = Math.max(0, this.cfg.stiffness * stretch + this.cfg.damping * closing);
    this.tension = t;
    return scale(dir, t);
  }
}
