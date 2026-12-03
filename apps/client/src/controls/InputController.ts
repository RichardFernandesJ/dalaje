import type { ControlInput } from '@ldv/physics';
import type { IsoCamera } from '../camera/isometric';
import type { Vec3 } from '@ldv/shared';

/**
 * Controle híbrido (agents.md §8): mouse direciona, teclado administra a linha.
 *   Mouse = direção/posição desejada · W recolhe · S solta · A/D ajuste lateral · Espaço puxada · Botão direito = ajuste fino
 * O mouse só produz um ponto-alvo; quem move a pipa é o controlador físico.
 */
export class InputController {
  private keys = new Set<string>();
  private mouse = { x: 0, y: 0, has: false };
  private right = false;
  restartRequested = false;

  constructor(private canvas: HTMLCanvasElement, private screenW: number, private screenH: number, private cam: IsoCamera) {
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', ' '].includes(k)) e.preventDefault();
      if (k === 'r') this.restartRequested = true;
      this.keys.add(k);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => { this.keys.clear(); this.right = false; });
    canvas.addEventListener('mousemove', (e) => this.setMouse(e));
    canvas.addEventListener('mousedown', (e) => { this.setMouse(e); if (e.button === 2) this.right = true; });
    window.addEventListener('mouseup', (e) => { if (e.button === 2) this.right = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private setMouse(e: MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    this.mouse = { x: ((e.clientX - r.left) / r.width) * this.screenW, y: ((e.clientY - r.top) / r.height) * this.screenH, has: true };
  }

  /** Posição do cursor em coordenadas internas (para o HUD/mira). */
  get cursor(): { x: number; y: number; has: boolean } {
    return this.mouse;
  }

  read(kitePos: Vec3): ControlInput {
    const aim = this.mouse.has ? this.cam.aimPoint(this.mouse.x, this.mouse.y, kitePos) : null;
    return {
      aim,
      reelIn: this.keys.has('w'),
      payOut: this.keys.has('s'),
      left: this.keys.has('a'),
      right: this.keys.has('d'),
      quickPull: this.keys.has(' '),
      fineAdjust: this.right,
    };
  }
}
