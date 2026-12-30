import type { PathOptions } from 'leaflet';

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
