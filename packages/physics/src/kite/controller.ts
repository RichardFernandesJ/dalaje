import type { Vec3 } from '@ldv/shared';
import type { ControlConfig } from '../config/index';
import { add, clamp, length, scale, vec3 } from '../math/index';
import type { KiteCommand } from './types';

/** Entrada bruta do jogador (cliente → servidor). Nunca contém posições físicas finais. */
export interface ControlInput {
  /** Ponto do mundo para onde o mouse aponta; `null` = sem mira. É um alvo, não uma posição da pipa. */
  aim: Vec3 | null;
  reelIn: boolean; // W
  payOut: boolean; // S
  left: boolean; // A
  right: boolean; // D
  quickPull: boolean; // Espaço
  fineAdjust: boolean; // botão direito
}

export const neutralInput = (): ControlInput => ({
  aim: null, reelIn: false, payOut: false, left: false, right: false, quickPull: false, fineAdjust: false,
});

export interface ControlOutput {
  command: KiteCommand;
  /** -1..1: +1 recolhe na velocidade `reelSpeed`, -1 solta. */
  reel: number;
  /** Recolhimento extra (m/s) da puxada rápida em andamento. */
  quickPullReel: number;
}

const slew = (cur: number, target: number, maxDelta: number) => cur + clamp(target - cur, -maxDelta, maxDelta);

/**
 * Controlador híbrido: traduz mira (mouse) + teclas em comandos LIMITADOS.
 * O mouse define só a posição desejada; os comandos mudam no máximo `commandSlewPerSecond`/s,
 * e a pipa só responde através da física. Não há teletransporte nem impulso mágico.
 *
 *  - erro de mira (previsto: posição + velocidade·predictionS)
 *  - erro de mira horizontal → `steer` (inclina a sustentação para o lado do alvo)
 *  - erro de altura          → `pitch` (mais ângulo de ataque para subir)
 *  - A/D                      → ajuste lateral: gira o `steer` em torno do eixo carretel→pipa
 *  - W/S                      → recolher/soltar
 *  - Espaço                   → puxada rápida: rajada curta de recolhimento + pitch, com cooldown
 *  - botão direito            → ajuste fino: reduz o ganho de direção
 */
export class HybridController {
  private pitch = 0;
  private steer: Vec3 = vec3();
  private pullTimer = 0;
  private cooldown = 0;
  private prevQuick = false;

  constructor(private cfg: ControlConfig) {}

  get quickPullCooldown(): number {
    return this.cooldown;
  }

  update(input: ControlInput, kitePos: Vec3, anchor: Vec3, dt: number, kiteVel: Vec3 = vec3()): ControlOutput {
    const c = this.cfg;
    const gain = input.fineAdjust ? c.fineAdjustFactor : 1;

    // alvo de comando
    let pitchT = 0;
    let steerT = vec3();
    if (input.aim) {
      // erro previsto: compara o alvo com onde a pipa estará em `predictionS` segundos (amortece oscilações)
      const tau = c.predictionS;
      const ex = input.aim.x - (kitePos.x + kiteVel.x * tau);
      const ey = input.aim.y - (kitePos.y + kiteVel.y * tau);
      const ez = input.aim.z - (kitePos.z + kiteVel.z * tau);
      pitchT = clamp(ez / c.aimDistanceScale, -1, 1) * gain;
      const h = Math.hypot(ex, ey);
      if (h > 1e-6) steerT = scale({ x: ex / h, y: ey / h, z: 0 }, clamp(h / c.aimDistanceScale, 0, 1) * gain);
    }

    // A/D: eixo lateral = (carretel→pipa) girado 90° (A = anti-horário visto de cima)
    const rx = kitePos.x - anchor.x;
    const ry = kitePos.y - anchor.y;
    const rl = Math.hypot(rx, ry);
    if (rl > 1e-6) {
      const left = { x: -ry / rl, y: rx / rl, z: 0 };
      const dir = (input.left ? 1 : 0) - (input.right ? 1 : 0);
      if (dir !== 0) steerT = add(steerT, scale(left, dir * c.lateralAdjust * gain));
    }

    // puxada rápida (disparo na borda de subida, limitada por cooldown)
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (input.quickPull && !this.prevQuick && this.cooldown <= 0 && this.pullTimer <= 0) {
      this.pullTimer = c.quickPull.durationS;
      this.cooldown = c.quickPull.durationS + c.quickPull.cooldownS;
    }
    this.prevQuick = input.quickPull;
    let quickPullReel = 0;
    if (this.pullTimer > 0) {
      this.pullTimer = Math.max(0, this.pullTimer - dt);
      quickPullReel = c.quickPull.reelBoost;
      pitchT = clamp(pitchT + c.quickPull.pitchBoost, -1, 1);
    }

    // limitação de taxa dos comandos
    const maxD = c.commandSlewPerSecond * dt;
    this.pitch = slew(this.pitch, pitchT, maxD);
    this.steer = {
      x: slew(this.steer.x, steerT.x, maxD),
      y: slew(this.steer.y, steerT.y, maxD),
      z: 0,
    };
    const m = length(this.steer);
    if (m > 1) this.steer = scale(this.steer, 1 / m);

    const reel = (input.reelIn ? 1 : 0) - (input.payOut ? 1 : 0);
    return { command: { pitch: this.pitch, steer: { ...this.steer } }, reel, quickPullReel };
  }
}
