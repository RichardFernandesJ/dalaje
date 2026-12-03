import type { Vec3 } from '@ldv/shared';

/**
 * Catálogo de manobras (trajetorias_linhas.txt). Cada manobra é só uma TRAJETÓRIA-ALVO contínua: o ponto
 * de mira percorre o caminho e o controlador híbrido + a física levam a pipa até ele. Nada de teletransporte.
 *
 * Referencial da manobra (fixado no início): frente = direção horizontal carretel→pipa (para fora),
 * direita = frente girada 90° no sentido horário visto de cima, cima = +Z.
 */
export interface Frame {
  f: Vec3; // frente (horizontal, unitário)
  r: Vec3; // direita (horizontal, unitário)
}

export interface Offset { f: number; r: number; u: number } // metros no referencial da manobra

/** Contexto de uma manobra no instante de início (e atualizado a cada tick para as relativas ao adversário). */
export interface ManeuverContext {
  start: Vec3;
  frame: Frame;
  anchor: Vec3;
  /** Pipa do adversário (para aproximação, paralelo, cruzamento, contorno, mudança de lado). */
  opponent?: Vec3;
  /** Centro da zona estável (recuperação). */
  stableCenter: Vec3;
}

export type Category = 'reto' | 'curva' | 'circular' | 'ritmo' | 'posicionamento' | 'combinada';

export interface ManeuverDef {
  code: string;
  name: string;
  category: Category;
  /** Duração nominal (s). */
  duration: number;
  /** Posição-alvo no instante de progresso s ∈ [0,1] (já com o perfil de velocidade aplicado). */
  offset(s: number, ctx: ManeuverContext): Offset;
  /** Raio da curva (m), quando houver. */
  radius?: number;
  /** Perfil de velocidade ao longo do caminho: s' = profile(t/T). Padrão: linear. */
  profile?(t: number): number;
  /** Usa a puxada rápida no início (impulso). */
  quickPull?: boolean;
  /** Se verdadeiro, a mira é absoluta (relativa ao adversário/zona) e não a offset de `start`. */
  absolute?: boolean;
}

const sin = Math.sin, cos = Math.cos, PI = Math.PI;
const line = (f: number, r: number, u: number) => (s: number): Offset => ({ f: f * s, r: r * s, u: u * s });
/** Arco no plano horizontal, saindo na direção `dir` (+1 = esquerda/anti-horário, −1 = direita), `angle` rad. */
const arc = (R: number, angle: number, dir: 1 | -1, rise = 0) => (s: number): Offset => {
  const a = angle * s;
  return { f: R * sin(a), r: -dir * R * (1 - cos(a)), u: rise * s };
};

const ease = { in: (t: number) => t * t, out: (t: number) => 1 - (1 - t) * (1 - t), pause: (t: number) => (t < 0.35 ? t * 0.4 : t < 0.55 ? 0.14 : 0.14 + (t - 0.55) * (0.86 / 0.45)), burst: (t: number) => Math.min(1, t * 3.2), alt: (t: number) => t + 0.12 * sin(t * PI * 6) };

function def(d: ManeuverDef): ManeuverDef {
  return d;
}

const add = (a: Offset, b: Offset): Offset => ({ f: a.f + b.f, r: a.r + b.r, u: a.u + b.u });
const combine = (code: string, name: string, a: ManeuverDef, b: ManeuverDef, duration = Math.max(a.duration, b.duration)): ManeuverDef => ({
  code, name, category: 'combinada', duration,
  offset: (s, c) => add(a.offset(s, c), b.offset(s, c)),
  radius: a.radius ?? b.radius,
});

// 1. Movimentos retos
const avanco = def({ code: 'R01', name: 'Avanço', category: 'reto', duration: 3, offset: line(10, 0, 0) });
const recuo = def({ code: 'R02', name: 'Recuo', category: 'reto', duration: 3, offset: line(-10, 0, 0) });
const subida = def({ code: 'R03', name: 'Subida', category: 'reto', duration: 3, offset: line(0, 0, 9) });
const descida = def({ code: 'R04', name: 'Descida', category: 'reto', duration: 3, offset: line(0, 0, -7) });
const travDir = def({ code: 'R05', name: 'Travessia esquerda-direita', category: 'reto', duration: 3.5, offset: line(0, 14, 0) });
const travEsq = def({ code: 'R06', name: 'Travessia direita-esquerda', category: 'reto', duration: 3.5, offset: line(0, -14, 0) });
const diagAsc = def({ code: 'R07', name: 'Diagonal ascendente', category: 'reto', duration: 3.5, offset: line(4, 10, 7) });
const diagDesc = def({ code: 'R08', name: 'Diagonal descendente', category: 'reto', duration: 3.5, offset: line(4, 10, -6) });
const parado = def({ code: 'R09', name: 'Parada/estacionário', category: 'reto', duration: 2, offset: () => ({ f: 0, r: 0, u: 0 }) });

