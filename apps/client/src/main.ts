import { Application, Graphics } from 'pixi.js';
import { project } from './camera/isometric';

async function bootstrap() {
  const app = new Application();
  await app.init({ resizeTo: window, background: '#2e6b3a', antialias: false });
  document.body.appendChild(app.canvas);

  // Chão de teste: losango isométrico fixo, centralizado.
  const g = new Graphics();
  const size = 10;
  const pts = [
    project({ x: 0, y: 0, z: 0 }),
    project({ x: size, y: 0, z: 0 }),
    project({ x: size, y: size, z: 0 }),
    project({ x: 0, y: size, z: 0 }),
  ];
  g.poly(pts.flatMap((p) => [p.x, p.y])).fill(0x3f8f4f).stroke({ width: 2, color: 0x1b4d2a });
  g.position.set(app.screen.width / 2, app.screen.height / 2 - (size * 16) / 2);
  app.stage.addChild(g);
}

bootstrap();
