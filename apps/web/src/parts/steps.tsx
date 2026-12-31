import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FieldError, TextButton } from './form.tsx';
import { Page } from './page.tsx';

interface StepPageProps {
  title: string;
  number: number;
  count: number;
  onBack: (() => void) | undefined;
  onNext: () => void;
  children: ReactNode;
}

/** One question on a screen of its own. Give it a key, so that each question gets the focus. */
export function StepPage({ title, number, count, onBack, onNext, children }: StepPageProps) {
  const { t } = useTranslation();
  return (
    <Page title={title}>
      <p className="text-base text-soft">{t('harvest.step', { number, count })}</p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onNext();
        }}
      >
        {children}
        <button
          type="submit"
          className="mt-8 min-h-12 w-full cursor-pointer rounded-md bg-leaf px-6 py-3 font-semibold text-white hover:bg-leaf-dark"
        >
          {t('harvest.next')}
        </button>
      </form>
      {onBack && (
        <p className="mt-4">
          <TextButton onClick={onBack}>{t('harvest.back')}</TextButton>
        </p>
      )}
    </Page>
  );
}

interface ChoicesProps<Value extends string | number> {
  legend: string;
  options: readonly { value: Value; text: string; note?: string }[];
  value: Value | null;
  error: string | undefined;
  onChange: (value: Value) => void;
}

/** A list to pick one from, with rows that are easy to tap. */
export function Choices<Value extends string | number>({ legend, options, value, error, onChange }: ChoicesProps<Value>) {
  return (
    <fieldset className="mt-4" aria-describedby={error ? 'choice-error' : undefined}>
      <legend className="sr-only">{legend}</legend>
      <div className="divide-y divide-line/40 border-y border-line/40">
        {options.map((option, index) => (
          <label key={option.value} className="flex min-h-14 cursor-pointer items-center gap-4 py-2">
            <input
              type="radio"
              name="choice"
              checked={value === option.value}
              aria-invalid={error && index === 0 ? true : undefined}
              onChange={() => onChange(option.value)}
              className="size-6 shrink-0 accent-leaf"
            />
            <span>
              <span className="font-semibold">{option.text}</span>
              {option.note && <span className="block text-base text-soft">{option.note}</span>}
            </span>
          </label>
        ))}
      </div>
      <FieldError id="choice-error" error={error} />
    </fieldset>
  );
}
