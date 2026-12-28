import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Food, Nutrition } from '../types';
import { localDate } from '../lib/calc';
import { addEntry, addFood, logFood, recentFoods } from '../lib/db';
import { Button, FoodForm, PortionPicker, Sheet, formatAmount, useSave } from '../ui';
import { Sticker } from '../ui/Emoji';
import { mix, part, run, smooth } from '../ui/goo';
import { step } from '../ui/motion';
import { CaloriesForm } from './CaloriesForm';
import { FoodRow, FoodSearch, ListLoading } from './FoodSearch';

type Step = 'menu' | 'search' | 'quick' | 'custom' | 'exercise';
/** `returned` marks the menu reached with Back, where the entrance does not play again. */
type View = { name: Step; returned?: boolean } | { name: 'portion'; food: Food; from: Step };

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
        else { setView({ name: 'menu', returned: true }); load(); }
      }}
    >
      {view.name === 'menu' && (
        <div className={view.returned ? 'stack' : 'stack add-entering'}>
          <div className="add-bento">
            {!view.returned && <Pour />}
            <Button variant="primary" className="add-block add-block-scan" style={step(0)} onClick={onScan}>
              <svg viewBox="0 0 24 24" width="64" height="64" aria-hidden="true" className="icon">
                <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M8 8.5v7M12 8.5v7M16 8.5v7" />
              </svg>
              Scan a barcode
            </Button>
            <Button className="add-block add-block-search" style={step(1)} onClick={() => setView({ name: 'search' })}>
              <svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true" className="icon"><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /></svg>
              Search foods
            </Button>
            <Button className="add-block add-block-quick" style={step(2)} onClick={() => setView({ name: 'quick' })}>
              <Sticker emoji="🔥" />
              Quick add
            </Button>
            <Button className="add-block add-block-new" style={step(3)} onClick={() => setView({ name: 'custom' })}>
              <Sticker emoji="🍽️" />
              New food
            </Button>
            <Button className="add-block add-block-exercise" style={step(4)} onClick={() => setView({ name: 'exercise' })}>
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
                {foods.map((food, i) => (
                  <li key={food.id} style={step(i)}><FoodRow food={food} onPick={() => setView({ name: 'portion', food, from: 'menu' })} /></li>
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

/** How far above its place each block starts, in the order of the menu, and when it sets off. */
const POURED = [{ up: 0, at: 0 }, { up: 22, at: 0.08 }, { up: 22, at: 0.14 }, { up: 38, at: 0.2 }, { up: 38, at: 0.26 }];
/** Liquid between two blocks. It has the colour of the first, and lets go of the second. */
const NECKS = [
  { from: 0, to: 1, color: 'var(--accent)', wide: 46, snap: 0.72 },
  { from: 0, to: 2, color: 'var(--accent)', wide: 40, snap: 0.78 },
  { from: 2, to: 1, color: 'var(--lime)', wide: 17, snap: 0.7, sideways: true },
  { from: 2, to: 3, color: 'var(--lime)', wide: 40, snap: 0.84 },
  { from: 3, to: 4, color: 'var(--yellow)', wide: 40, snap: 0.9 },
  { from: 4, to: 1, color: 'var(--sky)', wide: 46, snap: 0.86 },
];

/**
 * The menu arrives as if poured: the blocks run down out of the first one, and the liquid between them thins,
 * lets go and draws back. Drawn behind the blocks, which can be tapped all along.
 */
function Pour() {
  const ref = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const svg = ref.current;
    const blocks = [...(svg?.parentElement?.querySelectorAll<HTMLElement>('.add-block') ?? [])];
    if (!svg || blocks.length !== POURED.length) return;
    // Where the blocks end up, measured once on the first frame: the sheet around them is not open yet.
    // Unlike a rectangle on screen, this leaves out the sheet sliding in.
    let boxes: { x: number; y: number; w: number; h: number }[] | undefined;
    const settle = () => { for (const b of blocks) b.style.transform = ''; svg.replaceChildren(); };
    const paths = NECKS.map(({ color }) => {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.style.fill = color;
      return path;
    });
    svg.replaceChildren(...paths);
    const stop = run(480, (t) => {
      if (!boxes && blocks[0]!.offsetWidth) {
        boxes = blocks.map((b) => ({ x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight }));
      }
      const down = POURED.map(({ up, at }) => {
        const p = part(t, at, at + 0.5);
        // Runs a little too far, which stretches the liquid, and comes back.
        return -up * (1 - smooth(p)) + (up ? 5 * Math.sin(Math.PI * part(t, at + 0.3, 1)) : 0);
      });
      blocks.forEach((b, i) => { b.style.transform = `translateY(${down[i]}px)`; });
      NECKS.forEach(({ from, to, wide, snap, sideways }, i) => {
        if (!boxes) return;
        const a = boxes[from]!, b = boxes[to]!, ya = a.y + down[from]!, yb = b.y + down[to]!;
        const d = sideways
          ? bridge(a.x, b.x + b.w, ya + a.h / 2, wide, t, snap, true)
          : ya < yb
            ? bridge(ya + a.h, yb, Math.max(a.x, b.x) + Math.min(a.w, b.w) / 2, wide, t, snap)
            : bridge(ya, yb + b.h, b.x + b.w / 2, wide, t, snap);
        paths[i]!.setAttribute('d', d);
      });
    }, settle);
    return () => { stop(); settle(); };
  }, []);
  return <svg ref={ref} className="add-pour" aria-hidden="true" />;
}

/** Liquid from the straight edge at `start` to the one at `end`, centred on `middle`. Both ends reach under the blocks. */
function bridge(start: number, end: number, middle: number, wide: number, t: number, snap: number, sideways = false): string {
  const gap = Math.abs(end - start), way = Math.sign(end - start);
  if (gap < 0.5) return '';
  const p = (along: number, across: number) => {
    const u = Math.round((start + way * along) * 100) / 100, v = Math.round((middle + across) * 100) / 100;
    return sideways ? `${u} ${v}` : `${v} ${u}`;
  };
  if (t < snap) {
    const hold = 1 - part(t, 0.2, snap) ** 1.6;
    const waist = wide * 0.85 * hold, foot = Math.min(wide, waist + 9 * Math.min(1, hold * 3));
    const root = mix(wide * 0.45, wide, hold), low = gap * 0.6;
    return `M${p(-3, -root)}L${p(0, -root)}C${p(low * 0.6, -mix(root, waist, 0.75))} ${p(low * 0.6, -waist)} ${p(low, -waist)}`
      + `C${p(gap * 0.85, -waist)} ${p(gap, -mix(waist, foot, 0.5))} ${p(gap, -foot)}L${p(gap + 3, -foot)}L${p(gap + 3, foot)}L${p(gap, foot)}`
      + `C${p(gap, mix(waist, foot, 0.5))} ${p(gap * 0.85, waist)} ${p(low, waist)}C${p(low * 0.6, waist)} ${p(low * 0.6, mix(root, waist, 0.75))} ${p(0, root)}L${p(-3, root)}Z`;
  }
  const back = 1 - smooth(part(t, snap, Math.min(1, snap + 0.16)));
  if (back <= 0) return '';
  const root = wide * 0.45, tip = gap * 0.85 * back;
  return `M${p(-3, -root)}L${p(0, -root)}C${p(0, -root * 0.4)} ${p(tip, -root * 0.35)} ${p(tip, 0)}C${p(tip, root * 0.35)} ${p(0, root * 0.4)} ${p(0, root)}L${p(-3, root)}Z`;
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
