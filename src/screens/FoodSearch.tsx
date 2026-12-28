import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { Food } from '../types';
import { getFood, recentFoods } from '../lib/db';
import { filterSaved, loadFoods, searchFoods, type RefFood } from '../lib/foodSearch';
import { foodEmoji } from '../lib/emoji';
import { Button, Field, formatWhole } from '../ui';
import { Sticker } from '../ui/Emoji';
import { gooPath } from '../ui/goo';
import { reducedMotion } from '../ui/motion';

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
  // Coming back from a food, the results are simply there again.
  const [resumed] = useState(typed);

  return (
    <div className="stack food-search">
      <Field
        label="Food" type="search" enterKeyHint="search" autoFocus autoCapitalize="none" autoCorrect="off" spellCheck={false}
        placeholder="Such as banana or chicken breast" value={query} onChange={(e) => onQuery(e.target.value)}
      />
      {index === 'loading' && (
        <>
          <p className="hint" role="status">Loading the food list</p>
          <ListLoading />
        </>
      )}
      {index === 'failed' && (
        <div role="alert" className="food-state">
          <Sticker emoji="📡" tone="yellow" size="xl" />
          <p>The food list couldn’t be loaded. Check your connection. Foods you have used before still show here.</p>
          <Button onClick={load}>Try again</Button>
        </div>
      )}
      {!typed && index !== 'loading' && (
        <div className="food-state">
          {index !== 'failed' && <Sticker emoji="🛒" tone="lime" size="xl" />}
          <p>Best for everyday foods. For packaged products, scanning the barcode is more exact.</p>
        </div>
      )}
      {/* Stays mounted for as long as something is typed, so its fade plays only after an empty box. */}
      {typed && (
        <div className={resumed ? 'stack' : 'stack food-results'}>
          {mine.length > 0 && <Results title="Foods you’ve used" foods={mine} onPick={pick} />}
          {found.length > 0 && <Results title="Everyday foods" foods={found} onPick={pick} />}
          {Array.isArray(index) && mine.length + found.length === 0 && (
            <div className="food-state">
              <Sticker emoji="🍽️" tone="lilac" size="xl" />
              <p role="status"><strong>No match.</strong> Try fewer words, or go back and choose New food.</p>
            </div>
          )}
          {found.length > 0 && <p className="hint">Everyday foods come from USDA FoodData Central.</p>}
        </div>
      )}
    </div>
  );
}

function Results({ title, foods, onPick }: { title: string; foods: Food[]; onPick(food: Food): void }) {
  return (
    <section className="recent">
      <h3>{title}</h3>
      <ul>
        {foods.map((food) => (
          <li key={food.id}><FoodRow food={food} onPick={() => onPick(food)} /></li>
        ))}
      </ul>
    </section>
  );
}

/** Leading words that only name a category, so the food itself comes after the comma. */
const CATEGORY = /^(fish|crustaceans|mollusks|spices|seeds|nuts|beverages|alcoholic beverages?|salad dressing|babyfood|candies|snacks|cereals|cereals ready-to-eat|fast foods|restaurant|game meat|oil|sweeteners|leavening agents),/i;

/** USDA names run from general to specific, so the part that names the food stands out. */
export function FoodRow({ food, onPick }: { food: Food; onPick(): void }) {
  const first = food.source === 'usda' ? food.name.indexOf(',') : -1;
  const comma = CATEGORY.test(food.name) ? food.name.indexOf(',', first + 1) : first;
  const lead = comma > 0 ? food.name.slice(0, comma) : food.name;
  return (
    <button type="button" className="recent-food" onClick={onPick}>
      <Sticker emoji={foodEmoji(food.name)} />
      <span className="food-title">
        {lead}
        {comma > 0 && <span className="food-rest">{food.name.slice(comma)}</span>}
        {food.brand && <span className="food-brand">{food.brand}</span>}
      </span>
      <span className="food-kcal"><strong>{formatWhole(food.per100.kcal)}</strong> kcal <span className="food-per">per 100 {food.unit}</span></span>
    </button>
  );
}

/** Stands where a list of foods is about to appear. */
export function ListLoading() {
  const path = useRef<SVGPathElement>(null);
  useEffect(() => {
    if (reducedMotion()) return;
    let frame = requestAnimationFrame(function draw(now) {
      const apart = 8 - 5 * Math.cos(now / 380);
      path.current?.setAttribute('d', gooPath([{ x: 22 - apart, y: 22, r: 8 }, { x: 22 + apart, y: 22, r: 6.5 }], undefined, 9));
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="food-loading" aria-hidden="true">
      <span /><span /><span />
      <svg className="food-balls" width="44" height="44"><path ref={path} /></svg>
    </div>
  );
}
