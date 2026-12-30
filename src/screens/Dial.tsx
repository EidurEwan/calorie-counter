import { useMemo, useRef } from 'react';
import type { DaySummary, LogEntry } from '../types';
import { entryEmoji } from '../lib/emoji';
import { formatWhole } from '../ui';
import { Goo, useSize } from '../ui/Goo';
import { useCount, useTween } from '../ui/motion';
import { archShapes, layoutArch, mixArch, onArch, STAGE, TRACK, type Arch } from './arch';

const EMPTY: Arch = { end: 0, balls: [] };
const MOVE_MS = 640;
/** White around the emoji, inside its ball. */
const RIM = 4;
const TRACK_PATH = 'M41 162A134 134 0 0 1 309 162';

interface FillProps { summary: DaySummary; entries: LogEntry[]; past: boolean; first: boolean; held: boolean }

/** What one day puts on the arch. Mounted anew for each day, so nothing moves or counts between days. */
function Fill({ summary, entries, past, first, held }: FillProps) {
  const available = summary.remaining + summary.eaten;
  const target = useMemo(() => (held ? EMPTY : layoutArch(entries, available)), [entries, available, held]);
  const key = [target.end.toFixed(1), ...target.balls.map((b) => `${b.id}:${b.at.toFixed(1)}:${b.r.toFixed(1)}`)].join('|');
  const arch = useTween(target, key, mixArch, MOVE_MS, first && !held ? EMPTY : undefined);

  // A deleted food keeps its emoji until its ball is gone.
  const emoji = useRef(new Map<string, string>());
  for (const e of entries) emoji.current.set(e.id, entryEmoji(e));

  return (
    <>
      <div className={first ? 'dial-chain' : 'dial-chain fade'} aria-hidden="true">
        <Goo className="goo-data" fill="var(--accent)" k={20} deps={[arch]} shapes={() => archShapes(arch)} />
        {arch.balls.map(({ id, at, r, hang }) => {
          const inner = r - RIM;
          if (inner < 2) return null;
          const [x, y] = onArch(at, hang);
          return (
            <span key={id} className="dial-ball" style={{ left: x - inner, top: y - inner, width: 2 * inner, height: 2 * inner, fontSize: inner * 1.12 }}>
              <span className="emoji">{emoji.current.get(id)}</span>
            </span>
          );
        })}
      </div>
      <Reading remaining={Math.round(summary.remaining)} from={first ? Math.max(0, summary.remaining < 0 ? 0 : available) : undefined} past={past} held={held} />
    </>
  );
}

function Reading({ remaining, from, past, held }: { remaining: number; from?: number; past: boolean; held: boolean }) {
  const running = useCount(held && from !== undefined ? from : remaining, from);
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
  /** The app was just opened: the arch fills from empty. */
  first?: boolean;
  /** It stays empty for now, because the splash still covers it. */
  held?: boolean;
}

/** Calories left under an arch, which fills with one ball per food. */
export function Dial({ date, summary, entries = [], past = false, first = false, held = false }: DialProps) {
  const box = useRef<HTMLDivElement>(null);
  const width = useSize(box)?.w ?? STAGE.w;
  return (
    <div ref={box} className="dial" aria-busy={!summary}>
      <div className="dial-stage" style={{ width: STAGE.w, height: STAGE.h, transform: `scale(${width / STAGE.w})` }}>
        <svg viewBox={`0 0 ${STAGE.w} ${STAGE.h}`} aria-hidden="true"><path className="dial-track" d={TRACK_PATH} strokeWidth={2 * TRACK} /></svg>
        {summary && <Fill key={date} summary={summary} entries={entries} past={past} first={first} held={held} />}
      </div>
    </div>
  );
}
