import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Food, NewFood } from '../types';
import { barcodeProblem, isShopCode, normalizeBarcode } from '../lib/barcode';
import { nutritionWarning, scaleNutrition } from '../lib/calc';
import { addFood, getFoodByBarcode, logFoods, updateFood } from '../lib/db';
import { foodEmoji } from '../lib/emoji';
import { lookupBarcode } from '../lib/lookup';
import { Button, Field, FoodForm, formatWhole, parseNumber, PortionPicker, Sheet, toInput } from '../ui';
import { Sticker } from '../ui/Emoji';
import { Scanner } from './Scanner';
import './scan.css';

type Step =
  | { kind: 'scan' }
  | { kind: 'manual' }
  | { kind: 'looking'; code: string }
  | { kind: 'offline'; code: string }
  | { kind: 'form'; code: string; reason: 'missing' | 'incomplete' | 'offline'; initial: Partial<NewFood> }
  | { kind: 'portion'; food: Food; amount: number }
  | { kind: 'edit'; food: Food; amount: number }
  | { kind: 'review' };

/** `text` is what is in the box, so it can be empty or half-typed while editing. */
interface Item { key: number; food: Food; text: string }

const SAVE_FAILED = 'That did not save. Nothing you scanned is lost, so please try again.';
const FORM_TEXT = {
  missing: 'This product is not in the database yet. Copy the values from the label and it will be recognised next time.',
  incomplete: 'Some details are missing. Fill them in from the label.',
  offline: 'Copy the values from the label. The product will be recognised next time.',
};

const SHOP_CODE_TEXT = 'This barcode was printed by the shop, so it can’t be looked up. Copy the values from the label. If the price or weight is part of the code, the next pack will need entering again.';

const defaultAmount = (f: Food) => f.lastAmount ?? f.serving ?? 100;
const parseAmount = (text: string) => parseNumber(text) ?? 0;
const isAmount = (n: number) => Number.isFinite(n) && n > 0;
const kcalText = (n: number) => `${formatWhole(n)} kcal`;

/** A looked-up food is only stored once its portion is confirmed; until then its id is empty. */
const asDraft = (f: NewFood): Food => ({ ...f, id: '', updatedAt: 0 });

