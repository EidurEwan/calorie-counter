import { describe, expect, it } from 'vitest';
import { barcodeProblem, expandUpcE, normalizeBarcode } from './barcode';

describe('normalizeBarcode', () => {
  it('keeps EAN-13 and EAN-8, and pads UPC-A', () => {
    expect(normalizeBarcode('3017620422003')).toBe('3017620422003');
    expect(normalizeBarcode('96385074')).toBe('96385074');
    expect(normalizeBarcode('036000291452')).toBe('0036000291452');
    expect(normalizeBarcode(' 3 017620-422003 ')).toBe('3017620422003');
  });

  it.each(['3017620422004', '96385075', '036000291453', '04252615', '', '123', 'abcdefgh', '30176204220031', '３017620422003'])(
    'rejects %j', (raw) => expect(normalizeBarcode(raw)).toBeUndefined());

  // One per expansion rule.
  it.each([
    ['04252614', '042100005264'],
    ['01234531', '012300000451'],
    ['01234543', '012340000053'],
    ['01234565', '012345000065'],
  ])('expands UPC-E %s to %s', (short, full) => {
    expect(expandUpcE(short)).toBe(full);
    expect(normalizeBarcode(short, 'UPCE')).toBe(normalizeBarcode(full));
    expect(normalizeBarcode(short, 'UPCE')).toHaveLength(13);
  });

  it('uses the decoder format to tell EAN-8 from UPC-E', () => {
    // Valid under both rules: find one so the hint is really what decides.
    let both: string | undefined;
    for (let i = 0; i < 10_000_000 && !both; i++) {
      const c = String(i).padStart(8, '0');
      if (normalizeBarcode(c, 'EAN8') && normalizeBarcode(c, 'UPCE')) both = c;
    }
    expect(normalizeBarcode(both!, 'ean_8')).toBe(both);
    expect(normalizeBarcode(both!, 'upc_e')).toHaveLength(13);
    expect(normalizeBarcode(both!)).toHaveLength(13);
    expect(normalizeBarcode('96385074', 'UPCE')).toBeUndefined();
  });
});

it('explains what is wrong with a typed number', () => {
  expect(barcodeProblem('')).toMatch(/Enter/);
  expect(barcodeProblem('12a')).toMatch(/digits only/);
  expect(barcodeProblem('12345')).toMatch(/This one has 5/);
  expect(barcodeProblem('3017620422004')).toMatch(/check digit/);
  expect(barcodeProblem('3017620422003')).toBeUndefined();
});
