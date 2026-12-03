import type { ControlInput, KiteSimulation } from '@ldv/physics';
import { ManeuverRunner } from '@ldv/game-core';

/** Roteiro do adversário: aproxima, cruza, contorna... (códigos do catálogo trajetorias_linhas.txt). */
const SCRIPT = ['P01', 'P04', 'C08', 'P06', 'O02', 'P03', 'P05', 'R03', 'P04', 'C07', 'P02'];

/**
 * Adversário simples: usa só os mesmos comandos de um jogador (mira, linha, puxada), gerados por manobras do
 * catálogo. A manobra atual fica visível na interface (manobras legíveis para o adversário).
 */
export class Bot {
  readonly runner: ManeuverRunner;
  private i = 0;

  constructor(me: KiteSimulation, private target: KiteSimulation, player = 1) {
    this.runner = new ManeuverRunner(me, player);
  }

  get maneuver(): string {
    return this.runner.active?.name ?? '—';
  }

  update(dt: number): ControlInput {
    if (this.runner.idle) this.runner.enqueue(SCRIPT[this.i++ % SCRIPT.length]!);
    this.runner.events.length = 0;
    return this.runner.update(dt, this.target.kite.position);
  }
}
