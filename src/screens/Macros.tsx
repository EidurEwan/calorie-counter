import type { MacroTotals } from '../types';
import { Button, Count, formatWhole } from '../ui';
import { Sticker } from '../ui/Emoji';
import { step } from '../ui/motion';

interface Props {
  totals: MacroTotals; proteinGoal: number; onMore(): void;
  /** The app was just opened: the figures fill from zero, after the ring has started. */
  first: boolean;
}

/** Protein against its goal, with carbs and fat as plain totals. */
export function Macros({ totals, proteinGoal, onMore, first }: Props) {
  const { protein, carbs, fat, incomplete } = totals;
  const share = proteinGoal > 0 ? Math.min(1, protein / proteinGoal) : 1;
  const from = first ? 0 : undefined;
  const start = first ? 3 : 0;
  return (
    <section className="macro-panel" aria-label="Protein, carbs and fat">
      <div className="macro-protein rise" style={step(start)}>
        <Sticker emoji="🍗" size="lg" />
        <p><span>Protein</span> <span className="macro-value"><strong><Count value={protein} from={from} /></strong> of {formatWhole(proteinGoal)} g</span></p>
        <div className="macro-track" aria-hidden="true">
          {/* Always present, so the first protein of the day grows in too. */}
          <div className={`macro-fill ${share > 0 ? '' : 'macro-fill-empty'} ${first ? 'macro-fill-first' : ''}`} style={{ width: `${share * 100}%` }} />
        </div>
      </div>
      <dl className="macro-rest rise" style={step(start + 1)}>
        <div className="macro-carbs"><dt><Sticker emoji="🍞" />Carbs</dt><dd><Count value={carbs} from={from} /> g</dd></div>
        <div className="macro-fat"><dt><Sticker emoji="🥑" />Fat</dt><dd><Count value={fat} from={from} /> g</dd></div>
      </dl>
      {incomplete > 0 && (
        <p className="hint">
          {incomplete === 1 ? '1 entry is' : `${incomplete} entries are`} missing some of these, so the real totals may be higher.
        </p>
      )}
      <Button className="macro-more rise" style={step(start + 2)} onClick={onMore}>
        <Sticker emoji="🍊" tone="lilac" />
        <span>Vitamins, minerals and more</span>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="icon"><path d="M9 5.5l6.5 6.5L9 18.5" /></svg>
      </Button>
    </section>
  );
}
