import { expect, it } from 'vitest';
import type { Food } from '../types';
import { countInPack, formatPieces, itemName, openingPortion, pieceFromServing, piecesOf, sizesOf, suggestedWeight, usualPieces, usualPortion } from './pieces';

const food = (extra: Partial<Food>): Food => ({ id: 'a', name: 'A', source: 'custom', unit: 'g', updatedAt: 0, per100: { kcal: 500 }, ...extra });

it.each([
  ['1 bar (21.5 g)', 21.5, 'bar', 21.5],
  ['2 biscuits (25 g)', 25, 'biscuit', 12.5],
  ['43g (2 small bars)', 43, 'bar', 21.5],
  ['1 serving (3 pieces) (25 g)', 25, 'piece', 25 / 3],
  ['25 g (bar)', 25, 'bar', 25],
  ['1/2 bar (25 g)', 25, 'bar', 50],
  ['3 Stück (25 g)', 25, 'piece', 25 / 3],
  ['1 barre (21,5 g)', 21.5, 'bar', 21.5],
])('reads what is counted from "%s"', (text, amount, name, each) => {
  const piece = pieceFromServing(text, amount);
  expect(piece?.name).toBe(name);
  expect(piece?.amount).toBeCloseTo(each);
});

it.each([['8.3 g', 8.3], ['1 portion (30 g)', 30], ['0 bars', 30], ['1 bar', undefined], [undefined, 30]])('finds nothing to count in %s', (text, amount) => {
  expect(pieceFromServing(text, amount)).toBeUndefined();
});

it('reads the USDA portions, drops repeats and leaves measures alone', () => {
  const portions = (...list: [string, number][]) => piecesOf(food({ portions: list.map(([label, amount]) => ({ label, amount })) }));
  expect(portions(['1 bar (1.5 oz)', 43], ['1 bar (1 oz)', 28], ['1 bar', 28.2])).toEqual([{ name: 'bar', amount: 43 }, { name: 'bar', amount: 28 }]);
  expect(portions(['10 pieces', 40])).toEqual([{ name: 'piece', amount: 4 }]);
  expect(portions(['1 serving 6 pieces', 42])).toEqual([{ name: 'piece', amount: 7 }]);
  expect(portions(['1 serving 2.1 oz bar', 60])).toEqual([{ name: 'bar', amount: 60 }]);
  expect(portions(['1 cup pieces', 100], ['1 cup slices', 90], ['1 large', 50], ['1 serving', 30])).toEqual([]);
});

it('puts what was counted before first', () => {
  expect(piecesOf(food({ piece: { name: 'piece', amount: 8 }, portions: [{ label: '1 bar', amount: 40 }] })).map((p) => p.name)).toEqual(['piece', 'bar']);
});

it('suggests a weight from the serving or the pack, but never more than the pack', () => {
  expect(suggestedWeight(food({ serving: 8.3, pack: 125 }), 'piece')).toBe(8.3);
  expect(suggestedWeight(food({ serving: 100, pack: 51 }), 'bar')).toBe(51);
  expect(suggestedWeight(food({ serving: 100, pack: 51 }), 'piece')).toBeUndefined();
  expect(suggestedWeight(food({}), 'bar')).toBeUndefined();
  expect(countInPack(125, 8.3)).toBe(15);
  expect(countInPack(125, 50)).toBeUndefined();
});

it('writes counts in words', () => {
  expect([0.5, 1, 1.5, 3].map((count) => formatPieces({ count, name: 'bar' }))).toEqual(['½ bar', '1 bar', '1.5 bars', '3 bars']);
  expect(formatPieces({ count: 2, name: 'patty' })).toBe('2 patties');
});

it('starts from last time, then one piece from the label, then a serving', () => {
  const piece = { name: 'bar', amount: 21.5 };
  expect(usualPortion(food({ piece, serving: 43, lastAmount: 43, lastPieces: { count: 2, name: 'bar' } }))).toEqual({ amount: 43, pieces: { count: 2, name: 'bar' } });
  expect(usualPortion(food({ piece, lastAmount: 30 }))).toEqual({ amount: 30 });
  expect(usualPortion(food({ piece, serving: 43 }))).toEqual({ amount: 21.5, pieces: { count: 1, name: 'bar' } });
  expect(usualPortion(food({ name: 'Porridge oats', serving: 43 }))).toEqual({ amount: 43 });
});

it.each<[string, Partial<Food>, string[]]>([
  ['Hot dogs', {}, []],
  ['Frankfurter, beef, heated', { source: 'usda' }, []],
  ['Chicken breast', {}, []],
  ['Chicken, broiler, breast, raw', { source: 'usda' }, []],
  ['Beverages, chocolate powder', { source: 'usda' }, []],
  ['Porridge oats', {}, []],
  ['Fizzy thing', { unit: 'ml' }, []],
  ['Toffifee', { source: 'openfoodfacts' }, ['piece', 'bar']],
  ['Toffifee', { snack: true }, ['piece', 'bar']],
  ['Nutella', { snack: false }, []],
  ['Dark chocolate', {}, ['piece', 'bar']],
  ['Granola bar', {}, ['bar']],
  ['Biscuits', {}, ['piece']],
  ['Candies, fudge, vanilla', { source: 'usda' }, ['piece', 'bar']],
])('offers pieces and bars for %s %j: %j', (name, extra, expected) => {
  expect(usualPieces(food({ name, ...extra }))).toEqual(expected);
});

