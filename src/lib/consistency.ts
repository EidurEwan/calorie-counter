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

/** The first and last day to read for a month: whole weeks, so they can start or end in the month next to it. */
export function monthSpan(month: string): { from: string; to: string } {
  const from = addDays(`${month}-01`, -leadingBlanks(month));
  const weeks = Math.ceil((leadingBlanks(month) + daysIn(month).length) / 7);
  return { from, to: addDays(from, 7 * weeks - 1) };
}

function dayStatuses(dates: string[], entries: LogEntry[], targets: Target[], profile: Profile): DayStatus[] {
  const byDay = new Map<string, LogEntry[]>();
  for (const e of entries) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);

  return dates.map((date) => {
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
}

export interface WeekStats {
  /** Monday and Sunday. */
  start: string; end: string;
  /** Logged days that are over. The averages are of these, and missing when there are none. */
  finished: number;
  eaten?: number;
  /** What could be eaten a day: the target and the counted exercise. */
  room?: number;
  nearTarget: boolean;
}

/** The whole weeks of a month, from the first ever log up to today. `entries` must cover `monthSpan`. */
export function weekStats(
  month: string, entries: LogEntry[], targets: Target[], profile: Profile, today: string, firstDate: string | undefined,
): WeekStats[] {
  const weeks: WeekStats[] = [];
  const { from, to } = monthSpan(month);
  for (let start = from; start <= to; start = addDays(start, 7)) {
    const end = addDays(start, 6);
    if (firstDate === undefined || end < firstDate || start > today) continue;
    const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    const finished = dayStatuses(dates, entries, targets, profile).filter((d) => d.logged && d.date < today);
    const eaten = average(finished.map((d) => d.eaten)), room = average(finished.map((d) => d.eaten + d.remaining));
    const target = average(finished.map((d) => targetFor(targets, d.date) ?? 0));
    weeks.push({
      start, end, finished: finished.length, eaten, room,
      nearTarget: eaten !== undefined && Math.abs(room! - eaten) <= target! * NEAR,
    });
  }
  return weeks;
}

export function monthStats(
  month: string, entries: LogEntry[], targets: Target[], profile: Profile, today: string, firstDate: string | undefined,
): MonthStats {
  const days = dayStatuses(daysIn(month), entries, targets, profile);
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
