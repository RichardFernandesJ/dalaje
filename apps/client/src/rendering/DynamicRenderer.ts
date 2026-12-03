import { Container, Graphics } from 'pixi.js';
import type { Vec3 } from '@ldv/shared';
import { kiteNormal, kiteNose, rotateVec, type KiteSimulation, type LineContact, type StringLine } from '@ldv/physics';
import type { IsoCamera } from '../camera/isometric';
import { PAL, PLAYER_COLORS, lerpColor } from './palette';

interface Spark { p: Vec3; v: Vec3; life: number; hot: boolean }
interface Streak { p: Vec3; seed: number }

/** Só visual: pipas desenhadas maiores que a área física para ficarem legíveis na tela (a física não muda). */
const KITE_VISUAL_SCALE = 2.6;
const KITE_SHAPE: Array<[number, number]> = [[0, 0.85], [0.52, 0.12], [0, -0.7], [-0.52, 0.12]].map(([x, y]) => [x! * KITE_VISUAL_SCALE, y! * KITE_VISUAL_SCALE]) as Array<[number, number]>;

/**
 * Desenho dinâmico: sombras, linhas, pipas, rabiolas, faíscas e vento.
 * Só LÊ o estado da simulação; nada aqui altera a física (agents.md §5/§17).
 */
export class DynamicRenderer {
  readonly shadows = new Graphics();
  readonly wind = new Graphics();
  readonly lines = new Graphics();
  readonly kites = new Graphics();
  readonly fx = new Graphics();
  readonly container = new Container();
  private sparks: Spark[] = [];
  private streaks: Streak[] = [];
  private flash: Array<{ p: Vec3; t: number }> = [];

  constructor(private cam: IsoCamera) {
    this.container.addChild(this.wind, this.lines, this.kites, this.fx);
    for (let i = 0; i < 70; i++) this.streaks.push({ p: this.randomWindPos(), seed: i });
  }

  private randomWindPos(): Vec3 {
    return { x: -2 + Math.random() * 56, y: -22 + Math.random() * 44, z: Math.random() * 32 };
  }

  render(sims: KiteSimulation[], contacts: LineContact[], time: number, dt: number, broken: Array<{ p: Vec3 }>) {
    const sh = this.shadows.clear();
    const ln = this.lines.clear();
    const kt = this.kites.clear();
    const fx = this.fx.clear();
    const wd = this.wind.clear();

    this.drawWind(wd, sims[0]!, time, dt);
    sims.forEach((s, i) => {
      const col = PLAYER_COLORS[i % PLAYER_COLORS.length]!;
      this.drawLineShadow(sh, s.line as StringLine);
      this.drawKiteShadow(sh, s);
      this.drawLine(ln, s.line as StringLine, col.line, col.main);
      this.drawKite(kt, s, col, time);
    });
    this.updateSparks(fx, contacts, dt);
    for (const b of broken) this.flash.push({ p: b.p, t: 0.5 });
    this.drawFlash(fx, dt);
  }

