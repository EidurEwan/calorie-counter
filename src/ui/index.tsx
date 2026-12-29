import {
  useContext, useEffect, useId, useLayoutEffect, useRef, useState,
  type ComponentProps, type FormEvent, type ReactNode,
} from 'react';
import type { Food, NewFood, Nutrition, Unit } from '../types';
import { nutritionWarning, scaleNutrition } from '../lib/calc';
import { foodEmoji } from '../lib/emoji';
import { DayBudget } from './DayBudget';
import { Emoji, Sticker } from './Emoji';
import { Flow, Fused, Goo, useSize } from './Goo';
import { splash } from './liquid';
import { capsule, circle, melt, roundRect } from './metaballs';
import { MicroList } from './MicroList';
import { reducedMotion, useCount } from './motion';
import { formatAmount, formatWhole, parseNumber, toInput } from './number';

export { formatAmount, formatNutrient, formatWhole, parseNumber, toInput } from './number';

/** Plays a short animation once. For answers to a tap that CSS can't restart by itself. */
function play(el: Element | null | undefined, frames: Keyframe[], duration: number) {
  if (!el || reducedMotion()) return;
  el.animate?.(frames, { duration, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' });
}

/** A figure that counts to its new value. Keep it out of live regions. */
export function Count({ value, from, format = formatWhole }: { value: number; from?: number; format?(n: number): string }) {
  return <>{format(useCount(value, from))}</>;
}

type ButtonProps = ComponentProps<'button'> & { variant?: 'primary' | 'soft' | 'quiet' };

export function Button({ variant = 'soft', className = '', type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={`btn btn-${variant} ${className}`} {...rest} />;
}

type FieldProps = ComponentProps<'input'> & {
  label: ReactNode; hint?: ReactNode; error?: string; suffix?: string;
  /** Puts the field on a block of this colour, which swells around the sticker that starts the label. */
  block?: { color: string; sticker: 44 | 64 };
};

export function Field({ label, hint, error, suffix, block, id, className = '', ...rest }: FieldProps) {
  const auto = useId();
  const inputId = id ?? auto;
  const describedBy = [suffix && `${inputId}-suffix`, hint && `${inputId}-hint`, error && `${inputId}-error`]
    .filter(Boolean).join(' ');
  return (
    <div className={`field ${className}`}>
      {block && (
        <Goo
          fill={block.color} k={30} deps={[block.color, block.sticker]}
          shapes={(w, h) => {
            const middle = 20 + block.sticker / 2; // The padding of .figure-block, then the sticker.
            return [roundRect(0, 16, w, h - 16, 32), circle(middle, middle, block.sticker / 2 + 13)];
          }}
        />
      )}
      <label htmlFor={inputId}>{label}</label>
      <div className="field-box">
        <input
          id={inputId}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          {...rest}
        />
        {suffix && <span id={`${inputId}-suffix`} className="field-suffix">{suffix}</span>}
      </div>
      {hint && <p id={`${inputId}-hint`} className="hint">{hint}</p>}
      {error && <p id={`${inputId}-error`} className="error-text">{error}</p>}
    </div>
  );
}

interface ChoiceProps<T extends string> {
  legend: string; hint?: ReactNode; error?: string;
  options: { value: T; label: string; detail?: string; emoji?: string }[];
  value: T | undefined; onChange(value: T): void;
  /** Side by side instead of stacked. */
  inline?: boolean;
}

/** Radio group with native inputs. */
export function Choice<T extends string>({ legend, hint, error, options, value, onChange, inline }: ChoiceProps<T>) {
  const id = useId();
  // Only a choice made here is animated, not one that was already filled in.
  const [picked, setPicked] = useState<T>();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <fieldset className="choice" aria-describedby={describedBy || undefined}>
      <legend>{legend}</legend>
      {hint && <p id={`${id}-hint`} className="hint">{hint}</p>}
      <div className={inline ? 'choice-options choice-inline' : 'choice-options'}>
        <Flow active={value ?? ''} selector=".choice-option:has(input:checked)" fill="var(--main)" radius={26} />
        {options.map((o) => (
          <label key={o.value} className={picked === o.value ? 'choice-option picked' : 'choice-option'}>
            <input
              type="radio" name={id} value={o.value} checked={value === o.value}
              aria-invalid={error ? true : undefined}
              onChange={() => { setPicked(o.value); onChange(o.value); }}
            />
            {o.emoji && <Sticker emoji={o.emoji} />}
            <span>
              {o.label}
              {o.detail && <span className="choice-detail">{o.detail}</span>}
            </span>
          </label>
        ))}
      </div>
      {error && <p id={`${id}-error`} className="error-text">{error}</p>}
    </fieldset>
  );
}

interface SheetProps {
  title: string; onClose(): void; children: ReactNode;
  /** Shows a Back button in the header. */
  onBack?(): void;
}

/** Longer than the leaving animation in base.css. */
const LEAVE_MS = 240;

/**
 * Callers unmount a sheet at once, so a lifeless copy slides away in its place.
 * Call while the sheet is still on the page.
 */
function leaveCopy(dialog: HTMLDialogElement) {
  if (reducedMotion() || document.visibilityState === 'hidden') return;
  const { scrollTop } = dialog;
  // Closed while still opening: carry on from there.
  const { transform } = getComputedStyle(dialog);
  queueMicrotask(() => {
    // Still on the page: React only re-ran the effect (Strict Mode).
    if (dialog.isConnected) return;
    const sheet = document.createElement('div');
    sheet.className = dialog.className;
    sheet.style.cssText = dialog.style.cssText;
    sheet.style.setProperty('--from', transform === 'none' ? 'translateY(0)' : transform);
    sheet.append(...dialog.cloneNode(true).childNodes);
    for (const el of sheet.querySelectorAll('[id], [name], [for]')) {
      for (const name of ['id', 'name', 'for']) el.removeAttribute(name);
    }
    const copy = document.createElement('div');
    copy.className = 'sheet-leaving';
    copy.inert = true;
    copy.setAttribute('aria-hidden', 'true');
    copy.append(sheet);
    document.body.append(copy);
    sheet.scrollTop = scrollTop;
    // A timer, not animationend, which never comes if the animation doesn't run.
    setTimeout(() => copy.remove(), LEAVE_MS);
  });
}

/** Modal bottom sheet on the native dialog: traps focus, closes on Escape, returns focus on exit. */
export function Sheet({ title, onClose, onBack, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const pressedBackdrop = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  const shownTitle = useRef(title);
  const goingBack = useRef(false);
  const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    heading.current?.focus({ preventScroll: true });
    return () => {
      leaveCopy(dialog);
      dialog.close();
    };
  }, []);

  // A new step slides in from the side it lies on. The search step only fades, so its box never moves.
  useLayoutEffect(() => {
    if (shownTitle.current === title) return;
    shownTitle.current = title;
    const side = goingBack.current ? -16 : 16;
    goingBack.current = false;
    const still = content.current?.querySelector('.food-search');
    play(content.current, [{ opacity: 0, transform: still ? 'none' : `translateX(${side}px)` }, { opacity: 1, transform: 'none' }], 240);
  }, [title]);

  // When a step inside the sheet changes, its focused button is gone. Move focus to the new title.
  useEffect(() => {
    const active = document.activeElement;
    if (!active || active === document.body || active === ref.current) heading.current?.focus();
    ref.current?.scrollTo(0, 0);
  }, [title]);

  // iOS lays the keyboard over the page and may also slide the page up. Lift the sheet above the
  // keyboard, and size it to what is still visible, or its top would end up off the screen.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => {
      const zoomed = vv.scale > 1.01;
      const covered = zoomed ? 0 : Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      ref.current?.style.setProperty('--keyboard', `${covered}px`);
      ref.current?.style.setProperty('--visible', zoomed ? '100dvh' : `${vv.height}px`);
    };
    // Opening the keyboard shortens the sheet, which can leave the field being typed in below its edge.
    const resize = () => {
      fit();
      const sheet = ref.current, field = document.activeElement;
      if (!sheet || !(field instanceof HTMLInputElement) || !sheet.contains(field)) return;
      const hidden = field.getBoundingClientRect().bottom + 16 - sheet.getBoundingClientRect().bottom;
      if (hidden > 0) sheet.scrollBy(0, hidden);
    };
    fit();
    vv.addEventListener('resize', resize);
    vv.addEventListener('scroll', fit);
    return () => {
      vv.removeEventListener('resize', resize);
      vv.removeEventListener('scroll', fit);
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { pressedBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (pressedBackdrop.current && e.target === e.currentTarget) onClose(); }}
    >
      <div className="sheet-body">
        <header className="sheet-head">
          {onBack && <Button variant="quiet" className="sheet-back" onClick={() => { goingBack.current = true; onBack(); }}>Back</Button>}
          <h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2>
          <Button variant="quiet" className="sheet-close" onClick={onClose}>Close</Button>
        </header>
        <div ref={content}>{children}</div>
      </div>
    </dialog>
  );
}