// 2. Curvas e arcos
const curvaAbEsq = def({ code: 'C01', name: 'Curva aberta à esquerda', category: 'curva', duration: 4, radius: 14, offset: arc(14, PI / 2, 1) });
const curvaAbDir = def({ code: 'C02', name: 'Curva aberta à direita', category: 'curva', duration: 4, radius: 14, offset: arc(14, PI / 2, -1) });
const curvaFeEsq = def({ code: 'C03', name: 'Curva fechada à esquerda', category: 'curva', duration: 3, radius: 6, offset: arc(6, (2 * PI) / 3, 1) });
const curvaFeDir = def({ code: 'C04', name: 'Curva fechada à direita', category: 'curva', duration: 3, radius: 6, offset: arc(6, (2 * PI) / 3, -1) });
const arcoAsc = def({ code: 'C05', name: 'Arco ascendente', category: 'curva', duration: 4, radius: 12, offset: arc(12, PI / 2, -1, 7) });
const arcoDesc = def({ code: 'C06', name: 'Arco descendente', category: 'curva', duration: 4, radius: 12, offset: arc(12, PI / 2, -1, -6) });
const meiaVolta = def({ code: 'C07', name: 'Meia-volta', category: 'curva', duration: 4.5, radius: 7, offset: arc(7, PI, 1) });
const curvaS = def({ code: 'C08', name: 'Curva em S', category: 'curva', duration: 5, radius: 9, offset: (s) => ({ f: 18 * s, r: 7 * sin(2 * PI * s), u: 0 }) });

// 3. Circulares (círculo completo que começa e termina no ponto inicial)
const circ = (R: number, dir: 1 | -1, rise = 0) => (s: number): Offset => ({ f: R * sin(2 * PI * s), r: -dir * R * (1 - cos(2 * PI * s)), u: rise * s });
const circEsq = def({ code: 'O01', name: 'Círculo à esquerda', category: 'circular', duration: 6, radius: 7, offset: circ(7, 1) });
const circDir = def({ code: 'O02', name: 'Círculo à direita', category: 'circular', duration: 6, radius: 7, offset: circ(7, -1) });
const espAsc = def({ code: 'O03', name: 'Espiral ascendente', category: 'circular', duration: 8, radius: 7, offset: (s) => ({ ...circ(7 - 2 * s, -1)(s), u: 9 * s }) });
const espDesc = def({ code: 'O04', name: 'Espiral descendente', category: 'circular', duration: 8, radius: 7, offset: (s) => ({ ...circ(7 - 2 * s, -1)(s), u: -7 * s }) });
const orbitaAmpla = def({ code: 'O05', name: 'Órbita ampla', category: 'circular', duration: 9, radius: 12, offset: circ(12, -1) });
const orbitaComp = def({ code: 'O06', name: 'Órbita compacta', category: 'circular', duration: 4.5, radius: 4.5, offset: circ(4.5, -1) });
const oitoH = def({ code: 'O07', name: 'Oito horizontal', category: 'circular', duration: 9, radius: 6, offset: (s) => ({ f: 6 * sin(2 * PI * s) , r: 6 * sin(4 * PI * s) * 0.9, u: 0 }) });
const oitoV = def({ code: 'O08', name: 'Oito vertical', category: 'circular', duration: 9, radius: 5, offset: (s) => ({ f: 0, r: 5 * sin(2 * PI * s), u: 3.5 * sin(4 * PI * s) }) });

// 4. Mudanças de ritmo: o mesmo caminho (avanço) com perfis de velocidade distintos
const rhythm = (code: string, name: string, profile: (t: number) => number, duration = 4, quickPull = false): ManeuverDef =>
  ({ code, name, category: 'ritmo', duration, offset: line(12, 0, 0), profile, quickPull });
const aceleracao = rhythm('T01', 'Aceleração', ease.in);
const desaceleracao = rhythm('T02', 'Desaceleração', ease.out);
const impulso = rhythm('T03', 'Impulso curto', ease.burst, 2.5, true);
const pausa = rhythm('T04', 'Pausa de controle', ease.pause, 4);
const retomada = rhythm('T05', 'Retomada', (t) => (t < 0.4 ? 0.03 * t : 0.012 + (t - 0.4) * (0.988 / 0.6)), 4);
const alternancia = rhythm('T06', 'Alternância', ease.alt, 6);

