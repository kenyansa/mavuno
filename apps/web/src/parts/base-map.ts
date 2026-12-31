import { Map as MapLibre, NavigationControl, setWorkerUrl, type LngLatLike } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

// Loaded only when someone opens a map, because the library is larger than the rest of the app.

// From our own address, which the content policy allows.
setWorkerUrl(workerUrl);
const STYLE = 'https://tiles.openfreemap.org/styles/liberty';

/** False on an old phone without WebGL. */
export const canDraw = document.createElement('canvas').getContext('webgl2') !== null;

interface BaseMap {
  container: HTMLElement;
  center: LngLatLike;
  zoom: number;
  label: string;
  /** Called if the map never appears. */
  onFail: () => void;
}

/** A flat map that always points north. */
export function drawMap({ container, center, zoom, label, onFail }: BaseMap): MapLibre {
  const map = new MapLibre({
    container,
    style: STYLE,
    center,
    zoom,
    maxZoom: 18,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    attributionControl: { compact: false },
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  map.getCanvas().setAttribute('aria-label', label);
  // One missing picture is no reason to give up, but a map that never appeared is.
  let shown = false;
  map.once('load', () => (shown = true));
  map.on('error', () => {
    if (!shown) onFail();
  });
  return map;
}
