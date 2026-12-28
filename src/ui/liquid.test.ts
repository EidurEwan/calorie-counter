import { describe, expect, it } from 'vitest';
import { dropShapes, flowShapes, part } from './liquid';
import { gooPath, roundRect } from './metaballs';

const pieces = (d: string) => (d.match(/M/g) ?? []).length;

describe('liquid motion', () => {
  it('splits time into parts', () => {
    expect([part(0.1, 0.2, 0.6), part(0.4, 0.2, 0.6), part(0.9, 0.2, 0.6)].map((v) => Math.round(v * 10) / 10)).toEqual([0, 0.5, 1]);
  });
  it('sends a drop that ends as nothing and can always be drawn', () => {
    for (let t = 0; t <= 1; t += 0.05) {
      expect(gooPath(dropShapes({ x: 30, y: 300 }, { x: 60, y: 30 }, 20, t), 30, 100, 340, 3)).not.toMatch(/NaN|Infinity/);
    }
    expect(dropShapes({ x: 30, y: 300 }, { x: 60, y: 30 }, 20, 1)).toEqual([]);
  });
  it('flows from exactly one pill to exactly the other, tearing on the way', () => {
    const a = { x: 10, y: 10, w: 60, h: 32 }, b = { x: 250, y: 10, w: 60, h: 32 };
    const at = (t: number) => flowShapes(a, b, 16, roundRect, t);
    const inside = (t: number, x: number) => at(t).some((s) => s(x, 26) < 0);
    expect([inside(0, 12), inside(0, 252)]).toEqual([true, false]);
    expect([inside(1, 12), inside(1, 252), inside(1, 308)]).toEqual([false, true, true]);
    expect(Math.max(...[0.3, 0.4, 0.5, 0.6].map((t) => pieces(gooPath(at(t), 26, 320, 52, 3))))).toBeGreaterThan(1);
  });
});
