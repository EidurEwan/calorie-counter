import type { Food, Piece, Pieces } from '../types';
import { foodEmoji, PLATE } from './emoji';

/** Things people count, with their plurals. Label texts come in many languages, so common words map to the English one. */
const PLURALS: Record<string, string> = {
  piece: 'pieces', bar: 'bars', biscuit: 'biscuits', cookie: 'cookies', cracker: 'crackers', slice: 'slices', square: 'squares',
  sweet: 'sweets', stick: 'sticks', wafer: 'wafers', roll: 'rolls', cake: 'cakes', muffin: 'muffins', pancake: 'pancakes', waffle: 'waffles',
  tortilla: 'tortillas', bagel: 'bagels', doughnut: 'doughnuts', croissant: 'croissants', sandwich: 'sandwiches', patty: 'patties',
  nugget: 'nuggets', wing: 'wings', drumstick: 'drumsticks', strip: 'strips', egg: 'eggs', ball: 'balls',
  can: 'cans', bottle: 'bottles', scoop: 'scoops', fillet: 'fillets', taco: 'tacos', burrito: 'burritos',
};
const ALIASES: Record<string, string> = {
  pc: 'piece', pcs: 'piece', stück: 'piece', stücke: 'piece', stk: 'piece', pièce: 'piece', pièces: 'piece', pieza: 'piece', piezas: 'piece',
  pezzo: 'piece', pezzi: 'piece', stykki: 'piece', stykke: 'piece', styck: 'piece', stuk: 'piece', stuks: 'piece', unit: 'piece', units: 'piece',
  unité: 'piece', unités: 'piece', unidad: 'piece', unidades: 'piece', praline: 'piece', pralines: 'piece', chocolate: 'piece', chocolates: 'piece',
  barre: 'bar', barres: 'bar', riegel: 'bar', barrita: 'bar', barritas: 'bar', barretta: 'bar', barrette: 'bar', reep: 'bar',
  biscotto: 'biscuit', biscotti: 'biscuit', keks: 'biscuit', kekse: 'biscuit', galleta: 'biscuit', galletas: 'biscuit', kex: 'biscuit',
  tranche: 'slice', tranches: 'slice', scheibe: 'slice', scheiben: 'slice', fetta: 'slice', fette: 'slice', rebanada: 'slice', rebanadas: 'slice',
  carré: 'square', carrés: 'square', candy: 'sweet', candies: 'sweet', donut: 'doughnut', donuts: 'doughnut',
};
for (const [one, many] of Object.entries(PLURALS)) ALIASES[one] = ALIASES[many] = one;

/** Foods that are counted by their own name: a banana, two eggs. */
const ITEMS: Record<string, string> = {
  banana: 'bananas', plantain: 'plantains', apple: 'apples', orange: 'oranges', tangerine: 'tangerines', clementine: 'clementines', satsuma: 'satsumas',
  mandarin: 'mandarins', grapefruit: 'grapefruits', lemon: 'lemons', lime: 'limes', pear: 'pears', peach: 'peaches', nectarine: 'nectarines',
  apricot: 'apricots', plum: 'plums', mango: 'mangoes', papaya: 'papayas', kiwi: 'kiwis', avocado: 'avocados', fig: 'figs', date: 'dates',
  pomegranate: 'pomegranates', persimmon: 'persimmons', strawberry: 'strawberries', cherry: 'cherries', grape: 'grapes', melon: 'melons', tomato: 'tomatoes', carrot: 'carrots',
  cucumber: 'cucumbers', courgette: 'courgettes', aubergine: 'aubergines', eggplant: 'eggplants', potato: 'potatoes', 'sweet potato': 'sweet potatoes',
  onion: 'onions', leek: 'leeks', mushroom: 'mushrooms', pepper: 'peppers', radish: 'radishes', artichoke: 'artichokes', olive: 'olives', egg: 'eggs',
  croissant: 'croissants', bagel: 'bagels', muffin: 'muffins', doughnut: 'doughnuts',
};
Object.assign(PLURALS, ITEMS);
const ITEM_NAMES: Record<string, string> = { kiwifruit: 'kiwi', mangos: 'mango', donut: 'doughnut', donuts: 'doughnut' };
for (const [one, many] of Object.entries(ITEMS)) ITEM_NAMES[one] = ITEM_NAMES[many] = one;
/** No longer whole, or only part of one. */
const NOT_WHOLE = /\b(juice|canned|dried|dehydrated|dry|powder(ed)?|chips|french|fries|mashed|hash|frozen|sliced|chopped|diced|leaves|whites?|yolks?|substitute|mix|puree|scalloped|au gratin|candied)\b/i;

