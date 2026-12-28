import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { LogEntry } from '../types';
import { NUTRIENTS, microTotals, type Nutrient } from '../lib/nutrients';
import { Button, formatAmount, formatNutrient } from '../ui';
import { Sticker, type Tone } from '../ui/Emoji';
import { gooPath, mix, part, run, smooth } from '../ui/goo';
import { easeOut, reducedMotion, step } from '../ui/motion';
import { liquid, pour } from './Calendar';

const GROUPS: { group: Nutrient['group']; title: string; emoji: string; tone: Tone; hint?: string }[] = [
  { group: 'vitamin', title: 'Vitamins', emoji: '🍊', tone: 'lime' },
  { group: 'mineral', title: 'Minerals and fibre', emoji: '🥦', tone: 'sky' },
  { group: 'limit', title: 'Usually kept below', emoji: '🧂', tone: 'white', hint: 'For these, the figure is a daily maximum rather than something to reach.' },
];

export function Nutrients({ entries, heading, onClose }: { entries: LogEntry[]; heading: string; onClose(): void }) {
  const title = useRef<HTMLHeadingElement>(null);
  const page = useRef<HTMLElement>(null);
  const { entries: count, totals } = microTotals(entries);

  // Said once for the page; a row only repeats it when it knows even less.
  const best = Math.max(0, ...Object.values(totals).map((t) => t.known));

  useEffect(() => {
    window.scrollTo(0, 0);
    title.current?.focus();
  }, []);

  // Once per opening. Refreshed figures change in place.
  const filled = best > 0;
  useLayoutEffect(() => (filled && page.current ? surface(page.current) : undefined), [filled]);

  return (
    <main ref={page} className="page nutrients">
      <div className="nutrients-top">
        <header className="page-head">
          <h1 ref={title} tabIndex={-1}>Nutrients</h1>
          <Button variant="quiet" onClick={onClose}>Close</Button>
        </header>
        <p className="nutrients-intro">
          <strong>{heading}.</strong>{' '}
          {count === 0 ? 'Nothing logged yet.'
            : best === 0 ? 'None of these entries has vitamin or mineral details. Foods found through search do.'
            : best < count ? `These figures cover ${best} of ${count} entries, so real totals may be higher. Scanned products and quick adds often have few details.`
            : 'These figures cover everything you logged, except where noted.'}
        </p>
      </div>

      {best > 0 && GROUPS.map(({ group, title: name, emoji, tone, hint }, index) => {
        const members = NUTRIENTS.filter((n) => n.group === group);
        const missing = members.filter((n) => !totals[n.key]);
        // Gathered under the list, so the same words are not repeated on every row.
        const partial = new Map<number, string[]>();
        for (const n of members) {
          const known = totals[n.key]?.known;
          if (known !== undefined && known < best) partial.set(known, [...(partial.get(known) ?? []), n.label]);
        }
        return (
          <section key={group} className={`nutrients-${group} rise`} style={step(index)}>
            <div className="nutrient-heading"><Sticker emoji={emoji} tone={tone} /><h2>{name}</h2></div>
            {hint && <p className="hint">{hint}</p>}
            {missing.length < members.length && (
              <ul className="nutrient-list">
                {members.map((n, row) => {
                  const total = totals[n.key];
                  if (!total) return null;
                  const share = Math.min(1, total.amount / n.reference);
                  return (
                    <li key={n.key} className="nutrient" style={{ '--row': row } as CSSProperties}>
                      <p>
                        <span className="nutrient-name">{n.label}{total.known < best && <span aria-hidden="true">*</span>}</span>{' '}
                        <strong className="nutrient-amount">{formatNutrient(total.amount)}</strong>{' '}
                        <span className="nutrient-of">of {formatAmount(n.reference)} {n.unit}</span>
                      </p>
                      <div className="nutrient-track" aria-hidden="true"><div className="nutrient-fill" style={{ width: `${share * 100}%` }} /></div>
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

/** Each group's sticker rises out of a drop, and its bars pour in behind one. All in a single loop. */
function surface(page: HTMLElement): () => void {
  if (reducedMotion()) return () => undefined;
  const moves: { start: number; ms: number; draw(t: number): void; finish(): void; done?: boolean }[] = [];
  [...page.querySelectorAll('section')].forEach((section, group) => {
    const sticker = section.querySelector<HTMLElement>('.nutrient-heading .sticker');
    if (sticker) {
      const r = sticker.offsetWidth / 2, layer = liquid(sticker, getComputedStyle(sticker).backgroundColor);
      sticker.style.background = 'none';
      moves.push({
        start: group * 35, ms: 420,
        draw: (t) => layer.paths[0]!.setAttribute('d', gooPath([
          // The top comes up first, on a neck, then draws the rest in after it.
          { x: r, y: r * mix(1.75, 0.6, easeOut(part(t, 0, 0.4))) + r * 0.4 * smooth(part(t, 0.45, 0.8)), r: r * (0.5 * easeOut(part(t, 0, 0.3)) + 0.58 * smooth(part(t, 0.4, 0.75)) - 0.08 * smooth(part(t, 0.75, 1))) },
          { x: r, y: r * mix(1.85, 1, smooth(part(t, 0.45, 0.75))), r: r * 0.42 * easeOut(part(t, 0, 0.2)) },
        ], undefined, r * 1.2)),
        finish: () => { layer.remove(); sticker.style.background = ''; },
      });
    }
    // The square bars of the last group only slide: see nutrients.css.
    if (section.classList.contains('nutrients-limit')) return;
    section.querySelectorAll<HTMLElement>('.nutrient-fill').forEach((fill, row) => {
      const width = fill.offsetWidth, r = fill.offsetHeight / 2;
      if (width < 4 * r) return; // Too short to hold a drop: it slides as well.
      const layer = liquid(fill.parentElement!, getComputedStyle(fill).backgroundColor);
      fill.style.opacity = '0';
      moves.push({
        start: group * 35 + row * 15, ms: 400,
        draw: (t) => layer.paths[0]!.setAttribute('d', pour(0, width, r, t)),
        finish: () => { layer.remove(); fill.style.opacity = ''; },
      });
    });
  });
  const total = Math.max(0, ...moves.map((m) => m.start + m.ms));
  const finish = () => moves.forEach((m) => m.finish());
  const stop = run(total, (t) => {
    for (const m of moves) {
      if (m.done) continue;
      const own = part(t * total, m.start, m.start + m.ms);
      if (own === 1) { m.done = true; m.finish(); } else m.draw(own);
    }
  }, finish);
  return () => { stop(); finish(); };
}
