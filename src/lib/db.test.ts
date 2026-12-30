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

it('remembers what a food was counted in, until it is weighed or its unit changes', async () => {
  const food = await db.addFood(oats);
  const entry = await db.logFood(food, 25, noon, { count: 3, name: 'piece' });
  expect(entry).toMatchObject({ amount: 25, kcal: 92.5, pieces: { count: 3, name: 'piece' } });
  const piece = { name: 'piece', amount: 25 / 3 };
  expect(await db.getFood(food.id)).toMatchObject({ lastAmount: 25, lastPieces: { count: 3, name: 'piece' }, piece });
  expect(await db.addFood(oats)).toMatchObject({ piece, lastPieces: { count: 3 } });
  await db.logFood(food, 40, noon);
  const weighed = await db.getFood(food.id);
  expect(weighed).toMatchObject({ lastAmount: 40, piece });
  expect(weighed).not.toHaveProperty('lastPieces');
  expect(await db.addFood({ ...oats, unit: 'ml' })).not.toHaveProperty('piece');
  await expect(db.logFood(food, 25, noon, { count: 0, name: 'piece' })).rejects.toThrow(RangeError);
});

describe('logging a food again', () => {
  const later = (minutes: number) => new Date(noon.getTime() + minutes * 60_000);

  it('adds to one entry that day and still remembers the single amount', async () => {
    const food = await db.addFood(oats);
    const first = await db.logFoodAgain(food, 100, noon);
    for (let i = 1; i < 5; i++) await db.logFoodAgain(food, 100, later(i));
    const entries = await db.entriesFor(first.date);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ id: first.id, at: later(4).getTime(), amount: 500, kcal: 1850, nutrition: { kcal: 1850, protein: 65 } });
    expect(await db.getFood(food.id)).toMatchObject({ lastAmount: 100 });
  });

  it('adds up counts, and falls back to the weight when only one part was counted', async () => {
    const food = await db.addFood(oats);
    await db.logFoodAgain(food, 20, noon, { count: 2, name: 'piece' });
    expect(await db.logFoodAgain(food, 20, noon, { count: 2, name: 'piece' })).toMatchObject({ amount: 40, pieces: { count: 4, name: 'piece' } });
    const weighed = await db.logFoodAgain(food, 15, noon);
    expect(weighed.amount).toBe(55);
    expect(weighed).not.toHaveProperty('pieces');
  });

  it('keeps other foods, other days and normal logging apart', async () => {
    const [a, b] = [await db.addFood(oats), await db.addFood(apple)];
    await db.logFoodAgain(a, 50, noon);
    await db.logFoodAgain(b, 50, noon);
    await db.logFoodAgain(a, 50, later(24 * 60));
    expect(await db.entriesBetween('2026-05-10', '2026-05-11')).toHaveLength(3);
    await db.logFood(a, 50, noon);
    expect(await db.entriesFor('2026-05-10')).toHaveLength(3);
  });
});

describe('weights', () => {
  const profile: Profile = { sex: 'female', age: 30, heightCm: 170, weightKg: 65, activity: 'light', goal: 'lose' };

  it('keeps everything saved by the version before the weight log', async () => {
    const old = await new Promise<IDBDatabase>((done, fail) => {
      const open = indexedDB.open('calorie-counter', 1);
      open.onupgradeneeded = () => {
        const d = open.result;
        d.createObjectStore('profile');
        d.createObjectStore('targets', { keyPath: 'startDate' });
        const foods = d.createObjectStore('foods', { keyPath: 'id' });
        foods.createIndex('barcode', 'barcode', { unique: true });
        foods.createIndex('updatedAt', 'updatedAt');
        d.createObjectStore('entries', { keyPath: 'id' }).createIndex('date', 'date');
      };
      open.onsuccess = () => done(open.result);
      open.onerror = () => fail(open.error);
    });
    const food = { ...oats, id: 'f1', updatedAt: 1, lastAmount: 40 };
    const entry = { id: 'e1', kind: 'quick', date: '2026-05-09', at: 5, name: 'Lunch', kcal: 500 };
    const tx = old.transaction(['profile', 'targets', 'foods', 'entries'], 'readwrite');
    tx.objectStore('profile').put(profile, 'me');
    tx.objectStore('targets').put({ startDate: '2026-05-01', kcal: 1700 });
    tx.objectStore('foods').put(food);
    tx.objectStore('entries').put(entry);
    await new Promise((done) => { tx.oncomplete = done; });
    old.close();

    expect(await db.readAll()).toEqual({
      profile, targets: [{ startDate: '2026-05-01', kcal: 1700 }], foods: [food], entries: [entry], weights: [],
    });
    expect((await db.getFoodByBarcode(oats.barcode!))?.id).toBe('f1');
    expect(await db.entriesFor('2026-05-09')).toHaveLength(1);
    await db.saveWeight({ date: '2026-05-10', kg: 64 });
    expect(await db.getWeights()).toEqual([{ date: '2026-05-10', kg: 64 }]);
  });

  it('keeps one a day, and the profile at the latest', async () => {
    await db.saveSetup(profile, 1700, 115);
    expect(await db.getWeights()).toEqual([{ date: '2026-05-10', kg: 65 }]); // From the setup.
    await db.saveWeight({ date: '2026-05-10', kg: 64.6 });
    await db.saveWeight({ date: '2026-05-02', kg: 66 });
    expect((await db.getProfile())?.weightKg).toBe(64.6);
    await db.saveWeight({ date: '2026-05-08', kg: 64.6 }, '2026-05-10'); // Moved to another day.
    expect((await db.getWeights()).map((w) => w.date)).toEqual(['2026-05-02', '2026-05-08']);
    await db.deleteWeight('2026-05-08');
    expect((await db.getProfile())?.weightKg).toBe(66);
    await db.saveSetup({ ...profile, weightKg: 66 }, 1650, 115); // The same weight is not a new weigh-in.
    expect(await db.getWeights()).toHaveLength(1);
    await db.saveGoalWeight(60);
    expect((await db.getProfile())?.goalKg).toBe(60);
    await db.saveGoalWeight(undefined);
    expect(await db.getProfile()).not.toHaveProperty('goalKg');
    await expect(db.saveWeight({ date: '2026-05-10', kg: 0 })).rejects.toThrow();
  });
});

it('pins favourites, and keeps them pinned when they are logged or scanned again', async () => {
  const a = await db.addFood(oats), b = await db.addFood(apple);
  await db.setFavourite(a, true);
  await db.setFavourite(b, true);
  expect((await db.favouriteFoods()).map((f) => f.name)).toEqual(['Apple', 'Oats']);
  await db.logFood(a, 40);
  await db.addFood(oats);
  expect((await db.favouriteFoods()).map((f) => f.id)).toContain(a.id);
  await db.setFavourite(a, false);
  expect((await db.favouriteFoods()).map((f) => f.id)).toEqual([b.id]);
  // A listed food that was never logged can be pinned too.
  await db.setFavourite({ ...apple, id: 'usda:9', source: 'usda', updatedAt: 0 }, true);
  expect(await db.favouriteFoods()).toHaveLength(2);
});
