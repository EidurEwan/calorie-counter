import type { Unit } from '../types';
import { formatPieces, type Portion } from '../lib/pieces';

/**
 * Reads a typed number, accepting a decimal comma ("62,5") and grouped thousands ("2,000" or "2.000").
 * Returns undefined for anything that isn't a plain number of zero or more.
 */
export function parseNumber(text: string): number | undefined {
  const t = text.replace(/[\s\u00a0\u202f]/g, '');
  if (/^[1-9]\d{0,2}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ''));
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(t)) return undefined;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
}

/** "3 bars" when it was counted, or else "63 g". */
export const formatPortion = ({ amount, pieces }: Portion, unit: Unit) => (pieces ? formatPieces(pieces) : `${formatAmount(amount)} ${unit}`);

const whole = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });

/** Whole number for display, never "-0". */
export const formatWhole = (n: number) => whole.format(Math.round(n) || 0);
export const formatAmount = (n: number) => oneDecimal.format(n);
/** Value for a text field: no grouping, at most two decimals. */
export const toInput = (n: number | undefined) => (n === undefined ? '' : String(Math.round(n * 100) / 100));

/** Nutrient amounts span micrograms to grams, so small ones keep more decimals. */
export const formatNutrient = (n: number) => (n >= 100 ? formatWhole(n) : n >= 1 || n === 0 ? formatAmount(n) : n < 0.01 ? 'under 0.01' : String(Number(n.toFixed(2))));
