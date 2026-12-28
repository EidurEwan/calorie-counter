import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction, type StoreNames } from 'idb';
import type { Food, FoodEntry, LogEntry, NewFood, NewLogEntry, Profile, Target } from '../types';
import { localDate, scaleNutrition, suggestProtein } from './calc';

interface Schema extends DBSchema {
  profile: { key: string; value: Profile };
  targets: { key: string; value: Target };
  foods: { key: string; value: Food; indexes: { barcode: string; updatedAt: number } };
  entries: { key: string; value: LogEntry; indexes: { date: string } };
}
type Store = StoreNames<Schema>;
type Tx<M extends IDBTransactionMode> = IDBPTransaction<Schema, Store[], M>;

const PROFILE_KEY = 'me';

let connection: Promise<IDBPDatabase<Schema>> | undefined;

function connect(): Promise<IDBPDatabase<Schema>> {
  if (connection) return connection;
  const opening: Promise<IDBPDatabase<Schema>> = openDB<Schema>('calorie-counter', 1, {
    upgrade(db) {
      db.createObjectStore('profile');
      db.createObjectStore('targets', { keyPath: 'startDate' });
      const foods = db.createObjectStore('foods', { keyPath: 'id' });
      // Foods without a barcode are simply absent from this index, so unique only binds real barcodes.
      foods.createIndex('barcode', 'barcode', { unique: true });
      foods.createIndex('updatedAt', 'updatedAt');
      db.createObjectStore('entries', { keyPath: 'id' }).createIndex('date', 'date');
    },
    blocking(_current, _blocked, event) {
      (event.target as IDBDatabase).close();
      forget();
    },
    terminated: () => forget(),
  });
  const forget = () => {
    if (connection === opening) connection = undefined;
  };
  opening.catch(forget);
  connection = opening;
  return opening;
}

/** Runs `work` in one transaction: resolves after commit, rolls everything back on any error. */
async function transact<M extends 'readonly' | 'readwrite', T>(
  stores: Store[],
  mode: M,
  work: (tx: Tx<M>) => Promise<T>,
): Promise<T> {
  let tx: Tx<M>;
  try {
    tx = (await connect()).transaction(stores, mode);
  } catch (error) {
    // Safari can drop the connection while the app is in the background; reopen once.
    if (!(error instanceof DOMException && error.name === 'InvalidStateError')) throw error;
    connection = undefined;
    tx = (await connect()).transaction(stores, mode);
  }
  tx.done.catch(() => {}); // Reported through the await below or the error from `work`.
  try {
    const result = await work(tx);
    await tx.done;
    return result;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // Already aborted by the failed request.
    }
    throw error;
  }
}

/** crypto.randomUUID only exists on secure origins; getRandomValues works everywhere. */
function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/** An empty barcode would count as a real value in the unique index. */
function withoutEmptyBarcode<T extends NewFood>(food: T): T {
  if (food.barcode) return food;
  const copy = { ...food };
  delete copy.barcode;
  return copy;
}

function checkKcal(entry: NewLogEntry): void {
  if (!Number.isFinite(entry.kcal) || entry.kcal < 0) throw new RangeError('Calories must be zero or more.');
}

export function getProfile(): Promise<Profile | undefined> {
  return transact(['profile'], 'readonly', (tx) => tx.objectStore('profile').get(PROFILE_KEY));
}

/** Oldest first. */
export function getTargets(): Promise<Target[]> {
  return transact(['targets'], 'readonly', (tx) => tx.objectStore('targets').getAll());
}

/** Starts a new target today; earlier days keep theirs. */
export function saveSetup(p: Profile, kcal: number, protein?: number): Promise<void> {
  return transact(['profile', 'targets'], 'readwrite', async (tx) => {
    const old = await tx.objectStore('profile').get(PROFILE_KEY);
    if (old && protein !== undefined) {
      // Targets from before protein goals follow the profile, so fix them before it changes.
      for (const t of await tx.objectStore('targets').getAll()) {
        if (t.protein === undefined) await tx.objectStore('targets').put({ ...t, protein: suggestProtein(old) });
      }
    }
    await tx.objectStore('profile').put(p, PROFILE_KEY);
    await tx.objectStore('targets').put({ startDate: localDate(), kcal, ...(protein !== undefined && { protein }) });
  });
}

/** If the barcode is already saved, that food is updated and keeps its id and last amount. */
export function addFood(f: NewFood): Promise<Food> {
  return transact(['foods'], 'readwrite', async (tx) => {
    const foods = tx.objectStore('foods');
    const existing = f.barcode ? await foods.index('barcode').get(f.barcode) : undefined;
    const food: Food = { ...withoutEmptyBarcode(f), id: existing?.id ?? newId(), updatedAt: Date.now() };
    if (existing?.lastAmount !== undefined) food.lastAmount = existing.lastAmount;
    await foods.put(food);
    return food;
  });
}

/** Rejects with a ConstraintError if another food already has this barcode. */
export function updateFood(f: Food): Promise<Food> {
  return transact(['foods'], 'readwrite', async (tx) => {
    const food: Food = { ...withoutEmptyBarcode(f), updatedAt: Date.now() };
    await tx.objectStore('foods').put(food);
    return food;
  });
}

