import { useCallback, useEffect, useState } from 'react';
import type { Food, Nutrition } from '../types';
import { localDate } from '../lib/calc';
import { addEntry, addFood, logFood, recentFoods } from '../lib/db';
import { Button, FoodForm, PortionPicker, Sheet, formatAmount, formatWhole, useSave } from '../ui';
import { CaloriesForm } from './CaloriesForm';

type View = { name: 'menu' | 'quick' | 'custom' | 'exercise' } | { name: 'portion'; food: Food };

const titles = { quick: 'Quick add', custom: 'New food', exercise: 'Add exercise' };

interface AddSheetProps {
  /** Heading of the first step. */
  title: string; onScan(): void; onClose(): void; onLogged(): void;
  /** When the entry happened: now, or a time on the past day being viewed. */
  at(): Date;
}

export function AddSheet({ title, onScan, onClose, onLogged, at }: AddSheetProps) {
  const [view, setView] = useState<View>({ name: 'menu' });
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
      onBack={view.name === 'menu' ? undefined : () => { setView({ name: 'menu' }); load(); }}
    >
      {view.name === 'menu' && (
        <div className="stack">
          <Button variant="primary" className="add-scan" onClick={onScan}>
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" className="icon">
              <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M8 8.5v7M12 8.5v7M16 8.5v7" />
            </svg>
            Scan a barcode
          </Button>
          <div className="add-actions">
            <Button onClick={() => setView({ name: 'quick' })}>Quick add</Button>
            <Button onClick={() => setView({ name: 'custom' })}>New food</Button>
            <Button onClick={() => setView({ name: 'exercise' })}>Exercise</Button>
          </div>
          <section className="recent">
            <h3>Recent foods</h3>
            {foods === 'loading' && <p className="hint" aria-busy="true">Loading</p>}
            {foods === 'failed' && (
              <div role="alert">
                <p>Your foods couldn’t be loaded.</p>
                <Button variant="quiet" onClick={load}>Try again</Button>
              </div>
            )}
            {Array.isArray(foods) && foods.length === 0 && (
              <p className="hint">Foods you scan or create appear here, ready to log again.</p>
            )}
            {Array.isArray(foods) && foods.length > 0 && (
              <ul>
                {foods.map((food) => (
                  <li key={food.id}>
                    <button type="button" className="recent-food" onClick={() => setView({ name: 'portion', food })}>
                      <span>
                        {food.name}
                        {food.brand && <span className="entry-detail">{food.brand}</span>}
                      </span>
                      <span className="hint">{formatWhole(food.per100.kcal)} kcal per 100 {food.unit}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
      {view.name === 'quick' && <CaloriesForm kind="quick" submitLabel="Log it" onSubmit={logCalories('quick')} />}
      {view.name === 'exercise' && (
        <CaloriesForm kind="exercise" submitLabel="Add exercise" onSubmit={logCalories('exercise')} />
      )}
      {view.name === 'custom' && (
        <FoodForm
          submitLabel="Save and choose amount"
          onSubmit={async (f) => { setView({ name: 'portion', food: await addFood(f) }); }}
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
