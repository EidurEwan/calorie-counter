import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Food, Nutrition } from '../types';
import { localDate } from '../lib/calc';
import { addEntry, addFood, logFood, recentFoods } from '../lib/db';
import { scaleNutrition } from '../lib/calc';
import { foodEmoji } from '../lib/emoji';
import { Button, FoodForm, PortionPicker, Sheet, formatAmount, formatWhole, useSave } from '../ui';
import { DayBudget } from '../ui/DayBudget';
import { Sticker } from '../ui/Emoji';
import { Fused, Goo } from '../ui/Goo';
import { mix, part } from '../ui/liquid';
import { roundRect } from '../ui/metaballs';
import { popOut } from '../ui/motion';
import { step } from '../ui/motion';
import { CaloriesForm } from './CaloriesForm';
import { FoodSearch, ListLoading } from './FoodSearch';

type Step = 'menu' | 'search' | 'quick' | 'custom' | 'exercise';
/** `returned` marks the menu reached with Back, where the entrance does not play again. */
type View = { name: Step; returned?: boolean } | { name: 'portion'; food: Food; from: Step };

const titles = { search: 'Search foods', quick: 'Quick add', custom: 'New food', exercise: 'Add exercise' };

/** What one tap logs: the same as last time, or else a serving. */
const usual = (food: Food) => food.lastAmount ?? food.serving ?? 100;
/** Room for the scan button, beside the search box. Matches .add-find in add.css. */
const SCAN_WIDTH = 120;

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

  /** Times each food was logged from the list while this sheet has been open, and their calories. */
  const [again, setAgain] = useState<{ times: Record<string, number>; kcal: number; last?: string }>({ times: {}, kcal: 0 });
  const quick = useSave();
  const day = useContext(DayBudget);
  const budget = useMemo(() => day && { ...day, before: day.before + again.kcal }, [day?.before, day?.room, day?.past, again.kcal]);

  const logAgain = (food: Food) => void quick.run(async () => {
    const { kcal } = await logFood(food, usual(food), at());
    setAgain((a) => ({ times: { ...a.times, [food.id]: (a.times[food.id] ?? 0) + 1 }, kcal: a.kcal + kcal, last: food.name }));
  });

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
        else { setView({ name: 'menu', returned: true }); load(); }
      }}
    >
      {view.name === 'menu' && (
        <div className={view.returned ? 'add-menu' : 'add-menu add-entering'}>
          <section className="recent add-recent">
            {foods === 'loading' && (
              <>
                <p className="hint" aria-busy="true">Loading your foods</p>
                <ListLoading />
              </>
            )}
            {foods === 'failed' && (
              <div role="alert" className="food-state">
                <Sticker emoji="🛒" tone="carbs" size="xl" />
                <p>Your foods couldn’t be loaded.</p>
                <Button onClick={load}>Try again</Button>
              </div>
            )}
            {Array.isArray(foods) && foods.length === 0 && (
              <div className="food-state">
                <Sticker emoji="🛒" tone="main" size="xl" />
                <p>Foods you scan or create appear here, ready to log again.</p>
              </div>
            )}
            {Array.isArray(foods) && foods.length > 0 && (
              <>
                <p className="hint">Tap + to log the same amount as last time.</p>
                <ul>
                  {foods.map((food, i) => (
                    <li key={food.id} style={step(i)}>
                      <AgainRow food={food} times={again.times[food.id] ?? 0} onLog={() => logAgain(food)} onPick={() => setView({ name: 'portion', food, from: 'menu' })} />
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="sr-only" role="status">{again.last && `${again.last} logged`}</p>
          </section>
          <div className="add-dock">
            {quick.error && <p className="error-text" role="alert">{quick.error}</p>}
            <Fused cols={[1, 1, 1]} fills={['var(--main)', 'var(--carbs)', 'var(--move)']}>
              <Button className="add-block" onClick={() => setView({ name: 'quick' })}><Sticker emoji="🔥" />Quick add</Button>
              <Button className="add-block" onClick={() => setView({ name: 'custom' })}><Sticker emoji="🍽️" />New food</Button>
              <Button className="add-block" onClick={() => setView({ name: 'exercise' })}><Sticker emoji="💪" />Exercise</Button>
            </Fused>
            <div className="add-find">
              <Goo fill="var(--accent)" k={28} run={{ key: 'in', ms: 520 }} shapes={(w, h, t) => {
                // Scan starts inside search and pulls out of it.
                const out = popOut(part(t, 0.2, 1));
                return [roundRect(0, 2, w - SCAN_WIDTH - 10, h - 4, 30), roundRect(mix(w - 2 * SCAN_WIDTH, w - SCAN_WIDTH, Math.min(1, out)), 0, SCAN_WIDTH, h, 32)];
              }} />
              <Button className="add-search" onClick={() => setView({ name: 'search' })}>
                <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" className="icon"><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /></svg>
                Search foods
              </Button>
              <Button className="add-scan" aria-label="Scan a barcode" onClick={onScan}>
                <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" className="icon">
                  <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M8 8.5v7M12 8.5v7M16 8.5v7" />
                </svg>
                Scan
              </Button>
            </div>
          </div>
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
      {view.name === 'portion' && <DayBudget value={budget}><LogPortion food={view.food} at={at} onLogged={onLogged} /></DayBudget>}
    </Sheet>
  );
}

/** A food used before: open it to choose an amount, or log it straight away. */
function AgainRow({ food, times, onLog, onPick }: { food: Food; times: number; onLog(): void; onPick(): void }) {
  const amount = usual(food);
  const portion = `${formatAmount(amount)} ${food.unit}`;
  return (
    <div className="again-row">
      <button type="button" className="again-food" onClick={onPick}>
        <Sticker emoji={foodEmoji(food.name)} />
        <span className="food-title">
          {food.name}{food.brand && <span className="food-rest"> {food.brand}</span>}
          <span className="again-detail">{portion}, {formatWhole(scaleNutrition(food.per100, amount).kcal)} kcal</span>
        </span>
      </button>
      <button
        type="button" className={times > 0 ? 'again-log again-logged' : 'again-log'} onClick={onLog}
        aria-label={`Log ${portion} of ${food.name}${times > 0 ? `, logged ${times === 1 ? 'once' : `${times} times`} just now` : ''}`}
      >
        {times > 0 ? <span key={times} className="pop">{times}×</span>
          : <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" className="icon"><path d="M12 5v14M5 12h14" /></svg>}
      </button>
    </div>
  );
}

function LogPortion({ food, at, onLogged }: { food: Food; at(): Date; onLogged(): void }) {
  const [amount, setAmount] = useState(usual(food));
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
