import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import type { Profile } from '../types';
import { parseBackup, toBackup } from './backup';
import * as db from './db';

const profile: Profile = { sex: 'female', age: 30, heightCm: 170, weightKg: 65, activity: 'light', goal: 'lose' };

it('restores exactly what was backed up, and rolls back when a restore fails', async () => {
  await db.saveSetup(profile, 1700, 115);
  const food = await db.addFood({ name: 'Oats', barcode: '5000000000005', source: 'label', unit: 'g', per100: { kcal: 370, protein: 13 } });
  await db.logFood(food, 50, new Date(2026, 11, 1, 9), { count: 2, name: 'bar' });
  await db.addEntry({ kind: 'quick', date: '2026-12-02', at: 1, name: 'Lunch', kcal: 500, nutrition: { kcal: 500, protein: 30 } });
  await db.logFood({
    id: 'usda:1', name: 'Egg', source: 'usda', unit: 'g', updatedAt: 0, per100: { kcal: 148, micros: { iron: 1.7, vitC: 0 } },
    portions: [{ label: '1 large', amount: 50 }],
  }, 50, new Date(2026, 11, 2, 9));
  expect(await db.getFood('usda:1')).toMatchObject({ lastAmount: 50, portions: [{ label: '1 large', amount: 50 }] });
  expect(await db.firstEntryDate()).toBe('2026-12-01');
  await db.saveWeight({ date: '2026-12-01', kg: 64.5 });
  await db.saveGoalWeight(60);
  await db.setFavourite(food, true);
  const before = await db.readAll();
  expect(before!.weights).toContainEqual({ date: '2026-12-01', kg: 64.5 });
  const parsed = parseBackup(toBackup(before!));
  if (!parsed.ok) throw new Error(parsed.problem);

  await db.addEntry({ kind: 'exercise', date: '2026-12-03', at: 2, name: 'Run', kcal: 300 });
  await db.replaceAll(parsed.data);
  expect(await db.readAll()).toEqual(before);

  const clash = { ...parsed.data, foods: [food, { ...food, id: 'other' }] }; // Same barcode twice.
  await expect(db.replaceAll(clash)).rejects.toThrow();
  expect(await db.readAll()).toEqual(before);
});

it('refuses other files, other versions and damaged records', async () => {
  const good = JSON.parse(toBackup((await db.readAll())!));
  const refused = (change: object) => parseBackup(JSON.stringify({ ...good, ...change })).ok === false;
  expect(parseBackup('not json').ok).toBe(false);
  expect(parseBackup('[]').ok).toBe(false);
  expect(refused({ app: 'other' })).toBe(true);
  expect(refused({ version: 2 })).toBe(true);
  expect(refused({ targets: [] })).toBe(true);
  expect(refused({ entries: [{ ...good.entries[0], kcal: -5 }] })).toBe(true);
  expect(refused({ entries: [{ ...good.entries[0], date: '2026-02-31' }] })).toBe(true);
  expect(refused({ foods: [{ ...good.foods[0], per100: { kcal: '370' } }] })).toBe(true);
  expect(refused({ foods: [{ ...good.foods[0], per100: { kcal: 1, micros: { iron: -1 } } }] })).toBe(true);
  expect(refused({ weights: [{ date: '2026-12-01', kg: 0 }] })).toBe(true);
  expect(refused({})).toBe(false);
  // Made before the weight log existed.
  const old = parseBackup(JSON.stringify({ ...good, weights: undefined }));
  expect(old.ok && old.data.weights).toEqual([]);
});