const MACROS = [
  { key: 'protein', name: 'Protein', emoji: '🍗', tone: 'protein' },
  { key: 'carbs', name: 'Carbs', emoji: '🍞', tone: 'carbs' },
  { key: 'fat', name: 'Fat', emoji: '🥑', tone: 'fat' },
] as const;

/** A ball for the food that swells with its calories, merged into the block that holds the figure. */
function FoodBlock({ food, kcal, children }: { food: string; kcal: number; children: ReactNode }) {
  const shown = useCount(kcal);
  const r = Math.min(47, 24 + 0.75 * Math.sqrt(Math.max(0, shown)));
  return (
    <div className="nutrition-lead">
      <Goo fill="var(--main)" k={30} deps={[Math.round(r * 4)]} shapes={(w, h) => [roundRect(0, 20, w, h - 20, 36), circle(70, 68, r + 9)]} />
      <span className="food-ball" aria-hidden="true" style={{ left: 70 - r, top: 68 - r, width: 2 * r, height: 2 * r, fontSize: r * 1.12 }}>
        <span className="emoji">{foodEmoji(food)}</span>
      </span>
      {children}
      <DayBar kcal={kcal} shown={shown} emoji={foodEmoji(food)} />
    </div>
  );
}

/** Where this food would land in the day. Shown when the day is known. */
function DayBar({ kcal, shown, emoji }: { kcal: number; shown: number; emoji: string }) {
  const day = useContext(DayBudget);
  if (!day) return null;
  const left = Math.round(day.room - day.before - kcal);
  const when = day.past ? 'that day' : 'today';
  const whole = Math.max(day.room, day.before + shown, 1);
  const from = day.before / whole, to = (day.before + shown) / whole;
  const r = Math.min(25, 11 + 0.5 * Math.sqrt(Math.max(0, shown)));
  const END = 11;
  /** The ball sits in the middle of its part, but never past the ends of the track. */
  const spot = (w: number) => Math.max(r + 3, Math.min(w - r - 3, END + ((from + to) / 2) * (w - 2 * END)));
  return (
    <div className="day-bar">
      <div className="day-track" aria-hidden="true">
        {shown > 0 && (
          <>
            <Goo
              className="goo-data" k={16} grid={3} deps={[from, to, r]}
              shapes={(w, h) => {
                const at = (share: number) => END + share * (w - 2 * END);
                return [capsule(END, h / 2, at(from), h / 2, from > 0 ? END : 0), capsule(at(from), h / 2, at(to), h / 2, END), circle(spot(w), h / 2, r)];
              }}
              fill={(w) => {
                const at = END + from * (w - 2 * END);
                return from > 0 ? melt('to right', [{ color: 'var(--accent)', from: 0, to: at - 4 }, { color: 'var(--text)', from: at + 6, to: w }]) : 'var(--text)';
              }}
            />
            <DayDot spot={spot} r={r - 4} emoji={emoji} />
          </>
        )}
      </div>
      <p>{left >= 0 ? `Leaves ${formatWhole(left)} kcal ${when}` : `${formatWhole(-left)} kcal over ${day.past ? 'that day’s' : 'today’s'} target`}</p>
    </div>
  );
}

