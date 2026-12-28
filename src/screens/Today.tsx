import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LogEntry, Profile, Target } from '../types';
import { addDays, average, localDate, macroTotals, proteinFor, summarize, targetFor } from '../lib/calc';
import { entriesBetween, updateEntry } from '../lib/db';
import { entryEmoji, PLATE } from '../lib/emoji';
import { ScanFlow } from '../scan/ScanFlow';
import { Button, Count, formatAmount, formatWhole } from '../ui';
import { Sticker } from '../ui/Emoji';
import { reducedMotion, step } from '../ui/motion';
import { AddSheet } from './AddSheet';
import { Calendar } from './Calendar';
import { Dial, entryElements, peelAway } from './Dial';
import { EditSheet } from './EditSheet';
import { Macros } from './Macros';
import { NavBar } from './NavBar';
import { Nutrients } from './Nutrients';
import { Settings } from './Settings';

const AVERAGE_DAYS = 7;
const TOAST_MS = 10_000;
/** Matches --time-leave in styles/motion.css. */
const LEAVE_MS = 180;
/** A closing sheet covers the screen for this long. Changes show from here on, so the ring isn't half done behind it. */
const UNCOVER_MS = 140;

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
  const uncovered = useRef(0);
  // The day the app opened on, until another day or screen has been shown. Only then does the ring fill from empty.
  const opening = useRef<string | undefined>(date);
  const elsewhere = open !== undefined && open.name !== 'add' && open.name !== 'edit';
  const first = opening.current === date && !elsewhere;
  useEffect(() => { if (!first) opening.current = undefined; }, [first]);
  const showAverage = profile.goal === 'maintain' && !past;

  useEffect(() => {
    let current = true;
    entriesBetween(showAverage ? addDays(date, -AVERAGE_DAYS) : date, date).then(
      async (all) => {
        const covered = uncovered.current - performance.now();
        if (covered > 0) await new Promise((done) => setTimeout(done, covered));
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
  /** After an entry was added, changed or deleted in a sheet. It is already saved. */
  const finishSheet = () => {
    if (!reducedMotion()) uncovered.current = performance.now() + UNCOVER_MS;
    finish();
  };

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
      adding={open?.name === 'add'}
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
        <div className="today-top">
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

          {(shown || !failed) && <Dial date={date} summary={summary} entries={shown?.entries} past={past} first={first} />}

          {summary && (
            <dl className="figures rise" style={step(first ? 2 : 0)}>
              <div><dt>Eaten</dt><dd><Count value={summary.eaten} from={first ? 0 : undefined} /></dd></div>
              <div><dt>Target</dt><dd>{formatWhole(summary.target)}</dd></div>
              <div>
                <dt>Exercise</dt>
                <dd>
                  <Count value={summary.burned} from={first ? 0 : undefined} />
                  {summary.burned > 0 && <span className="figure-note"><Count value={summary.burned / 2} from={first ? 0 : undefined} /> added</span>}
                </dd>
              </div>
            </dl>
          )}
        </div>

        {shown && <Macros first={first} totals={macroTotals(shown.entries)} proteinGoal={proteinFor(targets, date, profile)} onMore={() => setOpen({ name: 'nutrients' })} />}

        {shown && showAverage && (
          <p className="average rise" style={step(first ? 6 : 2)}>
            {shown.weekAverage === undefined
              ? 'Your 7-day average appears after your first full day.'
              : <>Average over the past 7 days: <strong>{formatWhole(shown.weekAverage)} kcal</strong></>}
          </p>
        )}

        {shown && (
          <section className="timeline-section">
            <h2 className="rise" style={step(first ? 6 : 2)}>{past ? 'Logged this day' : 'Logged today'}</h2>
            <Timeline
              entries={shown.entries} first={first} onOpen={(entry) => setOpen({ name: 'edit', entry })}
              empty={past ? 'Nothing logged. Anything you add now goes on this day.' : 'Nothing yet. Tap + to add food or exercise.'}
            />
          </section>
        )}
      </main>

      {nav}

      <ToastRegion toast={toast} />

      {open?.name === 'add' && (
        <AddSheet
          title={past ? `Add to ${heading}` : 'Add'} at={at} onScan={() => setOpen({ name: 'scan' })}
          onClose={finish} onLogged={finishSheet}
        />
      )}
      {open?.name === 'edit' && (
        <EditSheet
          entry={open.entry} onClose={close} onSaved={finishSheet}
          onDeleted={(entry) => {
            finishSheet();
            setToast({ message: `${entry.name} deleted`, action: { label: 'Undo', run: () => void restore(entry) } });
          }}
        />
      )}
    </>
  );
}

/** Shows each message once. After it is cleared it stays just long enough to leave. */
function ToastRegion({ toast }: { toast: Toast | undefined }) {
  const [last, setLast] = useState<{ toast: Toast; id: number }>();
  if (toast && toast !== last?.toast) setLast({ toast, id: (last?.id ?? 0) + 1 });
  useEffect(() => {
    if (toast || !last) return;
    const timer = setTimeout(() => setLast(undefined), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [toast, last]);
  return (
    <div className="toast" role="status">
      {last && (
        <div key={last.id} className={toast ? 'toast-box' : 'toast-box toast-leaving'}>
          <p>{last.toast.message}</p>
          {last.toast.action && <Button variant="quiet" onClick={last.toast.action.run}>{last.toast.action.label}</Button>}
        </div>
      )}
    </div>
  );
}

interface TimelineProps { entries: LogEntry[]; first: boolean; empty: string; onOpen(entry: LogEntry): void }

/** The day's entries. New rows rise in; a deleted one peels away while the rows below slide up. */
function Timeline({ entries, first, empty, onOpen }: TimelineProps) {
  const box = useRef<HTMLDivElement>(null);
  const last = useRef<Map<string, { row: HTMLElement; top: number }>>(undefined);
  const scrolled = useRef(0);
  scrolled.current = window.scrollY; // Before the list changes: a shorter page may have to scroll up.

  useLayoutEffect(() => {
    const list = box.current;
    if (!list) return;
    const before = last.current;
    const now = new Map([...entryElements(list)].map(([id, row]) => [id, { row, top: row.offsetTop }]));
    last.current = now;
    // Same rows, as on every return to the app: nothing to show.
    if (!before || reducedMotion() || (before.size === now.size && [...now.keys()].every((id) => before.has(id)))) return;

    let removed = false;
    for (const [id, { row, top }] of before) {
      if (now.has(id)) continue;
      removed = true;
      peelAway(row, list, (copy) => {
        copy.classList.add('timeline-leaving');
        copy.style.top = `${top}px`;
        return copy;
      });
    }
    // A gap closes just after its row starts to leave.
    const slide = (el: Element, y: number) => {
      if (Math.abs(y) < 1) return;
      el.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], {
        duration: 300, delay: removed ? 90 : 0, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)', fill: 'backwards',
      });
    };
    for (const [id, { row, top }] of now) {
      const old = before.get(id);
      if (old) slide(row, old.top - top);
    }
    const jumped = scrolled.current - window.scrollY;
    const page = list.closest('main');
    if (removed && jumped > 0 && page) slide(page, -jumped);
  }, [entries]);

  return (
    <div ref={box} className="timeline-box">
      {entries.length === 0 ? (
        <div className="timeline-empty rise" style={step(first ? 7 : 2)}>
          <Sticker emoji={PLATE} tone="lime" size="xl" />
          <p>{empty}</p>
        </div>
      ) : (
        <ol className="timeline">
          {entries.map((entry, i) => (
            <TimelineRow key={entry.id} entry={entry} order={last.current ? 0 : first ? 6 + i : 2} onOpen={() => onOpen(entry)} />
          ))}
        </ol>
      )}
    </div>
  );
}

function TimelineRow({ entry, order, onOpen }: { entry: LogEntry; order: number; onOpen(): void }) {
  const [style] = useState(() => step(order)); // Kept, or a later change of place would shift its entrance.
  return <li className="rise" data-entry={entry.id} style={style}><EntryRow entry={entry} onOpen={onOpen} /></li>;
}

function EntryRow({ entry, onOpen }: { entry: LogEntry; onOpen(): void }) {
  const time = new Date(entry.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return (
    <button type="button" className="entry" onClick={onOpen}>
      <span className={`entry-sticker entry-sticker-${entry.kind}`}><Sticker emoji={entryEmoji(entry)} /></span>
      <span className="entry-time">{time}</span>{' '}
      <span className="entry-name">
        {entry.name}
        {entry.kind === 'food' && <span className="entry-detail">{formatAmount(entry.amount)} {entry.unit}</span>}
        {entry.kind === 'exercise' && <span className="entry-detail">Exercise, adds {formatWhole(entry.kcal / 2)} kcal</span>}
      </span>{' '}
      <span className="entry-kcal"><Count value={entry.kcal} /> <span className="entry-unit">kcal</span></span>
    </button>
  );
}

function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="icon">
      <path d="M4 8h9M18.5 8H20M4 16h1.5M11 16h9" /><circle cx="15.75" cy="8" r="2.75" /><circle cx="8.25" cy="16" r="2.75" />
    </svg>
  );
}
