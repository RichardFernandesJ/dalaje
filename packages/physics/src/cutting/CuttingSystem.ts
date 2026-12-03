import type { LineContact } from '../collisions/LineCollisionEngine';
import type { CombatConfig } from '../config/index';
import type { StringLine } from '../string/StringLine';

export type CuttingEvent =
  | { type: 'LINE_DAMAGED'; lineId: number; segment: number; integrity: number }
  | { type: 'LINE_BROKEN'; lineId: number; segment: number; cause: 'wear' | 'overload'; tension: number };

const DAMAGE_STEPS = [0.75, 0.5, 0.25];

/**
 * CuttingSystem — desgaste progressivo e rompimento, nunca corte instantâneo.
 *
 *  FrictionPower = μ · N · v_t                       (W, atrito · força normal · velocidade de deslizamento)
 *  Wear          = k · FrictionPower · Δt · sin θ · (abrasividade do outro / resistência desta)
 *  Sobrecarga    : se T_filtrada > resistência máxima, dano += rate · (T/Tmax − 1) · Δt
 *  Integridade   = 1 − desgaste − sobrecarga ; a linha rompe no segmento em que chega a 0.
 * Contato sem deslizamento (v_t≈0) ou com linhas paralelas (θ≈0) quase não desgasta.
 */
export class CuttingSystem {
  private lastLevel = new Map<string, number>();

  constructor(public cfg: CombatConfig) {}

  update(contacts: LineContact[], lines: Map<number, StringLine>, dt: number): CuttingEvent[] {
    const events: CuttingEvent[] = [];
    const mu = this.cfg.lineFriction;

    for (const c of contacts) {
      const A = lines.get(c.bodyA), B = lines.get(c.bodyB);
      if (!A || !B) continue;
      const power = mu * c.normalForce * c.slideSpeed;
      const base = this.cfg.wearCoefficient * power * dt * Math.sin(c.crossAngle);
      if (!A.broken || c.segA !== A.cutIndex) A.wear[c.segA] = A.wear[c.segA]! + (base * B.cfg.abrasiveness) / A.cfg.wearResistance;
      if (!B.broken || c.segB !== B.cutIndex) B.wear[c.segB] = B.wear[c.segB]! + (base * A.cfg.abrasiveness) / B.cfg.wearResistance;
    }

    for (const line of lines.values()) {
      if (line.broken) continue;
      const n = line.particleCount - 1;
      const max = line.cfg.maxStrength;
      for (let i = 0; i < n; i++) {
        const T = line.smoothTension[i]!;
        if (T > max) line.overload[i] = line.overload[i]! + this.cfg.overloadRate * (T / max - 1) * dt;
        const integ = Math.max(0, 1 - line.wear[i]! - line.overload[i]!);
        line.integrity[i] = integ;
        if (integ <= 0) {
          const cause = line.overload[i]! > line.wear[i]! ? 'overload' : 'wear';
          line.cutAt(i);
          events.push({ type: 'LINE_BROKEN', lineId: line.id, segment: i, cause, tension: T });
          break;
        }
        for (const lvl of DAMAGE_STEPS) {
          const k = `${line.id}:${lvl}`;
          if (integ < lvl && !this.lastLevel.has(k)) {
            this.lastLevel.set(k, 1);
            events.push({ type: 'LINE_DAMAGED', lineId: line.id, segment: i, integrity: integ });
          }
        }
      }
    }
    return events;
  }
}
