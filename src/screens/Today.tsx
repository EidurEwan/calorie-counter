import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LogEntry, Profile, Target } from '../types';
import { addDays, average, localDate, macroTotals, proteinFor, summarize, targetFor } from '../lib/calc';
import { entriesBetween, updateEntry } from '../lib/db';
import { entryEmoji, PLATE } from '../lib/emoji';
import { ScanFlow } from '../scan/ScanFlow';
import { Button, Count, formatAmount, formatWhole } from '../ui';
import { Sticker } from '../ui/Emoji';
import { flow, gooPath, lastTap, mix, part, run, smooth, type Point } from '../ui/goo';
import { easeOut, reducedMotion, step } from '../ui/motion';
import { AddSheet } from './AddSheet';
import { Calendar } from './Calendar';
import { Dial, entryElements, peelAway } from './Dial';
import { EditSheet } from './EditSheet';
import { Macros } from './Macros';
import { NavBar, roundedBox } from './NavBar';
import { Nutrients } from './Nutrients';
import { Settings } from './Settings';

const AVERAGE_DAYS = 7;
const TOAST_MS = 10_000;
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

/** The coloured block at the top of each screen that is reached with a tap. */
const TOP_BLOCKS = {
  today: { block: '.today-top', color: 'var(--lime)' },
  calendar: { block: '.calendar-sheet', color: 'var(--lilac)' },
  nutrients: { block: '.nutrients-top', color: 'var(--lilac)' },
  settings: { block: '.settings-opening', color: 'var(--sky)' },
};

/** A drop in the new screen's colour runs from the tapped place into the lower edge of its top block. */
function arrive(screen: keyof typeof TOP_BLOCKS, tap: Point): (() => void) | undefined {
  const { block, color } = TOP_BLOCKS[screen];
  const b = document.querySelector(block)?.getBoundingClientRect();
  if (reducedMotion() || !b || b.bottom < 80 || b.bottom > window.innerHeight) return;
  // Only below the block's edge, or the drop would pass over the words and figures inside it.
  const host = document.createElement('div');
  host.className = 'screen-goo';
  host.style.clipPath = `inset(${b.bottom - 1}px 0 0)`;
  document.body.append(host);
  const x = Math.min(b.right - 76, Math.max(b.left + 76, tap.x));
  const gone = () => host.remove();
  if (tap.y < b.bottom + 50) {
    const stop = drip(host, x, b.bottom, color, gone);
    return () => { stop(); gone(); };
  }
  // From the nav bar it comes out from behind the bar's top edge.
  const bar = document.querySelector('.nav-bar')?.getBoundingClientRect();
  const from = bar && tap.y > bar.top - 26 ? { x: tap.x, y: bar.top + 20, r: 26 } : { ...tap, r: 26 };
  const stop = flow({ from, to: { x, y: b.bottom - 20, r: 30 }, color, host, done: gone });
  return () => { stop(); gone(); };
}

