import { useState, type FormEvent } from 'react';
import type { Nutrition } from '../types';
import { Emoji, Sticker } from '../ui/Emoji';
import { Button, Field, focusFirstError, formatWhole, parseNumber, toInput, useSave } from '../ui';

interface Value { name: string; kcal: number; nutrition?: Nutrition }

const MACROS = [
  ['protein', 'Protein', '🍗', 'protein'], ['carbs', 'Carbs', '🍞', 'carbs'], ['fat', 'Fat', '🥑', 'fat'],
] as const;

interface Props {
  kind: 'quick' | 'exercise';
  initial?: Value;
  /** Sticker beside the calories. */
  emoji?: string;
  submitLabel: string;
  onSubmit(value: Value): Promise<void>;
}

/** Name and calories, for quick-adds and exercise. Quick-adds can also have macros. */
export function CaloriesForm({ kind, initial, emoji, submitLabel, onSubmit }: Props) {
  const exercise = kind === 'exercise';
  const [name, setName] = useState(initial?.name ?? '');
  const [text, setText] = useState(toInput(initial?.kcal));
  const [macros, setMacros] = useState({
    protein: toInput(initial?.nutrition?.protein), carbs: toInput(initial?.nutrition?.carbs), fat: toInput(initial?.nutrition?.fat),
  });
  const [error, setError] = useState<string>();
  const [macroError, setMacroError] = useState<Partial<Record<keyof typeof macros, string>>>({});
  const save = useSave();
  const kcal = parseNumber(text) ?? 0;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const known: Partial<Nutrition> = {};
    const wrong: typeof macroError = {};
    if (!exercise) {
      for (const [key] of MACROS) {
        if (!macros[key].trim()) continue;
        const grams = parseNumber(macros[key]);
        if (grams === undefined || grams > 1000) wrong[key] = 'Enter grams, up to 1,000';
        else known[key] = grams;
      }
    }
    setMacroError(wrong);
    const badKcal = !(kcal >= 1 && kcal <= 10000);
    if (badKcal || Object.keys(wrong).length > 0) {
      if (badKcal) setError('Enter calories from 1 to 10,000');
      focusFirstError(e.currentTarget);
      return;
    }
    void save.run(() => onSubmit({
      name: name.trim() || (exercise ? 'Exercise' : 'Quick add'),
      kcal,
      // Explicitly undefined when empty, so clearing the fields also clears an edited entry.
      ...(!exercise && { nutrition: Object.keys(known).length > 0 ? { kcal, ...known } : undefined }),
    }));
  }

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <Field
        className="field-lead figure-block" block={{ color: exercise ? 'var(--move)' : 'var(--main)', sticker: 64 }}
        label={<><Sticker emoji={emoji ?? (exercise ? '💪' : '🔥')} size="lg" />{exercise ? 'Calories burned' : 'Calories'}</>}
        suffix="kcal" inputMode="decimal" value={text} error={error}
        hint={exercise
          ? `Half counts towards your day, because burn estimates tend to run high.${kcal > 0 ? ` This adds ${formatWhole(kcal / 2)} kcal.` : ''}`
          : undefined}
        onChange={(e) => { setText(e.target.value); setError(undefined); }}
      />
      {!exercise && (
        <div className="stack-tight">
          <div className="field-row">
            {MACROS.map(([key, label, icon, tone]) => (
              <Field
                key={key} className={`field-${tone}`} label={<><Emoji>{icon}</Emoji> {label}</>}
                suffix="g" inputMode="decimal" value={macros[key]} error={macroError[key]}
                onChange={(e) => {
                  const { value } = e.target;
                  setMacros((old) => ({ ...old, [key]: value }));
                  setMacroError((old) => ({ ...old, [key]: undefined }));
                }}
              />
            ))}
          </div>
          <p className="hint">Optional. Add protein if you know it, so it counts towards your goal.</p>
        </div>
      )}
      <Field
        label="Name (optional)" placeholder={exercise ? 'Such as running' : 'Such as lunch out'}
        autoCapitalize="sentences" value={name} onChange={(e) => setName(e.target.value)}
      />
      {save.error && <p className="error-text" role="alert">{save.error}</p>}
      <Button type="submit" variant="primary" disabled={save.busy}>{save.busy ? 'Saving' : submitLabel}</Button>
    </form>
  );
}
