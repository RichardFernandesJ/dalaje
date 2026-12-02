import type { Vec3 } from '@ldv/shared';
import type { KiteConfig, WorldConfig } from '../config/index';
import { add, integrateQuat, quatFromTo, scale, vec3 } from '../math/index';
import { computeAerodynamics, computeTorque } from './aerodynamics';
import type { AeroResult, KiteCommand, KiteState } from './types';

export function createKite(position: Vec3, orientationNormal: Vec3 = { x: 0.4, y: 0, z: 0.9 }): KiteState {
  const len = Math.hypot(orientationNormal.x, orientationNormal.y, orientationNormal.z) || 1;
  const n = scale(orientationNormal, 1 / len);
  return {
    position: { ...position },
    velocity: vec3(),
    orientation: quatFromTo({ x: 0, y: 0, z: 1 }, n),
    angularVelocity: vec3(),
    flight: 'flying',
    connected: true,
  };
}

export interface KiteStepInput {
  /** Velocidade do vento na posição da pipa. */
  wind: Vec3;
  /** Força da linha sobre a pipa (N). Zero se rompida ou frouxa. */
  lineForce: Vec3;
  command: KiteCommand;
}

/**
 * Um passo semi-implícito de Euler da pipa.
 *   F = m g (−Z) + F_aero + F_linha
 *   v += F/m dt ;  x += v dt
 *   ω += I⁻¹ τ dt ; q integrado a partir de ω
 * Chame com dt pequeno e fixo (veja KiteSimulation).
 */
export function stepKite(kite: KiteState, cfg: KiteConfig, world: WorldConfig, input: KiteStepInput, dt: number): AeroResult {
  const aero = computeAerodynamics(cfg, world, kite, input.wind);

  const gravity = { x: 0, y: 0, z: -cfg.mass * world.gravity };
  const force = add(add(gravity, aero.force), input.lineForce);

  kite.velocity = add(kite.velocity, scale(force, dt / cfg.mass));
  kite.position = add(kite.position, scale(kite.velocity, dt));

  const torque = computeTorque(cfg, kite, input.wind, aero.dynamicPressure, input.command);
  kite.angularVelocity = add(kite.angularVelocity, scale(torque, dt / cfg.inertia));
  kite.orientation = integrateQuat(kite.orientation, kite.angularVelocity, dt);

  // chão
  if (kite.position.z <= world.groundZ) {
    kite.position.z = world.groundZ;
    if (kite.velocity.z < 0) kite.velocity.z = 0;
    const f = Math.max(0, 1 - cfg.groundFriction * dt);
    kite.velocity.x *= f;
    kite.velocity.y *= f;
    kite.flight = kite.connected ? 'grounded' : 'free';
  } else if (!kite.connected) {
    kite.flight = 'free';
  } else {
    kite.flight = aero.stalled ? 'stalled' : 'flying';
  }
  return aero;
}
