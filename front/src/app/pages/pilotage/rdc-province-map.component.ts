import {
  AfterViewInit,
  Component,
  ElementRef,
  HostBinding,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  ViewChild,
  effect,
  inject,
  signal,
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import * as L from 'leaflet';
import { Subscription } from 'rxjs';
import {
  PilotageAgenceGeoPoint,
  PilotageCriteria,
  PilotageLiveMapTransaction,
  PilotageZoneActivite,
} from '../../core/models/pilotage.models';
import { PilotageService } from '../../core/services/pilotage.service';
import { ThemeService } from '../../core/services/theme.service';
import { HeatMetric, heatIntensity } from '../../shared/utils/heat-scale.utils';

/** Variantes d’orthographe → clé GeoJSON pliée. */
const ALIASES: Record<string, string> = {
  nordkivu: 'northkivu',
  sudkivu: 'southkivu',
  hautuele: 'upperuele',
  basuele: 'loweruele',
  kasaicentral: 'centralkasai',
  kasaicentre: 'centralkasai',
};

interface ProvinceStat {
  name: string;
  volume: number;
  montant: number;
}

let geojsonCache: Promise<GeoJson> | null = null;
let africaCache: Promise<GeoJson> | null = null;

@Component({
  selector: 'app-rdc-province-map',
  standalone: true,
  template: `
    <div class="rdc-shell" [class.rdc-shell--expanded]="expanded()" [class.rdc-shell--fullscreen]="fullscreen()">
      <div class="rdc-toolbar" [class.rdc-toolbar--fs]="fullscreen()">
        @if (!fullscreen()) {
          <button
            type="button"
            class="rdc-btn"
            (click)="toggleExpanded($event)"
            [attr.aria-label]="expanded() ? 'Compresser la carte' : 'Étendre la carte'"
            [title]="expanded() ? 'Compresser' : 'Étendre'"
          >
            <i class="bi" [class.bi-arrows-angle-contract]="expanded()" [class.bi-arrows-angle-expand]="!expanded()"></i>
            <span>{{ expanded() ? 'Compresser' : 'Étendre' }}</span>
          </button>
        }
        <button
          type="button"
          class="rdc-btn"
          [class.rdc-btn--exit]="fullscreen()"
          (click)="toggleFullscreen($event)"
          [attr.aria-label]="fullscreen() ? 'Quitter le plein écran' : 'Plein écran'"
          [title]="fullscreen() ? 'Réduire' : 'Plein écran'"
        >
          <i class="bi" [class.bi-fullscreen-exit]="fullscreen()" [class.bi-fullscreen]="!fullscreen()"></i>
          <span>{{ fullscreen() ? 'Réduire' : 'Plein écran' }}</span>
        </button>
      </div>
      @if (fullscreen()) {
        <div class="rdc-fs-hint">Touchez Réduire pour quitter</div>
        <aside
          class="rdc-live"
          aria-label="Transactions en direct"
          (wheel)="onLiveWheel($event)"
          (mouseenter)="setLiveHover(true)"
          (mouseleave)="setLiveHover(false)"
        >
          <header class="rdc-live__head">
            <span class="rdc-live__dot" aria-hidden="true"></span>
            <div>
              <strong>Live</strong>
              <p>100 dernières · sans montant</p>
            </div>
          </header>
          @if (!liveFeed().length) {
            <div class="rdc-live__empty">{{ liveStatus() }}</div>
          } @else {
            <ul class="rdc-live__list" #liveList>
              @for (tx of liveFeed(); track tx.operationId) {
                <li class="rdc-live__item">
                  <div class="rdc-live__agence">{{ tx.agenceNom || tx.codeAgence || 'Agence' }}</div>
                  <div class="rdc-live__meta">
                    <span>{{ tx.produit || '—' }}</span>
                    @if (tx.ecran) {
                      <span class="rdc-live__chip">{{ tx.ecran }}</span>
                    }
                    @if (tx.typeOperation) {
                      <span class="rdc-live__chip rdc-live__chip--muted">{{ tx.typeOperation }}</span>
                    }
                  </div>
                  <div class="rdc-live__parties">
                    <span>Exp. {{ tx.expediteur || '—' }}</span>
                    <span>Bén. {{ tx.beneficiaire || '—' }}</span>
                  </div>
                </li>
              }
            </ul>
          }
        </aside>
      }
      <div #host class="rdc-map"></div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        height: 22rem;
        transition: height 0.2s ease;
      }
      :host.rdc-host--expanded:not(.rdc-host--fullscreen) {
        height: 36rem;
      }
      :host.rdc-host--fullscreen {
        height: 0;
      }
      .rdc-shell {
        position: relative;
        height: 100%;
        width: 100%;
      }
      /* Sous les modales (agence ~10000) */
      .rdc-shell--fullscreen {
        position: fixed;
        inset: 0;
        z-index: 1040;
        height: 100% !important;
        background: var(--card-bg, #0f1115);
        padding: 0.75rem;
        padding-top: max(0.75rem, env(safe-area-inset-top, 0px));
        padding-bottom: max(0.75rem, env(safe-area-inset-bottom, 0px));
        padding-left: max(0.75rem, env(safe-area-inset-left, 0px));
        padding-right: max(0.75rem, env(safe-area-inset-right, 0px));
      }
      .rdc-live {
        position: absolute;
        top: max(3.5rem, calc(env(safe-area-inset-top, 0px) + 3rem));
        right: max(0.75rem, env(safe-area-inset-right, 0px));
        bottom: max(0.85rem, env(safe-area-inset-bottom, 0px));
        z-index: 1200;
        width: min(22rem, calc(100% - 1.5rem));
        display: flex;
        flex-direction: column;
        gap: 0.55rem;
        padding: 0.7rem 0.75rem;
        border-radius: 0.55rem;
        border: 1px solid color-mix(in srgb, var(--card-border, #ccc) 55%, transparent);
        background: color-mix(in srgb, var(--card-bg, #fff) 62%, transparent);
        backdrop-filter: blur(8px);
        box-shadow: 0 8px 28px rgba(0, 0, 0, 0.18);
        pointer-events: auto;
        overflow: hidden;
        overscroll-behavior: contain;
        touch-action: pan-y;
      }
      .rdc-live__head {
        display: flex;
        align-items: flex-start;
        gap: 0.55rem;
      }
      .rdc-live__head strong {
        display: block;
        font-size: 0.85rem;
      }
      .rdc-live__head p {
        margin: 0.1rem 0 0;
        font-size: 0.7rem;
        opacity: 0.7;
      }
      .rdc-live__dot {
        width: 0.65rem;
        height: 0.65rem;
        margin-top: 0.25rem;
        border-radius: 999px;
        background: #ef4444;
        box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.55);
        animation: rdc-live-dot 1.4s ease-out infinite;
        flex: 0 0 auto;
      }
      @keyframes rdc-live-dot {
        0% {
          box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.5);
        }
        70% {
          box-shadow: 0 0 0 0.55rem rgba(239, 68, 68, 0);
        }
        100% {
          box-shadow: 0 0 0 0 rgba(239, 68, 68, 0);
        }
      }
      .rdc-live__empty {
        font-size: 0.78rem;
        opacity: 0.7;
        padding: 0.35rem 0;
      }
      .rdc-live__list {
        list-style: none;
        margin: 0;
        padding: 0;
        overflow: auto;
        overscroll-behavior: contain;
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        min-height: 0;
        flex: 1 1 auto;
        -webkit-overflow-scrolling: touch;
      }
      .rdc-live__item {
        padding: 0.5rem 0.55rem;
        border-radius: 0.4rem;
        background: color-mix(in srgb, var(--card-bg, #fff) 72%, #ef4444 5%);
        border: 1px solid color-mix(in srgb, #ef4444 16%, transparent);
        animation: rdc-live-in 0.35s ease;
        flex: 0 0 auto;
      }
      @keyframes rdc-live-in {
        from {
          opacity: 0;
          transform: translateX(0.6rem);
        }
        to {
          opacity: 1;
          transform: none;
        }
      }
      .rdc-live__agence {
        font-size: 0.78rem;
        font-weight: 700;
        margin-bottom: 0.2rem;
      }
      .rdc-live__meta,
      .rdc-live__parties {
        display: flex;
        flex-wrap: wrap;
        gap: 0.25rem 0.4rem;
        font-size: 0.7rem;
      }
      .rdc-live__parties {
        margin-top: 0.3rem;
        opacity: 0.82;
      }
      .rdc-live__chip {
        padding: 0.05rem 0.35rem;
        border-radius: 999px;
        background: color-mix(in srgb, #ffd500 55%, transparent);
        font-weight: 600;
      }
      .rdc-live__chip--muted {
        background: color-mix(in srgb, var(--card-border, #ccc) 45%, transparent);
      }
      @media (max-width: 767.98px) {
        .rdc-live {
          top: auto;
          left: max(0.65rem, env(safe-area-inset-left, 0px));
          right: max(0.65rem, env(safe-area-inset-right, 0px));
          bottom: max(4.5rem, calc(env(safe-area-inset-bottom, 0px) + 4rem));
          width: auto;
          max-height: 38%;
        }
      }
      .rdc-toolbar {
        position: absolute;
        top: 0.65rem;
        right: 0.65rem;
        z-index: 1100;
        display: flex;
        gap: 0.35rem;
      }
      .rdc-toolbar--fs {
        z-index: 1200;
      }
      :host ::ng-deep .rdc-agency-dot-icon {
        background: transparent;
        border: none;
      }
      :host ::ng-deep .rdc-agency-dot {
        width: 6px;
        height: 6px;
        margin-left: -3px;
        margin-top: -3px;
        border-radius: 999px;
        background: #374151;
        border: 1px solid rgba(255, 255, 255, 0.55);
        box-shadow: 0 0 0 1px rgba(17, 17, 17, 0.2);
      }
      :host ::ng-deep .rdc-tx-pulse-icon {
        background: transparent;
        border: none;
      }
      :host ::ng-deep .rdc-tx-pulse {
        width: 18px;
        height: 18px;
        margin-left: -9px;
        margin-top: -9px;
        border-radius: 999px;
        background: #ff0000;
        box-shadow:
          0 0 0 0 rgba(255, 0, 0, 0.85),
          0 0 10px 2px rgba(255, 0, 0, 0.9);
        animation: rdc-tx-pulse 1.1s ease-out infinite;
      }
      @keyframes rdc-tx-pulse {
        0% {
          transform: scale(0.65);
          opacity: 1;
          box-shadow:
            0 0 0 0 rgba(255, 0, 0, 0.95),
            0 0 8px 2px rgba(255, 0, 0, 1);
        }
        70% {
          transform: scale(1.45);
          opacity: 0.9;
          box-shadow:
            0 0 0 16px rgba(255, 0, 0, 0),
            0 0 18px 4px rgba(255, 0, 0, 0.35);
        }
        100% {
          transform: scale(0.65);
          opacity: 1;
          box-shadow:
            0 0 0 0 rgba(255, 0, 0, 0),
            0 0 8px 2px rgba(255, 0, 0, 1);
        }
      }
      .rdc-btn {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0.35rem 0.65rem;
        border: 1px solid color-mix(in srgb, var(--card-border, #ccc) 80%, transparent);
        border-radius: 0.4rem;
        background: color-mix(in srgb, var(--card-bg, #fff) 92%, transparent);
        color: inherit;
        font-size: 0.8rem;
        font-weight: 600;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12);
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
        touch-action: manipulation;
      }
      .rdc-btn:hover {
        filter: brightness(1.05);
      }
      .rdc-btn--exit {
        padding: 0.55rem 0.9rem;
        font-size: 0.95rem;
        background: #fff;
        color: #111;
        border-color: color-mix(in srgb, #111 25%, transparent);
        box-shadow: 0 4px 18px rgba(0, 0, 0, 0.28);
      }
      .rdc-fs-hint {
        position: absolute;
        top: max(3.25rem, calc(env(safe-area-inset-top, 0px) + 2.75rem));
        left: 50%;
        transform: translateX(-50%);
        z-index: 1200;
        max-width: calc(100% - 2rem);
        padding: 0.3rem 0.75rem;
        border-radius: 999px;
        background: color-mix(in srgb, var(--card-bg, #fff) 92%, transparent);
        font-size: 0.75rem;
        color: var(--bs-secondary-color, #6c757d);
        pointer-events: none;
        text-align: center;
      }
      @media (max-width: 767.98px) {
        .rdc-toolbar--fs {
          top: auto;
          bottom: max(1rem, calc(env(safe-area-inset-bottom, 0px) + 0.75rem));
          left: 50%;
          right: auto;
          transform: translateX(-50%);
        }
        .rdc-btn--exit {
          min-height: 2.75rem;
          min-width: 9.5rem;
          justify-content: center;
          border-radius: 999px;
          font-size: 1rem;
          background: #ffd500;
          border-color: color-mix(in srgb, #111 20%, transparent);
          box-shadow: 0 6px 22px rgba(0, 0, 0, 0.32);
        }
        .rdc-fs-hint {
          top: max(0.85rem, env(safe-area-inset-top, 0px));
        }
      }
      .rdc-map {
        height: 100%;
        width: 100%;
        background: #e8eaed;
        border-radius: 0.75rem;
        overflow: hidden;
      }
      .rdc-shell--fullscreen .rdc-map {
        border-radius: 0.4rem;
        height: 100%;
      }
      :host-context([data-bs-theme='dark']) .rdc-map {
        background: #0b1220;
      }
      :host ::ng-deep .leaflet-control-attribution,
      :host ::ng-deep .leaflet-zoom-box {
        display: none;
      }
      :host ::ng-deep .leaflet-container,
      :host ::ng-deep .leaflet-container:focus,
      :host ::ng-deep .leaflet-container :focus,
      :host ::ng-deep .leaflet-interactive,
      :host ::ng-deep svg,
      :host ::ng-deep svg *,
      :host ::ng-deep path {
        outline: none !important;
      }
      :host-context([data-bs-theme='dark']) ::ng-deep .leaflet-bar a {
        background: #1f2937;
        color: #e5e7eb;
        border-color: #374151;
      }
      :host-context([data-bs-theme='dark']) ::ng-deep .leaflet-bar a:hover {
        background: #374151;
      }
      :host-context([data-bs-theme='dark']) ::ng-deep .leaflet-tooltip {
        background: #1f2937;
        color: #f9fafb;
        border: 1px solid #374151;
      }
      :host-context([data-bs-theme='dark']) ::ng-deep .leaflet-tooltip-top:before {
        border-top-color: #1f2937;
      }
    `,
  ],
})
export class RdcProvinceMapComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() zones: PilotageZoneActivite[] = [];
  @Input() metric: HeatMetric = 'value';
  @Input() devise = 'USD';
  /** Critères dashboard — feed live fullscreen. */
  @Input() criteria: PilotageCriteria | null = null;

  @ViewChild('host', { static: true }) hostRef!: ElementRef<HTMLDivElement>;

  private readonly http = inject(HttpClient);
  private readonly theme = inject(ThemeService);
  private readonly pilotage = inject(PilotageService);
  private map?: L.Map;
  private africa?: L.GeoJSON;
  private layer?: L.GeoJSON;
  private pulseLayer?: L.LayerGroup;
  private agencyDotsLayer?: L.LayerGroup;
  private activePulseMarker?: L.Marker;
  private byKey = new Map<string, ProvinceStat>();
  private sizeTimer?: ReturnType<typeof setTimeout>;
  private livePollTimer?: ReturnType<typeof setInterval>;
  private liveTimers: ReturnType<typeof setTimeout>[] = [];
  private liveSub?: Subscription;
  private geoSub?: Subscription;
  private scheduledIds = new Set<number>();
  private liveReplayEpoch0: number | null = null;
  private liveReplayStartedAt = 0;
  private liveHover = false;
  private mapScrollWasEnabled = true;

  readonly expanded = signal(false);
  readonly fullscreen = signal(false);
  readonly liveFeed = signal<PilotageLiveMapTransaction[]>([]);
  readonly liveStatus = signal('Chargement des transactions…');

  @HostBinding('class.rdc-host--expanded')
  get hostExpanded(): boolean {
    return this.expanded();
  }

  @HostBinding('class.rdc-host--fullscreen')
  get hostFullscreen(): boolean {
    return this.fullscreen();
  }

  constructor() {
    effect(() => {
      this.theme.mode();
      this.africa?.setStyle(() => this.africaStyle());
      this.layer?.setStyle((feature) => this.styleOf(feature));
    });
  }

  ngAfterViewInit(): void {
    const host = this.hostRef.nativeElement;
    // Padding large : garde une version vectorielle hors viewport pendant le pan latéral.
    const renderer = L.canvas({ padding: 1.25 });
    this.map = L.map(host, {
      zoomControl: true,
      attributionControl: false,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      boxZoom: false,
      keyboard: false,
      dragging: true,
      zoomSnap: 0.25,
      zoomDelta: 0.25,
      wheelPxPerZoomLevel: 180,
      renderer,
      fadeAnimation: false,
      markerZoomAnimation: false,
    });
    this.rebuild();
    void Promise.all([this.ensureGeo(), this.ensureAfrica()]).then(([geo, africa]) => {
      if (!this.map) return;
      this.africa = L.geoJSON(africa as never, {
        interactive: false,
        style: () => this.africaStyle(),
      }).addTo(this.map);
      this.layer = L.geoJSON(geo as never, {
        style: (feature) => this.styleOf(feature),
        onEachFeature: (feature, layer) => {
          layer.on('click', () => blurPath(layer));
          layer.on('mouseover', () => {
            (layer as L.Path).setStyle({ weight: 2 });
            layer
              .bindTooltip(this.tooltip(String(feature?.properties?.['name'] ?? '')), {
                sticky: true,
              })
              .openTooltip();
          });
          layer.on('mouseout', () => {
            (layer as L.Path).setStyle(this.styleOf(feature));
            layer.closeTooltip();
          });
        },
      }).addTo(this.map);
      this.fitRdc();
      requestAnimationFrame(() => this.fitRdc());
      this.startLiveFeed();
    });
  }

  /** La RDC entière, calée sur la carte. L’Afrique reste visible seulement autour. */
  private fitRdc(): void {
    if (!this.map || !this.layer) return;
    this.map.invalidateSize();
    const bounds = this.layer.getBounds();
    if (bounds.isValid()) {
      this.map.fitBounds(bounds, { padding: [2, 2], animate: false });
    }
  }

  toggleExpanded(ev?: Event): void {
    ev?.preventDefault();
    ev?.stopPropagation();
    if (this.fullscreen()) {
      this.setFullscreen(false);
    }
    this.expanded.update((v) => !v);
    this.scheduleResize();
  }

  toggleFullscreen(ev?: Event): void {
    ev?.preventDefault();
    ev?.stopPropagation();
    if (document.body.classList.contains('agency-modal-open')) return;
    this.setFullscreen(!this.fullscreen());
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (document.body.classList.contains('agency-modal-open')) return;
    if (!this.fullscreen()) return;
    this.setFullscreen(false);
  }

  @HostListener('document:flashopsExitMapFs')
  onGlobalExitFullscreen(): void {
    if (this.fullscreen()) this.setFullscreen(false);
  }

  private setFullscreen(on: boolean): void {
    if (on === this.fullscreen()) return;
    if (on && document.body.classList.contains('agency-modal-open')) return;
    this.fullscreen.set(on);
    if (on) {
      this.expanded.set(true);
      document.body.classList.add('geo-map-fs-open');
      this.liveFeed.set([]);
      this.liveStatus.set('Chargement des transactions…');
      this.startLiveFeed();
    } else {
      // Garde le pulse actif hors plein écran ; retire seulement le panneau / points.
      this.clearAgencyDots();
      this.liveFeed.set([]);
      if (this.liveHover && this.map) {
        this.map.scrollWheelZoom.enable();
        this.map.dragging.enable();
        this.liveHover = false;
      }
      if (!document.querySelector('app-geo-map .geo-map-shell--fullscreen')) {
        document.body.classList.remove('geo-map-fs-open');
      }
    }
    this.scheduleResize();
  }

  onLiveWheel(ev: WheelEvent): void {
    ev.stopPropagation();
    // Empêche Leaflet de zoomer / pan derrière la box.
    ev.preventDefault();
    const list = (ev.currentTarget as HTMLElement | null)?.querySelector(
      '.rdc-live__list'
    ) as HTMLElement | null;
    if (!list) return;
    list.scrollTop += ev.deltaY;
  }

  setLiveHover(on: boolean): void {
    this.liveHover = on;
    if (!this.map) return;
    if (on) {
      this.mapScrollWasEnabled = this.map.scrollWheelZoom.enabled();
      this.map.scrollWheelZoom.disable();
      this.map.dragging.disable();
    } else {
      if (this.mapScrollWasEnabled) this.map.scrollWheelZoom.enable();
      this.map.dragging.enable();
    }
  }

  private startLiveFeed(): void {
    this.stopLiveFeed(false);
    if (this.fullscreen()) {
      this.liveFeed.set([]);
      this.liveStatus.set('Chargement des transactions…');
    }
    this.scheduledIds.clear();
    this.liveReplayEpoch0 = null;
    this.ensurePulseLayer();
    if (this.fullscreen()) this.loadAgencyDots();
    this.fetchAndScheduleLive();
    this.livePollTimer = setInterval(() => this.fetchAndScheduleLive(), 20_000);
  }

  private stopLiveFeed(clearUi = true): void {
    if (this.livePollTimer != null) {
      clearInterval(this.livePollTimer);
      this.livePollTimer = undefined;
    }
    this.clearLiveTimers();
    this.liveSub?.unsubscribe();
    this.liveSub = undefined;
    this.geoSub?.unsubscribe();
    this.geoSub = undefined;
    this.scheduledIds.clear();
    this.liveReplayEpoch0 = null;
    this.clearActivePulse();
    this.pulseLayer?.clearLayers();
    this.clearAgencyDots();
    if (this.liveHover && this.map) {
      this.map.scrollWheelZoom.enable();
      this.map.dragging.enable();
      this.liveHover = false;
    }
    if (clearUi) {
      this.liveFeed.set([]);
      this.liveStatus.set('Chargement des transactions…');
    }
  }

  private loadAgencyDots(): void {
    if (!this.map || !this.fullscreen()) return;
    this.geoSub?.unsubscribe();
    this.geoSub = this.pilotage.listAllGeoAgences().subscribe({
      next: (points) => {
        if (!this.fullscreen() || !this.map) return;
        this.renderAgencyDots(points);
      },
      error: () => {
        /* silent — le feed live reste prioritaire */
      },
    });
  }

  private clearAgencyDots(): void {
    this.agencyDotsLayer?.clearLayers();
    if (this.agencyDotsLayer && this.map) {
      this.map.removeLayer(this.agencyDotsLayer);
    }
    this.agencyDotsLayer = undefined;
  }

  private renderAgencyDots(points: PilotageAgenceGeoPoint[]): void {
    if (!this.map) return;
    this.clearAgencyDots();
    this.agencyDotsLayer = L.layerGroup().addTo(this.map);
    const icon = L.divIcon({
      className: 'rdc-agency-dot-icon',
      iconSize: [6, 6],
      iconAnchor: [3, 3],
      html: '<div class="rdc-agency-dot"></div>',
    });
    for (const p of points) {
      const lat = Number(p.latitude);
      const lng = Number(p.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat === 0 || lng === 0) continue;
      L.marker([lat, lng], {
        icon,
        interactive: false,
        keyboard: false,
        zIndexOffset: 200,
      }).addTo(this.agencyDotsLayer);
    }
  }

  private clearLiveTimers(): void {
    for (const t of this.liveTimers) clearTimeout(t);
    this.liveTimers = [];
  }

  private ensurePulseLayer(): void {
    if (!this.map) return;
    if (!this.pulseLayer) {
      this.pulseLayer = L.layerGroup().addTo(this.map);
    }
  }

  private fetchAndScheduleLive(): void {
    const criteria = this.criteria;
    if (!criteria || !this.map) return;
    this.liveSub?.unsubscribe();
    this.liveSub = this.pilotage.loadLiveMapTransactions(criteria, 5).subscribe({
      next: (data) => {
        if (!this.map) return;
        const items = (data.items ?? []).filter(
          (tx) =>
            tx.operationId > 0 &&
            tx.tsEpoch > 0 &&
            tx.latitude != null &&
            tx.longitude != null &&
            Number.isFinite(tx.latitude) &&
            Number.isFinite(tx.longitude)
        );
        if (!items.length) {
          if (this.fullscreen() && !this.liveFeed().length) {
            this.liveStatus.set('Aucune transaction géolocalisée récente');
          }
          return;
        }
        this.scheduleLiveBatch(items);
      },
      error: () => {
        if (this.fullscreen() && !this.liveFeed().length) {
          this.liveStatus.set('Flux live indisponible');
        }
      },
    });
  }

  /**
   * Rejoue les écarts BDD à l’identique (tx simultanées au même tick).
   * Ancre t0 = première tx du premier lot reçu en fullscreen.
   */
  private scheduleLiveBatch(items: PilotageLiveMapTransaction[]): void {
    const pending = items.filter((tx) => !this.scheduledIds.has(tx.operationId));
    if (!pending.length) return;

    if (this.liveReplayEpoch0 == null) {
      this.liveReplayEpoch0 = pending[0]!.tsEpoch;
      this.liveReplayStartedAt = performance.now();
      this.clearLiveTimers();
    }
    const t0 = this.liveReplayEpoch0;
    const elapsedMs = performance.now() - this.liveReplayStartedAt;

    const byDelay = new Map<number, PilotageLiveMapTransaction[]>();
    for (const tx of pending) {
      this.scheduledIds.add(tx.operationId);
      const delayMs = Math.max(0, Math.round((tx.tsEpoch - t0) * 1000 - elapsedMs));
      const bucket = byDelay.get(delayMs) ?? [];
      bucket.push(tx);
      byDelay.set(delayMs, bucket);
    }

    for (const [delayMs, batch] of byDelay) {
      const timer = setTimeout(() => {
        if (!this.map) return;
        for (const tx of batch) this.revealLiveTx(tx);
      }, delayMs);
      this.liveTimers.push(timer);
    }
  }

  private revealLiveTx(tx: PilotageLiveMapTransaction): void {
    if (this.fullscreen()) {
      this.liveFeed.update((prev) =>
        [tx, ...prev.filter((p) => p.operationId !== tx.operationId)].slice(0, 100)
      );
    }
    this.pulseAgency(tx.latitude!, tx.longitude!);
  }

  private clearActivePulse(): void {
    if (this.activePulseMarker && this.pulseLayer) {
      this.pulseLayer.removeLayer(this.activePulseMarker);
    }
    this.activePulseMarker = undefined;
  }

  /** Pulse rouge clignotant jusqu’à la prochaine transaction. */
  private pulseAgency(lat: number, lng: number): void {
    if (!this.map) return;
    this.ensurePulseLayer();
    this.clearActivePulse();
    const icon = L.divIcon({
      className: 'rdc-tx-pulse-icon',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
      html: '<div class="rdc-tx-pulse"></div>',
    });
    const marker = L.marker([lat, lng], {
      icon,
      interactive: false,
      keyboard: false,
      zIndexOffset: 900,
    });
    this.pulseLayer!.addLayer(marker);
    this.activePulseMarker = marker;
  }

  private scheduleResize(): void {
    if (this.sizeTimer != null) clearTimeout(this.sizeTimer);
    this.sizeTimer = setTimeout(() => {
      this.sizeTimer = undefined;
      this.map?.invalidateSize({ animate: false });
    }, 60);
    requestAnimationFrame(() => this.map?.invalidateSize({ animate: false }));
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['zones'] || changes['metric'] || changes['devise']) {
      this.rebuild();
      this.layer?.setStyle((feature) => this.styleOf(feature));
    }
    if (changes['criteria'] && this.map) {
      this.startLiveFeed();
    }
  }

  ngOnDestroy(): void {
    this.stopLiveFeed();
    if (this.fullscreen()) {
      this.fullscreen.set(false);
      if (!document.querySelector('app-geo-map .geo-map-shell--fullscreen')) {
        document.body.classList.remove('geo-map-fs-open');
      }
    }
    if (this.sizeTimer != null) clearTimeout(this.sizeTimer);
    this.pulseLayer = undefined;
    this.agencyDotsLayer = undefined;
    this.activePulseMarker = undefined;
    this.map?.remove();
    this.map = undefined;
    this.africa = undefined;
    this.layer = undefined;
  }

  private africaStyle(): L.PathOptions {
    const dark = this.theme.mode() === 'dark';
    return {
      interactive: false,
      color: dark ? '#1f2937' : '#9ca3af',
      weight: 0.6,
      fillColor: dark ? '#030712' : '#b7bcc4',
      fillOpacity: 1,
    };
  }

  private rebuild(): void {
    const acc = new Map<string, ProvinceStat>();
    for (const row of this.zones) {
      const key = geoKey(row.code || '');
      if (!key) continue;
      const cur = acc.get(key) ?? { name: row.code.trim(), volume: 0, montant: 0 };
      cur.volume += Number(row.volume) || 0;
      cur.montant += Number(row.montant) || 0;
      acc.set(key, cur);
    }
    this.byKey = acc;
  }

  private styleOf(feature: GeoJsonFeature | undefined): L.PathOptions {
    const dark = this.theme.mode() === 'dark';
    const idle = dark ? '#1f2937' : '#e5e7eb';
    const idleStroke = dark ? '#4b5563' : '#9ca3af';
    const key = geoKey(String(feature?.properties?.['name'] ?? ''));
    const stat = this.byKey.get(key);
    const value = stat ? (this.metric === 'volume' ? stat.volume : stat.montant) : 0;
    if (!stat || value <= 0) {
      return { color: idleStroke, weight: 1, fillColor: idle, fillOpacity: 1 };
    }
    const { min, max } = this.extent();
    const intensity = heatIntensity(value, min, max);
    // Palette froide (bleu → cyan) pour que le pulse rouge reste bien lisible.
    return {
      color: provinceActivityStroke(intensity),
      weight: 1,
      fillColor: provinceActivityFill(intensity),
      fillOpacity: 0.9,
    };
  }

  private extent(): { min: number; max: number } {
    let min = Number.POSITIVE_INFINITY;
    let max = 0;
    for (const stat of this.byKey.values()) {
      const value = this.metric === 'volume' ? stat.volume : stat.montant;
      if (value <= 0) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    if (!Number.isFinite(min)) return { min: 0, max: 0 };
    return { min, max };
  }

  private tooltip(geoName: string): string {
    const label = provinceLabel(geoName);
    const stat = this.byKey.get(geoKey(geoName));
    if (!stat || (stat.volume <= 0 && stat.montant <= 0)) {
      return `${label}<br>Aucune activité`;
    }
    const vol = stat.volume.toLocaleString('fr-FR');
    const mont = stat.montant.toLocaleString('fr-FR', { maximumFractionDigits: 0 });
    return `${label}<br>Volume ${vol}<br>Valeur ${mont} ${this.devise}`;
  }

  private ensureGeo(): Promise<GeoJson> {
    return loadGeo(this.http, '/rdc-provinces.geojson', () => geojsonCache, (p) => (geojsonCache = p));
  }

  private ensureAfrica(): Promise<GeoJson> {
    return loadGeo(this.http, '/africa.geojson', () => africaCache, (p) => (africaCache = p));
  }
}

