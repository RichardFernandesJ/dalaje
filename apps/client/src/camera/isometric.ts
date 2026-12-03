import type { Vec3 } from '@ldv/shared';

/** Parâmetros de projeção (configuráveis; a física nunca depende deles). */
export interface ProjectionConfig {
  scale: number; // px por metro no eixo horizontal
  heightScale: number; // px por metro de altura
}

export const DEFAULT_PROJECTION: ProjectionConfig = { scale: 16, heightScale: 16 };

/** screenX = (x − y)·scale ; screenY = (x + y)·scale·0,5 − z·heightScale */
export function project(p: Vec3, cfg: ProjectionConfig = DEFAULT_PROJECTION): { x: number; y: number } {
  return {
    x: (p.x - p.y) * cfg.scale,
    y: (p.x + p.y) * cfg.scale * 0.5 - p.z * cfg.heightScale,
  };
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  maxZ: number;
}

/**
 * Câmera isométrica FIXA: mostra a arena inteira, não segue ninguém.
 * `fit` escolhe a escala para a tela e centraliza; só muda a imagem, nunca a física.
 */
export class IsoCamera {
  scale = 8;
  heightScale = 7;
  originX = 0;
  originY = 0;

  constructor(public heightRatio = 0.9) {}

  fit(b: Bounds, screenW: number, screenH: number, margin = 24): void {
    const corners = [
      [b.minX, b.minY], [b.maxX, b.minY], [b.minX, b.maxY], [b.maxX, b.maxY],
    ] as const;
    // extensão em unidades de "scale" (a razão heightScale/scale é fixa)
    let minSx = Infinity, maxSx = -Infinity, minSy = Infinity, maxSy = -Infinity;
    for (const [x, y] of corners) {
      for (const z of [0, b.maxZ]) {
        const sx = x - y;
        const sy = (x + y) * 0.5 - z * this.heightRatio;
        minSx = Math.min(minSx, sx); maxSx = Math.max(maxSx, sx);
        minSy = Math.min(minSy, sy); maxSy = Math.max(maxSy, sy);
      }
    }
    const s = Math.min((screenW - 2 * margin) / (maxSx - minSx), (screenH - 2 * margin) / (maxSy - minSy));
    this.scale = Math.floor(s * 4) / 4; // passos de 0,25 px/m: contornos estáveis
    this.heightScale = this.scale * this.heightRatio;
    this.originX = Math.round(screenW / 2 - ((minSx + maxSx) / 2) * this.scale);
    this.originY = Math.round(screenH / 2 - ((minSy + maxSy) / 2) * this.scale);
  }

  project(p: Vec3): { x: number; y: number } {
    const q = project(p, this);
    return { x: Math.round(q.x + this.originX), y: Math.round(q.y + this.originY) };
  }

  /** Projeção sem arredondar (linhas suaves). */
  projectF(p: Vec3): { x: number; y: number } {
    const q = project(p, this);
    return { x: q.x + this.originX, y: q.y + this.originY };
  }

  /**
   * Um ponto da tela corresponde a uma RETA no mundo (direção d = (1, 1, scale/heightScale)).
   * Devolve o ponto dessa reta mais próximo de `near` (a pipa): o jogador "puxa" a pipa em direção ao cursor
   * na tela, e o controlador físico faz o resto.
   */
  aimPoint(sx: number, sy: number, near: Vec3): Vec3 {
    const px = sx - this.originX, py = sy - this.originY;
    // ponto da reta em z = 0:  x − y = px/scale ; (x + y)/2 = py/scale
    const a = px / this.scale, b = (py / this.scale) * 2;
    const p0 = { x: (a + b) / 2, y: (b - a) / 2, z: 0 };
    const d = { x: 1, y: 1, z: this.scale / this.heightScale };
    const t = ((near.x - p0.x) * d.x + (near.y - p0.y) * d.y + (near.z - p0.z) * d.z) / (d.x * d.x + d.y * d.y + d.z * d.z);
    return { x: p0.x + d.x * t, y: p0.y + d.y * t, z: p0.z + d.z * t };
  }
}
