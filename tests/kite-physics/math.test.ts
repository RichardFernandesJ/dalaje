import { describe, expect, it } from 'vitest';
import { add, length, normalize, vec3 } from '@ldv/physics';
import { project } from '../../apps/client/src/camera/isometric';

describe('fundação', () => {
  it('matemática vetorial', () => {
    expect(length(vec3(3, 4, 0))).toBe(5);
    expect(length(normalize(vec3(0, 0, 9)))).toBeCloseTo(1);
    expect(add(vec3(1, 2, 3), vec3(1, 1, 1))).toEqual(vec3(2, 3, 4));
  });
  it('projeção isométrica: altura sobe na tela', () => {
    const base = project(vec3(2, 2, 0));
    const high = project(vec3(2, 2, 5));
    expect(high.x).toBe(base.x);
    expect(high.y).toBeLessThan(base.y);
  });
});
