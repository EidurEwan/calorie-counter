import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookupBarcode } from './lookup';

const CODE = '3017620422003';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => { vi.stubGlobal('fetch', fetchMock); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); fetchMock.mockReset(); });

const reply = (body: unknown, status = 200) => fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));
const product = (p: object) => reply({ code: CODE, status: 1, product: p });

describe('lookupBarcode', () => {
  it.each(['2000000000008', '0212345678909', '0412345678903'])('never looks up the shop-printed code %s', async (code) => {
    expect(await lookupBarcode(code)).toEqual({ status: 'missing' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still looks up 8-digit codes that start with 2', async () => {
    reply({ status: 0 });
    await lookupBarcode('20000004');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('maps a complete product and sends only the barcode', async () => {
    product({
      product_name: ' Nutella ', brands: 'Ferrero, Nutella', nutrition_data_per: '100g', serving_size: '15 g',
      serving_quantity: '15', serving_quantity_unit: 'g',
      nutriments: { 'energy-kcal_100g': 539, energy_100g: 2252, proteins_100g: 6.3, carbohydrates_100g: '57.5', fat_100g: 30.9 },
    });
    expect(await lookupBarcode(CODE)).toEqual({
      status: 'found',
      food: {
        name: 'Nutella', brand: 'Ferrero', barcode: CODE, source: 'openfoodfacts', unit: 'g', serving: 15,
        per100: { kcal: 539, protein: 6.3, carbs: 57.5, fat: 30.9 },
      },
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(new RegExp(`^https://world\\.openfoodfacts\\.org/api/v2/product/${CODE}\\?fields=[a-z0-9_,]+$`));
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
    expect(init).not.toHaveProperty('headers');
  });

  it.each(['energy-kj_100g', 'energy_100g'])('converts %s when kcal is absent', async (key) => {
    product({ product_name: 'A', nutriments: { [key]: 1000 } });
    const r = await lookupBarcode(CODE);
    expect(r.status === 'found' && r.food.per100.kcal).toBeCloseTo(239.006, 2);
  });

  it.each([
    [{ nutrition_data_per: '100ml' }],
    [{ nutrition_data_per: '100g', product_quantity_unit: 'ml' }],
    [{ nutrition_data_per: '100g', serving_size: '1 can (330 ml)' }],
  ])('recognises a drink from %j', async (extra) => {
    product({ product_name: 'Cola', serving_quantity: 330, serving_quantity_unit: 'ml', nutriments: { 'energy-kcal_100g': 42 }, ...extra });
    expect(await lookupBarcode(CODE)).toMatchObject({ status: 'found', food: { unit: 'ml', serving: 330 } });
  });

  it('converts vitamins and minerals from grams and drops impossible ones', async () => {
    product({ product_name: 'Cereal', nutriments: { 'energy-kcal_100g': 380, fiber_100g: 9, sodium_100g: 0.4, 'vitamin-b12_100g': 0.0000021, iron_100g: 8, zinc_100g: 'x' } });
    const r = await lookupBarcode(CODE);
    const micros = r.status === 'found' ? r.food.per100.micros! : {};
    expect(Object.keys(micros).sort()).toEqual(['fiber', 'sodium', 'vitB12']);
    expect(micros.sodium).toBeCloseTo(400);
    expect(micros.vitB12).toBeCloseTo(2.1);
  });

  it('drops a serving given in the other unit', async () => {
    product({ product_name: 'Ketchup', product_quantity_unit: 'g', serving_size: '15 ml', serving_quantity: 15, nutriments: { 'energy-kcal_100g': 100 } });
    const r = await lookupBarcode(CODE);
    expect(r).toMatchObject({ status: 'found', food: { unit: 'g' } });
    expect(r.status === 'found' && r.food).not.toHaveProperty('serving');
  });

  it('keeps zero kcal', async () => {
    product({ product_name: 'Water', nutriments: { 'energy-kcal_100g': 0 } });
    expect(await lookupBarcode(CODE)).toMatchObject({ status: 'found', food: { per100: { kcal: 0 } } });
  });

  it('is incomplete without energy or without a name, keeping what is known', async () => {
    product({ product_name: 'Mystery', brands: 'B', nutriments: {} });
    expect(await lookupBarcode(CODE)).toEqual({
      status: 'incomplete', partial: { name: 'Mystery', brand: 'B', barcode: CODE, source: 'openfoodfacts', unit: 'g' },
    });
    product({ product_name: '', nutriments: { 'energy-kcal_100g': 50 } });
    expect(await lookupBarcode(CODE)).toMatchObject({ status: 'incomplete', partial: { per100: { kcal: 50 } } });
  });

  it('rejects negative, impossible and non-numeric values', async () => {
    product({
      product_name: 'Odd', serving_quantity: -5,
      nutriments: { 'energy-kcal_100g': 2252, 'energy-kj_100g': 418.4, proteins_100g: -1, carbohydrates_100g: 'n/a', fat_100g: 140 },
    });
    const r = await lookupBarcode(CODE);
    expect(r.status === 'found' && Object.keys(r.food.per100)).toEqual(['kcal']);
    expect(r.status === 'found' && r.food.per100.kcal).toBeCloseTo(100);
    expect(r.status === 'found' && r.food).not.toHaveProperty('serving');
    for (const kcal of [-1, 'Infinity', null, 5000, '']) {
      product({ product_name: 'Odd', nutriments: { 'energy-kcal_100g': kcal } });
      expect((await lookupBarcode(CODE)).status).toBe('incomplete');
    }
  });

  it('reports a missing product', async () => {
    reply({ status: 0, status_verbose: 'product not found' }, 404);
    expect(await lookupBarcode(CODE)).toEqual({ status: 'missing' });
  });

  it('treats network errors, server errors and unreadable replies as offline', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Load failed'));
    expect(await lookupBarcode(CODE)).toEqual({ status: 'offline' });
    reply({}, 503);
    expect(await lookupBarcode(CODE)).toEqual({ status: 'offline' });
    fetchMock.mockResolvedValue(new Response('<html>Sign in to wifi</html>'));
    expect(await lookupBarcode(CODE)).toEqual({ status: 'offline' });
  });

  const hang = () => fetchMock.mockImplementation((_u, init) => new Promise((_, reject) => {
    init!.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  }));

  it('times out as offline', async () => {
    vi.useFakeTimers();
    hang();
    const r = lookupBarcode(CODE);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await r).toEqual({ status: 'offline' });
  });

  it('rejects when the caller cancels', async () => {
    hang();
    const ctrl = new AbortController();
    const r = lookupBarcode(CODE, ctrl.signal);
    ctrl.abort();
    await expect(r).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('pieces and packs', () => {
  const nutriments = { 'energy-kcal_100g': 517 };
  it('keeps the size of the pack', async () => {
    product({ product_name: 'Toffifee', serving_size: '8.3 g', serving_quantity: 8.3, serving_quantity_unit: 'g', product_quantity: '125', product_quantity_unit: 'g', nutriments });
    const r = await lookupBarcode(CODE);
    expect(r).toMatchObject({ status: 'found', food: { serving: 8.3, pack: 125 } });
    expect(r.status === 'found' && r.food).not.toHaveProperty('piece');
  });
  it('reads a counted serving', async () => {
    product({ product_name: 'Bueno', serving_size: '2 bars (43 g)', serving_quantity: 43, nutriments });
    expect(await lookupBarcode(CODE)).toMatchObject({ status: 'found', food: { serving: 43, piece: { name: 'bar', amount: 21.5 } } });
  });
  it.each([
    [['en:snacks', 'en:sweet-snacks', 'en:confectioneries'], true], [['en:dairies', 'en:cheeses'], false], [[], undefined], [undefined, undefined],
  ])('tells from the categories %j whether it is a snack', async (categories_tags, snack) => {
    product({ product_name: 'A', categories_tags, nutriments });
    const r = await lookupBarcode(CODE);
    expect(r.status === 'found' && r.food.snack).toBe(snack);
  });
  it('leaves a hot dog in grams', async () => {
    product({ product_name: 'Hot dogs', serving_size: '1 piece (50 g)', serving_quantity: 50, nutriments });
    const r = await lookupBarcode(CODE);
    expect(r.status === 'found' && r.food).not.toHaveProperty('piece');
  });
});
