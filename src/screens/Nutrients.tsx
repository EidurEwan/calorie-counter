import { useEffect, useRef } from 'react';
import type { LogEntry } from '../types';
import { NUTRIENTS, microTotals, type Nutrient } from '../lib/nutrients';
import { RoundButton, formatAmount, formatNutrient } from '../ui';
import { Sticker, type Tone } from '../ui/Emoji';
import { Droplet, Goo, Wave } from '../ui/Goo';
import { circle, roundRect } from '../ui/metaballs';
import { step } from '../ui/motion';

const GROUPS: { group: Nutrient['group']; title: string; emoji: string; tone: Tone; color: string; hint?: string }[] = [
  { group: 'vitamin', title: 'Vitamins', emoji: '🍊', tone: 'main', color: 'var(--main)' },
  { group: 'mineral', title: 'Minerals and fibre', emoji: '🥦', tone: 'move', color: 'var(--mineral)' },
  { group: 'limit', title: 'Usually kept below', emoji: '🧂', tone: 'white', color: 'var(--limit)', hint: 'For these, the figure is a daily maximum rather than something to reach.' },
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
      <div className="nutrients-top">
        <Wave color="var(--fat)" shape="b" />
        <header className="page-head">
          <h1 ref={title} tabIndex={-1}>Nutrients</h1>
          <RoundButton icon="close" onClick={onClose} />
        </header>
        <p className="nutrients-intro">
          <strong>{heading}.</strong>{' '}
          {count === 0 ? 'Nothing logged yet.'
            : best === 0 ? 'None of these entries has vitamin or mineral details. Foods found through search do.'
            : best < count ? `These figures cover ${best} of ${count} entries, so real totals may be higher. Scanned products and quick adds often have few details.`
            : 'These figures cover everything you logged, except where noted.'}
        </p>
      </div>

      {best > 0 && GROUPS.map(({ group, title: name, emoji, tone, color, hint }, index) => {
        // Fullest first.
        const shareOf = (n: Nutrient) => (totals[n.key]?.amount ?? 0) / n.reference;
        const members = NUTRIENTS.filter((n) => n.group === group).sort((a, b) => shareOf(b) - shareOf(a));
        const missing = members.filter((n) => !totals[n.key]);
        // Gathered under the list, so the same words are not repeated on every row.
        const partial = new Map<number, string[]>();
        for (const n of members) {
          const known = totals[n.key]?.known;
          if (known !== undefined && known < best) partial.set(known, [...(partial.get(known) ?? []), n.label]);
        }
        return (
          <section key={group} className={`nutrients-${group} rise`} style={step(index)}>
            {group === 'limit' && (
              // The lower edge is that of a header: see Wave.
              <Goo fill="var(--fat-soft)" k={44} shapes={(w, h) => [roundRect(-80, 30, w + 160, h - 64, 8), circle(w * 0.21, 74, 72), circle(w * 0.77, 60, 48), circle(w * 0.22, h - 63, 52), circle(w * 0.76, h - 78, 78)]} />
            )}
            <div className="nutrient-heading"><Sticker emoji={emoji} tone={tone} /><h2>{name}</h2></div>
            {hint && <p className="hint">{hint}</p>}
            {missing.length < members.length && (
              <ul className="nutrient-list">
                {members.map((n) => {
                  const total = totals[n.key];
                  if (!total) return null;
                  return (
                    <li key={n.key} className="nutrient">
                      <p>
                        <span className="nutrient-name">{n.label}{total.known < best && <span aria-hidden="true">*</span>}</span>{' '}
                        <strong className="nutrient-amount">{formatNutrient(total.amount)}</strong>{' '}
                        <span className="nutrient-of">of {formatAmount(n.reference)} {n.unit}</span>
                      </p>
                      <Droplet share={shareOf(n)} color={color} />
                    </li>
                  );
                })}
              </ul>
            )}
            {[...partial].sort(([a], [b]) => b - a).map(([known, labels]) => (
              <p key={known} className="nutrient-note"><span aria-hidden="true">* </span>Known for {known} of {count} entries: {labels.join(', ')}</p>
            ))}
            {missing.length > 0 && <p className="nutrient-note">No data: {missing.map((n) => n.label).join(', ')}</p>}
          </section>
        );
      })}

      <p className="hint rise" style={step(best > 0 ? GROUPS.length : 0)}>
        Daily amounts are the averages for adults used on UK and EU food labels, plus the UK advice of 30 g of fibre.
        They are not personal goals, and needs differ with age, sex and pregnancy.
      </p>
    </main>
  );
}
