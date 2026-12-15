import {
  ArcElement,
  BarElement,
  Chart,
  ChartConfiguration,
  ChartDataset,
  Plugin,
  TooltipItem,
} from 'chart.js';
import { ThemeMode } from '../../core/services/theme.service';
import {
  PilotageProductSlice,
  PilotageProductTimeseriesPoint,
  PilotageTimeseriesPoint,
} from '../../core/models/pilotage.models';
import { formatNumberFr, formatValeurFr } from '../../shared/utils/format.utils';
import { pilotageProduitLabel } from './pilotage-filtres.config';

const FLASH_YELLOW = '#ffd500';
const FLASH_BLACK = '#111111';
const VOLUME_CORAL = '#EF4444';
const GRID_LIGHT = 'rgba(0, 0, 0, 0.06)';

const DONUT_LIGHT = [
  FLASH_YELLOW,
  FLASH_BLACK,
  '#6b7280',
  '#f59e0b',
  '#374151',
  '#fcd34d',
  '#9ca3af',
  '#d97706',
  '#2563eb',
  '#059669',
  '#7c3aed',
  '#db2777',
  '#0ea5e9',
  '#84cc16',
  '#ea580c',
  '#64748b',
];

const DONUT_DARK = [
  FLASH_YELLOW,
  '#facc15',
  '#fde047',
  '#ca8a04',
  '#eab308',
  '#a16207',
  '#854d0e',
  '#713f12',
  '#38bdf8',
  '#34d399',
  '#a78bfa',
  '#f472b6',
  '#fb923c',
  '#f87171',
  '#94a3b8',
  '#fbbf24',
];

/** Palette barres produits (compact + plein écran). */
const BAR_LIGHT = [
  FLASH_YELLOW,
  FLASH_BLACK,
  '#6b7280',
  '#f59e0b',
  '#374151',
  VOLUME_CORAL,
  '#fcd34d',
  '#9ca3af',
  '#d97706',
  '#52525b',
  '#2563eb',
  '#059669',
  '#7c3aed',
  '#db2777',
  '#0ea5e9',
  '#84cc16',
];

const BAR_DARK = [
  FLASH_YELLOW,
  '#facc15',
  '#fde047',
  '#ca8a04',
  VOLUME_CORAL,
  '#eab308',
  '#a16207',
  '#854d0e',
  '#713f12',
  '#fbbf24',
  '#38bdf8',
  '#34d399',
  '#a78bfa',
  '#f472b6',
  '#fb923c',
  '#94a3b8',
];

/** Courbes produits : contrastées clair / sombre, légende cliquable. */
const PRODUCT_LINE_LIGHT = [
  '#ca8a04',
  '#111111',
  '#2563eb',
  '#dc2626',
  '#7c3aed',
  '#059669',
  '#ea580c',
  '#db2777',
  '#0ea5e9',
  '#84cc16',
  '#64748b',
  '#be123c',
  '#4338ca',
  '#b45309',
  '#15803d',
  '#c026d3',
];

const PRODUCT_LINE_DARK = [
  '#ffd500',
  '#38bdf8',
  '#f87171',
  '#a78bfa',
  '#34d399',
  '#fb923c',
  '#f472b6',
  '#fde047',
  '#94a3b8',
  '#4ade80',
  '#60a5fa',
  '#fca5a5',
  '#c4b5fd',
  '#fdba74',
  '#f9a8d4',
  '#e2e8f0',
];

/** Options communes des graphiques produits. */
export type PilotageProductChartOptions = {
  /**
   * Nombre max de produits affichés.
   * `null` / `<= 0` / `Infinity` = tous les produits (plein écran).
   */
  limit?: number | null;
};

function resolveProductLimit(limit: number | null | undefined, fallback: number): number {
  if (limit === undefined) return fallback;
  if (limit == null || !Number.isFinite(limit) || limit <= 0) return Number.MAX_SAFE_INTEGER;
  return Math.floor(limit);
}

function formatSharePct(value: number, total: number): string {
  if (!(total > 0) || !Number.isFinite(value)) return '';
  const pct = (value / total) * 100;
  if (pct > 0 && pct < 0.5) return '<1%';
  return `${Math.round(pct)}%`;
}

function parseCssColor(input: string): { r: number; g: number; b: number } | null {
  const raw = (input || '').trim();
  if (!raw) return null;
  if (raw.startsWith('#')) {
    const hex = raw.slice(1);
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0]! + hex[0]!, 16),
        g: parseInt(hex[1]! + hex[1]!, 16),
        b: parseInt(hex[2]! + hex[2]!, 16),
      };
    }
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
      };
    }
  }
  const m = raw.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (m) {
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) };
  }
  return null;
}

