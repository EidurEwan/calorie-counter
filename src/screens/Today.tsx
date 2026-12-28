import { useCallback, useEffect, useRef, useState } from 'react';
import type { LogEntry, Profile, Target } from '../types';
import { addDays, average, localDate, summarize, targetFor } from '../lib/calc';
import { entriesBetween, updateEntry } from '../lib/db';
import { ScanFlow } from '../scan/ScanFlow';
import { Button, formatAmount, formatWhole } from '../ui';
import { AddSheet } from './AddSheet';
import { Dial } from './Dial';
import { EditSheet } from './EditSheet';

const AVERAGE_DAYS = 7;
const TOAST_MS = 10_000;

interface Day { date: string; entries: LogEntry[]; weekAverage?: number }
interface Toast { message: string; action?: { label: string; run(): void } }
type Open = { name: 'scan' | 'add' } | { name: 'edit'; entry: LogEntry };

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

export function Today({ profile, targets }: { profile: Profile; targets: Target[] }) {
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const date = useToday(refresh);
  const [day, setDay] = useState<Day>();
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Open>();
  const [toast, setToast] = useState<Toast>();
  const undoing = useRef(false);
  const showAverage = profile.goal === 'maintain';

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

  if (open?.name === 'scan') {
    return (
      <ScanFlow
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

  return (
    <>
      <main className="page today">
        <h1>{heading}</h1>

        {failed && (
          <div role="alert" className="notice">
            <p>{shown ? 'The latest changes couldn’t be loaded.' : 'Today’s log couldn’t be loaded.'}</p>
            <Button variant="quiet" onClick={refresh}>Try again</Button>
          </div>
        )}

        {(shown || !failed) && <Dial summary={summary} />}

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

        {shown && showAverage && (
          <p className="average">
            {shown.weekAverage === undefined
              ? 'Your 7-day average appears after your first full day.'
              : <>Average over the past 7 days: <strong>{formatWhole(shown.weekAverage)} kcal</strong></>}
          </p>
        )}

        {shown && (
          <section className="timeline-section">
            <h2>Logged today</h2>
            {shown.entries.length === 0 ? (
              <p className="hint">Nothing yet. Scan a barcode, or add a food or exercise.</p>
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

      <nav className="action-bar" aria-label="Log food and exercise">
        <div>
          <Button variant="primary" onClick={() => setOpen({ name: 'scan' })}>Scan</Button>
          <Button onClick={() => setOpen({ name: 'add' })}>Add</Button>
        </div>
      </nav>

      <div className="toast" role="status">
        {toast && (
          <div className="toast-box">
            <p>{toast.message}</p>
            {toast.action && <Button variant="quiet" onClick={toast.action.run}>{toast.action.label}</Button>}
          </div>
        )}
      </div>

      {open?.name === 'add' && <AddSheet onClose={finish} onLogged={finish} />}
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
      <span className="entry-time">{time}</span>{' '}
      <span className="entry-name">
        {entry.name}
        {entry.kind === 'food' && <span className="entry-detail">{formatAmount(entry.amount)} {entry.unit}</span>}
        {entry.kind === 'exercise' && <span className="entry-detail">Exercise, adds {formatWhole(entry.kcal / 2)} kcal</span>}
      </span>{' '}
      <span className="entry-kcal">{formatWhole(entry.kcal)} kcal</span>
    </button>
  );
}
