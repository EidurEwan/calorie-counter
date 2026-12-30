import type { Snapshot } from './db';
import { NUTRIENTS } from './nutrients';

const APP = 'calorie-counter';
const VERSION = 1;

export type BackupResult = { ok: true; data: Snapshot; exportedAt: string } | { ok: false; problem: string };

export function toBackup(data: Snapshot, now: Date = new Date()): string {
  return JSON.stringify({ app: APP, version: VERSION, exportedAt: now.toISOString(), ...data });
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isAmount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isPositive = (v: unknown) => isAmount(v) && v > 0;
const optional = (v: unknown, check: (v: unknown) => boolean) => v === undefined || check(v);
const oneOf = (v: unknown, ...options: string[]) => typeof v === 'string' && options.includes(v);
const isDay = (v: unknown) =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);

const microKeys = new Set<string>(NUTRIENTS.map((n) => n.key));
const isMicros = (v: unknown) => isObj(v) && Object.entries(v).every(([key, amount]) => microKeys.has(key) && isAmount(amount));
const isPortions = (v: unknown) => Array.isArray(v) && v.every((p) => isObj(p) && isText(p.label) && isPositive(p.amount));
const isPiece = (v: unknown) => isObj(v) && isText(v.name) && isPositive(v.amount);
const isPieces = (v: unknown) => isObj(v) && isText(v.name) && isPositive(v.count);

const isNutrition = (v: unknown) =>
  isObj(v) && isAmount(v.kcal) && optional(v.protein, isAmount) && optional(v.carbs, isAmount) && optional(v.fat, isAmount) &&
  optional(v.micros, isMicros);

const isProfile = (v: unknown) =>
  isObj(v) && oneOf(v.sex, 'female', 'male') && isPositive(v.age) && isPositive(v.heightCm) && isPositive(v.weightKg) &&
  oneOf(v.activity, 'sedentary', 'light', 'moderate', 'active') && oneOf(v.goal, 'lose', 'maintain', 'gain') &&
  optional(v.goalKg, isPositive);

const isWeight = (v: unknown) => isObj(v) && isDay(v.date) && isPositive(v.kg);

const isTarget = (v: unknown) => isObj(v) && isDay(v.startDate) && isPositive(v.kcal) && optional(v.protein, isAmount);

const isFood = (v: unknown) =>
  isObj(v) && isText(v.id) && isText(v.name) && optional(v.brand, (b) => typeof b === 'string') && optional(v.barcode, isText) &&
  oneOf(v.source, 'custom', 'label', 'openfoodfacts', 'usda') && oneOf(v.unit, 'g', 'ml') && isNutrition(v.per100) &&
  optional(v.serving, isPositive) && optional(v.portions, isPortions) && optional(v.lastAmount, isPositive) &&
  optional(v.snack, (s) => typeof s === 'boolean') && optional(v.pack, isPositive) && optional(v.piece, isPiece) && optional(v.lastPieces, isPieces) &&
  optional(v.favourite, (f) => typeof f === 'boolean') && isAmount(v.updatedAt);

function isEntry(v: unknown): boolean {
  if (!isObj(v) || !isText(v.id) || !isDay(v.date) || !isAmount(v.at) || typeof v.name !== 'string' || !isAmount(v.kcal)) return false;
  if (v.kind === 'exercise') return true;
  if (v.kind === 'quick') return optional(v.nutrition, isNutrition);
  return v.kind === 'food' && isText(v.foodId) && isPositive(v.amount) && oneOf(v.unit, 'g', 'ml') && isNutrition(v.nutrition) &&
    optional(v.pieces, isPieces);
}

/** Checks every record before anything stored is touched. */
export function parseBackup(text: string): BackupResult {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { ok: false, problem: 'This file can’t be read as a backup.' };
  }
  if (!isObj(v) || v.app !== APP) return { ok: false, problem: 'This file isn’t a backup from this app.' };
  if (v.version !== VERSION) return { ok: false, problem: 'This backup was made by a different version of the app.' };
  // Backups from before the weight log have no weights.
  const { profile, targets, foods, entries, weights = [], exportedAt } = v;
  if (
    !isProfile(profile) || !Array.isArray(targets) || targets.length === 0 || !targets.every(isTarget) ||
    !Array.isArray(foods) || !foods.every(isFood) || !Array.isArray(entries) || !entries.every(isEntry) ||
    !Array.isArray(weights) || !weights.every(isWeight) ||
    typeof exportedAt !== 'string' || Number.isNaN(Date.parse(exportedAt))
  ) {
    return { ok: false, problem: 'Part of this backup is damaged, so it wasn’t restored.' };
  }
  return { ok: true, exportedAt, data: { profile, targets, foods, entries, weights } as Snapshot };
}
