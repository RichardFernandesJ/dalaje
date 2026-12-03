import type { Vec3 } from '@ldv/shared';
import { defaultPhysicsConfig, type PhysicsConfig } from '../config/index';
import { WindEngine } from '../wind/index';
import { HybridController, neutralInput, type ControlInput, type ControlOutput } from './controller';
import { kiteNose } from './aerodynamics';
import { createKite, stepKite } from './KitePhysics';
import { StringLine } from '../string/StringLine';
import { SimpleTether, type LineForceSource } from './tether';
import type { AeroResult, KiteState } from './types';

/**
 * Simulação headless de uma pipa (sem renderização): passo fixo + subpassos.
 * Serve de base para testes automatizados, para o modo de simulação (`npm run sim:kite`)
 * e, depois, para a sala autoritativa do servidor.
 */
export class KiteSimulation {
  readonly wind: WindEngine;
  readonly controller: HybridController;
  readonly kite: KiteState;
  line: LineForceSource;
  input: ControlInput = neutralInput();
  time = 0;
  tick = 0;
  lastAero: AeroResult | null = null;
  lastLineForce: Vec3 = { x: 0, y: 0, z: 0 };
  private out: ControlOutput = { command: { pitch: 0, steer: { x: 0, y: 0, z: 0 } }, reel: 0, quickPullReel: 0 };
  private accumulator = 0;

  constructor(
    public readonly config: PhysicsConfig = defaultPhysicsConfig,
    public readonly anchor: Vec3 = { x: 0, y: 0, z: 1.5 },
    kiteStart?: Vec3,
    lineModel: 'xpbd' | 'simple' = 'xpbd',
    lineId = 0,
  ) {
    this.wind = new WindEngine(config.wind);
    this.controller = new HybridController(config.control);
    const start = kiteStart ?? { x: anchor.x + 12, y: anchor.y, z: anchor.z + 12 };
    this.line = lineModel === 'simple' ? new SimpleTether(anchor, config.tether) : new StringLine(anchor, config.line, config.world, start, lineId);
    if (this.line instanceof StringLine) this.line.smoothingS = config.combat.tensionSmoothingS;
    this.kite = createKite(start);
  }

  get dt(): number {
    return 1 / this.config.stepHz;
  }

  /** Início do ciclo: controlador e recolhimento (uma vez por ciclo fixo). */
  beginTick(): void {
    const dt = this.dt;
    this.out = this.controller.update(this.kite.connected ? this.input : neutralInput(), this.kite.position, this.anchor, dt, this.kite.velocity);
    if (this.kite.connected) {
      this.line.reel(this.out.reel, dt);
      this.line.reelBy?.(this.out.quickPullReel, dt);
    }
  }

  /** Um subpasso físico de duração h (linha + pipa). Chamado `substeps` vezes por ciclo. */
  substep(h: number): void {
    const wind = this.wind.sample(this.kite.position, this.time);
    const t = this.time;
    const lineForce = this.line.step(h, this.kite.position, this.kite.velocity, (p) => this.wind.sample(p, t));
    this.lastLineForce = lineForce;
    this.lastAero = stepKite(
      this.kite, this.config.kite, this.config.world,
      { wind, lineForce: this.kite.connected ? lineForce : { x: 0, y: 0, z: 0 }, command: this.out.command }, h,
    );
    this.time += h;
  }

  endTick(): void {
    this.tick++;
  }

  /**
   * Rompimento da linha (Etapa 4): desconecta a pipa do carretel, interrompe a transmissão de tensão,
   * preserva a velocidade, mantém as forças aerodinâmicas e adiciona uma perda de estabilidade
   * (a tensão liberada vira um torque residual; a estabilidade aerodinâmica cai para `freeStabilityFactor`).
   */
  breakLine(segment: number): void {
    if (!this.kite.connected) return;
    const k = this.kite;
    const f = this.lastLineForce;
    const tension = Math.hypot(f.x, f.y, f.z);
    this.line.cutAt?.(segment);
    k.connected = false;
    k.flight = 'free';
    if (tension > 1e-9) {
      const nose = kiteNose(k);
      // torque residual: eixo = nariz × direção da força que sumiu
      const ax = nose.y * f.z - nose.z * f.y, ay = nose.z * f.x - nose.x * f.z, az = nose.x * f.y - nose.y * f.x;
      const l = Math.hypot(ax, ay, az) || 1;
      const kick = this.config.combat.breakKick * tension;
      k.angularVelocity = { x: k.angularVelocity.x + (ax / l) * kick, y: k.angularVelocity.y + (ay / l) * kick, z: k.angularVelocity.z + (az / l) * kick };
    }
  }

  /** Avança um ciclo físico fixo (1/stepHz), dividido em subpassos. */
  step(): void {
    this.beginTick();
    const h = this.dt / this.config.substeps;
    for (let i = 0; i < this.config.substeps; i++) this.substep(h);
    this.endTick();
  }

  /** Acumulador de tempo real: executa quantos passos fixos couberem em `frameSeconds`. */
  advance(frameSeconds: number): number {
    this.accumulator += Math.min(frameSeconds, 0.25);
    let steps = 0;
    while (this.accumulator >= this.dt) {
      this.step();
      this.accumulator -= this.dt;
      steps++;
    }
    return steps;
  }

  run(seconds: number): void {
    const steps = Math.round(seconds * this.config.stepHz);
    for (let i = 0; i < steps; i++) this.step();
  }
}
