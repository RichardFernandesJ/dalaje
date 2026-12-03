import { ClientEvent, neutralInputState, type ClientEventName, type InputState, type Vec3 } from '@ldv/shared';

export interface OutgoingCommand {
  type: ClientEventName;
  payload: unknown;
}

const STEERING_MIN_INTERVAL_S = 1 / 30; // 30 Hz de mira/lateral
const RESYNC_INTERVAL_S = 1; // estado completo periódico (recupera perdas)
const AIM_EPSILON = 0.05; // m

const sameAim = (a: Vec3 | null, b: Vec3 | null) =>
  a === b || (a !== null && b !== null && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < AIM_EPSILON);

/**
 * Converte o estado de entrada do jogador (a cada quadro) em comandos de rede, enviados SOMENTE na mudança
 * (agents.md §12), com proteção de frequência. Nunca envia posição física: apenas intenções.
 */
export class InputSender {
  private sent: InputState = neutralInputState();
  private lastSteer = -Infinity;
  private lastResync = -Infinity;

  /** `nowS`: relógio monotônico em segundos. Devolve os comandos a enviar neste quadro. */
  diff(cur: InputState, nowS: number): OutgoingCommand[] {
    const out: OutgoingCommand[] = [];
    const prev = this.sent;
    if (nowS - this.lastResync >= RESYNC_INTERVAL_S) {
      this.lastResync = nowS;
      this.lastSteer = nowS;
      this.sent = { ...cur, quickPull: false, aim: cur.aim && { ...cur.aim } };
      out.push({ type: ClientEvent.PLAYER_INPUT, payload: { ...this.sent, quickPull: false } });
      if (cur.quickPull && !prev.quickPull) out.push({ type: ClientEvent.PLAYER_QUICK_PULL, payload: {} });
      return out;
    }
    if (cur.reelIn !== prev.reelIn) {
      out.push({ type: ClientEvent.PLAYER_REEL_IN, payload: { active: cur.reelIn } });
      prev.reelIn = cur.reelIn;
    }
    if (cur.payOut !== prev.payOut) {
      out.push({ type: ClientEvent.PLAYER_PAY_OUT, payload: { active: cur.payOut } });
      prev.payOut = cur.payOut;
    }
    if (cur.quickPull && !prev.quickPull) out.push({ type: ClientEvent.PLAYER_QUICK_PULL, payload: {} });
    prev.quickPull = cur.quickPull;

    const steerChanged = !sameAim(cur.aim, prev.aim) || cur.left !== prev.left || cur.right !== prev.right || cur.fineAdjust !== prev.fineAdjust;
    if (steerChanged && nowS - this.lastSteer >= STEERING_MIN_INTERVAL_S - 1e-6) {
      this.lastSteer = nowS;
      out.push({ type: ClientEvent.PLAYER_STEERING, payload: { aim: cur.aim, left: cur.left, right: cur.right, fineAdjust: cur.fineAdjust } });
      prev.aim = cur.aim && { ...cur.aim };
      prev.left = cur.left;
      prev.right = cur.right;
      prev.fineAdjust = cur.fineAdjust;
    }
    return out;
  }

  /** Esquece o estado enviado (após reconexão o servidor volta a neutro). */
  reset(): void {
    this.sent = neutralInputState();
    this.lastResync = -Infinity;
  }
}
