import { useEffect, useRef } from 'react';
import type { LogEntry } from '../types';
import { NUTRIENTS, microTotals, type Nutrient } from '../lib/nutrients';
import { Button, formatAmount, formatNutrient } from '../ui';

const GROUPS: { group: Nutrient['group']; title: string; hint?: string }[] = [
  { group: 'vitamin', title: 'Vitamins' },
  { group: 'mineral', title: 'Minerals and fibre' },
  { group: 'limit', title: 'Usually kept below', hint: 'For these, the figure is a daily maximum rather than something to reach.' },
];

export function Nutrients({ entries, heading, onClose }: { entries: LogEntry[]; heading: string; onClose(): void }) {
  const title = useRef<HTMLHeadingElement>(null);
  const { entries: count, totals } = microTotals(entries);

  // Said once for the page; a row only repeats it when it knows even less.
  const best = Math.max(0, ...Object.values(totals).map((t) => t.known));

  useEffect(() => {
    window.scrollTo(0, 0);
    title.current?.focus();
  }, []);

  return (
    <main className="page nutrients">
      <header className="page-head">
        <h1 ref={title} tabIndex={-1}>Nutrients</h1>
        <Button variant="quiet" onClick={onClose}>Close</Button>
      </header>
      <p>
        {heading}.{' '}
        {count === 0 ? 'Nothing logged yet.'
          : best === 0 ? 'None of these entries has vitamin or mineral details. Foods found through search do.'
          : best < count ? `These figures cover ${best} of ${count} entries, so real totals may be higher. Scanned products and quick adds often have few details.`
          : 'These figures cover everything you logged, except where noted.'}
      </p>

      {best > 0 && GROUPS.map(({ group, title: name, hint }) => (
        <section key={group}>
          <h2>{name}</h2>
          {hint && <p className="hint">{hint}</p>}
          <ul>
            {NUTRIENTS.filter((n) => n.group === group).map((n) => {
              const total = totals[n.key];
              const share = total ? Math.min(1, total.amount / n.reference) : 0;
              return (
                <li key={n.key} className="nutrient">
                  <p>
                    <span>{n.label}</span>{' '}
                    <span className="macro-value">
                      {total ? <><strong>{formatNutrient(total.amount)}</strong> of {formatAmount(n.reference)} {n.unit}</> : 'No data'}
                    </span>
                  </p>
                  {total && <div className="nutrient-track" aria-hidden="true"><div className={`nutrient-fill ${group}`} style={{ width: `${share * 100}%` }} /></div>}
                  {total && total.known < best && <p className="hint">Known for {total.known} of {count} entries</p>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <p className="hint">
        Daily amounts are the averages for adults used on UK and EU food labels, plus the UK advice of 30 g of fibre.
        They are not personal goals, and needs differ with age, sex and pregnancy.
      </p>
    </main>
  );
}
