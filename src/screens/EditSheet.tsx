import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Food, FoodEntry, LogEntry, Nutrition } from '../types';
import { scaleNutrition } from '../lib/calc';
import { entryEmoji } from '../lib/emoji';
import { deleteEntry, getFood, updateEntry } from '../lib/db';
import { withListedPortions } from '../lib/foodSearch';
import type { Portion } from '../lib/pieces';
import { Button, PortionPicker, Sheet, useSave } from '../ui';
import { CaloriesForm } from './CaloriesForm';

interface Props { entry: LogEntry; onClose(): void; onSaved(): void; onDeleted(entry: LogEntry): void }

export function EditSheet({ entry, onClose, onSaved, onDeleted }: Props) {
  const removal = useSave();
  const remove = (
    <>
      {removal.error && <p className="error-text" role="alert">{removal.error}</p>}
      <div className="entry-remove">
        <Button
          variant="quiet" disabled={removal.busy}
          onClick={() => void removal.run(
            async () => { await deleteEntry(entry.id); onDeleted(entry); },
            'Couldn’t delete this entry. Try again.',
          )}
        >
          Delete entry
        </Button>
      </div>
    </>
  );
  return (
    <Sheet title={entry.name} onClose={onClose}>
      {entry.kind === 'food' ? (
        <FoodAmount entry={entry} onSaved={onSaved}>{remove}</FoodAmount>
      ) : (
        <div className="stack">
          <CaloriesForm
            kind={entry.kind} initial={entry} emoji={entryEmoji(entry)} submitLabel="Save changes"
            onSubmit={async (value) => { await updateEntry({ ...entry, ...value }); onSaved(); }}
          />
          {remove}
        </div>
      )}
    </Sheet>
  );
}

/** The entry's own snapshot per 100, so later edits to the saved food don't change what was logged. The saved food only adds ways to count it. */
function snapshotFood(entry: FoodEntry, saved?: Food): Food {
  const per100: Nutrition = scaleNutrition(entry.nutrition, 10000 / entry.amount);
  const { serving, portions, pack, piece } = saved?.unit === entry.unit ? saved : ({} as Partial<Food>);
  return {
    id: entry.foodId, name: entry.name, source: saved?.source ?? 'custom', unit: entry.unit, per100, updatedAt: entry.at, serving, portions, pack,
    piece: entry.pieces ? { name: entry.pieces.name, amount: entry.amount / entry.pieces.count } : piece,
  };
}

/** `children` go between the amount and the button, which stays at the bottom of the sheet. */
function FoodAmount({ entry, onSaved, children }: { entry: FoodEntry; onSaved(): void; children: ReactNode }) {
  const [saved, setSaved] = useState<Food>();
  useEffect(() => { getFood(entry.foodId).then((f) => f && withListedPortions(f)).then(setSaved, () => {}); }, [entry.foodId]);
  const food = useMemo(() => snapshotFood(entry, saved), [entry, saved]);
  const [portion, setPortion] = useState<Portion>({ amount: entry.amount, pieces: entry.pieces });
  const { amount, pieces } = portion;
  const save = useSave();
  return (
    <form
      className="stack" noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!(amount > 0)) return;
        void save.run(async () => {
          if (amount !== entry.amount || pieces?.count !== entry.pieces?.count || pieces?.name !== entry.pieces?.name) {
            const nutrition = scaleNutrition(food.per100, amount);
            const { pieces: _before, ...rest } = entry;
            await updateEntry({ ...rest, amount, nutrition, kcal: nutrition.kcal, ...(pieces && { pieces }) });
          }
          onSaved();
        });
      }}
    >
      <PortionPicker food={food} {...portion} onChange={(n, counted) => setPortion({ amount: n, pieces: counted })} />
      {children}
      <div className="dock">
        {save.error && <p className="error-text" role="alert">{save.error}</p>}
        <Button type="submit" variant="primary" disabled={save.busy || !(amount > 0)}>
          {save.busy ? 'Saving' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}
