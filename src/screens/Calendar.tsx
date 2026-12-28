import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import type { Profile, Target } from '../types';
import { daysIn, leadingBlanks, monthStats, shiftMonth, type DayStatus, type MonthStats } from '../lib/consistency';
import { entriesBetween, firstEntryDate } from '../lib/db';
import { Button, formatWhole } from '../ui';
import { Sticker } from '../ui/Emoji';
import { gooPath, mix, neck, part, run, smooth, type Ball } from '../ui/goo';
import { easeOut, reducedMotion, step, useCount } from '../ui/motion';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const longDay = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

interface Props { profile: Profile; targets: Target[]; today: string; start: string; onOpen(date: string): void }

export function Calendar({ profile, targets, today, start, onOpen }: Props) {
  // The side a new month slides in from. Empty for the month the screen opened on.
  const [{ month, turn }, setView] = useState<{ month: string; turn: '' | 'earlier' | 'later' }>({ month: start.slice(0, 7), turn: '' });
  const [loaded, setLoaded] = useState<{ month: string; stats: MonthStats }>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const pressed = useRef<Press>(undefined);

  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus();
  }, []);

  useEffect(() => {
    let current = true;
    setFailed(false);
    Promise.all([entriesBetween(`${month}-01`, daysIn(month).at(-1)!), firstEntryDate()]).then(
      ([entries, first]) => {
        if (current) setLoaded({ month, stats: monthStats(month, entries, targets, profile, today, first) });
      },
      (e: unknown) => {
        console.error(e);
        if (!current) return;
        setFailed(true);
        // The figures of another month must not stay under this one's name.
        setLoaded((l) => (l?.month === month ? l : undefined));
      },
    );
    return () => { current = false; };
  }, [month, targets, profile, today, attempt]);

  const stats = loaded?.month === month ? loaded.stats : undefined;
  const statusOf = useCallback((date: string) => stats?.days.find((d) => d.date === date), [stats]);
  const ready = stats !== undefined;
  const blanks = leadingBlanks(month);

  // Once for each month shown, as soon as its days are known. Later refreshes don't land again.
  useLayoutEffect(() => (ready && grid.current ? land(grid.current, blanks, turn) : undefined), [ready, blanks, month, turn]);
  useEffect(() => () => pressed.current?.remove(), []);

  const press = (e: PointerEvent) => {
    pressed.current?.remove();
    const day = (e.target as Element).closest<HTMLElement>('.day:enabled');
    pressed.current = day && e.button === 0 && !reducedMotion() ? swell(day, e.clientX, e.clientY) : undefined;
  };
  const release = () => { pressed.current?.release(); pressed.current = undefined; };

  const title = new Date(`${month}-01T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  return (
    <main className="page calendar">
      <div className="calendar-sheet">
        <h1 ref={heading} tabIndex={-1}>Calendar</h1>

        <div className="month-nav">
          <Button className="icon-btn" aria-label="Previous month" onClick={() => setView({ month: shiftMonth(month, -1), turn: 'earlier' })}><Chevron left /></Button>
          <h2 aria-live="polite"><span key={month} className={`month-name ${turn}`}>{title}</span></h2>
          <Button className="icon-btn" aria-label="Next month" disabled={month >= today.slice(0, 7)} onClick={() => setView({ month: shiftMonth(month, 1), turn: 'later' })}><Chevron /></Button>
        </div>

        {failed && (
          <div role="alert" className="notice">
            <p>This month couldn’t be loaded.</p>
            <Button variant="quiet" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
          </div>
        )}

        <div>
          <div className="weekdays" aria-hidden="true">{WEEKDAYS.map((d) => <span key={d}>{d}</span>)}</div>
          <div
            key={month} ref={grid} className={`month ${turn}`} aria-busy={!stats}
            onPointerDown={press} onPointerUp={release} onPointerCancel={release} onPointerLeave={release}
          >
            {daysIn(month).map((date, i) => (
              <DayButton key={date} date={date} status={statusOf(date)} today={today} column={i === 0 ? blanks + 1 : undefined} onOpen={onOpen} />
            ))}
          </div>
        </div>

        <ul className="legend">
          <li><span className="day-mark near" aria-hidden="true" />Logged, within 10% of target</li>
          <li><span className="day-mark logged" aria-hidden="true" />Logged</li>
        </ul>
      </div>

      {/* The last month's figures stay until the new ones are read, so they count across instead of blinking. */}
      {loaded && <Summary stats={loaded.stats} />}
      <p className="hint rise" style={step(4)}>Open any day to see it, or to add something you missed.</p>
    </main>
  );
}

function DayButton({ date, status, today, column, onOpen }: {
  date: string; status: DayStatus | undefined; today: string; /** Only the 1st needs one, the rest follow. */ column: number | undefined; onOpen(date: string): void;
}) {
  const future = date > today;
  // Today is still changing, so it is only ever shown as logged.
  const near = status?.nearTarget && date < today;
  const state = near ? 'near' : status?.logged ? 'logged' : '';
  const spoken = near ? ', logged, within 10% of target' : status?.logged ? ', logged' : future ? '' : ', nothing logged';
  const number = Number(date.slice(8));
  return (
    <button
      type="button" className="day" disabled={future} aria-current={date === today ? 'date' : undefined}
      aria-label={`${longDay(date)}${spoken}`} style={{ gridColumnStart: column }}
      onClick={() => onOpen(date)}
    >
      {/* While the month lands, the empty ring stays visible until liquid covers it. See land(). */}
      <span className={`day-mark ${state && 'covered'}`}>{number}</span>
      {state && <span className={`day-mark ${state}`}>{number}</span>}
    </button>
  );
}

function Summary({ stats }: { stats: MonthStats }) {
  return stats.logged === 0 ? <p className="hint rise">Nothing logged this month.</p> : <Figures stats={stats} />;
}

/** Counts up from zero when it appears, then from the old value to the new one. */
function Count({ value }: { value: number }) {
  return <>{formatWhole(useCount(value, 0))}</>;
}

function Figures({ stats }: { stats: MonthStats }) {
  const { logged, possible, finished, nearTarget, proteinMet, averageKcal } = stats;
  return (
    <section className="month-summary">
      <p className="month-lead rise"><strong><Count value={logged} /></strong> of {possible} {possible === 1 ? 'day' : 'days'} logged</p>
      <Track share={Math.min(1, logged / possible)} />
      {finished > 0 ? (
        <dl className="month-figures">
          <div className="month-figure month-figure-near rise" style={step(1)}><dt><span className="day-mark near" aria-hidden="true" />Within 10% of target</dt><dd><Count value={nearTarget} /> of {finished}</dd></div>
          <div className="month-figure month-figure-protein rise" style={step(2)}><dt><Sticker emoji="🍗" />Protein goal reached</dt><dd><Count value={proteinMet} /> of {finished}</dd></div>
          {averageKcal !== undefined && <div className="month-figure month-figure-eaten rise" style={step(3)}><dt><Sticker emoji="🔥" />Average eaten</dt><dd><Count value={averageKcal} /> <span>kcal</span></dd></div>}
        </dl>
      ) : (
        <p className="hint rise" style={step(1)}>Target and protein results appear once a logged day is over.</p>
      )}
    </section>
  );
}

/** The part of the month that is logged. Its front runs ahead as a drop, and the bar catches up with it. */
function Track({ share }: { share: number }) {
  const track = useRef<HTMLDivElement>(null);
  const shown = useRef(0);
  useLayoutEffect(() => {
    const fill = track.current?.firstElementChild as HTMLElement | null;
    if (!track.current || !fill) return;
    const from = shown.current, to = fill.offsetWidth, r = fill.offsetHeight / 2;
    const layer = liquid(track.current, 'var(--lime)');
    fill.style.opacity = '0';
    const finish = () => { layer.remove(); fill.style.opacity = ''; };
    const stop = run(500, (t) => {
      shown.current = mix(from, to, easeOut(t));
      layer.paths[0]!.setAttribute('d', pour(from, to, r, t));
    }, finish);
    return () => { stop(); finish(); };
  }, [share]);
  return <div ref={track} className="month-track rise" aria-hidden="true"><div className="month-fill" style={{ width: `${share * 100}%` }} /></div>;
}

/** An empty drawing behind the contents of `host`, with a path for each colour. */
export function liquid(host: Element, ...colors: string[]) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'liquid');
  svg.setAttribute('aria-hidden', 'true');
  const paths = colors.map((color) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.style.fill = color;
    svg.append(path);
    return path;
  });
  host.prepend(svg);
  return { svg, paths, remove: () => svg.remove() };
}

/** A bar of height 2r going from one width to another behind a drop. Its track must clip the left end. */
export function pour(from: number, to: number, r: number, t: number): string {
  const width = mix(from, to, easeOut(t));
  const lead = 3.4 * r * smooth(part(t, 0, 0.25)) * (to >= from ? 1 : 1 - part(t, 0.5, 0.95));
  const front = width + Math.min((to >= from ? to : from) - width, lead);
  const end: Ball = { x: width - r, y: r, r };
  const drop: Ball = { x: front - r * 0.7, y: r, r: r * 0.7 };
  // Drawn in the direction of the balls, or overlaps would become holes.
  return `M${end.x} 0H${-3 * r}V${2 * r}H${end.x}a${r} ${r} 0 0 0 0 ${-2 * r}Z${gooPath([drop])}${neck(end, drop, r * 3.4)}`;
}

/** How large a landing sticker is, next to its size at rest: it wells up, lets go of its neighbours and settles. */
function landingSize(t: number, near: boolean): number {
  const most = near ? 1.14 : 1.27;
  if (t < 0.5) return most * easeOut(part(t, 0, 0.42));
  // The scalloped sticker is already in place by the end: the liquid only drains from between its points.
  if (near) return mix(most, 0.78, smooth(part(t, 0.5, 1)));
  return t < 0.84 ? mix(most, 0.93, smooth(part(t, 0.5, 0.84))) : mix(0.93, 1, smooth(part(t, 0.84, 1)));
}

/**
 * The month's stickers land as liquid, in a diagonal wave from the side of the arrow. Neighbours of one colour
 * hang together at first, then part, so that nothing joins days once they rest. Returns a function that ends it.
 */
function land(month: HTMLElement, blanks: number, turn: string): () => void {
  if (reducedMotion()) return () => undefined;
  const layer = liquid(month, '#fff', 'var(--lime)');
  const origin = layer.svg.getBoundingClientRect();
  const days = [...month.querySelectorAll('.day')].flatMap((day, i) => {
    const ring = day.querySelector<HTMLElement>('.covered'), mark = ring?.nextElementSibling as HTMLElement | null | undefined;
    if (!ring || !mark) return [];
    const box = mark.getBoundingClientRect();
    const column = (blanks + i) % 7, row = Math.floor((blanks + i) / 7);
    return [{
      ring, mark, column, row, near: mark.classList.contains('near'), wave: row + (turn === 'later' ? 6 - column : column),
      x: box.left + box.width / 2 - origin.left, y: box.top + box.height / 2 - origin.top, r: Math.max(box.width, box.height) / 2,
      stage: -1,
    }];
  });
  if (days.length === 0) { layer.remove(); return () => undefined; }
  const pairs = days.flatMap((a, i) => days.flatMap((b, j): [number, number][] =>
    a.near === b.near && ((a.row === b.row && b.column === a.column + 1) || (a.column === b.column && b.row === a.row + 1)) ? [[i, j]] : []));

  const [each, gap] = turn ? [300, 9] : [400, 16];
  const first = Math.min(...days.map((d) => d.wave));
  const total = each + gap * (Math.max(...days.map((d) => d.wave)) - first);

  const finish = () => {
    layer.remove();
    for (const { ring, mark } of days) { ring.style.opacity = ''; mark.style.opacity = ''; mark.style.background = ''; }
  };
  const stop = run(total, (t) => {
    const times = days.map((d) => part(t * total, gap * (d.wave - first), gap * (d.wave - first) + each));
    const balls = days.map((d, i): Ball => {
      const time = times[i]!, size = landingSize(time, d.near);
      // 0: ring and number. 1: number on liquid. 2: the real sticker, laid over liquid of the same size and colour.
      const stage = time < 0.5 && size < 1 ? 0 : (d.near ? time > 0.5 && size <= 1 : time === 1) ? 2 : 1;
      if (stage !== d.stage) {
        d.stage = stage;
        d.ring.style.opacity = stage === 0 ? '1' : '';
        d.mark.style.opacity = stage === 0 ? '0' : '';
        d.mark.style.background = stage === 1 ? 'none' : '';
      }
      return { x: d.x, y: d.y, r: time === 1 ? 0 : d.r * size };
    });
    layer.paths.forEach((path, lime) => {
      const own = (i: number) => days[i]!.near === (lime === 1);
      path.setAttribute('d', gooPath(balls.filter((_, i) => own(i)), []) + pairs.map(([i, j]) => {
        if (!own(i)) return '';
        const a = days[i]!, b = days[j]!, apart = Math.hypot(b.x - a.x, b.y - a.y);
        // Only sizeable drops take hold of each other: smaller ones would be joined by hairlines.
        const most = 1.7 * Math.min(balls[i]!.r, balls[j]!.r);
        const reach = mix(most, (apart - a.r - b.r) * 0.6, part(Math.min(times[i]!, times[j]!), 0.5, 0.82));
        return neck(balls[i]!, balls[j]!, reach);
      }).join(''));
    });
  }, finish);
  return () => { stop(); finish(); };
}

interface Press { release(): void; remove(): void }

/** A pressed day swells and bulges towards the finger, until it is let go or its day opens. */
function swell(day: HTMLElement, x: number, y: number): Press {
  const mark = day.querySelector('.day-mark:not(.covered)')!;
  const color = mark.classList.contains('near') ? 'var(--lime)' : mark.classList.contains('logged') ? '#fff' : 'var(--lilac-soft)';
  const box = day.getBoundingClientRect();
  const centre = { x: box.width / 2, y: box.height / 2 };
  const dx = x - box.left - centre.x, dy = y - box.top - centre.y;
  // A press in the middle bulges upwards, where a finger doesn't hide it.
  const angle = Math.hypot(dx, dy) < 5 ? -Math.PI / 2 : Math.atan2(dy, dx);
  const layer = liquid(day, color);
  let level = 0;
  const draw = (to: number) => {
    level = to;
    const out = mix(0, 21, to);
    layer.paths[0]!.setAttribute('d', gooPath([
      { ...centre, r: mix(16, 22, to) },
      { x: centre.x + out * Math.cos(angle), y: centre.y + out * Math.sin(angle), r: mix(6, 9, to) },
    ], undefined, 16));
  };
  let stop = run(140, (t) => draw(easeOut(t)));
  return {
    release() {
      stop();
      const from = level;
      stop = run(200, (t) => draw(from * (1 - smooth(t))), layer.remove);
    },
    remove() { stop(); layer.remove(); },
  };
}

function Chevron({ left }: { left?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="icon">
      <path d={left ? 'M14.5 5.5 8 12l6.5 6.5' : 'M9.5 5.5 16 12l-6.5 6.5'} />
    </svg>
  );
}
