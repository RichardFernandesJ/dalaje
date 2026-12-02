/** Simulação headless: `npm run sim:kite [segundos]`. Sem navegador, sem PixiJS. */
import { KiteSimulation, kiteNormal } from '@ldv/physics';

const seconds = Number(process.argv[2] ?? 30);
const sim = new KiteSimulation();
sim.input.aim = { x: 22, y: 0, z: 14 };
console.log('t(s)   pos(x,y,z)           vel   AoA°  estado   tensão  linha');
for (let s = 0; s < seconds * sim.config.stepHz; s++) {
  sim.step();
  if (s % (sim.config.stepHz * 2) === 0) {
    const p = sim.kite.position;
    const v = sim.kite.velocity;
    console.log(
      `${sim.time.toFixed(1).padStart(5)}  (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`.padEnd(34) +
        `${Math.hypot(v.x, v.y, v.z).toFixed(1).padStart(5)} ${((sim.lastAero?.angleOfAttack ?? 0) * 57.2958).toFixed(0).padStart(5)}  ${sim.kite.flight.padEnd(8)} ${sim.line.tension.toFixed(1).padStart(6)}  ${sim.line.releasedLength.toFixed(1)}`,
    );
  }
}
void kiteNormal;
