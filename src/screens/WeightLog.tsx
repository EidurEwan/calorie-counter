import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { LogEntry, Profile, Target, Weight } from '../types';
import { addDays, localDate, proteinFor, targetFor } from '../lib/calc';
import { deleteWeight, entriesBetween, getWeights, saveGoalWeight, saveSetup, saveWeight } from '../lib/db';
import { adviseTarget, daysBetween, estimate, lowWeight, NEEDS, trendOn, WINDOW, type Advice, type Estimate } from '../lib/weight';
import { Button, Count, Field, RoundButton, Sheet, focusFirstError, formatAmount, formatWhole, parseNumber, toInput, useSave } from '../ui';
import { Sticker } from '../ui/Emoji';
import { Droplet, Fused, Wave } from '../ui/Goo';
import { shortDay, WeightChart } from './WeightChart';

const MIN = 30, MAX = 300;
/** Rows of the list before "Show all". */
const SHOWN = 6;
/** Changes smaller than this read as steady. */
const STEADY = 0.05;

interface Props { profile: Profile; targets: Target[]; onChanged(): Promise<void>; onClose(): void }
type Open = { name: 'add' } | { name: 'edit'; weight: Weight } | { name: 'goal' };
interface Loaded { weights: Weight[]; entries: LogEntry[]; today: string }

export function WeightLog({ profile, targets, onChanged, onClose }: Props) {
  const [data, setData] = useState<Loaded>();
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Open>();
  const [all, setAll] = useState(false);
  const [removed, setRemoved] = useState<Weight>();
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    const today = localDate();
    try {
      const [weights, entries] = await Promise.all([getWeights(), entriesBetween(addDays(today, -WINDOW), today)]);
      setData({ weights, entries, today });
      setFailed(false);
    } catch (e) {
      console.error(e);
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus();
    void load();
  }, [load]);

  /** After something was saved. */
  const done = async () => {
    await Promise.all([load(), onChanged()]);
    setOpen(undefined);
  };

  const weights = data?.weights ?? [];
  const latest = weights.at(-1);
  const now = latest && trendOn(weights, latest.date);
  const monthAgo = latest && [addDays(latest.date, -28), weights[0]!.date].sort().at(-1)!;
  const change = latest && now! - trendOn(weights, monthAgo!);
  const undo = useSave();

  return (
    <main className="page weight">
      <div className="weight-top form-opening">
        <Wave color="var(--carbs)" shape="b" />
        <header className="page-head">
          <h1 ref={heading} tabIndex={-1}>Weight</h1>
          <RoundButton icon="close" onClick={onClose} />
        </header>
        {now !== undefined && (
          <div className="weight-lead">
            <p><strong><Count value={now} format={(n) => n.toFixed(1)} /></strong> kg</p>
            <p className="weight-change">{describeChange(change!, daysBetween(monthAgo!, latest!.date))}</p>
          </div>
        )}
        {data && !latest && <p>Weigh yourself now and then. The trend line smooths out daily ups and downs.</p>}
        {data && <Button variant="primary" onClick={() => setOpen({ name: 'add' })}>Add weight</Button>}
      </div>

      {failed && (
        <div role="alert" className="notice">
          <p>Your weights couldn’t be loaded.</p>
          <Button variant="quiet" onClick={() => void load()}>Try again</Button>
        </div>
      )}

      {data && (
        <>
          {latest && <section className="rise"><WeightChart weights={weights} goalKg={profile.goalKg} /></section>}
          <EstimateSection profile={profile} targets={targets} data={data} onGoal={() => setOpen({ name: 'goal' })} />
          <AdviceSection profile={profile} targets={targets} data={data} onSaved={done} />
          <div role="status" className="weight-status">
            {removed && (
              <p className="settings-status">
                <span>{formatAmount(removed.kg)}{'\u00a0'}kg on {shortDay(removed.date)} deleted</span>
                <Button variant="quiet" disabled={undo.busy} onClick={() => void undo.run(async () => { await saveWeight(removed); setRemoved(undefined); await done(); })}>Undo</Button>
              </p>
            )}
          </div>
          {latest && (
            <section className="weight-list">
              <h2>Weigh-ins</h2>
              <ul>
                {[...weights].reverse().slice(0, all ? undefined : SHOWN).map((w) => (
                  <li key={w.date}>
                    <button type="button" onClick={() => setOpen({ name: 'edit', weight: w })}>
                      <span>{longDay(w.date, data.today)}</span> <strong>{formatAmount(w.kg)} <small>kg</small></strong>
                    </button>
                  </li>
                ))}
              </ul>
              {!all && weights.length > SHOWN && <Button onClick={() => setAll(true)}>Show all {weights.length}</Button>}
            </section>
          )}
        </>
      )}

      {data && open && open.name !== 'goal' && (
        <WeightSheet
          weights={weights} today={data.today} initial={open.name === 'edit' ? open.weight : undefined} last={latest?.kg ?? profile.weightKg}
          onClose={() => setOpen(undefined)} onSaved={async () => { setRemoved(undefined); await done(); }}
          onDeleted={async (w) => { setRemoved(w); await done(); }}
        />
      )}
      {data && open?.name === 'goal' && <GoalSheet profile={profile} now={now ?? profile.weightKg} onClose={() => setOpen(undefined)} onSaved={done} />}
    </main>
  );
}

