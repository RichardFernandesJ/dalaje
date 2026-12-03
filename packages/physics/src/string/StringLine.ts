import type { Vec3 } from '@ldv/shared';
import type { LineConfig, WorldConfig } from '../config/index';
import { clamp } from '../math/index';
import type { LineForceSource } from '../kite/tether';

type WindSampler = (p: Vec3) => Vec3;

/**
 * StringPhysics — linha como cadeia de partículas com XPBD (Extended Position Based Dynamics).
 *
 *  Partículas 0..n-1. A 0 é o carretel (cinemática), a n-1 é a pipa (cinemática; a força de volta
 *  sobre a pipa é a reação das restrições, F = λ ∇C / h²).
 *  Restrições:
 *    - distância (unilateral: só atua quando esticada): C = |x_i − x_{i+1}| − ℓ_i,  compliance α = ℓ_i/EA
 *    - flexão   (unilateral): C = |x_{i+2} − x_i| − κ(ℓ_i+ℓ_{i+1}),  compliance = bendCompliance
 *  XPBD: Δλ = (−C − α̃ λ)/(Σ w|∇C|² + α̃),  α̃ = α/h²,  Δx_i = w_i ∇_i C Δλ.
 *  Subpassos pequenos (o chamador fornece h). Distâncias: solve tridiagonal direto por iteração;
 *  flexão: Gauss-Seidel (ida e volta). `iterations` repete o ciclo (re-linearização).
 *  Tensão do segmento: T = −λ/h² (N).
 *
 *  Comprimento liberado: segmentos de comprimento-alvo ℓ; o primeiro (junto ao carretel) varia entre
 *  0,5ℓ e 1,5ℓ. Ao recolher/soltar partículas são removidas/inseridas ali, como num carretel real.
 */
export class StringLine implements LineForceSource {
  readonly cap: number;
  count = 0;
  firstLen = 0;
  private x: Float64Array;
  private xp: Float64Array;
  private v: Float64Array;
  private f: Float64Array;
  private lam: Float64Array; // por segmento (distância)
  private lamB: Float64Array; // por trio (flexão)
  private tA: Float64Array; // rascunho do solver tridiagonal
  private tB: Float64Array;
  private tC: Float64Array;
  private tR: Float64Array;
  private tU: Float64Array;
  private nx: Float64Array;
  private ny: Float64Array;
  private nz: Float64Array;
  private act: Uint8Array;
  /** Tensão de cada segmento no último passo (N). */
  segmentTension: Float64Array;
  /** Desgaste acumulado e integridade por segmento (usados pelo CuttingSystem na Etapa 4). */
  wear: Float64Array;
  /** Dano acumulado por sobrecarga de tração (fração de integridade). */
  overload: Float64Array;
  integrity: Float64Array;
  /** Tensão filtrada (N), usada na sobrecarga para ignorar picos numéricos de um subpasso. */
  smoothTension: Float64Array;
  /** Segmento rompido (-1 = intacta). */
  cutIndex = -1;
  collisionRadius: number;

  tension = 0; // módulo da força sobre a pipa no último passo
  maxTension = 0; // maior tensão entre segmentos
  broken = false;
  /** Constante de tempo do filtro de tensão (s); o CombatConfig ajusta. */
  smoothingS = 0.03;
  private rest: number;

  constructor(public anchor: Vec3, public cfg: LineConfig, private world: WorldConfig, kiteStart: Vec3, public id = 0) {
    this.collisionRadius = cfg.collisionRadius;
    this.rest = cfg.segmentLength;
    this.cap = Math.ceil(cfg.totalLength / cfg.segmentLength) + 4;
    const c3 = this.cap * 3;
    this.x = new Float64Array(c3);
    this.xp = new Float64Array(c3);
    this.v = new Float64Array(c3);
    this.f = new Float64Array(c3);
    this.lam = new Float64Array(this.cap);
    this.lamB = new Float64Array(this.cap);
    this.tA = new Float64Array(this.cap);
    this.tB = new Float64Array(this.cap);
    this.tC = new Float64Array(this.cap);
    this.tR = new Float64Array(this.cap);
    this.tU = new Float64Array(this.cap);
    this.nx = new Float64Array(this.cap);
    this.ny = new Float64Array(this.cap);
    this.nz = new Float64Array(this.cap);
    this.act = new Uint8Array(this.cap);
    this.segmentTension = new Float64Array(this.cap);
    this.wear = new Float64Array(this.cap);
    this.integrity = new Float64Array(this.cap).fill(1);
    this.overload = new Float64Array(this.cap);
    this.smoothTension = new Float64Array(this.cap);
    this.layout(kiteStart, cfg.initialLength);
  }

