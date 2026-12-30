import { useEffect, useRef, useState } from 'react';
import type { Profile, Target } from '../types';
import { parseBackup, toBackup, type BackupResult } from '../lib/backup';
import { localDate, proteinFor, targetFor } from '../lib/calc';
import { readAll, replaceAll } from '../lib/db';
import { Sticker } from '../ui/Emoji';
import { Button, RoundButton, Sheet, formatAmount, formatWhole, useSave } from '../ui';
import { Fused, Wave } from '../ui/Goo';
import { useCount } from '../ui/motion';
import { goalEmoji, goalLabel, Setup, TargetStep } from './Setup';

const LAST_BACKUP = 'calorie-counter:last-backup';
/** Never split over two lines. */
const niceDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/ /g, '\u00a0');

const count = (n: number, one: string, many: string) => `${formatWhole(n)} ${n === 1 ? one : many}`;

function lastBackup(): string | undefined {
  try {
    return localStorage.getItem(LAST_BACKUP) ?? undefined;
  } catch {
    return undefined;
  }
}

type View = 'menu' | 'targets' | 'details';
interface Props { profile: Profile; targets: Target[]; onChanged(): Promise<void>; onClose(): void }

export function Settings({ profile, targets, onChanged, onClose }: Props) {
  const [view, setView] = useState<View>('menu');
  const [saved, setSaved] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const today = localDate();
  const kcal = targetFor(targets, today) ?? 0;
  const protein = proteinFor(targets, today, profile);
  const shownKcal = useCount(kcal);
  const shownProtein = useCount(protein);

  useEffect(() => {
    if (view !== 'menu') return;
    window.scrollTo(0, 0);
    heading.current?.focus();
  }, [view]);

  const back = () => setView('menu');
  const done = async () => {
    await onChanged();
    setSaved(true);
    back();
  };

  if (view === 'targets') {
    return <TargetStep profile={profile} current={{ kcal, protein }} submitLabel="Save" onBack={back} onDone={done} />;
  }
  if (view === 'details') return <Setup initial={profile} submitLabel="Save" onCancel={back} onDone={done} />;

  return (
    <main className="page settings">
      <div className="settings-opening form-opening">
        <Wave color="var(--move)" />
        <header className="page-head">
          <h1 ref={heading} tabIndex={-1}>Settings</h1>
          <RoundButton icon="close" onClick={onClose} />
        </header>
        <div className="settings-about">
          <Sticker emoji={goalEmoji(profile.goal)} size="lg" />
          <dl>
            <div><dt>Goal</dt><dd>{goalLabel(profile.goal)}</dd></div>
            <div><dt>Weight</dt><dd>{formatAmount(profile.weightKg)} kg</dd></div>
          </dl>
        </div>
      </div>

      <section className="stack">
        <h2>Daily targets</h2>
        <Fused as="dl" cols={[1.35, 1]} fills={['var(--main)', 'var(--protein)']}>
          <div className="settings-figure"><dt><Sticker emoji="🔥" size="sm" />Calories</dt><dd>{formatWhole(shownKcal)} <span>kcal</span></dd></div>
          <div className="settings-figure"><dt><Sticker emoji="🍗" size="sm" />Protein</dt><dd>{formatWhole(shownProtein)} <span>g</span></dd></div>
        </Fused>
        <div role="status">{saved && <p className="settings-status done"><StatusIcon done />Saved. New targets apply from today, and earlier days keep theirs.</p>}</div>
        <div className="settings-actions">
          <Button onClick={() => { setSaved(false); setView('details'); }}>Update goal or body details</Button>
          <Button onClick={() => { setSaved(false); setView('targets'); }}>Set targets myself</Button>
        </div>
      </section>

      <Backup onRestored={onChanged} />
    </main>
  );
}

/** A tick in a circle when done, otherwise an exclamation mark. */
function StatusIcon({ done }: { done?: boolean }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d={done ? 'm8 12.5 2.75 2.75L16 9.5' : 'M12 7.5v5.5M12 16.25v.01'} />
    </svg>
  );
}

