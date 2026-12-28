import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewFood, Profile } from '../types';

const oats: NewFood = { name: 'Oats', barcode: '5000000000005', source: 'label', unit: 'g', per100: { kcal: 370, protein: 13 } };
const apple: NewFood = { name: 'Apple', source: 'custom', unit: 'g', per100: { kcal: 52 } };
const noon = new Date(2026, 4, 10, 12);

let db: typeof import('./db');

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  vi.resetModules(); // Drops the cached connection to the previous database.
  db = await import('./db');
  vi.useFakeTimers({ toFake: ['Date'], now: noon });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('setup', () => {
  it("stores the profile and today's target, keeping older targets", async () => {
    const profile: Profile = { sex: 'female', age: 30, heightCm: 170, weightKg: 65, activity: 'light', goal: 'lose' };
    expect(await db.getProfile()).toBeUndefined();
    await db.saveSetup(profile, 1700);
    await db.saveSetup(profile, 1750);
    vi.setSystemTime(new Date(2026, 4, 12, 12));
    await db.saveSetup({ ...profile, goal: 'gain' }, 2200);
    expect(await db.getProfile()).toEqual({ ...profile, goal: 'gain' });
    expect(await db.getTargets()).toEqual([
      { startDate: '2026-05-10', kcal: 1750 },
      { startDate: '2026-05-12', kcal: 2200 },
    ]);
  });
});

it('keeps the protein goal of earlier days when the profile changes', async () => {
  const profile: Profile = { sex: 'male', age: 30, heightCm: 180, weightKg: 80, activity: 'light', goal: 'gain' };
  await db.saveSetup(profile, 2400); // Saved before protein goals existed.
  vi.setSystemTime(new Date(2026, 4, 12, 12));
  await db.saveSetup({ ...profile, weightKg: 60 }, 2000, 110);
  expect(await db.getTargets()).toEqual([
    { startDate: '2026-05-10', kcal: 2400, protein: 145 },
    { startDate: '2026-05-12', kcal: 2000, protein: 110 },
  ]);
});

describe('foods', () => {
  it('finds a food by barcode', async () => {
    const saved = await db.addFood(oats);
    expect(await db.getFoodByBarcode('5000000000005')).toEqual(saved);
    expect(await db.getFoodByBarcode('4000000000006')).toBeUndefined();
  });

  it('updates the saved food when its barcode is added again', async () => {
    const first = await db.addFood(oats);
    await db.logFood(first, 40);
    const second = await db.addFood({ ...oats, name: 'Rolled oats' });
    expect(second).toMatchObject({ id: first.id, name: 'Rolled oats', lastAmount: 40 });
    expect(await db.recentFoods()).toEqual([second]);
  });

  it('allows many foods without a barcode, including an empty one', async () => {
    await db.addFood(apple);
    await db.addFood({ ...apple, barcode: undefined });
    await db.addFood({ ...apple, barcode: '' });
    await db.addFood({ ...apple, barcode: '' });
    expect(await db.recentFoods()).toHaveLength(4);
  });

  it("refuses to move a barcode onto another food's", async () => {
    await db.addFood(oats);
    const other = await db.addFood(apple);
    await expect(db.updateFood({ ...other, barcode: oats.barcode })).rejects.toMatchObject({ name: 'ConstraintError' });
    expect((await db.getFoodByBarcode(oats.barcode!))?.name).toBe('Oats');
  });

  it('lists the most recently logged or updated first', async () => {
    const a = await db.addFood(oats);
    vi.advanceTimersByTime(1000);
    const b = await db.addFood(apple);
    expect((await db.recentFoods()).map((f) => f.id)).toEqual([b.id, a.id]);
    vi.advanceTimersByTime(1000);
    await db.logFood(a, 50);
    expect((await db.recentFoods()).map((f) => f.id)).toEqual([a.id, b.id]);
    expect(await db.recentFoods(1)).toHaveLength(1);
  });

  it('creates ids without crypto.randomUUID', async () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array<ArrayBuffer>) => real.getRandomValues(a) });
    const a = await db.addFood(apple);
    const b = await db.addFood(apple);
    expect(a.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a.id).not.toBe(b.id);
  });
});

