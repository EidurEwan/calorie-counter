import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { prepareZXingModule, readBarcodes, type ReaderOptions } from 'zxing-wasm/reader';

export { wasmUrl };

const OPTIONS: ReaderOptions = {
  formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'],
  maxNumberOfSymbols: 1,
  tryHarder: true,
  tryRotate: true,
  tryInvert: false,
};

// Set on import so the library's default, a CDN address, can never be used.
const overrides = { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) };
prepareZXingModule({ overrides });

export async function loadZxing(): Promise<void> {
  try {
    await prepareZXingModule({ overrides, fireImmediately: true });
  } catch (e) {
    // The library caches a failed load; drop it so a retry can work.
    prepareZXingModule({ overrides, equalityFn: () => false });
    throw e;
  }
}

export async function readWithZxing(image: ImageData): Promise<{ text: string; format: string } | undefined> {
  const hit = (await readBarcodes(image, OPTIONS)).find((r) => r.isValid);
  return hit && { text: hit.text, format: hit.format };
}
