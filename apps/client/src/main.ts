import { Application, Container } from 'pixi.js';
import { DuelSimulation } from '@ldv/game-core';
import { ServerEvent } from '@ldv/shared';
import { mergeConfig } from '@ldv/physics';
import { IsoCamera } from './camera/isometric';
import { InputController } from './controls/InputController';
import { Bot } from './game/Bot';
import { Hud } from './interface/Hud';
import { PLAYER_COLORS } from './rendering/palette';
import { DynamicRenderer } from './rendering/DynamicRenderer';
import { ARENA, Scenery, firstArena } from './rendering/scenery';

/** Resolução interna fixa (pixel art): o canvas é ampliado sem suavização. */
const W = 960;
const H = 540;
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

const ANCHORS = [
  { x: 2, y: -8, z: 1.5 }, // jogador (direita na tela)
  { x: 2, y: 8, z: 1.5 }, // adversário (esquerda na tela)
];

function newDuel() {
  return new DuelSimulation(
    [
      { anchor: ANCHORS[0]!, kiteStart: { x: 12, y: -8, z: 14 } },
      { anchor: ANCHORS[1]!, kiteStart: { x: 12, y: 8, z: 14 } },
    ],
    mergeConfig({}),
  );
}

async function bootstrap() {
  const app = new Application();
  await app.init({ width: W, height: H, background: '#5fb4e8', antialias: false, resolution: 1, autoDensity: false });
  const wrap = document.getElementById('game')!;
  wrap.appendChild(app.canvas);

  const cam = new IsoCamera(0.75);
  cam.fit(ARENA, W, H, 10);

  const scenery = new Scenery(cam, firstArena(ANCHORS.map((a, i) => ({ x: a.x, y: a.y, color: PLAYER_COLORS[i]!.main, dark: PLAYER_COLORS[i]!.dark }))));
  scenery.build(W, H);
  const dyn = new DynamicRenderer(cam);
  const world = new Container();
  world.addChild(scenery.sky, scenery.ground, dyn.shadows, scenery.objects, dyn.container);
  app.stage.addChild(world);

  const input = new InputController(app.canvas, W, H, cam);
  const hud = new Hud(wrap, ['Você', 'Rival'], [hex(PLAYER_COLORS[0]!.main), hex(PLAYER_COLORS[1]!.main)]);

  let duel = newDuel();
  let bot = new Bot(duel.sims[1]!, duel.sims[0]!);
  const brokenFx: Array<{ p: { x: number; y: number; z: number } }> = [];

  app.ticker.add((tk) => {
    const dt = Math.min(tk.deltaMS / 1000, 0.1);
    if (input.restartRequested) {
      input.restartRequested = false;
      duel = newDuel();
      bot = new Bot(duel.sims[1]!, duel.sims[0]!);
    }
    duel.sims[0]!.input = input.read(duel.sims[0]!.kite.position);
    duel.sims[1]!.input = bot.update(dt);
    const events = duel.advance(dt);
    for (const e of events) if (e.type === ServerEvent.LINE_BROKEN) brokenFx.push({ p: { ...duel.sims[e.player!]!.kite.position } });
    dyn.render(duel.sims, duel.lastContacts, duel.time, dt, brokenFx.splice(0));
    hud.update(duel.sims, duel.config, duel.status, duel.winner, 0, ['', bot.maneuver]);
  });

  (window as unknown as { __duel: () => DuelSimulation }).__duel = () => duel;
}

bootstrap();
