import type { LogEntry, Profile, Target, Weight } from '../types';
import { addDays, average, EXERCISE_CREDIT, GOAL_FACTOR, kcalPerKg, LOW_TARGET, suggestTarget, summarize, targetFor } from './calc';

/** Energy in a kg of body weight, the usual figure for changes over weeks. */
const KCAL_PER_KG = 7700;
/** How much one weigh-in is off by, in kg, from water and food. */
const NOISE = 0.6;
/** Days to each side that count towards the trend. */
const SMOOTH = 9;
/** The pace and the suggested target look back this many days. */
export const WINDOW = 35;
/** What the pace needs before it says anything. */
export const NEEDS = { days: 21, weighIns: 6, foodDays: 14 };
/** After a new target, the next suggestion waits this long. */
const SETTLE = 14;
/** One suggestion never moves the target further than this. */
const MAX_STEP = 300;
/** Smaller differences are not worth changing a target for. */
const MIN_STEP = 50;
/** How far the formula is typically off for one person, in kcal a day. */
const FORMULA_SD = 250;
/** Below this BMI the app never suggests eating less. */
const LOW_BMI = 18.5;

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);

/** Straight line through the points, each with its own weight. `calm` holds the slope back when there is little to go on. */
function line(points: { x: number; y: number; w: number }[], calm = 0) {
  const total = points.reduce((s, p) => s + p.w, 0);
  const x = points.reduce((s, p) => s + p.w * p.x, 0) / total, y = points.reduce((s, p) => s + p.w * p.y, 0) / total;
  const spread = points.reduce((s, p) => s + p.w * (p.x - x) ** 2, 0);
  const slope = spread + calm > 0 ? points.reduce((s, p) => s + p.w * (p.x - x) * (p.y - y), 0) / (spread + calm) : 0;
  return { slope, spread, at: (to: number) => y + slope * (to - x) };
}

/** The smoothed weight on a day: a line through the weigh-ins around it, the nearest counting most. Needs at least one. */
export function trendOn(weights: Weight[], date: string): number {
  const day = dayNumber(date);
  const nearest = Math.min(...weights.map((w) => Math.abs(dayNumber(w.date) - day)));
  // Measured from the nearest one, so a day far from any weigh-in still has something to go on.
  return line(weights.map((w) => {
    const x = dayNumber(w.date) - day;
    return { x, y: w.kg, w: Math.exp(-(x * x - nearest * nearest) / (2 * SMOOTH * SMOOTH)) };
  }), 40).at(0);
}

export const bmi = (kg: number, heightCm: number) => kg / (heightCm / 100) ** 2;
/** The weight below which it is low for this height. */
export const lowWeight = (heightCm: number) => LOW_BMI * (heightCm / 100) ** 2;

/** kg a day over the last weeks, and how far that may be off. Undefined until there are enough weigh-ins. */
export function measuredPace(weights: Weight[], today: string): { perDay: number; error: number; from: string; to: string } | undefined {
  const recent = weights.filter((w) => w.date > addDays(today, -WINDOW) && w.date <= today);
  const from = recent[0]?.date, to = recent.at(-1)?.date;
  if (!from || !to || recent.length < NEEDS.weighIns || daysBetween(from, to) < NEEDS.days || daysBetween(to, today) > 10) return undefined;
  const { slope, spread } = line(recent.map((w) => ({ x: dayNumber(w.date), y: w.kg, w: 1 })));
  return { perDay: slope, error: NOISE / Math.sqrt(spread), from, to };
}

/** What the pace still needs, for showing progress. */
export function weighProgress(weights: Weight[], today: string): { days: number; weighIns: number } {
  const recent = weights.filter((w) => w.date > addDays(today, -WINDOW) && w.date <= today);
  const first = recent[0], last = recent.at(-1);
  return { weighIns: recent.length, days: first && last ? daysBetween(first.date, last.date) : 0 };
}

/** Finished days with a believable amount logged. A day with only breakfast on it would make the average too low. */
function foodDays(entries: LogEntry[], from: string, to: string, maintenance: number) {
  const days = new Map<string, LogEntry[]>();
  for (const e of entries) if (e.date >= from && e.date < to) days.set(e.date, [...(days.get(e.date) ?? []), e]);
  return [...days.values()].map((all) => summarize(all, 0)).filter((d) => d.eaten >= 0.4 * maintenance);
}

export type Advice =
  /** Still collecting. */
  | { kind: 'waiting'; days: number; weighIns: number; foodDays: number }
  /** The target changed recently. */
  | { kind: 'settling'; until: string }
  | { kind: 'underweight' }
  | { kind: 'fits' | 'change'; kcal: number; maintenance: number; eaten: number; perWeek: number };