function contrastOn(bg: string): string {
  const c = parseCssColor(bg);
  if (!c) return '#111111';
  const lum = (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255;
  return lum > 0.58 ? '#111111' : '#ffffff';
}

function datasetColors(chart: Chart, count: number): string[] {
  const ds = chart.data.datasets[0] as { backgroundColor?: string | string[] } | undefined;
  const bg = ds?.backgroundColor;
  if (Array.isArray(bg)) {
    return Array.from({ length: count }, (_, i) => String(bg[i % bg.length] ?? '#6b7280'));
  }
  if (typeof bg === 'string') {
    return Array.from({ length: count }, () => bg);
  }
  return Array.from({ length: count }, () => '#6b7280');
}

/** Affiche le % dans les parts / barres quand il y a de la place. */
export const percentProportionPlugin: Plugin = {
  id: 'percentProportion',
  afterDatasetsDraw(chart) {
    const type = String((chart.config as { type?: string }).type || '');
    if (type !== 'doughnut' && type !== 'pie' && type !== 'bar') return;
    const data = (chart.data.datasets[0]?.data ?? []).map((v) => Number(v) || 0);
    if (!data.length) return;
    const total = data.reduce((s, v) => s + v, 0);
    if (!(total > 0)) return;

    const ctx = chart.ctx;
    const colors = datasetColors(chart, data.length);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 11px system-ui, -apple-system, Segoe UI, sans-serif';

    if (type === 'doughnut' || type === 'pie') {
      const meta = chart.getDatasetMeta(0);
      meta.data.forEach((el, i) => {
        const value = data[i] ?? 0;
        const pct = (value / total) * 100;
        if (pct < 4) return;
        const arc = el as ArcElement;
        const angle = arc.endAngle - arc.startAngle;
        if (angle < 0.22) return;
        const mid = (arc.startAngle + arc.endAngle) / 2;
        const radius = (arc.innerRadius + arc.outerRadius) / 2;
        const x = arc.x + Math.cos(mid) * radius;
        const y = arc.y + Math.sin(mid) * radius;
        const label = formatSharePct(value, total);
        if (!label) return;
        ctx.fillStyle = contrastOn(colors[i] ?? '#6b7280');
        ctx.fillText(label, x, y);
      });
    } else {
      const meta = chart.getDatasetMeta(0);
      const horizontal = (chart.options as { indexAxis?: string }).indexAxis === 'y';
      meta.data.forEach((el, i) => {
        const value = data[i] ?? 0;
        const pct = (value / total) * 100;
        if (pct <= 0) return;
        const bar = el as BarElement;
        const props = bar.getProps(['x', 'y', 'base'], true);
        const x = Number(props.x);
        const y = Number(props.y);
        const base = Number(props.base);
        if (![x, y, base].every((n) => Number.isFinite(n))) return;
        const label = formatSharePct(value, total);
        if (!label) return;
        if (horizontal) {
          const barW = Math.abs(x - base);
          if (barW < 36) return;
          const tx = Math.min(x, base) + barW / 2;
          ctx.fillStyle = contrastOn(colors[i] ?? '#6b7280');
          ctx.fillText(label, tx, y);
        } else {
          const barH = Math.abs(y - base);
          if (barH < 22) return;
          const ty = Math.min(y, base) + barH / 2;
          ctx.fillStyle = contrastOn(colors[i] ?? '#6b7280');
          ctx.fillText(label, x, ty);
        }
      });
    }
    ctx.restore();
  },
};

export type PilotageSeriesGranularity = 'day' | 'week' | 'month';

function formatDayLabel(iso: string): string {
  const p = (iso || '').split('-');
  if (p.length !== 3) return iso;
  return `${p[2]}/${p[1]}`;
}

function parseIsoDate(iso: string): Date | null {
  const p = (iso || '').split('-');
  if (p.length !== 3) return null;
  const y = Number(p[0]);
  const m = Number(p[1]) - 1;
  const d = Number(p[2]);
  if (!y || m < 0 || !d) return null;
  return new Date(y, m, d);
}

function isoWeekKey(iso: string): string {
  const dt = parseIsoDate(iso);
  if (!dt) return iso;
  const day = (dt.getDay() + 6) % 7;
  dt.setDate(dt.getDate() - day + 3);
  const week1 = new Date(dt.getFullYear(), 0, 4);
  const weekNum =
    1 +
    Math.round(
      ((dt.getTime() - week1.getTime()) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7
    );
  return `${dt.getFullYear()}-W${String(weekNum).padStart(2, '0')}`;
}

function formatSeriesBucketLabel(key: string, granularity: PilotageSeriesGranularity): string {
  if (granularity === 'day') {
    return formatDayLabel(key);
  }
  if (granularity === 'month') {
    const p = key.split('-');
    if (p.length >= 2) return `${p[1]}/${p[0]}`;
    return key;
  }
  const m = key.match(/^(\d{4})-W(\d{2})$/);
  if (m) return `S${m[2]} ${m[1]}`;
  return key;
}

export function aggregatePilotageTimeseries(
  points: PilotageTimeseriesPoint[],
  granularity: PilotageSeriesGranularity
): PilotageTimeseriesPoint[] {
  if (granularity === 'day' || !points.length) {
    return points;
  }
  const buckets = new Map<string, { volume: number; montant: number; sort: string }>();
  for (const p of points) {
    const key =
      granularity === 'week'
        ? isoWeekKey(p.jour)
        : `${(p.jour || '').slice(0, 7)}-01`;
    const sortKey = granularity === 'week' ? key : (p.jour || '').slice(0, 7);
    const prev = buckets.get(key);
    if (prev) {
      prev.volume += Number(p.volume) || 0;
      prev.montant += Number(p.montant) || 0;
    } else {
      buckets.set(key, {
        volume: Number(p.volume) || 0,
        montant: Number(p.montant) || 0,
        sort: sortKey,
      });
    }
  }
  return [...buckets.entries()]
    .sort((a, b) => a[1].sort.localeCompare(b[1].sort))
    .map(([key, v]) => ({
      jour: key,
      volume: v.volume,
      montant: v.montant,
    }));
}

export type PilotageSeriesVisibility = {
  montant: boolean;
  volume: boolean;
};

function hasVolumeSeries(points: PilotageTimeseriesPoint[]): boolean {
  return points.some((p) => p.volume != null && Number.isFinite(Number(p.volume)));
}

export function buildPilotageSeriesChart(
  points: PilotageTimeseriesPoint[],
  devise: string,
  visibility: PilotageSeriesVisibility,
  theme: ThemeMode,
  granularity: PilotageSeriesGranularity = 'day'
): ChartConfiguration {
  const series = aggregatePilotageTimeseries(points, granularity);
  const labels = series.map((p) => formatSeriesBucketLabel(p.jour, granularity));
  const showMontant = visibility.montant !== false;
  const volumeAvailable = hasVolumeSeries(series);
  const showVolume = visibility.volume !== false && volumeAvailable;

  const dark = theme === 'dark';
  const montantBorder = dark ? FLASH_YELLOW : FLASH_BLACK;
  const montantFill = dark ? 'rgba(255, 213, 0, 0.22)' : 'rgba(255, 213, 0, 0.25)';
  const gridColor = dark ? 'rgba(255, 213, 0, 0.08)' : GRID_LIGHT;
  const tickColor = dark ? '#d1d5db' : '#374151';
  const pointRadius = series.length > 45 ? 0 : series.length > 20 ? 1 : 2;
  const volumePointRadius = series.length > 45 ? 0 : series.length > 20 ? 1 : 2;

  const datasets: ChartDataset<'line'>[] = [];
  if (showMontant) {
    datasets.push({
      label: `Valeur (${devise})`,
      data: series.map((p) => Number(p.montant) || 0),
      borderColor: montantBorder,
      backgroundColor: montantFill,
      fill: true,
      tension: 0.22,
      pointRadius,
      pointHoverRadius: 4,
      pointBackgroundColor: montantBorder,
      borderWidth: 2,
      yAxisID: 'y',
      order: 2,
    });
  }
  if (showVolume) {
    datasets.push({
      label: 'Volume (opérations)',
      data: series.map((p) => Number(p.volume) || 0),
      borderColor: VOLUME_CORAL,
      backgroundColor: 'transparent',
      fill: false,
      tension: 0.22,
      pointRadius: volumePointRadius,
      pointHoverRadius: 4,
      pointBackgroundColor: VOLUME_CORAL,
      pointBorderColor: VOLUME_CORAL,
      borderWidth: 1.5,
      yAxisID: 'y1',
      order: 1,
    });
  }

  return {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: datasets.length > 0,
          position: 'top',
          align: 'end',
          labels: {
            boxWidth: 10,
            boxHeight: 10,
            font: { size: 10 },
            color: dark ? '#f3f4f6' : '#111111',
            usePointStyle: true,
            pointStyle: 'circle',
          },
        },
        tooltip: {
          mode: 'index',
          intersect: false,
          callbacks: {
            title(items: TooltipItem<'line'>[]) {
              return items[0]?.label ?? '';
            },
            label(item: TooltipItem<'line'>) {
              const raw = Number(item.parsed.y);
              if (!Number.isFinite(raw)) return `${item.dataset.label} : —`;
              if (item.dataset.yAxisID === 'y1') {
                return `Volume : ${formatNumberFr(Math.round(raw), { maximumFractionDigits: 0 })}`;
              }
              return `Valeur : ${formatValeurFr(raw, devise)}`;
            },
            afterBody() {
              if (visibility.volume && !volumeAvailable) {
                return ['Volume : données absentes'];
              }
              return [];
            },
          },
        },
      },
      scales: {
        x: {
          grid: { color: gridColor },
          ticks: {
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 12,
            font: { size: 10 },
            color: tickColor,
          },
        },
        y: {
          display: showMontant,
          position: 'left',
          grid: { color: gridColor },
          ticks: {
            font: { size: 10 },
            color: tickColor,
            callback(value) {
              const n = Number(value);
              if (!Number.isFinite(n)) return '';
              return formatNumberFr(n, {
                notation: Math.abs(n) >= 10_000 ? 'compact' : 'standard',
                maximumFractionDigits: Math.abs(n) >= 10_000 ? 1 : 0,
              });
            },
          },
          title: {
            display: showMontant,
            text: `Valeur (${devise})`,
            color: tickColor,
            font: { size: 10, weight: 500 },
          },
        },
        y1: {
          display: showVolume,
          position: 'right',
          grid: { drawOnChartArea: false },
          ticks: {
            font: { size: 10 },
            color: tickColor,
            callback(value) {
              const n = Number(value);
              if (!Number.isFinite(n)) return '';
              return formatNumberFr(Math.round(n), {
                notation: Math.abs(n) >= 10_000 ? 'compact' : 'standard',
                maximumFractionDigits: 0,
              });
            },
          },
          title: {
            display: showVolume,
            text: 'Volume',
            color: VOLUME_CORAL,
            font: { size: 10, weight: 500 },
          },
        },
      },
    },
  };
}

