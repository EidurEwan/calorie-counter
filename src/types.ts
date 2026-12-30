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
/** One countable unit of a food, such as a bar. The name is singular; the amount is in the food's unit. */
export interface Piece { name: string; amount: number }
/** A number of them, such as 3 bars. */
export interface Pieces { count: number; name: string }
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
  /** Whether the product database lists it as a sweet snack or bar. Missing when it does not say. */
  snack?: boolean;
  /** The whole pack, in `unit`. */
  pack?: number;
  /** What this food is counted in, from the label or as last logged. */
  piece?: Piece;
  /** Amount last logged, in `unit`. */
  lastAmount?: number;
  /** Set when the amount last logged was counted. */
  lastPieces?: Pieces;
  /** Pinned to the top of the foods to log again. */
  favourite?: boolean;
  updatedAt: number;
}
export type NewFood = Omit<Food, 'id' | 'updatedAt' | 'lastAmount' | 'lastPieces' | 'favourite'>;
interface EntryBase { id: string; /** Local day, YYYY-MM-DD. */ date: string; /** Epoch ms. */ at: number; name: string; /** Eaten, or burned for exercise. Always >= 0. */ kcal: number }
/** nutrition is a snapshot for the logged amount, so editing a Food never alters history. */
export interface FoodEntry extends EntryBase { kind: 'food'; foodId: string; amount: number; unit: Unit; nutrition: Nutrition; /** Set when it was counted instead of weighed. */ pieces?: Pieces }
/** nutrition holds whichever macros were typed in, if any. */
export interface QuickEntry extends EntryBase { kind: 'quick'; nutrition?: Nutrition }
export interface ExerciseEntry extends EntryBase { kind: 'exercise' }
export type LogEntry = FoodEntry | QuickEntry | ExerciseEntry;
export type NewLogEntry = Omit<FoodEntry, 'id'> | Omit<QuickEntry, 'id'> | Omit<ExerciseEntry, 'id'>;
export type Goal = 'lose' | 'maintain' | 'gain';
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active';
export type Sex = 'female' | 'male';
export interface Profile { sex: Sex; age: number; heightCm: number; weightKg: number; activity: Activity; goal: Goal;
  /** The weight to work towards, if one was set. */
  goalKg?: number;
}
/** One weigh-in a day at most. */
export interface Weight { /** Local day, YYYY-MM-DD. */ date: string; kg: number }
/** Applies from startDate until the next target. */
export interface Target {
  startDate: string; kcal: number;
  /** Grams a day. Missing on targets saved before protein goals existed. */
  protein?: number;
}
export interface DaySummary { target: number; eaten: number; burned: number; remaining: number }
/** Grams from everything eaten. `incomplete` counts entries with at least one macro unknown. */
export interface MacroTotals { protein: number; carbs: number; fat: number; incomplete: number }
