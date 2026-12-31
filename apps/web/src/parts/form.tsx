import { useId, type ComponentProps, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiFailure } from '../api.ts';

export const inputStyle =
  'mt-1 block min-h-12 w-full rounded-md border border-line bg-white px-3 py-2 aria-invalid:border-2 aria-invalid:border-alert disabled:bg-paper disabled:text-soft';

interface Described {
  id: string;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
}

interface FieldProps {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  optional?: boolean;
  /** The input. It must take these, which tie it to its label, hint and error. */
  children: (props: Described) => ReactNode;
}

export function Field({ label, hint, error, optional = false, children }: FieldProps) {
  const { t } = useTranslation();
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="mt-6">
      <label htmlFor={id} className="font-semibold">
        {label} {optional && <span className="font-normal text-soft">({t('signUp.optional')})</span>}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="text-base text-soft">
          {hint}
        </p>
      )}
      {children({ id, 'aria-describedby': describedBy || undefined, 'aria-invalid': error ? true : undefined })}
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}

export function FieldError({ id, error }: { id: string; error: string | undefined }) {
  if (!error) return null;
  return (
    <p id={id} className="mt-1 text-base font-semibold text-alert">
      {error}
    </p>
  );
}

/** Why the last try failed. Read aloud as soon as it appears. */
export function Failure({ error }: { error: unknown }) {
  const { t } = useTranslation();
  if (!error) return null;
  return (
    <p role="alert" className="mt-6 rounded-md border-2 border-alert bg-white px-4 py-3 font-semibold text-alert">
      {t(`errors.${error instanceof ApiFailure ? error.code : 'server_error'}`)}
    </p>
  );
}

export function Submit({ busy, children }: { busy: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <button
      type="submit"
      // Not "disabled", which would lose the keyboard's place on the page.
      aria-disabled={busy}
      onClick={(event) => {
        if (busy) event.preventDefault();
      }}
      className="mt-8 min-h-12 w-full cursor-pointer rounded-md bg-leaf px-6 py-3 font-semibold text-white hover:bg-leaf-dark aria-disabled:cursor-wait aria-disabled:bg-soft"
    >
      {busy ? t('sending') : children}
    </button>
  );
}

export function TextButton(props: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      {...props}
      className="min-h-11 cursor-pointer font-semibold text-leaf underline underline-offset-4 hover:text-leaf-dark"
    />
  );
}

/** Goes to the first field with an error, once React has marked it. */
export function focusFirstError(form: HTMLFormElement): void {
  requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid=true]')?.focus());
}

/** What was typed in one field. */
export function typedIn(form: HTMLFormElement, name: string): string {
  const value = new FormData(form).get(name);
  return typeof value === 'string' ? value : '';
}
