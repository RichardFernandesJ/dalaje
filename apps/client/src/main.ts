import { Application, Container } from 'pixi.js';
import { FIRST_ARENA_SPAWNS, createArenaDuel, type DuelSimulation } from '@ldv/game-core';
import { ServerEvent } from '@ldv/shared';
import { WindEngine, mergeConfig } from '@ldv/physics';
import { IsoCamera } from './camera/isometric';
import { InputController } from './controls/InputController';
import { Bot } from './game/Bot';
import { Hud } from './interface/Hud';
import { NetClient } from './network/NetClient';
import { viewOfPlayer } from './network/viewOfSnapshot';
import { PLAYER_COLORS } from './rendering/palette';
import { DynamicRenderer } from './rendering/DynamicRenderer';
import { ARENA, Scenery, firstArena } from './rendering/scenery';
import { viewOfSim, type WindAt } from './rendering/views';

/** Resolução interna fixa (pixel art): o canvas é ampliado sem suavização. */
const W = 960;
const H = 540;
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const BASE_CFG = mergeConfig({});

type FrameFn = (dtSeconds: number) => void;

async function bootstrap() {
  const app = new Application();
  await app.init({ width: W, height: H, background: '#5fb4e8', antialias: false, resolution: 1, autoDensity: false });
  const wrap = document.getElementById('game')!;
  wrap.appendChild(app.canvas);

  const cam = new IsoCamera(0.75);
  cam.fit(ARENA, W, H, 10);

  const scenery = new Scenery(cam, firstArena(FIRST_ARENA_SPAWNS.map((a, i) => ({ x: a.anchor.x, y: a.anchor.y, color: PLAYER_COLORS[i]!.main, dark: PLAYER_COLORS[i]!.dark }))));
  scenery.build(W, H);
  const dyn = new DynamicRenderer(cam);
  const world = new Container();
  world.addChild(scenery.sky, scenery.ground, dyn.shadows, scenery.objects, dyn.container);
  app.stage.addChild(world);

  const input = new InputController(app.canvas, W, H, cam);
  const colors = [hex(PLAYER_COLORS[0]!.main), hex(PLAYER_COLORS[1]!.main)];
  const hud = new Hud(wrap, ['Você', 'Rival'], colors);
  let frameFn: FrameFn | null = null;
  app.ticker.add((tk) => frameFn?.(Math.min(tk.deltaMS / 1000, 0.1)));
  const w = window as unknown as Record<string, unknown>;

  // ---------------------------------------------------------------- modo offline (contra o bot)
  function startOffline() {
    const mk = () => createArenaDuel(2);
    let duel: DuelSimulation = mk();
    let bot = new Bot(duel.sims[1]!, duel.sims[0]!);
    const brokenFx: Array<{ p: { x: number; y: number; z: number } }> = [];
    hud.setNames(['Você', 'Rival']);
    w.__duel = () => duel;
    frameFn = (dt) => {
      if (input.restartRequested) {
        input.restartRequested = false;
        duel = mk();
        bot = new Bot(duel.sims[1]!, duel.sims[0]!);
      }
      duel.sims[0]!.input = input.read(duel.sims[0]!.kite.position);
      duel.sims[1]!.input = bot.update(dt);
      const events = duel.advance(dt);
      for (const e of events) if (e.type === ServerEvent.LINE_BROKEN) brokenFx.push({ p: { ...duel.sims[e.player!]!.kite.position } });
      const views = duel.sims.map(viewOfSim);
      const windAt: WindAt = (p, t) => duel.sims[0]!.wind.sample(p, t);
      dyn.render(views, duel.lastContacts, duel.time, dt, brokenFx.splice(0), windAt);
      hud.update(views, windAt, duel.time, duel.status, duel.winner, 0, ['', bot.maneuver]);
    };
  }

  // ---------------------------------------------------------------- modo online (servidor autoritativo)
  async function startOnline(url: string, name: string) {
    const net = new NetClient(url);
    w.__net = net;
    const brokenFx: Array<{ p: { x: number; y: number; z: number } }> = [];
    let wind = new WindEngine(BASE_CFG.wind);
    let windSeed = BASE_CFG.wind.seed;
    let lastPos = { x: 12, y: 0, z: 14 };
    hud.setHelp('Mouse: direcionar · <b>W</b> recolher · <b>S</b> soltar · <b>A/D</b> ajuste lateral · <b>Espaço</b> puxada · <b>Botão direito</b> ajuste fino');
    hud.restartHint = false;
    hud.notice = 'Conectando…';
    frameFn = () => {
      hud.notice = 'Conectando…';
      hud.update([], () => ({ x: 0, y: 0, z: 0 }), 0, 'running', null);
    };
    net.onGameEvent = (type, payload) => {
      if (type === ServerEvent.LINE_BROKEN) {
        const pl = (payload as { player?: number }).player;
        const snap = net.buffer.latest;
        const p = pl !== undefined ? snap?.players[pl]?.kite.p : undefined;
        if (p) brokenFx.push({ p: { x: p[0]!, y: p[1]!, z: p[2]! } });
      }
    };
    try {
      await net.connect(name);
    } catch {
      hud.notice = `Não foi possível conectar a ${url}<small>${net.error}</small>`;
      frameFn = () => hud.update([], () => ({ x: 0, y: 0, z: 0 }), 0, 'running', null);
      return;
    }
    frameFn = (dt) => {
      const nowS = performance.now() / 1000;
      const frame = net.buffer.sample(nowS);
      if (net.windSeed !== windSeed) {
        windSeed = net.windSeed;
        wind = new WindEngine(mergeConfig({ wind: { seed: windSeed } }).wind);
      }
      const windAt: WindAt = (p, t) => wind.sample(p, t);
      hud.setNames(net.names.map((n, i) => (i === net.slot ? `${n} (você)` : n)));
      if (net.status === 'reconnecting') hud.notice = 'Conexão perdida — reconectando…';
      else if (net.status === 'closed' || net.status === 'error') hud.notice = `Conexão encerrada<small>${net.error}</small>`;
      else if (!frame || frame.phase === 'waiting') hud.notice = 'Aguardando adversário…';
      else if (frame.phase === 'countdown') hud.notice = 'Preparar!<small>a partida começa em instantes</small>';
      else hud.notice = null;
      if (!frame) { hud.update([], windAt, 0, 'running', null); return; }
      const views = frame.players.map((p) => viewOfPlayer(p, BASE_CFG.line.totalLength, BASE_CFG.line.maxStrength));
      const me = views[net.slot] ?? views[0]!;
      lastPos = me.kite.position;
      net.pushInput(input.read(lastPos), nowS);
      const contacts = frame.contacts.map((c) => ({ point: { x: c.p[0]!, y: c.p[1]!, z: c.p[2]! }, slideSpeed: c.slide, normalForce: c.force }));
      dyn.render(views, contacts, frame.t, dt, brokenFx.splice(0), windAt);
      hud.update(views, windAt, frame.t, frame.phase === 'finished' ? 'finished' : 'running', frame.winner, Math.max(0, net.slot), []);
    };
  }

  // ---------------------------------------------------------------- menu
  const params = new URLSearchParams(location.search);
  const serverUrl = params.get('servidor') ?? `ws://${location.hostname || 'localhost'}:2567`;
  const begin = (mode: string) => {
    menu.remove();
    if (mode === 'online') void startOnline(serverUrl, params.get('nome') ?? 'Jogador');
    else startOffline();
  };
  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.innerHTML = '<h1>Linha de Vento</h1><button data-m="offline">Jogar contra o rival (offline)</button><button data-m="online">Jogar online (2 jogadores)</button><small>servidor: ' + serverUrl + '</small>';
  menu.addEventListener('click', (e) => {
    const m = (e.target as HTMLElement).dataset.m;
    if (m) begin(m);
  });
  const pre = params.get('modo');
  if (pre === 'online' || pre === 'offline') begin(pre);
  else wrap.appendChild(menu);
}

bootstrap();
