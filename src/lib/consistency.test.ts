import { describe, expect, it } from 'vitest';
import type { LogEntry, Profile, Target } from '../types';
import { macroTotals, proteinFor, suggestProtein } from './calc';
import { daysIn, leadingBlanks, monthStats, shiftMonth } from './consistency';

const profile: Profile = { sex: 'male', age: 30, heightCm: 180, weightKg: 80, activity: 'light', goal: 'gain' };
const quick = (date: string, kcal: number, protein?: number): LogEntry => ({
  id: date + kcal, kind: 'quick', date, at: 0, name: 'x', kcal, ...(protein !== undefined && { nutrition: { kcal, protein } }),
});
const targets: Target[] = [{ startDate: '2026-12-01', kcal: 2000, protein: 100 }];

describe('protein goal', () => {
  it('scales with weight and goal', () => {
    expect(suggestProtein(profile)).toBe(145);
    expect(suggestProtein({ ...profile, goal: 'maintain' })).toBe(110);
  });
  it('does not count weight above a BMI of 25', () => {
    expect(suggestProtein({ ...profile, weightKg: 140 })).toBe(suggestProtein({ ...profile, weightKg: 81 }));
  });
  it('uses the calculated goal for targets saved before protein goals existed', () => {
    expect(proteinFor([{ startDate: '2026-12-01', kcal: 2000 }], '2026-12-05', profile)).toBe(145);
    expect(proteinFor(targets, '2026-12-05', profile)).toBe(100);
  });
});

it('totals macros and counts entries with gaps, ignoring exercise', () => {
  const full: LogEntry = {
    id: 'f', kind: 'food', date: '2026-12-01', at: 0, name: 'f', kcal: 100, foodId: 'f', amount: 100, unit: 'g',
    nutrition: { kcal: 100, protein: 10, carbs: 5, fat: 2 },
  };
  const run: LogEntry = { id: 'e', kind: 'exercise', date: '2026-12-01', at: 0, name: 'run', kcal: 300 };
  expect(macroTotals([full, quick('2026-12-01', 200, 20), quick('2026-12-01', 50), run]))
    .toEqual({ protein: 30, carbs: 5, fat: 2, incomplete: 2 });
});

describe('calendar', () => {
  it('handles month lengths, year ends and Monday weeks', () => {
    expect(daysIn('2028-02')).toHaveLength(29);
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(leadingBlanks('2026-12')).toBe(1); // Tuesday
    expect(leadingBlanks('2026-11')).toBe(6); // Sunday
  });

  it('counts from the first log and leaves today out of finished days', () => {
    const entries = [
      quick('2026-12-10', 2100, 120), quick('2026-12-11', 1000, 50), quick('2026-12-13', 2201, 100), quick('2026-12-14', 2000, 100),
    ];
    const s = monthStats('2026-12', entries, targets, profile, '2026-12-14', '2026-12-10');
    expect(s).toMatchObject({ logged: 4, possible: 5, finished: 3, nearTarget: 1, proteinMet: 2 });
    expect(s.averageKcal).toBeCloseTo(5301 / 3);
  });

  it('does not count today against you before anything is logged', () => {
    const s = monthStats('2026-12', [quick('2026-12-13', 2000)], targets, profile, '2026-12-14', '2026-12-13');
    expect(s).toMatchObject({ logged: 1, possible: 1 });
  });

  it('counts half of exercise, and exercise alone is not a logged day', () => {
    const run = (date: string): LogEntry => ({ id: 'r' + date, kind: 'exercise', date, at: 0, name: 'run', kcal: 1000 });
    const s = monthStats('2026-12', [quick('2026-12-01', 2500), run('2026-12-01'), run('2026-12-02')], targets, profile, '2026-12-14', '2026-12-01');
    expect(s).toMatchObject({ logged: 1, nearTarget: 1 });
  });
});