// 5. Posicionamento (relativas ao adversário/zona): s=0 → posição inicial, s=1 → destino relativo
const toward = (ctx: ManeuverContext, dest: Vec3, s: number): Offset => {
  const d = { x: dest.x - ctx.start.x, y: dest.y - ctx.start.y, z: dest.z - ctx.start.z };
  const f = ctx.frame;
  return { f: (d.x * f.f.x + d.y * f.f.y) * s, r: (d.x * f.r.x + d.y * f.r.y) * s, u: d.z * s };
};
const aproximacao = def({ code: 'P01', name: 'Aproximação', category: 'posicionamento', duration: 4, absolute: true, offset: (s, c) => toward(c, c.opponent ? { x: c.opponent.x, y: c.opponent.y, z: c.opponent.z + 1.5 } : c.start, s * 0.8) });
const afastamento = def({ code: 'P02', name: 'Afastamento', category: 'posicionamento', duration: 4, absolute: true, offset: (s, c) => {
  const o = c.opponent ?? c.start;
  const away = { x: c.start.x - o.x, y: c.start.y - o.y, z: 0 };
  const l = Math.hypot(away.x, away.y) || 1;
  return toward(c, { x: c.start.x + (away.x / l) * 10, y: c.start.y + (away.y / l) * 10, z: c.start.z + 2 }, s);
} });
const paralelo = def({ code: 'P03', name: 'Deslocamento paralelo', category: 'posicionamento', duration: 6, absolute: true, offset: (s, c) => toward(c, c.opponent ? { x: c.opponent.x - 5 * c.frame.r.x, y: c.opponent.y - 5 * c.frame.r.y, z: c.opponent.z } : c.start, Math.min(1, s * 2)) });
const cruzamento = def({ code: 'P04', name: 'Cruzamento de trajetórias', category: 'posicionamento', duration: 5, absolute: true, offset: (s, c) => {
  const o = c.opponent ?? c.start;
  // atravessa o caminho do adversário: vai até o lado oposto dele
  const side = Math.sign((c.start.x - o.x) * c.frame.r.x + (c.start.y - o.y) * c.frame.r.y) || 1;
  return toward(c, { x: o.x - side * 6 * c.frame.r.x, y: o.y - side * 6 * c.frame.r.y, z: o.z + 1 }, s);
} });
const contorno = def({ code: 'P05', name: 'Contorno', category: 'posicionamento', duration: 7, radius: 8, absolute: true, offset: (s, c) => {
  const o = c.opponent ?? c.start;
  const a0 = Math.atan2(c.start.y - o.y, c.start.x - o.x), R = 8;
  const a = a0 + PI * s;
  return toward(c, { x: o.x + R * cos(a), y: o.y + R * sin(a), z: o.z + 2 }, 1 * Math.min(1, s * 3) + 0 * s);
} });
const mudancaLado = def({ code: 'P06', name: 'Mudança de lado', category: 'posicionamento', duration: 5, absolute: true, offset: (s, c) => {
  const o = c.opponent ?? c.start;
  const rel = (c.start.x - o.x) * c.frame.r.x + (c.start.y - o.y) * c.frame.r.y;
  return toward(c, { x: o.x - Math.sign(rel || 1) * 5 * c.frame.r.x, y: o.y - Math.sign(rel || 1) * 5 * c.frame.r.y, z: o.z + 3 }, s);
} });
const ganhoAltitude = def({ code: 'P07', name: 'Ganho de altitude', category: 'posicionamento', duration: 4, offset: line(0, 0, 10) });
const recuperacao = def({ code: 'P08', name: 'Recuperação de posição', category: 'posicionamento', duration: 5, absolute: true, offset: (s, c) => toward(c, c.stableCenter, s) });

// 6. Combinadas
const combinadas = [
  combine('K01', 'Avanço + subida', avanco, subida),
  combine('K02', 'Avanço + curva à esquerda', avanco, curvaAbEsq),
  combine('K03', 'Avanço + curva à direita', avanco, curvaAbDir),
  combine('K04', 'Recuo + descida', recuo, descida),
  combine('K05', 'Curva em S + subida', curvaS, subida),
  combine('K06', 'Meia-volta + afastamento', meiaVolta, { ...afastamento, offset: line(4, 0, 0) }),
  combine('K07', 'Espiral + saída em diagonal', espAsc, { ...diagAsc, offset: (s) => ({ f: 5 * s * s, r: 7 * s * s, u: 0 }) }, 8),
  combine('K08', 'Oito + estabilização', oitoH, { ...recuperacao, offset: () => ({ f: 0, r: 0, u: 0 }) }, 9),
  combine('K09', 'Aproximação + deslocamento lateral', aproximacao, travDir),
  combine('K10', 'Deslocamento lateral + subida', travDir, subida),
];

export const MANEUVERS: ManeuverDef[] = [
  avanco, recuo, subida, descida, travDir, travEsq, diagAsc, diagDesc, parado,
  curvaAbEsq, curvaAbDir, curvaFeEsq, curvaFeDir, arcoAsc, arcoDesc, meiaVolta, curvaS,
  circEsq, circDir, espAsc, espDesc, orbitaAmpla, orbitaComp, oitoH, oitoV,
  aceleracao, desaceleracao, impulso, pausa, retomada, alternancia,
  aproximacao, afastamento, paralelo, cruzamento, contorno, mudancaLado, ganhoAltitude, recuperacao,
  ...combinadas,
];

export const MANEUVER_BY_CODE = new Map(MANEUVERS.map((m) => [m.code, m]));

/** Manobras do escopo do primeiro protótipo (§11 do catálogo). */
export const PROTOTYPE_SCOPE = ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'C01', 'C02', 'C03', 'C04', 'C07', 'C08', 'O01', 'O02', 'O03', 'T01', 'T02', 'P04', 'P08'];

export function getManeuver(code: string): ManeuverDef {
  const m = MANEUVER_BY_CODE.get(code);
  if (!m) throw new Error(`Manobra desconhecida: ${code}`);
  return m;
}