export function getFood(id: string): Promise<Food | undefined> {
  return transact(['foods'], 'readonly', (tx) => tx.objectStore('foods').get(id));
}

export function getFoodByBarcode(code: string): Promise<Food | undefined> {
  return transact(['foods'], 'readonly', (tx) => tx.objectStore('foods').index('barcode').get(code));
}

/** Logging a food also bumps updatedAt, so that one index gives "recently logged or updated". */
export function recentFoods(limit = 20): Promise<Food[]> {
  return transact(['foods'], 'readonly', async (tx) => {
    const found: Food[] = [];
    let cursor = await tx.objectStore('foods').index('updatedAt').openCursor(null, 'prev');
    while (cursor && found.length < limit) {
      found.push(cursor.value);
      cursor = await cursor.continue();
    }
    return found;
  });
}

export async function logFood(food: Food, amount: number, at?: Date): Promise<FoodEntry> {
  const [entry] = await logFoods([{ food, amount }], at);
  return entry!;
}

export function logFoods(items: { food: Food; amount: number }[], at: Date = new Date()): Promise<FoodEntry[]> {
  return transact(['foods', 'entries'], 'readwrite', async (tx) => {
    const foods = tx.objectStore('foods');
    const logged: FoodEntry[] = [];
    for (const { food, amount } of items) {
      if (!Number.isFinite(amount) || amount <= 0) throw new RangeError('Amount must be more than zero.');
      const nutrition = scaleNutrition(food.per100, amount);
      const entry: FoodEntry = {
        kind: 'food',
        id: newId(),
        date: localDate(at),
        at: at.getTime(),
        name: food.name,
        kcal: nutrition.kcal,
        foodId: food.id,
        amount,
        unit: food.unit,
        nutrition,
      };
      checkKcal(entry);
      await tx.objectStore('entries').add(entry);
      // Start from the stored food: the caller's copy may be older than the last edit.
      const stored = (await foods.get(food.id)) ?? withoutEmptyBarcode(food);
      await foods.put({ ...stored, lastAmount: amount, updatedAt: Date.now() });
      logged.push(entry);
    }
    return logged;
  });
}

export function addEntry(e: NewLogEntry): Promise<LogEntry> {
  return transact(['entries'], 'readwrite', async (tx) => {
    checkKcal(e);
    const entry: LogEntry = { ...e, id: newId() };
    await tx.objectStore('entries').add(entry);
    return entry;
  });
}

/** Writes the entry under its own id, so it also restores a deleted entry (undo). */
export function updateEntry(e: LogEntry): Promise<void> {
  return transact(['entries'], 'readwrite', async (tx) => {
    checkKcal(e);
    await tx.objectStore('entries').put(e);
  });
}

export function deleteEntry(id: string): Promise<void> {
  return transact(['entries'], 'readwrite', (tx) => tx.objectStore('entries').delete(id));
}

export function entriesFor(date: string): Promise<LogEntry[]> {
  return entriesBetween(date, date);
}

/** Both days included; ordered by day, then time. */
export async function entriesBetween(from: string, to: string): Promise<LogEntry[]> {
  if (from > to) return [];
  const entries = await transact(['entries'], 'readonly', (tx) =>
    tx.objectStore('entries').index('date').getAll(IDBKeyRange.bound(from, to)),
  );
  return entries.sort((a, b) => (a.date === b.date ? a.at - b.at : a.date < b.date ? -1 : 1));
}

/** The first day with anything logged. */
export function firstEntryDate(): Promise<string | undefined> {
  return transact(['entries'], 'readonly', async (tx) =>
    (await tx.objectStore('entries').index('date').openKeyCursor())?.key,
  );
}

export interface Snapshot { profile: Profile; targets: Target[]; foods: Food[]; entries: LogEntry[] }

/** Everything stored, read in one transaction so the parts belong together. */
export function readAll(): Promise<Snapshot | undefined> {
  return transact(['profile', 'targets', 'foods', 'entries'], 'readonly', async (tx) => {
    const profile = await tx.objectStore('profile').get(PROFILE_KEY);
    const targets = await tx.objectStore('targets').getAll();
    const foods = await tx.objectStore('foods').getAll();
    const entries = await tx.objectStore('entries').getAll();
    return profile && { profile, targets, foods, entries };
  });
}

/** Swaps everything stored for the snapshot. If any part fails, nothing changes. */
export function replaceAll(s: Snapshot): Promise<void> {
  return transact(['profile', 'targets', 'foods', 'entries'], 'readwrite', async (tx) => {
    for (const store of ['profile', 'targets', 'foods', 'entries'] as const) await tx.objectStore(store).clear();
    await tx.objectStore('profile').put(s.profile, PROFILE_KEY);
    for (const t of s.targets) await tx.objectStore('targets').add(t);
    for (const f of s.foods) await tx.objectStore('foods').add(f);
    for (const e of s.entries) await tx.objectStore('entries').add(e);
  });
}