function Backup({ onRestored }: { onRestored(): Promise<void> }) {
  // Read ahead of the tap: Safari only opens the share sheet straight from a tap.
  const [ready, setReady] = useState<string>();
  const [last, setLast] = useState(lastBackup);
  const [lastAtOpening] = useState(last);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const [pending, setPending] = useState<Extract<BackupResult, { ok: true }>>();
  const file = useRef<HTMLInputElement>(null);
  const restore = useSave();

  function prepare() {
    readAll().then((data) => setReady(data && toBackup(data)), (e: unknown) => {
      console.error(e);
      setMessage({ text: 'Your log couldn’t be read, so there is nothing to back up yet.', error: true });
    });
  }
  useEffect(prepare, []);

  async function save() {
    if (!ready) return;
    setMessage(undefined);
    const backup = new File([ready], `caleroo-backup-${localDate()}.json`, { type: 'application/json' });
    let shared = false;
    if (navigator.canShare?.({ files: [backup] })) {
      try {
        await navigator.share({ files: [backup] });
        shared = true;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return; // Closed without choosing.
        console.error(e);
      }
    }
    if (!shared) {
      const url = URL.createObjectURL(backup);
      const link = document.createElement('a');
      link.href = url;
      link.download = backup.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
    const now = new Date().toISOString();
    try {
      localStorage.setItem(LAST_BACKUP, now);
    } catch {
      // Only the reminder text is lost.
    }
    setLast(now);
    setMessage({ text: 'Backup created. Keep the file somewhere safe, such as iCloud Drive.' });
  }

  async function choose(chosen: File | undefined) {
    if (!chosen) return;
    setMessage(undefined);
    const text = await chosen.text().catch(() => '');
    const result = parseBackup(text);
    if (result.ok) setPending(result);
    else setMessage({ text: result.problem, error: true });
  }

  return (
    <section className="stack">
      <h2>Backup</h2>
      <p>Your log is stored only on this phone. A backup is a file with your foods, log, weights, body details and targets.</p>
      <p key={last} className={`settings-status${last ? ' done' : ''}${last !== lastAtOpening ? ' fresh' : ''}`}>
        <StatusIcon done={Boolean(last)} />
        {last ? `Last backup: ${niceDate(last)}` : 'No backup made on this phone yet'}
      </p>
      <div className="settings-pair">
        <Button variant="primary" disabled={!ready} onClick={() => void save()}>Save a backup</Button>
        <Button variant="quiet" onClick={() => file.current?.click()}>Restore</Button>
      </div>
      <input
        ref={file} type="file" accept=".json,application/json" hidden aria-label="Backup file"
        onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }}
      />
      <div role="status">{message && <p className={message.error ? 'error-text' : 'hint'}>{message.text}</p>}</div>

      {pending && (
        <Sheet title="Replace everything on this phone?" onClose={() => setPending(undefined)}>
          <div className="stack">
            <p>
              This backup from {niceDate(pending.exportedAt)} has {count(pending.data.entries.length, 'log entry', 'log entries')}{' '}
              and {count(pending.data.foods.length, 'food', 'foods')}. It replaces your current log, foods, weights and targets, which can’t be undone.
            </p>
            {restore.error && <p className="error-text" role="alert">{restore.error}</p>}
            <Button
              variant="primary" disabled={restore.busy}
              onClick={() => void restore.run(async () => {
                await replaceAll(pending.data);
                setPending(undefined);
                await onRestored();
                prepare();
                setMessage({ text: 'Backup restored.' });
              }, 'The backup couldn’t be restored. Your current log is unchanged.')}
            >
              Replace with backup
            </Button>
            <Button disabled={restore.busy} onClick={() => setPending(undefined)}>Keep what I have</Button>
          </div>
        </Sheet>
      )}
    </section>
  );
}
