import type { MacroTotals } from '../types';
import { Count, formatWhole } from '../ui';
import { Sticker } from '../ui/Emoji';
import { Fused } from '../ui/Goo';
import { step } from '../ui/motion';

interface Props {
  totals: MacroTotals; proteinGoal: number;
  /** The app was just opened: the figures fill from zero, after the arch has started. */
  first: boolean;
}

/** Protein against its goal, with carbs and fat as plain totals. */
export function Macros({ totals, proteinGoal, first }: Props) {
  const { protein, carbs, fat, incomplete } = totals;
  const from = first ? 0 : undefined;
  return (
    <section className="macro-panel rise" style={step(first ? 3 : 0)} aria-label="Protein, carbs and fat">
      <Fused as="dl" className="macro-trio" cols={[1.34, 1.12, 0.94]} fills={['var(--protein)', 'var(--carbs)', 'var(--fat)']}>
        <div><dt><Sticker emoji="🍗" />Protein</dt><dd><strong><Count value={protein} from={from} /></strong> of {formatWhole(proteinGoal)} g</dd></div>
        <div><dt><Sticker emoji="🍞" />Carbs</dt><dd><strong><Count value={carbs} from={from} /></strong> g</dd></div>
        <div><dt><Sticker emoji="🥑" />Fat</dt><dd><strong><Count value={fat} from={from} /></strong> g</dd></div>
      </Fused>
      {incomplete > 0 && (
        <p className="hint">
          {incomplete === 1 ? '1 entry is' : `${incomplete} entries are`} missing some of these, so the real totals may be higher.
        </p>
      )}
    </section>
  );
}