function longDay(date: string, today: string): string {
  if (date === today) return 'Today';
  if (date === addDays(today, -1)) return 'Yesterday';
  return new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', ...(date.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }),
  });
}

function describeChange(change: number, days: number): string {
  if (days < 7) return 'Trend. Changes show after a week.';
  const over = days < 14 ? 'the past week' : `the past ${Math.round(days / 7)} weeks`;
  return Math.abs(change) < 0.1 ? `Trend, steady over ${over}` : `Trend, ${change < 0 ? 'down' : 'up'} ${formatAmount(Math.abs(change))} kg over ${over}`;
}

const monthOf = (today: string, days: number) => {
  const date = new Date(`${addDays(today, Math.round(days))}T12:00:00`);
  return date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
};

/** A goal within this many kg counts as reached. */
const REACHED = 0.3;

function goalText(goal: number, e: Estimate, today: string, low: number): string {
  if (Math.abs(goal - e.now) <= REACHED) return 'You’re there now.';
  if (goal < low && goal < e.now) return 'This is low for your height, so no date is worked out. A doctor or dietitian can help.';
  const until = e.until(goal);
  if (!until) return Math.abs(e.perWeek) < STEADY ? 'Your weight is about steady, so there is no date yet.' : 'At this pace you wouldn’t reach it within 3 years.';
  if (until.days < 45) {
    const weeks = Math.max(1, Math.round(until.days / 7));
    return `In about ${weeks} ${weeks === 1 ? 'week' : 'weeks'}.`;
  }
  const soon = monthOf(today, until.soonest), late = until.latest === undefined ? undefined : monthOf(today, until.latest);
  if (late === soon) return `Around ${soon}.`;
  return `Around ${monthOf(today, until.days)}. ${late ? `Likely between ${soon} and ${late}.` : `${soon} at the earliest.`}`;
}

function EstimateSection({ profile, targets, data: { weights, today }, onGoal }: { profile: Profile; targets: Target[]; data: Loaded; onGoal(): void }) {
  const e = estimate(profile, targets, weights, today);
  const low = lowWeight(profile.heightCm);
  const pace = Math.abs(e.perWeek);
  const direction = pace < STEADY ? 'About steady' : `About ${formatAmount(pace)} kg ${e.perWeek < 0 ? 'less' : 'more'} a week`;
  const target = targetFor(targets, today) ?? 0;
  // Nothing useful can be said about eating less at a low weight.
  if (e.now < low && e.perWeek < 0) return null;
  return (
    <section className="weight-section rise">
      <h2>{profile.goal === 'lose' ? 'Weight loss estimate' : 'Weight estimate'}</h2>
      <Fused as="dl" cols={[1, 1]} fills={['var(--main)', 'var(--fat)']}>
        {[4, 12].map((weeks) => (
          <div key={weeks} className="settings-figure"><dt>In {weeks} weeks</dt><dd>{formatAmount(Math.max(e.after(7 * weeks), Math.min(e.now, low)))} <span>kg</span></dd></div>
        ))}
      </Fused>
      <p>
        <strong>{direction}</strong>, {e.measured ? 'at your pace over the past weeks.' : `if you eat your target of ${formatWhole(target)} kcal. After 3 weeks of weigh-ins this uses your real pace.`}
      </p>
      {pace > 0.01 * e.now && e.perWeek < 0 && (
        <p className="notice">That is faster than usually advised. Check with a doctor or dietitian, or raise your target.</p>
      )}
      <div className="weight-goal">
        <Sticker emoji="🎯" tone="carbs" />
        <strong>{profile.goalKg === undefined ? 'Goal weight' : `Goal: ${formatAmount(profile.goalKg)}\u00a0kg`}</strong>
        <p>{profile.goalKg === undefined ? 'Set one to see about when you could reach it.' : goalText(profile.goalKg, e, today, low)}</p>
        <Button variant="quiet" onClick={onGoal}>{profile.goalKg === undefined ? 'Set goal' : 'Change'}</Button>
      </div>
    </section>
  );
}