  get releasedLength(): number {
    return this.firstLen + (this.count - 2) * this.rest;
  }
  get totalLength(): number {
    return this.cfg.totalLength;
  }
  get particleCount(): number {
    return this.count;
  }
  /** Massa de um segmento (kg). */
  segmentMass(i: number): number {
    return this.cfg.linearDensity * this.segRest(i);
  }
  segRest(i: number): number {
    return i === 0 ? this.firstLen : this.rest;
  }
  position(i: number, out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
    out.x = this.x[3 * i]!;
    out.y = this.x[3 * i + 1]!;
    out.z = this.x[3 * i + 2]!;
    return out;
  }
  positions(): Vec3[] {
    return Array.from({ length: this.count }, (_, i) => this.position(i));
  }

  /** Distribui as partículas em parábola entre carretel e pipa, já com a "barriga" do comprimento liberado. */
  private layout(kite: Vec3, released: number) {
    const L = clamp(released, this.cfg.minLength, this.cfg.totalLength);
    const l = this.rest;
    this.count = Math.max(2, Math.floor((L - 0.5 * l) / l) + 2);
    this.firstLen = L - (this.count - 2) * l;
    const a = this.anchor;
    const chord = Math.hypot(kite.x - a.x, kite.y - a.y, kite.z - a.z);
    const sag = L > chord ? Math.sqrt((3 * chord * (L - chord)) / 8) : 0;
    // posição normalizada de cada partícula pelo comprimento de arco aproximado
    for (let i = 0; i < this.count; i++) {
      const s = i === 0 ? 0 : i === this.count - 1 ? 1 : (this.firstLen + (i - 1) * l) / L;
      const k = 3 * i;
      this.x[k] = a.x + (kite.x - a.x) * s;
      this.x[k + 1] = a.y + (kite.y - a.y) * s;
      this.x[k + 2] = Math.max(this.world.groundZ, a.z + (kite.z - a.z) * s - sag * 4 * s * (1 - s));
      this.v[k] = this.v[k + 1] = this.v[k + 2] = 0;
    }
  }

  reel(rate: number, dt: number): void {
    this.reelBy(rate * this.cfg.reelSpeed, dt);
  }

  /** Recolhe (+) ou solta (−) `mps` metros por segundo, limitado a [minLength, totalLength]. */
  reelBy(mps: number, dt: number): void {
    const target = clamp(this.releasedLength - mps * dt, this.cfg.minLength, this.cfg.totalLength);
    this.firstLen += target - this.releasedLength;
    while (this.firstLen < 0.5 * this.rest && this.count > 2) this.removeFirst();
    while (this.firstLen > 1.5 * this.rest && this.count < this.cap) this.insertFirst();
    this.firstLen = Math.max(this.firstLen, 1e-3);
  }

  private segArrays() {
    return [this.wear, this.overload, this.integrity, this.segmentTension, this.smoothTension];
  }

  private shift(arr: Float64Array, stride: number, from: number, to: number, n: number) {
    arr.copyWithin(to * stride, from * stride, (from + n) * stride);
  }

  private insertFirst() {
    const n = this.count;
    this.shift(this.x, 3, 1, 2, n - 1);
    this.shift(this.v, 3, 1, 2, n - 1);
    for (const a of this.segArrays()) this.shift(a, 1, 1, 2, n - 1);
    const t = (this.firstLen - this.rest) / this.firstLen;
    for (let c = 0; c < 3; c++) {
      this.x[3 + c] = this.x[c]! + (this.x[6 + c]! - this.x[c]!) * t;
      this.v[3 + c] = 0.5 * (this.v[c]! + this.v[6 + c]!);
    }
    this.wear[1] = this.wear[0]!;
    this.overload[1] = this.overload[0]!;
    this.integrity[1] = this.integrity[0]!;
    this.smoothTension[1] = this.smoothTension[0]!;
    if (this.cutIndex > 0) this.cutIndex++;
    this.firstLen -= this.rest;
    this.count++;
  }

  private removeFirst() {
    const n = this.count;
    this.shift(this.x, 3, 2, 1, n - 2);
    this.shift(this.v, 3, 2, 1, n - 2);
    for (const a of this.segArrays()) this.shift(a, 1, 2, 1, n - 2);
    if (this.cutIndex > 0) this.cutIndex = Math.max(0, this.cutIndex - 1);
    this.firstLen += this.rest;
    this.count--;
  }

