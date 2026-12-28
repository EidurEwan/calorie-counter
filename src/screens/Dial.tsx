import type { DaySummary } from '../types';
import { formatWhole } from '../ui';

/** Raised dial: calories left in the middle, the share already eaten in the recessed track. */
export function Dial({ summary, past = false }: { summary: DaySummary | undefined; past?: boolean }) {
  const remaining = Math.round(summary?.remaining ?? 0);
  const available = summary ? summary.remaining + summary.eaten : 0;
  const share = summary && summary.eaten > 0 ? Math.min(1, available > 0 ? summary.eaten / available : 1) : 0;
  return (
    <div className="dial" aria-busy={!summary}>
      <div className="dial-track" />
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {share > 0 && (
          <circle cx="50" cy="50" r="44.4" pathLength={100} strokeDasharray="100 200" strokeDashoffset={100 * (1 - share)} />
        )}
      </svg>
      <div className="dial-face">
        {summary && (
          <p className="dial-reading">
            <span className="dial-number">{formatWhole(Math.abs(remaining))}</span>{' '}
            <span className="dial-label">{remaining < 0 ? 'kcal over target' : past ? 'kcal under target' : 'kcal left'}</span>
          </p>
        )}
      </div>
    </div>
  );
}