  private drawWind(g: Graphics, sim: KiteSimulation, time: number, dt: number) {
    for (const s of this.streaks) {
      const v = sim.wind.sample(s.p, time);
      s.p = { x: s.p.x + v.x * dt * 1.2, y: s.p.y + v.y * dt * 1.2, z: s.p.z + v.z * dt * 1.2 };
      if (s.p.x > 56 || s.p.x < -4 || Math.abs(s.p.y) > 23 || s.p.z > 34 || s.p.z < 0) s.p = { ...this.randomWindPos(), x: -2 };
      const a = this.cam.projectF(s.p);
      const b = this.cam.projectF({ x: s.p.x - v.x * 0.25, y: s.p.y - v.y * 0.25, z: s.p.z - v.z * 0.25 });
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 1, color: PAL.wind, alpha: 0.28 });
    }
  }

  private drawLineShadow(g: Graphics, line: StringLine) {
    const n = line.particleCount;
    let first = true;
    for (let i = 0; i < n; i += 2) {
      const p = line.position(i);
      const q = this.cam.projectF({ x: p.x, y: p.y, z: 0 });
      if (first) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y);
      first = false;
    }
    g.stroke({ width: 1, color: PAL.shadow, alpha: 0.35 });
  }

  private drawKiteShadow(g: Graphics, s: KiteSimulation) {
    const pts = this.kiteVerts(s).map((v) => this.cam.projectF({ x: v.x, y: v.y, z: 0 }));
    g.poly(pts.flatMap((p) => [p.x, p.y])).fill({ color: PAL.shadow, alpha: 0.35 });
  }

  private kiteVerts(s: KiteSimulation): Vec3[] {
    const q = s.kite.orientation, pos = s.kite.position;
    return KITE_SHAPE.map(([x, y]) => {
      const r = rotateVec(q, { x, y, z: 0 });
      return { x: pos.x + r.x, y: pos.y + r.y, z: pos.z + r.z };
    });
  }

  private drawLine(g: Graphics, line: StringLine, color: number, main: number) {
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < line.particleCount; i++) pts.push(this.cam.projectF(line.position(i)));
    const cut = line.cutIndex;
    const path = (from: number, to: number) => {
      g.moveTo(pts[from]!.x, pts[from]!.y);
      for (let i = from + 1; i <= to; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
    };
    const segments: Array<[number, number]> = cut >= 0 ? [[0, cut], [cut + 1, pts.length - 1]] : [[0, pts.length - 1]];
    for (const [a, b] of segments) if (b > a) path(a, b);
    g.stroke({ width: 3, color: PAL.outline, alpha: 0.4 });
    // desgaste: a linha escurece nos segmentos danificados
    let minInt = 1;
    for (let i = 0; i < line.particleCount - 1; i++) minInt = Math.min(minInt, line.integrity[i]!);
    for (const [a, b] of segments) {
      if (b <= a) continue;
      for (let i = a; i < b; i++) {
        const integ = line.integrity[i] ?? 1;
        const c = integ < 0.999 ? lerpColor(0x8a8a8a, color, integ) : color;
        g.moveTo(pts[i]!.x, pts[i]!.y).lineTo(pts[i + 1]!.x, pts[i + 1]!.y).stroke({ width: 1, color: c });
      }
    }
    void main;
    void minInt;
  }

  private drawKite(g: Graphics, s: KiteSimulation, col: { main: number; dark: number }, time: number) {
    const verts = this.kiteVerts(s).map((v) => this.cam.projectF(v));
    const c = this.cam.projectF(s.kite.position);
    // rabiola: segue o escoamento relativo, com ondulação
    const nose = kiteNose(s.kite), n = kiteNormal(s.kite);
    const vrel = { x: s.kite.velocity.x - (s.lastAero ? 0 : 0), y: s.kite.velocity.y, z: s.kite.velocity.z };
    const sp = Math.hypot(vrel.x, vrel.y, vrel.z);
    const back = sp > 1 ? { x: -vrel.x / sp, y: -vrel.y / sp, z: -vrel.z / sp - 0.35 } : { x: -nose.x, y: -nose.y, z: -nose.z - 0.35 };
    const bl = Math.hypot(back.x, back.y, back.z) || 1;
    const side = { x: nose.y * n.z - nose.z * n.y, y: nose.z * n.x - nose.x * n.z, z: nose.x * n.y - nose.y * n.x };
    const base = rotateVec(s.kite.orientation, { x: 0, y: -0.7 * KITE_VISUAL_SCALE, z: 0 });
    const tail: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= 7; i++) {
      const d = i * 0.42 * KITE_VISUAL_SCALE * 0.6;
      const w = Math.sin(time * 9 - i * 0.9) * 0.1 * i * KITE_VISUAL_SCALE * 0.6;
      tail.push(this.cam.projectF({
        x: s.kite.position.x + base.x + (back.x / bl) * d + side.x * w,
        y: s.kite.position.y + base.y + (back.y / bl) * d + side.y * w,
        z: s.kite.position.z + base.z + (back.z / bl) * d + side.z * w,
      }));
    }
    g.moveTo(tail[0]!.x, tail[0]!.y);
    for (const p of tail.slice(1)) g.lineTo(p.x, p.y);
    g.stroke({ width: 1, color: PAL.outline });
    tail.forEach((p, i) => { if (i % 2 === 1) g.rect(Math.round(p.x) - 1, Math.round(p.y) - 1, 3, 2).fill(i % 4 === 1 ? col.main : 0xffffff); });
    // corpo: dois triângulos com sombreamento pela inclinação
    const lit = 0.5 + 0.5 * Math.max(-1, Math.min(1, n.z * (n.z < 0 ? -1 : 1)));
    const main = lerpColor(col.dark, col.main, lit);
    g.poly(verts.flatMap((p) => [p.x, p.y])).fill(main).stroke({ width: 1, color: PAL.outline });
    g.moveTo(verts[0]!.x, verts[0]!.y).lineTo(verts[2]!.x, verts[2]!.y).stroke({ width: 1, color: col.dark });
    g.moveTo(verts[1]!.x, verts[1]!.y).lineTo(verts[3]!.x, verts[3]!.y).stroke({ width: 1, color: col.dark });
    g.circle(c.x, c.y, 1.5).fill(0xffffff);
    if (!s.kite.connected) g.circle(c.x, c.y, 7).stroke({ width: 1, color: 0xffffff, alpha: 0.5 });
  }

  private updateSparks(g: Graphics, contacts: LineContact[], dt: number) {
    for (const c of contacts) {
      const rate = Math.min(1, c.slideSpeed * c.normalForce * 0.08 + (c.slideSpeed > 0.5 ? 0.15 : 0));
      if (Math.random() < rate) {
        const a = Math.random() * Math.PI * 2;
        this.sparks.push({ p: { ...c.point }, v: { x: Math.cos(a) * 2.5, y: Math.sin(a) * 2.5, z: 1 + Math.random() * 3 }, life: 0.25 + Math.random() * 0.25, hot: Math.random() < 0.4 });
      }
    }
    this.sparks = this.sparks.filter((s) => (s.life -= dt) > 0);
    for (const s of this.sparks) {
      s.v.z -= 9.8 * dt;
      s.p = { x: s.p.x + s.v.x * dt, y: s.p.y + s.v.y * dt, z: Math.max(0, s.p.z + s.v.z * dt) };
      const q = this.cam.project(s.p);
      g.rect(q.x, q.y, 2, 2).fill(s.hot ? PAL.sparkHot : PAL.spark);
    }
  }

  private drawFlash(g: Graphics, dt: number) {
    this.flash = this.flash.filter((f) => (f.t -= dt) > 0);
    for (const f of this.flash) {
      const q = this.cam.project(f.p);
      const r = (0.5 - f.t) * 60 + 4;
      g.circle(q.x, q.y, r).stroke({ width: 2, color: 0xffffff, alpha: f.t * 2 });
    }
  }
}
