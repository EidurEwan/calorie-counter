import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Activity, Goal, Profile, Sex } from '../types';
import { LOW_TARGET, suggestTarget } from '../lib/calc';
import { saveSetup } from '../lib/db';
import { Button, Choice, Field, focusFirstError, formatWhole, parseNumber, useSave } from '../ui';

const activities: { value: Activity; label: string; detail: string }[] = [
  { value: 'sedentary', label: 'Mostly sitting', detail: 'Desk work, driving, little walking' },
  { value: 'light', label: 'On your feet some of the day', detail: 'Regular walking, light chores' },
  { value: 'moderate', label: 'On your feet most of the day', detail: 'Shop work, teaching, nursing' },
  { value: 'active', label: 'Physical work', detail: 'Building, farming, heavy lifting' },
];

const goals: { value: Goal; label: string; detail: string }[] = [
  { value: 'lose', label: 'Lose weight', detail: 'A moderate cut below what you use' },
  { value: 'maintain', label: 'Stay the same', detail: 'Also shows your 7-day average' },
  { value: 'gain', label: 'Build muscle', detail: 'A little above what you use' },
];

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

export function Setup({ onDone }: { onDone(): Promise<void> }) {
  const [sex, setSex] = useState<Sex>();
  const [activity, setActivity] = useState<Activity>();
  const [goal, setGoal] = useState<Goal>();
  const [numbers, setNumbers] = useState<Record<NumberKey, string>>({ age: '', heightCm: '', weightKg: '' });
  const [errors, setErrors] = useState<Partial<Record<NumberKey | 'sex' | 'activity' | 'goal', string>>>({});
  const [profile, setProfile] = useState<Profile>();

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
    setProfile({ sex, age, heightCm, weightKg, activity, goal });
  }

  if (profile) return <TargetStep profile={profile} onBack={() => setProfile(undefined)} onDone={onDone} />;

  return (
    <main className="page setup">
      <header className="setup-intro">
        <h1>Set your daily calories</h1>
        <p className="hint">A few details give you a starting target. They stay on this phone.</p>
      </header>
      <form className="stack" onSubmit={submit} noValidate>
        <Choice
          legend="Sex" hint="The calorie formula uses different values for each." inline error={errors.sex}
          value={sex} onChange={(v) => { setSex(v); clear('sex'); }}
          options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }]}
        />
        <Field label="Age" suffix="years" inputMode="numeric" {...bind('age')} />
        <Field label="Height" suffix="cm" inputMode="decimal" {...bind('heightCm')} />
        <Field label="Weight" suffix="kg" inputMode="decimal" {...bind('weightKg')} />
        <Choice
          legend="A normal day" hint="Leave workouts out. You add those separately when you do them."
          error={errors.activity} value={activity} options={activities}
          onChange={(v) => { setActivity(v); clear('activity'); }}
        />
        <Choice
          legend="Goal" error={errors.goal} value={goal} options={goals}
          onChange={(v) => { setGoal(v); clear('goal'); }}
        />
        <Button type="submit" variant="primary">See my target</Button>
      </form>
    </main>
  );
}

function TargetStep({ profile, onBack, onDone }: { profile: Profile; onBack(): void; onDone(): Promise<void> }) {
  const suggestion = suggestTarget(profile);
  const [text, setText] = useState(String(suggestion.kcal));
  const [error, setError] = useState<string>();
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
    if (rounded < 1 || rounded > 10000) {
      setError('Enter a target from 1 to 10,000 kcal');
      focusFirstError(e.currentTarget);
      return;
    }
    void save.run(async () => {
      await saveSetup(profile, rounded);
      await onDone();
    });
  }

  return (
    <main className="page setup">
      <header className="setup-intro">
        <h1 ref={heading} tabIndex={-1}>Your daily target</h1>
        <p>
          You use about {formatWhole(suggestion.maintenance)} kcal on a normal day without workouts.{' '}
          {explain[profile.goal]}
        </p>
      </header>
      <form className="stack" onSubmit={submit} noValidate>
        <Field
          label="Daily target" suffix="kcal" inputMode="numeric" value={text} error={error}
          hint={`Suggested: ${formatWhole(suggestion.kcal)} kcal. Change it if you already have a target.`}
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
        <p className="hint">This is an estimate from a standard formula. Real needs vary from person to person.</p>
        {save.error && <p className="error-text" role="alert">{save.error}</p>}
        <div className="button-row">
          <Button onClick={onBack} disabled={save.busy}>Back</Button>
          <Button type="submit" variant="primary" disabled={save.busy}>{save.busy ? 'Saving' : 'Start'}</Button>
        </div>
      </form>
    </main>
  );
}
