import type { LogEntry, MicroKey } from '../types';

export interface Nutrient {
  key: MicroKey; label: string; unit: 'g' | 'mg' | 'µg'; group: 'limit' | 'mineral' | 'vitamin';
  /** Daily amount for an average adult, from UK and EU food label rules. Fibre is the UK recommendation. */
  reference: number;
  /** The most 100 g of any food could plausibly hold, to reject data entry mistakes. */
  max: number;
}

export const NUTRIENTS: Nutrient[] = [
  { key: 'fiber', label: 'Fibre', unit: 'g', group: 'mineral', reference: 30, max: 100 },
  { key: 'potassium', label: 'Potassium', unit: 'mg', group: 'mineral', reference: 2000, max: 20000 },
  { key: 'calcium', label: 'Calcium', unit: 'mg', group: 'mineral', reference: 800, max: 10000 },
  { key: 'iron', label: 'Iron', unit: 'mg', group: 'mineral', reference: 14, max: 150 },
  { key: 'magnesium', label: 'Magnesium', unit: 'mg', group: 'mineral', reference: 375, max: 1500 },
  { key: 'zinc', label: 'Zinc', unit: 'mg', group: 'mineral', reference: 10, max: 150 },
  { key: 'vitA', label: 'Vitamin A', unit: 'µg', group: 'vitamin', reference: 800, max: 35000 },
  { key: 'vitB6', label: 'Vitamin B6', unit: 'mg', group: 'vitamin', reference: 1.4, max: 20 },
  { key: 'folate', label: 'Folate', unit: 'µg', group: 'vitamin', reference: 200, max: 5000 },
  { key: 'vitB12', label: 'Vitamin B12', unit: 'µg', group: 'vitamin', reference: 2.5, max: 150 },
  { key: 'vitC', label: 'Vitamin C', unit: 'mg', group: 'vitamin', reference: 80, max: 3000 },
  { key: 'vitD', label: 'Vitamin D', unit: 'µg', group: 'vitamin', reference: 5, max: 300 },
  { key: 'vitE', label: 'Vitamin E', unit: 'mg', group: 'vitamin', reference: 12, max: 200 },
  { key: 'vitK', label: 'Vitamin K', unit: 'µg', group: 'vitamin', reference: 75, max: 2000 },
  { key: 'satFat', label: 'Saturated fat', unit: 'g', group: 'limit', reference: 20, max: 100 },
  { key: 'sugars', label: 'Sugars', unit: 'g', group: 'limit', reference: 90, max: 100 },
  { key: 'sodium', label: 'Sodium', unit: 'mg', group: 'limit', reference: 2400, max: 40000 },
];

export interface MicroTotals {
  /** Everything eaten, whether or not its nutrients are known. */
  entries: number;
  /** Missing key: no entry had a figure, which is not the same as zero. */
  totals: Partial<Record<MicroKey, { amount: number; known: number }>>;
}

export function microTotals(entries: LogEntry[]): MicroTotals {
  const result: MicroTotals = { entries: 0, totals: {} };
  for (const e of entries) {
    if (e.kind === 'exercise') continue;
    result.entries++;
    for (const { key } of NUTRIENTS) {
      const amount = e.nutrition?.micros?.[key];
      if (amount === undefined) continue;
      const total = (result.totals[key] ??= { amount: 0, known: 0 });
      total.amount += amount;
      total.known++;
    }
  }
  return result;
}