it('does not count hot dogs or cuts of meat by the piece', () => {
  expect(piecesOf(food({ name: 'Frankfurter, chicken', portions: [{ label: '1 link', amount: 45 }] }))).toEqual([]);
  expect(piecesOf(food({ name: 'Beef, brisket', portions: [{ label: '1 piece', amount: 900 }] }))).toEqual([]);
  expect(piecesOf(food({ name: 'Bread, white', portions: [{ label: '1 slice', amount: 29 }] }))).toEqual([{ name: 'slice', amount: 29 }]);
});

const listed = (name: string, ...list: [string, number][]) => food({ name, source: 'usda', portions: list.map(([label, amount]) => ({ label, amount })) });

it.each<[string, Food['source'], string | undefined]>([
  ['Bananas, raw', 'usda', 'banana'], ['Banana', 'custom', 'banana'], ['Free range eggs', 'openfoodfacts', 'egg'], ['Pink Lady apples', 'label', 'apple'],
  ['Kiwifruit, green, raw', 'usda', 'kiwi'], ['Sweet potato, raw', 'usda', 'sweet potato'],
  ['Bananas, dehydrated, or banana powder', 'usda', undefined], ['Orange juice, raw', 'usda', undefined], ['Potatoes, french fried', 'usda', undefined],
  ['Egg, white, raw', 'usda', undefined], ['Dark chocolate orange', 'custom', undefined], ['Hot dogs', 'custom', undefined], ['Soup, tomato', 'usda', undefined],
])('names one of "%s" (%s): %s', (name, source, item) => {
  expect(itemName(name, source)).toBe(item);
});

it('counts a banana as a banana, by size', () => {
  const banana = listed('Bananas, raw', ['1 cup, sliced', 150], ['1 extra small (less than 6" long)', 81], ['1 medium (7" long)', 118], ['1 large (8" long)', 136]);
  expect(piecesOf(banana)).toEqual([{ name: 'banana', amount: 118 }]);
  expect(sizesOf(banana)).toEqual([{ label: 'extra small', amount: 81 }, { label: 'medium', amount: 118 }, { label: 'large', amount: 136 }]);
  expect(usualPieces(banana)).toEqual([]);
  expect(usualPortion(banana)).toEqual({ amount: 118, pieces: { count: 1, name: 'banana' } });
  expect([1, 2].map((count) => formatPieces({ count, name: 'banana' }))).toEqual(['1 banana', '2 bananas']);
  expect(usualPortion({ ...banana, lastAmount: 70 })).toEqual({ amount: 70 });
});

it('reads one whole item however the list puts it', () => {
  expect(piecesOf(listed('Egg, whole, raw, fresh', ['1 large', 50], ['1 jumbo', 63], ['1 medium', 44]))).toEqual([{ name: 'egg', amount: 50 }]);
  expect(piecesOf(listed('Potatoes, flesh and skin, raw', ['1 Potato medium (2" dia)', 213]))).toEqual([{ name: 'potato', amount: 213 }]);
  expect(piecesOf(listed('Limes, raw', ['1 fruit (2" dia)', 67]))).toEqual([{ name: 'lime', amount: 67 }]);
  expect(piecesOf(listed('Mushrooms, portabella, raw', ['1 piece whole', 84]))).toEqual([{ name: 'mushroom', amount: 84 }]);
  expect(piecesOf(listed('Doughnuts, glazed', ['1 doughnut hole', 13], ['1 doughnut, medium', 60]))).toEqual([{ name: 'doughnut', amount: 60 }]);
  expect(piecesOf(listed('Orange juice, raw', ['1 fruit yields', 86]))).toEqual([]);
});

it('counts your own bananas by name too, once their weight is known', () => {
  expect(usualPieces(food({ name: 'Banana' }))).toEqual(['banana']);
});

it('opens on a count whenever the food can be counted', () => {
  const roll = listed('Rolls, hamburger or hotdog, plain', ['1 roll 1 serving', 44]);
  expect(openingPortion(roll)).toEqual({ amount: 44, pieces: { count: 1, name: 'roll' } });
  // Weighed last time: one roll here, but one tap still repeats the 100 g.
  expect(openingPortion({ ...roll, lastAmount: 100 })).toEqual({ amount: 44, pieces: { count: 1, name: 'roll' } });
  expect(usualPortion({ ...roll, lastAmount: 100 })).toEqual({ amount: 100 });
  expect(openingPortion({ ...roll, lastAmount: 88 })).toEqual({ amount: 88, pieces: { count: 2, name: 'roll' } });
  expect(openingPortion({ ...roll, lastAmount: 132, lastPieces: { count: 3, name: 'roll' } })).toEqual({ amount: 132, pieces: { count: 3, name: 'roll' } });
});

it('opens a scanned snack on one piece or bar, and other food on its weight', () => {
  expect(openingPortion(food({ name: 'Toffifee', snack: true, serving: 8.3, pack: 125 })).pieces).toEqual({ count: 1, name: 'piece' });
  expect(openingPortion(food({ name: 'Snickers', snack: true, serving: 50, pack: 50 })).pieces).toEqual({ count: 1, name: 'bar' });
  expect(openingPortion(food({ name: 'Mars', snack: true, serving: 100, pack: 51 }))).toEqual({ amount: 51, pieces: { count: 1, name: 'bar' } });
  expect(openingPortion(food({ name: 'Toffifee', source: 'openfoodfacts', serving: 8.3 })).pieces).toEqual({ count: 1, name: 'piece' });
  expect(openingPortion(food({ name: 'Porridge oats', serving: 40 }))).toEqual({ amount: 40 });
  expect(openingPortion(food({ name: 'Hot dogs' }))).toEqual({ amount: 100 });
  expect(openingPortion(food({ name: 'Philadelphia', snack: false, serving: 30 }))).toEqual({ amount: 30 });
});
