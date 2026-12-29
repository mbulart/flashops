import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  effect,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import * as L from 'leaflet';
import { GeoPoint } from '../../../core/models/api.models';
import {
  PilotageCriteria,
  PilotageLiveMapTransaction,
} from '../../../core/models/pilotage.models';
import { GoogleMapsLoaderService } from '../../../core/services/google-maps-loader.service';
import { formatNumberFr, formatValeurFr } from '../../utils/format.utils';
import {
  africaNeighborStyle,
  isLikelyDrcGeoFeature,
  rdcOutlineStyle,
} from '../../utils/map-border.utils';
import { heatIntensity, mapHeatColor, mapHeatStrokeColor, type HeatMetric } from '../../utils/heat-scale.utils';
import {
  agencyPinLegendLabel,
  criteriaIncludesToday,
  liveAgenceFp,
  liveEcranChipClass,
  liveMontantLabel,
} from '../../utils/live-map-ui';
import { ThemeService } from '../../../core/services/theme.service';
import { PilotageLiveMapStore } from '../../../core/services/pilotage-live-map.store';
import { AuthService } from '../../../core/services/auth.service';
import { StatusBadgeComponent } from '../status-badge/status-badge.component';
import { TransactionDetailModalComponent } from '../../../pages/transactions/transaction-detail-modal.component';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

type MapEngine = 'google' | 'leaflet';

