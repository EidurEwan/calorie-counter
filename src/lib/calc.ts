import type { Activity, DaySummary, Goal, LogEntry, MacroTotals, MicroKey, Micros, Nutrition, Profile, Target } from '../types';

/** Below this a target deserves a gentle warning (never a block). */
export const LOW_TARGET = 1200;

/** Only half of logged exercise is added back, because burn estimates run high. */
export const EXERCISE_CREDIT = 0.5;

/**
 * Multipliers for a normal day WITHOUT workouts. Deliberately a little lower than the usual
 * 1.2/1.375/1.55/1.725 table, which includes workouts: those are logged separately here.
 */
const ACTIVITY_FACTOR: Record<Activity, number> = { sedentary: 1.2, light: 1.35, moderate: 1.5, active: 1.7 };

export const GOAL_FACTOR: Record<Goal, number> = { lose: 0.8, maintain: 1, gain: 1.1 };

/** Grams per kg, within the 1.4 to 2.0 range commonly advised for active adults; higher when losing or building. */
export const PROTEIN_PER_KG: Record<Goal, number> = { lose: 1.8, maintain: 1.4, gain: 1.8 };

/** Local calendar day as YYYY-MM-DD. */
export function localDate(d: Date = new Date()): string {
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Calendar arithmetic in UTC, where every day has 24 hours, so DST cannot shift the result. */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** How much more a day a body uses for each kg it is heavier. */
export const kcalPerKg = (p: Profile) => 10 * ACTIVITY_FACTOR[p.activity];

export function suggestTarget(p: Profile): { bmr: number; maintenance: number; kcal: number } {
  const bmr = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161);
  const maintenance = bmr * ACTIVITY_FACTOR[p.activity];
  return {
    bmr: Math.round(bmr),
    maintenance: Math.round(maintenance),
    kcal: Math.round((maintenance * GOAL_FACTOR[p.goal]) / 10) * 10,
  };
}

/**
 * Daily protein in grams, to the nearest 5. Weight above a BMI of 25 is not counted,
 * because protein needs follow lean mass more than total weight.
 */
export function suggestProtein(p: Profile): number {
  const cap = 25 * (p.heightCm / 100) ** 2;
  return Math.round((Math.min(p.weightKg, cap) * PROTEIN_PER_KG[p.goal]) / 5) * 5;
}

/** Not rounded: round for display only, so day totals do not accumulate rounding errors. */
export function scaleNutrition(per100: Nutrition, amount: number): Nutrition {
  const scaled: Nutrition = { kcal: (per100.kcal * amount) / 100 };
  for (const key of ['protein', 'carbs', 'fat'] as const) {
    const value = per100[key];
    if (value !== undefined) scaled[key] = (value * amount) / 100;
  }
  if (per100.micros) {
    const micros: Micros = {};
    for (const [key, value] of Object.entries(per100.micros) as [MicroKey, number | undefined][]) {
      if (value !== undefined) micros[key] = (value * amount) / 100;
    }
    scaled.micros = micros;
  }
  return scaled;
}

/** What is unknown in either part is unknown in the sum. */
export function addNutrition(a: Nutrition, b: Nutrition): Nutrition {
  const sum: Nutrition = { kcal: a.kcal + b.kcal };
  for (const key of ['protein', 'carbs', 'fat'] as const) {
    const x = a[key], y = b[key];
    if (x !== undefined && y !== undefined) sum[key] = x + y;
  }
  if (a.micros && b.micros) {
    const micros: Micros = {};
    for (const key of Object.keys(a.micros) as MicroKey[]) {
      const x = a.micros[key], y = b.micros[key];
      if (x !== undefined && y !== undefined) micros[key] = x + y;
    }
    sum.micros = micros;
  }
  return sum;
}

/** The latest target starting on or before `date`; days before the first target use the earliest one. */
export function targetFor(targets: Target[], date: string): number | undefined {
  return targetOn(targets, date)?.kcal;
}

/** The protein goal for a day. Older targets without one use the calculated amount. */
export function proteinFor(targets: Target[], date: string, profile: Profile): number {
  return targetOn(targets, date)?.protein ?? suggestProtein(profile);
}

function targetOn(targets: Target[], date: string): Target | undefined {
  let current: Target | undefined;
  let earliest: Target | undefined;
  for (const t of targets) {
    if (!earliest || t.startDate < earliest.startDate) earliest = t;
    if (t.startDate <= date && (!current || t.startDate > current.startDate)) current = t;
  }
  return current ?? earliest;
}

export function summarize(entries: LogEntry[], target: number): DaySummary {
  let eaten = 0;
  let burned = 0;
  for (const e of entries) {
    if (e.kind === 'exercise') burned += e.kcal;
    else eaten += e.kcal;
  }
  return { target, eaten, burned, remaining: target - eaten + EXERCISE_CREDIT * burned };
}

export function macroTotals(entries: LogEntry[]): MacroTotals {
  const totals: MacroTotals = { protein: 0, carbs: 0, fat: 0, incomplete: 0 };
  for (const e of entries) {
    if (e.kind === 'exercise') continue;
    const { protein, carbs, fat } = e.nutrition ?? {};
    totals.protein += protein ?? 0;
    totals.carbs += carbs ?? 0;
    totals.fat += fat ?? 0;
    if (protein === undefined || carbs === undefined || fat === undefined) totals.incomplete++;
  }
  return totals;
}

export function average(dayTotals: number[]): number | undefined {
  if (dayTotals.length === 0) return undefined;
  return dayTotals.reduce((sum, n) => sum + n, 0) / dayTotals.length;
}

/** A hint that label values look mistyped. It never means the food must be rejected. */
export function nutritionWarning(per100: Nutrition): string | undefined {
  const { kcal, protein, carbs, fat } = per100;
  const macros = [protein, carbs, fat].filter((n) => n !== undefined);
  if ([kcal, ...macros].some((n) => !Number.isFinite(n))) return 'Some values are not numbers.';
  if ([kcal, ...macros].some((n) => n < 0)) return 'Values cannot be negative.';
  if (kcal > 900) return 'More than 900 kcal per 100 is not possible. Check that you did not enter kJ.';
  // One decimal hides floating point noise such as 33.3 + 33.3 + 33.4.
  if (Math.round(macros.reduce((sum, n) => sum + n, 0) * 10) / 10 > 100) {
    return 'Protein, carbs and fat add up to more than 100 g per 100.';
  }
  if (protein !== undefined && carbs !== undefined && fat !== undefined) {
    const expected = 4 * protein + 4 * carbs + 9 * fat;
    // Generous, because fibre, sweeteners and label rounding all move the real figure.
    if (Math.abs(kcal - expected) > Math.max(30, 0.25 * Math.max(kcal, expected))) {
      return `Protein, carbs and fat suggest about ${Math.round(expected)} kcal per 100. Check the label. Alcohol or fibre can explain a difference.`;
    }
  }
  return undefined;
}
