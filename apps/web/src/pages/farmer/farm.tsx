import { saveFarmSchema, type Farm, type Me, type SaveFarm } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { api, farmsQuery, meQuery } from '../../api.ts';
import { Failure, Field, focusFirstError, inputStyle, Submit, typedIn } from '../../parts/form.tsx';
import { Page } from '../../parts/page.tsx';
import { PinField } from '../../parts/pin-field.tsx';
import { PlaceFields } from '../../parts/place-fields.tsx';
import { foundByApi, foundHere, NO_PROBLEMS } from '../../parts/problems.ts';
import { NotFound } from '../not-found.tsx';

/** Adds a farm, or changes the one in the address. */
export function EditFarm() {
  const { t } = useTranslation();
  const { id } = useParams();
  const farms = useQuery(farmsQuery);
  const me = useQuery(meQuery);
  const error = farms.error ?? me.error;
  if (error) return <Page title={t('farm.list')}><Failure error={error} /></Page>;
  if (!farms.data || !me.data) return <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  const farm = farms.data.find((one) => one.id === id);
  if (id && !farm) return <NotFound />;
  return <FarmForm farm={farm} me={me.data} />;
}

function FarmForm({ farm, me }: { farm: Farm | undefined; me: Me }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queries = useQueryClient();
  // A new farm is most often in the ward given at sign-up.
  const place = farm?.place ?? me.place;
  const [wardId, setWardId] = useState<number | null>(place.wardId);
  const [pin, setPin] = useState(farm?.pin ?? null);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const save = useMutation({
    mutationFn: async (sent: { input: SaveFarm; form: HTMLFormElement }) => {
      if (farm) await api.changeFarm(farm.id, sent.input);
      else await api.addFarm(sent.input);
    },
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: farmsQuery.queryKey });
      await navigate('/farms');
    },
    onError: (error, { form }) => {
      setProblems(foundByApi(error));
      focusFirstError(form);
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const checked = saveFarmSchema.safeParse({ name: typedIn(form, 'name'), wardId, pin });
    setProblems(foundHere(checked.error));
    if (checked.success) save.mutate({ input: checked.data, form });
    else focusFirstError(form);
  }
  const nameProblem = problems.get('name');

  return (
    <Page title={t(farm ? 'farm.change' : 'farm.add')}>
      <form onSubmit={submit} noValidate>
        <Field
          label={t('farm.name')}
          hint={t('farm.nameHint')}
          optional
          error={nameProblem && t(nameProblem === 'contact' ? 'fields.contact' : 'fields.productName')}
        >
          {(props) => <input {...props} name="name" defaultValue={farm?.name ?? ''} maxLength={60} className={inputStyle} />}
        </Field>
        <PlaceFields
          title={t('farm.place')}
          start={place}
          error={problems.has('wardId') ? t('fields.wardId') : undefined}
          onChange={setWardId}
        />
        <PinField wardId={wardId} pin={pin} error={problems.has('pin') ? t('errors.pin_too_far') : undefined} onChange={setPin} />
        {farm?.verified && <p className="mt-6">{t('farm.verifiedWarning')}</p>}
        <Failure error={save.error} />
        <Submit busy={save.isPending}>{t('farm.save')}</Submit>
      </form>
    </Page>
  );
}
