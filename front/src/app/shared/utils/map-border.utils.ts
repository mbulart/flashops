import * as L from 'leaflet';
import type { PathOptions } from 'leaflet';

/** Repère la RDC dans africa.geojson (souvent sans properties). */
export function isLikelyDrcGeoFeature(feature: unknown): boolean {
  try {
    const layer = L.geoJSON(feature as never);
    const b = layer.getBounds();
    if (!b.isValid()) return false;
    const c = b.getCenter();
    const latSpan = b.getNorth() - b.getSouth();
    const lngSpan = b.getEast() - b.getWest();
    return (
      c.lat > -5.5 &&
      c.lat < 2.5 &&
      c.lng > 20 &&
      c.lng < 28.5 &&
      latSpan > 10 &&
      lngSpan > 10
    );
  } catch {
    return false;
  }
}

/** Pays voisins autour de la RDC. */
export function africaNeighborStyle(dark: boolean): PathOptions {
  return {
    interactive: false,
    color: dark ? '#334155' : '#94a3b8',
    weight: 0.35,
    opacity: dark ? 0.55 : 0.5,
    lineJoin: 'round',
    lineCap: 'round',
    fillColor: dark ? '#020617' : '#c5cad3',
    fillOpacity: dark ? 0.78 : 0.58,
  };
}

/** Trait intérieur des provinces (carte choroplèthe). */
export function rdcProvinceInteriorStroke(dark: boolean): PathOptions {
  return {
    color: dark ? '#475569' : '#b0b8c4',
    weight: 0.75,
    opacity: 0.9,
    lineJoin: 'round',
    lineCap: 'round',
  };
}