function DayDot({ spot, r, emoji }: { spot(w: number): number; r: number; emoji: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const w = useSize(ref)?.w ?? 0;
  return (
    <span ref={ref} className="day-dots">
      <span className="food-ball" style={{ left: spot(w) - r, top: `calc(50% - ${r}px)`, width: 2 * r, height: 2 * r, fontSize: r * 1.12 }}><span className="emoji">{emoji}</span></span>
    </span>
  );
}

/** Calories plus whichever macros are known. Compact, or a large block led by the food's ball when given its name. */
export function NutritionLine({ nutrition, food }: { nutrition: Nutrition; food?: string }) {
  const macros = MACROS.flatMap((m) => {
    const grams = nutrition[m.key];
    return grams === undefined ? [] : [{ ...m, grams }];
  });
  // Screen readers get the real figure once, not every step of the count.
  const kcal = (
    <p className="nutrition-kcal">
      <span aria-hidden="true"><strong><Count value={nutrition.kcal} /></strong> kcal</span>
      <span className="sr-only" aria-live="polite">{formatWhole(nutrition.kcal)} kcal</span>
    </p>
  );
  return (
    <div className={food === undefined ? 'nutrition' : 'nutrition nutrition-large'}>
      {food === undefined ? kcal : (
        <FoodBlock food={food} kcal={nutrition.kcal}>{kcal}</FoodBlock>
      )}
      {macros.length > 0 && (
        <Fused as="dl" className="macro-trio" cols={macros.map(() => 1)} fills={macros.map((m) => `var(--${m.tone})`)}>
          {macros.map(({ key, name, emoji, grams }) => (
            <div key={key}>
              <dt><Sticker emoji={emoji} />{name}</dt>
              <dd><strong><Count value={grams} format={formatAmount} /></strong> g</dd>
            </div>
          ))}
        </Fused>
      )}
    </div>
  );
}

/** How much the minus and plus buttons change an amount by. */
const STEP = 10;
const toHundredths = (n: number) => Math.round(n * 100) / 100;

/** Calls onChange(0) while the field is empty or not a number, so callers disable saving when amount is 0. */
export function PortionPicker({ food, amount, onChange }: { food: Food; amount: number; onChange(n: number): void }) {
  const [text, setText] = useState(() => (amount > 0 ? toInput(amount) : ''));
  const root = useRef<HTMLDivElement>(null);

  // Follow changes made by the parent, without rewriting what is being typed.
  useEffect(() => {
    setText((t) => ((parseNumber(t) ?? 0) === amount ? t : amount > 0 ? toInput(amount) : ''));
  }, [amount]);

  const shortcuts: { label: string; value: number }[] = [];
  const add = (label: string, value: number | undefined) => {
    if (value && value > 0 && !shortcuts.some((s) => s.value === value)) shortcuts.push({ label, value });
  };
  if (food.serving) {
    add('Half serving', Math.round(food.serving * 5) / 10);
    add('1 serving', food.serving);
    add('2 servings', food.serving * 2);
  }
  for (const p of food.portions ?? []) add(p.label, p.amount);
  add(`100 ${food.unit}`, 100);
  add(`Last time, ${toInput(food.lastAmount)} ${food.unit}`, food.lastAmount);

  const id = useId();
  const invalid = text.trim() !== '' && !((parseNumber(text) ?? 0) > 0);
  const hint = food.serving ? `One serving is ${formatAmount(food.serving)} ${food.unit}` : undefined;
  /** A drop goes up from the tapped amount into the food's ball. */
  const flying = useRef<() => void>(undefined);
  useEffect(() => () => flying.current?.(), []);
  const feed = (from: HTMLElement) => {
    const ball = root.current?.querySelector('.nutrition-lead > .food-ball')?.getBoundingClientRect();
    if (!ball || ball.bottom < 0) return;
    const b = from.getBoundingClientRect();
    flying.current?.();
    flying.current = splash(
      { x: b.left + b.width / 2, y: b.top + 6 }, { x: ball.left + ball.width / 2, y: ball.bottom + 2 }, 'var(--main)',
      { r: 13, ms: 420, host: root.current?.closest('dialog') ?? document.body },
    );
  };
  const [pressed, setPressed] = useState({ side: 0, times: 0 });
  const nudge = (side: number) => setPressed((p) => ({ side, times: p.times + 1 }));
  const set = (value: number) => { setText(toInput(value)); onChange(value); };
  return (
    <div className="portion" ref={root}>
      <NutritionLine nutrition={scaleNutrition(food.per100, amount)} food={food.name} />
      <div className="stepper-field">
        <div className="stepper">
          <Goo
            fill="var(--main-pale)" k={34} deps={[pressed.side]} run={{ key: pressed.times, ms: 380 }}
            shapes={(w, h, t, first) => {
              // The pressed end leans towards the amount and swings back.
              const lean = (side: number) => (!first && pressed.side === side ? 13 * Math.sin(Math.PI * t) * (1 - t) : 0);
              return [circle(h / 2 + lean(-1), h / 2, h / 2 - 1), circle(w - h / 2 - lean(1), h / 2, h / 2 - 1), roundRect(h + 24, 4, w - 2 * h - 48, h - 8, 28), capsule(h / 2, h / 2, w - h / 2, h / 2, 6)];
            }}
          />
          <Button className="stepper-btn" aria-label={`${STEP} ${food.unit} less`} disabled={amount <= 1} onClick={() => { nudge(-1); set(Math.max(1, toHundredths(amount - STEP))); }}>
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" className="icon"><path d="M5 12h14" /></svg>
          </Button>
          <label className="stepper-amount">
            <span className="sr-only">Amount</span>
            <input
              inputMode="decimal" autoComplete="off" value={text} style={{ width: `${Math.max(2, text.length) + 0.5}ch` }}
              aria-invalid={invalid ? true : undefined}
              aria-describedby={[`${id}-unit`, hint && `${id}-hint`, invalid && `${id}-error`].filter(Boolean).join(' ')}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => {
                setText(e.target.value);
                onChange(parseNumber(e.target.value) ?? 0);
              }}
            />
            <span id={`${id}-unit`}>{food.unit}</span>
          </label>
          <Button className="stepper-btn" aria-label={`${STEP} ${food.unit} more`} onClick={() => { nudge(1); set(toHundredths(amount + STEP)); }}>
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" className="icon"><path d="M12 5v14M5 12h14" /></svg>
          </Button>
        </div>
        {hint && <p id={`${id}-hint`} className="hint">{hint}</p>}
        {invalid && <p id={`${id}-error`} className="error-text">Enter an amount above 0</p>}
      </div>
      <div className="shortcuts" role="group" aria-label="Common amounts">
        <Flow active={shortcuts.find((s) => s.value === amount)?.label ?? ''} selector="[aria-pressed='true']" fill="var(--main)" radius={22} />
        {shortcuts.map((s) => (
          <button
            key={s.label} type="button" className="shortcut" aria-pressed={amount === s.value}
            onClick={(e) => {
              if (amount !== s.value) feed(e.currentTarget);
              set(s.value);
              play(root.current?.querySelector('.nutrition-lead > .food-ball .emoji'), [
                {}, { transform: 'scale(1.14) rotate(-5deg)', offset: 0.35 }, {},
              ], 320);
            }}
          >
            {s.label}
          </button>
        ))}
      </div>
      <MicroList micros={amount > 0 ? scaleNutrition(food.per100, amount).micros : undefined} />
    </div>
  );
}

