import { useEffect, useState, type CSSProperties } from 'react';
import type { DaySummary, LogEntry } from '../types';
import { entryEmoji } from '../lib/emoji';
import { formatWhole } from '../ui';
import { Sticker } from '../ui/Emoji';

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

function RingSticker({ entry, angle }: Placed) {
  const [isNew] = useState(() => !popped.has(entry.id));
  useEffect(() => { popped.add(entry.id); }, [entry.id]);
  return (
    <span className="dial-spot" style={{ '--angle': `${angle}deg` } as CSSProperties}>
      <span className="dial-upright">
        <span className={isNew ? 'dial-sticker dial-sticker-new' : 'dial-sticker'}><Sticker emoji={entryEmoji(entry)} /></span>
      </span>
    </span>
  );
}

/** Calories left in the middle, the share already eaten on the ring, and the foods that filled it. */
export function Dial({ summary, entries = [], past = false }: { summary: DaySummary | undefined; entries?: LogEntry[]; past?: boolean }) {
  const remaining = Math.round(summary?.remaining ?? 0);
  const available = summary ? summary.remaining + summary.eaten : 0;
  const share = summary && summary.eaten > 0 ? Math.min(1, available > 0 ? summary.eaten / available : 1) : 0;
  return (
    <div className="dial" aria-busy={!summary}>
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <circle className="dial-track" cx="100" cy="100" r="84" />
        {/* Always present, so the first food of the day sweeps in too. */}
        <circle
          className={share > 0 ? 'dial-arc' : 'dial-arc dial-arc-empty'} cx="100" cy="100" r="84" transform="rotate(-90 100 100)"
          pathLength={100} strokeDasharray="100 200" strokeDashoffset={100 * (1 - share)}
        />
      </svg>
      <div className="dial-foods" aria-hidden="true">
        {placeStickers(entries, share).map((p) => <RingSticker key={p.entry.id} {...p} />)}
      </div>
      {summary && (
        <p className="dial-reading">
          <span className={Math.abs(remaining) >= 10_000 ? 'dial-number dial-number-long' : 'dial-number'}>{formatWhole(Math.abs(remaining))}</span>{' '}
          <span className="dial-label">{remaining < 0 ? 'kcal over target' : past ? 'kcal under target' : 'kcal left'}</span>
        </p>
      )}
    </div>
  );
}
