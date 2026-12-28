import { describe, expect, it } from 'vitest';
import { gooPath, mix, neck, part } from './goo';

const area = (d: string) => {
  const p = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
  const [p1, , , p3, p4, , , p2] = p;
  const q = [p1!, p3!, p4!, p2!];
  return q.reduce((s, [x, y], i) => { const [u, w] = q[(i + 1) % 4]!; return s + x * w - u * y; }, 0);
};

describe('metaballs', () => {
  const a = { x: 0, y: 0, r: 10 };
  it('joins balls that touch or are close, and lets go beyond the reach', () => {
    expect(neck(a, { x: 22, y: 0, r: 10 })).toMatch(/^M.*Z$/);
    expect(neck(a, { x: 15, y: 0, r: 10 })).toMatch(/^M.*Z$/);
    expect(neck(a, { x: 60, y: 0, r: 10 })).toBe('');
    expect(neck(a, { x: 60, y: 0, r: 10 }, 50)).not.toBe('');
  });
  it('draws nothing extra for a ball inside another, an empty ball or the same place', () => {
    expect(neck(a, { x: 2, y: 0, r: 3 })).toBe('');
    expect(neck(a, { x: 12, y: 0, r: 0 })).toBe('');
    expect(neck(a, { ...a })).toBe('');
  });
  it('never yields a broken number', () => {
    for (let x = 0; x < 40; x += 0.5) for (const r of [0, 0.01, 4, 10, 30]) {
      expect(gooPath([a, { x, y: x / 3, r }])).not.toMatch(/NaN|Infinity/);
    }
  });
  it('winds the same way in every direction, so joined parts leave no holes', () => {
    for (let k = 0; k < 12; k++) {
      const t = (k * Math.PI) / 6;
      expect(area(neck(a, { x: 24 * Math.cos(t), y: 24 * Math.sin(t), r: 8 }))).toBeLessThan(0);
    }
  });
  it('splits time into parts', () => {
    expect([part(0.1, 0.2, 0.6), part(0.4, 0.2, 0.6), part(0.9, 0.2, 0.6)].map((v) => Math.round(v * 10) / 10)).toEqual([0, 0.5, 1]);
    expect(mix(10, 20, 0.5)).toBe(15);
  });
});
