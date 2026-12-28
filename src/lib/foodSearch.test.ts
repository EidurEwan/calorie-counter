import { describe, expect, it } from 'vitest';
import raw from '../data/foods.json?raw';
import type { LogEntry } from '../types';
import { nutritionWarning, scaleNutrition } from './calc';
import { filterSaved, prepare, searchFoods } from './foodSearch';
import { NUTRIENTS, microTotals } from './nutrients';

const index = prepare(JSON.parse(raw));
const top = (q: string) => searchFoods(index, q)[0]?.name ?? '';

describe('food search', () => {
  it.each([
    ['eggs', /^Egg, whole, raw/], ['chicken breast', /^Chicken, .*breast.*skinless/], ['rice', /^Rice, white, long-grain/],
    ['brown rice', /^Rice, brown/], ['salmon', /^Fish, salmon, Atlantic/], ['almonds', /^Nuts, almonds$/], ['aubergine', /^Eggplant, raw/], ['prawns', /shrimp/],
    ['wholemeal bread', /^Bread, whole-wheat/], ['semi-skimmed milk', /^Milk, reduced fat/], ['Greek yoghurt', /^Yogurt, Greek, plain/],
    ['cheddar', /^Cheese, cheddar/], ['jacket potato', /^Potatoes, baked/],
  ])('puts the ordinary food first for %s', (query, expected) => {
    expect(top(query)).toMatch(expected);
  });
  it('finds a food while its name is still being typed, and handles no match', () => {
    expect(top('broc')).toMatch(/^Broccoli/);
    expect(searchFoods(index, 'zzzz')).toEqual([]);
    expect(searchFoods(index, '  ')).toEqual([]);
  });
  it('searches saved foods by name and brand', () => {
    const saved = [{ ...index[0]!.food, name: 'Oat drink', brand: 'Example' }];
    expect(filterSaved(saved, 'example oat')).toHaveLength(1);
    expect(filterSaved(saved, 'soya')).toHaveLength(0);
  });
});

describe('food data', () => {
  it('has unique ids and only plausible values', () => {
    expect(index.length).toBeGreaterThan(7000);
    expect(new Set(index.map((r) => r.food.id)).size).toBe(index.length);
    for (const { food } of index) {
      const { kcal, protein = 0, carbs = 0, fat = 0, micros = {} } = food.per100;
      const label = food.name;
      expect(kcal >= 0 && kcal <= 910 && protein + carbs + fat <= 105, label).toBe(true);
      for (const n of NUTRIENTS) expect((micros[n.key] ?? 0) >= 0, `${label} ${n.key}`).toBe(true);
      for (const p of food.portions ?? []) expect(p.amount, label).toBeGreaterThan(0);
    }
  });
  it('matches published figures for a raw egg', () => {
    const egg = searchFoods(index, 'egg whole raw')[0]!;
    expect(nutritionWarning(egg.per100)).toBeUndefined();
    expect(egg.per100.protein).toBeGreaterThan(11);
    expect(egg.per100.micros!.vitB12).toBeGreaterThan(0.5);
    expect(egg.per100.micros!.vitC).toBe(0);
  });
});

it('scales nutrients and keeps unknown apart from zero', () => {
  expect(scaleNutrition({ kcal: 100, micros: { iron: 2, vitC: 0 } }, 50)).toEqual({ kcal: 50, micros: { iron: 1, vitC: 0 } });
  const entry = (id: string, micros?: object): LogEntry => ({ id, kind: 'quick', date: '2026-12-28', at: 0, name: id, kcal: 1, nutrition: { kcal: 1, ...(micros && { micros }) } });
  const run: LogEntry = { id: 'r', kind: 'exercise', date: '2026-12-28', at: 0, name: 'run', kcal: 100 };
  const t = microTotals([entry('a', { iron: 2, vitC: 0 }), entry('b', { iron: 3 }), entry('c'), run]);
  expect(t).toEqual({ entries: 3, totals: { iron: { amount: 5, known: 2 }, vitC: { amount: 0, known: 1 } } });
});