async function ensureSaved(food: Food): Promise<Food> {
  if (food.id) return food;
  const { id: _id, updatedAt: _updatedAt, lastAmount: _lastAmount, ...draft } = food;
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
    if (known) return go({ kind: 'portion', food: known, amount: defaultAmount(known) });
    const result = await lookupBarcode(code, ctrl.signal).catch(() => ({ status: 'offline' }) as const);
    if (ctrl.signal.aborted) return;
    if (result.status === 'found') {
      const food = asDraft(result.food);
      go({ kind: 'portion', food, amount: defaultAmount(food) });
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
      go({ kind: 'portion', food, amount: defaultAmount(food) });
    });
  }

  function saveEdit(current: Food, amount: number, form: NewFood) {
    return exclusive(async () => {
      const edited: Food = {
        ...form, barcode: current.barcode, source: 'label', id: current.id, updatedAt: current.updatedAt,
        ...(current.lastAmount !== undefined && { lastAmount: current.lastAmount }),
      };
      go({ kind: 'portion', food: edited.id ? await updateFood(edited) : edited, amount });
    });
  }

  function confirmPortion(food: Food, amount: number, next: 'log' | 'scan') {
    return save(async () => {
      const saved = await ensureSaved(food);
      if (next === 'log' && items.length === 0) {
        setStep({ kind: 'portion', food: saved, amount }); // a retry must not store the food twice
        await logFoods([{ food: saved, amount }], at?.());
        onDone(1);
        return;
      }
      const item: Item = { key: nextKey.current++, food: saved, text: toInput(amount) };
      setItems((list) => [...list, item]);
      if (next === 'scan') backToScan(saved.barcode);
      else go({ kind: 'review' });
    });
  }

  function logGroup() {
    return save(async () => {
      await logFoods(items.map((i) => ({ food: i.food, amount: parseAmount(i.text) })), at?.());
      onDone(items.length);
    });
  }

  function remove(key: number) {
    const rest = items.filter((i) => i.key !== key);
    setItems(rest);
    if (rest.length === 0) backToScan();
  }

  const unlogged = items.length > 0 || step.kind === 'portion' || step.kind === 'edit' || step.kind === 'form';
  function close() {
    if (saving.current) return;
    if (unlogged) setAsking(true);
    else onCancel();
  }

  const groupValid = items.every((i) => isAmount(parseAmount(i.text)));
  const groupKcal = items.reduce((sum, i) => {
    const amount = parseAmount(i.text);
    return isAmount(amount) ? sum + scaleNutrition(i.food.per100, amount).kcal : sum;
  }, 0);
  const count = items.length === 1 ? '1 item' : `${items.length} items`;

  const errorLine = error && <p className="scan-error" role="alert">{error}</p>;

  /** Every step is a block of colour with the title, then white. `plain` keeps the top white, for steps that bring their own block. */
  const screen = (title: string, top: ReactNode, rest: ReactNode, plain = false) => (
    <div className={plain ? 'scan-inner scan-plain' : 'scan-inner'}>
      <div className="scan-block">
        <div className="scan-column">
          <div className="scan-top">
            <h2 ref={heading} tabIndex={-1} className="scan-title">{title}</h2>
            <Button variant="quiet" className="scan-close" disabled={busy} onClick={close}>Close</Button>
          </div>
          {top}
        </div>
      </div>
      <div className="scan-rest">
        <div className="scan-column">{rest}</div>
      </div>
    </div>
  );

  function body(): ReactNode {
    switch (step.kind) {
      case 'scan':
        return screen(
          items.length ? 'Scan the next item' : 'Scan a barcode',
          !asking && <Scanner ignore={ignore} onCode={find} />,
          <div className="scan-actions">
            {items.length > 0 && (
              <Button variant="primary" onClick={() => go({ kind: 'review' })}>Review {count}, {kcalText(groupKcal)}</Button>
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
              <svg viewBox="0 0 24 24" width="56" height="56" aria-hidden="true" className="icon"><path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M8 8.5v7M12 8.5v7M16 8.5v7" /></svg>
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
              onSubmit={(f) => saveEdit(step.food, step.amount, f)}
            />
            <div className="scan-actions">
              <Button variant="quiet" disabled={busy} onClick={() => go({ ...step, kind: 'portion' })}>Back to portion</Button>
            </div>
          </>,
        );
      case 'portion': {
        const { food, amount } = step;
        const warning = nutritionWarning(food.per100);
        const blocked = busy || !isAmount(amount);
        return screen(
          food.name,
          food.brand && <p className="scan-brand">{food.brand}</p>,
          <>
            <PortionPicker food={food} amount={amount} onChange={(n) => setStep({ ...step, amount: n })} />
            {warning && <p className="scan-note">{warning}</p>}
            {errorLine}
            <div className="scan-actions">
              <Button variant="primary" disabled={blocked} onClick={() => confirmPortion(food, amount, 'log')}>
                {items.length ? `Review and log ${items.length + 1} items` : 'Log it'}
              </Button>
              <Button variant="soft" disabled={blocked} onClick={() => confirmPortion(food, amount, 'scan')}>Scan another</Button>
              <div className="scan-minor">
                <Button variant="quiet" disabled={busy} onClick={() => go({ ...step, kind: 'edit' })}>Edit details</Button>
                <Button variant="quiet" disabled={busy} onClick={() => backToScan(food.barcode)}>Skip this item</Button>
              </div>
            </div>
            {food.source === 'openfoodfacts' && <p className="scan-muted">Product data from Open Food Facts</p>}
          </>,
          true,
        );
      }
      case 'review':
        return screen(
          `Review ${count}`,
          <p className="scan-total"><span>Total</span><span><strong>{formatWhole(groupKcal)}</strong> kcal</span></p>,
          <>
            <ul className="scan-list">
              {items.map((item) => {
                const amount = parseAmount(item.text);
                const ok = isAmount(amount);
                return (
                  <li key={item.key} className="scan-item">
                    <Sticker emoji={foodEmoji(item.food.name)} size="sm" />
                    <div className="scan-item-head">
                      <span>{item.food.name}</span>
                      <span className="scan-kcal">{ok ? kcalText(scaleNutrition(item.food.per100, amount).kcal) : '–'}</span>
                    </div>
                    <div className="scan-item-edit">
                      <Field
                        label="Amount"
                        aria-label={`Amount of ${item.food.name}`}
                        suffix={item.food.unit}
                        inputMode="decimal"
                        autoComplete="off"
                        value={item.text}
                        error={ok ? undefined : 'Enter an amount above 0'}
                        onChange={(e) => {
                          const text = e.currentTarget.value;
                          setItems((list) => list.map((i) => (i.key === item.key ? { ...i, text } : i)));
                        }}
                      />
                      <Button variant="quiet" disabled={busy} aria-label={`Remove ${item.food.name}`} onClick={() => remove(item.key)}>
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
    <div className={step.kind === 'portion' ? 'scan-screen scan-screen-plain' : 'scan-screen'} role="dialog" aria-modal="true" aria-label="Scan food">
      {body()}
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
