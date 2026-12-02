import type { Vec3 } from '@ldv/shared';
import { defaultPhysicsConfig, type PhysicsConfig } from '../config/index';
import { WindEngine } from '../wind/index';
import { HybridController, neutralInput, type ControlInput } from './controller';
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
  private accumulator = 0;

  constructor(
    public readonly config: PhysicsConfig = defaultPhysicsConfig,
    public readonly anchor: Vec3 = { x: 0, y: 0, z: 1.5 },
    kiteStart?: Vec3,
    lineModel: 'xpbd' | 'simple' = 'xpbd',
  ) {
    this.wind = new WindEngine(config.wind);
    this.controller = new HybridController(config.control);
    const start = kiteStart ?? { x: anchor.x + 12, y: anchor.y, z: anchor.z + 12 };
    this.line = lineModel === 'simple' ? new SimpleTether(anchor, config.tether) : new StringLine(anchor, config.line, config.world, start);
    this.kite = createKite(start);
  }

  get dt(): number {
    return 1 / this.config.stepHz;
  }

  /** Avança um ciclo físico fixo (1/stepHz), dividido em subpassos. */
  step(): void {
    const dt = this.dt;
    const n = this.config.substeps;
    const h = dt / n;

    const out = this.controller.update(this.input, this.kite.position, this.anchor, dt);
    this.line.reel(out.reel, dt);
    this.line.reelBy?.(out.quickPullReel, dt);

    for (let i = 0; i < n; i++) {
      const wind = this.wind.sample(this.kite.position, this.time);
      const t = this.time;
      const lineForce = this.kite.connected
        ? this.line.step(h, this.kite.position, this.kite.velocity, (p) => this.wind.sample(p, t))
        : { x: 0, y: 0, z: 0 };
      this.lastAero = stepKite(this.kite, this.config.kite, this.config.world, { wind, lineForce, command: out.command }, h);
      this.time += h;
    }
    this.tick++;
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
