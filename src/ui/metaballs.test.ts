import { describe, expect, it } from 'vitest';
import { capsule, circle, gooPath, melt, roundRect } from './metaballs';

const outlines = (path: string) => path.split('M').length - 1;
const numbers = (path: string) => (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe('merging shapes', () => {
  it('traces a circle at its real size', () => {
    const n = numbers(gooPath([circle(50, 50, 30)], 20, 100, 100, 2));
    expect(Math.min(...n)).toBeCloseTo(20, 0);
    expect(Math.max(...n)).toBeCloseTo(80, 0);
  });
  it('joins shapes that are close and leaves distant ones apart', () => {
    expect(outlines(gooPath([circle(30, 50, 20), circle(76, 50, 20)], 24, 110, 100))).toBe(1);
    expect(outlines(gooPath([circle(30, 50, 20), circle(120, 50, 20)], 24, 150, 100))).toBe(2);
  });
  it('closes every outline, also when a shape runs out of the box', () => {
    const path = gooPath([roundRect(-60, -60, 300, 120, 8), circle(40, 60, 30), capsule(10, 90, 90, 90, 5)], 30, 120, 100);
    expect(path).toMatch(/^(M[^MZ]+Z)+$/);
    expect(path).not.toMatch(/NaN|Infinity|undefined/);
  });
  it('is empty when there is nothing to draw', () => {
    expect(gooPath([], 20, 100, 100)).toBe('');
    expect(gooPath([circle(50, 50, -5)], 20, 100, 100)).toBe('');
  });
});

it('blends colours only between stretches', () => {
  expect(melt('to right', [{ color: 'red', from: 0, to: 40 }, { color: 'blue', from: 50, to: 90 }]))
    .toBe('linear-gradient(to right, red 0px 40px, blue 50px 90px)');
  expect(melt('to right', [{ color: 'red', from: 0, to: 40 }])).toBe('red');
  expect(melt('to bottom', [])).toBe('transparent');
});