describe('logging', () => {
  it('snapshots the food, so later edits leave history alone', async () => {
    const food = await db.addFood(oats);
    const entry = await db.logFood(food, 50);
    expect(entry).toMatchObject({ date: '2026-05-10', kcal: 185, amount: 50, nutrition: { kcal: 185, protein: 6.5 } });
    await db.updateFood({ ...food, name: 'Changed', per100: { kcal: 1 } });
    expect(await db.entriesFor('2026-05-10')).toEqual([entry]);
  });

  it('keeps newer edits when logging from an old copy of the food', async () => {
    const old = await db.addFood(oats);
    await db.updateFood({ ...old, name: 'Edited' });
    await db.logFood(old, 30);
    expect(await db.getFoodByBarcode(oats.barcode!)).toMatchObject({ name: 'Edited', lastAmount: 30 });
  });

  it('logs a group together', async () => {
    const a = await db.addFood(oats);
    const b = await db.addFood(apple);
    const logged = await db.logFoods([{ food: a, amount: 40 }, { food: b, amount: 150 }, { food: a, amount: 10 }], noon);
    expect(logged.map((e) => e.kcal)).toEqual([148, 78, 37]);
    expect(await db.entriesFor('2026-05-10')).toHaveLength(3);
    expect((await db.getFoodByBarcode(oats.barcode!))?.lastAmount).toBe(10);
  });

  it('logs nothing when one item of a group fails', async () => {
    const a = await db.addFood(oats);
    const b = await db.addFood(apple);
    await expect(db.logFoods([{ food: a, amount: 40 }, { food: b, amount: NaN }])).rejects.toThrow(RangeError);
    // Fails inside IndexedDB instead: a function cannot be stored.
    const broken = { ...b, name: (() => {}) as unknown as string };
    await expect(db.logFoods([{ food: a, amount: 40 }, { food: broken, amount: 10 }])).rejects.toThrow();
    expect(await db.entriesFor('2026-05-10')).toEqual([]);
    expect((await db.getFoodByBarcode(oats.barcode!))?.lastAmount).toBeUndefined();
  });
});

describe('entries', () => {
  const quick = (at: Date, date: string) => db.addEntry({ kind: 'quick', name: date, kcal: 100, at: at.getTime(), date });

  it('sorts a day by time and includes both ends of a range', async () => {
    await quick(new Date(2026, 4, 11, 18), '2026-05-11');
    await quick(new Date(2026, 4, 11, 8), '2026-05-11');
    await quick(new Date(2026, 4, 9, 8), '2026-05-09');
    await quick(new Date(2026, 4, 12, 8), '2026-05-12');
    await quick(new Date(2026, 4, 13, 8), '2026-05-13');
    expect((await db.entriesFor('2026-05-11')).map((e) => new Date(e.at).getHours())).toEqual([8, 18]);
    expect((await db.entriesBetween('2026-05-09', '2026-05-12')).map((e) => e.date)).toEqual([
      '2026-05-09', '2026-05-11', '2026-05-11', '2026-05-12',
    ]);
    expect(await db.entriesBetween('2026-05-12', '2026-05-09')).toEqual([]);
  });

  it('edits, deletes and restores', async () => {
    const entry = await quick(noon, '2026-05-10');
    await db.updateEntry({ ...entry, kcal: 250 });
    expect((await db.entriesFor('2026-05-10'))[0]?.kcal).toBe(250);
    await db.deleteEntry(entry.id);
    expect(await db.entriesFor('2026-05-10')).toEqual([]);
    await db.updateEntry(entry);
    expect(await db.entriesFor('2026-05-10')).toEqual([entry]);
  });

  it('rejects calories that are not a number or are negative', async () => {
    const entry = { kind: 'exercise' as const, name: 'Run', at: noon.getTime(), date: '2026-05-10' };
    await expect(db.addEntry({ ...entry, kcal: NaN })).rejects.toThrow(RangeError);
    await expect(db.addEntry({ ...entry, kcal: -5 })).rejects.toThrow(RangeError);
  });
});
