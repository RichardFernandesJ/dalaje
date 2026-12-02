import { Room } from '@colyseus/core';
import { PHYSICS_DT } from '@ldv/shared';

/** Sala autoritativa (esqueleto da Etapa 1). A física entra nas etapas 2–4. */
export class KiteMatchRoom extends Room {
  maxClients = 2;
  private tick = 0;

  onCreate() {
    this.setSimulationInterval(() => {
      this.tick++;
    }, PHYSICS_DT * 1000);
  }
}