/** Bleu pâle → cyan : contraste avec le pulse rouge live. */
function provinceActivityFill(intensity: number): string {
  const x = Math.min(1, Math.max(0, intensity));
  const hue = Math.round(205 + (175 - 205) * x);
  const sat = Math.round(55 + (70 - 55) * x);
  const light = Math.round(78 - 28 * x);
  return `hsl(${hue}, ${sat}%, ${light}%)`;
}

function provinceActivityStroke(intensity: number): string {
  const x = Math.min(1, Math.max(0, intensity));
  const hue = Math.round(205 + (175 - 205) * x);
  const sat = Math.round(50 + (65 - 50) * x);
  const light = Math.round(42 - 10 * x);
  return `hsl(${hue}, ${sat}%, ${light}%)`;
}

function loadGeo(
  http: HttpClient,
  url: string,
  read: () => Promise<GeoJson> | null,
  write: (p: Promise<GeoJson> | null) => void,
): Promise<GeoJson> {
  const cached = read();
  if (cached) return cached;
  const pending = new Promise<GeoJson>((resolve, reject) => {
    http.get<GeoJson>(url).subscribe({
      next: (data) => resolve(data),
      error: (err) => {
        write(null);
        reject(err);
      },
    });
  });
  write(pending);
  return pending;
}

function blurPath(layer: L.Layer): void {
  const el = (layer as L.Path).getElement();
  if (el instanceof SVGElement || el instanceof HTMLElement) el.blur();
}

function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function geoKey(value: string): string {
  const folded = fold(value);
  return ALIASES[folded] ?? folded;
}

function provinceLabel(geoName: string): string {
  const labels: Record<string, string> = {
    'North Kivu': 'Nord-Kivu',
    'South Kivu': 'Sud-Kivu',
    'Kongo-Central': 'Kongo Central',
    'Upper Uele': 'Haut-Uélé',
    'Lower Uele': 'Bas-Uélé',
    'Central Kasai': 'Kasaï-Central',
    'Kasai-Oriental': 'Kasaï-Oriental',
    'Mai-Ndombe': 'Maï-Ndombe',
  };
  return labels[geoName] ?? geoName;
}

interface GeoJsonFeature {
  properties?: Record<string, unknown>;
}

interface GeoJson {
  type: 'FeatureCollection';
  features: GeoJsonFeature[];
}
