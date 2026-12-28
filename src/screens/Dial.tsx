import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { DaySummary, LogEntry } from '../types';
import { entryEmoji } from '../lib/emoji';
import { formatWhole } from '../ui';
import { Sticker } from '../ui/Emoji';
import { reducedMotion, useCount } from '../ui/motion';

const MAX_STICKERS = 7;
/** Degrees between neighbours: just about touching on a 375px phone. */
const MIN_GAP = 21;

export interface Placed { entry: LogEntry; /** Degrees clockwise from the top. */ angle: number }

/**
 * Puts each food at the middle of its own part of the eaten arc, in logged order. `share` is how much
 * of the ring is filled, 0 to 1. Beyond `max` foods the largest stay. Foods closer than `gap` are
 * spread around their shared middle, moving everything as little as possible.
 */
export function placeStickers(entries: LogEntry[], share: number, max = MAX_STICKERS, gap = MIN_GAP): Placed[] {
  const foods = entries.filter((e) => e.kind !== 'exercise' && e.kcal > 0);
  const eaten = foods.reduce((sum, e) => sum + e.kcal, 0);
  let before = 0;
  const wanted = foods.map((entry) => {
    const angle = ((before + entry.kcal / 2) / eaten) * share * 360;
    before += entry.kcal;
    return { entry, angle };
  });
  const largest = new Set([...wanted].sort((a, b) => b.entry.kcal - a.entry.kcal).slice(0, max));
  const kept = wanted.filter((w) => largest.has(w));

  // With i gaps taken off, "far enough apart" becomes "never decreasing", so averaging neighbours that are out of order solves it.
  const groups: { mean: number; size: number }[] = [];
  kept.forEach(({ angle }, i) => {
    let group = { mean: angle - i * gap, size: 1 };
    for (let last = groups.at(-1); last && last.mean > group.mean; last = groups.at(-1)) {
      groups.pop();
      const size = last.size + group.size;
      group = { mean: (last.mean * last.size + group.mean * group.size) / size, size };
    }
    groups.push(group);
  });
  // Stay between the top and one gap short of it, so the last never lands on the first.
  const highest = 360 - gap * kept.length;
  const starts = groups.flatMap(({ mean, size }) => Array<number>(size).fill(Math.max(0, Math.min(highest, mean))));
  return kept.map(({ entry }, i) => ({ entry, angle: (starts[i] ?? 0) + i * gap }));
}

/** Entries whose sticker has already popped in, so coming back to this screen is calm. */
const popped = new Set<string>();

/** The elements in `box` that stand for an entry, by entry id. */
export function entryElements(box: HTMLElement): Map<string, HTMLElement> {
  return new Map([...box.querySelectorAll<HTMLElement>('[data-entry]')].map((el) => [el.dataset.entry!, el]));
}

/** Leaves a lifeless copy of a removed element in `box` for a moment, so it peels away while the real list has already moved on. */
export function peelAway(removed: HTMLElement, box: HTMLElement, moving = (copy: HTMLElement) => copy) {
  if (reducedMotion()) return;
  const copy = removed.cloneNode(true) as HTMLElement;
  delete copy.dataset.entry;
  copy.classList.remove('rise');
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  box.append(copy);
  // Matches --time-leave and --ease-in. The end is held only until the copy is gone.
  const leaving = moving(copy).animate(
    [{ transform: 'none', opacity: 1 }, { opacity: 0, offset: 0.8 }, { transform: 'translate(10px, -14px) rotate(4deg)', opacity: 0 }],
    { duration: 180, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)', fill: 'forwards' },
  );
  leaving.onfinish = leaving.oncancel = () => copy.remove();
}

/** Milliseconds until the sweeping arc, on its way between two shares of the ring, reaches `angle`. */
function arrival(angle: number, from: number, to: number): number {
  const way = Math.min(1, Math.max(0, (angle / 360 - from) / (to - from)));
  return Math.min(240, 500 * (1 - Math.cbrt(1 - way)));
}