/** Runs one save at a time and keeps the message to show if it fails. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const running = useRef(false);
  async function run(action: () => unknown, failure = 'Couldn’t save this on your phone. Try again.') {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      console.error(e);
      setError(failure);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}

/** Moves focus to the first field with an error, once React has rendered it, and gives each one a small nudge. */
export function focusFirstError(form: HTMLElement) {
  requestAnimationFrame(() => {
    const invalid = [...form.querySelectorAll<HTMLElement>('[aria-invalid="true"]')];
    invalid[0]?.focus();
    // The options of one choice share a message.
    const marks = new Set(invalid.map((el) => el.closest('.field-box') ?? el.closest('.choice')?.querySelector('.error-text')));
    for (const mark of marks) {
      play(mark, [0, -5, 4, -2, 0].map((x) => ({ transform: `translateX(${x}px)` })), 280);
    }
  });
}

interface FoodFormProps {
  /** Read once on mount. Give the form a new key to load different values. */
  initial?: Partial<NewFood>; submitLabel: string; onSubmit(f: NewFood): void | Promise<void>;
}

export function FoodForm({ initial, submitLabel, onSubmit }: FoodFormProps) {
  const [unit, setUnit] = useState<Unit>(initial?.unit ?? 'g');
  const [v, setV] = useState({
    name: initial?.name ?? '',
    brand: initial?.brand ?? '',
    kcal: toInput(initial?.per100?.kcal),
    protein: toInput(initial?.per100?.protein),
    carbs: toInput(initial?.per100?.carbs),
    fat: toInput(initial?.per100?.fat),
    serving: toInput(initial?.serving),
  });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof v, string>>>({});
  const save = useSave();

  const bind = (key: keyof typeof v) => ({
    value: v[key],
    error: errors[key],
    onChange: (e: { target: { value: string } }) => {
      const { value } = e.target;
      setV((old) => ({ ...old, [key]: value }));
      setErrors((old) => ({ ...old, [key]: undefined }));
    },
  });

  const kcal = parseNumber(v.kcal);
  const per100: Nutrition | undefined = kcal === undefined ? undefined : { kcal };
  if (per100) {
    for (const key of ['protein', 'carbs', 'fat'] as const) {
      const n = parseNumber(v[key]);
      if (n !== undefined) per100[key] = n;
    }
    // Not editable here, so carry them over rather than lose them.
    if (initial?.per100?.micros) per100.micros = initial.per100.micros;
  }
  const warning = per100 && nutritionWarning(per100);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Portals and nested sheets bubble React events, so keep this submit to itself.
    e.stopPropagation();
    const next: typeof errors = {};
    if (!v.name.trim()) next.name = 'Enter a name';
    if (kcal === undefined) next.kcal = v.kcal.trim() ? 'Enter a number, such as 250' : 'Enter the calories from the label';
    for (const key of ['protein', 'carbs', 'fat'] as const) {
      if (v[key].trim() && parseNumber(v[key]) === undefined) next[key] = 'Enter a number or leave it empty';
    }
    if (v.serving.trim() && !((parseNumber(v.serving) ?? 0) > 0)) next.serving = 'Enter an amount above 0 or leave it empty';
    setErrors(next);
    if (Object.keys(next).length > 0 || !per100) {
      focusFirstError(e.currentTarget);
      return;
    }
    const food: NewFood = { name: v.name.trim(), source: initial?.source ?? 'custom', unit, per100 };
    const brand = v.brand.trim();
    const serving = parseNumber(v.serving);
    if (brand) food.brand = brand;
    if (initial?.barcode) food.barcode = initial.barcode;
    if (serving) food.serving = serving;
    void save.run(() => onSubmit(food));
  }

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <Field label="Name" autoCapitalize="sentences" {...bind('name')} />
      <Field label="Brand (optional)" autoCapitalize="words" {...bind('brand')} />
      <Choice<Unit>
        legend="Measured in" inline value={unit} onChange={setUnit}
        options={[{ value: 'g', label: 'Grams' }, { value: 'ml', label: 'Millilitres' }]}
      />
      <h3>Per 100 {unit}, from the label</h3>
      <Field label={<><Emoji>🔥</Emoji> Calories</>} suffix="kcal" inputMode="decimal" {...bind('kcal')} />
      <div className="stack-tight">
        <div className="field-row">
          {MACROS.map((m) => (
            <Field
              key={m.key} className={`field-${m.tone}`} label={<><Emoji>{m.emoji}</Emoji> {m.name}</>}
              suffix="g" inputMode="decimal" {...bind(m.key)}
            />
          ))}
        </div>
        <p className="hint">Protein, carbs and fat are optional.</p>
      </div>
      <div role="status">{warning && <p className="notice">{warning}</p>}</div>
      <Field label="One serving (optional)" suffix={unit} inputMode="decimal" {...bind('serving')} />
      {save.error && <p className="error-text" role="alert">{save.error}</p>}
      <Button type="submit" variant="primary" disabled={save.busy}>{save.busy ? 'Saving' : submitLabel}</Button>
    </form>
  );
}
