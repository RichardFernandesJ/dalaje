import type { Vec3 } from '@ldv/shared';
import type { KiteConfig, WorldConfig } from '../config/index';
import { add, clamp, cross, dot, length, normalize, rotateVec, scale, smoothstep, sub, vec3 } from '../math/index';
import type { AeroResult, KiteCommand, KiteState } from './types';

const DEG = Math.PI / 180;
const UP: Vec3 = { x: 0, y: 0, z: 1 };

export const kiteNormal = (k: KiteState): Vec3 => rotateVec(k.orientation, { x: 0, y: 0, z: 1 });
export const kiteNose = (k: KiteState): Vec3 => rotateVec(k.orientation, { x: 0, y: 1, z: 0 });

/**
 * Força aerodinâmica sobre uma placa plana.
 *
 *   V_rel = V_kite - V_wind          q = ½ ρ |V_rel|²
 *   α     = asin(|n · ŵ|),  ŵ = -V_rel/|V_rel|   (direção do escoamento visto pela pipa)
 *   CL(α) = liftCoefficient · sin(2α) · (1 - estol(α))      Lift = q · A · CL
 *   CD(α) = dragCoefficient · (f0 + (1-f0) sin²α)           Drag = q · A · CD
 *   Arrasto atua ao longo de ŵ (contra o movimento relativo do ar);
 *   sustentação é perpendicular a ŵ, no plano de ŵ e da normal.
 */
export function computeAerodynamics(cfg: KiteConfig, world: WorldConfig, state: KiteState, wind: Vec3): AeroResult {
  const vRel = sub(state.velocity, wind);
  const speed = length(vRel);
  const none: AeroResult = {
    force: vec3(), lift: vec3(), drag: vec3(), dynamicPressure: 0, relativeSpeed: speed, angleOfAttack: 0, stalled: false,
  };
  if (speed < 1e-6) return none;

  const w = scale(vRel, -1 / speed);
  const n = kiteNormal(state);
  const ndw = dot(n, w);
  const sinA = clamp(Math.abs(ndw), 0, 1);
  const alpha = Math.asin(sinA);
  const q = 0.5 * world.airDensity * speed * speed;

  const stallStart = cfg.stallAngleDeg * DEG;
  const stallFactor = smoothstep(stallStart, stallStart + cfg.stallBlendDeg * DEG, alpha);
  const cl = cfg.liftCoefficient * Math.sin(2 * alpha) * (1 - stallFactor * (1 - cfg.stallLiftRetention));
  const cd = cfg.dragCoefficient * (cfg.minDragFraction + (1 - cfg.minDragFraction) * sinA * sinA);

  const drag = scale(w, q * cfg.area * cd);
  const nS = scale(n, ndw >= 0 ? 1 : -1);
  const liftDir = normalize(sub(nS, scale(w, dot(nS, w))));
  const lift = scale(liftDir, q * cfg.area * cl);

  return { force: add(lift, drag), lift, drag, dynamicPressure: q, relativeSpeed: speed, angleOfAttack: alpha, stalled: stallFactor > 0.5 };
}

/**
 * Torque aerodinâmico de estabilidade + controle.
 * A normal é puxada em direção à normal-alvo n_t = sinα_t ŵ + cosα_t û, onde
 *   α_t = trim + pitch · maxPitchOffset   (limitado)
 *   û   = sustentação-alvo: "para cima" projetado perpendicular a ŵ, inclinado (bank) em direção a `steer`.
 * O torque cresce com q·A (sem vento não há torque: pipa não "voa").
 */
export function computeTorque(cfg: KiteConfig, state: KiteState, wind: Vec3, q: number, cmd: KiteCommand): Vec3 {
  const vRel = sub(state.velocity, wind);
  const speed = length(vRel);
  let torque = scale(state.angularVelocity, -cfg.angularDamping);

  if (speed > 1e-3) {
    const w = scale(vRel, -1 / speed);
    const n = kiteNormal(state);
    const nS = scale(n, dot(n, w) >= 0 ? 1 : -1);

    let u0 = normalize(sub(UP, scale(w, dot(UP, w))));
    if (length(u0) < 1e-6) u0 = normalize(sub(nS, scale(w, dot(nS, w)))); // vento vertical: mantém a atual

    // inclinação (bank) da sustentação em direção a `steer`
    const sMag = clamp(length(cmd.steer), 0, 1);
    let u = u0;
    if (sMag > 1e-6) {
      let side = sub(cmd.steer, scale(w, dot(cmd.steer, w)));
      side = normalize(sub(side, scale(u0, dot(side, u0))));
      if (length(side) > 1e-6) {
        const phi = sMag * cfg.maxBankDeg * DEG;
        u = normalize(add(scale(u0, Math.cos(phi)), scale(side, Math.sin(phi))));
      }
    }

    const alphaT = clamp((cfg.trimAngleDeg + clamp(cmd.pitch, -1, 1) * cfg.maxPitchOffsetDeg), cfg.minAngleDeg, cfg.maxAngleDeg) * DEG;
    const nT = add(scale(w, Math.sin(alphaT)), scale(u, Math.cos(alphaT)));
    const gain = cfg.stabilityGain * q * cfg.area * (state.connected ? 1 : cfg.freeStabilityFactor);
    torque = add(torque, scale(cross(nS, nT), gain));
  }

  // quilha: ponta da pipa tende a apontar "para cima" (projetada no plano da pipa)
  const n = kiteNormal(state);
  const nose = kiteNose(state);
  const noseT = normalize(sub(UP, scale(n, dot(UP, n))));
  if (length(noseT) > 1e-6) torque = add(torque, scale(cross(nose, noseT), cfg.keelGain * Math.max(q, 1)));

  return torque;
}
