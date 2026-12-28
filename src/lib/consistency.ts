import type { LogEntry, Profile, Target } from '../types';
import { addDays, average, macroTotals, proteinFor, summarize, targetFor } from './calc';

/** A finished day this close to its target, over or under, counts as near it. */
const NEAR = 0.1;

export interface DayStatus { date: string; logged: boolean; nearTarget: boolean; proteinMet: boolean; eaten: number;
  /** Calories left of the target and the counted exercise. Negative when over. */
  remaining: number;
}
export interface MonthStats {
  /** One per day of the month. */
  days: DayStatus[];
  logged: number;
  /** Days that could have been logged: from the first ever log, up to today. */
  possible: number;
  /** Logged days that are over. Today is left out, because it is still changing. */
  finished: number; nearTarget: number; proteinMet: number;
  averageKcal: number | undefined;
}

/** `month` is YYYY-MM. */
export function shiftMonth(month: string, n: number): string {
  const [y = 0, m = 1] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

export function daysIn(month: string): string[] {
  const days: string[] = [];
  for (let d = `${month}-01`; d.startsWith(month); d = addDays(d, 1)) days.push(d);
  return days;
}

/** Empty cells before the 1st in a week that starts on Monday. */
export const leadingBlanks = (month: string) => (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7;

export function monthStats(
  month: string, entries: LogEntry[], targets: Target[], profile: Profile, today: string, firstDate: string | undefined,
): MonthStats {
  const byDay = new Map<string, LogEntry[]>();
  for (const e of entries) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);

  const days = daysIn(month).map((date): DayStatus => {
    const all = byDay.get(date) ?? [];
    const logged = all.some((e) => e.kind !== 'exercise');
    const target = targetFor(targets, date) ?? 0;
    const { eaten, remaining } = summarize(all, target);
    return {
      date, logged, eaten, remaining,
      nearTarget: logged && Math.abs(remaining) <= target * NEAR,
      proteinMet: logged && macroTotals(all).protein >= proteinFor(targets, date, profile),
    };
  });
  const logged = days.filter((d) => d.logged && d.date <= today);
  const finished = logged.filter((d) => d.date < today);
  const todayLogged = logged.some((d) => d.date === today);
  return {
    days,
    logged: logged.length,
    possible: firstDate === undefined ? 0
      : days.filter((d) => d.date >= firstDate && (d.date < today || (d.date === today && todayLogged))).length,
    finished: finished.length,
    nearTarget: finished.filter((d) => d.nearTarget).length,
    proteinMet: finished.filter((d) => d.proteinMet).length,
    averageKcal: average(finished.map((d) => d.eaten)),
  };
}
