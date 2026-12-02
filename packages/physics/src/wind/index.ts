import type { Vec3 } from '@ldv/shared';
import type { WindConfig, WindZoneShelter, WindZoneUpdraft } from '../config/index';
import { noise4, smoothstep } from '../math/index';

const DEG = Math.PI / 180;

/** Distância de um ponto a uma caixa alinhada aos eixos (0 se estiver dentro). */
function distToBox(p: Vec3, min: Vec3, max: Vec3): number {
  const dx = Math.max(min.x - p.x, 0, p.x - max.x);
  const dy = Math.max(min.y - p.y, 0, p.y - max.y);
  const dz = Math.max(min.z - p.z, 0, p.z - max.z);
  return Math.hypot(dx, dy, dz);
}

/**
 * WindEngine: campo vetorial determinístico, função de (posição 3D, tempo).
 * O servidor é dono do tempo e do seed; todos os jogadores amostram o mesmo campo.
 *
 * v(p,t) = shelter(p) * [ S(p,t) * dir(t) + turbulência(p,t) ] + (updraft base + zonas) * ẑ
 *   S(p,t)  = base * (1 + gustAmp * g(t - (p·dir)/gustTravelSpeed))   // frente de rajada viajante
 *   dir(t)  = direção base + deriva senoidal lenta
 * Bordas de regiões usam smoothstep: nenhuma mudança brusca de direção.
 */
export class WindEngine {
  constructor(public config: WindConfig) {}

  direction(t: number): number {
    const c = this.config;
    return (c.directionDeg + c.directionDriftDeg * Math.sin((2 * Math.PI * t) / c.directionDriftPeriodS)) * DEG;
  }

  private gust(t: number): number {
    const T = this.config.gustPeriodS;
    return 0.6 * Math.sin((2 * Math.PI * t) / T) + 0.4 * Math.sin((2 * Math.PI * t) / (T * 0.37) + 1.3);
  }

  shelterFactor(p: Vec3): number {
    let f = 1;
    for (const s of this.config.shelters as WindZoneShelter[]) {
      const w = 1 - smoothstep(0, Math.max(s.falloff, 1e-6), distToBox(p, s.min, s.max));
      f *= 1 - w * (1 - s.factor);
    }
    return f;
  }

  updraftAt(p: Vec3): number {
    let u = this.config.baseUpdraft;
    for (const z of this.config.updrafts as WindZoneUpdraft[]) {
      const d = Math.hypot(p.x - z.x, p.y - z.y);
      const wr = 1 - smoothstep(z.radius, z.radius + Math.max(z.falloff, 1e-6), d);
      const wh = 1 - smoothstep(0.6 * z.maxHeight, z.maxHeight, p.z);
      u += z.strength * wr * wh;
    }
    return u;
  }

  /** Velocidade do ar (m/s) na posição 3D `p` no instante `t` (segundos de partida). */
  sample(p: Vec3, t: number): Vec3 {
    const c = this.config;
    const a = this.direction(t);
    const dx = Math.cos(a);
    const dy = Math.sin(a);

    const along = p.x * dx + p.y * dy;
    const speed = c.baseSpeed * (1 + c.gustAmplitude * this.gust(t - along / Math.max(c.gustTravelSpeed, 1e-6)));

    const k = 1 / Math.max(c.turbulenceScale, 1e-6);
    const tt = t / Math.max(c.turbulenceTimeScale, 1e-6);
    const amp = c.turbulenceIntensity * c.baseSpeed;
    const tx = amp * noise4(p.x * k, p.y * k, p.z * k, tt, c.seed);
    const ty = amp * noise4(p.x * k, p.y * k, p.z * k, tt, c.seed + 101);
    const tz = 0.5 * amp * noise4(p.x * k, p.y * k, p.z * k, tt, c.seed + 202);

    const shelter = this.shelterFactor(p);
    return {
      x: shelter * (speed * dx + tx),
      y: shelter * (speed * dy + ty),
      z: shelter * tz + this.updraftAt(p),
    };
  }
}

