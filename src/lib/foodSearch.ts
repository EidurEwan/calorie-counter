import type { Food, MicroKey, Micros } from '../types';

type Row = [id: number, name: string, category: number, macros: (number | null)[], micros: (number | null)[], portions: [string, number][]];
interface FoodFile { version: 1; micros: MicroKey[]; foods: Row[] }

/** A USDA food, prepared for searching. */
export interface RefFood {
  food: Food; words: string[];
  /** The words naming the food itself. */
  lead: string[];
  unusual: boolean; penalty: number;
}

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f']/g, '');
const wordsOf = (s: string) => plain(s).split(/[^a-z0-9%]+/).filter(Boolean);
const singular = (w: string) =>
  w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y`
  : w.length > 4 && /(oes|ches|shes)$/.test(w) ? w.slice(0, -2)
  : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;

/** British names, and what the American data calls them. Every word of one alternative must match. */
const ALSO: Record<string, string[]> = {
  aubergine: ['eggplant'], courgette: ['zucchini'], prawn: ['shrimp'], rocket: ['arugula'], coriander: ['cilantro'],
  mince: ['ground'], minced: ['ground'], beetroot: ['beet'], swede: ['rutabaga'], crisp: ['potato chips'], porridge: ['oats cooked'],
  yoghurt: ['yogurt'], wholemeal: ['whole wheat'], wholewheat: ['whole wheat'], gammon: ['ham'], sultana: ['raisin'],
  skimmed: ['nonfat', 'skim'], sweetcorn: ['corn sweet'], cornflour: ['cornstarch'], rapeseed: ['canola'], treacle: ['molasses'],
  biscuit: ['cookie'], tinned: ['canned'], maize: ['corn'], satsuma: ['tangerine'], clementine: ['clementines'], gherkin: ['pickle'],
  mangetout: ['peas edible podded'], chip: ['french fried'], kipper: ['herring kippered'], lager: ['beer'], fizzy: ['carbonated'],
  chilli: ['chili', 'hot chili'], houmous: ['hummus'], muesli: ['granola'], pitta: ['pita'], omelette: ['omelet'], doughnut: ['doughnuts'],
  basmati: ['white long grain'], jasmine: ['white long grain'], ketchup: ['catsup'],
};
const PHRASES: [RegExp, string][] = [
  [/\bsemi[- ]?skimmed\b/g, 'reduced fat 2%'], [/\bfull[- ]fat milk\b/g, 'milk whole'], [/\bspring onions?\b/g, 'onions spring'],
  [/\bjacket potato(es)?\b/g, 'potato baked'], [/\bbroad beans?\b/g, 'broadbeans'], [/\bbutter beans?\b/g, 'lima beans'],
  [/\bdouble cream\b/g, 'cream heavy'], [/\bicing sugar\b/g, 'sugar powdered'], [/\bstreaky bacon\b/g, 'bacon'],
  [/\bporridge oats\b/g, 'oats'], [/\bpeanut butter\b/g, 'peanut butter smooth'],
];

// Fast food, baby food, restaurant and similar categories rarely hold what a short search means.
const SPECIAL = new Set([3, 21, 24, 25, 27]);

/** First words that name a group, where the food itself comes second: "Nuts, almonds". */
const GROUPS = new Set(['nut', 'fish', 'crustacean', 'mollusk', 'cereal', 'beverage', 'snack', 'candy', 'spice', 'seed', 'fast food', 'nut and seed', 'alcoholic beverage']);

/** Variants people rarely mean unless they say so. */
const UNUSUAL = /imitation|low sodium|reduced sodium|overripe|chicory|sheep|goat|fortified|reduced fat|low ?fat|nonfat|fat[- ]free|gluten|puffed|sprouted|unprepared|nuggets?|leaves|stalks|canned|frozen|raw, skin|, skin,|with added|glutinous|mechanically|from concentrate|baby|salt added|flour|meatless|turkey|\blight\b|diet|cholesterol|minced|tofu|restaurant/i;

/** The plain version of foods people log most, which the data does not mark. */
const EVERYDAY = [
  /^Egg, whole, (raw, fresh|cooked, (hard-boiled|fried|scrambled|poached))$/, /^Milk, whole, 3\.25%/, /^Milk, (reduced fat|lowfat|nonfat), fluid/,
  /^Chicken, broilers or fryers, breast, (meat only|skinless, boneless, meat only), (raw|cooked, (roasted|grilled|braised))/, /^Chicken, breast, boneless, skinless, raw/,
  /^Rice, white, long-grain, regular, (raw|cooked|enriched, cooked)/, /^Rice, white, long grain/,
  /^Bread, (white|whole-wheat), commercially prepared$/, /^Bread, white, commercially prepared/, /^Apples, raw, with skin/, /^Bananas, raw/,
  /^Nuts, almonds(, whole, raw)?$/, /^Fish, salmon, Atlantic, farm(ed| raised), (raw|cooked)/, /^Cheese, cheddar$/, /^Oil, olive, (salad|extra)/,
  /^Potatoes, (flesh and skin, raw|baked, flesh and skin|boiled, cooked without skin)/, /^Tomatoes, red, ripe, raw, year round/, /^Avocados?, raw, all/,
  /^Cereals, oats, regular and quick, (not fortified, dry|unenriched, cooked with water)/, /^Oats, whole grain, rolled/, /^Cereals, oats, regular and quick and instant, unenriched, cooked with water/,
  /^Beverages, coffee, brewed, prepared with tap water$/, /^Beverages, tea, black, brewed, prepared with tap water$/,
  /^Pasta, (cooked|dry), (un)?enriched(, without added salt)?$/, /^Fast foods, potato, french fried/, /^Snacks, potato chips, plain, salted/,
  /^Candies, milk chocolate$/, /^Orange juice, raw/, /^Yogurt, (Greek, )?plain, (whole milk|nonfat|low ?fat)/, /^Peanut butter, smooth style, with salt/,
  /^Beef, ground, (80|85|90)%.*(raw|pan-broiled)/, /^Butter, salted/, /^Tofu, raw, firm/, /^Lentils, (raw|mature seeds, cooked)/, /^Honey$/, /^Sugars, granulated/,
];

/** Common too, but less so than the foods above when both match. */
const COMMON = [
  /^Rice, brown, long-grain, (raw|cooked)/, /^Pork, cured, bacon, (cooked, (pan-fried|baked|broiled)|unprepared)/, /^Mushrooms, white, raw/,
  /^Salad dressing, mayonnaise, regular/, /^Mayonnaise, regular/, /^Catsup$/, /^Alcoholic beverage, beer, regular, all/, /^Ham, sliced/,
  /^Pizza, cheese topping, regular crust/, /^Fish, tuna, light, canned in (water|oil), drained/, /^Cucumber, with peel, raw/,
];

export function prepare(file: FoodFile): RefFood[] {
  return file.foods.map(([id, name, category, macros, amounts, portions]) => {
    const micros: Micros = {};
    file.micros.forEach((key, i) => {
      const amount = amounts[i];
      if (amount !== null && amount !== undefined) micros[key] = amount;
    });
    const [kcal, protein, carbs, fat] = macros;
    const food: Food = {
      id: `usda:${id}`, name, source: 'usda', unit: 'g', updatedAt: 0,
      per100: {
        kcal: kcal ?? 0,
        ...(protein != null && { protein }), ...(carbs != null && { carbs }), ...(fat != null && { fat }),
        micros,
      },
      ...(portions.length > 0 && { portions: portions.map(([label, amount]) => ({ label, amount })) }),
    };
    const branded = /\b[A-Z]{3,}\b/.test(name);
    const segments = name.split(',').map((part) => wordsOf(part).map(singular));
    const grouped = segments.length > 1 && GROUPS.has((segments[0] ?? []).join(' '));
    const everyday = EVERYDAY.some((r) => r.test(name));
    const common = COMMON.some((r) => r.test(name));
    return {
      food, words: segments.flat(), lead: segments[grouped ? 1 : 0] ?? [], unusual: UNUSUAL.test(name),
      penalty: name.length / 12 + (everyday ? -26 : common ? -18 : (SPECIAL.has(category) ? 12 : 0) + (branded ? 10 : 0)),
    };
  });
}

/** 3 for the whole word, 1 for its beginning, 0 for no match. */
const matchWord = (words: string[], w: string) => (words.includes(w) ? 3 : w.length > 1 && words.some((x) => x.startsWith(w)) ? 1 : 0);

function matchToken(words: string[], token: string): number {
  let best = matchWord(words, token);
  for (const phrase of ALSO[token] ?? []) {
    const scores = wordsOf(phrase).map((w) => matchWord(words, singular(w)));
    if (scores.every((s) => s === 3)) best = Math.max(best, 3);
  }
  return best;
}

const queryTokens = (query: string) => {
  let q = plain(query);
  for (const [from, to] of PHRASES) q = q.replace(from, to);
  return [...new Set(wordsOf(q).map(singular))];
};

export function searchFoods(index: RefFood[], query: string, limit = 40): Food[] {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return [];
  const asked = tokens.join(' ');
  const hits: { food: Food; score: number }[] = [];
  for (const ref of index) {
    let score = -ref.penalty;
    let matched = true;
    for (const token of tokens) {
      const m = matchToken(ref.words, token);
      if (m === 0) { matched = false; break; }
      score += m * 8;
      // What a food mainly is comes first in its name.
      if (matchToken(ref.lead.slice(0, 1), token) === 3) score += 14;
      else if (matchToken(ref.lead, token) === 3) score += 8;
    }
    if (!matched) continue;
    if (ref.lead.join(' ') === asked) score += 10;
    // Asking for "reduced fat" or "canned" makes that variant the wanted one.
    if (ref.unusual && !UNUSUAL.test(asked)) score -= 9;
    if (ref.words.includes('raw')) score += 5;
    else if (ref.words.includes('cooked')) score += 3;
    if (ref.words.includes('dehydrated') || ref.words.includes('dried') || ref.words.includes('powder')) score -= tokens.some((t) => /^(dried|dehydrated|powder)/.test(t)) ? 0 : 8;
    hits.push({ food: ref.food, score });
  }
  return hits.sort((a, b) => b.score - a.score || a.food.name.localeCompare(b.food.name)).slice(0, limit).map((h) => h.food);
}

/** The same matching for foods already saved, kept in the order given. */
export function filterSaved(foods: Food[], query: string): Food[] {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return [];
  return foods.filter((f) => {
    const words = wordsOf(`${f.name} ${f.brand ?? ''}`).map(singular);
    return tokens.every((t) => matchToken(words, t) > 0);
  });
}

let loading: Promise<RefFood[]> | undefined;

/** Fetched on the first search, then kept. A failed load can be tried again. */
export function loadFoods(): Promise<RefFood[]> {
  loading ??= (async () => {
    const { default: url } = await import('../data/foods.json?url');
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Food list: ${res.status}`);
    return prepare((await res.json()) as FoodFile);
  })().catch((e: unknown) => {
    loading = undefined;
    throw e;
  });
  return loading;
}

/** A food from the list as it was saved, with the named amounts the list has now. */
export async function withListedPortions(food: Food): Promise<Food> {
  if (food.source !== 'usda') return food;
  const listed = (await loadFoods().catch(() => [])).find((f) => f.food.id === food.id)?.food.portions;
  return listed ? { ...food, portions: listed } : food;
}