function AdviceSection({ profile, targets, data: { weights, entries, today }, onSaved }: { profile: Profile; targets: Target[]; data: Loaded; onSaved(): Promise<void> }) {
  const advice = adviseTarget(profile, targets, weights, entries, today);
  const current = targetFor(targets, today) ?? 0;
  const save = useSave();
  const [used, setUsed] = useState(false);
  return (
    <section className="weight-section rise">
      <h2>Target check</h2>
      <AdviceText advice={advice} current={current} used={used} />
      {advice.kind === 'change' && (
        <>
          <p className="weight-swap"><span>{formatWhole(current)}</span><svg viewBox="0 0 24 24" width="24" height="24" aria-label="to" role="img" className="icon"><path d="M5 12h13.5M12.5 6l6 6-6 6" /></svg><strong>{formatWhole(advice.kcal)}</strong> kcal a day</p>
          {save.error && <p className="error-text" role="alert">{save.error}</p>}
          <Button
            variant="primary" disabled={save.busy}
            onClick={() => void save.run(async () => { await saveSetup(profile, advice.kcal, proteinFor(targets, today, profile)); setUsed(true); await onSaved(); })}
          >
            {save.busy ? 'Saving' : `Use ${formatWhole(advice.kcal)} kcal`}
          </Button>
          <p className="hint">Your target only changes if you tap this. Earlier days keep theirs.</p>
        </>
      )}
    </section>
  );
}

function AdviceText({ advice, current, used }: { advice: Advice; current: number; used: boolean }) {
  switch (advice.kind) {
    case 'waiting':
      return (
        <>
          <p>After about 3 weeks, this compares what you ate with how your weight changed, and suggests a target that fits you better.</p>
          <ul className="weight-needs">
            <Need label="Weigh-ins" have={advice.weighIns} need={NEEDS.weighIns} />
            <Need label="Days between first and last" have={advice.days} need={NEEDS.days} />
            <Need label="Days with food logged" have={advice.foodDays} need={NEEDS.foodDays} />
          </ul>
          <p className="hint">Counted over the past {WINDOW / 7} weeks. Days with very little logged are left out.</p>
        </>
      );
    case 'settling':
      return <p>{used ? `Your new target of ${formatWhole(current)} kcal starts today.` : 'Your target changed recently.'} The next check is on {shortDay(advice.until)}, once your weight has had time to respond.</p>;
    case 'underweight':
      return <p className="notice">Your weight is low for your height, so the app won’t suggest eating less. A doctor or dietitian can help you choose a target.</p>;
    default: {
      const pace = Math.abs(advice.perWeek) < STEADY ? 'stayed about steady' : `went ${advice.perWeek < 0 ? 'down' : 'up'} about ${formatAmount(Math.abs(advice.perWeek))} kg a week`;
      return (
        <p>
          You ate about {formatWhole(advice.eaten)} kcal a day and your weight {pace}. That suggests your body uses about {formatWhole(Math.round(advice.maintenance / 10) * 10)} kcal a day without workouts.
          {advice.kind === 'fits' && ` Your target of ${formatWhole(current)} kcal still fits.`}
        </p>
      );
    }
  }
}

function Need({ label, have, need }: { label: string; have: number; need: number }) {
  return (
    <li>
      <p><span>{label}</span> <strong>{Math.min(have, need)}</strong> <span className="nutrient-of">of {need}</span></p>
      <Droplet share={have / need} color="var(--main)" />
    </li>
  );
}

interface WeightSheetProps {
  weights: Weight[]; today: string; initial?: Weight; /** Shown for comparison. */ last: number;
  onClose(): void; onSaved(): Promise<void>; onDeleted(w: Weight): Promise<void>;
}