@Component({
  selector: 'app-geo-map',
  standalone: true,
  imports: [CommonModule, StatusBadgeComponent, TransactionDetailModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (detailOperationId(); as opId) {
      <app-transaction-detail-modal
        [operationId]="opId"
        [reference]="detailReference()"
        (closed)="closeTxDetail()"
      />
    }
    <div class="geo-map-shell" [class.geo-map-shell--fullscreen]="fullscreen()" [class.geo-map-shell--ready]="tilesReady()">
      @if (!compactChrome || fullscreen()) {
        <button
          type="button"
          class="geo-map-fs-btn"
          [class.geo-map-fs-btn--exit]="fullscreen()"
          (click)="toggleFullscreen($event)"
          [attr.aria-label]="fullscreen() ? 'Quitter le plein écran' : 'Agrandir la carte'"
          [title]="fullscreen() ? 'Réduire' : 'Plein écran'"
        >
          <i class="bi" [class.bi-fullscreen]="!fullscreen()" [class.bi-fullscreen-exit]="fullscreen()"></i>
          @if (fullscreen()) {
            <span>Réduire</span>
          } @else {
            <span>Plein écran</span>
          }
        </button>
      }
      @if (fullscreen()) {
        <div class="geo-map-fs-hint">Touchez Réduire pour quitter</div>
      }
      @if (liveEnabled) {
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
            <ul class="map-live__list">
              @for (tx of liveFeed(); track tx.operationId) {
                <li
                  class="map-live__item"
                  [class.map-live__item--active]="tx.operationId === activeTxId()"
                  [class.map-live__item--open]="tx.operationId === detailOperationId()"
                  [class.map-live__item--enter]="isEntering(tx.operationId)"
                  (click)="openTxDetail(tx, $event)"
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
                </li>
              }
            </ul>
          }
        </aside>
      }
      @if (engine() === 'google' && !compactChrome && !fullscreen()) {
        <div class="geo-map-provider geo-map-provider--google">Google Maps</div>
      }
      @if (!staticPin && points.length && showCategoryLegend) {
        <div class="geo-map-legend" aria-label="Légende des couleurs par catégorie">
          @for (item of visiblePinCategoryLegend(); track item.label) {
            <span class="geo-map-legend__item">
              <span
                class="geo-map-swatch"
                [class.geo-map-swatch--bordered]="item.bordered"
                [style.background]="item.color"
              ></span>
              <span class="geo-map-legend__label">{{ item.label }}</span>
            </span>
          }
          @if (!ringColor && presenceMode) {
            <span class="geo-map-legend__sep" aria-hidden="true"></span>
            <span class="geo-map-legend__item">
              <span class="geo-map-swatch geo-map-swatch--present"></span>
              <span class="geo-map-legend__label">Dans le résultat</span>
            </span>
            <span class="geo-map-legend__item">
              <span class="geo-map-swatch geo-map-swatch--missing"></span>
              <span class="geo-map-legend__label">Sans opération</span>
            </span>
          } @else if (!ringColor) {
            <span class="geo-map-legend__sep" aria-hidden="true"></span>
            <span class="geo-map-legend__item geo-map-legend__item--heat">
              <span class="geo-map-legend__label">{{ activityMetric === 'volume' ? 'Volume' : 'Valeur' }}</span>
              <span class="geo-map-swatch" [style.background]="heatColor(0.08)"></span>
              <span class="geo-map-swatch" [style.background]="heatColor(0.35)"></span>
              <span class="geo-map-swatch" [style.background]="heatColor(0.65)"></span>
              <span class="geo-map-swatch" [style.background]="heatColor(1)"></span>
            </span>
          }
        </div>
      } @else if (!staticPin && !ringColor && points.length) {
        <div class="geo-map-legend" aria-label="Légende d’intensité">
          @if (presenceMode) {
            <span class="geo-map-legend__item">
              <span class="geo-map-swatch geo-map-swatch--present"></span>
              <span class="geo-map-legend__label">Dans le résultat</span>
            </span>
            <span class="geo-map-legend__item">
              <span class="geo-map-swatch geo-map-swatch--missing"></span>
              <span class="geo-map-legend__label">Sans opération</span>
            </span>
          } @else {
            <span class="geo-map-legend__item geo-map-legend__item--heat">
              <span class="geo-map-legend__label">{{ activityMetric === 'volume' ? 'Volume faible' : 'Valeur faible' }}</span>
              <span class="geo-map-swatch" [style.background]="heatColor(0.08)"></span>
              <span class="geo-map-swatch" [style.background]="heatColor(0.35)"></span>
              <span class="geo-map-swatch" [style.background]="heatColor(0.65)"></span>
              <span class="geo-map-swatch" [style.background]="heatColor(1)"></span>
              <span class="geo-map-legend__label">{{ activityMetric === 'volume' ? 'Volume fort' : 'Valeur forte' }}</span>
            </span>
          }
        </div>
      }
      @if (!tilesReady()) {
        <div class="geo-map-loading" aria-hidden="true">
          <span class="geo-map-loading__pulse"></span>
        </div>
      }
      <div
        class="geo-map-host"
        #mapHost
        [class.geo-map-host--pick]="pickMode"
        [style.height]="fullscreen() ? '100%' : height"
        (dblclick)="onHostDblClick($event)"
      ></div>
    </div>
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        width: 100%;
        height: 100%;
        min-height: 0;
        flex: 1 1 auto;
      }
      .geo-map-shell {
        position: relative;
        width: 100%;
        height: 100%;
        flex: 1 1 auto;
        min-height: 0;
        border-radius: 0.5rem;
        overflow: hidden;
        display: flex;
        flex-direction: column;
      }
      /* Sous les modales (agence ~1200) pour ne jamais masquer la fiche. */
      .geo-map-shell--fullscreen {
        position: fixed;
        inset: 0;
        z-index: 1040;
        border-radius: 0;
        background: var(--card-bg, #0f1115);
        padding: 0.75rem;
        padding-top: max(0.75rem, env(safe-area-inset-top, 0px));
        padding-bottom: max(0.75rem, env(safe-area-inset-bottom, 0px));
        padding-left: max(0.75rem, env(safe-area-inset-left, 0px));
        padding-right: max(0.75rem, env(safe-area-inset-right, 0px));
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .geo-map-host--pick {
        cursor: crosshair;
      }
      .geo-map-host {
        width: 100%;
        flex: 1 1 auto;
        height: 22rem;
        min-height: 10rem;
        border-radius: 0.5rem;
        overflow: hidden;
        z-index: 0;
        /* Jamais d'opacity sur le conteneur Leaflet : ça décale les tuiles (bandes blanches). */
      }
      .geo-map-loading {
        position: absolute;
        inset: 0;
        z-index: 2;
        display: grid;
        place-items: center;
        background: color-mix(in srgb, var(--card-bg, #f3f4f6) 92%, #dbe3ef);
        pointer-events: none;
        opacity: 1;
        transition: opacity 0.35s ease;
      }
      .geo-map-shell--ready .geo-map-loading {
        opacity: 0;
        visibility: hidden;
      }
      .geo-map-loading__pulse {
        width: 2.25rem;
        height: 2.25rem;
        border-radius: 999px;
        border: 2px solid color-mix(in srgb, #ffd500 70%, transparent);
        border-top-color: #ffd500;
        animation: geo-map-spin 0.8s linear infinite;
      }
      @keyframes geo-map-spin {
        to {
          transform: rotate(360deg);
        }
      }
      .geo-map-shell--fullscreen .geo-map-host {
        flex: 1 1 auto;
        min-height: 0;
        border-radius: 0.4rem;
        height: 100% !important;
      }
      .geo-map-fs-btn {
        position: absolute;
        top: 0.65rem;
        right: 0.65rem;
        /* Sous les panes Leaflet élevés, au-dessus des tuiles — jamais au-dessus des modales. */
        z-index: 600;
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
      .geo-map-fs-btn:hover {
        filter: brightness(1.05);
      }
      .geo-map-fs-btn--exit {
        top: max(0.65rem, env(safe-area-inset-top, 0px));
        right: max(0.65rem, env(safe-area-inset-right, 0px));
        padding: 0.55rem 0.9rem;
        font-size: 0.95rem;
        border: 1px solid color-mix(in srgb, #111 25%, transparent);
        background: #fff;
        color: #111;
        box-shadow: 0 4px 18px rgba(0, 0, 0, 0.28);
      }
      .geo-map-fs-hint {
        position: absolute;
        top: max(3.25rem, calc(env(safe-area-inset-top, 0px) + 2.75rem));
        left: 50%;
        transform: translateX(-50%);
        z-index: 600;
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
        .geo-map-fs-btn--exit {
          top: auto;
          bottom: max(1rem, calc(env(safe-area-inset-bottom, 0px) + 0.75rem));
          left: 50%;
          right: auto;
          transform: translateX(-50%);
          min-height: 2.75rem;
          min-width: 9.5rem;
          justify-content: center;
          border-radius: 999px;
          font-size: 1rem;
          background: #ffd500;
          border-color: color-mix(in srgb, #111 20%, transparent);
          box-shadow: 0 6px 22px rgba(0, 0, 0, 0.32);
        }
        .geo-map-fs-hint {
          top: max(0.85rem, env(safe-area-inset-top, 0px));
        }
      }
      .geo-map-provider {
        position: absolute;
        left: 0.65rem;
        top: 0.65rem;
        z-index: 1000;
        padding: 0.2rem 0.5rem;
        border-radius: 0.3rem;
        background: color-mix(in srgb, var(--card-bg, #fff) 90%, transparent);
        font-size: 0.7rem;
        font-weight: 600;
        pointer-events: none;
      }
      .geo-map-provider--google {
        color: #1a73e8;
      }
      .geo-map-legend {
        position: absolute;
        left: 0.65rem;
        right: 0.65rem;
        bottom: 0.65rem;
        z-index: 1000;
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.4rem 0.65rem;
        max-height: 42%;
        overflow: auto;
        padding: 0.45rem 0.65rem;
        border-radius: 0.45rem;
        border: 1px solid color-mix(in srgb, var(--card-border, #ccc) 70%, transparent);
        background: color-mix(in srgb, var(--card-bg, #fff) 92%, transparent);
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.12);
        pointer-events: none;
      }
      .geo-map-shell--fullscreen .geo-map-legend {
        bottom: max(0.85rem, env(safe-area-inset-bottom, 0px));
        left: max(0.85rem, env(safe-area-inset-left, 0px));
        right: max(0.85rem, env(safe-area-inset-right, 0px));
      }
      .geo-map-legend__item {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        white-space: nowrap;
      }
      .geo-map-legend__item--heat {
        gap: 0.25rem;
      }
      .geo-map-legend__label {
        font-size: 0.7rem;
        font-weight: 600;
        color: color-mix(in srgb, var(--text-primary, #111) 82%, transparent);
      }
      .geo-map-legend__sep {
        width: 1px;
        align-self: stretch;
        min-height: 0.9rem;
        background: color-mix(in srgb, var(--card-border, #ccc) 80%, transparent);
      }
      .geo-map-swatch {
        width: 0.85rem;
        height: 0.85rem;
        border-radius: 999px;
        border: 1px solid color-mix(in srgb, var(--card-border, #ccc) 70%, transparent);
        flex: 0 0 auto;
      }
      .geo-map-swatch--bordered {
        border-color: #94a3b8;
      }
      .geo-map-swatch--present {
        background: #16a34a;
      }
      .geo-map-swatch--missing {
        background: #e60023;
      }
      :host ::ng-deep .geo-hex-icon,
      :host ::ng-deep .geo-brand-pin-icon {
        background: transparent;
        border: none;
      }
      :host ::ng-deep .geo-hex-icon svg {
        display: block;
        overflow: visible;
      }
      :host ::ng-deep .geo-brand-pin {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.35rem;
        pointer-events: none;
        filter: drop-shadow(0 1px 2px rgba(17, 17, 17, 0.12));
      }
      :host ::ng-deep .geo-brand-pin__mark {
        width: 2.35rem;
        height: 2.35rem;
        border-radius: 999px;
        background: #fff;
        border: 2px solid #ffd500;
        display: grid;
        place-items: center;
        overflow: visible;
        box-shadow:
          0 1px 2px rgba(0, 0, 0, 0.1),
          0 0 0 1px rgba(255, 255, 255, 0.85);
      }
      :host ::ng-deep .geo-brand-pin--compact .geo-brand-pin__mark {
        width: 2rem;
        height: 2rem;
        border-width: 2px;
      }
      :host ::ng-deep .geo-brand-pin__ring {
        position: absolute;
        inset: -5px;
        border-radius: 999px;
        border: 2px solid var(--geo-ring, #ffd500);
        opacity: 0.42;
        pointer-events: none;
      }
      :host ::ng-deep .geo-brand-pin__mark {
        position: relative;
      }
      :host ::ng-deep .geo-brand-pin--compact .geo-brand-pin__mark img {
        width: 1.2rem;
        height: 1.2rem;
      }
      :host ::ng-deep .geo-brand-pin__mark img {
        width: 1.45rem;
        height: 1.45rem;
        object-fit: contain;
      }
      /* Présence : plus de blink — seules les pulses Live clignotent. */
      :host ::ng-deep .geo-brand-pin__label {
        max-width: 11rem;
        padding: 0.18rem 0.55rem;
        border-radius: 999px;
        background: color-mix(in srgb, var(--card-bg, #fff) 94%, transparent);
        border: 1px solid color-mix(in srgb, var(--card-border, #e5e7eb) 85%, transparent);
        color: var(--text-primary, #111);
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: -0.01em;
        line-height: 1.2;
        text-align: center;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      :host ::ng-deep .leaflet-control-attribution {
        display: none !important;
      }
      :host ::ng-deep .leaflet-container {
        width: 100%;
        height: 100%;
        background: var(--app-bg, #e8eef5);
      }
      :host ::ng-deep .leaflet-popup-content-wrapper,
      :host ::ng-deep .leaflet-popup-tip {
        background: var(--card-bg, #fff);
        color: var(--text-primary, #111);
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.18);
      }
      :host ::ng-deep .leaflet-popup-content {
        color: inherit;
        margin: 0.65rem 0.85rem;
      }
      /* Capture temporaire pendant zoom/pan — ne bloque pas les gestes. */
      :host ::ng-deep .geo-map-tile-freeze {
        position: absolute;
        left: 0;
        top: 0;
        pointer-events: none !important;
        z-index: 250;
        transform-origin: 0 0;
        image-rendering: auto;
        transition: opacity 0.28s ease;
        opacity: 1;
      }
      :host ::ng-deep .geo-map-tile-freeze--out {
        opacity: 0;
      }
      /* Sous-couche légère : reste visible dans les bandes latérales en attendant HOT. */
      :host ::ng-deep .geo-map-tiles-lite {
        filter: saturate(0.7) contrast(0.92);
      }
      :host ::ng-deep .geo-map-tiles-main img {
        background: transparent;
      }
      /* Filet de sécurité si leaflet.css charge après le 1er paint. */
      :host ::ng-deep .leaflet-tile-pane,
      :host ::ng-deep .leaflet-map-pane,
      :host ::ng-deep .leaflet-marker-pane,
      :host ::ng-deep .leaflet-overlay-pane,
      :host ::ng-deep .leaflet-tooltip-pane,
      :host ::ng-deep .leaflet-popup-pane,
      :host ::ng-deep .leaflet-shadow-pane {
        position: absolute;
        left: 0;
        top: 0;
      }
      :host ::ng-deep .leaflet-tile {
        position: absolute !important;
        left: auto;
        top: auto;
        max-width: none !important;
        max-height: none !important;
      }
      :host ::ng-deep .leaflet-tile-container {
        position: absolute;
        left: 0;
        top: 0;
      }
      :host ::ng-deep .geo-tx-pulse-icon {
        background: transparent;
        border: none;
        margin: 0 !important;
        padding: 0 !important;
      }
      :host ::ng-deep .geo-tx-pulse {
        width: 18px;
        height: 18px;
        border-radius: 999px;
        background: #ff0000;
        box-shadow:
          0 0 0 0 rgba(255, 0, 0, 0.85),
          0 0 10px 2px rgba(255, 0, 0, 0.9);
        animation: geo-tx-pulse 1.1s ease-out infinite;
      }
      @keyframes geo-tx-pulse {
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
    `,
  ],
})
export class GeoMapComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('mapHost', { static: true }) mapHost!: ElementRef<HTMLDivElement>;
  @Input() points: GeoPoint[] = [];
  @Input() height = '22rem';
  @Input() staticPin = false;
  /** Critères pilotage — active le feed live + pulse (dashboard). */
  @Input() criteria: PilotageCriteria | null = null;
  /** Favicon / logo pour le pin unique (fiche agence) et CFC. */
  @Input() pinIconUrl = '';
  /** Logo dark (SAG WU + autres catégories). */
  @Input() pinIconDarkUrl = '';
  /** Libellé sous le pin. */
  @Input() pinLabel = '';
  /** Masque plein écran / badge provider (fiche encadrée). */
  @Input() compactChrome = false;
  /** Activity scale for marker size and heat color (dashboard map). */
  @Input() activityMetric: HeatMetric = 'value';
  /** Toutes les agences : vert = dans le résultat, rouge clignotant = sans opération. */
  @Input() presenceMode = false;
  /** Contour uniforme (ex. jaune). Masque la légende chaleur / présence. */
  @Input() ringColor = '';
  /** Affiche volume / valeur dans le popup. */
  @Input() showActivity = true;
  /** When true, map clicks emit coordinates (edit / place pin). */
  @Input() pickMode = false;
  /**
   * Opt-in Google Maps only. Default false → OpenStreetMap (léger).
   * Pick mode works on OSM; do not force Google.
   */
  @Input() preferGoogle = false;
  @Output() agencyClick = new EventEmitter<number>();
  @Output() locationPick = new EventEmitter<{ lat: number; lng: number }>();

  private readonly gmapsLoader = inject(GoogleMapsLoaderService);
  private readonly zone = inject(NgZone);
  private readonly theme = inject(ThemeService);
  private readonly http = inject(HttpClient);
  private readonly liveStore = inject(PilotageLiveMapStore);
  private readonly auth = inject(AuthService);

  readonly fullscreen = signal(false);
  readonly engine = signal<MapEngine>('leaflet');
  readonly tilesReady = signal(false);
  readonly heatColor = mapHeatColor;
  readonly liveFeed = this.liveStore.liveFeed;
  readonly liveStatus = this.liveStore.liveStatus;
  readonly activeTxId = this.liveStore.activeTxId;
  readonly ecranChipClass = liveEcranChipClass;
  readonly agenceFp = liveAgenceFp;
  readonly detailOperationId = signal<number | null>(null);
  readonly detailReference = signal<string | null>(null);

  isEntering(operationId: number): boolean {
    return this.liveStore.isEntering(operationId);
  }

  montantLabel(amount: number): string {
    return liveMontantLabel(amount, this.criteria?.devise);
  }

  showParties(): boolean {
    return this.auth.roleCode() === 'SUPER_ADMIN';
  }

  get showCategoryLegend(): boolean {
    return !!(this.pinIconUrl || this.pinIconDarkUrl);
  }

  get liveEnabled(): boolean {
    return (
      !!this.criteria &&
      criteriaIncludesToday(this.criteria) &&
      !this.staticPin &&
      !this.pickMode &&
      !this.compactChrome
    );
  }

  /** Légende filtrée : uniquement les catégories présentes sur la carte. */
  visiblePinCategoryLegend(): ReadonlyArray<{ label: string; color: string; bordered?: boolean }> {
    const present = new Set(
      (this.points || []).map((p) => agencyPinLegendLabel(p.categorie))
    );
    return AGENCY_PIN_CATEGORY_LEGEND.filter((item) => present.has(item.label));
  }

  private fsPrevBodyOverflow = '';
  private leafletMap?: L.Map;
  private leafletTiles?: L.TileLayer;
  private leafletTilesLite?: L.TileLayer;
  private leafletLayer?: L.LayerGroup;
  private africaLayer?: L.GeoJSON;
  private drcOutlineLayer?: L.GeoJSON;
  private pulseLayer?: L.LayerGroup;
  private activePulseMarker?: L.Marker;
  private googlePulseMarker?: google.maps.Marker;
  private liveHover = false;
  private mapScrollWasEnabled = true;
  private lastPulsedId: number | null = null;
  private liveAttached = false;
  private googleMap?: google.maps.Map;
  private googleMarkers: google.maps.Marker[] = [];
  private googleInfo?: google.maps.InfoWindow;
  private googleDblClickListener?: google.maps.MapsEventListener;
  private googleClickListener?: google.maps.MapsEventListener;
  private googleCameraListeners: google.maps.MapsEventListener[] = [];
  private leafletClickHandler?: (e: L.LeafletMouseEvent) => void;
  private ready = false;
  private destroyed = false;
  private lastFingerprint = '';
  private sizeTimer?: ReturnType<typeof setTimeout>;
  private readonly sizeKickTimers: ReturnType<typeof setTimeout>[] = [];
  /** After the user pans/zooms, never auto fitBounds again. */
  private userMovedCamera = false;
  private hostObserver?: ResizeObserver;
  /** Reuse hex DivIcons by size bucket (fewer DOM SVG builds). */
  private readonly hexIconCache = new Map<string, L.DivIcon>();
  /** Capture tuiles visibles pendant zoom/pan (évite le flash blanc). */
  private tileFreeze: {
    canvas: HTMLCanvasElement;
    zoom: number;
    center: L.LatLng;
    size: L.Point;
  } | null = null;
  private freezeReleasePending = false;
  private freezeFadeTimer?: ReturnType<typeof setTimeout>;
  private freezeSafetyTimer?: ReturnType<typeof setTimeout>;
  private initialTilesLoaded = false;
  private readonly onTileFreezeLoad = (): void => {
    if (this.freezeReleasePending) this.releaseTileFreeze(true);
  };

  constructor() {
    effect(() => {
      if (!this.liveEnabled || this.destroyed) return;
      const id = this.activeTxId();
      const feed = this.liveFeed();
      if (id == null || id === this.lastPulsedId) return;
      const tx = feed.find((t) => t.operationId === id);
      if (!tx?.latitude || !tx.longitude) return;
      this.lastPulsedId = id;
      this.zone.runOutsideAngular(() => this.pulseAgency(tx.latitude!, tx.longitude!));
    });
    effect(() => {
      this.theme.mode();
      if (this.destroyed) return;
      this.zone.runOutsideAngular(() => this.refreshGeoOutlines());
    });
  }

  async ngAfterViewInit(): Promise<void> {
    // Dashboard & lecture : OSM. Google uniquement si preferGoogle=true.
    let useGoogle = false;
    if (this.preferGoogle) {
      useGoogle = await this.gmapsLoader.load();
    }
    if (this.destroyed) return;

    await this.whenHostHasSize();
    if (this.destroyed) return;

    this.zone.runOutsideAngular(() => {
      if (useGoogle) {
        this.engine.set('google');
        this.initGoogle();
      } else {
        this.engine.set('leaflet');
        this.initLeaflet();
      }
      this.bindPickListeners();
      this.bindCameraGuards();
      this.ready = true;
      this.renderPoints(true);
    });
    this.observeHost();
    this.kickInvalidateSize([0, 80, 200, 450]);
    this.syncLiveFeed();
  }

  /** Attend une largeur/hauteur réelles (modale / @if qui vient d’apparaître). */
  private whenHostHasSize(): Promise<void> {
    const el = this.mapHost?.nativeElement;
    if (!el) return Promise.resolve();
    if (el.clientWidth > 0 && el.clientHeight > 0) {
      return new Promise((resolve) => requestAnimationFrame(() => resolve()));
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this.hostObserver?.disconnect();
        resolve();
      };
      if (typeof ResizeObserver !== 'undefined') {
        this.hostObserver?.disconnect();
        this.hostObserver = new ResizeObserver(() => {
          if (el.clientWidth > 0 && el.clientHeight > 0) finish();
        });
        this.hostObserver.observe(el);
      }
      setTimeout(finish, 800);
    });
  }

  private observeHost(): void {
    const el = this.mapHost?.nativeElement;
    if (!el || typeof ResizeObserver === 'undefined') return;
    this.hostObserver?.disconnect();
    let lastW = 0;
    let lastH = 0;
    this.hostObserver = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      const w = Math.round(box?.width ?? el.clientWidth);
      const h = Math.round(box?.height ?? el.clientHeight);
      if (w <= 0 || h <= 0) return;
      if (w === lastW && h === lastH) return;
      lastW = w;
      lastH = h;
      this.scheduleInvalidateSize(50);
    });
    this.hostObserver.observe(el);
    const shell = el.parentElement;
    if (shell) this.hostObserver.observe(shell);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.ready || this.destroyed) return;
    if (changes['height']) {
      this.scheduleInvalidateSize(80);
    }
    if (changes['pickMode']) {
      this.zone.runOutsideAngular(() => this.bindPickListeners());
    }
    if (
      changes['points'] ||
      changes['staticPin'] ||
      changes['pickMode'] ||
      changes['activityMetric'] ||
      changes['presenceMode'] ||
      changes['ringColor'] ||
      changes['showActivity'] ||
      changes['pinIconUrl'] ||
      changes['pinIconDarkUrl'] ||
      changes['pinLabel']
    ) {
      this.zone.runOutsideAngular(() => this.renderPoints(false));
    }
    if (
      changes['criteria'] ||
      changes['staticPin'] ||
      changes['pickMode'] ||
      changes['compactChrome']
    ) {
      this.syncLiveFeed();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    if (this.liveAttached) {
      this.liveStore.detach();
      this.liveAttached = false;
    }
    this.clearActivePulse();
    this.lastPulsedId = null;
    this.hostObserver?.disconnect();
    this.hostObserver = undefined;
    if (this.fullscreen()) {
      this.fullscreen.set(false);
      this.clearFullscreenChrome();
    }
    if (this.sizeTimer != null) {
      clearTimeout(this.sizeTimer);
      this.sizeTimer = undefined;
    }
    for (const t of this.sizeKickTimers) clearTimeout(t);
    this.sizeKickTimers.length = 0;
    this.zone.runOutsideAngular(() => {
      this.clearTileFreeze(true);
      this.clearGoogleMarkers();
      this.unbindPickListeners();
      for (const l of this.googleCameraListeners) {
        google.maps.event.removeListener(l);
      }
      this.googleCameraListeners = [];
      if (this.googleDblClickListener) {
        google.maps.event.removeListener(this.googleDblClickListener);
        this.googleDblClickListener = undefined;
      }
      this.googleMap = undefined;
      this.googleInfo = undefined;
      try {
        this.leafletTiles?.off('load', this.onTileFreezeLoad);
        this.leafletMap?.off();
        this.leafletMap?.remove();
      } catch {
        /* ignore */
      }
      this.africaLayer = undefined;
      this.drcOutlineLayer = undefined;
      this.leafletMap = undefined;
      this.leafletTiles = undefined;
      this.leafletLayer = undefined;
      this.hexIconCache.clear();
    });
    this.ready = false;
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (document.body.classList.contains('agency-modal-open')) return;
    if (this.fullscreen()) {
      this.setFullscreen(false);
    }
  }

  @HostListener('document:flashopsExitMapFs')
  onGlobalExitFullscreen(): void {
    if (this.fullscreen()) {
      this.setFullscreen(false);
    }
  }

  toggleFullscreen(ev?: Event): void {
    ev?.preventDefault();
    ev?.stopPropagation();
    if (document.body.classList.contains('agency-modal-open')) return;
    this.setFullscreen(!this.fullscreen());
  }

  onLiveWheel(ev: WheelEvent): void {
    ev.stopPropagation();
    ev.preventDefault();
    const list = (ev.currentTarget as HTMLElement | null)?.querySelector(
      '.map-live__list'
    ) as HTMLElement | null;
    if (!list) return;
    list.scrollTop += ev.deltaY;
  }

  setLiveHover(on: boolean): void {
    this.liveHover = on;
    if (this.leafletMap) {
      if (on) {
        this.mapScrollWasEnabled = this.leafletMap.scrollWheelZoom.enabled();
        this.leafletMap.scrollWheelZoom.disable();
        this.leafletMap.dragging.disable();
      } else {
        if (this.mapScrollWasEnabled) this.leafletMap.scrollWheelZoom.enable();
        this.leafletMap.dragging.enable();
      }
    }
    if (this.googleMap) {
      this.googleMap.setOptions({
        scrollwheel: !on,
        gestureHandling: on ? 'none' : 'greedy',
      });
    }
  }

  private syncLiveFeed(): void {
    if (this.destroyed) return;
    if (this.liveEnabled) {
      this.ensurePulseLayer();
      if (!this.liveAttached) {
        this.liveStore.attach(this.criteria);
        this.liveAttached = true;
      } else {
        this.liveStore.syncCriteria(this.criteria);
      }
      this.lastPulsedId = null;
    } else {
      // Arrête / vide le feed si la période n’inclut plus aujourd’hui.
      this.liveStore.syncCriteria(this.criteria);
      if (this.liveAttached) {
        this.liveStore.detach();
        this.liveAttached = false;
      }
      this.clearActivePulse();
      this.lastPulsedId = null;
      if (this.liveHover) this.setLiveHover(false);
    }
  }

  private ensurePulseLayer(): void {
    if (!this.leafletMap) return;
    if (!this.pulseLayer) {
      this.pulseLayer = L.layerGroup().addTo(this.leafletMap);
    }
  }

  openTxDetail(tx: PilotageLiveMapTransaction, ev?: Event): void {
    ev?.stopPropagation();
    if (!tx.operationId) return;
    this.detailOperationId.set(tx.operationId);
    this.detailReference.set((tx.reference || '').trim() || null);
  }

  closeTxDetail(): void {
    this.detailOperationId.set(null);
    this.detailReference.set(null);
  }

  private clearActivePulse(): void {
    if (this.activePulseMarker && this.pulseLayer) {
      this.pulseLayer.removeLayer(this.activePulseMarker);
    }
    this.activePulseMarker = undefined;
    if (this.googlePulseMarker) {
      this.googlePulseMarker.setMap(null);
      this.googlePulseMarker = undefined;
    }
  }

  private pulseAgency(lat: number, lng: number): void {
    this.clearActivePulse();
    if (this.engine() === 'leaflet' && this.leafletMap) {
      this.ensurePulseLayer();
      const icon = L.divIcon({
        className: 'geo-tx-pulse-icon',
        iconSize: [18, 18],
        iconAnchor: [9, 9],
        html: '<div class="geo-tx-pulse"></div>',
      });
      const marker = L.marker([lat, lng], {
        icon,
        interactive: false,
        keyboard: false,
        zIndexOffset: 900,
      });
      this.pulseLayer!.addLayer(marker);
      this.activePulseMarker = marker;
      return;
    }
    if (this.engine() === 'google' && this.googleMap) {
      this.googlePulseMarker = new google.maps.Marker({
        map: this.googleMap,
        position: { lat, lng },
        clickable: false,
        zIndex: 999,
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: 8,
          fillColor: '#ff0000',
          fillOpacity: 0.95,
          strokeColor: '#ff0000',
          strokeWeight: 2,
          strokeOpacity: 0.55,
          anchor: new google.maps.Point(0, 0),
        },
      });
    }
  }

  onHostDblClick(ev: MouseEvent): void {
    if (this.pickMode) return;
    // Mobile : le double-tap synthétique ouvre la fiche agence + plein écran → UI bloquée.
    if (this.isCoarsePointer()) return;
    const t = ev.target as HTMLElement | null;
    if (t?.closest?.('.geo-hex-icon, .leaflet-marker-icon, .leaflet-popup, .gm-style-iw, .leaflet-control')) {
      return;
    }
    this.toggleFullscreen(ev);
  }

  private isCoarsePointer(): boolean {
    try {
      return window.matchMedia('(hover: none), (pointer: coarse)').matches;
    } catch {
      return false;
    }
  }

  private initGoogle(): void {
    this.tilesReady.set(false);
    this.googleMap = new google.maps.Map(this.mapHost.nativeElement, {
      center: { lat: -4.325, lng: 15.322 },
      zoom: 5,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: false,
      gestureHandling: 'greedy',
      scrollwheel: true,
      disableDoubleClickZoom: true,
      clickableIcons: false,
    });
    this.googleInfo = new google.maps.InfoWindow();
    this.googleDblClickListener = this.googleMap.addListener('dblclick', () => {
      if (this.pickMode || this.isCoarsePointer()) return;
      this.zone.run(() => this.toggleFullscreen());
    });
    google.maps.event.addListenerOnce(this.googleMap, 'idle', () => {
      this.zone.run(() => this.tilesReady.set(true));
    });
  }

  private initLeaflet(): void {
    this.tilesReady.set(false);
    this.initialTilesLoaded = false;
    const host = this.mapHost.nativeElement;
    this.leafletMap = L.map(host, {
      scrollWheelZoom: true,
      doubleClickZoom: false,
      zoomControl: !this.compactChrome,
      attributionControl: false,
      fadeAnimation: true,
      zoomAnimation: true,
      markerZoomAnimation: false,
    });
    this.patchLeafletIntegerSize(this.leafletMap);
    this.leafletMap.setView([-4.325, 15.322], 5);

    // Sous-couche légère (Carto) : comble les bandes blanches au pan latéral avant HOT.
    const lite = L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      maxZoom: 20,
      attribution: '',
      subdomains: 'abcd',
      updateWhenIdle: false,
      updateWhenZooming: false,
      keepBuffer: 16,
      className: 'geo-map-tiles-lite',
      crossOrigin: true,
    });
    this.leafletTilesLite = lite;
    lite.addTo(this.leafletMap);

    // Couche détaillée OSM-FR HOT + secours Esri.
    const tiles = L.tileLayer('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', {
      maxZoom: 20,
      attribution: '',
      subdomains: 'abc',
      updateWhenIdle: false,
      updateWhenZooming: false,
      keepBuffer: 12,
      className: 'geo-map-tiles-main',
      crossOrigin: true,
    });
    this.leafletTiles = tiles;
    // Overlay « chargement » uniquement au 1er paint — pas à chaque zoom/pan.
    tiles.on('loading', () => {
      if (!this.initialTilesLoaded) this.zone.run(() => this.tilesReady.set(false));
    });
    tiles.on('load', () => {
      this.initialTilesLoaded = true;
      this.zone.run(() => this.tilesReady.set(true));
    });
    tiles.on('load', this.onTileFreezeLoad);
    tiles.on('tileerror', (ev: { tile: HTMLImageElement; coords: L.Coords }) => {
      const img = ev.tile;
      if (!img || img.dataset['retried'] === '1') return;
      img.dataset['retried'] = '1';
      const { z, x, y } = ev.coords;
      // Secours Esri World Street Map (ordre z/y/x).
      img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`;
    });
    tiles.addTo(this.leafletMap);
    this.bindTileFreeze(this.leafletMap, tiles);
    // Cache navigateur / tuiles déjà prêtes : ne pas bloquer le fondu.
    setTimeout(() => {
      if (!this.destroyed && !this.tilesReady()) {
        this.initialTilesLoaded = true;
        this.zone.run(() => this.tilesReady.set(true));
      }
    }, 1500);

    this.leafletLayer = L.layerGroup().addTo(this.leafletMap);
    if (!this.staticPin && !this.pickMode && !this.compactChrome) {
      void this.loadAfricaMask();
    }
  }

  /** Grise l’Afrique hors RDC pour garder la RDC (tuiles) lisible. */
  private async loadAfricaMask(): Promise<void> {
    if (!this.leafletMap || this.africaLayer) return;
    try {
      const geo = await firstValueFrom(this.http.get<GeoJsonLike>('/africa.geojson'));
      if (!this.leafletMap || this.destroyed) return;
      this.africaLayer = L.geoJSON(geo as never, {
        interactive: false,
        style: (feature) => this.africaCountryStyle(feature),
      });
      this.africaLayer.addTo(this.leafletMap);
      const drcFeatures =
        (geo as GeoJsonLike).features?.filter((f) => isLikelyDrcGeoFeature(f)) ?? [];
      if (drcFeatures.length) {
        this.drcOutlineLayer = L.geoJSON(
          { type: 'FeatureCollection', features: drcFeatures } as never,
          {
            interactive: false,
            style: () => rdcOutlineStyle(this.theme.mode() === 'dark'),
          }
        );
        this.drcOutlineLayer.addTo(this.leafletMap);
      }
      this.africaLayer.bringToBack();
      this.leafletTilesLite?.bringToBack();
    } catch {
      /* silent — carte utilisable sans masque */
    }
  }

  private refreshGeoOutlines(): void {
    if (!this.leafletMap) return;
    const dark = this.theme.mode() === 'dark';
    this.africaLayer?.setStyle((feature) => this.africaCountryStyle(feature));
    this.drcOutlineLayer?.setStyle(() => rdcOutlineStyle(dark));
  }

  private africaCountryStyle(feature: unknown): L.PathOptions {
    const dark = this.theme.mode() === 'dark';
    if (isLikelyDrcGeoFeature(feature)) {
      return {
        interactive: false,
        stroke: false,
        fill: false,
        fillOpacity: 0,
        opacity: 0,
      };
    }
    return africaNeighborStyle(dark);
  }

  /** Gel de la vue courante pendant zoom/pan : capture canvas des tuiles déjà CORS. */
  private bindTileFreeze(map: L.Map, tiles: L.TileLayer): void {
    map.on('zoomstart dragstart', () => {
      this.freezeReleasePending = false;
      if (this.freezeFadeTimer != null) {
        clearTimeout(this.freezeFadeTimer);
        this.freezeFadeTimer = undefined;
      }
      if (this.freezeSafetyTimer != null) {
        clearTimeout(this.freezeSafetyTimer);
        this.freezeSafetyTimer = undefined;
      }
      if (this.tileFreeze) {
        this.tileFreeze.canvas.classList.remove('geo-map-tile-freeze--out');
        this.syncTileFreezeTransform(map);
        return;
      }
      this.ensureTileFreeze(map);
    });
    map.on('zoom move', () => this.syncTileFreezeTransform(map));
    map.on('zoomend moveend', () => this.scheduleTileFreezeRelease(map, tiles));
  }

  private ensureTileFreeze(map: L.Map): void {
    if (this.destroyed || this.tileFreeze) return;
    const capture = this.captureVisibleTiles(map);
    if (!capture) return;
    const size = map.getSize();
    // Étendre le freeze pour couvrir les bandes latérales au pan (version légère floue).
    const padX = Math.ceil(size.x * 0.85);
    const padY = Math.ceil(size.y * 0.85);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(size.x) + padX * 2);
    canvas.height = Math.max(1, Math.floor(size.y) + padY * 2);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#e8eef5';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.filter = 'blur(3px) saturate(0.8) brightness(0.98)';
    ctx.drawImage(capture, 0, 0, canvas.width, canvas.height);
    ctx.filter = 'none';
    ctx.drawImage(capture, padX, padY);
    canvas.className = 'geo-map-tile-freeze';
    canvas.style.width = `${canvas.width}px`;
    canvas.style.height = `${canvas.height}px`;
    map.getContainer().appendChild(canvas);
    this.tileFreeze = {
      canvas,
      zoom: map.getZoom(),
      center: map.getCenter(),
      size: L.point(canvas.width, canvas.height),
    };
    this.syncTileFreezeTransform(map);
  }

  private captureVisibleTiles(map: L.Map): HTMLCanvasElement | null {
    const size = map.getSize();
    if (size.x < 2 || size.y < 2) return null;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(size.x));
    canvas.height = Math.max(1, Math.floor(size.y));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#e8eef5';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const hostRect = map.getContainer().getBoundingClientRect();
    const imgs = map.getPane('tilePane')?.querySelectorAll('img.leaflet-tile');
    if (!imgs?.length) return null;
    let drawn = 0;
    for (const node of Array.from(imgs)) {
      const img = node as HTMLImageElement;
      if (!img.complete || img.naturalWidth === 0) continue;
      const r = img.getBoundingClientRect();
      try {
        ctx.drawImage(img, r.left - hostRect.left, r.top - hostRect.top, r.width, r.height);
        drawn++;
      } catch {
        /* tuile non dessinable (CORS) — on ignore */
      }
    }
    return drawn > 0 ? canvas : null;
  }

  private syncTileFreezeTransform(map: L.Map): void {
    const freeze = this.tileFreeze;
    if (!freeze || this.destroyed) return;
    const scale = Math.pow(2, map.getZoom() - freeze.zoom);
    const centerPt = map.latLngToContainerPoint(freeze.center);
    const tx = centerPt.x - (freeze.size.x / 2) * scale;
    const ty = centerPt.y - (freeze.size.y / 2) * scale;
    freeze.canvas.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
  }

  private scheduleTileFreezeRelease(map: L.Map, _tiles: L.TileLayer): void {
    if (!this.tileFreeze || this.destroyed) return;
    this.freezeReleasePending = true;
    this.syncTileFreezeTransform(map);
    if (this.freezeSafetyTimer != null) clearTimeout(this.freezeSafetyTimer);
    // Tuiles encore en vol → attendre 'load' ; sinon fondu immédiat.
    const stillLoading = !!(this.leafletTiles as L.TileLayer & { _loading?: boolean })?._loading;
    if (!stillLoading) {
      this.releaseTileFreeze(true);
      return;
    }
    this.freezeSafetyTimer = setTimeout(() => {
      this.freezeSafetyTimer = undefined;
      if (this.freezeReleasePending) this.releaseTileFreeze(true);
    }, 900);
  }

  private releaseTileFreeze(fade: boolean): void {
    if (!this.tileFreeze) {
      this.freezeReleasePending = false;
      return;
    }
    this.freezeReleasePending = false;
    if (this.freezeSafetyTimer != null) {
      clearTimeout(this.freezeSafetyTimer);
      this.freezeSafetyTimer = undefined;
    }
    const canvas = this.tileFreeze.canvas;
    if (!fade) {
      this.clearTileFreeze(true);
      return;
    }
    canvas.classList.add('geo-map-tile-freeze--out');
    if (this.freezeFadeTimer != null) clearTimeout(this.freezeFadeTimer);
    this.freezeFadeTimer = setTimeout(() => {
      this.freezeFadeTimer = undefined;
      // Nouveau geste pendant le fade : ne pas détruire si un autre freeze a pris le relais.
      if (this.tileFreeze?.canvas === canvas) {
        this.clearTileFreeze(true);
      } else {
        canvas.remove();
      }
    }, 300);
  }

  private clearTileFreeze(removeDom: boolean): void {
    if (this.freezeFadeTimer != null) {
      clearTimeout(this.freezeFadeTimer);
      this.freezeFadeTimer = undefined;
    }
    if (this.freezeSafetyTimer != null) {
      clearTimeout(this.freezeSafetyTimer);
      this.freezeSafetyTimer = undefined;
    }
    this.freezeReleasePending = false;
    const freeze = this.tileFreeze;
    this.tileFreeze = null;
    if (freeze && removeDom) {
      try {
        freeze.canvas.remove();
      } catch {
        /* ignore */
      }
      freeze.canvas.width = 0;
      freeze.canvas.height = 0;
    }
  }

  private bindCameraGuards(): void {
    if (this.googleMap) {
      const mark = () => {
        this.userMovedCamera = true;
      };
      this.googleCameraListeners.push(
        this.googleMap.addListener('dragstart', mark),
        this.googleMap.addListener('zoom_changed', mark)
      );
    }
    if (this.leafletMap) {
      this.leafletMap.on('dragstart zoomstart', () => {
        this.userMovedCamera = true;
      });
    }
  }

  private bindPickListeners(): void {
    this.unbindPickListeners();
    if (!this.pickMode) return;

    if (this.googleMap) {
      this.googleClickListener = this.googleMap.addListener('click', (e: google.maps.MapMouseEvent) => {
        const lat = e.latLng?.lat();
        const lng = e.latLng?.lng();
        if (lat == null || lng == null) return;
        this.zone.run(() => this.locationPick.emit({ lat, lng }));
      });
      this.googleMap.setOptions({ draggableCursor: 'crosshair' });
    }

    if (this.leafletMap) {
      this.leafletClickHandler = (e: L.LeafletMouseEvent) => {
        this.zone.run(() => this.locationPick.emit({ lat: e.latlng.lat, lng: e.latlng.lng }));
      };
      this.leafletMap.on('click', this.leafletClickHandler);
    }
  }

  private unbindPickListeners(): void {
    if (this.googleClickListener) {
      google.maps.event.removeListener(this.googleClickListener);
      this.googleClickListener = undefined;
    }
    if (this.googleMap) {
      try {
        this.googleMap.setOptions({ draggableCursor: '' });
      } catch {
        /* ignore */
      }
    }
    if (this.leafletMap && this.leafletClickHandler) {
      this.leafletMap.off('click', this.leafletClickHandler);
      this.leafletClickHandler = undefined;
    }
  }

  private setFullscreen(on: boolean): void {
    if (on === this.fullscreen()) return;
    if (on && document.body.classList.contains('agency-modal-open')) return;
    if (on) {
      this.fsPrevBodyOverflow = document.body.style.overflow;
      document.body.classList.add('geo-map-fs-open');
      document.body.style.overflow = 'hidden';
      this.fullscreen.set(true);
    } else {
      this.fullscreen.set(false);
      this.clearFullscreenChrome();
    }
    this.leafletMap?.scrollWheelZoom.enable();
    this.googleMap?.setOptions({ scrollwheel: true });
    this.kickInvalidateSize([0, 80, 200, 400]);
  }

  /** Pas de reparenting DOM : il masquait la modal agence sous la carte. */
  private clearFullscreenChrome(): void {
    document.body.classList.remove('geo-map-fs-open');
    document.body.style.overflow = this.fsPrevBodyOverflow;
    this.fsPrevBodyOverflow = '';
  }

  /** Quitte le plein écran avant d’ouvrir une fiche (évite fond gris + bouton seul). */
  private emitAgencyClick(agencyId: number): void {
    if (this.fullscreen()) {
      this.setFullscreen(false);
    }
    this.agencyClick.emit(agencyId);
  }

  private renderPoints(force: boolean): void {
    if (this.destroyed) return;
    const pts = (this.points || []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    const fingerprint = `${this.engine()}|${this.staticPin ? 1 : 0}|${this.pinIconUrl}|${this.pinIconDarkUrl}|${this.pinLabel}|${this.activityMetric}|${this.presenceMode ? 1 : 0}|${this.ringColor}|${this.showActivity ? 1 : 0}|${pts
      .map((p) => {
        const act = pointActivity(p, this.activityMetric);
        return `${p.agency_id}:${p.lat.toFixed(5)}:${p.lng.toFixed(5)}:${Math.round(act)}:${p.presence ?? ''}:${p.categorie ?? ''}`;
      })
      .join(';')}`;
    if (!force && fingerprint === this.lastFingerprint) {
      return;
    }
    this.lastFingerprint = fingerprint;

    // Keep camera stable: pick mode, or after the user has already moved the map.
    const preserveCamera = (this.pickMode && !force) || (!force && this.userMovedCamera);

    try {
      if (this.engine() === 'google' && this.googleMap) {
        this.renderGooglePoints(pts, preserveCamera);
      } else if (this.leafletMap && this.leafletLayer) {
        this.renderLeafletPoints(pts, preserveCamera);
      }
    } catch (err) {
      console.warn('[geo-map] render failed', err);
    }
  }

  private renderGooglePoints(pts: GeoPoint[], preserveCamera: boolean): void {
    if (!this.googleMap) return;
    this.clearGoogleMarkers();
    if (!pts.length) {
      if (!preserveCamera) {
        this.googleMap.setCenter({ lat: -4.325, lng: 15.322 });
        this.googleMap.setZoom(5);
      }
      return;
    }

    const sorted = this.presenceMode ? pts : sortPointsByActivity(pts, this.activityMetric);
    const acts = sorted.map((p) => pointActivity(p, this.activityMetric));
    const minAct = acts.length ? Math.min(...acts) : 0;
    const maxAct = acts.length ? Math.max(...acts) : 0;
    const bounds = new google.maps.LatLngBounds();

    for (const p of sorted) {
      const activity = pointActivity(p, this.activityMetric);
      const intensity = heatIntensity(activity, minAct, maxAct);
      const missing = this.isMissing(p);
      const ring = this.markerRing(p, intensity);
      // Google : logo seul en pin fixe ; multi → hex chauffé (SVG data-URL + image externe fragile).
      const brand = this.staticPin ? this.brandPinFor(p, ring, missing) : null;
      let icon: google.maps.Icon | google.maps.Symbol | undefined;
      if (brand) {
        icon = {
          url: brand.url,
          scaledSize: new google.maps.Size(36, 36),
          anchor: new google.maps.Point(18, 18),
        };
      } else {
        const radius = this.ringColor ? 12 : this.presenceMode ? 12 : this.staticPin ? 14 : 6 + Math.sqrt(intensity) * 18;
        const width = Math.max(12, Math.round(radius * 2 / 2) * 2);
        const height = Math.max(10, Math.round(width * (Math.sqrt(3) / 2)));
        const fill = this.markerFill(p, intensity);
        const stroke = this.markerStroke(p, intensity);
        icon = {
          url: hexIconDataUrl(width, height, fill, 0.88, stroke),
          scaledSize: new google.maps.Size(width, height),
          anchor: new google.maps.Point(width / 2, height / 2),
        };
      }
      const marker = new google.maps.Marker({
        map: this.googleMap,
        position: { lat: p.lat, lng: p.lng },
        optimized: !brand,
        zIndex: missing ? 2000 : Math.round(intensity * 1000),
        icon,
        title: p.label,
        animation: undefined,
      });
      if (!this.staticPin) {
        marker.addListener('click', () => {
          this.googleInfo?.setContent(
            `<div style="min-width:10rem"><strong>${escapeHtml(p.label)}</strong><br/>` +
              `<small>${escapeHtml(p.code)}</small><br/>` +
              this.popupBody(p) +
              `</div>`
          );
          this.googleInfo?.open({ map: this.googleMap, anchor: marker });
          this.zone.run(() => this.emitAgencyClick(p.agency_id));
        });
      }
      this.googleMarkers.push(marker);
      bounds.extend({ lat: p.lat, lng: p.lng });
    }

    if (preserveCamera) return;

    if (pts.length === 1) {
      this.googleMap.setCenter({ lat: pts[0].lat, lng: pts[0].lng });
      this.googleMap.setZoom(this.staticPin ? 16 : 13);
    } else {
      this.googleMap.fitBounds(bounds, 48);
    }
  }

  private renderLeafletPoints(pts: GeoPoint[], preserveCamera: boolean): void {
    if (!this.leafletMap || !this.leafletLayer) return;
    this.leafletLayer.clearLayers();
    if (!pts.length) {
      if (!preserveCamera) {
        this.leafletMap.setView([-4.325, 15.322], 5);
      }
      return;
    }

    const sorted = this.presenceMode ? pts : sortPointsByActivity(pts, this.activityMetric);
    const acts = sorted.map((p) => pointActivity(p, this.activityMetric));
    const minAct = acts.length ? Math.min(...acts) : 0;
    const maxAct = acts.length ? Math.max(...acts) : 0;
    const bounds = L.latLngBounds([]);

    for (const p of sorted) {
      const activity = pointActivity(p, this.activityMetric);
      const intensity = heatIntensity(activity, minAct, maxAct);
      const missing = this.isMissing(p);
      const ring = this.markerRing(p, intensity);
      const brand = this.brandPinFor(p, ring, missing);
      const icon = brand
        ? this.getBrandDivIcon(brand)
        : (() => {
            const radius = this.ringColor ? 12 : this.presenceMode ? 12 : this.staticPin ? 14 : 6 + Math.sqrt(intensity) * 18;
            const width = Math.max(12, Math.round(radius * 2 / 2) * 2);
            const height = Math.max(10, Math.round(width * (Math.sqrt(3) / 2)));
            const fill = this.markerFill(p, intensity);
            const stroke = this.markerStroke(p, intensity);
            return this.getHexDivIcon(width, height, fill, stroke, missing);
          })();
      const marker = L.marker([p.lat, p.lng], {
        icon,
        riseOnHover: false,
        keyboard: false,
        zIndexOffset: missing ? 1000 : 0,
      });
      if (!this.staticPin) {
        marker.bindPopup(
          `<strong>${escapeHtml(p.label)}</strong><br/>` +
            `<small>${escapeHtml(p.code)}</small><br/>` +
            this.popupBody(p)
        );
        marker.on('click', () => this.zone.run(() => this.emitAgencyClick(p.agency_id)));
      }
      marker.addTo(this.leafletLayer);
      bounds.extend([p.lat, p.lng]);
    }

    if (preserveCamera || !bounds.isValid()) return;

    if (pts.length === 1) {
      this.leafletMap.setView([pts[0].lat, pts[0].lng], this.staticPin ? 16 : 13, { animate: false });
    } else {
      this.leafletMap.fitBounds(bounds.pad(0.2), { maxZoom: 12, animate: false });
    }
    if (this.compactChrome || this.staticPin) {
      this.kickInvalidateSize([0, 60, 180, 400]);
    }
  }

  private clearGoogleMarkers(): void {
    for (const m of this.googleMarkers) {
      try {
        google.maps.event.clearInstanceListeners(m);
        m.setMap(null);
      } catch {
        /* ignore */
      }
    }
    this.googleMarkers = [];
    try {
      this.googleInfo?.close();
    } catch {
      /* ignore */
    }
  }

  private getHexDivIcon(
    width: number,
    height: number,
    fill: string,
    stroke: string,
    missing = false
  ): L.DivIcon {
    const key = `${width}x${height}:${fill}:${stroke}:${missing ? 1 : 0}`;
    let icon = this.hexIconCache.get(key);
    if (!icon) {
      icon = L.divIcon({
        className: missing ? 'geo-hex-icon geo-hex-icon--missing' : 'geo-hex-icon',
        iconSize: [width, height],
        iconAnchor: [width / 2, height / 2],
        html: flatTopHexSvg(width, height, fill, 0.88, stroke),
      });
      this.hexIconCache.set(key, icon);
    }
    return icon;
  }

  private brandPinFor(point: GeoPoint, ringColor: string, missing = false): BrandPinSpec | null {
    if (!this.pinIconUrl && !this.pinIconDarkUrl) return null;
    const style = resolveAgencyPinStyle(point.categorie);
    const darkUrl = this.pinIconDarkUrl || this.pinIconUrl;
    const lightUrl = this.pinIconUrl || this.pinIconDarkUrl;
    if (this.staticPin) {
      const label = (this.pinLabel || point.label || point.code || '').trim();
      const width = 176;
      const height = label ? 78 : 42;
      return {
        url: lightUrl,
        label,
        width,
        height,
        anchorX: width / 2,
        anchorY: 21,
        ringColor,
        bgColor: '#ffffff',
        compact: false,
        missing: false,
      };
    }
    const url = style.useDarkLogo ? darkUrl : lightUrl;
    return {
      url,
      label: '',
      width: 36,
      height: 36,
      anchorX: 18,
      anchorY: 18,
      // Contour = même règle partout (chaleur / présence / ringColor).
      ringColor,
      bgColor: style.bgColor,
      compact: true,
      missing,
    };
  }

  private getBrandDivIcon(spec: BrandPinSpec): L.DivIcon {
    const key = `brand:${spec.url}:${spec.label}:${spec.width}x${spec.height}:${spec.ringColor}:${spec.bgColor}:${spec.compact}:${spec.missing ? 1 : 0}`;
    let icon = this.hexIconCache.get(key);
    if (!icon) {
      const compactClass = spec.compact ? ' geo-brand-pin--compact' : '';
      const missingClass = spec.missing ? ' geo-brand-pin--missing' : '';
      icon = L.divIcon({
        className: 'geo-brand-pin-icon',
        iconSize: [spec.width, spec.height],
        iconAnchor: [spec.anchorX, spec.anchorY],
        html:
          `<div class="geo-brand-pin${compactClass}${missingClass}">` +
          `<div class="geo-brand-pin__mark" style="border-color:${escapeHtml(spec.ringColor)};background:${escapeHtml(spec.bgColor)};--geo-ring:${escapeHtml(spec.ringColor)}">` +
          `<span class="geo-brand-pin__ring" aria-hidden="true"></span>` +
          `<img src="${escapeHtml(spec.url)}" alt="" /></div>` +
          (spec.label ? `<div class="geo-brand-pin__label">${escapeHtml(spec.label)}</div>` : '') +
          `</div>`,
      });
      this.hexIconCache.set(key, icon);
    }
    return icon;
  }

  private isMissing(p: GeoPoint): boolean {
    return this.presenceMode && p.presence === 'missing';
  }

  private markerRing(p: GeoPoint, intensity: number): string {
    if (this.ringColor) return this.ringColor;
    if (this.presenceMode) return this.isMissing(p) ? '#e60023' : '#16a34a';
    return this.staticPin ? '#ffd500' : mapHeatStrokeColor(intensity);
  }

  private markerFill(p: GeoPoint, intensity: number): string {
    if (this.ringColor) return this.ringColor;
    if (this.presenceMode) return this.isMissing(p) ? '#ff0033' : '#22c55e';
    return this.staticPin ? '#ffd500' : mapHeatColor(intensity);
  }

  private markerStroke(p: GeoPoint, intensity: number): string {
    if (this.ringColor) return '#1a1a1a';
    if (this.presenceMode) return this.isMissing(p) ? '#b8001c' : '#166534';
    return this.staticPin ? '#1a1a1a' : mapHeatStrokeColor(intensity);
  }

  private popupBody(p: GeoPoint): string {
    if (!this.showActivity) {
      const addr = (p.address || p.city || '').trim();
      return addr ? escapeHtml(addr) : '';
    }
    const status = this.presenceMode
      ? this.isMissing(p)
        ? 'Sans opération sur la période<br/>'
        : 'Dans le résultat<br/>'
      : '';
    return (
      status +
      `Volume ${formatNumberFr(p.tx_count)} · Valeur ${escapeHtml(formatValeurFr(p.volume, p.currency))}`
    );
  }

  private scheduleInvalidateSize(delay = 100): void {
    if (this.sizeTimer != null) clearTimeout(this.sizeTimer);
    this.sizeTimer = setTimeout(() => {
      this.sizeTimer = undefined;
      if (this.destroyed) return;
      this.zone.runOutsideAngular(() => this.refreshMapSize());
    }, delay);
  }

  /** Plusieurs passes après ouverture d’une modale (scrollbar, layout, DPR). */
  private kickInvalidateSize(delays: number[]): void {
    for (const t of this.sizeKickTimers) clearTimeout(t);
    this.sizeKickTimers.length = 0;
    for (const delay of delays) {
      this.sizeKickTimers.push(
        setTimeout(() => {
          if (this.destroyed) return;
          this.zone.runOutsideAngular(() => this.refreshMapSize());
        }, delay)
      );
    }
  }

  /** Recalcule le viewport Leaflet et force le rechargement des tuiles manquantes. */
  private refreshMapSize(): void {
    try {
      if (this.leafletMap) {
        const host = this.mapHost?.nativeElement;
        if (host && (host.clientWidth <= 0 || host.clientHeight <= 0)) return;
        this.leafletMap.invalidateSize({ animate: false, pan: false });
        if (this.staticPin && this.points.length === 1) {
          const pin = this.points[0];
          this.leafletMap.setView([pin.lat, pin.lng], 16, { animate: false });
        } else {
          const center = this.leafletMap.getCenter();
          const zoom = this.leafletMap.getZoom();
          this.leafletMap.setView(center, zoom, { animate: false });
        }
        // Force le recalcul des tuiles visibles (invalidateSize seul ne suffit pas toujours).
        this.leafletTiles?.redraw();
        (this.leafletMap as L.Map & { _onResize?: () => void })._onResize?.();
      }
    } catch {
      /* ignore */
    }
    if (this.googleMap) {
      try {
        const c = this.googleMap.getCenter();
        google.maps.event.trigger(this.googleMap, 'resize');
        if (c) this.googleMap.setCenter(c);
      } catch {
        /* ignore */
      }
    }
  }

  /** Évite les tailles fractionnaires qui font sauter des colonnes de tuiles. */
  private patchLeafletIntegerSize(map: L.Map): void {
    const protoGetSize = map.getSize.bind(map);
    map.getSize = () => {
      const size = protoGetSize();
      return L.point(Math.max(1, Math.floor(size.x)), Math.max(1, Math.floor(size.y)));
    };
  }
}

type BrandPinSpec = {
  url: string;
  label: string;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  ringColor: string;
  bgColor: string;
  compact: boolean;
  missing: boolean;
};

/** Entrées de légende = couleurs de fond des pins (ordre d’affichage). */
const AGENCY_PIN_CATEGORY_LEGEND: ReadonlyArray<{
  label: string;
  color: string;
  bordered?: boolean;
}> = [
  { label: 'CFC', color: '#ffffff', bordered: true },
  { label: 'SAG WU', color: '#ea580c' },
  { label: 'BGFI', color: '#16a34a' },
  { label: 'POINT', color: '#7c3aed' },
  { label: 'X1', color: '#38bdf8' },
  { label: 'X3', color: '#4f46e5' },
  { label: 'X2 / X4 / X5', color: '#0d9488' },
  { label: 'NEW MIND / RZ', color: '#d97706' },
  { label: 'Agrégateurs', color: '#db2777' },
  { label: 'Autres', color: '#1e3a5f' },
];

function resolveAgencyPinStyle(categorie: string | undefined): {
  useDarkLogo: boolean;
  bgColor: string;
} {
  const cat = (categorie || '').toUpperCase().replace(/\s+/g, ' ').trim();
  // CFC : blanc + logo clair.
  if (cat.includes('CFC')) {
    return { useDarkLogo: false, bgColor: '#ffffff' };
  }
  // SAG WU : orange vif.
  if (cat.includes('SAG') && cat.includes('WU')) {
    return { useDarkLogo: true, bgColor: '#ea580c' };
  }
  // Franchise BGFI : vert.
  if (cat.includes('BGFI')) {
    return { useDarkLogo: true, bgColor: '#16a34a' };
  }
  // POINT : violet.
  if (cat === 'POINT' || cat.startsWith('POINT ')) {
    return { useDarkLogo: true, bgColor: '#7c3aed' };
  }
  // X1 Flash User : bleu clair.
  if (cat.includes('X1') || cat.includes('FLASH USER')) {
    return { useDarkLogo: true, bgColor: '#38bdf8' };
  }
  // X3 Flash POS : indigo.
  if (cat.includes('X3') || cat.includes('FLASH POS')) {
    return { useDarkLogo: true, bgColor: '#4f46e5' };
  }
  // X2 / X4 / X5 Flash Pro / Merchants / Fan : turquoise.
  if (
    cat.includes('X2') ||
    cat.includes('X4') ||
    cat.includes('X5') ||
    cat.includes('FLASH PRO') ||
    cat.includes('FLASH MERCHANT') ||
    cat.includes('FLASH FAN')
  ) {
    return { useDarkLogo: true, bgColor: '#0d9488' };
  }
  // NEW MIND / freelances / RZ : ambre.
  if (
    cat.includes('NEW MIND') ||
    cat.includes('FREELENCER') ||
    cat.includes('FREELANCER') ||
    cat.includes('RZJ') ||
    cat.startsWith('RZ')
  ) {
    return { useDarkLogo: true, bgColor: '#d97706' };
  }
  // Agrégateurs Momo / VAS : rose.
  if (cat.includes('AGGREGATEUR') || cat.includes('AGRÉGATEUR') || cat.includes('AGREGATEUR')) {
    return { useDarkLogo: true, bgColor: '#db2777' };
  }
  // Défaut : bleu marin.
  return { useDarkLogo: true, bgColor: '#1e3a5f' };
}

function pointActivity(p: GeoPoint, metric: HeatMetric): number {
  return metric === 'volume' ? p.tx_count || 0 : p.volume || 0;
}

function sortPointsByActivity(pts: GeoPoint[], metric: HeatMetric): GeoPoint[] {
  return [...pts].sort(
    (a, b) => pointActivity(a, metric) - pointActivity(b, metric)
  );
}

function flatTopHexSvg(
  w: number,
  h: number,
  fill = '#ffd500',
  fillOpacity = 0.75,
  stroke = '#1a1a1a'
): string {
  const points = [
    [w * 0.25, 0],
    [w * 0.75, 0],
    [w, h * 0.5],
    [w * 0.75, h],
    [w * 0.25, h],
    [0, h * 0.5],
  ]
    .map(([x, y]) => `${x},${y}`)
    .join(' ');
  return (
    `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">` +
    `<polygon points="${points}" fill="${fill}" fill-opacity="${fillOpacity}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` +
    `</svg>`
  );
}

function hexIconDataUrl(
  w: number,
  h: number,
  fill = '#ffd500',
  fillOpacity = 0.75,
  stroke = '#1a1a1a'
): string {
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(flatTopHexSvg(w, h, fill, fillOpacity, stroke));
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

type GeoJsonLike = { type?: string; features?: unknown[] };

