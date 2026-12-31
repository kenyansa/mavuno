import type { Point } from '@mavuno/shared';
import { LngLatBounds, Marker, Popup, type Map as MapLibre } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { canDraw, drawMap } from './base-map.ts';

export interface Spot extends Point {
  id: number;
  /** Shown when it is pointed at or tapped. */
  text: string;
  /** Across, in pixels. */
  size: number;
  /** Inside the circle, if there is room. */
  short?: string;
  /** Not one of the results, but the place that distances are measured from. */
  isHere?: boolean;
}

/** All of Kenya, on a narrow phone too. */
const KENYA = new LngLatBounds([33.9, -4.7], [41.9, 5.1]);

interface Props {
  label: string;
  spots: Spot[];
  /** Goes to where the spots are, and not to all of Kenya. */
  closeUp?: boolean;
}

/** Circles on a map. The page around it says the same in words, so nobody needs the map. */
export default function PlacesMap({ label, spots, closeUp = false }: Props) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre | null>(null);
  const [failed, setFailed] = useState(!canDraw);

  useEffect(() => {
    if (failed || !box.current) return;
    const made = drawMap({ container: box.current, center: KENYA.getCenter(), zoom: 5, label, onFail: () => setFailed(true) });
    made.fitBounds(KENYA, { animate: false, padding: 8 });
    // Someone who scrolls down the page must not end up inside the map.
    made.scrollZoom.disable();
    made.cooperativeGestures.enable();
    setMap(made);
    return () => {
      setMap(null);
      made.remove();
    };
  }, [label, failed]);

  useEffect(() => {
    if (!map) return;
    const markers = spots.map((spot) => {
      const popup = new Popup({ closeButton: false, offset: spot.size / 2, className: 'spot-popup' })
        .setLngLat([spot.longitude, spot.latitude])
        .setText(spot.text);
      const element = document.createElement('div');
      element.className = spot.isHere ? 'spot spot-here' : 'spot';
      element.style.width = element.style.height = `${spot.size}px`;
      element.textContent = spot.short ?? '';
      const marker = new Marker({ element }).setLngLat([spot.longitude, spot.latitude]).addTo(map);
      // Set after the marker, which would otherwise give every circle the same name.
      element.setAttribute('aria-hidden', 'true');
      element.addEventListener('mouseenter', () => popup.addTo(map));
      element.addEventListener('mouseleave', () => popup.remove());
      // A tap on a phone comes as a click too. The map must not get it, because it would close the text.
      element.addEventListener('click', (event) => {
        event.stopPropagation();
        popup.addTo(map);
      });
      return { marker, popup };
    });
    const [first] = spots;
    if (closeUp && first) {
      const around = spots.reduce((bounds, spot) => bounds.extend([spot.longitude, spot.latitude]), new LngLatBounds());
      map.fitBounds(around, { animate: false, padding: 48, maxZoom: 10 });
    }
    return () => {
      for (const { marker, popup } of markers) {
        popup.remove();
        marker.remove();
      }
    };
  }, [map, spots, closeUp]);

  if (failed) return <p className="mt-4 text-soft">{t('map.failed')}</p>;
  return <div ref={box} className="mt-4 h-112 overflow-hidden rounded-md border border-line" />;
}