function RingSticker({ entry, angle, delay }: Placed & { delay: number }) {
  // Fixed when the sticker appears: a later change would restart or shift its landing.
  const [landing] = useState(() => (popped.has(entry.id) ? undefined : ({ '--delay': `${Math.round(delay)}ms` } as CSSProperties)));
  useEffect(() => { popped.add(entry.id); }, [entry.id]);
  return (
    <span className="dial-spot" data-entry={entry.id} style={{ '--angle': `${angle}deg` } as CSSProperties}>
      <span className="dial-upright">
        <span className={landing ? 'dial-sticker dial-sticker-new' : 'dial-sticker'} style={landing}><Sticker emoji={entryEmoji(entry)} /></span>
      </span>
    </span>
  );
}

interface FillProps { summary: DaySummary; entries: LogEntry[]; past: boolean; first: boolean }

/** What one day puts on the ring. Mounted anew for each day, so nothing sweeps or counts between days. */
function Fill({ summary, entries, past, first }: FillProps) {
  const available = summary.remaining + summary.eaten;
  const share = summary.eaten > 0 ? Math.min(1, available > 0 ? summary.eaten / available : 1) : 0;
  const placed = placeStickers(entries, share);
  const box = useRef<HTMLDivElement>(null);
  const last = useRef<{ share: number; stickers: Map<string, HTMLElement> }>(undefined);
  const from = last.current?.share ?? (first ? 0 : share);

  useLayoutEffect(() => {
    if (!box.current) return;
    // Settles the styles, or a food logged just before this screen opened could skip its sweep.
    if (!last.current) box.current.getBoundingClientRect();
    const stickers = entryElements(box.current);
    for (const [id, sticker] of last.current?.stickers ?? []) {
      if (stickers.has(id)) continue;
      popped.delete(id); // Lands again if it is restored.
      peelAway(sticker, box.current, (copy) => copy.querySelector<HTMLElement>('.dial-sticker .sticker') ?? copy);
    }
    last.current = { share, stickers };
  });

  return (
    <>
      <svg viewBox="0 0 200 200" aria-hidden="true">
        {/* Always present, so the first food of the day sweeps in too. */}
        <circle
          className={`dial-arc ${share > 0 ? '' : 'dial-arc-empty'} ${first ? 'dial-arc-first' : 'fade'}`}
          cx="100" cy="100" r="84" transform="rotate(-90 100 100)"
          pathLength={100} strokeDasharray="100 200" strokeDashoffset={100 * (1 - share)}
        />
      </svg>
      <div ref={box} className={first ? 'dial-foods' : 'dial-foods fade'} aria-hidden="true">
        {placed.map((p, i) => (
          <RingSticker key={p.entry.id} {...p} delay={share > from ? arrival(p.angle, from, share) : last.current ? 0 : i * 35} />
        ))}
      </div>
      <Reading remaining={Math.round(summary.remaining)} from={first ? Math.max(0, summary.remaining < 0 ? 0 : available) : undefined} past={past} />
    </>
  );
}

function Reading({ remaining, from, past }: { remaining: number; from?: number; past: boolean }) {
  const running = useCount(remaining, from);
  // The words fit the final value. Until the count crosses zero to that side, it reads 0.
  const shown = Math.max(0, remaining < 0 ? -running : running);
  return (
    <p className="dial-reading fade">
      <span className={Math.max(shown, Math.abs(remaining)) >= 10_000 ? 'dial-number dial-number-long' : 'dial-number'}>{formatWhole(shown)}</span>{' '}
      <span className="dial-label">{remaining < 0 ? 'kcal over target' : past ? 'kcal under target' : 'kcal left'}</span>
    </p>
  );
}

interface DialProps {
  date: string; summary: DaySummary | undefined; entries?: LogEntry[]; past?: boolean;
  /** The app was just opened: the ring fills from empty. */
  first?: boolean;
}

/** Calories left in the middle, the share already eaten on the ring, and the foods that filled it. */
export function Dial({ date, summary, entries = [], past = false, first = false }: DialProps) {
  return (
    <div className="dial" aria-busy={!summary}>
      <svg viewBox="0 0 200 200" aria-hidden="true"><circle className="dial-track" cx="100" cy="100" r="84" /></svg>
      {summary && <Fill key={date} summary={summary} entries={entries} past={past} first={first} />}
    </div>
  );
}
