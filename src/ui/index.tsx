import {
  useEffect, useId, useLayoutEffect, useRef, useState,
  type ComponentProps, type FormEvent, type ReactNode,
} from 'react';
import type { Food, NewFood, Nutrition, Unit } from '../types';
import { nutritionWarning, scaleNutrition } from '../lib/calc';
import { foodEmoji } from '../lib/emoji';
import { Emoji, Sticker } from './Emoji';
import { MicroList } from './MicroList';
import { gooPath, lastTap, mix, part, run, smooth, type Ball, type Point } from './goo';
import { easeOut, reducedMotion, useCount } from './motion';
import { formatAmount, formatWhole, parseNumber, toInput } from './number';

export { formatAmount, formatNutrient, formatWhole, parseNumber, toInput } from './number';

/** Plays a short animation once. For answers to a tap that CSS can't restart by itself. */
function play(el: Element | null | undefined, frames: Keyframe[], duration: number, delay = 0) {
  if (!el || reducedMotion()) return;
  return el.animate?.(frames, { duration, delay, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' });
}

const noMotion = () => reducedMotion() || document.visibilityState === 'hidden';

/**
 * Liquid drawn inside `host`, one path per colour, in the host's own coordinates. Lies under its text unless the class
 * says otherwise. `draw` returns the outlines. Removes itself; call the result to stop early. `done` runs once either way.
 */
export function paint(
  host: Element, colors: string[], ms: number, draw: (t: number) => string[], done?: () => void, className = '',
): () => void {
  if (noMotion()) { done?.(); return () => undefined; }
  const make = (name: string) => document.createElementNS('http://www.w3.org/2000/svg', name);
  const svg = make('svg');
  svg.setAttribute('class', `goo ${className}`);
  svg.setAttribute('aria-hidden', 'true');
  const paths = colors.map((color) => {
    const path = make('path');
    path.style.setProperty('fill', color);
    svg.append(path);
    return path;
  });
  // First, so that positioned content after it is painted on top.
  host.prepend(svg);
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    svg.remove();
    done?.();
  };
  const stop = run(ms, (t) => draw(t).forEach((d, i) => paths[i]?.setAttribute('d', d)), end);
  return () => { stop(); end(); };
}

interface Slab extends Point { w: number; h: number; r: number }

/** An element's place inside its positioned parent, free of any press or entrance transform. */
function slabOf(el: HTMLElement, inside = false): Slab {
  const { offsetWidth: w, offsetHeight: h } = el;
  const r = Math.min(w / 2, h / 2, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
  return { x: inside ? 0 : el.offsetLeft, y: inside ? 0 : el.offsetTop, w, h, r };
}

/** Drawn in the same direction as the circles in goo.ts, or overlaps would cancel out into holes. */
function slabPath({ x, y, w, h, r }: Slab): string {
  const arc = (dx: number, dy: number) => `a${r} ${r} 0 0 0 ${dx} ${dy}`;
  return `M${x} ${y + r}V${y + h - r}${arc(r, r)}H${x + w - r}${arc(r, -r)}V${y + r}${arc(-r, -r)}H${x + r}${arc(-r, r)}Z`;
}

/** The largest ball that fits in a slab, as near to `x` as it can lie. */
function ballIn(s: Slab, x: number): Ball {
  const r = Math.min(s.w, s.h) / 2;
  return { x: Math.min(s.x + s.w - r, Math.max(s.x + r, x)), y: s.y + s.h / 2, r };
}

/** Between a ball (0) and the full slab (1). */
function spread(s: Slab, b: Ball, t: number): Slab {
  const left = mix(b.x - b.r, s.x, t), top = mix(b.y - b.r, s.y, t);
  return {
    x: left, y: top, w: mix(b.x + b.r, s.x + s.w, t) - left, h: mix(b.y + b.r, s.y + s.h, t) - top, r: mix(b.r, s.r, t),
  };
}

const grown = (b: Ball, t: number): Ball => ({ ...b, r: b.r * t });

/** The fill of `from` gathers into a drop, stretches across, snaps off and spreads out as `to`. */
function pourAcross(from: Slab, to: Slab, tapX?: number): (t: number) => string {
  const b = ballIn(to, tapX ?? from.x + from.w / 2);
  const a = ballIn(from, b.x);
  const reach = Math.hypot(b.x - a.x, b.y - a.y) * 0.7;
  return (t) => {
    const gather = smooth(part(t, 0, 0.35)), open = smooth(part(t, 0.6, 1));
    const go = smooth(part(t, 0.12, 0.62));
    const source = grown(a, 1 - smooth(part(t, 0.3, 0.7)));
    const drop = { x: mix(a.x, b.x, go), y: mix(a.y, b.y, go), r: Math.min(a.r, b.r) * 0.62 };
    const target = grown(b, smooth(part(t, 0.4, 0.66)));
    return (gather < 1 ? slabPath(spread(from, a, 1 - gather)) : '') + gooPath([source, drop, target], undefined, reach)
      + (open > 0 ? slabPath(spread(to, b, open)) : '');
  };
}

/** A drop wells up at `start`, sends a smaller one to each side and fills the slab behind them. */
function wellUp(to: Slab, start: Point): (t: number) => string {
  const b = ballIn(to, start.x);
  const ends = [ballIn(to, -Infinity), ballIn(to, Infinity)];
  return (t) => {
    const open = smooth(part(t, 0.35, 1)), ahead = smooth(part(t, 0.12, 0.75));
    const core = { x: b.x, y: mix(start.y, b.y, smooth(part(t, 0, 0.4))), r: b.r * smooth(part(t, 0, 0.42)) };
    const body = spread(to, core, open);
    const sides = ends.map((end, i) => {
      const drop = { x: mix(b.x, end.x, ahead), y: core.y, r: b.r * 0.55 * smooth(part(t, 0.05, 0.4)) };
      const edge = { ...core, x: i ? body.x + body.w - core.r : body.x + core.r };
      // One in between, for a waist without a crease.
      const waist = { x: (edge.x + drop.x) / 2, y: core.y, r: mix(drop.r, core.r, 0.4) };
      return gooPath([edge, waist, drop], undefined, b.r * 2);
    });
    return slabPath(body) + sides.join('');
  };
}

/** The element's own background arrives as a drop from its lower edge. For a message that has just appeared. */
export function wellUpFill(el: HTMLElement, color: string, strong: string): (() => void) | undefined {
  if (noMotion()) return;
  const slab = slabOf(el, true);
  const start = { x: slab.h / 2, y: slab.h };
  const draw = wellUp(slab, start), b = ballIn(slab, start.x);
  el.classList.add('welling');
  // The strong colour, easy to see on white, is the heart of the drop and dissolves as the rest spreads.
  return paint(el, [color, strong], 480, (t) => {
    const r = b.r * 0.85 * smooth(part(t, 0, 0.38)) * (1 - smooth(part(t, 0.5, 0.95)));
    return [draw(t), gooPath([{ x: b.x, y: mix(start.y, b.y, smooth(part(t, 0, 0.4))), r }])];
  }, () => el.classList.remove('welling'));
}

/** Makes the fill of a group of options travel. Call `move` just before the state changes; it is drawn once React is done. */
function useTravellingFill() {
  const box = useRef<HTMLDivElement>(null);
  const next = useRef<{ from: HTMLElement | undefined; to: HTMLElement } | undefined>(undefined);
  const stop = useRef<() => void>(undefined);
  useLayoutEffect(() => {
    const host = box.current, moved = next.current;
    next.current = undefined;
    if (!host || !moved || noMotion()) return;
    stop.current?.();
    const to = slabOf(moved.to), tap = lastTap(), o = host.getBoundingClientRect();
    const at = tap && { x: tap.x - o.left, y: tap.y - o.top };
    const draw = moved.from ? pourAcross(slabOf(moved.from), to, at?.x)
      : wellUp(to, at ? { x: at.x, y: Math.min(to.y + to.h, Math.max(to.y, at.y)) } : { x: to.x + to.w / 2, y: to.y + to.h / 2 });
    // The options turn transparent meanwhile, so their resting colour is drawn here too.
    const rest = [...host.querySelectorAll<HTMLElement>('.choice-option')].map((el) => slabPath(slabOf(el))).join('');
    host.classList.add('flowing');
    stop.current = paint(host, ['var(--well)', 'var(--lime)'], 420, (t) => [rest, draw(t)], () => host.classList.remove('flowing'));
  });
  useLayoutEffect(() => () => stop.current?.(), []);
  const move = (from: HTMLElement | null | undefined, to: HTMLElement | null) => {
    if (to && from !== to) next.current = { from: from ?? undefined, to };
  };
  return { box, move };
}

/** The button pressed last, and where on it. */
let press: { button: HTMLButtonElement; ball: Ball; at: number } | undefined;

function notePress(button: HTMLButtonElement) {
  const b = button.getBoundingClientRect();
  const r = Math.min(b.height / 2, 26);
  const x = Math.min(b.right - r, Math.max(b.left + r, lastTap()?.x ?? b.left + b.width / 2));
  press = { button, ball: { x, y: b.top + b.height / 2, r }, at: performance.now() };
}

/** Where the button was that led here, in viewport coordinates, if it was pressed a moment ago. */
export const pressedBall = () => (press && performance.now() - press.at < 400 ? press.ball : undefined);

/** A wave runs through the edge of the main button that was just pressed, from the finger to both ends. */
function swellPressed(): (() => void) | undefined {
  if (!press || performance.now() - press.at > 100 || noMotion()) return;
  const { button, ball } = press;
  const host = button.parentElement;
  if (!host || !button.matches('.btn-primary:not(.swelling)')) return;
  host.classList.add('swell-host');
  const { x: left, y: top, w, h, r } = slabOf(button);
  const x0 = ball.x - button.getBoundingClientRect().left;
  const far = Math.max(x0, w - x0);
  // Points along the edge, each with the direction it swells in.
  const edge: [number, number, number, number][] = [];
  for (let x = r; x < w - r; x += 4) edge.push([x, h, 0, 1]);
  const corner = (cx: number, cy: number, from: number) => {
    for (let i = 0; i <= 8; i++) {
      const a = from - (i / 8) * (Math.PI / 2);
      edge.push([cx + r * Math.cos(a), cy + r * Math.sin(a), Math.cos(a), Math.sin(a)]);
    }
  };
  corner(w - r, h - r, Math.PI / 2);
  corner(w - r, r, 0);
  for (let x = w - r; x > r; x -= 4) edge.push([x, 0, 0, -1]);
  corner(r, r, -Math.PI / 2);
  corner(r, h - r, -Math.PI);
  button.classList.add('swelling');
  // Beside the button, not in it: React clears a button's contents when its label changes.
  return paint(host, ['var(--accent)'], 380, (t) => {
    const high = 7 * smooth(part(t, 0, 0.2)) * (1 - smooth(part(t, 0.6, 1)));
    const front = far * easeOut(t);
    const at = edge.map(([x, y, nx, ny]) => {
      const out = high * Math.exp(-(((Math.abs(x - x0) - front) / 36) ** 2));
      return `${(left + x + nx * out).toFixed(1)} ${(top + y + ny * out).toFixed(1)}`;
    });
    return [`M${at.join('L')}Z`];
  }, () => { button.classList.remove('swelling'); host.classList.remove('swell-host'); }, 'goo-page');
}

/** A figure that counts to its new value. Keep it out of live regions. */
export function Count({ value, from, format = formatWhole }: { value: number; from?: number; format?(n: number): string }) {
  return <>{format(useCount(value, from))}</>;
}

type ButtonProps = ComponentProps<'button'> & { variant?: 'primary' | 'soft' | 'quiet' };

export function Button({ variant = 'soft', className = '', type = 'button', onClick, ...rest }: ButtonProps) {
  return (
    <button
      type={type} className={`btn btn-${variant} ${className}`} {...rest}
      onClick={(e) => { notePress(e.currentTarget); onClick?.(e); }}
    />
  );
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
  const fill = useTravellingFill();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <fieldset className="choice" aria-describedby={describedBy || undefined}>
      <legend>{legend}</legend>
      {hint && <p id={`${id}-hint`} className="hint">{hint}</p>}
      <div ref={fill.box} className={inline ? 'choice-options choice-inline' : 'choice-options'}>
        {options.map((o) => (
          <label key={o.value} className={picked === o.value ? 'choice-option picked' : 'choice-option'}>
            <input
              type="radio" name={id} value={o.value} checked={value === o.value}
              aria-invalid={error ? true : undefined}
              onChange={(e) => {
                const before = options.findIndex((x) => x.value === value);
                fill.move(
                  fill.box.current?.querySelectorAll<HTMLElement>('.choice-option')[before],
                  e.currentTarget.closest<HTMLElement>('.choice-option'),
                );
                setPicked(o.value);
                onChange(o.value);
              }}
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
  const { transform, clipPath } = getComputedStyle(dialog);
  queueMicrotask(() => {
    // Still on the page: React only re-ran the effect (Strict Mode).
    if (dialog.isConnected) return;
    const sheet = document.createElement('div');
    sheet.className = dialog.className;
    sheet.style.cssText = dialog.style.cssText;
    sheet.style.setProperty('--from', transform === 'none' ? 'translateY(0)' : transform);
    sheet.style.clipPath = clipPath;
    sheet.append(...dialog.cloneNode(true).childNodes);
    // Nothing would move it on in the copy.
    for (const el of sheet.querySelectorAll('.goo, .goo-layer')) el.remove();
    for (const el of sheet.querySelectorAll('.flowing')) el.classList.remove('flowing');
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

/** A drop leaves the tapped shortcut and joins the block of the same colour, where the food's sticker reaches out and swallows it. */
function feedSticker(root: HTMLElement, shortcut: HTMLElement): (() => void) | undefined {
  const lead = root.querySelector<HTMLElement>('.nutrition-lead');
  const sticker = lead?.querySelector<HTMLElement>('.sticker');
  if (!lead || !sticker || noMotion()) return;
  const ms = 550;
  lead.classList.add('gulping');
  const o = root.getBoundingClientRect(), s = shortcut.getBoundingClientRect(), l = lead.getBoundingClientRect();
  const disc: Ball = {
    x: sticker.offsetLeft + sticker.offsetWidth / 2, y: sticker.offsetTop + sticker.offsetHeight / 2, r: sticker.offsetWidth / 2,
  };
  const x = Math.min(s.right - 20, Math.max(s.left + 20, lastTap()?.x ?? s.left + s.width / 2));
  const a: Ball = { x: x - o.left, y: s.top + s.height / 2 - o.top, r: 19 };
  const b: Ball = { x: l.left + disc.x - o.left, y: l.bottom - 16 - o.top, r: 16 };
  const reach = Math.hypot(b.x - a.x, b.y - a.y) * 0.32;
  const stopDrop = paint(root, ['var(--lime)'], ms, (t) => {
    // Waits for the shortcut's own fill to arrive.
    if (t < 0.3) return [''];
    const go = smooth(part(t, 0.36, 0.8));
    const source = grown(a, smooth(part(t, 0.3, 0.45)) * (1 - smooth(part(t, 0.52, 0.72))));
    const drop = { x: mix(a.x, b.x, go), y: mix(a.y, b.y, go), r: 11 * (1 - part(t, 0.8, 0.88)) };
    const target = grown(b, smooth(part(t, 0.5, 0.66)) * (1 - smooth(part(t, 0.8, 0.94))));
    return [gooPath([source, drop, target], undefined, reach)];
  }, undefined, 'goo-page');
  const stopTongue = paint(lead, ['#fff'], ms, (t) => {
    const out = Math.sin(Math.PI * part(t, 0.6, 1));
    return [out > 0 ? gooPath([disc, { x: disc.x, y: disc.y + mix(disc.r - 16, disc.r + 3, out), r: 12 }], undefined, 14) : ''];
  }, () => lead.classList.remove('gulping'));
  const gulp = play(sticker, [{}, { transform: 'scale(1.07, 0.96) rotate(-4deg)', offset: 0.4 }, {}], 240, 420);
  return () => { stopDrop(); stopTongue(); gulp?.cancel(); };
}

/** Calls onChange(0) while the field is empty or not a number, so callers disable saving when amount is 0. */
export function PortionPicker({ food, amount, onChange }: { food: Food; amount: number; onChange(n: number): void }) {
  const [text, setText] = useState(() => (amount > 0 ? toInput(amount) : ''));
  const root = useRef<HTMLDivElement>(null);
  const fill = useTravellingFill();
  const stopDrop = useRef<() => void>(undefined);
  useEffect(() => () => stopDrop.current?.(), []);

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
    <div className="stack portion" ref={root}>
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
      <div ref={fill.box} className="shortcuts" role="group" aria-label="Common amounts">
        {shortcuts.map((s) => (
          <button
            key={s.label} type="button" className="shortcut" aria-pressed={amount === s.value}
            onClick={(e) => {
              fill.move(fill.box.current?.querySelector<HTMLElement>('[aria-pressed="true"]'), e.currentTarget);
              setText(toInput(s.value));
              onChange(s.value);
              stopDrop.current?.();
              stopDrop.current = root.current ? feedSticker(root.current, e.currentTarget) : undefined;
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
    const stopSwell = swellPressed();
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      console.error(e);
      // The message moves the button.
      stopSwell?.();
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