  /** Um subpasso de tamanho h. Devolve a força da linha sobre a pipa (N). */
  step(h: number, kitePos: Vec3, kiteVel: Vec3, wind: WindSampler): Vec3 {
    const n = this.count;
    const cfg = this.cfg;
    const g = this.world.gravity;
    const x = this.x, xp = this.xp, v = this.v, f = this.f;

    // extremidades cinemáticas
    x[0] = this.anchor.x; x[1] = this.anchor.y; x[2] = this.anchor.z;
    v[0] = v[1] = v[2] = 0;
    const e = 3 * (n - 1);
    x[e] = kitePos.x; x[e + 1] = kitePos.y; x[e + 2] = kitePos.z;
    v[e] = kiteVel.x; v[e + 1] = kiteVel.y; v[e + 2] = kiteVel.z;

    // força aerodinâmica transversal por segmento (½ ρ Cd d ℓ |v_n| v_n)
    f.fill(0, 0, 3 * n);
    for (let i = 0; i < n - 1; i++) {
      const a = 3 * i, b = 3 * (i + 1);
      const tx = x[b]! - x[a]!, ty = x[b + 1]! - x[a + 1]!, tz = x[b + 2]! - x[a + 2]!;
      const len = Math.hypot(tx, ty, tz);
      if (len < 1e-9) continue;
      const ux = tx / len, uy = ty / len, uz = tz / len;
      const mid = { x: 0.5 * (x[a]! + x[b]!), y: 0.5 * (x[a + 1]! + x[b + 1]!), z: 0.5 * (x[a + 2]! + x[b + 2]!) };
      const w = wind(mid);
      let rx = 0.5 * (v[a]! + v[b]!) - w.x, ry = 0.5 * (v[a + 1]! + v[b + 1]!) - w.y, rz = 0.5 * (v[a + 2]! + v[b + 2]!) - w.z;
      const along = rx * ux + ry * uy + rz * uz;
      rx -= along * ux; ry -= along * uy; rz -= along * uz;
      const sp = Math.hypot(rx, ry, rz);
      const k = -0.5 * this.world.airDensity * cfg.dragCoefficient * cfg.diameter * this.segRest(i) * sp * 0.5;
      for (const idx of [a, b]) {
        f[idx] = f[idx]! + k * rx;
        f[idx + 1] = f[idx + 1]! + k * ry;
        f[idx + 2] = f[idx + 2]! + k * rz;
      }
    }

    // massas e predição (partículas internas)
    const damp = Math.exp(-cfg.damping * h);
    for (let i = 1; i < n - 1; i++) {
      const m = 0.5 * cfg.linearDensity * (this.segRest(i - 1) + this.segRest(i));
      const k = 3 * i;
      v[k] = (v[k]! + (f[k]! / m) * h) * damp;
      v[k + 1] = (v[k + 1]! + (f[k + 1]! / m) * h) * damp;
      v[k + 2] = (v[k + 2]! + (f[k + 2]! / m - g) * h) * damp;
    }
    for (let i = 0; i < n; i++) {
      const k = 3 * i;
      const dyn = i > 0 && i < n - 1;
      xp[k] = x[k]! + (dyn ? v[k]! * h : 0);
      xp[k + 1] = x[k + 1]! + (dyn ? v[k + 1]! * h : 0);
      xp[k + 2] = x[k + 2]! + (dyn ? v[k + 2]! * h : 0);
    }

    const invM = (i: number) => (i === 0 || i === n - 1 ? 0 : 1 / (0.5 * cfg.linearDensity * (this.segRest(i - 1) + this.segRest(i))));
    this.lam.fill(0, 0, n);
    this.lamB.fill(0, 0, n);
    const h2 = h * h;

    /**
     * Restrições de distância resolvidas de uma vez (sistema tridiagonal, algoritmo de Thomas).
     * Em uma corda longa, Gauss-Seidel propaga a rigidez 1 segmento por iteração e deixa a linha
     * "de borracha"; o solve direto de (J W Jᵀ + α̃) Δλ = −C − α̃ λ torna a rigidez axial independente
     * do número de partículas. Restrições unilaterais: ativas se esticadas ou se já puxavam (λ < 0).
     */
    const m = n - 1; // segmentos
    const A = this.tA, B = this.tB, Cc = this.tC, R = this.tR, U = this.tU;
    const solveChain = () => {
      const nx = this.nx, ny = this.ny, nz = this.nz;
      for (let i = 0; i < m; i++) {
        const a = 3 * i, b = 3 * (i + 1);
        const dx = xp[a]! - xp[b]!, dy = xp[a + 1]! - xp[b + 1]!, dz = xp[a + 2]! - xp[b + 2]!;
        const d = Math.hypot(dx, dy, dz);
        const r = this.segRest(i);
        const Ci = d - r;
        const active = i !== this.cutIndex && d > 1e-12 && (Ci > 0 || this.lam[i]! < 0);
        if (!active) {
          nx[i] = ny[i] = nz[i] = 0;
          B[i] = 1; R[i] = 0; this.act[i] = 0;
          continue;
        }
        nx[i] = dx / d; ny[i] = dy / d; nz[i] = dz / d;
        const alpha = (r / (cfg.axialStiffness * this.integrityStiffness(i))) / h2;
        B[i] = invM(i) + invM(i + 1) + alpha;
        R[i] = -Ci - alpha * this.lam[i]!;
        this.act[i] = 1;
      }
      for (let i = 0; i < m - 1; i++) {
        // acoplamento pela partícula i+1:  w · (−n_i · n_{i+1})
        const off = this.act[i]! && this.act[i + 1]! ? -invM(i + 1) * (nx[i]! * nx[i + 1]! + ny[i]! * ny[i + 1]! + nz[i]! * nz[i + 1]!) : 0;
        Cc[i] = off;
        A[i + 1] = off;
      }
      A[0] = 0;
      Cc[m - 1] = 0;
      // Thomas
      U[0] = Cc[0]! / B[0]!;
      R[0] = R[0]! / B[0]!;
      for (let i = 1; i < m; i++) {
        const den = B[i]! - A[i]! * U[i - 1]!;
        U[i] = Cc[i]! / den;
        R[i] = (R[i]! - A[i]! * R[i - 1]!) / den;
      }
      for (let i = m - 2; i >= 0; i--) R[i] = R[i]! - U[i]! * R[i + 1]!;
      // limita λ ≤ 0 (a linha só puxa) e aplica as correções de posição
      for (let i = 0; i < m; i++) {
        if (!this.act[i]) continue;
        let dl = R[i]!;
        if (this.lam[i]! + dl > 0) dl = -this.lam[i]!;
        this.lam[i] = this.lam[i]! + dl;
        const wa = invM(i), wb = invM(i + 1);
        const a = 3 * i, b = 3 * (i + 1);
        xp[a] = xp[a]! + wa * nx[i]! * dl; xp[a + 1] = xp[a + 1]! + wa * ny[i]! * dl; xp[a + 2] = xp[a + 2]! + wa * nz[i]! * dl;
        xp[b] = xp[b]! - wb * nx[i]! * dl; xp[b + 1] = xp[b + 1]! - wb * ny[i]! * dl; xp[b + 2] = xp[b + 2]! - wb * nz[i]! * dl;
      }
    };

    const solveBend = (i: number) => {
      if (this.cutIndex >= 0 && (i === this.cutIndex || i === this.cutIndex - 1)) return;
      const a = 3 * i, c = 3 * (i + 2);
      const dx = xp[a]! - xp[c]!, dy = xp[a + 1]! - xp[c + 1]!, dz = xp[a + 2]! - xp[c + 2]!;
      const d = Math.hypot(dx, dy, dz);
      const r = cfg.bendStraightness * (this.segRest(i) + this.segRest(i + 1));
      const C = d - r;
      if (C >= 0 || d < 1e-12) return; // só resiste a dobrar demais (corda encurtada)
      const wa = invM(i), wc = invM(i + 2);
      const ws = wa + wc;
      if (ws === 0) return;
      const alpha = cfg.bendCompliance / h2;
      const dl = (-C - alpha * this.lamB[i]!) / (ws + alpha);
      this.lamB[i] = this.lamB[i]! + dl;
      const nx = dx / d, ny = dy / d, nz = dz / d;
      xp[a] = xp[a]! + wa * nx * dl; xp[a + 1] = xp[a + 1]! + wa * ny * dl; xp[a + 2] = xp[a + 2]! + wa * nz * dl;
      xp[c] = xp[c]! - wc * nx * dl; xp[c + 1] = xp[c + 1]! - wc * ny * dl; xp[c + 2] = xp[c + 2]! - wc * nz * dl;
    };

    for (let it = 0; it < cfg.iterations; it++) {
      solveChain();
      for (let i = 0; i < n - 2; i++) solveBend(i);
      for (let i = n - 3; i >= 0; i--) solveBend(i);
      // chão
      for (let i = 1; i < n - 1; i++) if (xp[3 * i + 2]! < this.world.groundZ) xp[3 * i + 2] = this.world.groundZ;
    }

    // velocidades e posições
    for (let i = 1; i < n - 1; i++) {
      const k = 3 * i;
      v[k] = (xp[k]! - x[k]!) / h;
      v[k + 1] = (xp[k + 1]! - x[k + 1]!) / h;
      v[k + 2] = (xp[k + 2]! - x[k + 2]!) / h;
      if (xp[k + 2]! <= this.world.groundZ + 1e-9) {
        const fr = Math.max(0, 1 - cfg.groundFriction * h);
        v[k] = v[k]! * fr; v[k + 1] = v[k + 1]! * fr;
        if (v[k + 2]! < 0) v[k + 2] = 0;
        xp[k] = x[k]! + v[k]! * h; xp[k + 1] = x[k + 1]! + v[k + 1]! * h;
      }
      x[k] = xp[k]!; x[k + 1] = xp[k + 1]!; x[k + 2] = xp[k + 2]!;
    }

    // tensões e força de reação sobre a pipa
    this.maxTension = 0;
    for (let i = 0; i < n - 1; i++) {
      const t = Math.max(0, -this.lam[i]! / h2);
      this.segmentTension[i] = t;
      if (t > this.maxTension) this.maxTension = t;
    }
    const kS = 1 - Math.exp(-h / Math.max(this.smoothingS, 1e-6));
    for (let i = 0; i < n - 1; i++) this.smoothTension[i] = this.smoothTension[i]! + kS * (this.segmentTension[i]! - this.smoothTension[i]!);
    // última restrição de distância: ∇_kite C = (x_kite − x_prev)/|…|, força = λ ∇C / h²
    const p = 3 * (n - 2);
    let fx = 0, fy = 0, fz = 0;
    {
      const dx = x[e]! - x[p]!, dy = x[e + 1]! - x[p + 1]!, dz = x[e + 2]! - x[p + 2]!;
      const d = Math.hypot(dx, dy, dz);
      if (d > 1e-12) {
        const s = this.lam[n - 2]! / h2 / d;
        fx += s * dx; fy += s * dy; fz += s * dz;
      }
    }
    if (n >= 3) {
      const q = 3 * (n - 3);
      const dx = x[e]! - x[q]!, dy = x[e + 1]! - x[q + 1]!, dz = x[e + 2]! - x[q + 2]!;
      const d = Math.hypot(dx, dy, dz);
      if (d > 1e-12) {
        const s = this.lamB[n - 3]! / h2 / d;
        fx += s * dx; fy += s * dy; fz += s * dz;
      }
    }
    if (this.broken) {
      this.tension = 0;
      return { x: 0, y: 0, z: 0 };
    }
    this.tension = Math.hypot(fx, fy, fz);
    return { x: fx, y: fy, z: fz };
  }

