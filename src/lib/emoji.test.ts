import { describe, expect, it } from 'vitest';
import { entryEmoji, exerciseEmoji, foodEmoji } from './emoji';

describe('food emoji', () => {
  it.each([
    ['Fish, salmon, Atlantic, farmed, cooked, dry heat', '🐟'], ['Egg, whole, raw, fresh', '🥚'], ['Eggplant, raw', '🍆'],
    ['Pork, cured, bacon, cooked, baked', '🥓'], ['Potatoes, mashed, home-prepared, whole milk and butter added', '🥔'],
    ['Sweet potato, cooked', '🍠'], ['Peanut butter, smooth style', '🥜'], ['Butter, salted', '🧈'], ['Bananas, raw', '🍌'],
    ['Rice, white, long-grain, regular, cooked', '🍚'], ['Beverages, tea, black, brewed', '🫖'], ['Alcoholic beverage, wine, table, red', '🍷'],
    ['Candies, milk chocolate', '🍫'], ['Milk, whole, 3.25% milkfat', '🥛'], ['Oat drink', '🥣'], ['Nutella', '🍫'],
    ['Chicken with rice', '🍗'], ['Coffee shop breakfast', '☕'], ['Pineapple, raw', '🍍'], ['Grapefruit, raw', '🍊'],
    ['Something homemade', '🍽️'], ['', '🍽️'],
  ])('%s', (name, emoji) => expect(foodEmoji(name)).toBe(emoji));
});

describe('exercise emoji', () => {
  it.each([['Morning run', '🏃'], ['Long walk', '🚶'], ['Gym', '🏋️'], ['Exercise', '💪'], ['Brunch prep', '💪']])('%s', (n, e) => expect(exerciseEmoji(n)).toBe(e));
  it('uses the entry kind', () => {
    expect(entryEmoji({ kind: 'exercise', name: 'Squash' })).toBe('🏸');
    expect(entryEmoji({ kind: 'quick', name: 'Squash' })).toBe('🥬');
  });
});
