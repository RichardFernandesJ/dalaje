import { Graphics } from 'pixi.js';
import type { Vec3 } from '@ldv/shared';
import type { IsoCamera } from '../camera/isometric';
import { PAL, lerpColor } from './palette';

export const ARENA = { minX: 0, maxX: 50, minY: -20, maxY: 20, maxZ: 30 };

type P = { x: number; y: number };

interface House { kind: 'house'; x: number; y: number; w: number; d: number; h: number; roof: number; tint: number }
interface Tree { kind: 'tree'; x: number; y: number; r: number; h: number }
interface Fountain { kind: 'fountain'; x: number; y: number }
interface Person { kind: 'person'; x: number; y: number; color: number; dark: number }
export type Prop = House | Tree | Fountain | Person;

/** Cenário 1: praça (esquerda), rua central, casas ao fundo e árvores. Unidades em metros. */
export function firstArena(people: Array<{ x: number; y: number; color: number; dark: number }>): Prop[] {
  const props: Prop[] = [
    // casas no fundo (y negativo/positivo) e na borda x grande
    { kind: 'house', x: 14, y: -19, w: 7, d: 5, h: 5, roof: 3, tint: 0 },
    { kind: 'house', x: 24, y: -19, w: 6, d: 5, h: 6, roof: 3.5, tint: 1 },
    { kind: 'house', x: 34, y: -19, w: 8, d: 5, h: 5, roof: 3, tint: 2 },
    { kind: 'house', x: 44, y: -19, w: 5, d: 5, h: 7, roof: 3.5, tint: 0 },
    { kind: 'house', x: 14, y: 14, w: 7, d: 5, h: 5, roof: 3, tint: 1 },
    { kind: 'house', x: 25, y: 14, w: 6, d: 5, h: 5.5, roof: 3, tint: 2 },
    { kind: 'house', x: 36, y: 14, w: 7, d: 5, h: 6, roof: 3.5, tint: 0 },
    { kind: 'house', x: 45, y: 6, w: 4.5, d: 7, h: 5, roof: 3, tint: 1 },
    { kind: 'house', x: 45, y: -8, w: 4.5, d: 7, h: 5.5, roof: 3, tint: 2 },
    { kind: 'fountain', x: 5, y: 0 },
  ];
  const trees: Array<[number, number]> = [
    [11, -13], [12, 12], [20, -12], [19, 11], [30, -12], [31, 10], [40, -13], [40, 11], [8, -16], [8, 17], [27, -1], [36, 1], [21, 0.5],
  ];
  for (const [x, y] of trees) props.push({ kind: 'tree', x, y, r: 1.6 + ((x * 7 + y * 3) % 5) * 0.12, h: 3 + ((x + y) % 3) * 0.4 });
  for (const p of people) props.push({ kind: 'person', ...p });
  return props;
}

const depth = (p: Prop) => (p.kind === 'house' ? p.x + p.d / 2 + p.y + p.w / 2 : p.x + p.y);

export class Scenery {
  /** Camadas separadas: o chamador intercala as sombras dinâmicas entre `ground` e `objects`. */
  readonly sky = new Graphics();
  readonly ground = new Graphics();
  readonly objects = new Graphics();

  constructor(private cam: IsoCamera, private props: Prop[]) {}

  /** Redesenha tudo (estático). Chamar após `cam.fit`. */
  build(screenW: number, screenH: number): void {
    this.drawSky(screenW, screenH);
    this.drawGround();
    this.drawObjects();
  }

  private pt(x: number, y: number, z = 0): P {
    return this.cam.project({ x, y, z });
  }
  private poly(g: Graphics, pts: P[], fill: number, stroke?: number) {
    g.poly(pts.flatMap((p) => [p.x, p.y])).fill(fill);
    if (stroke !== undefined) g.poly(pts.flatMap((p) => [p.x, p.y])).stroke({ width: 1, color: stroke });
  }

  private drawSky(w: number, h: number) {
    const g = this.sky.clear();
    const bands = 12;
    for (let i = 0; i < bands; i++) g.rect(0, (h / bands) * i, w, h / bands + 1).fill(lerpColor(PAL.skyTop, PAL.skyBottom, i / (bands - 1)));
  }

  private drawGround() {
    const g = this.ground.clear();
    const { minX, maxX, minY, maxY } = ARENA;
    const T = 2;
    // faixa de terra/borda do bloco do terreno (espessura) para dar volume
    const c = [this.pt(minX, minY), this.pt(maxX, minY), this.pt(maxX, maxY), this.pt(minX, maxY)];
    const slab = 1.2;
    const dn = (p: P) => ({ x: p.x, y: p.y + slab * this.cam.heightScale });
    this.poly(g, [c[3]!, c[2]!, dn(c[2]!), dn(c[3]!)], 0x7a5a3a);
    this.poly(g, [c[1]!, c[2]!, dn(c[2]!), dn(c[1]!)], 0x6a4c30);
    for (let x = minX; x < maxX; x += T)
      for (let y = minY; y < maxY; y += T) {
        const inPlaza = x < 10 && Math.abs(y + 0) < 12;
        const inRoad = x >= 10 && y >= -2 && y < 2;
        const col = inPlaza ? ((x / T + y / T) & 1 ? PAL.plazaA : PAL.plazaB) : inRoad ? PAL.road : (x / T + y / T) & 1 ? PAL.grassA : PAL.grassB;
        this.poly(g, [this.pt(x, y), this.pt(x + T, y), this.pt(x + T, y + T), this.pt(x, y + T)], col);
      }
    // marcas da rua
    for (let x = 12; x < maxX - 2; x += 5) this.poly(g, [this.pt(x, -0.15), this.pt(x + 2, -0.15), this.pt(x + 2, 0.15), this.pt(x, 0.15)], PAL.roadMark);
    // contorno do terreno
    g.poly(c.flatMap((p) => [p.x, p.y])).stroke({ width: 1, color: PAL.outline });
  }

