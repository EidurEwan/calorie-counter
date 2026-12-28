/** Symbology as reported by a decoder, in either zxing ("UPCE") or native ("upc_e") spelling. */
export type BarcodeFormatHint = string;

const digitsOnly = (raw: string) => raw.replace(/[\s-]/g, '');

/** GS1 mod-10 check digit for the digits that precede it. Works for every EAN/UPC length. */
function checkDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    sum += Number(body[body.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

function hasValidCheck(code: string): boolean {
  return checkDigit(code.slice(0, -1)) === Number(code.slice(-1));
}

/** Expands an 8-digit UPC-E (number system, six digits, check digit) to 12-digit UPC-A. */
export function expandUpcE(code: string): string | undefined {
  const m = /^([01])(\d{5})(\d)(\d)$/.exec(code);
  if (!m) return undefined;
  const [, system = '', d = '', last = '', check = ''] = m;
  let body: string;
  if (last <= '2') body = d.slice(0, 2) + last + '0000' + d.slice(2);
  else if (last === '3') body = d.slice(0, 3) + '00000' + d.slice(3);
  else if (last === '4') body = d.slice(0, 4) + '00000' + d.slice(4);
  else body = d + '0000' + last;
  return system + body + check;
}

/**
 * Canonical barcode: 13 digits for EAN-13, UPC-A and UPC-E, 8 digits for EAN-8.
 * Undefined when the length or check digit is wrong.
 *
 * EAN-8 and UPC-E both have 8 digits, so pass the decoder's format when there is one.
 * Without it, a leading 0 is read as UPC-E if that checks out (EAN-8 reserves 0 for
 * in-store codes); otherwise EAN-8 is preferred.
 */
export function normalizeBarcode(raw: string, format?: BarcodeFormatHint): string | undefined {
  const code = digitsOnly(raw);
  if (!/^\d+$/.test(code)) return undefined;
  if (code.length === 13) return hasValidCheck(code) ? code : undefined;
  if (code.length === 12) return hasValidCheck(code) ? '0' + code : undefined;
  if (code.length !== 8) return undefined;

  const ean8 = hasValidCheck(code) ? code : undefined;
  const expanded = expandUpcE(code);
  const upcE = expanded && hasValidCheck(expanded) ? '0' + expanded : undefined;
  const hint = format?.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (hint === 'EAN8') return ean8;
  if (hint === 'UPCE') return upcE;
  return code.startsWith('0') ? (upcE ?? ean8) : (ean8 ?? upcE);
}

/**
 * Codes a shop prints itself, mostly for weighed food (EAN-13 starting 2, UPC-A starting 2 or 4).
 * Different shops reuse the same number for different foods. Expects a canonical barcode.
 */
export const isShopCode = (code: string) => /^(2|02|04)/.test(code) && code.length === 13;

/** Message for a typed number that cannot be used, or undefined when it is valid. */
export function barcodeProblem(raw: string): string | undefined {
  const code = digitsOnly(raw);
  if (!code) return 'Enter the number printed under the barcode.';
  if (!/^\d+$/.test(code)) return 'Use digits only.';
  if (![8, 12, 13].includes(code.length)) {
    return `Barcode numbers have 8, 12 or 13 digits. This one has ${code.length}.`;
  }
  return normalizeBarcode(code) ? undefined : 'The check digit does not match. One of the digits may be mistyped.';
}