/** The tapped place is already inside the block: a drop sags from its edge, lets go and is swallowed again. */
function drip(host: HTMLElement, x: number, edge: number, color: string, done: () => void): () => void {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'goo-layer');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.style.fill = color;
  svg.append(path);
  host.append(svg);
  return run(440, (t) => {
    const out = easeOut(part(t, 0, 0.55)) * (1 - smooth(part(t, 0.55, 1)));
    path.setAttribute('d', gooPath([{ x, y: edge - 34, r: 34 }, { x, y: edge - 18 + 66 * out, r: 15 }], undefined, 30));
  }, done);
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
  // A tap that leads to another screen or day, until that has been drawn.
  const trip = useRef<{ tap: Point | undefined; when: number }>(undefined);
  const travel = () => { trip.current = { tap: lastTap(), when: performance.now() }; };
  const screen = open?.name === 'scan' ? undefined
    : open?.name === 'calendar' || open?.name === 'settings' || open?.name === 'nutrients' ? open.name : 'today';
  // Today's top block has its full height once the day is read.
  const drawn = screen !== 'today' || day?.date === date || failed;
  // After the new screen's own effects, which scroll it to its top.
  useEffect(() => {
    const { tap, when = 0 } = trip.current ?? {};
    if (!screen || !drawn) return;
    trip.current = undefined;
    if (tap && performance.now() - when < 1000) return arrive(screen, tap);
  }, [screen, date, drawn]);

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
      onToday={() => { travel(); show(today); }}
      onCalendar={() => { travel(); setToast(undefined); setOpen({ name: 'calendar' }); }}
      onAdd={() => {
        if (inCalendar) show(today); // The month has no single day selected, so add to today.
        setOpen({ name: 'add' });
      }}
    />
  );

  if (inCalendar) {
    return (
      <>
        <Calendar profile={profile} targets={targets} today={today} start={date} onOpen={(day) => { travel(); show(day); }} />
        {nav}
      </>
    );
  }
  if (open?.name === 'settings') {
    return <Settings profile={profile} targets={targets} onChanged={onChanged} onClose={() => { travel(); finish(); }} />;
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
    return <Nutrients entries={shown?.entries ?? []} heading={heading} onClose={() => { travel(); close(); window.scrollTo(0, 0); }} />;
  }

  return (
    <>
      <main className="page today">
        <div className="today-top">
          <header className="page-head">
            <h1>{heading}</h1>
            <Button className="icon-btn" aria-label="Settings" onClick={() => { travel(); setOpen({ name: 'settings' }); }}><SettingsIcon /></Button>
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

        {shown && <Macros first={first} totals={macroTotals(shown.entries)} proteinGoal={proteinFor(targets, date, profile)} onMore={() => { travel(); setOpen({ name: 'nutrients' }); }} />}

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

      <ToastRegion toast={toast} coveredUntil={uncovered} />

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

/**
 * The toast as liquid: `t` 0 is inside the nav bar, 1 is the finished box. The drop leaves the bar's
 * top edge at `x`, holds on by a neck, snaps off and spreads out. The bar is drawn over its root.
 */
function budding(box: DOMRect, barTop: number, x: number, t: number): { path: string; left: number; right: number } {
  const up = smooth(part(t, 0, 0.5)), wide = smooth(part(t, 0.3, 1));
  const r = mix(15, 21, up);
  const y = mix(barTop + 18, box.top + box.height / 2, up);
  const bottom = mix(y + r, box.bottom, wide);
  const root = { x, y: barTop + 20 - 10 * Math.sin(Math.PI * part(t, 0, 0.75)), r: 20 };
  const left = mix(x - r, box.left, wide), right = mix(x + r, box.right, wide);
  const path = roundedBox(left, mix(y - r, box.top, wide), right, bottom, mix(r, 24, wide))
    + gooPath([root, { x, y: bottom - r, r }], undefined, 27);
  return { path, left, right };
}

/** Shows each message once. After it is cleared it stays just long enough to sink back into the nav bar. */
function ToastRegion({ toast, coveredUntil }: { toast: Toast | undefined; /** When a closing sheet is out of the way. */ coveredUntil: { current: number } }) {
  const [last, setLast] = useState<{ toast: Toast; id: number }>();
  if (toast && toast !== last?.toast) setLast({ toast, id: (last?.id ?? 0) + 1 });
  const box = useRef<HTMLDivElement>(null);
  const goo = useRef<SVGPathElement>(null);
  const standing = useRef(false);
  const id = last?.id;
  const leaving = !toast;

  useLayoutEffect(() => {
    const el = box.current, path = goo.current;
    if (!el || !path) return;
    const rest = () => { delete el.dataset.goo; path.setAttribute('d', ''); el.querySelector('p')?.style.removeProperty('clip-path'); };
    // One message straight after another: the box is already there, so only the words change.
    if (!leaving && standing.current) { el.dataset.goo = 'swap'; return; }
    standing.current = !leaving;
    const bar = document.querySelector('.nav-bar')?.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    // The words only show where the liquid already is. The button fades in instead: a clip would keep it from being tapped.
    const words = el.querySelector('p');
    const w = words?.getBoundingClientRect();
    const draw = (t: number) => {
      if (!bar) return;
      const { path: d, left, right } = budding(b, bar.top, b.left + 62, t);
      path.setAttribute('d', d);
      if (words && w) words.style.clipPath = `inset(0 ${Math.max(0, w.right - right + 6)}px 0 ${Math.max(0, left + 6 - w.left)}px)`;
    };
    if (leaving) {
      if (bar) el.dataset.goo = 'out';
      const stop = run(280, (t) => draw(1 - t), () => { rest(); setLast(undefined); });
      return () => { stop(); rest(); };
    }
    if (!bar || reducedMotion()) return;
    const wait = Math.max(0, coveredUntil.current - performance.now());
    el.dataset.goo = 'in';
    el.style.setProperty('--wait', `${wait}ms`);
    const ms = wait + 380;
    const stop = run(ms, (t) => draw(part(t, wait / ms, 1)), rest);
    return () => { stop(); rest(); };
  }, [id, leaving, coveredUntil]);

  return (
    <>
      <svg className="goo-layer toast-goo" aria-hidden="true"><path ref={goo} /></svg>
      <div className="toast" role="status">
        {last && (
          <div key={last.id} ref={box} className="toast-box">
            <p>{last.toast.message}</p>
            {last.toast.action && <Button variant="quiet" onClick={last.toast.action.run}>{last.toast.action.label}</Button>}
          </div>
        )}
      </div>
    </>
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
