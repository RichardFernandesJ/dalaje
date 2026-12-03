import type { PlayerSnapshot } from '@ldv/shared';
import type { KiteState } from '@ldv/physics';
import type { RenderKite } from '../rendering/views';

/** Adapta o estado confirmado (e interpolado) de um jogador ao que o desenho consome. */
export function viewOfPlayer(p: PlayerSnapshot, totalLength: number, maxStrength: number): RenderKite {
  const kite: KiteState = {
    position: { x: p.kite.p[0]!, y: p.kite.p[1]!, z: p.kite.p[2]! },
    velocity: { x: p.kite.v[0]!, y: p.kite.v[1]!, z: p.kite.v[2]! },
    orientation: { x: p.kite.q[0]!, y: p.kite.q[1]!, z: p.kite.q[2]!, w: p.kite.q[3]! },
    angularVelocity: { x: 0, y: 0, z: 0 },
    flight: p.kite.flight as KiteState['flight'],
    connected: p.kite.connected,
  };
  const pts = p.line.pts;
  return {
    kite,
    quickPullCooldown: p.cd,
    line: {
      particleCount: p.line.n,
      position: (i, out = { x: 0, y: 0, z: 0 }) => {
        out.x = pts[i * 3]!; out.y = pts[i * 3 + 1]!; out.z = pts[i * 3 + 2]!;
        return out;
      },
      cutIndex: p.line.cut,
      integrity: p.line.integ,
      smoothTension: p.line.ten,
      releasedLength: p.line.released,
      totalLength,
      maxStrength,
    },
  };
}
