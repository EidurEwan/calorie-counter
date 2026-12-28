import type { MacroTotals } from '../types';
import { Button, formatWhole } from '../ui';

/** Protein against its goal, with carbs and fat as plain totals. */
export function Macros({ totals, proteinGoal, onMore }: { totals: MacroTotals; proteinGoal: number; onMore(): void }) {
  const { protein, carbs, fat, incomplete } = totals;
  const share = proteinGoal > 0 ? Math.min(1, protein / proteinGoal) : 1;
  return (
    <section className="macro-panel" aria-label="Protein, carbs and fat">
      <div className="macro-protein">
        <p><span>Protein</span> <span className="macro-value"><strong>{formatWhole(protein)}</strong> of {formatWhole(proteinGoal)} g</span></p>
        <div className="macro-track" aria-hidden="true">
          {share > 0 && <div className="macro-fill" style={{ width: `${share * 100}%` }} />}
        </div>
      </div>
      <dl className="macro-rest">
        <div><dt>Carbs</dt><dd>{formatWhole(carbs)} g</dd></div>
        <div><dt>Fat</dt><dd>{formatWhole(fat)} g</dd></div>
      </dl>
      {incomplete > 0 && (
        <p className="hint">
          {incomplete === 1 ? '1 entry is' : `${incomplete} entries are`} missing some of these, so the real totals may be higher.
        </p>
      )}
      <Button className="macro-more" onClick={onMore}>
        Vitamins, minerals and more
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="icon"><path d="M9 5.5l6.5 6.5L9 18.5" /></svg>
      </Button>
    </section>
  );
}
