import foodsUrl from '../data/foods.json?url';

const AFTER_MS = 1500;

/**
 * Brings the food list and the barcode reader into the browser's cache once the app is up, so the first search and
 * scan don't wait for the network. Only fetched, not opened: that would hold up taps. Not when the phone saves data.
 */
export function warmUp(): void {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  setTimeout(() => {
    const fetchQuietly = (url: string) => fetch(url, { priority: 'low' } as RequestInit).then((r) => r.arrayBuffer());
    // Whatever fails is loaded when it is needed.
    fetchQuietly(foodsUrl)
      .then(async () => {
        if ('BarcodeDetector' in globalThis) return;
        await fetchQuietly((await import('../scan/zxing')).wasmUrl);
      })
      .catch(() => undefined);
  }, AFTER_MS);
}
