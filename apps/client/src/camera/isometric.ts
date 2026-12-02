import type { Vec3 } from '@ldv/shared';

export interface ProjectionConfig {
  scale: number;
  heightScale: number;
}

export const DEFAULT_PROJECTION: ProjectionConfig = { scale: 16, heightScale: 16 };

/** screenX = (x - y) * scale ; screenY = (x + y) * scale * 0.5 - z * heightScale */
export function project(p: Vec3, cfg: ProjectionConfig = DEFAULT_PROJECTION): { x: number; y: number } {
  return {
    x: (p.x - p.y) * cfg.scale,
    y: (p.x + p.y) * cfg.scale * 0.5 - p.z * cfg.heightScale,
  };
}
