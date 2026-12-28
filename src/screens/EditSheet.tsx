import { useMemo, useState } from 'react';
import type { Food, FoodEntry, LogEntry, Nutrition } from '../types';
import { scaleNutrition } from '../lib/calc';
import { entryEmoji } from '../lib/emoji';
import { deleteEntry, updateEntry } from '../lib/db';
import { Button, PortionPicker, Sheet, useSave } from '../ui';
import { CaloriesForm } from './CaloriesForm';

interface Props { entry: LogEntry; onClose(): void; onSaved(): void; onDeleted(entry: LogEntry): void }

export function EditSheet({ entry, onClose, onSaved, onDeleted }: Props) {
  const removal = useSave();
  return (
    <Sheet title={entry.name} onClose={onClose}>
      <div className="stack">
        {entry.kind === 'food' ? (
          <FoodAmount entry={entry} onSaved={onSaved} />
        ) : (
          <CaloriesForm
            kind={entry.kind} initial={entry} emoji={entryEmoji(entry)} submitLabel="Save changes"
            onSubmit={async (value) => { await updateEntry({ ...entry, ...value }); onSaved(); }}
          />
        )}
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
      </div>
    </Sheet>
  );
}

/** The entry's own snapshot per 100, so later edits to the saved food don't change what was logged. */
function snapshotFood(entry: FoodEntry): Food {
  const per100: Nutrition = scaleNutrition(entry.nutrition, 10000 / entry.amount);
  return { id: entry.foodId, name: entry.name, source: 'custom', unit: entry.unit, per100, updatedAt: entry.at };
}

function FoodAmount({ entry, onSaved }: { entry: FoodEntry; onSaved(): void }) {
  const food = useMemo(() => snapshotFood(entry), [entry]);
  const [amount, setAmount] = useState(entry.amount);
  const save = useSave();
  return (
    <form
      className="stack" noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!(amount > 0)) return;
        void save.run(async () => {
          if (amount !== entry.amount) {
            const nutrition = scaleNutrition(food.per100, amount);
            await updateEntry({ ...entry, amount, nutrition, kcal: nutrition.kcal });
          }
          onSaved();
        });
      }}
    >
      <PortionPicker food={food} amount={amount} onChange={setAmount} />
      {save.error && <p className="error-text" role="alert">{save.error}</p>}
      <Button type="submit" variant="primary" disabled={save.busy || !(amount > 0)}>
        {save.busy ? 'Saving' : 'Save changes'}
      </Button>
    </form>
  );
}
