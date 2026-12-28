import { describe, expect, it } from 'vitest';
import type { LogEntry } from '../types';
import { placeStickers } from './Dial';

const day = (...kcal: number[]): LogEntry[] => kcal.map((k, i) => ({ id: `e${i}`, kind: 'quick', date: '2026-12-28', at: i, name: `Food ${i}`, kcal: k }));
const angles = (entries: LogEntry[], share: number) => placeStickers(entries, share).map((p) => p.angle);

describe('food stickers on the ring', () => {
  it('puts each food at the middle of its share', () => {
    expect(angles(day(500), 0.5)).toEqual([90]);
    expect(angles(day(300, 100), 1)).toEqual([135, 315]);
  });
  it('leaves out exercise and entries without calories', () => {
    const run: LogEntry = { id: 'run', kind: 'exercise', date: '2026-12-28', at: 9, name: 'Run', kcal: 300 };
    expect(placeStickers([...day(500, 0), run], 0.5).map((p) => p.entry.id)).toEqual(['e0']);
    expect(placeStickers([], 0)).toEqual([]);
  });
  it('keeps the seven largest, in logged order', () => {
    expect(placeStickers(day(10, 200, 300, 20, 400, 500, 600, 700, 800), 1).map((p) => p.entry.id)).toEqual(['e1', 'e2', 'e4', 'e5', 'e6', 'e7', 'e8']);
  });
  it.each([0.01, 0.2, 1])('never overlaps or runs past the top with %s of the ring filled', (share) => {
    const at = angles(day(5, 5, 5, 900, 5, 5, 5), share);
    at.forEach((a, i) => {
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(339.001);
      if (i) expect(a - at[i - 1]!).toBeGreaterThan(20.99);
    });
  });
});
