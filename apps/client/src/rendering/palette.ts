/** Paleta do pixel art: poucas cores fortes, contornos escuros. */
export const PAL = {
  skyTop: 0x5fb4e8,
  skyBottom: 0xbfe6f5,
  grassA: 0x4f9f43,
  grassB: 0x468f3b,
  grassEdge: 0x2f6b2c,
  plazaA: 0xc4bba6,
  plazaB: 0xb5ab95,
  road: 0x6b6f78,
  roadMark: 0xd8d2a0,
  wallLight: 0xf0e0b4,
  wallDark: 0xcfb982,
  wallShadow: 0xa8935f,
  roofLight: 0xc4492f,
  roofDark: 0x96341f,
  door: 0x6a4228,
  window: 0x7ec8e8,
  trunk: 0x6b4a2b,
  leafLight: 0x3f9a3a,
  leafDark: 0x2b7430,
  water: 0x5aa9e0,
  stone: 0x9a9384,
  outline: 0x1e2230,
  shadow: 0x10281a,
  skin: 0xf2c79b,
  p1: 0xff5a3c,
  p1Dark: 0xb02c18,
  p2: 0x3c8cff,
  p2Dark: 0x1b4fb0,
  spark: 0xffe27a,
  sparkHot: 0xffffff,
  wind: 0xffffff,
} as const;

export const PLAYER_COLORS = [
  { main: PAL.p1, dark: PAL.p1Dark, line: 0xffd7cf },
  { main: PAL.p2, dark: PAL.p2Dark, line: 0xd3e6ff },
];

export function lerpColor(a: number, b: number, t: number): number {
  const k = Math.min(1, Math.max(0, t));
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return ((ar + (br - ar) * k) << 16) | ((ag + (bg - ag) * k) << 8) | (ab + (bb - ab) * k) | 0;
}
