import { describe, expect, it } from 'vitest';
import type { LogEntry, Profile, Target, Weight } from '../types';
import { addDays, suggestTarget } from './calc';
import { adviseTarget, estimate, lowWeight, measuredPace, trendOn } from './weight';

const today = '2026-12-29';
const profile: Profile = { sex: 'male', age: 30, heightCm: 180, weightKg: 85, activity: 'light', goal: 'lose' };
const formula = suggestTarget(profile);
const targets: Target[] = [{ startDate: '2026-10-01', kcal: 2000 }];
/** Repeatable ups and downs of up to 0.8 kg. */
const wobble = (i: number) => 0.8 * Math.sin(i * 2.4) * Math.cos(i * 1.1);
const weighIns = (days: number, perWeek: number, every = 1, noise = 1, start = 85): Weight[] =>
  Array.from({ length: days }, (_, i) => i).filter((i) => i % every === 0)
    .map((i) => ({ date: addDays(today, i - days + 1), kg: start + (perWeek / 7) * i + noise * wobble(i) }));
const eating = (days: number, kcal: number, burned = 0): LogEntry[] => Array.from({ length: days }, (_, i) => addDays(today, -i)).flatMap((date) => [
  { id: `f${date}`, kind: 'quick' as const, date, at: 1, name: 'Food', kcal },
  ...(burned ? [{ id: `x${date}`, kind: 'exercise' as const, date, at: 2, name: 'Run', kcal: burned }] : []),
]);

describe('trend', () => {
  it('follows a steady change without lagging behind, and hides daily swings', () => {
    const w = weighIns(60, -0.5);
    for (const i of [20, 40, 59]) expect(Math.abs(trendOn(w, w[i]!.date) - (85 - (0.5 / 7) * i))).toBeLessThan(0.35);
  });
  it('is the weight itself with one weigh-in, and barely moves for one odd day', () => {
    expect(trendOn([{ date: today, kg: 80 }], today)).toBe(80);
    const w = [...weighIns(30, 0, 1, 0, 80).slice(0, -1), { date: today, kg: 82 }];
    expect(trendOn(w, today) - 80).toBeLessThan(0.6);
    // Long after the last one it still gives a figure.
    expect(Number.isFinite(trendOn([{ date: '2024-01-01', kg: 90 }, { date: today, kg: 80 }], '2025-06-01'))).toBe(true);
  });
});

it('measures the pace only with enough recent weigh-ins', () => {
  expect(measuredPace(weighIns(35, -0.5), today)!.perDay * 7).toBeCloseTo(-0.5, 1);
  expect(measuredPace(weighIns(15, -0.5), today)).toBeUndefined();
  expect(measuredPace(weighIns(35, -0.5, 10), today)).toBeUndefined();
  expect(measuredPace(weighIns(35, -0.5).slice(0, 23), today)).toBeUndefined(); // The last was 12 days ago.
});

describe('suggested target', () => {
  // Eating 2000 and losing 0.25 kg a week means using about 2275.
  const slow = weighIns(35, -0.25);
  it('goes down when the weight falls more slowly than the formula expects', () => {
    const advice = adviseTarget(profile, targets, slow, eating(35, 2000), today);
    if (advice.kind !== 'change') throw new Error(advice.kind);
    expect(advice.maintenance).toBeGreaterThan(2200);
    expect(advice.maintenance).toBeLessThan(formula.maintenance);
    expect(advice.kcal).toBeLessThan(2000);
    expect(advice.kcal).toBeGreaterThanOrEqual(1700);
  });
  it('goes up when the weight falls faster than meant', () => {
    const advice = adviseTarget(profile, targets, weighIns(35, -1.1), eating(35, 2000), today);
    expect(advice).toMatchObject({ kind: 'change' });
    if (advice.kind === 'change') expect(advice.kcal).toBeGreaterThan(2000);
  });
  it('counts exercise the way the target does', () => {
    const maintenance = (burned: number) => {
      const a = adviseTarget(profile, targets, slow, eating(35, 2000 + burned / 2, burned), today);
      return 'maintenance' in a ? a.maintenance : 0;
    };
    expect(maintenance(400)).toBe(maintenance(0));
  });
  it('waits for enough data, and after a new target', () => {
    expect(adviseTarget(profile, targets, [], [], today)).toEqual({ kind: 'waiting', days: 0, weighIns: 0, foodDays: 0 });
    expect(adviseTarget(profile, targets, slow, eating(8, 2000), today)).toMatchObject({ kind: 'waiting', foodDays: 7 });
    // Days with only a snack logged don't count.
    expect(adviseTarget(profile, targets, slow, eating(35, 300), today)).toMatchObject({ kind: 'waiting', foodDays: 0 });
    expect(adviseTarget(profile, [...targets, { startDate: '2026-12-20', kcal: 1900 }], slow, eating(35, 2000), today))
      .toEqual({ kind: 'settling', until: '2027-01-03' });
  });
  it('moves in limited steps, never below the low limit, and never lower for someone underweight', () => {
    const high = [{ startDate: '2026-10-01', kcal: 3500 }];
    expect(adviseTarget(profile, high, slow, eating(35, 2000), today)).toMatchObject({ kcal: 3200 });
    const small: Profile = { sex: 'female', age: 70, heightCm: 150, weightKg: 48, activity: 'sedentary', goal: 'lose' };
    const advice = adviseTarget(small, [{ startDate: '2026-10-01', kcal: 1250 }], weighIns(35, 0, 1, 1, 48), eating(35, 1000), today);
    expect('kcal' in advice && advice.kcal).toBeGreaterThanOrEqual(1200);
    expect(adviseTarget(profile, targets, weighIns(35, 0, 1, 0, 58), eating(35, 2000), today)).toEqual({ kind: 'underweight' });
    expect(lowWeight(180)).toBeCloseTo(59.9, 1);
  });
});

describe('estimate', () => {
  it('starts from the target, then uses the real pace', () => {
    const planned = estimate(profile, targets, [], today);
    expect(planned.measured).toBe(false);
    expect(planned.perWeek).toBeCloseTo(((2000 - formula.maintenance) * 7) / 7700, 5);
    const real = estimate(profile, targets, weighIns(35, -0.4), today);
    expect(real.measured).toBe(true);
    expect(real.perWeek).toBeCloseTo(-0.4, 1);
  });
  it('slows down over time and agrees with its own dates', () => {
    const e = estimate(profile, targets, [], today);
    expect(85 - e.after(28)).toBeGreaterThan(e.after(56) - e.after(84));
    const goal = e.until(80)!;
    expect(e.after(goal.days)).toBeCloseTo(80, 6);
    expect(goal.soonest).toBeLessThan(goal.days);
    expect(goal.latest).toBeGreaterThan(goal.days);
  });
  it('gives no date for a weight it is not heading for', () => {
    const e = estimate(profile, targets, [], today);
    expect(e.until(90)).toBeUndefined();
    expect(e.until(40)).toBeUndefined(); // Levels off long before.
    expect(estimate(profile, [{ startDate: '2026-10-01', kcal: formula.maintenance }], [], today).until(80)).toBeUndefined();
  });
});
