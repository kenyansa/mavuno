import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Failure, Field, focusFirstError, inputStyle, Submit, typedIn } from './form.tsx';

interface Props {
  label: string;
  hint?: string;
  send: string;
  least?: number;
  most?: number;
  work: { mutate: (words: string) => void; isPending: boolean; error: Error | null };
}
/** A few words, and a button to send them. */
export function WordsForm({ label, hint, send, least = 1, most = 1000, work }: Props) {
  const { t } = useTranslation();
  const [wrong, setWrong] = useState(false);
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const words = typedIn(form, 'words').trim();
        setWrong(words.length < least);
        if (words.length < least) focusFirstError(form);
        else work.mutate(words);
      }}
    >
      <Field label={label} hint={hint} error={wrong ? t('problem.write') : undefined}>
        {(props) => <textarea {...props} name="words" rows={3} maxLength={most} className={inputStyle} />}
      </Field>
      <Failure error={work.error} />
      <Submit busy={work.isPending}>{send}</Submit>
    </form>
  );
}
