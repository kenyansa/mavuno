import type { Point } from '@mavuno/shared';
import type { Map as MapLibre } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { canDraw, drawMap } from './base-map.ts';

interface Props {
  centre: Point;
  zoom: number;
  onChoose: (pin: Point) => void;
}

/** The map moves under a pin that stays in the middle. A tap brings that place to the middle. */
export default function FarmMap({ centre, zoom, onChoose }: Props) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre>(null);
  // Only where the map starts. Later changes come from the person, on the map.
  const [start] = useState({ centre, zoom });
  const [failed, setFailed] = useState(!canDraw);
  const label = t('farm.mapLabel');

  useEffect(() => {
    if (failed || !box.current) return;
    const made = drawMap({
      container: box.current,
      center: [start.centre.longitude, start.centre.latitude],
      zoom: start.zoom,
      label,
      onFail: () => setFailed(true),
    });
    made.on('click', (event) => made.easeTo({ center: event.lngLat }));
    map.current = made;
    return () => {
      map.current = null;
      made.remove();
    };
  }, [start, label, failed]);

  function choose() {
    const middle = map.current?.getCenter();
    // Six decimals are about 10 cm.
    if (middle) onChoose({ latitude: Number(middle.lat.toFixed(6)), longitude: Number(middle.lng.toFixed(6)) });
  }

  if (failed) {
    return (
      <p role="alert" className="mt-4 font-semibold text-alert">
        {t('farm.mapFailed')}
      </p>
    );
  }
  return (
    <div className="mt-4">
      <p className="text-base text-soft">{t('farm.mapHint')}</p>
      <div className="relative mt-2 h-80 overflow-hidden rounded-md border border-line">
        <div ref={box} className="h-full" />
        <svg
          viewBox="0 0 24 32"
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-1/2 h-12 -translate-x-1/2 -translate-y-full fill-alert stroke-white"
        >
          <path strokeWidth="1.5" d="M12 31C12 31 2 18 2 11a10 10 0 0 1 20 0c0 7-10 20-10 20Z" />
          <circle cx="12" cy="11" r="3.5" className="fill-white" />
        </svg>
      </div>
      <button
        type="button"
        onClick={choose}
        className="mt-3 min-h-12 w-full rounded-md border-2 border-leaf bg-white px-6 font-bold text-leaf hover:bg-paper"
      >
        {t('farm.putPin')}
      </button>
    </div>
  );
}
