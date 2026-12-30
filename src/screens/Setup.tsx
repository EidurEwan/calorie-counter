import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Activity, Goal, Profile, Sex } from '../types';
import { LOW_TARGET, PROTEIN_PER_KG, suggestProtein, suggestTarget } from '../lib/calc';
import { saveSetup } from '../lib/db';
import { Sticker } from '../ui/Emoji';
import { Wave } from '../ui/Goo';
import { Button, Choice, Count, Field, focusFirstError, formatAmount, formatWhole, parseNumber, toInput, useSave } from '../ui';

const activities: { value: Activity; label: string; detail: string; emoji: string }[] = [
  { value: 'sedentary', emoji: '🪑', label: 'Mostly sitting', detail: 'Desk work, driving, little walking' },
  { value: 'light', emoji: '🚶', label: 'On your feet some of the day', detail: 'Regular walking, light chores' },
  { value: 'moderate', emoji: '👟', label: 'On your feet most of the day', detail: 'Shop work, teaching, nursing' },
  { value: 'active', emoji: '🔨', label: 'Physical work', detail: 'Building, farming, heavy lifting' },
];

const goals: { value: Goal; label: string; detail: string; emoji: string }[] = [
  { value: 'lose', emoji: '🥗', label: 'Lose weight', detail: 'A moderate cut below what you use' },
  { value: 'maintain', emoji: '⚖️', label: 'Stay the same', detail: 'Also shows your 7-day average' },
  { value: 'gain', emoji: '💪', label: 'Build muscle', detail: 'A little above what you use' },
];

export const goalLabel = (goal: Goal) => goals.find((g) => g.value === goal)?.label ?? '';
export const goalEmoji = (goal: Goal) => goals.find((g) => g.value === goal)?.emoji ?? '🎯';

const explain: Record<Goal, string> = {
  lose: 'This target sits moderately below that, for gradual weight loss.',
  maintain: 'This target matches it, to keep your weight steady.',
  gain: 'This target sits a little above that, for gradual weight gain.',
};

const limits = {
  age: { min: 18, max: 100, message: 'Enter an age from 18 to 100' },
  heightCm: { min: 120, max: 230, message: 'Enter a height from 120 to 230 cm' },
  weightKg: { min: 30, max: 300, message: 'Enter a weight from 30 to 300 kg' },
};
type NumberKey = keyof typeof limits;

interface SetupProps {
  onDone(): Promise<void>;
  /** Set when changing details later, rather than on first use. */
  initial?: Profile; onCancel?(): void; submitLabel?: string;
}

/** Where a suggestion starts counting: close by, and with as many digits, so the text around it stays put. */
const countFrom = (n: number) => Math.max(10 ** (String(Math.round(n)).length - 1), Math.round(n * 0.8));

export function Setup({ onDone, initial, onCancel, submitLabel = 'Start' }: SetupProps) {
  const [sex, setSex] = useState<Sex | undefined>(initial?.sex);
  const [activity, setActivity] = useState<Activity | undefined>(initial?.activity);
  const [goal, setGoal] = useState<Goal | undefined>(initial?.goal);
  const [numbers, setNumbers] = useState<Record<NumberKey, string>>({
    age: toInput(initial?.age), heightCm: toInput(initial?.heightCm), weightKg: toInput(initial?.weightKg),
  });
  const [errors, setErrors] = useState<Partial<Record<NumberKey | 'sex' | 'activity' | 'goal', string>>>({});
  const [profile, setProfile] = useState<Profile>();

  useEffect(() => { if (!profile) window.scrollTo(0, 0); }, [profile]);

  const clear = (key: keyof typeof errors) => setErrors((old) => ({ ...old, [key]: undefined }));
  const bind = (key: NumberKey) => ({
    value: numbers[key],
    error: errors[key],
    onChange: (e: { target: { value: string } }) => {
      const { value } = e.target;
      setNumbers((old) => ({ ...old, [key]: value }));
      clear(key);
    },
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const next: typeof errors = {};
    const read = (key: NumberKey) => {
      const n = parseNumber(numbers[key]);
      const { min, max, message } = limits[key];
      if (n === undefined || n < min || n > max) next[key] = message;
      return n ?? 0;
    };
    const age = Math.floor(read('age'));
    const heightCm = read('heightCm');
    const weightKg = read('weightKg');
    if (!sex) next.sex = 'Choose one';
    if (!activity) next.activity = 'Choose the closest match';
    if (!goal) next.goal = 'Choose a goal';
    setErrors(next);
    if (!sex || !activity || !goal || Object.keys(next).length > 0) {
      focusFirstError(e.currentTarget);
      return;
    }
    setProfile({ ...initial, sex, age, heightCm, weightKg, activity, goal });
  }

  if (profile) {
    return <TargetStep profile={profile} submitLabel={submitLabel} onBack={() => setProfile(undefined)} onDone={onDone} />;
  }

  return (
    <main className="page setup">
      <header className="setup-intro form-opening">
        <Wave color="var(--main)" />
        <h1>{initial ? 'Your details' : 'Set your daily targets'}</h1>
        <Sticker emoji="🎯" size="lg" />
        <p>
          {initial ? 'Your calorie and protein targets are worked out again from these.'
            : 'A few details give you starting targets for calories and protein. They stay on this phone.'}
        </p>
      </header>
      <form className="stack" onSubmit={submit} noValidate>
        <div className="setup-group">
          <Choice
            legend="Sex" hint="The calorie formula uses different values for each." inline error={errors.sex}
            value={sex} onChange={(v) => { setSex(v); clear('sex'); }}
            options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }]}
          />
          <Field label="Age" suffix="years" inputMode="numeric" {...bind('age')} />
          <div className="setup-pair">
            <Field label="Height" suffix="cm" inputMode="decimal" {...bind('heightCm')} />
            <Field label="Weight" suffix="kg" inputMode="decimal" {...bind('weightKg')} />
          </div>
        </div>
        <div className="setup-group setup-topic">
          <Choice
            legend="A normal day" hint="Leave workouts out. You add those separately when you do them."
            error={errors.activity} value={activity} options={activities}
            onChange={(v) => { setActivity(v); clear('activity'); }}
          />
        </div>
        <div className="setup-group setup-topic">
          <Choice
            legend="Goal" error={errors.goal} value={goal} options={goals}
            onChange={(v) => { setGoal(v); clear('goal'); }}
          />
        </div>
        <div className="button-row">
          {onCancel && <Button onClick={onCancel}>Cancel</Button>}
          <Button type="submit" variant="primary">See my targets</Button>
        </div>
      </form>
    </main>
  );
}