  /** Rompe a linha no segmento `i`: as duas metades ficam livres e a pipa deixa de receber força. */
  cutAt(i: number): void {
    this.cutIndex = clamp(i, 0, this.count - 2);
    this.broken = true;
    this.segmentTension[this.cutIndex] = 0;
    this.smoothTension[this.cutIndex] = 0;
  }

  // --- interface de colisão (CollisionBody) ---
  velocity(i: number, out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
    out.x = this.v[3 * i]!;
    out.y = this.v[3 * i + 1]!;
    out.z = this.v[3 * i + 2]!;
    return out;
  }
  invMass(i: number): number {
    return i === 0 || i === this.count - 1 ? 0 : 1 / (0.5 * this.cfg.linearDensity * (this.segRest(i - 1) + this.segRest(i)));
  }
  nudge(i: number, dx: number, dy: number, dz: number): void {
    this.x[3 * i] = this.x[3 * i]! + dx;
    this.x[3 * i + 1] = this.x[3 * i + 1]! + dy;
    this.x[3 * i + 2] = this.x[3 * i + 2]! + dz;
  }
  addVelocity(i: number, dx: number, dy: number, dz: number): void {
    this.v[3 * i] = this.v[3 * i]! + dx;
    this.v[3 * i + 1] = this.v[3 * i + 1]! + dy;
    this.v[3 * i + 2] = this.v[3 * i + 2]! + dz;
  }
  segmentActive(i: number): boolean {
    return i !== this.cutIndex;
  }

  /** Fator de rigidez por integridade (1 = intacta). Hook para o CuttingSystem (Etapa 4). */
  private integrityStiffness(_i: number): number {
    return 1;
  }
}
