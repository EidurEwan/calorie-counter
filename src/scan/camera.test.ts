import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { prepareZXingModule } from 'zxing-wasm/reader';
import { normalizeBarcode } from '../lib/barcode';
import { createConfirmer, cropRect, openCamera, problemFrom } from './camera';
import { readWithZxing } from './zxing';

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const flip = (s: string) => s.replace(/[01]/g, (b) => (b === '0' ? '1' : '0'));
const R = L.map(flip);
const G = R.map((s) => [...s].reverse().join(''));
const PARITY13 = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const PARITY_E = ['GGGLLL', 'GGLGLL', 'GGLLGL', 'GGLLLG', 'GLGGLL', 'GLLGGL', 'GLLLGG', 'GLGLGL', 'GLGLLG', 'GLLGLG'];
const left = (digits: string, parity: string) => [...digits].map((d, i) => (parity[i] === 'L' ? L : G)[+d]).join('');
const right = (digits: string) => [...digits].map((d) => R[+d]).join('');

const ean13 = (c: string) => `101${left(c.slice(1, 7), PARITY13[+c[0]!]!)}01010${right(c.slice(7))}101`;
const ean8 = (c: string) => `101${left(c.slice(0, 4), 'LLLL')}01010${right(c.slice(4))}101`;
const upcE = (c: string) => `101${left(c.slice(1, 7), PARITY_E[+c[7]!]!)}010101`;

/** Draws the modules as black bars on white, with a quiet zone, optionally turned 90 degrees. */
function draw(modules: string, { rotate = false, scale = 3 } = {}): ImageData {
  const quiet = 12, height = 160, margin = 20;
  const w = (modules.length + quiet * 2) * scale, h = height + margin * 2;
  const width = rotate ? h : w, rows = rotate ? w : h;
  const data = new Uint8ClampedArray(width * rows * 4).fill(255);
  for (let y = margin; y < margin + height; y++) {
    for (let x = 0; x < w; x++) {
      if (modules[Math.floor(x / scale) - quiet] !== '1') continue;
      const at = (rotate ? x * width + y : y * width + x) * 4;
      data[at] = data[at + 1] = data[at + 2] = 0;
    }
  }
  return { data, width, height: rows, colorSpace: 'srgb' } as ImageData;
}

describe('decoding with the bundled wasm file', () => {
  beforeAll(() => {
    const wasm = readFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm');
    prepareZXingModule({ overrides: { wasmBinary: new Uint8Array(wasm).buffer } });
  });

  it.each([
    ['EAN-13', ean13('3017620422003'), '3017620422003'],
    ['UPC-A', ean13('0036000291452'), '0036000291452'],
    ['EAN-8', ean8('96385074'), '96385074'],
    ['UPC-E', upcE('04252614'), '0042100005264'],
  ])('reads %s', async (_name, modules, canonical) => {
    for (const rotate of [false, true]) {
      const hit = await readWithZxing(draw(modules, { rotate }));
      expect(hit).toBeDefined();
      expect(normalizeBarcode(hit!.text, hit!.format)).toBe(canonical);
    }
  });

  it('finds nothing in a blank image', async () => {
    expect(await readWithZxing(draw('0'.repeat(95)))).toBeUndefined();
  });
});

describe('createConfirmer', () => {
  const a = { text: '3017620422003', format: 'EAN13' };
  const b = { text: '96385074', format: 'EAN8' };

  it('needs two matching reads close together', () => {
    const c = createConfirmer();
    expect(c(a, 0)).toBeUndefined();
    expect(c(b, 100)).toBeUndefined();
    expect(c(a, 200)).toBeUndefined();
    expect(c(undefined, 300)).toBeUndefined();
    expect(c(a, 400)).toBe(a.text);

    const slow = createConfirmer();
    slow(a, 0);
    expect(slow(a, 2000)).toBeUndefined();
  });

  it('never accepts a bad check digit', () => {
    const c = createConfirmer();
    const bad = { text: '3017620422004', format: 'EAN13' };
    c(bad, 0);
    expect(c(bad, 100)).toBeUndefined();
  });

  it('ignores the product just handled until it has left the view', () => {
    const c = createConfirmer(a.text);
    for (let t = 0; t <= 3000; t += 100) expect(c(a, t)).toBeUndefined();
    expect(c(undefined, 3500)).toBeUndefined();
    expect(c(a, 4200)).toBeUndefined();
    expect(c(a, 4300)).toBe(a.text);
  });
});

describe('openCamera', () => {
  const fake = () => {
    const stop = vi.fn();
    return { stop, stream: { getTracks: () => [{ stop }] } as unknown as MediaStream };
  };

  it('stops a stream that arrives after unmount', async () => {
    const { stop, stream } = fake();
    let allow!: (s: MediaStream) => void;
    const ctrl = new AbortController();
    const opening = openCamera({ getUserMedia: () => new Promise((r) => { allow = r; }) }, ctrl.signal);
    ctrl.abort();
    allow(stream);
    await expect(opening).rejects.toMatchObject({ name: 'AbortError' });
    expect(stop).toHaveBeenCalledOnce();
  });

  it('stops the tracks when the session ends', async () => {
    const { stop, stream } = fake();
    const ctrl = new AbortController();
    await openCamera({ getUserMedia: async () => stream }, ctrl.signal);
    expect(stop).not.toHaveBeenCalled();
    ctrl.abort();
    expect(stop).toHaveBeenCalledOnce();
  });
});

it('names camera problems', () => {
  expect(problemFrom(new DOMException('', 'NotAllowedError'))).toBe('denied');
  expect(problemFrom(new DOMException('', 'NotFoundError'))).toBe('none');
  expect(problemFrom(new DOMException('', 'NotReadableError'))).toBe('busy');
});

it('crops to the centre of the visible part of the frame', () => {
  const c = cropRect(1080, 1920, 360, 400);
  expect(c).toEqual({ x: 43, y: 660, w: 994, h: 600 });
  const wide = cropRect(1920, 1080, 360, 400);
  expect(wide.w).toBeLessThan(972);
  expect(wide.x + wide.w / 2).toBeCloseTo(960, 0);
});
