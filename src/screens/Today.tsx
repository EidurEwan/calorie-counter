import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { LogEntry, Profile, Target, Weight } from '../types';
import { addDays, average, localDate, macroTotals, proteinFor, summarize, targetFor } from '../lib/calc';
import { entriesBetween, getWeights, updateEntry } from '../lib/db';
import { entryEmoji, PLATE } from '../lib/emoji';
import { ScanFlow } from '../scan/ScanFlow';
import { Button, Count, EntryDetail, formatWhole } from '../ui';
import { DayBudget } from '../ui/DayBudget';
import { Sticker } from '../ui/Emoji';
import { Goo, useSize, Wave } from '../ui/Goo';
import { mix, part } from '../ui/liquid';
import { circle, melt, roundRect } from '../ui/metaballs';
import { easeOut, popOut, reducedMotion, step, useTween } from '../ui/motion';
import { useSplashClear } from '../ui/splash';
import { AddSheet } from './AddSheet';
import { BEAD, LIST_MS, mixList, threadColors, threadShapes, type ListState } from './arch';
import { Calendar } from './Calendar';
import { Dial } from './Dial';
import { EditSheet } from './EditSheet';
import { Macros } from './Macros';
import { NavBar } from './NavBar';
import { Nutrients } from './Nutrients';
import { Settings } from './Settings';
import { WeightCard, WeightLog } from './WeightLog';

const AVERAGE_DAYS = 7;
const TOAST_MS = 10_000;
/** Matches --time-leave in styles/motion.css. */
const LEAVE_MS = 180;
/** A closing sheet covers the screen for this long. Changes show from here on, so the arch isn't half done behind it. */
const UNCOVER_MS = 140;

