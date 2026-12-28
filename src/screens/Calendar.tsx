import { useCallback, useEffect, useRef, useState } from 'react';
import type { Profile, Target } from '../types';
import { daysIn, leadingBlanks, monthStats, shiftMonth, type DayStatus, type MonthStats } from '../lib/consistency';
import { entriesBetween, firstEntryDate } from '../lib/db';
import { Button, formatWhole } from '../ui';
import { Sticker } from '../ui/Emoji';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const longDay = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

interface Props { profile: Profile; targets: Target[]; today: string; start: string; onOpen(date: string): void }

export function Calendar({ profile, targets, today, start, onOpen }: Props) {
  const [month, setMonth] = useState(start.slice(0, 7));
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
        if (current) setFailed(true);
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
          <Button className="icon-btn" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><Chevron left /></Button>
          <h2 aria-live="polite">{title}</h2>
          <Button className="icon-btn" aria-label="Next month" disabled={month >= today.slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))}><Chevron /></Button>
        </div>

        {failed && (
          <div role="alert" className="notice">
            <p>This month couldn’t be loaded.</p>
            <Button variant="quiet" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
          </div>
        )}

        <div className="month" aria-busy={!stats}>
          {WEEKDAYS.map((d) => <span key={d} className="weekday" aria-hidden="true">{d}</span>)}
          {daysIn(month).map((date, i) => (
            <DayButton
              key={date} date={date} status={statusOf(date)} today={today}
              column={i === 0 ? leadingBlanks(month) + 1 : undefined} onOpen={onOpen}
            />
          ))}
        </div>

        <ul className="legend">
          <li><span className="day-mark near" aria-hidden="true" />Logged, within 10% of target</li>
          <li><span className="day-mark logged" aria-hidden="true" />Logged</li>
        </ul>
      </div>

      {stats && <Summary stats={stats} />}
      <p className="hint">Open any day to see it, or to add something you missed.</p>
    </main>
  );
}

function DayButton({ date, status, today, column, onOpen }: {
  date: string; status: DayStatus | undefined; today: string; column: number | undefined; onOpen(date: string): void;
}) {
  const future = date > today;
  // Today is still changing, so it is only ever shown as logged.
  const near = status?.nearTarget && date < today;
  const state = near ? 'near' : status?.logged ? 'logged' : '';
  const spoken = near ? ', logged, within 10% of target' : status?.logged ? ', logged' : future ? '' : ', nothing logged';
  return (
    <button
      type="button" className={`day ${state}`} disabled={future} aria-current={date === today ? 'date' : undefined}
      aria-label={`${longDay(date)}${spoken}`} style={column ? { gridColumnStart: column } : undefined}
      onClick={() => onOpen(date)}
    >
      <span className={`day-mark ${state}`}>{Number(date.slice(8))}</span>
    </button>
  );
}

function Summary({ stats }: { stats: MonthStats }) {
  if (stats.logged === 0) return <p className="hint">Nothing logged this month.</p>;
  const { logged, possible, finished, nearTarget, proteinMet, averageKcal } = stats;
  return (
    <section className="month-summary">
      <p className="month-lead"><strong>{logged}</strong> of {possible} {possible === 1 ? 'day' : 'days'} logged</p>
      <div className="month-track" aria-hidden="true"><div className="month-fill" style={{ width: `${Math.min(1, logged / possible) * 100}%` }} /></div>
      {finished > 0 ? (
        <dl className="month-figures">
          <div className="month-figure month-figure-near"><dt><span className="day-mark near" aria-hidden="true" />Within 10% of target</dt><dd>{nearTarget} of {finished}</dd></div>
          <div className="month-figure month-figure-protein"><dt><Sticker emoji="🍗" />Protein goal reached</dt><dd>{proteinMet} of {finished}</dd></div>
          {averageKcal !== undefined && <div className="month-figure month-figure-eaten"><dt><Sticker emoji="🔥" />Average eaten</dt><dd>{formatWhole(averageKcal)} <span>kcal</span></dd></div>}
        </dl>
      ) : (
        <p className="hint">Target and protein results appear once a logged day is over.</p>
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