export type PilotageProductMetric = 'montant' | 'volume';

function productMetricValue(
  p: Pick<PilotageProductSlice, 'montant' | 'volume'>,
  metric: PilotageProductMetric
): number {
  return metric === 'volume' ? Number(p.volume) || 0 : Number(p.montant) || 0;
}

function topProductsByMetric(
  products: PilotageProductSlice[],
  metric: PilotageProductMetric,
  limit: number
): PilotageProductSlice[] {
  return [...products]
    .sort((a, b) => productMetricValue(b, metric) - productMetricValue(a, metric))
    .slice(0, limit);
}

export function buildPilotageProductDonut(
  products: PilotageProductSlice[],
  theme: ThemeMode,
  metric: PilotageProductMetric = 'montant',
  options?: PilotageProductChartOptions,
  devise = 'USD'
): ChartConfiguration {
  const top = topProductsByMetric(products, metric, resolveProductLimit(options?.limit, 8));
  const labels = top.map((p) => productLabel(p));
  const values = top.map((p) => productMetricValue(p, metric));
  const total = values.reduce((s, v) => s + v, 0);
  const dark = theme === 'dark';
  const palette = dark ? DONUT_DARK : DONUT_LIGHT;
  const colors = top.map((_, i) => palette[i % palette.length]!);
  const many = top.length > 10;

  return {
    type: 'doughnut',
    data: {
      labels,
      datasets: [
        {
          data: values,
          backgroundColor: colors,
          borderWidth: 1,
          borderColor: dark ? '#1e1e1e' : '#fff',
        },
      ],
    },
    plugins: [percentProportionPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      color: dark ? '#f3f4f6' : '#111111',
      layout: { padding: many ? 4 : 8 },
      plugins: {
        legend: {
          position: many ? 'bottom' : 'right',
          labels: {
            boxWidth: 10,
            font: { size: many ? 9 : 10 },
            color: dark ? '#f3f4f6' : '#111111',
            generateLabels(chart) {
              const ds = chart.data.datasets[0];
              const chartLabels = chart.data.labels ?? [];
              const data = (ds?.data ?? []).map((v) => Number(v) || 0);
              const sum = data.reduce((s, v) => s + v, 0);
              const labelColor = dark ? '#f3f4f6' : '#111111';
              return chartLabels.map((raw, i) => {
                const value = data[i] ?? 0;
                const share = formatSharePct(value, sum);
                const text = share ? `${String(raw)} (${share})` : String(raw);
                return {
                  text,
                  fillStyle: colors[i] ?? '#6b7280',
                  strokeStyle: dark ? '#1e1e1e' : '#fff',
                  fontColor: labelColor,
                  color: labelColor,
                  lineWidth: 1,
                  hidden: !chart.getDataVisibility(i),
                  index: i,
                  datasetIndex: 0,
                };
              });
            },
          },
        },
        tooltip: {
          callbacks: {
            label(item: TooltipItem<'doughnut'>) {
              const value = Number(item.parsed) || 0;
              const share = formatSharePct(value, total);
              const formatted =
                metric === 'volume'
                  ? formatNumberFr(value, { maximumFractionDigits: 0 })
                  : formatValeurFr(value, devise);
              return share
                ? `${item.label} : ${formatted} (${share})`
                : `${item.label} : ${formatted}`;
            },
          },
        },
      },
    },
  };
}

