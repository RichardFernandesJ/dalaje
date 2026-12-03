import { CuttingSystem, LineCollisionEngine, StringLine, mergeConfig, vec3, type DeepPartial, type LineConfig, type PhysicsConfig } from '@ldv/physics';

/**
 * Bancada de teste do combate, sem pipas: a linha A é esticada e fixa; a linha B gira em torno do próprio
 * carretel e "serra" A (cruzamento real, mesma altura). Dá controle total sobre deslizamento e pressão.
 */
export function sawRig(opts: { config?: DeepPartial<PhysicsConfig>; lineB?: Partial<LineConfig>; lineA?: Partial<LineConfig>; swing?: number; freq?: number; releasedA?: number; releasedB?: number } = {}) {
  const cfg = mergeConfig({ line: { collisionRadius: 0.2 }, ...(opts.config ?? {}) });
  const swing = opts.swing ?? 0.15; // rad
  const freq = opts.freq ?? 1;
  const h = 1 / 240;
  const kA = vec3(0, 10, 10);
  const A = new StringLine(vec3(0, -10, 10), { ...cfg.line, ...opts.lineA, initialLength: opts.releasedA ?? 19.95 }, cfg.world, kA, 0);
  const B = new StringLine(vec3(-10, 0, 10), { ...cfg.line, ...opts.lineB, initialLength: opts.releasedB ?? 19.95 }, cfg.world, vec3(10, 0, 10), 1);
  A.smoothingS = B.smoothingS = cfg.combat.tensionSmoothingS;
  const engine = new LineCollisionEngine({
    contactMargin: cfg.combat.contactMargin, cellSize: cfg.combat.cellSize, friction: cfg.combat.lineFriction, normalForceSmoothingS: cfg.combat.normalForceSmoothingS,
  });
  const cutting = new CuttingSystem(cfg.combat);
  const lines = new Map<number, StringLine>([[0, A], [1, B]]);
  const events: ReturnType<CuttingSystem['update']> = [];
  let t = 0;
  let lastContacts: ReturnType<LineCollisionEngine['resolve']> = [];

  const step = () => {
    const phi = swing * Math.sin(2 * Math.PI * freq * t);
    const dphi = swing * 2 * Math.PI * freq * Math.cos(2 * Math.PI * freq * t);
    engine.prepare([A, B]);
    A.step(h, kA, vec3(), () => vec3());
    B.step(h, vec3(-10 + 20 * Math.cos(phi), 20 * Math.sin(phi), 10), vec3(-20 * Math.sin(phi) * dphi, 20 * Math.cos(phi) * dphi, 0), () => vec3());
    lastContacts = engine.resolve(h);
    for (const e of cutting.update(lastContacts, lines, h)) events.push(e);
    t += h;
  };
  const run = (secs: number, until?: () => boolean) => {
    for (let i = 0; i < secs / h; i++) {
      step();
      if (until?.()) break;
    }
  };
  const maxWear = (l: StringLine) => Math.max(...Array.from(l.wear.slice(0, l.particleCount - 1)));
  return { A, B, cfg, engine, cutting, lines, events, step, run, maxWear, get t() { return t; }, get contacts() { return lastContacts; } };
}
