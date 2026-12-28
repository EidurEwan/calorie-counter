/** Energy is always kcal; mass is g (or ml for drinks); body weight kg; height cm. */
export type Unit = 'g' | 'ml';
/** Units are in lib/nutrients.ts. */
export type MicroKey =
  | 'fiber' | 'sugars' | 'satFat' | 'sodium' | 'potassium' | 'calcium' | 'iron' | 'magnesium' | 'zinc'
  | 'vitA' | 'vitB6' | 'vitB12' | 'vitC' | 'vitD' | 'vitE' | 'vitK' | 'folate';
/** A missing key means unknown, not zero. */
export type Micros = Partial<Record<MicroKey, number>>;
export interface Nutrition { kcal: number; protein?: number; carbs?: number; fat?: number; micros?: Micros }
export type FoodSource = 'custom' | 'label' | 'openfoodfacts' | 'usda';
export interface Food {
  id: string; name: string; brand?: string;
  /** Canonical form from normalizeBarcode(). */
  barcode?: string;
  source: FoodSource; unit: Unit;
  /** Per 100 g or 100 ml. */
  per100: Nutrition;
  /** One serving, in `unit`. */
  serving?: number;
  /** Named amounts, such as "1 large", in `unit`. */
  portions?: { label: string; amount: number }[];
  /** Amount last logged, in `unit`. */
  lastAmount?: number;
  updatedAt: number;
}
export type NewFood = Omit<Food, 'id' | 'updatedAt' | 'lastAmount'>;
interface EntryBase { id: string; /** Local day, YYYY-MM-DD. */ date: string; /** Epoch ms. */ at: number; name: string; /** Eaten, or burned for exercise. Always >= 0. */ kcal: number }
/** nutrition is a snapshot for the logged amount, so editing a Food never alters history. */
export interface FoodEntry extends EntryBase { kind: 'food'; foodId: string; amount: number; unit: Unit; nutrition: Nutrition }
/** nutrition holds whichever macros were typed in, if any. */
export interface QuickEntry extends EntryBase { kind: 'quick'; nutrition?: Nutrition }
export interface ExerciseEntry extends EntryBase { kind: 'exercise' }
export type LogEntry = FoodEntry | QuickEntry | ExerciseEntry;
export type NewLogEntry = Omit<FoodEntry, 'id'> | Omit<QuickEntry, 'id'> | Omit<ExerciseEntry, 'id'>;
export type Goal = 'lose' | 'maintain' | 'gain';
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active';
export type Sex = 'female' | 'male';
export interface Profile { sex: Sex; age: number; heightCm: number; weightKg: number; activity: Activity; goal: Goal }
/** Applies from startDate until the next target. */
export interface Target {
  startDate: string; kcal: number;
  /** Grams a day. Missing on targets saved before protein goals existed. */
  protein?: number;
}
export interface DaySummary { target: number; eaten: number; burned: number; remaining: number }
/** Grams from everything eaten. `incomplete` counts entries with at least one macro unknown. */
export interface MacroTotals { protein: number; carbs: number; fat: number; incomplete: number }
