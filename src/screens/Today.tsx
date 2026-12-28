import { useCallback, useEffect, useRef, useState } from 'react';
import type { LogEntry, Profile, Target } from '../types';
import { addDays, average, localDate, macroTotals, proteinFor, summarize, targetFor } from '../lib/calc';
import { entriesBetween, updateEntry } from '../lib/db';
import { ScanFlow } from '../scan/ScanFlow';
import { Button, formatAmount, formatWhole } from '../ui';
import { AddSheet } from './AddSheet';
import { Calendar } from './Calendar';
import { Dial } from './Dial';
import { EditSheet } from './EditSheet';
import { Macros } from './Macros';
import { NavBar } from './NavBar';
import { Nutrients } from './Nutrients';
import { Settings } from './Settings';

const AVERAGE_DAYS = 7;
const TOAST_MS = 10_000;

interface Day { date: string; entries: LogEntry[]; weekAverage?: number }
interface Toast { message: string; action?: { label: string; run(): void } }
type Open = { name: 'scan' | 'add' | 'calendar' | 'settings' | 'nutrients' } | { name: 'edit'; entry: LogEntry };

/** Average of the finished days before `date` that have food logged. Today would drag it down. */
function weekAverage(entries: LogEntry[], date: string): number | undefined {
  const totals = new Map<string, number>();
  for (const e of entries) {
    if (e.kind !== 'exercise' && e.date < date) totals.set(e.date, (totals.get(e.date) ?? 0) + e.kcal);
  }
  return average([...totals.values()]);
}

/** Today's date, kept right across midnight and after the phone wakes the app. */
function useToday(onReturn: () => void): string {
  const [date, setDate] = useState(() => localDate());
  useEffect(() => {
    const check = () => setDate(localDate());
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      check();
      onReturn();
    };
    const timer = setInterval(check, 15_000);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pageshow', back);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('pageshow', back);
    };
  }, [onReturn]);
  return date;
}

interface TodayProps { profile: Profile; targets: Target[]; onChanged(): Promise<void> }

