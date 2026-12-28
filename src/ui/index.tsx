import {
  useEffect, useId, useLayoutEffect, useRef, useState,
  type ComponentProps, type FormEvent, type ReactNode,
} from 'react';
import type { Food, NewFood, Nutrition, Unit } from '../types';
import { nutritionWarning, scaleNutrition } from '../lib/calc';
import { foodEmoji } from '../lib/emoji';
import { Emoji, Sticker } from './Emoji';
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
};

export function Field({ label, hint, error, suffix, id, className = '', ...rest }: FieldProps) {
  const auto = useId();
  const inputId = id ?? auto;
  const describedBy = [suffix && `${inputId}-suffix`, hint && `${inputId}-hint`, error && `${inputId}-error`]
    .filter(Boolean).join(' ');
  return (
    <div className={`field ${className}`}>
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
  { key: 'protein', name: 'Protein', emoji: '🍗', tone: 'pink' },
  { key: 'carbs', name: 'Carbs', emoji: '🍞', tone: 'yellow' },
  { key: 'fat', name: 'Fat', emoji: '🥑', tone: 'lilac' },
] as const;

/** Calories plus whichever macros are known. Compact, or a large block led by the food's sticker when given its name. */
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
        <div className="nutrition-lead tone-lime"><Sticker emoji={foodEmoji(food)} size="xl" />{kcal}</div>
      )}
      {macros.length > 0 && (
        <dl className="macros">
          {macros.map(({ key, name, emoji, tone, grams }) => (
            <div key={key} className={`tone-${tone}`}>
              <dt><Sticker emoji={emoji} size="sm" />{name}</dt>
              <dd><Count value={grams} format={formatAmount} /> g</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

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

  const invalid = text.trim() !== '' && !((parseNumber(text) ?? 0) > 0);
  return (
    <div className="stack" ref={root}>
      <NutritionLine nutrition={scaleNutrition(food.per100, amount)} food={food.name} />
      <Field
        label="Amount" suffix={food.unit} inputMode="decimal" value={text}
        hint={food.serving ? `One serving is ${formatAmount(food.serving)} ${food.unit}` : undefined}
        error={invalid ? 'Enter an amount above 0' : undefined}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parseNumber(e.target.value) ?? 0);
        }}
      />
      <div className="shortcuts" role="group" aria-label="Common amounts">
        {shortcuts.map((s) => (
          <button
            key={s.label} type="button" className="shortcut" aria-pressed={amount === s.value}
            onClick={() => {
              setText(toInput(s.value));
              onChange(s.value);
              play(root.current?.querySelector('.nutrition-lead .emoji'), [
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
      <div className="field-row">
        {MACROS.map((m) => (
          <Field
            key={m.key} className={`field-${m.tone}`} label={<><Emoji>{m.emoji}</Emoji> {m.name}</>}
            suffix="g" inputMode="decimal" {...bind(m.key)}
          />
        ))}
      </div>
      <p className="hint">Protein, carbs and fat are optional.</p>
      <div role="status">{warning && <p className="notice">{warning}</p>}</div>
      <Field label="One serving (optional)" suffix={unit} inputMode="decimal" {...bind('serving')} />
      {save.error && <p className="error-text" role="alert">{save.error}</p>}
      <Button type="submit" variant="primary" disabled={save.busy}>{save.busy ? 'Saving' : submitLabel}</Button>
    </form>
  );
}
