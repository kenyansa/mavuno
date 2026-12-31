import type { Place, WardPlace } from '@mavuno/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { placesQuery } from '../api.ts';
import { Field, inputStyle, TextButton } from './form.tsx';

interface ChoiceProps {
  label: string;
  /** Where the list is, or null until the choice before it is made. */
  url: string | null;
  value: string;
  error?: string | undefined;
  onChange: (value: string) => void;
}

function Choice({ label, url, value, error, onChange }: ChoiceProps) {
  const { t } = useTranslation();
  const { data, isFetching, isError, refetch } = useQuery({ ...placesQuery(url ?? ''), enabled: url !== null });
  const places: Place[] = data ?? [];
  return (
    <Field label={label} error={error}>
      {(props) => (
        <>
          <select
            {...props}
            value={value}
            disabled={!places.length}
            onChange={(event) => onChange(event.target.value)}
            className={inputStyle}
          >
            <option value="">{isFetching ? t('loading') : t('signUp.choose')}</option>
            {places.map((place) => (
              <option key={place.id} value={place.id}>
                {place.name}
              </option>
            ))}
          </select>
          {isError && (
            <p role="alert" className="text-base">
              {t('signUp.placeFailed')} <TextButton onClick={() => void refetch()}>{t('signUp.retry')}</TextButton>
            </p>
          )}
        </>
      )}
    </Field>
  );
}

interface PlaceFieldsProps {
  title: string;
  hint?: string;
  /** What is chosen at first. */
  start?: WardPlace;
  error: string | undefined;
  onChange: (wardId: number | null) => void;
}

/** County, then constituency, then ward. */
export function PlaceFields({ title, hint, start, error, onChange }: PlaceFieldsProps) {
  const { t } = useTranslation();
  const [county, setCounty] = useState(String(start?.countyId ?? ''));
  const [constituency, setConstituency] = useState(String(start?.constituencyId ?? ''));
  const [ward, setWard] = useState(String(start?.wardId ?? ''));
  // The error belongs to the first choice that is still missing.
  const missing = !county ? 'county' : !constituency ? 'constituency' : 'ward';
  const errorFor = (name: string) => (name === missing ? error : undefined);

  return (
    <fieldset className="mt-8">
      <legend className="text-xl font-bold">{title}</legend>
      {hint && <p className="text-base text-soft">{hint}</p>}
      <Choice
        label={t('signUp.county')}
        url="counties"
        value={county}
        error={errorFor('county')}
        onChange={(value) => {
          setCounty(value);
          setConstituency('');
          setWard('');
          onChange(null);
        }}
      />
      <Choice
        label={t('signUp.constituency')}
        url={county ? `counties/${county}/constituencies` : null}
        value={constituency}
        error={errorFor('constituency')}
        onChange={(value) => {
          setConstituency(value);
          setWard('');
          onChange(null);
        }}
      />
      <Choice
        label={t('signUp.ward')}
        url={constituency ? `constituencies/${constituency}/wards` : null}
        value={ward}
        error={errorFor('ward')}
        onChange={(value) => {
          setWard(value);
          onChange(value ? Number(value) : null);
        }}
      />
    </fieldset>
  );
}