interface Day { date: string; entries: LogEntry[]; weekAverage?: number; weights: Weight[] }
interface Toast { message: string; action?: { label: string; run(): void } }
type Open = { name: 'scan' | 'add' | 'calendar' | 'settings' | 'nutrients' | 'weight' } | { name: 'edit'; entry: LogEntry };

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
  // The day the app opened on, until another day or screen has been shown. Only then does the arch fill from empty.
  const opening = useRef<string | undefined>(date);
  const elsewhere = open !== undefined && open.name !== 'add' && open.name !== 'edit';
  const first = opening.current === date && !elsewhere;
  useEffect(() => { if (!first) opening.current = undefined; }, [first]);
  const clear = useSplashClear();
  const held = first && !clear;
  const showAverage = profile.goal === 'maintain' && !past;

  useEffect(() => {
    let current = true;
    Promise.all([entriesBetween(showAverage ? addDays(date, -AVERAGE_DAYS) : date, date), getWeights()]).then(
      async ([all, weights]) => {
        const covered = uncovered.current - performance.now();
        if (covered > 0) await new Promise((done) => setTimeout(done, covered));
        if (!current) return;
        setDay({ date, entries: all.filter((e) => e.date === date), weekAverage: weekAverage(all, date), weights });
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

  if (open?.name === 'weight') {
    return <WeightLog profile={profile} targets={targets} onChanged={onChanged} onClose={() => { finish(); window.scrollTo(0, 0); }} />;
  }

  // Never show yesterday's entries under today's date while the new day loads.
  const shown = day?.date === date ? day : undefined;
  const summary = shown && summarize(shown.entries, targetFor(targets, date) ?? 0);
  /** The day an amount is chosen for, without the entry being changed. */
  const budget = (entry?: LogEntry) => summary && {
    before: summary.eaten - (entry && entry.kind !== 'exercise' ? entry.kcal : 0), room: summary.remaining + summary.eaten, past,
  };
  const heading = new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  if (open?.name === 'scan') {
    return (
      <DayBudget value={budget()}>
        <ScanFlow
          at={at}
          onCancel={finish}
          onDone={(logged) => {
            finish();
            if (logged > 0) setToast({ message: logged === 1 ? 'Logged 1 food' : `Logged ${logged} foods` });
          }}
        />
      </DayBudget>
    );
  }
  if (open?.name === 'nutrients') {
    return <Nutrients entries={shown?.entries ?? []} heading={heading} onClose={() => { close(); window.scrollTo(0, 0); }} />;
  }

  return (
    <>
      <main className="page today">
        <div className="today-top">
          <Wave color="var(--main)" whiteTop />
          <header className="page-head">
            <p className="brand"><img src={`${import.meta.env.BASE_URL}wordmark.svg`} alt="Caleroo" width="154" height="36" /></p>
            <Button className="icon-btn" aria-label="Settings" onClick={() => setOpen({ name: 'settings' })}><SettingsIcon /></Button>
          </header>
          <h1>{heading}</h1>
          {failed && (
            <div role="alert" className="notice">
              <p>{shown ? 'The latest changes couldn’t be loaded.' : 'Today’s log couldn’t be loaded.'}</p>
              <Button variant="quiet" onClick={refresh}>Try again</Button>
            </div>
          )}

          {(shown || !failed) && <Dial date={date} summary={summary} entries={shown?.entries} past={past} first={first} held={held} />}

          {summary && (
            <dl className="figures rise" style={step(first ? 2 : 0)}>
              <div><dt>Eaten</dt><dd><Count value={held ? 0 : summary.eaten} from={first ? 0 : undefined} /></dd></div>
              <div><dt>Target</dt><dd>{formatWhole(summary.target)}</dd></div>
              <div>
                <dt>Exercise adds</dt>
                <dd><Count value={held ? 0 : summary.remaining + summary.eaten - summary.target} from={first ? 0 : undefined} /></dd>
              </div>
            </dl>
          )}
        </div>

        {shown && <Macros first={first} totals={macroTotals(shown.entries)} proteinGoal={proteinFor(targets, date, profile)} />}

        {shown && showAverage && (
          <p className="average rise" style={step(first ? 6 : 2)}>
            {shown.weekAverage === undefined
              ? 'Your 7-day average appears after your first full day.'
              : <>Average over the past 7 days: <strong>{formatWhole(shown.weekAverage)} kcal</strong></>}
          </p>
        )}

        {shown && (
          <section className="timeline-section">
            <div className="timeline-head rise" style={step(first ? 6 : 2)}>
              <h2>{past ? 'Logged this day' : 'Logged today'}</h2>
              <Button variant="quiet" aria-label="Vitamins, minerals and more" onClick={() => setOpen({ name: 'nutrients' })}>
                Nutrients
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="icon"><path d="M9.5 5.5 16 12l-6.5 6.5" /></svg>
              </Button>
            </div>
            <Timeline
              entries={shown.entries} first={first} onOpen={(entry) => setOpen({ name: 'edit', entry })}
              empty={past ? 'Nothing logged. Anything you add now goes on this day.' : 'Nothing yet. Tap + to add food or exercise.'}
            >
              {!past && <div className="today-weight rise" style={step(first ? 7 : 3)}><WeightCard weights={shown.weights} onOpen={() => setOpen({ name: 'weight' })} /></div>}
            </Timeline>
          </section>
        )}
      </main>

      {nav}

      <ToastRegion toast={toast} />

      {open?.name === 'add' && (
        <DayBudget value={budget()}>
          <AddSheet
            title={past ? `Add to ${heading}` : 'Add'} at={at} onScan={() => setOpen({ name: 'scan' })}
            onClose={finishSheet} onLogged={finishSheet}
          />
        </DayBudget>
      )}
      {open?.name === 'edit' && (
        <DayBudget value={budget(open.entry)}>
          <EditSheet
            entry={open.entry} onClose={close} onSaved={finishSheet}
            onDeleted={(entry) => {
              finishSheet();
              setToast({ message: `${entry.name} deleted`, action: { label: 'Undo', run: () => void restore(entry) } });
            }}
          />
        </DayBudget>
      )}
    </>
  );
}

/** The bar's bulge, seen from the message above it: how far down its middle is, and its radius. See NavBar.tsx. */
const BULGE = { below: 58, r: 45 };

/**
 * Shows each message once. After it is cleared it stays just long enough to leave. One that replaces another takes over
 * its bar, and only the words change.
 */
function ToastRegion({ toast }: { toast: Toast | undefined }) {
  const [last, setLast] = useState<{ toast: Toast; id: number; bar: number }>();
  const showing = useRef(false);
  if (toast && toast !== last?.toast) {
    const id = (last?.id ?? 0) + 1;
    setLast({ toast, id, bar: last && showing.current ? last.bar : id });
  }
  useEffect(() => { showing.current = !!toast; }, [toast]);
  useEffect(() => {
    if (toast || !last) return;
    const timer = setTimeout(() => setLast(undefined), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [toast, last]);
  return (
    <div className="toast" role="status">
      {last && (
        <div key={last.bar} className={`toast-box ${toast ? '' : 'toast-leaving'} ${last.id === last.bar ? '' : 'toast-swapped'}`}>
          <Goo
            className="toast-goo" fill="var(--text)" k={30} run={{ key: toast ? 'in' : 'out', ms: toast ? 420 : LEAVE_MS - 10 }}
            shapes={(w, room, t) => {
              const h = room - 24, q = toast ? t : 1 - t;
              const p = easeOut(part(q, 0.12, 1)), up = easeOut(part(q, 0, 0.6));
              const bw = mix(44, w, p), bh = mix(36, h, p);
              const body = roundRect((w - bw) / 2, mix(h + 12, (h - bh) / 2, up), bw, bh, 24);
              return q > 0.92 ? [body] : [body, circle(w / 2, h + BULGE.below + 46 * part(q, 0.45, 0.92), BULGE.r)];
            }}
          />
          <Fragment key={last.id}>
            <p>{last.toast.message}</p>
            {last.toast.action && <Button variant="quiet" onClick={last.toast.action.run}>{last.toast.action.label}</Button>}
          </Fragment>
        </div>
      )}
    </div>
  );
}

/** The elements in `box` that stand for an entry, by entry id. */
function entryElements(box: HTMLElement): Map<string, HTMLElement> {
  return new Map([...box.querySelectorAll<HTMLElement>('[data-entry]')].map((el) => [el.dataset.entry!, el]));
}

/** Leaves a lifeless copy of a removed row in `box` for a moment, so it peels away while the real list has already moved on. */
function peelAway(removed: HTMLElement, box: HTMLElement, top: number) {
  const copy = removed.cloneNode(true) as HTMLElement;
  delete copy.dataset.entry;
  copy.classList.remove('rise', 'fade');
  copy.classList.add('timeline-leaving');
  copy.style.top = `${top}px`;
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  box.append(copy);
  // Matches --time-leave and --ease-in. The end is held only until the copy is gone.
  const leaving = copy.animate(
    [{ transform: 'none', opacity: 1 }, { opacity: 0, offset: 0.8 }, { transform: 'translate(10px, -14px) rotate(4deg)', opacity: 0 }],
    { duration: LEAVE_MS, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)', fill: 'forwards' },
  );
  leaving.onfinish = leaving.oncancel = () => copy.remove();
}

const tone = (entry: LogEntry | undefined) => (entry?.kind === 'exercise' ? 'var(--move)' : 'var(--main-pale)');

const NO_LIST: ListState & { jump: number } = { beads: [], height: 0, room: 0, page: 0, jump: 0 };
const shift = (el: HTMLElement | null | undefined, y: number) => { if (el) el.style.transform = Math.abs(y) < 0.1 ? '' : `translateY(${y}px)`; };

interface ThreadProps { box: RefObject<HTMLDivElement | null>; below: RefObject<HTMLDivElement | null>; entries: LogEntry[]; /** Where the page was before the list changed. */ scrolled: RefObject<number> }

/**
 * The gooey thread that joins the stickers of the list. Rows can be of any height, so it follows the real ones. When the
 * list changes, it takes along the rows, what is below the list and the page, so every sticker stays on its bead.
 */
function Thread({ box, below, entries, scrolled }: ThreadProps) {
  const size = useSize(box);
  const [list, setList] = useState(NO_LIST);
  const seen = useRef<LogEntry[]>(undefined);
  useLayoutEffect(() => {
    if (!box.current) return;
    const byId = new Map(entries.map((e) => [e.id, e])), height = box.current.offsetHeight;
    // A shorter page may just have had to scroll up.
    const jump = seen.current === entries ? 0 : Math.min(0, window.scrollY - scrolled.current);
    seen.current = entries;
    setList({
      beads: [...entryElements(box.current)].map(([id, row]) => {
        const sticker = row.querySelector<HTMLElement>('.entry-sticker');
        return { id, y: row.offsetTop + (sticker ? sticker.offsetTop + sticker.offsetHeight / 2 : row.offsetHeight / 2), r: BEAD, color: tone(byId.get(id)) };
      }),
      height, room: height, page: 0, jump,
    });
  }, [box, size, entries]);
  const shown = useTween<ListState>(list, list.beads.map((b) => `${b.id}:${b.y}`).join('|'), (from, to, t) => mixList({ ...from, page: from.page + list.jump }, to, t), LIST_MS);

  useLayoutEffect(() => {
    if (!box.current) return;
    const rows = entryElements(box.current), page = box.current.closest('main');
    const rest = new Map(list.beads.map((b) => [b.id, b.y]));
    for (const b of shown.beads) shift(rows.get(b.id), b.y - (rest.get(b.id) ?? b.y));
    shift(below.current, shown.height - list.height);
    shift(page, shown.page);
    return () => shift(page, 0);
  }, [shown]);

  if (shown.beads.length === 0) return null;
  return (
    <Goo
      className="thread fade" k={18} deps={[shown]} shapes={() => threadShapes(shown.beads, BEAD)}
      // A list that has just become shorter must not cut off the beads still on their way up.
      style={shown === list ? undefined : { bottom: list.height - shown.room }}
      fill={() => melt('to bottom', threadColors(shown.beads))}
    />
  );
}

interface TimelineProps { entries: LogEntry[]; first: boolean; empty: string; onOpen(entry: LogEntry): void; /** Goes below the list. */ children?: ReactNode }

/** The day's entries, newest first. New rows fade in; a deleted one peels away while the rows below slide up, see Thread. */
function Timeline({ entries, first, empty, onOpen, children }: TimelineProps) {
  const box = useRef<HTMLDivElement>(null);
  const below = useRef<HTMLDivElement>(null);
  const newest = useMemo(() => [...entries].reverse(), [entries]);
  const last = useRef<Map<string, { row: HTMLElement; top: number }>>(undefined);
  const scrolled = useRef(0);
  scrolled.current = window.scrollY; // Before the list changes: a shorter page may have to scroll up.

  useLayoutEffect(() => {
    const list = box.current;
    if (!list) return;
    const before = last.current;
    const now = new Map([...entryElements(list)].map(([id, row]) => [id, { row, top: row.offsetTop }]));
    last.current = now;
    if (!before || reducedMotion()) return;
    for (const [id, { row, top }] of before) if (!now.has(id)) peelAway(row, list, top);
  }, [entries]);

  return (
    <>
      <div className="timeline-box">
        {/* On its own, so that it is there before the thread measures it. */}
        <div ref={box}>
          {entries.length === 0 ? (
            <div className="timeline-empty rise" style={step(first ? 7 : 2)}>
              <div className="empty-blob">
                <Goo fill="var(--main)" k={34} run={{ key: 'in', ms: 620 }} shapes={(_w, _h, t) => {
                  // The small ones bud off the large one.
                  const out = popOut(part(t, 0.25, 1));
                  const bud = (x: number, y: number, r: number) => circle(mix(95, x, out), mix(62, y, out), r);
                  return [circle(95, 62, 52 * popOut(part(t, 0, 0.6))), ...(t > 0.25 ? [bud(32, 86, 17), bud(160, 34, 20), bud(152, 96, 10)] : [])];
                }} />
                <span className="emoji" aria-hidden="true">{PLATE}</span>
              </div>
              <p>{empty}</p>
            </div>
          ) : (
            <ol className="timeline">
              {newest.map((entry, i) => (
                <TimelineRow key={entry.id} entry={entry} order={last.current ? undefined : first ? 6 + i : 2} onOpen={() => onOpen(entry)} />
              ))}
            </ol>
          )}
        </div>
        <Thread box={box} below={below} entries={newest} scrolled={scrolled} />
      </div>
      <div ref={below}>{children}</div>
    </>
  );
}

function TimelineRow({ entry, order, onOpen }: { entry: LogEntry; order?: number; onOpen(): void }) {
  // Kept, or a later change of place would shift its entrance. A row that joins the list stays on its bead, and only fades in.
  const [entrance] = useState(() => (order === undefined ? { className: 'fade' } : { className: 'rise', style: step(order) }));
  return <li {...entrance} data-entry={entry.id}><EntryRow entry={entry} onOpen={onOpen} /></li>;
}

function EntryRow({ entry, onOpen }: { entry: LogEntry; onOpen(): void }) {
  const time = new Date(entry.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return (
    <button type="button" className="entry" onClick={onOpen}>
      <span className={`entry-sticker entry-sticker-${entry.kind}`}><Sticker emoji={entryEmoji(entry)} /></span>
      <span className="entry-time">{time}</span>{' '}
      <span className="entry-name">
        {entry.name}
        <EntryDetail entry={entry} />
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
