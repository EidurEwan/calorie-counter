import { describe, expect, it } from 'vitest';
import type { LogEntry } from '../types';
import { ARCH_LENGTH, archShapes, layoutArch, mixArch, STAGE, type Arch } from './arch';
import { gooPath } from '../ui/metaballs';

const day = (...kcal: number[]): LogEntry[] => kcal.map((k, i) => ({ id: `e${i}`, kind: 'quick', date: '2026-12-28', at: i, name: `Food ${i}`, kcal: k }));
const ids = (a: Arch) => a.balls.map((b) => b.id);

describe('foods on the arch', () => {
  it('puts each food at the middle of its share', () => {
    const { end, balls } = layoutArch(day(1000), 2000);
    expect(end).toBeCloseTo(ARCH_LENGTH / 2);
    expect(balls[0]!.at).toBeCloseTo(ARCH_LENGTH / 4);
  });
  it('gives more calories a larger ball', () => {
    const [small, large] = layoutArch(day(100, 600), 2000).balls;
    expect(large!.r).toBeGreaterThan(small!.r);
  });
  it('leaves out exercise and entries without calories', () => {
    const run: LogEntry = { id: 'run', kind: 'exercise', date: '2026-12-28', at: 9, name: 'Run', kcal: 300 };
    expect(ids(layoutArch([...day(500, 0), run], 2000))).toEqual(['e0']);
    expect(layoutArch([run], 2000)).toEqual({ end: 0, balls: [] });
  });
  it('fills the arch exactly when over target, also with no target at all', () => {
    expect(layoutArch(day(1500, 1500), 2000).end).toBeCloseTo(ARCH_LENGTH);
    expect(layoutArch(day(300), -50).end).toBeCloseTo(ARCH_LENGTH);
  });
  it('keeps the nine largest, in logged order', () => {
    expect(ids(layoutArch(day(10, 200, 300, 20, 400, 500, 600, 700, 800, 250, 260), 4000))).toEqual(['e1', 'e2', 'e4', 'e5', 'e6', 'e7', 'e8', 'e9', 'e10']);
  });
  it.each([[5, 5, 5, 900, 5, 5, 5], [900, 900, 900, 900, 900, 900, 900, 900, 900, 900], [3000], [5, 5, 5, 5]])('never overlaps or leaves the arch: %s', (...kcal) => {
    for (const room of [100, 2000, 50000]) {
      const { balls } = layoutArch(day(...kcal), room);
      balls.forEach((b, i) => {
        expect(b.at).toBeGreaterThanOrEqual(0);
        expect(b.at).toBeLessThanOrEqual(ARCH_LENGTH + 0.001);
        const last = balls[i - 1];
        if (last) expect(b.at - last.at).toBeGreaterThan(last.r + b.r + 0.99);
      });
    }
  });
});

describe('the arch in motion', () => {
  const before = layoutArch(day(400, 300), 2000), after = layoutArch(day(400, 300, 500), 2000);
  it('starts from the old day and ends on the new one', () => {
    expect(mixArch(before, after, 0).end).toBeCloseTo(before.end);
    expect(mixArch(before, after, 0).balls.at(-1)!.r).toBeCloseTo(0);
    const done = mixArch(before, after, 1);
    expect(done.end).toBeCloseTo(after.end);
    done.balls.forEach((b, i) => expect(b.r).toBeCloseTo(after.balls[i]!.r));
  });
  it('shrinks a deleted food away', () => {
    expect(mixArch(after, before, 0.5).balls.find((b) => b.id === 'e2')).toMatchObject({ leaving: true });
    expect(mixArch(after, before, 1).balls.find((b) => b.id === 'e2')!.r).toBeCloseTo(0);
  });
  it('can always be drawn', () => {
    for (const t of [0, 0.01, 0.3, 0.7, 1]) {
      for (const [from, to] of [[before, after], [after, before], [layoutArch([], 2000), after]] as [Arch, Arch][]) {
        expect(gooPath(archShapes(mixArch(from, to, t)), 20, STAGE.w, STAGE.h)).not.toMatch(/NaN|Infinity/);
      }
    }
  });
});
