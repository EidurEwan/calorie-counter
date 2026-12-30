import type { MicroKey, Micros, NewFood, Nutrition, Unit } from '../types';
import { isShopCode } from './barcode';
import { NUTRIENTS } from './nutrients';
import { isUncounted, pieceFromServing } from './pieces';

export type LookupResult =
  | { status: 'found'; food: NewFood }
  | { status: 'incomplete'; partial: Partial<NewFood> }
  | { status: 'missing' }
  | { status: 'offline' };

const TIMEOUT_MS = 10_000;
const KJ_PER_KCAL = 4.184;
const FIELDS = [
  'product_name', 'product_name_en', 'generic_name', 'brands', 'nutriments', 'nutrition_data_per',
  'serving_size', 'serving_quantity', 'serving_quantity_unit', 'product_quantity', 'product_quantity_unit', 'categories_tags',
].join(',');

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Number within [min, max]; the database holds both numbers and numeric strings. */
function num(v: unknown, min: number, max: number): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(',', '.')) : NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

function text(v: unknown): string | undefined {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 120) || undefined : undefined;
}

function unitOf(v: unknown): Unit | undefined {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return s === 'g' || s === 'ml' ? s : undefined;
}

function unitInServingSize(v: unknown): Unit | undefined {
  if (typeof v !== 'string') return undefined;
  if (/\d\s*(ml|cl|dl|l)\b/i.test(v)) return 'ml';
  return /\d\s*g\b/i.test(v) ? 'g' : undefined;
}

function kcalPer100(n: Json): number | undefined {
  const kcal = num(n['energy-kcal_100g'], 0, 900);
  if (kcal !== undefined) return kcal;
  // energy_100g is always stored in kJ, whatever unit was typed in.
  for (const key of ['energy-kj_100g', 'energy_100g']) {
    const kj = num(n[key], 0, 900 * KJ_PER_KCAL);
    if (kj !== undefined) return kj / KJ_PER_KCAL;
  }
  return undefined;
}

const MICRO_FIELDS: Record<MicroKey, string> = {
  fiber: 'fiber', sugars: 'sugars', satFat: 'saturated-fat', sodium: 'sodium', potassium: 'potassium', calcium: 'calcium',
  iron: 'iron', magnesium: 'magnesium', zinc: 'zinc', vitA: 'vitamin-a', vitB6: 'vitamin-b6', vitB12: 'vitamin-b12',
  vitC: 'vitamin-c', vitD: 'vitamin-d', vitE: 'vitamin-e', vitK: 'vitamin-k', folate: 'vitamin-b9',
};
const PER_GRAM = { g: 1, mg: 1e3, µg: 1e6 };

/** The database gives every nutrient in grams per 100. */
function microsPer100(n: Json): Micros | undefined {
  const micros: Micros = {};
  for (const { key, unit, max } of NUTRIENTS) {
    const grams = num(n[`${MICRO_FIELDS[key]}_100g`], 0, max / PER_GRAM[unit]);
    if (grams !== undefined) micros[key] = grams * PER_GRAM[unit];
  }
  return Object.keys(micros).length > 0 ? micros : undefined;
}

function parseProduct(code: string, p: Json): LookupResult {
  const n = isObject(p.nutriments) ? p.nutriments : {};
  const name = text(p.product_name) ?? text(p.product_name_en) ?? text(p.generic_name);
  const brand = text(Array.isArray(p.brands) ? p.brands[0] : typeof p.brands === 'string' ? p.brands.split(',')[0] : undefined);

  // "per 100g" is the site's default even for drinks, so only an explicit "100ml" settles the unit.
  const servingUnit = unitInServingSize(p.serving_size) ?? unitOf(p.serving_quantity_unit);
  const unit: Unit = p.nutrition_data_per === '100ml' ? 'ml' : (unitOf(p.product_quantity_unit) ?? servingUnit ?? 'g');
  // A serving in the other unit (15 ml of ketchup sold by weight) cannot be converted, so leave it out.
  const quantity = num(p.serving_quantity, 0.1, 2000);
  const serving = servingUnit === undefined || servingUnit === unit ? quantity : undefined;
  const piece = pieceFromServing(p.serving_size, serving);
  const categories = Array.isArray(p.categories_tags) ? p.categories_tags : [];
  const snack = categories.length > 0 ? categories.some((c) => c === 'en:sweet-snacks' || c === 'en:bars') : undefined;
  const packUnit = unitOf(p.product_quantity_unit);
  const pack = packUnit === undefined || packUnit === unit ? num(p.product_quantity, 1, 20_000) : undefined;

  const kcal = kcalPer100(n);
  let per100: Nutrition | undefined;
  if (kcal !== undefined) {
    per100 = { kcal };
    const protein = num(n.proteins_100g, 0, 100);
    const carbs = num(n.carbohydrates_100g, 0, 100);
    const fat = num(n.fat_100g, 0, 100);
    if (protein !== undefined) per100.protein = protein;
    if (carbs !== undefined) per100.carbs = carbs;
    if (fat !== undefined) per100.fat = fat;
    const micros = microsPer100(n);
    if (micros) per100.micros = micros;
  }

  const known = {
    barcode: code, source: 'openfoodfacts' as const, unit,
    ...(brand && { brand }), ...(serving !== undefined && { serving }),
    ...(pack !== undefined && { pack }), ...(piece && !isUncounted(name ?? '') && { piece }),
    ...(snack !== undefined && { snack }),
  };
  if (name && per100) return { status: 'found', food: { ...known, name, per100 } };
  return { status: 'incomplete', partial: { ...known, ...(name && { name }), ...(per100 && { per100 }) } };
}

/**
 * Looks a canonical barcode up in Open Food Facts. Only the barcode is sent.
 * 'offline' covers every failure worth retrying: no network, timeout, server error, unreadable reply.
 * Rejects only when the caller's own signal aborts.
 */
export async function lookupBarcode(code: string, signal?: AbortSignal): Promise<LookupResult> {
  signal?.throwIfAborted();
  // A shared database would answer a shop's own code with some other shop's product.
  if (!/^(\d{8}|\d{13})$/.test(code) || isShopCode(code)) return { status: 'missing' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { status: 'offline' };

  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, TIMEOUT_MS);
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}?fields=${FIELDS}`, {
      signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
    });
    if (!res.ok && res.status !== 404) return { status: 'offline' };
    const body: unknown = await res.json();
    signal?.throwIfAborted();
    if (!isObject(body)) return { status: 'offline' };
    if (isObject(body.product) && Object.keys(body.product).length > 0) return parseProduct(code, body.product);
    // Only an answer in the API's own shape counts as "not in the database".
    return 'status' in body ? { status: 'missing' } : { status: 'offline' };
  } catch {
    signal?.throwIfAborted();
    return { status: 'offline' };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
