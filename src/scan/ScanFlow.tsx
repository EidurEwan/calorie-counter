import { useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import type { Food, NewFood, Piece, Pieces } from '../types';
import { barcodeProblem, isShopCode, normalizeBarcode } from '../lib/barcode';
import { nutritionWarning, scaleNutrition } from '../lib/calc';
import { addFood, getFoodByBarcode, logFoods, updateFood } from '../lib/db';
import { foodEmoji } from '../lib/emoji';
import { lookupBarcode } from '../lib/lookup';
import { pieceName, openingPortion } from '../lib/pieces';
import { Button, Field, FoodForm, formatWhole, parseNumber, PortionPicker, RoundButton, Sheet, toInput } from '../ui';
import { DayBudget } from '../ui/DayBudget';
import { Sticker } from '../ui/Emoji';
import { Goo, Wave } from '../ui/Goo';
import { circle } from '../ui/metaballs';
import { reducedMotion, step as order, useCount } from '../ui/motion';
import { ScanIcon, Scanner } from './Scanner';
import './scan.css';

type Step =
  | { kind: 'scan' }
  | { kind: 'manual' }
  | { kind: 'looking'; code: string }
  | { kind: 'offline'; code: string }
  | { kind: 'form'; code: string; reason: 'missing' | 'incomplete' | 'offline'; initial: Partial<NewFood> }
  /** `caught` when a code has just led here, which the frame marks confirm. */
  | { kind: 'portion'; food: Food; amount: number; pieces?: Pieces; caught?: boolean }
  | { kind: 'edit'; food: Food; amount: number; pieces?: Pieces }
  | { kind: 'review' };

/** `text` is what is in the box, so it can be empty or half-typed while editing. It is a count when there is a `piece`. */
interface Item { key: number; food: Food; text: string; piece?: Piece }

const SAVE_FAILED = 'That did not save. Nothing you scanned is lost, so please try again.';
const FORM_TEXT = {
  missing: 'This product is not in the database yet. Copy the values from the label and it will be recognised next time.',
  incomplete: 'Some details are missing. Fill them in from the label.',
  offline: 'Copy the values from the label. The product will be recognised next time.',
};

const SHOP_CODE_TEXT = 'This barcode was printed by the shop, so it can’t be looked up. Copy the values from the label. If the price or weight is part of the code, the next pack will need entering again.';

const parseAmount = (text: string) => parseNumber(text) ?? 0;
const itemPortion = ({ text, piece }: Item) => {
  const n = parseAmount(text);
  return piece ? { amount: n * piece.amount, pieces: { count: n, name: piece.name } } : { amount: n };
};
const isAmount = (n: number) => Number.isFinite(n) && n > 0;
const kcalText = (n: number) => `${formatWhole(n)} kcal`;

/** A looked-up food is only stored once its portion is confirmed; until then its id is empty. */
const asDraft = (f: NewFood): Food => ({ ...f, id: '', updatedAt: 0 });

async function ensureSaved(food: Food): Promise<Food> {
  if (food.id) return food;
  const { id: _id, updatedAt: _updatedAt, lastAmount: _lastAmount, lastPieces: _lastPieces, ...draft } = food;
  return addFood(draft);
}

interface ScanFlowProps {
  onDone(logged: number): void; onCancel(): void;
  /** When the food was eaten. Defaults to now. */
  at?(): Date;
}

export function ScanFlow({ onDone, onCancel, at }: ScanFlowProps) {
  const [step, setStep] = useState<Step>({ kind: 'scan' });
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  /** The product just handled, so the scanner does not pick it straight up again. */
  const [ignore, setIgnore] = useState<string>();
  const lookup = useRef<AbortController | undefined>(undefined);
  const saving = useRef(false);
  const nextKey = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  /** The group total last shown, so the next one counts on from it. */
  const shownTotal = useRef(0);

  useEffect(() => () => lookup.current?.abort(), []);
  useEffect(() => { heading.current?.focus(); }, [step.kind]);

  function go(next: Step) {
    lookup.current?.abort();
    setError(undefined);
    setStep(next);
  }

  function backToScan(code?: string) {
    setIgnore(code);
    go({ kind: 'scan' });
  }

  async function find(code: string) {
    go({ kind: 'looking', code });
    const ctrl = new AbortController();
    lookup.current = ctrl;
    // A device database that cannot be read should not stop an online lookup.
    const known = await getFoodByBarcode(code).catch(() => undefined);
    if (ctrl.signal.aborted) return;
    if (known) return go({ kind: 'portion', food: known, ...openingPortion(known), caught: true });
    const result = await lookupBarcode(code, ctrl.signal).catch(() => ({ status: 'offline' }) as const);
    if (ctrl.signal.aborted) return;
    if (result.status === 'found') {
      const food = asDraft(result.food);
      go({ kind: 'portion', food, ...openingPortion(food), caught: true });
    } else if (result.status === 'offline') {
      go({ kind: 'offline', code });
    } else {
      go({ kind: 'form', code, reason: result.status, initial: result.status === 'incomplete' ? result.partial : {} });
    }
  }

  /** Runs one save at a time and lets a failure through. */
  async function exclusive(work: () => Promise<void>) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  /** On failure the current step stays as it is, with a message, so the same button retries. */
  const save = (work: () => Promise<void>) => exclusive(work).catch(() => setError(SAVE_FAILED));

  // FoodForm shows its own message when these fail, and keeps what was typed.
  function saveForm(code: string, form: NewFood) {
    return exclusive(async () => {
      const food = await addFood({ ...form, barcode: code, source: 'label' });
      go({ kind: 'portion', food, ...openingPortion(food) });
    });
  }

  function saveEdit({ food: current, amount, pieces }: Extract<Step, { kind: 'edit' }>, form: NewFood) {
    return exclusive(async () => {
      const sameUnit = form.unit === current.unit;
      const edited: Food = {
        ...form, barcode: current.barcode, source: 'label', id: current.id, updatedAt: current.updatedAt,
        ...(current.lastAmount !== undefined && { lastAmount: current.lastAmount }),
        ...(sameUnit && current.lastPieces && { lastPieces: current.lastPieces }),
      };
      go({ kind: 'portion', food: edited.id ? await updateFood(edited) : edited, amount, ...(sameUnit && { pieces }) });
    });
  }

  function confirmPortion({ food, amount, pieces }: Extract<Step, { kind: 'portion' }>, next: 'log' | 'scan') {
    return save(async () => {
      const saved = await ensureSaved(food);
      if (next === 'log' && items.length === 0) {
        setStep({ kind: 'portion', food: saved, amount, pieces }); // a retry must not store the food twice
        await logFoods([{ food: saved, amount, pieces }], at?.());
        onDone(1);
        return;
      }
      const item: Item = { key: nextKey.current++, food: saved, text: toInput(pieces ? pieces.count : amount), ...(pieces && { piece: { name: pieces.name, amount: amount / pieces.count } }) };
      setItems((list) => [...list, item]);
      if (next === 'scan') backToScan(saved.barcode);
      else go({ kind: 'review' });
    });
  }

  function logGroup() {
    return save(async () => {
      await logFoods(items.map((i) => ({ food: i.food, ...itemPortion(i) })), at?.());
      onDone(items.length);
    });
  }

  function remove(key: number) {
    const rest = items.filter((i) => i.key !== key);
    setItems(rest);
    if (rest.length === 0) {
      shownTotal.current = 0;
      backToScan();
    }
  }

  const unlogged = items.length > 0 || step.kind === 'portion' || step.kind === 'edit' || step.kind === 'form';
  function close() {
    if (saving.current) return;
    if (unlogged) setAsking(true);
    else onCancel();
  }

  const groupValid = items.every((i) => isAmount(parseAmount(i.text)));
  const groupKcal = items.reduce((sum, i) => {
    const { amount } = itemPortion(i);
    return isAmount(amount) ? sum + scaleNutrition(i.food.per100, amount).kcal : sum;
  }, 0);
  /** An amount chosen now comes on top of what is waiting to be logged. */
  const day = useContext(DayBudget);
  const budget = useMemo(() => day && { ...day, before: day.before + groupKcal }, [day?.before, day?.room, day?.past, groupKcal]);
  const count = items.length === 1 ? '1 item' : `${items.length} items`;

  const errorLine = error && <p className="scan-error" role="alert">{error}</p>;

  /** Every step is a block of colour with the title, then white. `named` is for the name of a food, with `top` right under it. The columns are keyed, so each step's content arrives while the colour stays put. */
  const screen = (title: string, top: ReactNode, rest: ReactNode, named = false) => (
    <div className={named ? 'scan-inner scan-named' : 'scan-inner'}>
      <div className="scan-block">
        <Wave color="var(--main)" />
        <div key={step.kind} className="scan-column">
          <div className="scan-top">
            <div className="scan-name">
              <h2 ref={heading} tabIndex={-1} className="scan-title">{title}</h2>
              {named && top}
            </div>
            <RoundButton icon="close" className="scan-close" disabled={busy} onClick={close} />
          </div>
          {!named && top}
        </div>
      </div>
      <div className="scan-rest">
        <div key={step.kind} className="scan-column">{rest}</div>
      </div>
    </div>
  );

  function body(): ReactNode {
    switch (step.kind) {
      case 'scan':
        return screen(
          items.length ? 'Scan the next item' : 'Scan a barcode',
          !asking && <Scanner ignore={ignore} onCode={find} waiting={items.length > 0} />,
          <div className="scan-actions">
            {items.length > 0 && (
              <Button variant="primary" aria-label={`Review ${count}, ${kcalText(groupKcal)}`} onClick={() => go({ kind: 'review' })}>
                Review {count}, <RunningTotal kcal={groupKcal} shown={shownTotal} /> kcal
              </Button>
            )}
            <Button variant="soft" onClick={() => go({ kind: 'manual' })}>Enter the number</Button>
          </div>,
        );
      case 'manual':
        return screen('Enter the number', null, <ManualEntry onCode={find} onBack={() => backToScan()} />);
      case 'looking':
        return screen(
          'Looking it up',
          <div className="scan-moment">
            <span className="scan-disc">
              <Orbit />
              <ScanIcon size={56} />
            </span>
            <p role="status">Finding {step.code}…</p>
          </div>,
          <div className="scan-actions">
            <Button variant="soft" onClick={() => backToScan(step.code)}>Cancel</Button>
          </div>,
        );
      case 'offline':
        return screen(
          'Could not reach the food database',
          <div className="scan-moment">
            <Sticker emoji="📡" size="xl" />
            <p>You may be offline. Try again, or copy the values from the label.</p>
          </div>,
          <div className="scan-actions">
            <Button variant="primary" onClick={() => find(step.code)}>Try again</Button>
            <Button variant="soft" onClick={() => go({ kind: 'form', code: step.code, reason: 'offline', initial: {} })}>
              Enter the label
            </Button>
            <Button variant="quiet" onClick={() => backToScan(step.code)}>Back to scanning</Button>
          </div>,
        );
      case 'form':
        return screen(
          step.reason === 'incomplete' ? 'Complete the details' : 'Add this product',
          <div className="scan-why">
            <Sticker emoji={isShopCode(step.code) ? '🏪' : '🏷️'} size="lg" />
            <div>
              <p>{isShopCode(step.code) ? SHOP_CODE_TEXT : FORM_TEXT[step.reason]}</p>
              <p className="scan-code">Barcode {step.code}</p>
            </div>
          </div>,
          <>
            <FoodForm
              key={step.code}
              initial={{ ...step.initial, barcode: step.code, source: 'label' }}
              submitLabel="Save and choose portion"
              onSubmit={(f) => saveForm(step.code, f)}
            />
            <div className="scan-actions">
              <Button variant="quiet" disabled={busy} onClick={() => backToScan(step.code)}>Skip this item</Button>
            </div>
          </>,
        );
      case 'edit':
        return screen(
          'Edit details',
          null,
          <>
            <FoodForm
              initial={step.food}
              submitLabel="Save details"
              onSubmit={(f) => saveEdit(step, f)}
            />
            <div className="scan-actions">
              <Button variant="quiet" disabled={busy} onClick={() => go({ ...step, kind: 'portion' })}>Back to portion</Button>
            </div>
          </>,
        );
      case 'portion': {
        const { food, amount, pieces } = step;
        const warning = nutritionWarning(food.per100);
        const blocked = busy || !isAmount(amount);
        return screen(
          food.name,
          food.brand && <p className="scan-brand">{food.brand}</p>,
          <>
            <div className={step.caught ? 'scan-caught' : undefined}>
              <PortionPicker food={food} amount={amount} pieces={pieces} onChange={(n, counted) => setStep({ ...step, amount: n, pieces: counted })} />
            </div>
            {warning && <p className="scan-note">{warning}</p>}
            <div className="scan-actions">
              <Button variant="soft" disabled={blocked} onClick={() => confirmPortion(step, 'scan')}>Scan another</Button>
              <div className="scan-minor">
                <Button variant="quiet" disabled={busy} onClick={() => go({ kind: 'edit', food, amount, pieces })}>Edit details</Button>
                <Button variant="quiet" disabled={busy} onClick={() => backToScan(food.barcode)}>Skip this item</Button>
              </div>
              {food.source === 'openfoodfacts' && <p className="scan-muted">Product data from Open Food Facts</p>}
            </div>
            <div className="dock">
              {errorLine}
              <Button variant="primary" disabled={blocked} onClick={() => confirmPortion(step, 'log')}>
                {items.length ? `Review and log ${items.length + 1} items` : 'Log it'}
              </Button>
            </div>
          </>,
          true,
        );
      }
      case 'review':
        return screen(
          `Review ${count}`,
          <p className="scan-total"><span>Total</span><span><strong><RunningTotal kcal={groupKcal} shown={shownTotal} /></strong> kcal</span></p>,
          <>
            <ul className="scan-list">
              {items.map((item, index) => {
                const { amount } = itemPortion(item);
                const ok = isAmount(amount);
                return (
                  <li key={item.key} className="scan-item" style={order(index)}>
                    <Sticker emoji={foodEmoji(item.food.name)} />
                    <div className="scan-item-head">
                      <span>{item.food.name}</span>
                      <span className="scan-kcal">{ok ? <>{formatWhole(scaleNutrition(item.food.per100, amount).kcal)} <span>kcal</span></> : '–'}</span>
                    </div>
                    <div className="scan-item-edit">
                      <Field
                        label="Amount"
                        aria-label={`Amount of ${item.food.name}`}
                        suffix={item.piece ? pieceName(item.piece.name, parseAmount(item.text)) : item.food.unit}
                        inputMode="decimal"
                        autoComplete="off"
                        value={item.text}
                        error={ok ? undefined : 'Enter an amount above 0'}
                        onChange={(e) => {
                          const text = e.currentTarget.value;
                          setItems((list) => list.map((i) => (i.key === item.key ? { ...i, text } : i)));
                        }}
                      />
                      <Button
                        variant="quiet" disabled={busy} aria-label={`Remove ${item.food.name}`}
                        onClick={(e) => { peel(e.currentTarget.closest('li')); remove(item.key); }}
                      >
                        Remove
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
            {errorLine}
            <div className="scan-actions">
              <Button variant="primary" disabled={busy || !groupValid} onClick={logGroup}>Log {count}</Button>
              <Button variant="soft" disabled={busy} onClick={() => backToScan(items.at(-1)?.food.barcode)}>Scan another</Button>
            </div>
          </>,
        );
    }
  }

  return (
    <div
      className="scan-screen" role="dialog" aria-modal="true" aria-label="Scan food"
      onScroll={(e) => { if (e.target === e.currentTarget) e.currentTarget.toggleAttribute('data-scrolled', e.currentTarget.scrollTop > 6); }}
    >
      <DayBudget value={budget}>{body()}</DayBudget>
      {asking && (
        <Sheet title="Close without logging?" onClose={() => setAsking(false)}>
          <p>What you scanned has not been logged yet.</p>
          <div className="scan-actions">
            <Button variant="primary" onClick={() => setAsking(false)}>Keep going</Button>
            <Button variant="soft" onClick={onCancel}>Close without logging</Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function RunningTotal({ kcal, shown }: { kcal: number; shown: RefObject<number> }) {
  const counted = useCount(kcal, shown.current);
  useEffect(() => { shown.current = kcal; }, [kcal, shown]);
  return <>{formatWhole(counted)}</>;
}

/**
 * Peels a copy of the row away while the real one is removed at once, and slides what follows up into the gap.
 * Call it just before the removal: everything is measured now and first drawn with the row already gone.
 */
function peel(row: HTMLElement | null) {
  const list = row?.parentElement;
  if (!row || !list || reducedMotion()) return;
  const copy = row.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  copy.classList.add('scan-peel');
  copy.style.top = `${row.offsetTop}px`;
  copy.style.height = `${row.offsetHeight}px`;
  // The first row has no line or space above it, which its position in the list decides.
  const { paddingTop, borderTopWidth } = getComputedStyle(row);
  copy.style.paddingTop = paddingTop;
  copy.style.borderTopWidth = borderTopWidth;
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  copy.addEventListener('animationend', (e) => { if (e.target === copy) copy.remove(); });

  const next = row.nextElementSibling;
  // Between the stickers, because the next row loses that space when it becomes the first.
  const top = (el: Element) => (el.querySelector('.sticker') ?? el).getBoundingClientRect().top;
  const gap = next ? top(next) - top(row) : row.offsetHeight;
  for (const start of [next, list.nextElementSibling]) {
    for (let el = start; el; el = el.nextElementSibling) {
      if (el.classList.contains('scan-peel')) continue;
      // Starts once the copy has mostly gone, so the two do not overlap.
      el.animate(
        [{ transform: `translateY(${gap}px)` }, { transform: 'none' }],
        { duration: 220, delay: 90, fill: 'backwards', easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' },
      );
    }
  }
  list.append(copy);
}

function ManualEntry({ onCode, onBack }: { onCode(code: string): void; onBack(): void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();

  function submit(e: FormEvent) {
    e.preventDefault();
    const code = normalizeBarcode(text);
    if (code) onCode(code);
    else setError(barcodeProblem(text));
  }

  return (
    <form className="scan-form" onSubmit={submit} noValidate>
      <Field
        label="Barcode number"
        hint="The 8, 12 or 13 digits printed under the bars"
        inputMode="numeric"
        autoComplete="off"
        value={text}
        error={error}
        onChange={(e) => { setText(e.currentTarget.value); setError(undefined); }}
      />
      <div className="scan-actions">
        <Button variant="primary" type="submit">Find product</Button>
        <Button type="button" variant="soft" onClick={onBack}>Use the camera</Button>
      </div>
    </form>
  );
}

/** While a barcode is looked up: two drops circle the disc, melting into it and pulling free. */
function Orbit() {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (reducedMotion()) return;
    let frame = requestAnimationFrame(function tick(now) {
      setTurn(now / 1000);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <Goo
      className="scan-orbit" fill="#fff" k={24} grid={3} deps={[turn]}
      shapes={(w, h) => [circle(w / 2, h / 2, 46), ...[0, 1].map((i) => {
        const angle = turn * 2.6 + i * Math.PI, away = 48 + 14 * Math.sin(turn * 3.4 + i * 1.9);
        return circle(w / 2 + away * Math.cos(angle), h / 2 + away * Math.sin(angle), 11);
      })]}
    />
  );
}
