import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Profile, Target } from '../types';
import { daysIn, leadingBlanks, monthStats, shiftMonth, type DayStatus, type MonthStats } from '../lib/consistency';
import { entriesBetween, firstEntryDate } from '../lib/db';
import { Button, formatWhole } from '../ui';
import { Sticker } from '../ui/Emoji';
import { step, useCount } from '../ui/motion';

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
          <div key={month} className={`month ${turn}`} aria-busy={!stats}>
            {daysIn(month).map((date, i) => (
              <DayButton key={date} date={date} status={statusOf(date)} today={today} cell={leadingBlanks(month) + i} onOpen={onOpen} />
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

function DayButton({ date, status, today, cell, onOpen }: {
  date: string; status: DayStatus | undefined; today: string; /** Place in the month's grid, from 0. */ cell: number; onOpen(date: string): void;
}) {
  const future = date > today;
  // Today is still changing, so it is only ever shown as logged.
  const near = status?.nearTarget && date < today;
  const state = near ? 'near' : status?.logged ? 'logged' : '';
  const spoken = near ? ', logged, within 10% of target' : status?.logged ? ', logged' : future ? '' : ', nothing logged';
  const number = Number(date.slice(8));
  const column = cell % 7;
  // Stickers are placed in a diagonal wave from the top left.
  const style = { '--wave': column + Math.floor(cell / 7), gridColumnStart: number === 1 ? column + 1 : undefined } as CSSProperties;
  return (
    <button
      type="button" className="day" disabled={future} aria-current={date === today ? 'date' : undefined}
      aria-label={`${longDay(date)}${spoken}`} style={style}
      onClick={() => onOpen(date)}
    >
      {/* The empty ring stays visible until the sticker lands on it. */}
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
      <div className="month-track rise" aria-hidden="true"><div className="month-fill" style={{ width: `${Math.min(1, logged / possible) * 100}%` }} /></div>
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

function Chevron({ left }: { left?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="icon">
      <path d={left ? 'M14.5 5.5 8 12l6.5 6.5' : 'M9.5 5.5 16 12l-6.5 6.5'} />
    </svg>
  );
}
