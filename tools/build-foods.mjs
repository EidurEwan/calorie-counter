// Builds src/data/foods.json from two public domain USDA FoodData Central downloads:
//   node tools/build-foods.mjs <SR Legacy csv folder> <Foundation Foods json file>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [srDir, foundationFile] = process.argv.slice(2);
if (!srDir || !foundationFile) throw new Error('Pass the SR Legacy folder and the Foundation Foods file.');

// Order matters: it is the column order in the output. First id with a value wins.
const MACROS = [['kcal', [1008, 2048, 2047]], ['protein', [1003]], ['carbs', [1005]], ['fat', [1004]]];
const MICROS = [
  ['fiber', [1079]], ['potassium', [1092]], ['calcium', [1087]], ['iron', [1089]], ['magnesium', [1090]], ['zinc', [1095]],
  ['vitA', [1106]], ['vitB6', [1175]], ['folate', [1177, 1190]], ['vitB12', [1178]], ['vitC', [1162]], ['vitD', [1114]],
  ['vitE', [1109]], ['vitK', [1185]], ['satFat', [1258]], ['sugars', [2000, 1063]], ['sodium', [1093]],
];

function* csv(file) {
  const text = readFileSync(join(srDir, file), 'utf8');
  let header;
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const cells = [...line.matchAll(/"((?:[^"]|"")*)"(?:,|$)|([^,]*)(?:,|$)/g)].map((m) => (m[1] ?? m[2] ?? '').replaceAll('""', '"'));
    if (!header) header = cells;
    else yield Object.fromEntries(header.map((h, i) => [h, cells[i]]));
  }
}

const pick = (values, ids) => {
  for (const id of ids) {
    const v = values.get(id);
    if (Number.isFinite(v)) return Math.max(0, v); // "By difference" values can dip just below zero.
  }
  return undefined;
};
const short = (n) => (n === undefined ? null : Number(n.toPrecision(3)));
const nutrientsOf = (values) => ({
  macros: MACROS.map(([, ids]) => pick(values, ids)),
  micros: MICROS.map(([, ids]) => pick(values, ids)),
});
const portion = (amount, label, grams) => {
  const text = `${Number(amount) || 1} ${label}`.replace(/\s+/g, ' ').trim();
  if (/^[\d.]+ (oz|lb|fl oz|ounce|pound)\b/i.test(text)) return undefined; // The app is metric.
  return label && label.length <= 40 && Number(grams) > 0 ? [text, Number(Number(grams).toFixed(1))] : undefined;
};

const wanted = new Set([...MACROS, ...MICROS].flatMap(([, ids]) => ids));
const foods = new Map();
for (const f of csv('food.csv')) {
  foods.set(f.fdc_id, { id: Number(f.fdc_id), name: f.description, category: Number(f.food_category_id), values: new Map(), portions: [] });
}
for (const n of csv('food_nutrient.csv')) {
  const id = Number(n.nutrient_id);
  if (wanted.has(id) && n.amount !== '') foods.get(n.fdc_id)?.values.set(id, Number(n.amount));
}
const units = new Map([...csv('measure_unit.csv')].map((u) => [u.id, u.name]));
for (const p of [...csv('food_portion.csv')].sort((a, b) => a.seq_num - b.seq_num)) {
  const unit = p.measure_unit_id === '9999' ? '' : (units.get(p.measure_unit_id) ?? '');
  const made = portion(p.amount, [unit, p.modifier || p.portion_description].filter(Boolean).join(', '), p.gram_weight);
  if (made) foods.get(p.fdc_id)?.portions.push(made);
}
const byNdb = new Map([...csv('sr_legacy_food.csv')].map((r) => [Number(r.NDB_number), r.fdc_id]));

const all = new Map([...foods.values()].map((f) => [String(f.id), { ...f, ...nutrientsOf(f.values) }]));
let updated = 0;
let added = 0;
for (const f of JSON.parse(readFileSync(foundationFile, 'utf8')).FoundationFoods) {
  const fresh = nutrientsOf(new Map(f.foodNutrients.map((n) => [n.nutrient?.id, n.amount])));
  const old = all.get(byNdb.get(Number(f.ndbNumber)) ?? '');
  const complete = fresh.macros.every((v) => v !== undefined);
  if (old) {
    // Calories and macros only change together, so they always describe the same sample.
    if (complete) old.macros = fresh.macros;
    old.micros = old.micros.map((v, i) => fresh.micros[i] ?? v);
    updated++;
  } else if (complete) {
    const portions = (f.foodPortions ?? [])
      .map((p) => portion(p.amount ?? p.value, [p.measureUnit?.name === 'undetermined' ? '' : p.measureUnit?.name, p.modifier].filter(Boolean).join(', '), p.gramWeight))
      .filter(Boolean);
    all.set(`f${f.fdcId}`, { id: f.fdcId, name: f.description, category: 0, portions, ...fresh });
    added++;
  }
}

/** The first few, and every size of one whole item, so that a medium banana is never cut off. */
const usefulPortions = (portions) => portions.filter(([label], i) => i < 4 || /^1 (extra small|small|medium|large|extra large|jumbo|fruit|whole)\b/i.test(label));

const rows = [...all.values()]
  .filter((f) => f.macros[0] !== undefined && f.macros[0] <= 910)
  .map((f) => [f.id, f.name.replace(/\s*\(Includes foods for USDA's[^)]*\)/g, '').replace(/\s+/g, ' ').trim(), f.category, f.macros.map(short), f.micros.map(short), usefulPortions(f.portions)]);
const out = { version: 1, micros: MICROS.map(([key]) => key), foods: rows };
writeFileSync(new URL('../src/data/foods.json', import.meta.url), JSON.stringify(out));
console.log({ foods: rows.length, updatedFromFoundation: updated, addedFromFoundation: added, dropped: all.size - rows.length });
