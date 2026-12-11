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
import { PilotageLiveMapStore } from '../../core/services/pilotage-live-map.store';
import { AuthService } from '../../core/services/auth.service';
import { StatusBadgeComponent } from '../../shared/components/status-badge/status-badge.component';
import {
  criteriaIncludesToday,
  liveAgenceFp,
  liveEcranChipClass,
  liveMontantLabel,
} from '../../shared/utils/live-map-ui';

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

interface AgencyLabelPin {
  latlng: L.LatLng;
  marker: L.Marker;
  short: string;
  approxW: number;
}

let geojsonCache: Promise<GeoJson> | null = null;
let africaCache: Promise<GeoJson> | null = null;

@Component({
  selector: 'app-rdc-province-map',
  standalone: true,
  imports: [StatusBadgeComponent],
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
      }
      @if (liveEligible()) {
        <aside
          class="map-live"
          [class.map-live--compact]="!fullscreen()"
          aria-label="Transactions en direct"
          (wheel)="onLiveWheel($event)"
          (mouseenter)="setLiveHover(true)"
          (mouseleave)="setLiveHover(false)"
        >
          <header class="map-live__head">
            <span class="map-live__dot" aria-hidden="true"></span>
            <div>
              <strong>Live</strong>
              <p>100 dernières</p>
            </div>
          </header>
          @if (!liveFeed().length) {
            <div class="map-live__empty">{{ liveStatus() }}</div>
          } @else {
            <ul class="map-live__list" #liveList>
              @for (tx of liveFeed(); track tx.operationId) {
                <li
                  class="map-live__item"
                  [class.map-live__item--active]="tx.operationId === activeTxId()"
                  [class.map-live__item--open]="tx.operationId === selectedTxId()"
                  [class.map-live__item--enter]="isEntering(tx.operationId)"
                  (click)="toggleTxDetail(tx, $event)"
                >
                  <div class="map-live__top">
                    <span class="map-live__id">#{{ tx.operationId }}</span>
                    <span class="map-live__montant">{{ montantLabel(tx.montant) }}</span>
                  </div>
                  <div class="map-live__agence">{{ tx.agenceNom || tx.codeAgence || 'Agence' }}</div>
                  <div class="map-live__fp">{{ agenceFp(tx) }}</div>
                  <div class="map-live__meta">
                    @if (tx.produit) {
                      <span class="map-live__chip map-live__chip--produit">{{ tx.produit }}</span>
                    }
                    @if (tx.ecran) {
                      <span [class]="ecranChipClass(tx.ecran)">{{ tx.ecran }}</span>
                    }
                    @if (tx.typeOperation) {
                      <span class="map-live__chip map-live__chip--muted">{{ tx.typeOperation }}</span>
                    }
                    @if (tx.statut) {
                      <app-status-badge [label]="tx.statut" />
                    }
                  </div>
                  @if (showParties()) {
                    <div class="map-live__parties">
                      <span>Exp. {{ tx.expediteur || '—' }}</span>
                      <span>Bén. {{ tx.beneficiaire || '—' }}</span>
                    </div>
                  }
                  @if (tx.operationId === selectedTxId()) {
                    <div class="map-live__detail">
                      <div><span class="k">Id</span><span class="v">{{ tx.operationId }}</span></div>
                      <div><span class="k">Montant</span><span class="v">{{ montantLabel(tx.montant) }}</span></div>
                      <div><span class="k">Agence</span><span class="v">{{ tx.agenceNom || '—' }}</span></div>
                      <div><span class="k">Code</span><span class="v">{{ agenceFp(tx) }}</span></div>
                      <div><span class="k">Date</span><span class="v">{{ tx.dateOperation || '—' }}</span></div>
                      <div><span class="k">Produit</span><span class="v">{{ tx.produit || '—' }}</span></div>
                      <div><span class="k">Sens</span><span class="v">{{ tx.ecran || '—' }}</span></div>
                      <div><span class="k">Type</span><span class="v">{{ tx.typeOperation || '—' }}</span></div>
                      <div><span class="k">Statut</span><span class="v">{{ tx.statut || '—' }}</span></div>
                      @if (showParties()) {
                        <div><span class="k">Exp.</span><span class="v">{{ tx.expediteur || '—' }}</span></div>
                        <div><span class="k">Bén.</span><span class="v">{{ tx.beneficiaire || '—' }}</span></div>
                      }
                    </div>
                  }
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
      :host ::ng-deep .rdc-province-label-icon,
      :host ::ng-deep .rdc-agency-dot-icon {
        background: transparent;
        border: none;
      }
      :host ::ng-deep .rdc-province-label {
        display: inline-block;
        transform: translate(-50%, -50%);
        font-size: 0.62rem;
        font-weight: 700;
        letter-spacing: 0.01em;
        line-height: 1.1;
        color: var(--text-primary, #111);
        white-space: nowrap;
        pointer-events: none;
        text-shadow:
          0 0 0.35rem var(--card-bg, #fff),
          0 0 0.2rem var(--card-bg, #fff),
          0 1px 1px rgba(0, 0, 0, 0.25);
      }
      :host ::ng-deep .rdc-agency-pin {
        position: relative;
        width: 0;
        height: 0;
      }
      :host ::ng-deep .rdc-agency-dot {
        position: absolute;
        left: -3px;
        top: -3px;
        width: 6px;
        height: 6px;
        border-radius: 999px;
        background: #ffd500;
        border: 1px solid rgba(17, 17, 17, 0.35);
        box-shadow: 0 0 0 1px rgba(255, 213, 0, 0.35);
      }
      :host ::ng-deep .rdc-agency-name {
        position: absolute;
        left: 5px;
        top: -6px;
        max-width: 6.5rem;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 0.52rem;
        font-weight: 600;
        line-height: 1.1;
        color: var(--text-primary, #111);
        pointer-events: none;
        text-shadow:
          0 0 0.25rem var(--card-bg, #fff),
          0 0 0.15rem var(--card-bg, #fff);
      }
      :host ::ng-deep .rdc-agency-name--hidden {
        visibility: hidden;
      }
      :host ::ng-deep .rdc-tx-pulse-icon {
        background: transparent;
        border: none;
        margin: 0 !important;
        padding: 0 !important;
      }
      :host ::ng-deep .rdc-tx-pulse {
        width: 18px;
        height: 18px;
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
  private readonly liveStore = inject(PilotageLiveMapStore);
  private readonly auth = inject(AuthService);
  private map?: L.Map;
  private africa?: L.GeoJSON;
  private layer?: L.GeoJSON;
  private pulseLayer?: L.LayerGroup;
  private agencyDotsLayer?: L.LayerGroup;
  private provinceLabelsLayer?: L.LayerGroup;
  private activePulseMarker?: L.Marker;
  private agencyLabelPins: AgencyLabelPin[] = [];
  private agencyLabelLayoutBound = false;
  private agencyLabelLayoutRaf: number | null = null;
  private readonly onAgencyLabelLayout = (): void => this.scheduleAgencyLabelLayout();
  private byKey = new Map<string, ProvinceStat>();
  private sizeTimer?: ReturnType<typeof setTimeout>;
  private geoSub?: Subscription;
  private liveHover = false;
  private mapScrollWasEnabled = true;
  private lastPulsedId: number | null = null;
  private liveAttached = false;

  readonly expanded = signal(false);
  readonly fullscreen = signal(false);
  readonly liveFeed = this.liveStore.liveFeed;
  readonly liveStatus = this.liveStore.liveStatus;
  readonly activeTxId = this.liveStore.activeTxId;
  readonly selectedTxId = this.liveStore.selectedTxId;
  readonly ecranChipClass = liveEcranChipClass;
  readonly agenceFp = liveAgenceFp;

  liveEligible(): boolean {
    return criteriaIncludesToday(this.criteria);
  }

  showParties(): boolean {
    return this.auth.roleCode() === 'SUPER_ADMIN';
  }

  montantLabel(amount: number): string {
    return liveMontantLabel(amount, this.criteria?.devise || this.devise);
  }

  isEntering(operationId: number): boolean {
    return this.liveStore.isEntering(operationId);
  }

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
    effect(() => {
      const id = this.activeTxId();
      const feed = this.liveFeed();
      if (!this.map || id == null || id === this.lastPulsedId) return;
      const tx = feed.find((t) => t.operationId === id);
      if (!tx?.latitude || !tx.longitude) return;
      this.lastPulsedId = id;
      this.pulseAgency(tx.latitude, tx.longitude);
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
      this.renderProvinceLabels();
      this.fitRdc();
      requestAnimationFrame(() => this.fitRdc());
      this.attachLiveFeed();
    });
  }

  /** Noms de provinces centrés sur chaque polygone. */
  private renderProvinceLabels(): void {
    if (!this.map || !this.layer) return;
    this.provinceLabelsLayer?.clearLayers();
    if (this.provinceLabelsLayer && this.map.hasLayer(this.provinceLabelsLayer)) {
      this.map.removeLayer(this.provinceLabelsLayer);
    }
    this.provinceLabelsLayer = L.layerGroup().addTo(this.map);
    this.layer.eachLayer((lyr) => {
      const feature = (lyr as L.Layer & { feature?: GeoJsonFeature }).feature;
      const rawName = String(feature?.properties?.['name'] ?? '').trim();
      if (!rawName) return;
      const path = lyr as L.Polygon;
      if (typeof path.getBounds !== 'function') return;
      const center = path.getBounds().getCenter();
      const label = provinceLabel(rawName);
      L.marker(center, {
        icon: L.divIcon({
          className: 'rdc-province-label-icon',
          iconSize: [0, 0],
          iconAnchor: [0, 0],
          html: `<span class="rdc-province-label">${escapeHtml(label)}</span>`,
        }),
        interactive: false,
        keyboard: false,
        zIndexOffset: 150,
      }).addTo(this.provinceLabelsLayer!);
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
      this.loadAgencyDots();
    } else {
      this.clearAgencyDots();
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
      '.map-live__list'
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

  private attachLiveFeed(): void {
    this.ensurePulseLayer();
    if (this.fullscreen()) this.loadAgencyDots();
    if (!criteriaIncludesToday(this.criteria)) {
      if (this.liveAttached) {
        this.liveStore.detach();
        this.liveAttached = false;
      } else {
        this.liveStore.syncCriteria(this.criteria);
      }
      this.clearActivePulse();
      this.lastPulsedId = null;
      return;
    }
    if (!this.liveAttached) {
      this.liveStore.attach(this.criteria);
      this.liveAttached = true;
    } else {
      this.liveStore.syncCriteria(this.criteria);
    }
    // Rejouer le pulse de la tx active déjà en pipeline.
    const id = this.activeTxId();
    if (id != null) {
      this.lastPulsedId = null;
    }
  }

  private detachLiveFeed(): void {
    if (this.liveAttached) {
      this.liveStore.detach();
      this.liveAttached = false;
    }
    this.geoSub?.unsubscribe();
    this.geoSub = undefined;
    this.clearActivePulse();
    this.lastPulsedId = null;
    this.pulseLayer?.clearLayers();
    this.clearAgencyDots();
    if (this.liveHover && this.map) {
      this.map.scrollWheelZoom.enable();
      this.map.dragging.enable();
      this.liveHover = false;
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
    this.unbindAgencyLabelLayout();
    this.agencyLabelPins = [];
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
    const pins: AgencyLabelPin[] = [];
    for (const p of points) {
      const lat = Number(p.latitude);
      const lng = Number(p.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat === 0 || lng === 0) continue;
      const name = (p.nom || p.codeAgence || '').trim();
      const short = name.length > 22 ? `${name.slice(0, 21)}…` : name;
      const labelHtml = short
        ? `<span class="rdc-agency-name rdc-agency-name--hidden">${escapeHtml(short)}</span>`
        : '';
      const icon = L.divIcon({
        className: 'rdc-agency-dot-icon',
        iconSize: [0, 0],
        iconAnchor: [0, 0],
        html: `<div class="rdc-agency-pin"><div class="rdc-agency-dot"></div>${labelHtml}</div>`,
      });
      const marker = L.marker([lat, lng], {
        icon,
        interactive: false,
        keyboard: false,
        zIndexOffset: 200,
        title: name || undefined,
      }).addTo(this.agencyDotsLayer);
      if (short) {
        pins.push({
          latlng: L.latLng(lat, lng),
          marker,
          short,
          approxW: Math.min(104, Math.max(28, short.length * 5.2)),
        });
      }
    }
    this.agencyLabelPins = pins;
    this.bindAgencyLabelLayout();
    this.scheduleAgencyLabelLayout();
  }

  private bindAgencyLabelLayout(): void {
    if (!this.map || this.agencyLabelLayoutBound) return;
    this.map.on('zoomend moveend', this.onAgencyLabelLayout);
    this.agencyLabelLayoutBound = true;
  }

  private unbindAgencyLabelLayout(): void {
    if (this.agencyLabelLayoutRaf != null) {
      cancelAnimationFrame(this.agencyLabelLayoutRaf);
      this.agencyLabelLayoutRaf = null;
    }
    if (this.map && this.agencyLabelLayoutBound) {
      this.map.off('zoomend moveend', this.onAgencyLabelLayout);
    }
    this.agencyLabelLayoutBound = false;
  }

  private scheduleAgencyLabelLayout(): void {
    if (this.agencyLabelLayoutRaf != null) cancelAnimationFrame(this.agencyLabelLayoutRaf);
    this.agencyLabelLayoutRaf = requestAnimationFrame(() => {
      this.agencyLabelLayoutRaf = null;
      this.updateAgencyLabelVisibility();
    });
  }

  /**
   * Masque les noms qui se chevauchent à l’écran.
   * Au zoom (plus d’espace entre points), davantage de noms réapparaissent.
   */
  private updateAgencyLabelVisibility(): void {
    if (!this.map || !this.agencyLabelPins.length) return;
    const size = this.map.getSize();
    const pad = 8;
    const gap = 4;
    const labelH = 11;
    type Box = { x1: number; y1: number; x2: number; y2: number };
    const occupied: Box[] = [];

    // Plus courts d’abord → plus de labels visibles dans les zones denses.
    const ordered = [...this.agencyLabelPins].sort((a, b) => a.approxW - b.approxW);

    for (const pin of ordered) {
      const el = pin.marker.getElement()?.querySelector('.rdc-agency-name') as HTMLElement | null;
      if (!el) continue;
      const pt = this.map.latLngToContainerPoint(pin.latlng);
      if (pt.x < -40 || pt.y < -20 || pt.x > size.x + 40 || pt.y > size.y + 20) {
        el.classList.add('rdc-agency-name--hidden');
        continue;
      }
      const w = pin.approxW;
      const box: Box = {
        x1: pt.x + 5 - gap,
        y1: pt.y - 6 - gap,
        x2: pt.x + 5 + w + gap,
        y2: pt.y - 6 + labelH + gap,
      };
      if (box.x2 < -pad || box.y2 < -pad || box.x1 > size.x + pad || box.y1 > size.y + pad) {
        el.classList.add('rdc-agency-name--hidden');
        continue;
      }
      const overlaps = occupied.some(
        (o) => !(box.x2 <= o.x1 || box.x1 >= o.x2 || box.y2 <= o.y1 || box.y1 >= o.y2)
      );
      if (overlaps) {
        el.classList.add('rdc-agency-name--hidden');
      } else {
        el.classList.remove('rdc-agency-name--hidden');
        occupied.push(box);
      }
    }
  }

  private ensurePulseLayer(): void {
    if (!this.map) return;
    if (!this.pulseLayer) {
      this.pulseLayer = L.layerGroup().addTo(this.map);
    }
  }

  toggleTxDetail(tx: PilotageLiveMapTransaction, ev?: Event): void {
    ev?.stopPropagation();
    this.liveStore.toggleDetail(tx);
  }

  private clearActivePulse(): void {
    if (this.activePulseMarker && this.pulseLayer) {
      this.pulseLayer.removeLayer(this.activePulseMarker);
    }
    this.activePulseMarker = undefined;
  }

  /** Pulse rouge centré sur le point, jusqu’à la prochaine transaction. */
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
      this.scheduleAgencyLabelLayout();
    }, 60);
    requestAnimationFrame(() => {
      this.map?.invalidateSize({ animate: false });
      this.scheduleAgencyLabelLayout();
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['zones'] || changes['metric'] || changes['devise']) {
      this.rebuild();
      this.layer?.setStyle((feature) => this.styleOf(feature));
    }
    if (changes['criteria'] && this.map) {
      this.attachLiveFeed();
    }
  }

  ngOnDestroy(): void {
    this.detachLiveFeed();
    if (this.fullscreen()) {
      this.fullscreen.set(false);
      if (!document.querySelector('app-geo-map .geo-map-shell--fullscreen')) {
        document.body.classList.remove('geo-map-fs-open');
      }
    }
    if (this.sizeTimer != null) clearTimeout(this.sizeTimer);
    this.unbindAgencyLabelLayout();
    this.agencyLabelPins = [];
    this.pulseLayer = undefined;
    this.agencyDotsLayer = undefined;
    this.provinceLabelsLayer = undefined;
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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
