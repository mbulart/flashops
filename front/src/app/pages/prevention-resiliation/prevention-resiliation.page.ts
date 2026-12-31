import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  PilotageAgenceRank,
  PilotageCriteria,
  PilotageDomaine,
  PilotageDomaineOption,
} from '../../core/models/pilotage.models';
import {
  PreventionAgenceRow,
  PreventionListes,
  PreventionPane,
} from '../../core/models/prevention-resiliation.models';
import { AppSettingsService } from '../../core/services/app-settings.service';
import { PilotageService } from '../../core/services/pilotage.service';
import { PreventionResiliationService } from '../../core/services/prevention-resiliation.service';
import { ToastService } from '../../core/services/toast.service';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SectionCardComponent } from '../../shared/components/section-card/section-card.component';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import {
  exportBrandFromSettings,
  exportExcel,
  formatNumberFr,
  periodPresetRange,
} from '../../shared/utils/format.utils';
import { PilotageAgencyModalComponent } from '../pilotage/components/pilotage-agency-modal.component';

const DEFAULT_DOMAINES: PilotageDomaineOption[] = [
  { code: 'transfert', label: 'Transferts' },
  { code: 'monnaie', label: 'Monnaie' },
  { code: 'service', label: 'Services' },
];

const PANES: {
  id: PreventionPane;
  label: string;
  kpiLabel: string;
  kpiHint: string;
  hint: string;
}[] = [
  {
    id: 'prioritaires',
    label: 'Agences à surveiller',
    kpiLabel: 'À surveiller',
    kpiHint: 'Activité faible',
    hint: 'Activité limitée à 7 jours sur les 30 derniers jours',
  },
  {
    id: 'baisses',
    label: "Baisse d'activité",
    kpiLabel: 'En baisse',
    kpiHint: 'Volume en recul',
    hint: 'Volume en baisse de plus de 20 % sur les 60 derniers jours, avec 10 jours actifs maximum',
  },
  {
    id: 'silencieuses',
    label: 'Sans activité',
    kpiLabel: 'Inactives',
    kpiHint: '30 jours sans transaction',
    hint: 'Aucune transaction depuis au moins 30 jours',
  },
];

