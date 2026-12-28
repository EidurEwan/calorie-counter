import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import type { Food, NewFood } from '../types';
import { barcodeProblem, isShopCode, normalizeBarcode } from '../lib/barcode';
import { nutritionWarning, scaleNutrition } from '../lib/calc';
import { addFood, getFoodByBarcode, logFoods, updateFood } from '../lib/db';
import { foodEmoji } from '../lib/emoji';
import { lookupBarcode } from '../lib/lookup';
import { Button, Field, FoodForm, formatWhole, parseNumber, PortionPicker, Sheet, toInput } from '../ui';
import { Sticker } from '../ui/Emoji';
import { ballOf, flow, gooPath, mix, part, run, smooth, type Ball } from '../ui/goo';
import { reducedMotion, step as order, useCount } from '../ui/motion';
import { ScanIcon, Scanner } from './Scanner';
import './scan.css';

type Step =
  | { kind: 'scan' }
  | { kind: 'manual' }
  | { kind: 'looking'; code: string }
  | { kind: 'offline'; code: string }
  | { kind: 'form'; code: string; reason: 'missing' | 'incomplete' | 'offline'; initial: Partial<NewFood> }
  /** `caught` when a code has just led here, so the drop from the look-up becomes the food's sticker. */
  | { kind: 'portion'; food: Food; amount: number; caught?: boolean }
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
  /** The group total last shown, so the next one counts on from it. */
  const shownTotal = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  /** The corners of the frame that caught a code, on the screen. */
  const corners = useRef<Ball[] | undefined>(undefined);
  /** The look-up's liquid as last drawn, around its middle, so the sticker can grow out of it. */
  const liquid = useRef<Ball[]>([]);
  /** Where a food just added to the group was, until its drop sets off. */
  const added = useRef<Ball | undefined>(undefined);
  const stopDrop = useRef<(() => void) | undefined>(undefined);

  useEffect(() => () => lookup.current?.abort(), []);
  useEffect(() => { heading.current?.focus(); }, [step.kind]);
  useLayoutEffect(() => {
    const from = added.current;
    added.current = undefined;
    if (from && root.current) stopDrop.current = pourInto(root.current, from);
    return () => { stopDrop.current?.(); stopDrop.current = undefined; };
  }, [step.kind]);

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
    const guide = root.current?.querySelector('.scan-guide')?.getBoundingClientRect();
    corners.current = guide && [[guide.left, guide.top], [guide.right, guide.top], [guide.right, guide.bottom], [guide.left, guide.bottom]]
      .map(([x, y]) => ({ x: x!, y: y!, r: 13 }));
    go({ kind: 'looking', code });
    const ctrl = new AbortController();
    lookup.current = ctrl;
    // A device database that cannot be read should not stop an online lookup.
    const known = await getFoodByBarcode(code).catch(() => undefined);
    if (ctrl.signal.aborted) return;
    if (known) return go({ kind: 'portion', food: known, amount: defaultAmount(known), caught: true });
    const result = await lookupBarcode(code, ctrl.signal).catch(() => ({ status: 'offline' }) as const);
    if (ctrl.signal.aborted) return;
    if (result.status === 'found') {
      const food = asDraft(result.food);
      go({ kind: 'portion', food, amount: defaultAmount(food), caught: true });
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
      const sticker = root.current?.querySelector('.nutrition-lead .sticker');
      added.current = sticker ? ballOf(sticker, 22) : undefined;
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
    const amount = parseAmount(i.text);
    return isAmount(amount) ? sum + scaleNutrition(i.food.per100, amount).kcal : sum;
  }, 0);
  const count = items.length === 1 ? '1 item' : `${items.length} items`;

  const errorLine = error && <p className="scan-error" role="alert">{error}</p>;

  /** Every step is a block of colour with the title, then white. `plain` keeps the top white, for steps that bring their own block. The columns are keyed, so each step's content arrives while the colour stays put. */
  const screen = (title: string, top: ReactNode, rest: ReactNode, plain = false) => (
    <div className={plain ? 'scan-inner scan-plain' : 'scan-inner'}>
      <div className="scan-block">
        <div key={step.kind} className="scan-column">
          <div className="scan-top">
            <h2 ref={heading} tabIndex={-1} className="scan-title">{title}</h2>
            <Button variant="quiet" className="scan-close" disabled={busy} onClick={close}>Close</Button>
          </div>
          {top}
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
          !asking && <Scanner ignore={ignore} onCode={find} onScanning={() => stopDrop.current?.()} />,
          <div className={items.length > 0 ? 'scan-actions scan-running' : 'scan-actions'}>
            {items.length > 0 && (
              <Button variant="primary" className="scan-swallow" aria-label={`Review ${count}, ${kcalText(groupKcal)}`} onClick={() => go({ kind: 'review' })}>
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
            <Looking key={step.code} from={corners.current} liquid={liquid} />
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
            <div className={step.caught ? 'scan-caught' : undefined}>
              <PortionPicker food={food} amount={amount} onChange={(n) => setStep({ ...step, amount: n })} />
              {step.caught && <Swell liquid={liquid} />}
            </div>
            {warning && <p className="scan-note">{warning}</p>}
            {errorLine}
            <div className="scan-actions">
              <Button variant="primary" disabled={blocked} onClick={() => confirmPortion(food, amount, 'log')}>
                {items.length ? `Review and log ${items.length + 1} items` : 'Log it'}
              </Button>
              <Button variant="soft" disabled={blocked} onClick={() => confirmPortion(food, amount, 'scan')}>Scan another</Button>
              <div className="scan-minor">
                <Button variant="quiet" disabled={busy} onClick={() => go({ kind: 'edit', food, amount })}>Edit details</Button>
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
          <p className="scan-total"><span>Total</span><span className="scan-swallow"><strong><RunningTotal kcal={groupKcal} shown={shownTotal} /></strong> kcal</span></p>,
          <>
            <ul className="scan-list">
              {items.map((item, index) => {
                const amount = parseAmount(item.text);
                const ok = isAmount(amount);
                return (
                  <li key={item.key} className="scan-item" style={order(index)}>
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
                      <Button
                        variant="quiet" disabled={busy} aria-label={`Remove ${item.food.name}`}
                        onClick={(e) => {
                          stopDrop.current?.();
                          stopDrop.current = peel(e.currentTarget.closest('li'));
                          remove(item.key);
                        }}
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
    <div ref={root} className={step.kind === 'portion' ? 'scan-screen scan-screen-plain' : 'scan-screen'} role="dialog" aria-modal="true" aria-label="Scan food">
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

function RunningTotal({ kcal, shown }: { kcal: number; shown: RefObject<number> }) {
  const counted = useCount(kcal, shown.current);
  useEffect(() => { shown.current = kcal; }, [kcal, shown]);
  return <>{formatWhole(counted)}</>;
}

const DROP_MS = 400;

/** A food joins the group: a drop runs into the Review button, or from its row into the block with the total. */
function pourInto(root: HTMLElement, from: Ball): (() => void) | undefined {
  const target = root.querySelector<HTMLElement>('.scan-swallow');
  if (!target || reducedMotion()) return;
  const block = root.querySelector('.scan-block'), row = root.querySelector('.scan-item:last-of-type > .sticker');
  const button = target.matches('.btn');
  // Each drop ends in the edge of something of its own colour, clear of the words and figures inside.
  const edge = (button ? target : block ?? target).getBoundingClientRect();
  const start = button || !row ? from : ballOf(row, 20);
  start.y = Math.min(start.y, window.innerHeight);
  const x = Math.min(Math.max(start.x, edge.left + 44), edge.right - 44);
  const stop = flow({
    from: start, to: button ? { x, y: edge.top + 2, r: 19 } : { x, y: edge.bottom - 8, r: 24 },
    color: button ? 'var(--accent)' : 'var(--lime)', ms: DROP_MS,
  });
  const bulge = target.animate?.([{}, { scale: button ? '1.03 1.09' : '1.07', offset: 0.4 }, {}], { duration: 260, delay: DROP_MS * 0.7, easing: 'ease-out' });
  return () => { stop(); bulge?.cancel(); };
}

/**
 * While a code is looked up. The corners of the frame that caught it rush together into one drop, which then
 * keeps parting and merging, calmly, for as long as it takes. Without a frame it starts as the drop.
 */
function Looking({ from, liquid }: { from: Ball[] | undefined; liquid: RefObject<Ball[]> }) {
  const [still] = useState(reducedMotion);
  const svg = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    if (!svg.current) return;
    const path = svg.current.firstElementChild;
    const middle = ballOf(svg.current);
    const caught = from?.map((b) => ({ x: b.x - middle.x, y: b.y - middle.y, r: b.r }));
    // They meet in the middle of the frame, which moves up to where the drop stays.
    const meet = caught && { x: (caught[0]!.x + caught[2]!.x) / 2, y: (caught[0]!.y + caught[2]!.y) / 2 };
    const gather = caught ? 360 : 0;
    let began: number | undefined;
    const draw = (now: number) => {
      const ms = now - (began ??= now);
      if (caught && meet && ms < gather) {
        const t = ms / gather, go = t ** 1.7, up = 1 - smooth(part(t, 0.2, 1));
        const balls = [
          { x: meet.x * up, y: meet.y * up, r: 34 * smooth(part(t, 0.2, 1)) },
          ...caught.map((b) => ({ x: (b.x - meet.x) * (1 - go) + meet.x * up, y: (b.y - meet.y) * (1 - go) + meet.y * up, r: mix(b.r, 19, t) })),
        ];
        liquid.current = balls;
        path?.setAttribute('d', gooPath(balls, [[0, 1], [0, 2], [0, 3], [0, 4]], 62));
        return;
      }
      const since = ms - gather, turn = since / 620, open = smooth(part(since, 0, 260));
      const away = (phase: number) => open * (29 - 17 * Math.cos(since / 430 + phase));
      const orbit = (angle: number, phase: number, r: number) => ({ x: away(phase) * Math.cos(angle), y: away(phase) * Math.sin(angle), r });
      const balls = [orbit(turn, 0, 13), { x: 0, y: 0, r: mix(34, 19, open) }, orbit(turn + Math.PI, 0.9, 11)];
      liquid.current = balls;
      path?.setAttribute('d', gooPath(balls, undefined, 15));
    };
    let frame = requestAnimationFrame(function tick(now) { draw(now); frame = requestAnimationFrame(tick); });
    draw(performance.now());
    began = undefined;
    return () => cancelAnimationFrame(frame);
  }, [from, liquid]);
  if (still) return <span className="scan-disc"><ScanIcon size={56} /></span>;
  return <svg ref={svg} className="scan-drops" viewBox="-52 -52 104 104" width="104" height="104" aria-hidden="true"><path /></svg>;
}

/** The product is found: what the look-up left runs together and swells into the food's sticker. */
function Swell({ liquid }: { liquid: RefObject<Ball[]> }) {
  const svg = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const el = svg.current, box = el?.parentElement;
    const sticker = box?.querySelector('.nutrition-lead .sticker');
    if (!el || !box || !sticker || reducedMotion()) return;
    const at = ballOf(sticker), o = box.getBoundingClientRect();
    el.style.left = `${at.x - o.left - at.r}px`;
    el.style.top = `${at.y - o.top - at.r}px`;
    // Drops that were still far apart start on the food's own block, which is as far as they can be seen.
    const far = Math.max(1, ...liquid.current.map((b) => Math.max(Math.abs(b.x), Math.abs(b.y)) / 54));
    const balls = liquid.current.map((b) => ({ x: b.x / far, y: b.y / far, r: b.r }));
    const settle = () => { box.classList.remove('scan-swelling'); el.firstElementChild?.setAttribute('d', ''); };
    box.classList.add('scan-swelling');
    const stop = run(400, (t) => {
      const go = smooth(part(t, 0, 0.7));
      // Slightly too large for a moment, like everything that lands here.
      const r = at.r * (smooth(part(t, 0.12, 0.78)) + 0.03 * Math.sin(Math.PI * part(t, 0.7, 1)));
      const drops = balls.map((b) => ({ x: b.x * (1 - go), y: b.y * (1 - go), r: b.r }));
      el.firstElementChild?.setAttribute('d', gooPath([{ x: 0, y: 0, r }, ...drops], drops.map((_, i) => [0, i + 1]), 30));
    }, settle);
    return () => { stop(); settle(); };
  }, [liquid]);
  return <svg ref={svg} className="scan-drops scan-swell" viewBox="-52 -52 104 104" width="104" height="104" aria-hidden="true"><path /></svg>;
}

/** A removed food's sticker sags into a drop, which falls off and shrinks to nothing. */
function melt(sticker: Element): () => void {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'goo-layer scan-melt');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.append(path);
  const { x, y, r } = ballOf(sticker);
  document.body.append(svg);
  const stop = run(300, (t) => {
    const top = { x, y, r: r * (1 - smooth(part(t, 0, 0.7))) };
    const drop = { x, y: y + 40 * part(t, 0, 0.8) ** 1.2, r: r * 0.62 * (1 - smooth(part(t, 0.6, 1))) };
    path.setAttribute('d', gooPath([top, drop], undefined, 16));
  }, () => svg.remove());
  return () => { stop(); svg.remove(); };
}

/**
 * Peels a copy of the row away while the real one is removed at once, and slides what follows up into the gap.
 * Its sticker melts instead; the result ends that early.
 * Call it just before the removal: everything is measured now and first drawn with the row already gone.
 */
function peel(row: HTMLElement | null): (() => void) | undefined {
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
  const sticker = row.querySelector('.sticker');
  list.append(copy);
  // With nothing left to list, the camera is next.
  return sticker && list.querySelectorAll('.scan-item:not(.scan-peel)').length > 1 ? melt(sticker) : undefined;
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
