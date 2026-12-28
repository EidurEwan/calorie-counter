import { useState, type FormEvent } from 'react';
import { Button, Field, focusFirstError, formatWhole, parseNumber, toInput, useSave } from '../ui';

interface Props {
  kind: 'quick' | 'exercise';
  initial?: { name: string; kcal: number };
  submitLabel: string;
  onSubmit(value: { name: string; kcal: number }): Promise<void>;
}

/** Name and calories, for quick-adds and exercise. */
export function CaloriesForm({ kind, initial, submitLabel, onSubmit }: Props) {
  const exercise = kind === 'exercise';
  const [name, setName] = useState(initial?.name ?? '');
  const [text, setText] = useState(toInput(initial?.kcal));
  const [error, setError] = useState<string>();
  const save = useSave();
  const kcal = parseNumber(text) ?? 0;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!(kcal >= 1 && kcal <= 10000)) {
      setError('Enter calories from 1 to 10,000');
      focusFirstError(e.currentTarget);
      return;
    }
    void save.run(() => onSubmit({ name: name.trim() || (exercise ? 'Exercise' : 'Quick add'), kcal }));
  }

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <Field
        label={exercise ? 'Calories burned' : 'Calories'} suffix="kcal" inputMode="decimal" value={text} error={error}
        hint={exercise
          ? `Half counts towards your day, because burn estimates tend to run high.${kcal > 0 ? ` This adds ${formatWhole(kcal / 2)} kcal.` : ''}`
          : undefined}
        onChange={(e) => { setText(e.target.value); setError(undefined); }}
      />
      <Field
        label="Name (optional)" placeholder={exercise ? 'Such as running' : 'Such as lunch out'}
        autoCapitalize="sentences" value={name} onChange={(e) => setName(e.target.value)}
      />
      {save.error && <p className="error-text" role="alert">{save.error}</p>}
      <Button type="submit" variant="primary" disabled={save.busy}>{save.busy ? 'Saving' : submitLabel}</Button>
    </form>
  );
}