@Component({
  selector: 'app-prevention-resiliation-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    PageHeaderComponent,
    SectionCardComponent,
    SkeletonComponent,
    EmptyStateComponent,
    PilotageAgencyModalComponent,
  ],
  template: `
    @if (openedAgency(); as agency) {
      @if (agencyCriteria(); as c) {
        <app-pilotage-agency-modal
          [agency]="agency"
          [criteria]="c"
          [domaines]="domaines()"
          [devises]="devises()"
          (closed)="closeAgencyFiche()"
        />
      }
    }

    @if (exporting()) {
      <div class="export-loader" role="status" aria-live="polite" aria-busy="true">
        <div class="export-loader__card">
          <img
            class="export-loader__mark flash-brand-pulse"
            [src]="exportFavicon()"
            alt=""
            width="64"
            height="64"
          />
          <p class="export-loader__title">Export en cours</p>
          <p class="export-loader__hint">Préparation du fichier Excel</p>
          <div class="export-loader__line">
            <span
              class="export-loader__track"
              role="progressbar"
              [attr.aria-valuenow]="exportProgress()"
              aria-valuemin="0"
              aria-valuemax="100"
            >
              <span class="export-loader__bar" [style.width.%]="exportProgress()"></span>
            </span>
            <span class="export-loader__pct">{{ exportProgress() }}%</span>
          </div>
        </div>
      </div>
    }

    <app-page-header title="Prévention des résiliations" [subtitle]="headerSubtitle()">
      <div actions class="prevention-actions">
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          [disabled]="loading() || exporting()"
          (click)="reload()"
        >
          <i class="bi bi-arrow-clockwise me-1"></i>
          Actualiser
        </button>
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          [disabled]="!data() || loading() || exporting()"
          (click)="exportCurrent()"
        >
          <i class="bi bi-file-earmark-excel me-1"></i>
          Exporter la liste
        </button>
        <button
          type="button"
          class="btn btn-primary btn-sm"
          [disabled]="!data() || loading() || exporting()"
          (click)="exportAll()"
        >
          <i class="bi bi-file-earmark-excel me-1"></i>
          Exporter toutes les listes
        </button>
      </div>
    </app-page-header>

    @if (loading()) {
      <div class="row g-3 mb-3">
        @for (_ of [1, 2, 3]; track $index) {
          <div class="col-md-4">
            <app-skeleton type="kpi" />
          </div>
        }
      </div>
      <app-skeleton type="table" [rows]="8" [cols]="7" />
    } @else if (error()) {
      <app-empty-state
        title="Listes indisponibles"
        message="Le chargement des agences a échoué."
        icon="bi bi-exclamation-triangle"
      >
        <button type="button" class="btn btn-outline-secondary btn-sm" (click)="reload()">
          Réessayer
        </button>
      </app-empty-state>
    } @else if (data(); as listes) {
      <div class="prevention-kpis mb-3">
        @for (pane of panes; track pane.id) {
          <button
            type="button"
            class="prevention-kpi"
            [class.is-active]="activePane() === pane.id"
            [attr.data-pane]="pane.id"
            (click)="setPane(pane.id)"
          >
            <span class="prevention-kpi__label">{{ pane.kpiLabel }}</span>
            <strong class="prevention-kpi__value">{{ countOf(listes, pane.id) }}</strong>
            <span class="prevention-kpi__hint">{{ pane.kpiHint }}</span>
          </button>
        }
      </div>

      <app-section-card [title]="paneTitle()" [subtitle]="paneSubtitle()" [noPadding]="true">
        <div actions class="prevention-search">
          <i class="bi bi-search" aria-hidden="true"></i>
          <input
            type="search"
            class="form-control form-control-sm"
            placeholder="Agence, catégorie, code, point de service, zone"
            [ngModel]="query()"
            (ngModelChange)="query.set($event)"
          />
        </div>

        <ul class="nav nav-tabs nav-tabs-ranking px-3 pt-2 mb-0" role="tablist">
          @for (pane of panes; track pane.id) {
            <li class="nav-item" role="presentation">
              <button
                type="button"
                class="nav-link"
                role="tab"
                [class.active]="activePane() === pane.id"
                [attr.aria-selected]="activePane() === pane.id"
                (click)="setPane(pane.id)"
              >
                {{ pane.label }}
                <span class="prevention-tab-count">{{ countOf(listes, pane.id) }}</span>
              </button>
            </li>
          }
        </ul>

        @if (visibleRows().length === 0) {
          <app-empty-state
            [title]="query().trim() ? 'Aucun résultat' : 'Aucune agence dans cette liste'"
            [message]="query().trim() ? 'Modifiez la recherche.' : paneHint()"
            icon="bi bi-inbox"
          />
        } @else {
          <div class="table-responsive prevention-table-wrap">
            <table class="table table-sm align-middle prevention-table mb-0">
              <thead>
                <tr>
                  <th>Agence</th>
                  <th>Catégorie</th>
                  <th>Point de service</th>
                  <th>Région / zone</th>
                  <th>Dernière transaction</th>
                  @if (activePane() !== 'silencieuses') {
                    <th class="text-end">Jours actifs (30 j)</th>
                    <th class="text-end">Volume (30 j)</th>
                    <th class="text-end">Volume (60 j)</th>
                    <th class="text-end">Volume (60 j précédents)</th>
                    <th class="text-end">Variation</th>
                    <th class="text-end">Transactions WU (30 j)</th>
                  } @else {
                    <th class="text-end">Jours sans transaction</th>
                    <th class="text-end">Volume (60 j)</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of visibleRows(); track row.agence_id) {
                  <tr>
                    <td>
                      <button
                        type="button"
                        class="prevention-agence-btn"
                        (click)="openAgencyFiche(row)"
                      >
                        <div class="prevention-agence-line">
                          <div class="prevention-agence">{{ row.nom || row.code_agence }}</div>
                          <span class="prevention-badge" [attr.data-tone]="rowBadge(row, activePane()).tone">
                            {{ rowBadge(row, activePane()).label }}
                          </span>
                        </div>
                        <div class="prevention-code">{{ row.code_agence }}</div>
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        class="prevention-categorie-btn"
                        (click)="openAgencyFiche(row)"
                      >
                        {{ row.categorie || '—' }}
                      </button>
                    </td>
                    <td class="prevention-pos">{{ row.pos_id || '—' }} / {{ row.fp_agent || '—' }}</td>
                    <td>
                      <div class="prevention-region">{{ row.region || '—' }}</div>
                      <div class="prevention-code">
                        {{ row.zone || '—' }}
                        @if (row.responsable_zone) {
                          · {{ row.responsable_zone }}
                        }
                      </div>
                    </td>
                    <td>
                      <div class="prevention-date">{{ formatDate(row.derniere_tx) }}</div>
                      @if (row.jours_inactivite != null && activePane() !== 'silencieuses') {
                        <div class="prevention-code">{{ row.jours_inactivite }} j</div>
                      }
                    </td>
                    @if (activePane() !== 'silencieuses') {
                      <td class="text-end prevention-num">
                        <span
                          class="prevention-badge"
                          [attr.data-tone]="row.jours_actifs_30 <= 3 ? 'alert' : 'watch'"
                        >
                          {{ row.jours_actifs_30 }}
                        </span>
                      </td>
                      <td class="text-end prevention-num">{{ formatNb(row.volume_30) }}</td>
                      <td class="text-end prevention-num">{{ formatNb(row.volume_60) }}</td>
                      <td class="text-end prevention-num">{{ formatNb(row.volume_60_avant) }}</td>
                      <td class="text-end prevention-num">
                        <span class="prevention-badge" [attr.data-tone]="variationTone(row.ratio_60)">
                          {{ formatRatio(row.ratio_60) }}
                        </span>
                      </td>
                      <td class="text-end prevention-num">
                        <span class="prevention-badge" [attr.data-tone]="row.wu_30 > 0 ? 'ok' : 'idle'">
                          {{ formatNb(row.wu_30) }}
                        </span>
                      </td>
                    } @else {
                      <td class="text-end prevention-num">
                        <span
                          class="prevention-badge"
                          [attr.data-tone]="(row.jours_inactivite ?? 0) >= 90 ? 'alert' : 'watch'"
                        >
                          {{ row.jours_inactivite ?? '—' }}
                        </span>
                      </td>
                      <td class="text-end prevention-num">{{ formatNb(row.volume_60) }}</td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </app-section-card>
    }
  `,
  styles: `
    .prevention-actions {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .prevention-kpis {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.75rem;
    }
    .prevention-kpi {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 0.1rem;
      text-align: left;
      padding: 0.85rem 1rem;
      border-radius: 0.75rem;
      border: 1px solid var(--card-border, #e5e7eb);
      background: var(--card-bg, #fff);
      color: inherit;
    }
    .prevention-kpi[data-pane='prioritaires'] {
      box-shadow: inset 3px 0 0 #ffd500;
    }
    .prevention-kpi[data-pane='baisses'] {
      box-shadow: inset 3px 0 0 #d97706;
    }
    .prevention-kpi[data-pane='silencieuses'] {
      box-shadow: inset 3px 0 0 #6b7280;
    }
    .prevention-kpi.is-active {
      background: color-mix(in srgb, var(--card-bg, #fff) 82%, #ffd500 18%);
      border-color: var(--card-border, #e5e7eb);
    }
    .prevention-kpi__label {
      font-size: 0.6875rem;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--text-muted, #6b7280);
    }
    .prevention-kpi__value {
      font-size: 1.5rem;
      line-height: 1.15;
      font-weight: 650;
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.03em;
    }
    .prevention-kpi__hint {
      font-size: 0.75rem;
      color: var(--text-muted, #6b7280);
    }
    .prevention-search {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      min-width: 16rem;
    }
    .prevention-search i {
      color: var(--text-muted, #6b7280);
    }
    .prevention-tab-count {
      display: inline-flex;
      min-width: 1.35rem;
      justify-content: center;
      margin-left: 0.35rem;
      padding: 0 0.35rem;
      border-radius: 999px;
      background: color-mix(in srgb, currentColor 10%, transparent);
      font-size: 0.7rem;
      font-variant-numeric: tabular-nums;
    }
    .prevention-table-wrap {
      max-height: min(70vh, 42rem);
    }
    .prevention-table th,
    .prevention-table td {
      white-space: nowrap;
    }
    .prevention-table td:first-child,
    .prevention-table td:nth-child(4) {
      white-space: normal;
      min-width: 9rem;
    }
    .prevention-agence-btn,
    .prevention-categorie-btn {
      display: block;
      width: 100%;
      padding: 0;
      border: 0;
      background: transparent;
      text-align: left;
      cursor: pointer;
      color: inherit;
    }
    .prevention-agence-btn:hover .prevention-agence,
    .prevention-agence-btn:focus-visible .prevention-agence,
    .prevention-categorie-btn:hover,
    .prevention-categorie-btn:focus-visible {
      color: var(--bs-primary, #0d6efd);
      text-decoration: underline;
    }
    .prevention-categorie-btn {
      font-size: 0.8125rem;
      font-weight: 600;
    }
    .prevention-table th {
      font-size: 0.6875rem;
      font-weight: 600;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      color: var(--text-muted, #6b7280);
    }
    .prevention-table thead th {
      position: sticky;
      top: 0;
      background: var(--card-bg, #fff);
      z-index: 1;
    }
    .prevention-agence-line {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      flex-wrap: wrap;
    }
    .prevention-agence {
      font-size: 0.875rem;
      font-weight: 600;
      letter-spacing: -0.02em;
      color: var(--text-primary, #111);
    }
    .prevention-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 1.6rem;
      padding: 0.08rem 0.42rem;
      border-radius: 999px;
      font-size: 0.6875rem;
      font-weight: 650;
      line-height: 1.3;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .prevention-badge[data-tone='watch'] {
      background: rgba(255, 213, 0, 0.22);
      color: #854d0e;
    }
    .prevention-badge[data-tone='alert'] {
      background: rgba(217, 119, 6, 0.16);
      color: #b45309;
    }
    .prevention-badge[data-tone='ok'] {
      background: rgba(34, 197, 94, 0.14);
      color: #15803d;
    }
    .prevention-badge[data-tone='idle'] {
      background: rgba(107, 114, 128, 0.14);
      color: #4b5563;
    }
    .prevention-code,
    .prevention-pos {
      font-size: 0.75rem;
      color: var(--text-muted, #6b7280);
    }
    .prevention-region,
    .prevention-date {
      font-size: 0.8125rem;
    }
    .prevention-num,
    .prevention-days {
      font-size: 0.8125rem;
      font-variant-numeric: tabular-nums;
    }
    .prevention-days {
      font-weight: 600;
    }
    .prevention-days.is-low {
      color: #b45309;
    }
    .export-loader {
      position: fixed;
      inset: 0;
      z-index: 1080;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(17, 17, 17, 0.32);
      backdrop-filter: blur(5px);
    }
    .export-loader__card {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.2rem;
      min-width: 16.5rem;
      padding: 1.65rem 2rem 1.4rem;
      border-radius: 1rem;
      background: var(--card-bg, #fff);
      border: 1px solid var(--card-border, #e5e7eb);
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.18);
    }
    .export-loader__card::before {
      content: '';
      width: 2.75rem;
      height: 3px;
      margin-bottom: 0.85rem;
      border-radius: 999px;
      background: #ffd500;
    }
    .export-loader__mark {
      width: 3.5rem;
      height: 3.5rem;
      object-fit: contain;
      margin-bottom: 0.45rem;
    }
    .export-loader__title {
      margin: 0;
      font-weight: 650;
      letter-spacing: -0.02em;
      color: var(--bs-body-color, #111);
    }
    .export-loader__hint {
      margin: 0;
      font-size: 0.8125rem;
      color: var(--text-muted, #6b7280);
    }
    .export-loader__line {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      width: 11.5rem;
      margin-top: 0.85rem;
    }
    .export-loader__track {
      flex: 1;
      height: 2px;
      border-radius: 999px;
      background: color-mix(in srgb, currentColor 14%, transparent);
      overflow: hidden;
    }
    .export-loader__bar {
      display: block;
      height: 100%;
      border-radius: inherit;
      background: #ffd500;
      transition: width 0.28s ease;
    }
    .export-loader__pct {
      flex: 0 0 auto;
      font-size: 0.6875rem;
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.02em;
      color: var(--text-muted, #9ca3af);
    }
    :host-context([data-bs-theme='dark']) .prevention-kpi.is-active {
      background: color-mix(in srgb, var(--card-bg, #1e1e1e) 88%, #ffd500 12%);
    }
    :host-context([data-bs-theme='dark']) .prevention-badge[data-tone='watch'] {
      background: rgba(255, 213, 0, 0.16);
      color: #f5d76e;
    }
    :host-context([data-bs-theme='dark']) .prevention-badge[data-tone='alert'] {
      background: rgba(251, 191, 36, 0.14);
      color: #fbbf24;
    }
    :host-context([data-bs-theme='dark']) .prevention-badge[data-tone='ok'] {
      background: rgba(34, 197, 94, 0.16);
      color: #86efac;
    }
    :host-context([data-bs-theme='dark']) .prevention-badge[data-tone='idle'] {
      background: rgba(156, 163, 175, 0.16);
      color: #d1d5db;
    }
    :host-context([data-bs-theme='dark']) .prevention-table thead th {
      background: var(--card-bg, #1e1e1e);
    }
    @media (max-width: 767.98px) {
      .prevention-kpis {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class PreventionResiliationPageComponent implements OnInit {
  private readonly api = inject(PreventionResiliationService);
  private readonly pilotage = inject(PilotageService);
  private readonly toast = inject(ToastService);
  private readonly appSettings = inject(AppSettingsService);

  readonly panes = PANES;
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly exporting = signal(false);
  readonly exportProgress = signal(0);
  readonly data = signal<PreventionListes | null>(null);
  readonly activePane = signal<PreventionPane>('prioritaires');
  readonly query = signal('');
  readonly openedAgency = signal<PilotageAgenceRank | null>(null);
  readonly agencyCriteria = signal<PilotageCriteria | null>(null);
  readonly domaines = signal<PilotageDomaineOption[]>(DEFAULT_DOMAINES);
  readonly devises = signal<string[]>(['USD']);

  private exportCreep: ReturnType<typeof setInterval> | null = null;

  readonly headerSubtitle = computed(() => {
    const asOf = this.data()?.as_of;
    const date = asOf ? this.formatDate(asOf) : '';
    return date ? `SAG WU · Suivi au ${date}` : 'SAG WU · Suivi des agences sous contrat';
  });

  readonly visibleRows = computed(() => {
    const listes = this.data();
    if (!listes) return [];
    const rows = this.rowsOf(listes, this.activePane());
    const q = this.query().trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) => this.matches(row, q));
  });

  ngOnInit(): void {
    this.pilotage.loadMeta().subscribe({
      next: (meta) => {
        this.domaines.set(meta.domaines?.length ? meta.domaines : DEFAULT_DOMAINES);
        this.devises.set(meta.devises?.length ? meta.devises : ['USD']);
      },
      error: () => {
        this.domaines.set(DEFAULT_DOMAINES);
        this.devises.set(['USD']);
      },
    });
    this.reload();
  }

  reload(): void {
    this.loading.set(true);
    this.error.set(false);
    this.api.listes().subscribe({
      next: (listes) => {
        this.data.set(listes);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
        this.toast.error('Chargement des listes impossible.');
      },
    });
  }

  setPane(pane: PreventionPane): void {
    this.activePane.set(pane);
  }

  openAgencyFiche(row: PreventionAgenceRow): void {
    this.agencyCriteria.set(this.buildAgencyCriteria());
    this.openedAgency.set({
      agenceId: row.agence_id,
      codeAgence: row.code_agence || '',
      nom: row.nom || row.code_agence || String(row.agence_id),
      categorie: row.categorie || '',
      posId: row.pos_id || '',
      region: row.region || '',
      zone: row.zone || '',
      volume: 0,
      montant: 0,
      commission: 0,
      commissionFcn: 0,
      commissionAgent: 0,
      commissionFcnAgent: 0,
    });
  }

  closeAgencyFiche(): void {
    this.openedAgency.set(null);
    this.agencyCriteria.set(null);
  }

  paneTitle(): string {
    return PANES.find((p) => p.id === this.activePane())?.label ?? 'Liste';
  }

  paneHint(): string {
    return PANES.find((p) => p.id === this.activePane())?.hint ?? '';
  }

  paneSubtitle(): string {
    const hint = this.paneHint();
    return hint ? `${hint} · Volumes en nombre de transactions` : 'Volumes en nombre de transactions';
  }

  countOf(listes: PreventionListes, pane: PreventionPane): number {
    return this.rowsOf(listes, pane).length;
  }

  formatNb(n: number): string {
    return formatNumberFr(n);
  }

  formatDate(value: string | null): string {
    if (!value) return '—';
    const [y, m, d] = value.slice(0, 10).split('-');
    if (!y || !m || !d) return value;
    return `${d}/${m}/${y}`;
  }

  formatRatio(ratio: number | null): string {
    if (ratio == null) return '—';
    return `${Math.round(ratio * 100)} %`;
  }

  rowBadge(
    row: PreventionAgenceRow,
    pane: PreventionPane = this.activePane()
  ): { label: string; tone: 'watch' | 'alert' | 'idle' } {
    if (pane === 'silencieuses') {
      return (row.jours_inactivite ?? 0) >= 90
        ? { label: '90 j et plus', tone: 'alert' }
        : { label: 'Sans activité', tone: 'watch' };
    }
    if (pane === 'baisses') {
      return { label: 'Volume en recul', tone: 'alert' };
    }
    return row.jours_actifs_30 <= 3
      ? { label: 'Activité très faible', tone: 'alert' }
      : { label: 'Activité faible', tone: 'watch' };
  }

  variationTone(ratio: number | null): 'watch' | 'alert' | 'ok' | 'idle' {
    if (ratio == null) return 'idle';
    if (ratio < 0.5) return 'alert';
    if (ratio < 0.8) return 'watch';
    return 'ok';
  }

  exportFavicon(): string {
    return this.appSettings.settings().favicon || '/branding/logo-light1.png';
  }

  async exportCurrent(): Promise<void> {
    const listes = this.data();
    if (!listes || this.exporting()) return;
    const pane = this.activePane();
    await this.runExport(pane, [this.sheetOf(pane, this.visibleRows())], listes.as_of);
  }

  async exportAll(): Promise<void> {
    const listes = this.data();
    if (!listes || this.exporting()) return;
    await this.runExport(
      'trois-listes',
      [
        this.sheetOf('prioritaires', listes.prioritaires),
        this.sheetOf('baisses', listes.baisses),
        this.sheetOf('silencieuses', listes.silencieuses),
      ],
      listes.as_of
    );
  }

  private rowsOf(listes: PreventionListes, pane: PreventionPane): PreventionAgenceRow[] {
    if (pane === 'baisses') return listes.baisses ?? [];
    if (pane === 'silencieuses') return listes.silencieuses ?? [];
    return listes.prioritaires ?? [];
  }

  private matches(row: PreventionAgenceRow, q: string): boolean {
    return [
      row.nom,
      row.categorie,
      row.code_agence,
      row.pos_id,
      row.fp_agent,
      row.region,
      row.zone,
      row.responsable_zone,
    ]
      .join(' ')
      .toLowerCase()
      .includes(q);
  }

  private sheetOf(pane: PreventionPane, rows: PreventionAgenceRow[]) {
    const label = PANES.find((p) => p.id === pane)?.label ?? pane;
    return {
      name: label,
      columns: [
        { key: 'nom', label: 'Agence' },
        { key: 'categorie', label: 'Catégorie' },
        { key: 'code_agence', label: 'Code' },
        { key: 'pos_id', label: 'Point de service' },
        { key: 'fp_agent', label: 'FP' },
        { key: 'region', label: 'Région' },
        { key: 'zone', label: 'Zone' },
        { key: 'responsable_zone', label: 'RZ' },
        { key: 'derniere_tx', label: 'Dernière transaction' },
        { key: 'jours_inactivite', label: 'Jours sans transaction' },
        { key: 'jours_actifs_30', label: 'Jours actifs (30 j)' },
        { key: 'volume_30', label: 'Volume (30 j)' },
        { key: 'volume_60', label: 'Volume (60 j)' },
        { key: 'volume_60_avant', label: 'Volume (60 j précédents)' },
        { key: 'ratio', label: 'Variation' },
        { key: 'wu_30', label: 'Transactions WU (30 j)' },
        { key: 'produits_30', label: 'Familles de produits (30 j)' },
        {
          key: 'suivi',
          label: 'Suivi',
          badgeColors: {
            'Activité très faible': { bg: 'FFFDE8C8', fg: 'FFB45309' },
            'Activité faible': { bg: 'FFFFF3BF', fg: 'FF854D0E' },
            'Volume en recul': { bg: 'FFFDE8C8', fg: 'FFB45309' },
            'Sans activité': { bg: 'FFFFF3BF', fg: 'FF854D0E' },
            '90 j et plus': { bg: 'FFFDE8C8', fg: 'FFB45309' },
          },
        },
      ],
      rows: rows.map((row) => ({
        nom: row.nom,
        categorie: row.categorie,
        code_agence: row.code_agence,
        pos_id: row.pos_id,
        fp_agent: row.fp_agent,
        region: row.region,
        zone: row.zone,
        responsable_zone: row.responsable_zone,
        derniere_tx: this.formatDate(row.derniere_tx),
        jours_inactivite: row.jours_inactivite ?? '',
        jours_actifs_30: row.jours_actifs_30,
        volume_30: row.volume_30,
        volume_60: row.volume_60,
        volume_60_avant: row.volume_60_avant,
        ratio: this.formatRatio(row.ratio_60),
        wu_30: row.wu_30,
        produits_30: row.produits_30,
        suivi: this.rowBadge(row, pane).label,
      })),
    };
  }

  private uniqueFilename(kind: string): string {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const nonce =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID().slice(0, 8)
        : Math.random().toString(36).slice(2, 10);
    return `prevention-resiliation-${kind}-${stamp}-${nonce}.xlsx`;
  }

  private async runExport(
    kind: string,
    sheets: ReturnType<PreventionResiliationPageComponent['sheetOf']>[],
    asOf: string
  ): Promise<void> {
    this.exporting.set(true);
    this.exportProgress.set(8);
    this.startExportCreep();
    try {
      await exportExcel({
        filename: this.uniqueFilename(kind),
        brand: exportBrandFromSettings(this.appSettings.settings()),
        title: 'Prévention des résiliations',
        subtitle: PANES.find((p) => p.id === kind)?.label ?? 'Toutes les listes',
        meta: [
          { label: 'Suivi au', value: this.formatDate(asOf) },
          { label: 'Périmètre', value: 'SAG WU sous contrat' },
          { label: 'Volumes', value: 'Nombre de transactions' },
        ],
        kpis: [
          { label: 'À surveiller', value: this.data()?.prioritaires.length ?? 0 },
          { label: 'En baisse', value: this.data()?.baisses.length ?? 0 },
          { label: 'Inactives', value: this.data()?.silencieuses.length ?? 0 },
        ],
        sheets,
      });
      this.exportProgress.set(100);
      this.toast.success('Export Excel prêt.');
    } catch {
      this.toast.error('Export Excel impossible.');
    } finally {
      this.stopExportCreep();
      this.exporting.set(false);
      this.exportProgress.set(0);
    }
  }

  private startExportCreep(): void {
    this.stopExportCreep();
    this.exportCreep = setInterval(() => {
      const current = this.exportProgress();
      if (current < 86) this.exportProgress.set(current + 2);
    }, 280);
  }

  private stopExportCreep(): void {
    if (this.exportCreep != null) {
      clearInterval(this.exportCreep);
      this.exportCreep = null;
    }
  }

  private buildAgencyCriteria(): PilotageCriteria {
    const range = periodPresetRange('90d');
    const domaines = (this.domaines().map((d) => d.code) as PilotageDomaine[]).filter(Boolean);
    const useDomaines = domaines.length
      ? domaines
      : (['transfert', 'monnaie', 'service'] as PilotageDomaine[]);
    const devises = this.devises().length ? this.devises() : ['USD'];
    const devise = devises.includes('USD') ? 'USD' : devises[0];
    return {
      domaine: useDomaines[0],
      domaines: useDomaines,
      devise,
      devises: [devise],
      from: range.from,
      to: range.to,
      produitIds: [],
      produitLabels: [],
      partenaire: '',
      modePaiement: '',
      sousProduit: '',
      ecran: '',
      statutUniformes: [],
      categories: [],
      agenceIds: [],
      agentIds: [],
      typeOperationIds: [],
      jourFiltre: '',
      paysId: null,
      provinceId: null,
      villeIds: [],
      territoireId: null,
      communeIds: [],
      reseauRegions: [],
      zoneIds: [],
      couloirCodes: [],
      locationLabels: {},
    };
  }
}
