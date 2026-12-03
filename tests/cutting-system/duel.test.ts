import { describe, expect, it } from 'vitest';
import { DuelSimulation, type DuelPlayerSetup } from '@ldv/game-core';
import { ServerEvent } from '@ldv/shared';
import { mergeConfig, type DeepPartial, type PhysicsConfig } from '@ldv/physics';

/** Duas pipas que trocam de lado: as linhas se cruzam no ar. */
function duel(over0: DeepPartial<PhysicsConfig> = {}, over1: DeepPartial<PhysicsConfig> = {}, base: DeepPartial<PhysicsConfig> = {}) {
  const setups: DuelPlayerSetup[] = [
    { anchor: { x: 0, y: -8, z: 1.5 }, kiteStart: { x: 12, y: -8, z: 14 }, overrides: over0 },
    { anchor: { x: 0, y: 8, z: 1.5 }, kiteStart: { x: 12, y: 8, z: 14 }, overrides: over1 },
  ];
  const d = new DuelSimulation(setups, mergeConfig(base));
  d.sims[0]!.input.aim = { x: 22, y: 9, z: 16 };
  d.sims[1]!.input.aim = { x: 22, y: -9, z: 16 };
  return d;
}
const types = (d: DuelSimulation) => d.events.map((e) => e.type);

describe('DuelSimulation — duas pipas e duas linhas', () => {
  it('duas pipas voam simultaneamente com linhas físicas independentes', () => {
    const d = duel();
    d.run(10);
    expect(d.sims).toHaveLength(2);
    for (const s of d.sims) {
      expect(s.kite.connected).toBe(true);
      expect(s.kite.position.z).toBeGreaterThan(2);
      expect(Number.isFinite(s.kite.position.x + s.kite.position.y + s.kite.position.z)).toBe(true);
    }
    expect(d.lines.get(0)).not.toBe(d.lines.get(1));
  });

  it('as linhas se cruzam em 3D e geram LINE_CONTACT com força normal positiva', () => {
    const d = duel();
    d.run(15);
    const contacts = d.events.filter((e) => e.type === ServerEvent.LINE_CONTACT);
    expect(contacts.length).toBeGreaterThan(0);
    expect(contacts.every((e) => (e.data!.normalForce as number) >= 0)).toBe(true);
  });

  it('é determinística: mesma partida => mesmos eventos', () => {
    const run = () => {
      const d = duel({ line: { abrasiveness: 3 } }, {}, { combat: { wearCoefficient: 0.5 } });
      d.run(20);
      return d.events.map((e) => `${e.tick}:${e.type}:${e.player}`);
    };
    expect(run()).toEqual(run());
  });
});

describe('DuelSimulation — rompimento e resultado', () => {
  it('rompimento por sobrecarga: pipa perdida, jogador eliminado, partida encerrada com vencedor', () => {
    const d = duel({}, { line: { maxStrength: 6 } });
    d.run(40);
    expect(d.status).toBe('finished');
    expect(d.winner).toBe(0);
    const t = types(d);
    for (const type of [ServerEvent.LINE_BROKEN, ServerEvent.KITE_LOST, ServerEvent.PLAYER_ELIMINATED, ServerEvent.MATCH_FINISHED]) expect(t).toContain(type);
    expect(t.indexOf(ServerEvent.LINE_BROKEN)).toBeLessThan(t.indexOf(ServerEvent.KITE_LOST));
    const broken = d.events.find((e) => e.type === ServerEvent.LINE_BROKEN)!;
    expect(broken.player).toBe(1);
    expect(broken.data!.cause).toBe('overload');
    expect(d.sims[1]!.kite.connected).toBe(false);
    expect(d.sims[1]!.kite.flight).toBe('free');
    expect(d.sims[0]!.kite.connected).toBe(true);
  });

  it('rompimento por atrito entre linhas: a linha mais abrasiva vence', () => {
    // vento e mira iguais; jogador 0 usa linha abrasiva (cerol), jogador 1 linha comum e frágil ao desgaste
    const d = duel({ line: { abrasiveness: 4, maxStrength: 400 } }, { line: { wearResistance: 0.5, maxStrength: 400 } }, { combat: { wearCoefficient: 3 } });
    d.run(120);
    const t = types(d);
    expect(t).toContain(ServerEvent.LINE_CONTACT);
    expect(t).toContain(ServerEvent.LINE_DAMAGED);
    const broken = d.events.find((e) => e.type === ServerEvent.LINE_BROKEN);
    expect(broken).toBeDefined();
    expect(broken!.data!.cause).toBe('wear');
    expect(broken!.player).toBe(1);
    expect(d.winner).toBe(0);
  });

  it('depois do rompimento o servidor para de contar a rodada e a pipa perdida segue voando', () => {
    const d = duel({}, { line: { maxStrength: 6 } });
    d.run(40);
    const lost = d.sims[1]!;
    const p = { ...lost.kite.position };
    lost.step();
    lost.step();
    expect(lost.kite.connected).toBe(false);
    expect(lost.kite.position.x === p.x && lost.kite.position.y === p.y && lost.kite.position.z === p.z).toBe(false);
  });
});
