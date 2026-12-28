import type { DaySummary } from '../types';
import { formatWhole } from '../ui';

/** Marks set into the bezel: 60 around, with a longer one at each quarter. */
function ticks(quarters: boolean): string {
  let d = '';
  for (let i = 0; i < 60; i++) {
    if ((i % 15 === 0) !== quarters) continue;
    const angle = (i * Math.PI) / 30;
    const point = (r: number) => `${(100 + r * Math.sin(angle)).toFixed(2)} ${(100 - r * Math.cos(angle)).toFixed(2)}`;
    d += `M${point(quarters ? 91 : 92.5)}L${point(96)}`;
  }
  return d;
}
const MINOR_TICKS = ticks(false);
const QUARTER_TICKS = ticks(true);

/** Raised dial: calories left in the middle, the share already eaten in the recessed track. */
export function Dial({ summary, past = false }: { summary: DaySummary | undefined; past?: boolean }) {
  const remaining = Math.round(summary?.remaining ?? 0);
  const available = summary ? summary.remaining + summary.eaten : 0;
  const share = summary && summary.eaten > 0 ? Math.min(1, available > 0 ? summary.eaten / available : 1) : 0;
  return (
    <div className="dial" aria-busy={!summary}>
      <div className="dial-track" />
      <div className="dial-face">
        {summary && (
          <p className="dial-reading">
            <span className={Math.abs(remaining) >= 10_000 ? 'dial-number dial-number-long' : 'dial-number'}>{formatWhole(Math.abs(remaining))}</span>{' '}
            <span className="dial-label">{remaining < 0 ? 'kcal over target' : past ? 'kcal under target' : 'kcal left'}</span>
          </p>
        )}
      </div>
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <path className="dial-ticks-light" d={MINOR_TICKS + QUARTER_TICKS} transform="translate(0.6 0.6)" />
        <path className="dial-ticks" d={MINOR_TICKS} />
        <path className="dial-ticks dial-ticks-quarter" d={QUARTER_TICKS} />
        {/* Always present, so the first food of the day sweeps in too. */}
        <g className={share > 0 ? 'dial-value' : 'dial-value dial-value-empty'}>
          <circle
            className="dial-arc" cx="100" cy="100" r="78" transform="rotate(-90 100 100)"
            pathLength={100} strokeDasharray="100 200" strokeDashoffset={100 * (1 - share)}
          />
          <g className="dial-marker" style={{ transform: `rotate(${share * 360}deg)` }}>
            <circle className="dial-marker-dot" cx="100" cy="22" r="2.6" />
          </g>
        </g>
      </svg>
    </div>
  );
}