/** The day view: today, or an earlier day opened from the calendar. */
export function Today({ profile, targets, onChanged }: TodayProps) {
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const today = useToday(refresh);
  const [viewed, setViewed] = useState<string>();
  const date = viewed ?? today;
  const past = date < today;
  const [day, setDay] = useState<Day>();
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Open>();
  const [toast, setToast] = useState<Toast>();
  const undoing = useRef(false);
  const showAverage = profile.goal === 'maintain' && !past;

  useEffect(() => {
    let current = true;
    entriesBetween(showAverage ? addDays(date, -AVERAGE_DAYS) : date, date).then(
      (all) => {
        if (!current) return;
        setDay({ date, entries: all.filter((e) => e.date === date), weekAverage: weekAverage(all, date) });
        setFailed(false);
      },
      (e: unknown) => {
        console.error(e);
        if (current) setFailed(true);
      },
    );
    return () => { current = false; };
  }, [date, version, showAverage]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const close = () => setOpen(undefined);
  const finish = () => { close(); refresh(); };

  async function restore(entry: LogEntry) {
    if (undoing.current) return;
    undoing.current = true;
    try {
      // Writes the same id, day and time back.
      await updateEntry(entry);
      setToast({ message: `${entry.name} restored` });
      refresh();
    } catch (e) {
      console.error(e);
      setToast({ message: `Couldn’t restore ${entry.name}`, action: { label: 'Try again', run: () => void restore(entry) } });
    } finally {
      undoing.current = false;
    }
  }

  /** Now, or the same time of day on the day being viewed. */
  function at(): Date {
    const now = new Date();
    if (!past) return now;
    const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
    return new Date(y, m - 1, d, now.getHours(), now.getMinutes());
  }

  const show = (day: string) => {
    setViewed(day === today ? undefined : day);
    setToast(undefined);
    finish();
    window.scrollTo(0, 0);
  };

  const inCalendar = open?.name === 'calendar';
  const nav = (
    <NavBar
      // An earlier day is reached through the calendar, so that tab stays lit.
      current={inCalendar || past ? 'calendar' : 'today'}
      onToday={() => show(today)}
      onCalendar={() => { setToast(undefined); setOpen({ name: 'calendar' }); }}
      onAdd={() => {
        if (inCalendar) show(today); // The month has no single day selected, so add to today.
        setOpen({ name: 'add' });
      }}
    />
  );

  if (inCalendar) {
    return (
      <>
        <Calendar profile={profile} targets={targets} today={today} start={date} onOpen={show} />
        {nav}
      </>
    );
  }
  if (open?.name === 'settings') {
    return <Settings profile={profile} targets={targets} onChanged={onChanged} onClose={finish} />;
  }
  if (open?.name === 'scan') {
    return (
      <ScanFlow
        at={at}
        onCancel={finish}
        onDone={(logged) => {
          finish();
          if (logged > 0) setToast({ message: logged === 1 ? 'Logged 1 food' : `Logged ${logged} foods` });
        }}
      />
    );
  }

  // Never show yesterday's entries under today's date while the new day loads.
  const shown = day?.date === date ? day : undefined;
  const summary = shown && summarize(shown.entries, targetFor(targets, date) ?? 0);
  const heading = new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  if (open?.name === 'nutrients') {
    return <Nutrients entries={shown?.entries ?? []} heading={heading} onClose={() => { close(); window.scrollTo(0, 0); }} />;
  }

  return (
    <>
      <main className="page today">
        <header className="page-head">
          <h1>{heading}</h1>
          <Button className="icon-btn" aria-label="Settings" onClick={() => setOpen({ name: 'settings' })}><SettingsIcon /></Button>
        </header>
        {failed && (
          <div role="alert" className="notice">
            <p>{shown ? 'The latest changes couldn’t be loaded.' : 'Today’s log couldn’t be loaded.'}</p>
            <Button variant="quiet" onClick={refresh}>Try again</Button>
          </div>
        )}

        {(shown || !failed) && <Dial summary={summary} past={past} />}

        {summary && (
          <dl className="figures">
            <div><dt>Eaten</dt><dd>{formatWhole(summary.eaten)}</dd></div>
            <div><dt>Target</dt><dd>{formatWhole(summary.target)}</dd></div>
            <div>
              <dt>Exercise</dt>
              <dd>
                {formatWhole(summary.burned)}
                {summary.burned > 0 && <span className="figure-note">{formatWhole(summary.burned / 2)} added</span>}
              </dd>
            </div>
          </dl>
        )}

        {shown && <Macros totals={macroTotals(shown.entries)} proteinGoal={proteinFor(targets, date, profile)} onMore={() => setOpen({ name: 'nutrients' })} />}

        {shown && showAverage && (
          <p className="average">
            {shown.weekAverage === undefined
              ? 'Your 7-day average appears after your first full day.'
              : <>Average over the past 7 days: <strong>{formatWhole(shown.weekAverage)} kcal</strong></>}
          </p>
        )}

        {shown && (
          <section className="timeline-section">
            <h2>{past ? 'Logged this day' : 'Logged today'}</h2>
            {shown.entries.length === 0 ? (
              <div className="timeline-empty">
                <p>{past ? 'Nothing logged. Anything you add now goes on this day.' : 'Nothing yet. Tap + to add food or exercise.'}</p>
                {/* The plus sits straight below, in the middle of the nav bar. */}
                <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" className="icon"><path d="M12 4.5v15M5.5 13l6.5 6.5 6.5-6.5" /></svg>
              </div>
            ) : (
              <ol className="timeline">
                {shown.entries.map((entry) => (
                  <li key={entry.id}><EntryRow entry={entry} onOpen={() => setOpen({ name: 'edit', entry })} /></li>
                ))}
              </ol>
            )}
          </section>
        )}
      </main>

      {nav}

      <div className="toast" role="status">
        {toast && (
          <div className="toast-box">
            <p>{toast.message}</p>
            {toast.action && <Button variant="quiet" onClick={toast.action.run}>{toast.action.label}</Button>}
          </div>
        )}
      </div>

      {open?.name === 'add' && (
        <AddSheet
          title={past ? `Add to ${heading}` : 'Add'} at={at} onScan={() => setOpen({ name: 'scan' })}
          onClose={finish} onLogged={finish}
        />
      )}
      {open?.name === 'edit' && (
        <EditSheet
          entry={open.entry} onClose={close} onSaved={finish}
          onDeleted={(entry) => {
            finish();
            setToast({ message: `${entry.name} deleted`, action: { label: 'Undo', run: () => void restore(entry) } });
          }}
        />
      )}
    </>
  );
}

function EntryRow({ entry, onOpen }: { entry: LogEntry; onOpen(): void }) {
  const time = new Date(entry.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return (
    <button type="button" className="entry" onClick={onOpen}>
      <span className={`entry-icon entry-icon-${entry.kind}`}><KindIcon kind={entry.kind} /></span>
      <span className="entry-time">{time}</span>{' '}
      <span className="entry-name">
        {entry.name}
        {entry.kind === 'food' && <span className="entry-detail">{formatAmount(entry.amount)} {entry.unit}</span>}
        {entry.kind === 'exercise' && <span className="entry-detail">Exercise, adds {formatWhole(entry.kcal / 2)} kcal</span>}
      </span>{' '}
      <span className="entry-kcal">{formatWhole(entry.kcal)} <span className="entry-unit">kcal</span></span>
    </button>
  );
}

/** Cutlery for food, a bolt for a quick add, a dumbbell for exercise. */
const KIND_PATHS: Record<LogEntry['kind'], string> = {
  food: 'M5 3.5v4.75a3 3 0 0 0 6 0V3.5M8 3.5v17M18 20.5v-17c-2.5 1.25-3.75 4-3.75 7.5v2.5H18',
  quick: 'M13 3.5L5.5 13.5H11L10 20.5L18.5 10H12.5Z',
  exercise: 'M8.5 12h7M8.5 5.5v13M15.5 5.5v13M5 8.5v7M19 8.5v7M2.5 12H5M19 12h2.5',
};

function KindIcon({ kind }: { kind: LogEntry['kind'] }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="icon"><path d={KIND_PATHS[kind]} /></svg>;
}

function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="icon">
      <path d="M4 8h9M18.5 8H20M4 16h1.5M11 16h9" /><circle cx="15.75" cy="8" r="2.75" /><circle cx="8.25" cy="16" r="2.75" />
    </svg>
  );
}
