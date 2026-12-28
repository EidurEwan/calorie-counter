import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { Food } from '../types';
import { getFood, recentFoods } from '../lib/db';
import { filterSaved, loadFoods, searchFoods, type RefFood } from '../lib/foodSearch';
import { Button, Field, formatWhole } from '../ui';

interface Props { query: string; onQuery(q: string): void; onPick(food: Food): void }

/** Searches foods already saved on the phone and the built-in USDA list. Nothing typed is sent anywhere. */
export function FoodSearch({ query, onQuery, onPick }: Props) {
  const [index, setIndex] = useState<RefFood[] | 'loading' | 'failed'>('loading');
  const [saved, setSaved] = useState<Food[]>([]);
  const asked = useDeferredValue(query);

  const load = useCallback(() => {
    setIndex('loading');
    loadFoods().then(setIndex, (e: unknown) => {
      console.error(e);
      setIndex('failed');
    });
  }, []);
  useEffect(load, [load]);
  useEffect(() => { recentFoods(2000).then(setSaved, (e: unknown) => console.error(e)); }, []);

  const mine = useMemo(() => filterSaved(saved, asked).slice(0, 8), [saved, asked]);
  const found = useMemo(() => {
    if (!Array.isArray(index)) return [];
    const shown = new Set(mine.map((f) => f.id));
    return searchFoods(index, asked).filter((f) => !shown.has(f.id));
  }, [index, asked, mine]);

  // The stored copy remembers the amount used last time.
  const pick = async (food: Food) => onPick((await getFood(food.id).catch(() => undefined)) ?? food);
  const typed = asked.trim().length > 0;

  return (
    <div className="stack">
      <Field
        label="Food" type="search" enterKeyHint="search" autoFocus autoCapitalize="none" autoCorrect="off" spellCheck={false}
        placeholder="Such as banana or chicken breast" value={query} onChange={(e) => onQuery(e.target.value)}
      />
      {index === 'loading' && <p className="hint" role="status">Loading the food list</p>}
      {index === 'failed' && (
        <div role="alert" className="notice">
          <p>The food list couldn’t be loaded. Check your connection. Foods you have used before still show here.</p>
          <Button variant="quiet" onClick={load}>Try again</Button>
        </div>
      )}
      {!typed && index !== 'loading' && <p className="hint">Best for everyday foods. For packaged products, scanning the barcode is more exact.</p>}
      {mine.length > 0 && <Results title="Foods you’ve used" foods={mine} onPick={pick} />}
      {found.length > 0 && <Results title="Everyday foods" foods={found} onPick={pick} />}
      {typed && Array.isArray(index) && mine.length + found.length === 0 && (
        <p role="status">No match. Try fewer words, or go back and choose New food.</p>
      )}
      {found.length > 0 && <p className="hint">Everyday foods come from USDA FoodData Central.</p>}
    </div>
  );
}

function Results({ title, foods, onPick }: { title: string; foods: Food[]; onPick(food: Food): void }) {
  return (
    <section className="recent">
      <h3>{title}</h3>
      <ul>
        {foods.map((food) => (
          <li key={food.id}>
            <button type="button" className="recent-food" onClick={() => onPick(food)}>
              <span>{food.name}{food.brand && <span className="entry-detail">{food.brand}</span>}</span>
              <span className="hint">{formatWhole(food.per100.kcal)} kcal per 100 {food.unit}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
