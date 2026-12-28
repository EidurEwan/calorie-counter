import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LogEntry, Profile } from '../types';
import { addDays, average, localDate, nutritionWarning, scaleNutrition, suggestTarget, summarize, targetFor } from './calc';

afterEach(() => vi.unstubAllEnvs());

describe('dates', () => {
  it('uses the local day just before and after midnight', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(localDate(new Date(2026, 0, 6, 0, 1))).toBe('2026-01-06');
  });

  it('differs from the UTC day when the time zone does', () => {
    vi.stubEnv('TZ', 'America/New_York');
    expect(localDate(new Date('2026-01-06T03:00:00Z'))).toBe('2026-01-05');
  });

  it.each(['UTC', 'America/New_York', 'Europe/London', 'America/Santiago', 'Pacific/Auckland'])(
    'steps one calendar day at a time all year in %s',
    (zone) => {
      vi.stubEnv('TZ', zone);
      let day = '2026-01-01';
      const seen = new Set<string>();
      for (let i = 0; i < 365; i++) {
        seen.add(day);
        expect(addDays(addDays(day, 1), -1)).toBe(day);
        day = addDays(day, 1);
      }
      expect(seen.size).toBe(365);
      expect(day).toBe('2027-01-01');
    },
  );

  it('crosses months and leap days', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('suggestTarget', () => {
  const man: Profile = { sex: 'male', age: 30, heightCm: 180, weightKg: 80, activity: 'sedentary', goal: 'maintain' };

  it('matches Mifflin-St Jeor', () => {
    expect(suggestTarget(man)).toEqual({ bmr: 1780, maintenance: 2136, kcal: 2140 });
    // 600 + 1031.25 - 125 - 161 = 1345.25
    expect(suggestTarget({ ...man, sex: 'female', age: 25, heightCm: 165, weightKg: 60 }).bmr).toBe(1345);
  });

  it('applies a deficit or surplus and rounds to 10', () => {
    expect(suggestTarget({ ...man, goal: 'lose' }).kcal).toBe(1710);
    expect(suggestTarget({ ...man, goal: 'gain' }).kcal).toBe(2350);
  });
});

it('scales nutrition and leaves unknown macros out', () => {
  expect(scaleNutrition({ kcal: 200, protein: 10, fat: 0 }, 50)).toStrictEqual({ kcal: 100, protein: 5, fat: 0 });
});

it('finds the target in force on a day', () => {
  const targets = [{ startDate: '2026-02-01', kcal: 1800 }, { startDate: '2026-01-01', kcal: 2000 }];
  expect(targetFor(targets, '2026-01-31')).toBe(2000);
  expect(targetFor(targets, '2026-02-01')).toBe(1800);
  expect(targetFor(targets, '2026-06-01')).toBe(1800);
  expect(targetFor(targets, '2025-12-31')).toBe(2000);
  expect(targetFor([], '2026-01-01')).toBeUndefined();
});

describe('summaries', () => {
  const base = { id: 'x', date: '2026-01-01', at: 0, name: 'x' };

  it('gives back half of exercise and can go below zero', () => {
    const entries: LogEntry[] = [
      { ...base, kind: 'quick', kcal: 500 },
      { ...base, kind: 'food', kcal: 300, foodId: 'f', amount: 100, unit: 'g', nutrition: { kcal: 300 } },
      { ...base, kind: 'exercise', kcal: 200 },
    ];
    expect(summarize(entries, 2000)).toEqual({ target: 2000, eaten: 800, burned: 200, remaining: 1300 });
    expect(summarize(entries, 600).remaining).toBe(-100);
  });

  it('averages, with no value for no days', () => {
    expect(average([1000, 2000])).toBe(1500);
    expect(average([])).toBeUndefined();
  });
});

describe('nutritionWarning', () => {
  it.each([
    { kcal: 884, protein: 0, carbs: 0, fat: 100 },
    { kcal: 0, protein: 0, carbs: 0, fat: 0 },
    { kcal: 370, protein: 13, carbs: 59, fat: 7 },
    { kcal: 250 },
    { kcal: 500, protein: 33.3, carbs: 33.3, fat: 33.4 },
  ])('accepts plausible values %j', (n) => expect(nutritionWarning(n)).toBeUndefined());

  it.each([
    [{ kcal: -1 }, /negative/],
    [{ kcal: 100, fat: -2 }, /negative/],
    [{ kcal: NaN }, /not numbers/],
    [{ kcal: 1500 }, /900/],
    [{ kcal: 400, protein: 60, carbs: 60 }, /more than 100 g/],
    [{ kcal: 800, protein: 5, carbs: 40, fat: 2 }, /198 kcal/],
  ])('questions %j', (n, message) => expect(nutritionWarning(n)).toMatch(message));
});
