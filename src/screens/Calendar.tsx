import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Profile, Target } from '../types';
import { daysIn, leadingBlanks, monthStats, shiftMonth, type DayStatus, type MonthStats } from '../lib/consistency';
import { entriesBetween, firstEntryDate } from '../lib/db';
import { Button, formatWhole } from '../ui';
import { Sticker } from '../ui/Emoji';
import { Fused, Goo, Wave } from '../ui/Goo';
import { part } from '../ui/liquid';
import { circle, melt } from '../ui/metaballs';
import { popOut, step, useCount } from '../ui/motion';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Matches the .day height in calendar.css. */
const ROW = 58;
/** The radius of a day that ate exactly what it could, in a month this wide. Matches .day-ring in calendar.css. */
const onTarget = (w: number) => Math.min(22, 0.42 * (w / 7));
const longDay = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

interface Props { profile: Profile; targets: Target[]; today: string; start: string; onOpen(date: string): void }

export function Calendar({ profile, targets, today, start, onOpen }: Props) {
  // The side a new month slides in from. Empty for the month the screen opened on.
  const [{ month, turn }, setView] = useState<{ month: string; turn: '' | 'earlier' | 'later' }>({ month: start.slice(0, 7), turn: '' });
  const [loaded, setLoaded] = useState<{ month: string; stats: MonthStats }>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** The day named under the month. */
  const [picked, setPicked] = useState(start);
  const heading = useRef<HTMLHeadingElement>(null);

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
  const turnTo = (n: -1 | 1) => {
    const to = shiftMonth(month, n);
    setView({ month: to, turn: n < 0 ? 'earlier' : 'later' });
    const last = daysIn(to).at(-1)!;
    setPicked(last < today ? last : today);
  };
  const title = new Date(`${month}-01T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  return (
    <main className="page calendar">
      <div className="calendar-sheet">
        <Wave color="var(--fat)" shape="b" whiteTop />
        <h1 ref={heading} tabIndex={-1}>Calendar</h1>

        <div className="month-nav">
          <Button className="icon-btn" aria-label="Previous month" onClick={() => turnTo(-1)}><Chevron left /></Button>
          <h2 aria-live="polite"><span key={month} className={`month-name ${turn}`}>{title}</span></h2>
          <Button className="icon-btn" aria-label="Next month" disabled={month >= today.slice(0, 7)} onClick={() => turnTo(1)}><Chevron /></Button>
        </div>

        {failed && (
          <div role="alert" className="notice">
            <p>This month couldn’t be loaded.</p>
            <Button variant="quiet" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
          </div>
        )}

        <div>
          <div className="weekdays" aria-hidden="true">{WEEKDAYS.map((d) => <span key={d}>{d}</span>)}</div>
          <div key={month} className={`month ${turn}`} aria-busy={!stats}>
            {stats && <Weeks days={stats.days} blanks={leadingBlanks(month)} today={today} picked={picked} />}
            {daysIn(month).map((date, i) => (
              <DayButton
                key={date} date={date} status={statusOf(date)} today={today} cell={leadingBlanks(month) + i}
                picked={date === picked} onPick={setPicked}
              />
            ))}
          </div>
        </div>

        <ul className="legend">
          <li><span className="key key-near" aria-hidden="true" />Within 10%</li>
          <li><span className="key key-logged" aria-hidden="true" />Logged</li>
          <li><span className="key key-target" aria-hidden="true" />Target size</li>
        </ul>
      </div>

      <section className="picked-day" aria-label="Chosen day">
        <p aria-live="polite">
          <strong>{longDay(picked)}</strong>
          <span>{stats ? describe(statusOf(picked), picked === today) : ' '}</span>
        </p>
        <Button variant="primary" onClick={() => onOpen(picked)}>Open day</Button>
      </section>

      {/* The last month's figures stay until the new ones are read, so they count across instead of blinking. */}
      {loaded && <Summary stats={loaded.stats} />}
    </main>
  );
}

function describe(day: DayStatus | undefined, isToday: boolean): string {
  if (!day?.logged) return 'Nothing logged';
  const eaten = `${formatWhole(day.eaten)} kcal`;
  if (isToday) return `${eaten} so far`;
  const off = Math.round(day.remaining);
  return off === 0 ? `${eaten}, right on target` : `${eaten}, ${formatWhole(Math.abs(off))} ${off < 0 ? 'over' : 'under'}`;
}

/** Today is still changing, so it is only ever shown as logged. */
const isNear = (day: DayStatus, today: string) => day.nearTarget && day.date < today;

/** A ball for each logged day, as wide as what was eaten. Days in a row melt into a streak. */
function Weeks({ days, blanks, today, picked }: { days: DayStatus[]; blanks: number; today: string; picked: string }) {
  const arrived = useRef(false);
  useEffect(() => { arrived.current = true; }, []);
  return Array.from({ length: Math.ceil((blanks + days.length) / 7) }, (_, week) => {
    const logged = days.flatMap((day, i) => {
      const cell = blanks + i;
      if (!day.logged || Math.floor(cell / 7) !== week) return [];
      const available = day.eaten + day.remaining;
      const share = available > 0 ? day.eaten / available : 2;
      return [{ day, column: cell % 7, size: Math.max(0.73, Math.min(1.23, share)) }];
    });
    if (logged.length === 0) return null;
    const middle = (w: number, column: number) => ((column + 0.5) * w) / 7;
    const chosen = logged.find(({ day }) => day.date === picked)?.column;
    return (
      <Goo
        key={week} className="week goo-data" k={26} grid={3} deps={[days]} style={{ top: week * ROW, height: ROW }}
        run={{ key: `${chosen}`, ms: arrived.current ? 360 : 460, delay: arrived.current ? 0 : week * 40 }}
        shapes={(w, _h, t, first) => logged.map(({ column, size }) => {
          const r = size * onTarget(w);
          // Drops land across the week and melt into their neighbours. Later, the chosen one swells for a moment.
          if (first) return circle(middle(w, column), ROW / 2, r * popOut(part(t, column * 0.06, 0.64 + column * 0.06)));
          return circle(middle(w, column), ROW / 2, r + (column === chosen ? 6 * Math.sin(Math.PI * t) * (1 - t) : 0));
        })}
        fill={(w) => melt('to right', logged.map(({ day, column }) => ({
          color: isNear(day, today) ? 'var(--main)' : 'var(--logged)', from: middle(w, column) - onTarget(w), to: middle(w, column) + onTarget(w),
        })))}
      />
    );
  });
}

function DayButton({ date, status, today, cell, picked, onPick }: {
  date: string; status: DayStatus | undefined; today: string; /** Place in the month's grid, from 0. */ cell: number;
  picked: boolean; onPick(date: string): void;
}) {
  const future = date > today;
  const near = status !== undefined && isNear(status, today);
  const spoken = near ? ', logged, within 10% of target' : status?.logged ? ', logged' : future ? '' : ', nothing logged';
  const number = Number(date.slice(8));
  const style = { gridColumnStart: number === 1 ? (cell % 7) + 1 : undefined } as CSSProperties;
  return (
    <button
      type="button" className={near ? 'day day-near' : 'day'} disabled={future} aria-current={date === today ? 'date' : undefined}
      aria-pressed={picked} aria-label={`${longDay(date)}${spoken}`} style={style}
      onClick={() => onPick(date)}
    >
      {!future && <span className="day-ring" />}
      <span>{number}</span>
      {near && <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" className="icon day-tick"><path d="m5 13 4.5 4.5L19 7.5" /></svg>}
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
      {finished > 0 ? (
        <>
          <div className="rise" style={step(1)}>
            <Fused as="dl" className="month-duo" cols={[1, 1.06]} fills={['var(--main)', 'var(--move)']}>
              <div><dt>Within 10%</dt><dd><Count value={nearTarget} /> <span>of {finished}</span></dd></div>
              <div><dt>Average eaten</dt><dd><Count value={averageKcal ?? 0} /> <span>kcal</span></dd></div>
            </Fused>
          </div>
          <dl className="month-protein rise" style={step(2)}><dt><Sticker emoji="🍗" tone="protein" />Protein goal reached</dt><dd><Count value={proteinMet} /> <span>of {finished}</span></dd></dl>
        </>
      ) : (
        <p className="hint rise" style={step(1)}>Target and protein results appear once a logged day is over.</p>
      )}
    </section>
  );
}

function Chevron({ left }: { left?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="icon">
      <path d={left ? 'M14.5 5.5 8 12l6.5 6.5' : 'M9.5 5.5 16 12l-6.5 6.5'} />
    </svg>
  );
}
