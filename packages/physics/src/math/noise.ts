/** Ruído de valor determinístico (4D: x,y,z,t) em [-1,1]. Mesmo seed => mesmo vento no servidor e testes. */
function hash(ix: number, iy: number, iz: number, it: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 2147483647) ^ Math.imul(it, 1274126177) ^ Math.imul(seed | 0, 1013904223);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

const fade = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function noise4(x: number, y: number, z: number, t: number, seed = 0): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z), t0 = Math.floor(t);
  const fx = fade(x - x0), fy = fade(y - y0), fz = fade(z - z0), ft = fade(t - t0);
  const c = (dx: number, dy: number, dz: number, dt: number) => hash(x0 + dx, y0 + dy, z0 + dz, t0 + dt, seed);
  const layer = (dt: number) =>
    lerp(
      lerp(lerp(c(0, 0, 0, dt), c(1, 0, 0, dt), fx), lerp(c(0, 1, 0, dt), c(1, 1, 0, dt), fx), fy),
      lerp(lerp(c(0, 0, 1, dt), c(1, 0, 1, dt), fx), lerp(c(0, 1, 1, dt), c(1, 1, 1, dt), fx), fy),
      fz,
    );
  return lerp(layer(0), layer(1), ft);
}

export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0 || 1e-9)));
  return t * t * (3 - 2 * t);
};

export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
