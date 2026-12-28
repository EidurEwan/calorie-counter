import type { Micros } from '../types';
import { NUTRIENTS } from '../lib/nutrients';
import { formatNutrient } from './number';

/** Folded list of the vitamins, minerals and other figures known for a portion. */
export function MicroList({ micros }: { micros: Micros | undefined }) {
  const known = NUTRIENTS.filter((n) => micros?.[n.key] !== undefined);
  if (known.length === 0) return null;
  return (
    <details className="more-nutrients disclosure">
      <summary className="disclosure-summary">
        More nutrients
        <svg className="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </summary>
      <dl className="rows">
        {known.map((n) => <div key={n.key}><dt>{n.label}</dt><dd>{formatNutrient(micros?.[n.key] ?? 0)} {n.unit}</dd></div>)}
      </dl>
    </details>
  );
}