/** "Bananas, raw" is a banana. "Banana chips" and "Orange juice" are not. */
export function itemName(name: string, source: Food['source']): string | undefined {
  if (NOT_WHOLE.test(name)) return undefined;
  const words = name.split(',')[0]!.replace(/\(.*/, '').trim().toLowerCase().split(/\s+/);
  // USDA names lead with the food itself. Others may describe it first, such as "Pink Lady apples".
  for (let from = 0; from < (source === 'usda' ? 1 : words.length); from++) {
    const item = words.slice(from).join(' ');
    if (Object.hasOwn(ITEM_NAMES, item)) return from === 0 || foodEmoji(name) === foodEmoji(item) ? ITEM_NAMES[item] : undefined;
  }
  return undefined;
}

export interface Size { label: string; amount: number }

/** The weights of one whole item in the USDA list, by size. An empty label means no size was given. */
export function sizesOf(food: Food, name: string | undefined = itemName(food.name, food.source)): Size[] {
  const sizes: Size[] = [];
  if (!name || name !== itemName(food.name, food.source)) return sizes;
  for (const { label, amount } of food.portions ?? []) {
    const [, count, rest] = /^([\d.]+) (.+)$/.exec(label.toLowerCase().replace(/\(.*/, '').trim()) ?? [];
    if (!count || !rest || !(Number(count) > 0) || /yield|slice|wedge|half|cup|strip|spear|hole|stick|mini/.test(rest)) continue;
    const size = /\b(?:extra )?(?:small|medium|large)\b|\bjumbo\b/.exec(rest)?.[0] ?? '';
    const first = rest.replace(/,/g, ' ').split(/\s+/);
    const whole = (size && rest.startsWith(size)) || ['fruit', 'whole', 'each'].includes(first[0]!) ||
      ITEM_NAMES[first[0]!] === name || ITEM_NAMES[first.slice(0, 2).join(' ')] === name || first[0] === 'sweetpotato';
    if (whole && !sizes.some((s) => s.label === size)) sizes.push({ label: size, amount: amount / Number(count) });
  }
  return sizes.sort((a, b) => a.amount - b.amount);
}

function itemOf(food: Food): Piece | undefined {
  const name = itemName(food.name, food.source);
  const sizes = sizesOf(food, name);
  // The list describes eggs by the large one.
  const usual = (name === 'egg' ? ['large', 'medium', ''] : ['medium', '', 'large', 'small']).map((l) => sizes.find((s) => s.label === l)).find(Boolean) ?? sizes[0];
  if (!name) return undefined;
  if (usual) return { name, amount: usual.amount };
  // "1 piece, whole" of a mushroom is a mushroom.
  const piece = food.portions?.map(pieceFromPortion).find((p) => p?.name === 'piece');
  return piece && { name, amount: piece.amount };
}

const MEASURES = new Set(['g', 'gr', 'gram', 'grams', 'gramme', 'grammes', 'kg', 'mg', 'ml', 'cl', 'dl', 'l', 'oz', 'fl', 'lb', 'inch', 'cm', 'mm', 'kcal', 'cal', 'kj']);

function toNumber(text: string): number {
  const [top, bottom] = text.replace(/,/g, '.').split('/').map(Number);
  return bottom === undefined ? top! : top! / bottom;
}

/** "2 biscuits (25 g)" means 2 biscuits. A weight in front of the word is not a count. */
function countIn(text: string): { name: string; count: number } | undefined {
  let count = 1;
  for (const [, number, word] of text.normalize('NFC').toLowerCase().matchAll(/(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?)?\s*(\p{L}+)/gu)) {
    if (number) count = toNumber(number);
    if (MEASURES.has(word!)) count = 1;
    else if (Object.hasOwn(ALIASES, word!)) return count > 0 && Number.isFinite(count) ? { name: ALIASES[word!]!, count } : undefined;
  }
  return undefined;
}

/** What a label calls its serving, when that is something to count. `amount` is the whole serving. */
export function pieceFromServing(text: unknown, amount: number | undefined): Piece | undefined {
  const found = typeof text === 'string' && amount ? countIn(text) : undefined;
  return found && amount ? { name: found.name, amount: amount / found.count } : undefined;
}

/** From a named amount in the USDA list: "1 bar (1 oz)", "10 pieces", "1 serving 6 pieces". Not "1 cup pieces". */
function pieceFromPortion({ label, amount }: { label: string; amount: number }): Piece | undefined {
  const [, count, rest] = /^([\d.]+) (.+)$/.exec(label.replace(/\(.*/, '').trim()) ?? [];
  if (!count || !rest) return undefined;
  if (rest.startsWith('serving ')) return pieceFromServing(rest.slice(8), amount);
  const word = /^\p{L}+/u.exec(rest.toLowerCase())?.[0] ?? '';
  return Object.hasOwn(ALIASES, word) && Number(count) > 0 ? { name: ALIASES[word]!, amount: amount / Number(count) } : undefined;
}

export const samePiece = (a: Piece, b: Piece) => a.name === b.name && Math.abs(a.amount - b.amount) <= 0.02 * b.amount;

/** Hot dogs, sausages and cuts of meat or fish, where "1 piece" says little. */
const UNCOUNTED = new Set(['🌭', '🥩', '🍖', '🐟']);
export const isUncounted = (name: string) => UNCOUNTED.has(foodEmoji(name));

/** Pieces and bars are only offered for food that comes that way, such as sweets, chocolate, biscuits and snack bars. */
export function usualPieces({ name, source, unit, snack }: Food): string[] {
  const item = itemName(name, source);
  if (item) return source === 'usda' ? [] : [item];
  if (snack !== undefined) return snack ? ['piece', 'bar'] : [];
  const bar = /\bbars?\b/i.test(name) ? ['bar'] : [];
  if (source === 'usda') return /^cand(y|ies)\b/i.test(name) ? ['piece', 'bar'] : /^cookies\b/i.test(name) ? ['piece'] : bar;
  const emoji = foodEmoji(name);
  // Brand names such as Toffifee are not recognised, so those keep the choice.
  if (emoji === '🍫' || emoji === '🍬' || (emoji === PLATE && unit === 'g')) return ['piece', 'bar'];
  return ['🍪', '🎂', '🍦'].includes(emoji) ? ['piece', ...bar] : bar;
}

const MOST = 2;

/** The countable units of a food: what was counted before comes first. */
export function piecesOf(food: Food): Piece[] {
  const found: Piece[] = food.piece ? [food.piece] : [];
  const item = itemOf(food);
  if (item && item.name !== food.piece?.name) found.push(item);
  for (const portion of food.portions ?? []) {
    const piece = pieceFromPortion(portion);
    if (piece && piece.name !== item?.name && !(piece.name === 'piece' && (item || isUncounted(food.name))) && !found.some((p) => samePiece(p, piece))) found.push(piece);
  }
  return found.slice(0, MOST);
}

/** A starting point for the weight of one: the label's serving, unless that is more than the whole pack. For a bar, the pack. */
export function suggestedWeight(food: Food, name: string): number | undefined {
  const { serving, pack } = food;
  if (serving && (!pack || serving <= pack)) return serving;
  return name === 'bar' ? pack : undefined;
}

/** How many make up the pack, when they do so evenly. */
export function countInPack(pack: number | undefined, each: number | undefined): number | undefined {
  if (!pack || !each) return undefined;
  const count = Math.round(pack / each);
  return count > 0 && Math.abs(pack / each - count) <= 0.03 * count ? count : undefined;
}

const twoDecimals = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });

export const pieceName = (name: string, count: number) => (count > 0 && count <= 1 ? name : (PLURALS[name] ?? `${name}s`));
export const formatPieces = ({ count, name }: Pieces) => `${count === 0.5 ? '½' : twoDecimals.format(count)} ${pieceName(name, count)}`;

export interface Portion { amount: number; pieces?: Pieces }

/** One of what the food is counted in. The weight may be a guess from the serving, which the amount screen says. */
function countedUnit(food: Food): Piece | undefined {
  const known = piecesOf(food)[0];
  if (known) return known;
  const usual = usualPieces(food);
  if (!food.serving) return undefined;
  // A serving that is the whole pack is a bar, a smaller one is a piece.
  const name = usual.includes('bar') && (usual.length === 1 || (food.pack !== undefined && food.serving >= 0.9 * food.pack)) ? 'bar' : usual[0];
  const amount = name && suggestedWeight(food, name);
  return name && amount ? { name, amount } : undefined;
}

/** What the amount screen opens on: counted whenever the food can be, or else by weight. */
export function openingPortion(food: Food): Portion {
  if (food.lastAmount && food.lastPieces) return { amount: food.lastAmount, pieces: food.lastPieces };
  const one = countedUnit(food);
  if (!one) return { amount: food.lastAmount ?? food.serving ?? 100 };
  const count = countInPack(food.lastAmount, one.amount) ?? 1;
  return { amount: count * one.amount, pieces: { count, name: one.name } };
}

/** What one tap logs: exactly the same as last time. */
export function usualPortion(food: Food): Portion {
  return food.lastAmount ? { amount: food.lastAmount, ...(food.lastPieces && { pieces: food.lastPieces }) } : openingPortion(food);
}