function WeightSheet({ weights, today, initial, last, onClose, onSaved, onDeleted }: WeightSheetProps) {
  const [text, setText] = useState(initial ? toInput(initial.kg) : '');
  const [date, setDate] = useState(initial?.date ?? today);
  const [errors, setErrors] = useState<{ kg?: string; date?: string }>({});
  const save = useSave();
  const taken = weights.find((w) => w.date === date && w.date !== initial?.date);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const kg = parseNumber(text);
    const next: typeof errors = {};
    if (kg === undefined || kg < MIN || kg > MAX) next.kg = `Enter a weight from ${MIN} to ${MAX} kg`;
    if (!date || date > today) next.date = 'Choose today or an earlier day';
    setErrors(next);
    if (next.kg || next.date) { focusFirstError(e.currentTarget); return; }
    void save.run(async () => { await saveWeight({ date, kg: Math.round(kg! * 100) / 100 }, initial?.date); await onSaved(); });
  }
  return (
    <Sheet title={initial ? 'Edit weight' : 'Add weight'} onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <Field
          className="field-lead figure-block" block={{ color: 'var(--carbs)', sticker: 64 }}
          label={<><Sticker emoji="⚖️" size="lg" />Weight</>} suffix="kg" inputMode="decimal" value={text} error={errors.kg}
          hint={initial ? undefined : `Last: ${formatAmount(last)} kg`}
          onChange={(e) => { setText(e.target.value); setErrors((old) => ({ ...old, kg: undefined })); }}
        />
        <Field
          label="Day" type="date" max={today} value={date} error={errors.date}
          hint={taken ? `This replaces ${formatAmount(taken.kg)} kg on that day.` : undefined}
          onChange={(e) => { setDate(e.target.value); setErrors((old) => ({ ...old, date: undefined })); }}
        />
        <p className="hint">Mornings before breakfast give the most even results.</p>
        {save.error && <p className="error-text" role="alert">{save.error}</p>}
        <Button type="submit" variant="primary" disabled={save.busy}>{save.busy ? 'Saving' : initial ? 'Save changes' : 'Save weight'}</Button>
        {initial && (
          <div className="entry-remove">
            <Button variant="quiet" disabled={save.busy} onClick={() => void save.run(async () => { await deleteWeight(initial.date); await onDeleted(initial); }, 'Couldn’t delete this weight. Try again.')}>Delete weight</Button>
          </div>
        )}
      </form>
    </Sheet>
  );
}

function GoalSheet({ profile, now, onClose, onSaved }: { profile: Profile; now: number; onClose(): void; onSaved(): Promise<void> }) {
  const [text, setText] = useState(toInput(profile.goalKg));
  const [error, setError] = useState<string>();
  const save = useSave();
  const kg = parseNumber(text), low = lowWeight(profile.heightCm);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (kg === undefined || kg < MIN || kg > MAX) {
      setError(`Enter a weight from ${MIN} to ${MAX} kg`);
      focusFirstError(e.currentTarget);
      return;
    }
    void save.run(async () => { await saveGoalWeight(kg); await onSaved(); });
  }
  return (
    <Sheet title="Goal weight" onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <Field
          className="field-lead figure-block" block={{ color: 'var(--carbs)', sticker: 64 }}
          label={<><Sticker emoji="🎯" size="lg" />Goal</>} suffix="kg" inputMode="decimal" value={text} error={error}
          hint={`Your trend is ${formatAmount(now)} kg now. The goal doesn’t change your calorie target.`}
          onChange={(e) => { setText(e.target.value); setError(undefined); }}
        />
        <div role="status">
          {kg !== undefined && kg >= MIN && kg < low && <p className="notice">Below {formatWhole(Math.ceil(low))} kg is low for your height. Check with a doctor or dietitian first.</p>}
        </div>
        {save.error && <p className="error-text" role="alert">{save.error}</p>}
        <Button type="submit" variant="primary" disabled={save.busy}>{save.busy ? 'Saving' : 'Save goal'}</Button>
        {profile.goalKg !== undefined && (
          <div className="entry-remove"><Button variant="quiet" disabled={save.busy} onClick={() => void save.run(async () => { await saveGoalWeight(undefined); await onSaved(); })}>Remove goal</Button></div>
        )}
      </form>
    </Sheet>
  );
}

/** The way in, on Today. */
export function WeightCard({ weights, onOpen }: { weights: Weight[]; onOpen(): void }) {
  const latest = weights.at(-1);
  return (
    <button type="button" className="weight-card" onClick={onOpen}>
      <Sticker emoji="⚖️" tone="carbs" />
      <span>Weight <span className="weight-card-note">{latest ? 'Trend and estimate' : 'Log it to see your trend'}</span></span>
      {latest && <strong>{formatAmount(trendOn(weights, latest.date))} <small>kg</small></strong>}
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="icon"><path d="M9.5 5.5 16 12l-6.5 6.5" /></svg>
    </button>
  );
}