export function buildPilotageProductBar(
  products: PilotageProductSlice[],
  theme: ThemeMode,
  metric: PilotageProductMetric = 'montant',
  options?: PilotageProductChartOptions,
  devise = 'USD'
): ChartConfiguration {
  const top = topProductsByMetric(products, metric, resolveProductLimit(options?.limit, 10));
  const dark = theme === 'dark';
  const palette = dark ? BAR_DARK : BAR_LIGHT;
  const colors = top.map((_, i) => palette[i % palette.length]!);
  const values = top.map((p) => productMetricValue(p, metric));
  const total = values.reduce((s, v) => s + v, 0);
  const label = metric === 'volume' ? 'Volume' : 'Valeur';

  return {
    type: 'bar',
    data: {
      labels: top.map((p) => {
        const name = productLabel(p);
        const value = productMetricValue(p, metric);
        const share = formatSharePct(value, total);
        return share ? `${name} (${share})` : name;
      }),
      datasets: [
        {
          label,
          data: values,
          backgroundColor: colors,
          borderColor: dark ? colors.map((c) => c) : colors.map((c) => (c === FLASH_YELLOW ? FLASH_BLACK : c)),
          borderWidth: 1,
        },
      ],
    },
    plugins: [percentProportionPlugin],
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      color: dark ? '#f3f4f6' : '#111111',
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title(items) {
              const idx = items[0]?.dataIndex ?? 0;
              return productLabel(top[idx]!);
            },
            label(item: TooltipItem<'bar'>) {
              const value = Number(item.parsed.x) || 0;
              const share = formatSharePct(value, total);
              const formatted =
                metric === 'volume'
                  ? formatNumberFr(value, { maximumFractionDigits: 0 })
                  : formatValeurFr(value, devise);
              return share ? `${label} : ${formatted} (${share})` : `${label} : ${formatted}`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { color: dark ? 'rgba(255, 213, 0, 0.08)' : GRID_LIGHT },
          ticks: { font: { size: 10 }, color: dark ? '#e5e7eb' : '#374151' },
        },
        y: {
          grid: { display: false },
          ticks: {
            font: { size: top.length > 14 ? 9 : 10 },
            color: dark ? '#f3f4f6' : '#111111',
            autoSkip: false,
          },
        },
      },
    },
  };
}