interface TargetStepProps {
  profile: Profile; submitLabel: string; onBack(): void; onDone(): Promise<void>;
  /** Values in use now. Without them, the fields start from the calculated ones. */
  current?: { kcal: number; protein: number };
}

export function TargetStep({ profile, submitLabel, current, onBack, onDone }: TargetStepProps) {
  const suggestion = suggestTarget(profile);
  const suggestedProtein = suggestProtein(profile);
  const [text, setText] = useState(String(current?.kcal ?? suggestion.kcal));
  const [proteinText, setProteinText] = useState(String(current?.protein ?? suggestedProtein));
  const [error, setError] = useState<string>();
  const [proteinError, setProteinError] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  const save = useSave();
  const kcal = parseNumber(text);

  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus();
  }, []);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const rounded = kcal === undefined ? 0 : Math.round(kcal);
    const protein = parseNumber(proteinText);
    const badKcal = rounded < 1 || rounded > 10000;
    const badProtein = protein === undefined || protein < 1 || protein > 500;
    if (badKcal) setError('Enter a target from 1 to 10,000 kcal');
    if (badProtein) setProteinError('Enter a goal from 1 to 500 g');
    if (badKcal || badProtein) {
      focusFirstError(e.currentTarget);
      return;
    }
    void save.run(async () => {
      await saveSetup(profile, rounded, Math.round(protein));
      await onDone();
    });
  }

  return (
    <main className="page setup">
      <header className="setup-intro form-opening">
        <Wave color="var(--main)" />
        <h1 ref={heading} tabIndex={-1}>Your daily targets</h1>
        <Sticker emoji={goalEmoji(profile.goal)} size="lg" />
        <p>
          You use about {formatWhole(suggestion.maintenance)} kcal on a normal day without workouts.{' '}
          {explain[profile.goal]}
        </p>
      </header>
      <form className="stack" onSubmit={submit} noValidate>
        <Field
          className="field-lead figure-block setup-result setup-result-main" block={{ color: 'var(--main)', sticker: 44 }}
          label={<><Sticker emoji="🔥" />Calories</>} suffix="kcal" inputMode="numeric" value={text} error={error}
          hint={<>Suggested: <Count value={suggestion.kcal} from={countFrom(suggestion.kcal)} /> kcal. Change it if you already have a target.</>}
          onChange={(e) => { setText(e.target.value); setError(undefined); }}
        />
        <div role="status">
          {kcal !== undefined && kcal > 0 && kcal < LOW_TARGET && (
            <p className="notice">
              Below {formatWhole(LOW_TARGET)} kcal it is hard to get enough nutrients. Check with a doctor or
              dietitian before using a target this low.
            </p>
          )}
        </div>
        <Field
          className="field-lead figure-block setup-result" block={{ color: 'var(--protein)', sticker: 44 }}
          label={<><Sticker emoji="🍗" />Protein</>} suffix="g" inputMode="numeric" value={proteinText} error={proteinError}
          hint={<>Suggested: <Count value={suggestedProtein} from={countFrom(suggestedProtein)} />{` g, based on ${formatAmount(PROTEIN_PER_KG[profile.goal])} g per kg of body weight${profile.weightKg > 25 * (profile.heightCm / 100) ** 2 ? ', adjusted for your height' : ''}.`}</>}
          onChange={(e) => { setProteinText(e.target.value); setProteinError(undefined); }}
        />
        <p className="hint">
          These are estimates from standard formulas, and real needs vary. If you have kidney disease or are pregnant,
          ask your doctor what suits you.
        </p>
        {save.error && <p className="error-text" role="alert">{save.error}</p>}
        <div className="button-row">
          <Button onClick={onBack} disabled={save.busy}>Back</Button>
          <Button type="submit" variant="primary" disabled={save.busy}>{save.busy ? 'Saving' : submitLabel}</Button>
        </div>
      </form>
    </main>
  );
}