  private drawObjects() {
    const g = this.objects.clear();
    for (const p of [...this.props].sort((a, b) => depth(a) - depth(b))) {
      if (p.kind === 'house') this.house(g, p);
      else if (p.kind === 'tree') this.tree(g, p);
      else if (p.kind === 'fountain') this.fountain(g, p);
      else this.person(g, p);
    }
  }

  private house(g: Graphics, h: House) {
    const x0 = h.x, y0 = h.y, x1 = h.x + h.d, y1 = h.y + h.w; // d ao longo de x, w ao longo de y
    const tint = [0, 0x08060a, 0x100a04][h.tint] ?? 0;
    const light = lerpColor(PAL.wallLight, PAL.wallDark, h.tint * 0.2) - tint;
    const dark = lerpColor(PAL.wallDark, PAL.wallShadow, h.tint * 0.2) - tint;
    // sombra no chão
    this.poly(g, [this.pt(x0, y0), this.pt(x1 + 1.8, y0 + 0.6), this.pt(x1 + 1.8, y1 + 0.6), this.pt(x0, y1)], PAL.shadow);
    // paredes visíveis: face em x = x1 (lado direito-baixo) e face em y = y1 (lado esquerdo-baixo)
    this.poly(g, [this.pt(x1, y0), this.pt(x1, y1), this.pt(x1, y1, h.h), this.pt(x1, y0, h.h)], dark, PAL.outline);
    this.poly(g, [this.pt(x0, y1), this.pt(x1, y1), this.pt(x1, y1, h.h), this.pt(x0, y1, h.h)], light, PAL.outline);
    // porta e janelas
    this.poly(g, [this.pt(x0 + h.d * 0.4, y1), this.pt(x0 + h.d * 0.6, y1), this.pt(x0 + h.d * 0.6, y1, 2.2), this.pt(x0 + h.d * 0.4, y1, 2.2)], PAL.door, PAL.outline);
    for (const f of [0.12, 0.72]) this.poly(g, [this.pt(x0 + h.d * f, y1), this.pt(x0 + h.d * (f + 0.16), y1), this.pt(x0 + h.d * (f + 0.16), y1, h.h * 0.72), this.pt(x0 + h.d * f, y1, h.h * 0.5)].map((q, i) => (i > 1 ? q : q)), PAL.window, PAL.outline);
    for (const f of [0.18, 0.62]) this.poly(g, [this.pt(x1, y0 + h.w * f), this.pt(x1, y0 + h.w * (f + 0.2), 0), this.pt(x1, y0 + h.w * (f + 0.2), h.h * 0.75), this.pt(x1, y0 + h.w * f, h.h * 0.55)], PAL.window, PAL.outline);
    // telhado de quatro águas
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, top = h.h + h.roof, o = 0.5;
    const A = this.pt(x0 - o, y1 + o, h.h), B = this.pt(x1 + o, y1 + o, h.h), C = this.pt(x1 + o, y0 - o, h.h), apex = this.pt(cx, cy, top);
    this.poly(g, [C, B, apex], PAL.roofDark, PAL.outline);
    this.poly(g, [B, A, apex], PAL.roofLight, PAL.outline);
  }

  private tree(g: Graphics, t: Tree) {
    const base = this.pt(t.x, t.y);
    const s = this.cam.scale;
    g.ellipse(base.x + s * 0.4, base.y + 1, t.r * s * 0.95, t.r * s * 0.45).fill({ color: PAL.shadow, alpha: 0.35 });
    const top = this.pt(t.x, t.y, t.h);
    g.rect(base.x - 1, top.y, 3, base.y - top.y).fill(PAL.trunk);
    const r = t.r * s * 0.9;
    const c = this.pt(t.x, t.y, t.h + t.r * 0.6);
    g.circle(c.x, c.y, r).fill(PAL.leafDark);
    g.circle(c.x - r * 0.25, c.y - r * 0.25, r * 0.78).fill(PAL.leafLight);
    g.circle(c.x, c.y, r).stroke({ width: 1, color: PAL.outline });
  }

  private fountain(g: Graphics, f: Fountain) {
    const s = this.cam.scale;
    const c = this.pt(f.x, f.y);
    g.ellipse(c.x, c.y, 3.2 * s, 1.6 * s).fill(PAL.stone);
    g.ellipse(c.x, c.y - 2, 2.7 * s, 1.3 * s).fill(PAL.water);
    g.ellipse(c.x, c.y, 3.2 * s, 1.6 * s).stroke({ width: 1, color: PAL.outline });
    const t = this.pt(f.x, f.y, 2.2);
    g.rect(c.x - 2, t.y, 4, c.y - t.y).fill(PAL.stone);
    g.circle(t.x, t.y - 1, 3).fill(0xdff3ff);
  }

  private person(g: Graphics, p: Person) {
    const b = this.pt(p.x, p.y);
    g.ellipse(b.x + 1, b.y + 1, 5, 2).fill({ color: PAL.shadow, alpha: 0.4 });
    g.rect(b.x - 2, b.y - 7, 5, 7).fill(p.color).stroke({ width: 1, color: PAL.outline });
    g.rect(b.x - 2, b.y - 3, 2, 3).fill(p.dark);
    g.circle(b.x, b.y - 10, 3).fill(PAL.skin).stroke({ width: 1, color: PAL.outline });
    g.rect(b.x - 3, b.y - 14, 7, 3).fill(p.dark);
  }
}

export function anchorHand(anchor: Vec3): Vec3 {
  return anchor;
}