/**
 * What the calorie target should be, judging by what was eaten and what the weight did. The formula still counts:
 * the more weigh-ins there are, the less.
 */
export function adviseTarget(profile: Profile, targets: Target[], weights: Weight[], entries: LogEntry[], today: string): Advice {
  const latest = weights.at(-1);
  const progress = weighProgress(weights, today);
  const formula = suggestTarget({ ...profile, weightKg: latest ? trendOn(weights, latest.date) : profile.weightKg }).maintenance;
  const pace = measuredPace(weights, today);
  const start = addDays(today, 1 - WINDOW);
  const fed = foodDays(entries, pace?.from ?? start, pace ? (pace.to < today ? addDays(pace.to, 1) : today) : today, formula);
  if (profile.goal === 'lose' && latest && bmi(trendOn(weights, latest.date), profile.heightCm) < LOW_BMI) return { kind: 'underweight' };
  if (!pace || fed.length < Math.max(NEEDS.foodDays, 0.6 * daysBetween(pace.from, pace.to))) {
    return { kind: 'waiting', ...progress, foodDays: fed.length };
  }
  const changed = targets.filter((t) => t.startDate <= today).map((t) => t.startDate).sort().at(-1);
  if (changed && daysBetween(changed, today) < SETTLE) return { kind: 'settling', until: addDays(changed, SETTLE) };

  const eaten = average(fed.map((d) => d.eaten))!;
  // Without workouts, like the target itself: the app gives back the same share of them.
  const measured = eaten - EXERCISE_CREDIT * average(fed.map((d) => d.burned))! - KCAL_PER_KG * pace.perDay;
  const doubt = (KCAL_PER_KG * pace.error) ** 2 + 100 ** 2;
  const trust = FORMULA_SD ** 2 / (FORMULA_SD ** 2 + doubt);
  const maintenance = formula + trust * (measured - formula);
  const current = targetFor(targets, today) ?? 0;
  const ideal = Math.max(LOW_TARGET, maintenance * GOAL_FACTOR[profile.goal]);
  const kcal = Math.round((current + Math.max(-MAX_STEP, Math.min(MAX_STEP, ideal - current))) / 10) * 10;
  return {
    kind: Math.abs(kcal - current) < MIN_STEP ? 'fits' : 'change',
    kcal, eaten, perWeek: 7 * pace.perDay, maintenance: Math.round(maintenance),
  };
}

export interface Estimate {
  /** From the weigh-ins, or else from the target and the formula. */
  measured: boolean;
  /** Smoothed weight now. */
  now: number;
  perWeek: number;
  /** The expected weight after so many days. */
  after(days: number): number;
  /** Days until a weight, with the soonest and latest likely. Undefined when it is not on the way there. */
  until(kg: number): { days: number; soonest: number; latest: number | undefined } | undefined;
}

/** Where the weight is heading. The change slows down on the way, because a lighter body uses less and a heavier one more. */
export function estimate(profile: Profile, targets: Target[], weights: Weight[], today: string): Estimate {
  const latest = weights.at(-1);
  const now = latest ? trendOn(weights, latest.date) : profile.weightKg;
  const pace = measuredPace(weights, today);
  const { maintenance } = suggestTarget({ ...profile, weightKg: now });
  const perDay = pace?.perDay ?? ((targetFor(targets, today) ?? maintenance) - maintenance) / KCAL_PER_KG;
  const doubt = pace ? Math.max(0.2 * Math.abs(perDay), pace.error) : 0.25 * Math.abs(perDay);
  /** The share of the pace that is lost each day. */
  const slowing = kcalPerKg(profile) / KCAL_PER_KG;
  const daysTo = (change: number, speed: number) => {
    const left = 1 - (slowing * change) / speed;
    // It levels off before it gets there, or takes so long that a date means nothing.
    const days = speed === 0 || change / speed < 0 || left <= 0 ? Infinity : -Math.log(left) / slowing;
    return days <= 3 * 365 ? days : undefined;
  };
  return {
    measured: pace !== undefined, now, perWeek: 7 * perDay,
    after: (days) => now + (perDay / slowing) * (1 - Math.exp(-slowing * days)),
    until(kg) {
      const change = kg - now, way = Math.sign(perDay);
      const days = daysTo(change, perDay);
      if (days === undefined) return undefined;
      return { days, soonest: daysTo(change, perDay + way * doubt) ?? days, latest: Math.abs(perDay) > doubt ? daysTo(change, perDay - way * doubt) : undefined };
    },
  };
}
