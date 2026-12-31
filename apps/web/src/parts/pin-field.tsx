import type { Point } from '@mavuno/shared';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { wardCentreQuery } from '../api.ts';
import { Failure, FieldError } from './form.tsx';

const FarmMap = lazy(() => import('./farm-map.tsx'));

interface Props {
  wardId: number | null;
  pin: Point | null;
  error: string | undefined;
  onChange: (pin: Point | null) => void;
}

const button = 'min-h-12 rounded-md border-2 border-leaf bg-white px-5 font-bold text-leaf hover:bg-paper disabled:border-line disabled:text-soft';

/** Where the farm is: from the phone, or from a map. */
export function PinField({ wardId, pin, error, onChange }: Props) {
  const { t } = useTranslation();
  const [mapOpen, setMapOpen] = useState(false);
  const [locating, setLocating] = useState<'no' | 'busy' | 'failed'>('no');
  const middle = useQuery({ ...wardCentreQuery(wardId ?? 0), enabled: mapOpen && !pin && wardId !== null });
  const centre = pin ?? middle.data;

  function locate() {
    setLocating('busy');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating('no');
        setMapOpen(false);
        onChange({ latitude: Number(coords.latitude.toFixed(6)), longitude: Number(coords.longitude.toFixed(6)) });
      },
      () => setLocating('failed'),
      { enableHighAccuracy: true, timeout: 20_000 },
    );
  }

  return (
    <fieldset className="mt-8" aria-describedby={error ? 'pin-error' : undefined}>
      <legend className="text-xl font-bold">
        {t('farm.pin')} <span className="font-normal text-soft">({t('signUp.optional')})</span>
      </legend>
      <p className="text-base text-soft">{t('farm.pinHint')}</p>
      <p role="status" className="mt-3 font-semibold">
        {locating === 'busy' ? t('farm.locating') : t(pin ? 'farm.pinSet' : 'farm.pinMissing')}
      </p>
      {locating === 'failed' && (
        <p role="alert" className="text-alert">
          {t('farm.locateFailed')}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" className={button} onClick={locate} disabled={locating === 'busy'}>
          {t('farm.locate')}
        </button>
        <button type="button" className={button} onClick={() => setMapOpen(!mapOpen)} disabled={wardId === null} aria-expanded={mapOpen}>
          {t(mapOpen ? 'farm.closeMap' : 'farm.openMap')}
        </button>
        {pin && (
          <button type="button" className={button} onClick={() => onChange(null)}>
            {t('farm.removePin')}
          </button>
        )}
      </div>
      {wardId === null && <p className="mt-2 text-base text-soft">{t('farm.wardFirst')}</p>}
      <FieldError id="pin-error" error={error} />
      {mapOpen && <Failure error={middle.error} />}
      {mapOpen && centre && (
        <Suspense fallback={<p className="mt-4">{t('loading')}</p>}>
          {/* A new ward is a new map. */}
          <FarmMap key={wardId} centre={centre} zoom={pin ? 15 : 12} onChoose={onChange} />
        </Suspense>
      )}
    </fieldset>
  );
}
