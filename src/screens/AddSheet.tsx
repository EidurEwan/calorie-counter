import { useCallback, useEffect, useState } from 'react';
import type { Food, Nutrition } from '../types';
import { localDate } from '../lib/calc';
import { addEntry, addFood, logFood, recentFoods } from '../lib/db';
import { Button, FoodForm, PortionPicker, Sheet, formatAmount, useSave } from '../ui';
import { Sticker } from '../ui/Emoji';
import { CaloriesForm } from './CaloriesForm';
import { FoodRow, FoodSearch, ListLoading } from './FoodSearch';

type Step = 'menu' | 'search' | 'quick' | 'custom' | 'exercise';
type View = { name: Step } | { name: 'portion'; food: Food; from: Step };

const titles = { search: 'Search foods', quick: 'Quick add', custom: 'New food', exercise: 'Add exercise' };

interface AddSheetProps {
  /** Heading of the first step. */
  title: string; onScan(): void; onClose(): void; onLogged(): void;
  /** When the entry happened: now, or a time on the past day being viewed. */
  at(): Date;
}

export function AddSheet({ title, onScan, onClose, onLogged, at }: AddSheetProps) {
  const [view, setView] = useState<View>({ name: 'menu' });
  const [query, setQuery] = useState('');
  const [foods, setFoods] = useState<Food[] | 'loading' | 'failed'>('loading');

  const load = useCallback(() => {
    setFoods('loading');
    recentFoods(20).then(setFoods, (e: unknown) => {
      console.error(e);
      setFoods('failed');
    });
  }, []);
  useEffect(load, [load]);

  const logCalories = (kind: 'quick' | 'exercise') => async (value: { name: string; kcal: number; nutrition?: Nutrition }) => {
    const when = at();
    await addEntry({ kind, ...value, date: localDate(when), at: when.getTime() });
    onLogged();
  };

  return (
    <Sheet
      title={view.name === 'menu' ? title : view.name === 'portion' ? view.food.name : titles[view.name]}
      onClose={onClose}
      onBack={view.name === 'menu' ? undefined : () => {
        if (view.name === 'portion' && view.from === 'search') setView({ name: 'search' });
        else { setView({ name: 'menu' }); load(); }
      }}
    >
      {view.name === 'menu' && (
        <div className="stack">
          <div className="add-bento">
            <Button variant="primary" className="add-block add-block-scan" onClick={onScan}>
              <svg viewBox="0 0 24 24" width="64" height="64" aria-hidden="true" className="icon">
                <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M8 8.5v7M12 8.5v7M16 8.5v7" />
              </svg>
              Scan a barcode
            </Button>
            <Button className="add-block add-block-search" onClick={() => setView({ name: 'search' })}>
              <svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true" className="icon"><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /></svg>
              Search foods
            </Button>
            <Button className="add-block add-block-quick" onClick={() => setView({ name: 'quick' })}>
              <Sticker emoji="🔥" />
              Quick add
            </Button>
            <Button className="add-block add-block-new" onClick={() => setView({ name: 'custom' })}>
              <Sticker emoji="🍽️" />
              New food
            </Button>
            <Button className="add-block add-block-exercise" onClick={() => setView({ name: 'exercise' })}>
              <Sticker emoji="💪" />
              Exercise
            </Button>
          </div>
          <section className="recent">
            <h3>Recent foods</h3>
            {foods === 'loading' && (
              <>
                <p className="hint" aria-busy="true">Loading</p>
                <ListLoading />
              </>
            )}
            {foods === 'failed' && (
              <div role="alert" className="food-state">
                <Sticker emoji="🛒" tone="yellow" size="xl" />
                <p>Your foods couldn’t be loaded.</p>
                <Button onClick={load}>Try again</Button>
              </div>
            )}
            {Array.isArray(foods) && foods.length === 0 && (
              <div className="food-state">
                <Sticker emoji="🛒" tone="lime" size="xl" />
                <p>Foods you scan or create appear here, ready to log again.</p>
              </div>
            )}
            {Array.isArray(foods) && foods.length > 0 && (
              <ul>
                {foods.map((food) => (
                  <li key={food.id}><FoodRow food={food} onPick={() => setView({ name: 'portion', food, from: 'menu' })} /></li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
      {view.name === 'search' && (
        <FoodSearch query={query} onQuery={setQuery} onPick={(food) => setView({ name: 'portion', food, from: 'search' })} />
      )}
      {view.name === 'quick' && <CaloriesForm kind="quick" submitLabel="Log it" onSubmit={logCalories('quick')} />}
      {view.name === 'exercise' && (
        <CaloriesForm kind="exercise" submitLabel="Add exercise" onSubmit={logCalories('exercise')} />
      )}
      {view.name === 'custom' && (
        <FoodForm
          submitLabel="Save and choose amount"
          onSubmit={async (f) => { setView({ name: 'portion', food: await addFood(f), from: 'menu' }); }}
        />
      )}
      {view.name === 'portion' && <LogPortion food={view.food} at={at} onLogged={onLogged} />}
    </Sheet>
  );
}

function LogPortion({ food, at, onLogged }: { food: Food; at(): Date; onLogged(): void }) {
  const [amount, setAmount] = useState(food.lastAmount ?? food.serving ?? 100);
  const save = useSave();
  return (
    <form
      className="stack" noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (amount > 0) void save.run(async () => { await logFood(food, amount, at()); onLogged(); });
      }}
    >
      {food.brand && <p className="hint">{food.brand}</p>}
      <PortionPicker food={food} amount={amount} onChange={setAmount} />
      {save.error && <p className="error-text" role="alert">{save.error}</p>}
      <Button type="submit" variant="primary" disabled={save.busy || !(amount > 0)}>
        {save.busy ? 'Saving' : amount > 0 ? `Log ${formatAmount(amount)} ${food.unit}` : 'Log it'}
      </Button>
    </form>
  );
}