/**
 * Courbes montant/volume par produit, style proche de l’évolution globale.
 * Légende Chart.js : clic pour activer / désactiver une série.
 */
export function buildPilotageProductLinesChart(
  points: PilotageProductTimeseriesPoint[],
  devise: string,
  theme: ThemeMode,
  granularity: PilotageSeriesGranularity = 'day',
  metric: PilotageProductMetric = 'montant',
  options?: PilotageProductChartOptions
): ChartConfiguration | null {
  if (!points.length) return null;

  const totals = new Map<number, { meta: PilotageProductTimeseriesPoint; value: number }>();
  for (const p of points) {
    const add = metric === 'volume' ? Number(p.volume) || 0 : Number(p.montant) || 0;
    const cur = totals.get(p.produitId);
    if (cur) {
      cur.value += add;
    } else {
      totals.set(p.produitId, { meta: p, value: add });
    }
  }
  const limit = resolveProductLimit(options?.limit, 8);
  const productIds = [...totals.entries()]
    .sort((a, b) => b[1].value - a[1].value)
    .slice(0, limit)
    .map(([id]) => id);
  if (!productIds.length) return null;

  const buckets = new Map<string, Map<number, number>>();
  const ensureBucket = (key: string) => {
    let m = buckets.get(key);
    if (!m) {
      m = new Map();
      buckets.set(key, m);
    }
    return m;
  };

  const idSet = new Set(productIds);
  for (const p of points) {
    if (!idSet.has(p.produitId)) continue;
    let key = p.jour;
    if (granularity === 'week') key = isoWeekKey(p.jour) || p.jour;
    else if (granularity === 'month') key = (p.jour || '').slice(0, 7) || p.jour;
    const m = ensureBucket(key);
    const add = metric === 'volume' ? Number(p.volume) || 0 : Number(p.montant) || 0;
    m.set(p.produitId, (m.get(p.produitId) ?? 0) + add);
  }

  const keys = [...buckets.keys()].sort();
  const labels = keys.map((k) => formatSeriesBucketLabel(k, granularity));
  const dark = theme === 'dark';
  const palette = dark ? PRODUCT_LINE_DARK : PRODUCT_LINE_LIGHT;
  const gridColor = dark ? 'rgba(255, 213, 0, 0.08)' : GRID_LIGHT;
  const tickColor = dark ? '#d1d5db' : '#374151';
  const pointRadius = keys.length > 45 ? 0 : keys.length > 20 ? 1 : 2;
  const axisTitle = metric === 'volume' ? 'Volume' : `Valeur (${devise})`;

  const datasets: ChartDataset<'line'>[] = productIds.map((id, i) => {
    const meta = totals.get(id)!.meta;
    const color = palette[i % palette.length]!;
    return {
      label: productLabel(meta),
      data: keys.map((k) => buckets.get(k)?.get(id) ?? 0),
      borderColor: color,
      backgroundColor: color,
      fill: false,
      tension: 0.22,
      pointRadius,
      pointHoverRadius: 4,
      pointBackgroundColor: color,
      pointBorderColor: color,
      borderWidth: 2,
      spanGaps: true,
    };
  });

  return {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: true,
          position: 'bottom',
          align: 'start',
          labels: {
            boxWidth: 10,
            boxHeight: 10,
            font: { size: 10 },
            color: dark ? '#f3f4f6' : '#111111',
            usePointStyle: true,
            pointStyle: 'circle',
            padding: 10,
            generateLabels(chart) {
              const labelColor = dark ? '#f3f4f6' : '#111111';
              const base = Chart.defaults.plugins.legend.labels.generateLabels(chart);
              return base.map((item) => ({
                ...item,
                fontColor: labelColor,
                color: labelColor,
              }));
            },
          },
        },
        tooltip: {
          mode: 'index',
          intersect: false,
          callbacks: {
            label(item: TooltipItem<'line'>) {
              const raw = Number(item.parsed.y);
              if (!Number.isFinite(raw)) return `${item.dataset.label} : —`;
              const formatted =
                metric === 'volume' ? formatNumberFr(raw) : formatValeurFr(raw, devise);
              return `${item.dataset.label} : ${formatted}`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { color: gridColor },
          ticks: {
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 12,
            font: { size: 10 },
            color: tickColor,
          },
        },
        y: {
          position: 'left',
          grid: { color: gridColor },
          ticks: {
            font: { size: 10 },
            color: tickColor,
            callback(value) {
              const n = Number(value);
              if (!Number.isFinite(n)) return '';
              return formatNumberFr(n, {
                notation: Math.abs(n) >= 10_000 ? 'compact' : 'standard',
                maximumFractionDigits: Math.abs(n) >= 10_000 ? 1 : 0,
              });
            },
          },
          title: {
            display: true,
            text: axisTitle,
            color: tickColor,
            font: { size: 10, weight: 500 },
          },
        },
      },
    },
  };
}

function productLabel(p: Pick<PilotageProductSlice, 'module' | 'produit' | 'ecran' | 'partenaire' | 'produitId'>): string {
  return pilotageProduitLabel(p.module, p.produit, p.ecran, p.partenaire) || `#${p.produitId}`;
}
