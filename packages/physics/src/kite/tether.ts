import type { Vec3 } from '@ldv/shared';
import type { TetherConfig } from '../config/index';
import { clamp, dot, length, scale, sub, vec3 } from '../math/index';

/**
 * Linha PROVISÓRIA da Etapa 2: uma única mola-amortecedor unilateral (só puxa quando esticada).
 * Existe apenas para dar à pipa um ponto de ancoragem testável; NÃO é a linha física do jogo.
 * Desde a Etapa 3 o padrão é o StringLine (XPBD); esta classe fica como referência/teste (lineModel: 'simple').
 */
export interface LineForceSource {
  /** Avança a linha por h segundos e devolve a força dela sobre a pipa (N). */
  step(h: number, kitePos: Vec3, kiteVel: Vec3, wind: (p: Vec3) => Vec3): Vec3;
  /** Recolhe (+) ou solta (−) linha; `rate` em fração de reelSpeed (−1..1). */
  reel(rate: number, dt: number): void;
  /** Recolhimento direto em m/s (puxada rápida). */
  reelBy?(metersPerSecond: number, dt: number): void;
  /** Rompe a linha no segmento `i` (só o StringLine tem segmentos). */
  cutAt?(segment: number): void;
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

  step(_h: number, kitePos: Vec3, kiteVel: Vec3): Vec3 {
    return this.forceOnKite(kitePos, kiteVel);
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
