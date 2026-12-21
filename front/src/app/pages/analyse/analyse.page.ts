import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { ChartConfiguration } from 'chart.js';
import { Observable, map } from 'rxjs';
import {
  AnalyseAgence,
  AnalyseCroisement,
  AnalyseFluxRow,
  AnalysePeriode,
  AnalyseSerie,
  AnalyseSynthese,
  AnalyseWallet,
} from '../../core/models/analyse.models';
import { AnalyseService } from '../../core/services/analyse.service';
import { ToastService } from '../../core/services/toast.service';
import { ChartHostComponent } from '../../shared/components/chart-host/chart-host.component';
import { FilterPanelComponent } from '../../shared/components/filter-panel/filter-panel.component';
import { KpiCardComponent } from '../../shared/components/kpi-card/kpi-card.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import {
  SearchSelectComponent,
  SearchSelectOption,
} from '../../shared/components/search-select/search-select.component';
import { SectionCardComponent } from '../../shared/components/section-card/section-card.component';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import { StatusBadgeComponent } from '../../shared/components/status-badge/status-badge.component';
import {
  PERIOD_PRESETS,
  PeriodPresetId,
  formatNumberFr,
  formatValeurFr,
  periodPresetRange,
} from '../../shared/utils/format.utils';

@Component({
  selector: 'app-analyse-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    PageHeaderComponent,
    FilterPanelComponent,
    SectionCardComponent,
    KpiCardComponent,
    ChartHostComponent,
    SkeletonComponent,
    StatusBadgeComponent,
    SearchSelectComponent,
  ],
  template: `
    <app-page-header
      title="Analyse agence"
      subtitle="Lecture du trafic, croisements de wallets et comportements à contrôler"
    />

    <app-filter-panel title="Filtres" [expanded]="true">
      <div class="analyse-filters">
        <div class="period-presets" role="group" aria-label="Périodes rapides">
          @for (p of periodPresets; track p.id) {
            <button
              type="button"
              class="btn btn-sm"
              [class.btn-primary]="activePreset === p.id"
              [class.btn-outline-secondary]="activePreset !== p.id"
              (click)="applyPreset(p.id)"
            >
              {{ p.label }}
            </button>
          }
          <button
            type="button"
            class="btn btn-sm"
            [class.btn-primary]="activePreset === 'all'"
            [class.btn-outline-secondary]="activePreset !== 'all'"
            (click)="applyAll()"
          >
            Tout l'historique
          </button>
        </div>
        <div class="analyse-filter-row">
          <div class="filter-field filter-field--wide">
            <label class="form-label">Agence</label>
            <app-search-select
              placeholder="FP, code ou nom d'agence…"
              emptyLabel="Choisir une agence"
              [minSearchLength]="0"
              [loader]="loadAgencies"
              (selectedIdChange)="onAgence($event)"
            />
            @if (agenceLabel()) {
              <div class="small text-muted mt-1">{{ agenceLabel() }}</div>
            }
          </div>
          <div class="filter-field">
            <label class="form-label" for="analyse-from">Du</label>
            <input
              id="analyse-from"
              type="date"
              class="form-control"
              [(ngModel)]="draftFrom"
              (ngModelChange)="activePreset = null"
            />
          </div>
          <div class="filter-field">
            <label class="form-label" for="analyse-to">Au</label>
            <input
              id="analyse-to"
              type="date"
              class="form-control"
              [(ngModel)]="draftTo"
              (ngModelChange)="activePreset = null"
            />
          </div>
          <div class="filter-field filter-field--actions">
            <label class="form-label">&nbsp;</label>
            <button type="button" class="btn btn-primary" [disabled]="!agenceId || running()" (click)="lancer()">
              {{ running() ? 'Analyse…' : 'Analyser' }}
            </button>
          </div>
        </div>
      </div>
    </app-filter-panel>

    @if (lotLabel()) {
      <p class="analyse-lot text-muted">{{ lotLabel() }}</p>
    }

    @if (synthese(); as s) {
      <div class="analyse-banner mb-3" [attr.data-niveau]="s.niveau">
        <div>
          <strong>{{ s.agence.nom }}</strong>
          <span class="text-muted">
            · {{ flashId(s.agence) }} · {{ s.agence.categorie || 'Sans catégorie' }}
            @if (s.agence.ville) {
              · {{ s.agence.ville }}
            }
          </span>
        </div>
        <span class="badge" [ngClass]="niveauClass(s.niveau)">{{ niveauLabel(s.niveau) }}</span>
      </div>

      <div class="pilotage-kpi-grid mb-4">
        <app-kpi-card label="Opérations" [value]="fmt(s.n)" icon="bi bi-receipt" [loading]="false" />
        <app-kpi-card label="Succès USD" [value]="money(s.usd_ok)" icon="bi bi-cash-stack" hint="CDF et FCN convertis" />
        <app-kpi-card label="Échecs" [value]="fmt(s.n_fail)" icon="bi bi-x-circle" variant="secondary" />
        <app-kpi-card label="En attente" [value]="fmt(s.n_attente)" icon="bi bi-hourglass-split" variant="muted" />
        <app-kpi-card label="Wallets retrait" [value]="fmt(s.n_wallets_retrait)" icon="bi bi-phone" />
        <app-kpi-card label="Rafales &lt; 10 s" [value]="fmt(s.rafales_10s)" icon="bi bi-lightning" variant="secondary" />
      </div>

      <div [class.analyse-fs]="fullscreen() === 'lecture'">
        <app-section-card title="Lecture" subtitle="Interprétation de la période filtrée">
          <button actions type="button" class="btn btn-sm btn-outline-secondary" aria-label="Plein écran lecture" (click)="toggleFs('lecture')">
            <i class="bi" [class.bi-fullscreen]="fullscreen() !== 'lecture'" [class.bi-fullscreen-exit]="fullscreen() === 'lecture'"></i>
          </button>
          @for (p of s.lecture; track p) {
            <p class="analyse-lecture">{{ p }}</p>
          }
        </app-section-card>
      </div>
    } @else if (running()) {
      <app-skeleton type="card" />
    }

    <div [class.analyse-fs]="fullscreen() === 'trafic'">
      <app-section-card
        title="Trafic du début à la fin"
        subtitle="Volume quotidien de succès en USD, du premier au dernier jour filtré. Molette pour zoomer."
      >
        <button actions type="button" class="btn btn-sm btn-outline-secondary" (click)="toggleFs('trafic')">
          <i class="bi" [class.bi-fullscreen]="fullscreen() !== 'trafic'" [class.bi-fullscreen-exit]="fullscreen() === 'trafic'"></i>
        </button>
        @if (serieLoading()) {
          <app-skeleton type="chart" height="18rem" />
        } @else if (dailyChart(); as cfg) {
          <app-chart-host [config]="cfg" height="20rem" [enableZoom]="true" [allowFullscreen]="true" />
        } @else if (synthese()) {
          <p class="text-muted mb-0">Aucune série sur cette période.</p>
        }
      </app-section-card>
    </div>

    <app-section-card title="Répartition horaire" subtitle="Nombre d'opérations par heure, tous statuts">
      @if (serieLoading()) {
        <app-skeleton type="chart" height="14rem" />
      } @else if (hourChart(); as cfg) {
        <app-chart-host [config]="cfg" height="16rem" [allowFullscreen]="true" />
      } @else if (synthese()) {
        <p class="text-muted mb-0">Pas de répartition horaire.</p>
      }
    </app-section-card>

    @if (synthese(); as s) {
      <div [class.analyse-fs]="fullscreen() === 'alertes'">
        <app-section-card title="Comportements relevés" subtitle="Seuils calculés sur la période filtrée">
          <button actions type="button" class="btn btn-sm btn-outline-secondary" (click)="toggleFs('alertes')">
            <i class="bi" [class.bi-fullscreen]="fullscreen() !== 'alertes'" [class.bi-fullscreen-exit]="fullscreen() === 'alertes'"></i>
          </button>
          @if (!s.alertes.length) {
            <p class="text-muted mb-0">Aucun seuil franchi.</p>
          } @else {
            <div class="analyse-alertes">
              @for (a of s.alertes; track a.code) {
                <article class="analyse-alerte" [attr.data-sev]="a.severite">
                  <header>
                    <strong>{{ a.titre }}</strong>
                    <span class="badge" [ngClass]="sevClass(a.severite)">{{ a.severite }}</span>
                  </header>
                  <p>{{ a.detail }}</p>
                </article>
              }
            </div>
          }
        </app-section-card>
      </div>
    }

    <div [class.analyse-fs]="fullscreen() === 'wallets'">
      <app-section-card
        title="Wallets"
        subtitle="EMETTEUR du fichier source. Sur un retrait, c'est le wallet qui a initié le cash-out."
        [noPadding]="true"
      >
        <button actions type="button" class="btn btn-sm btn-outline-secondary" (click)="toggleFs('wallets')">
          <i class="bi" [class.bi-fullscreen]="fullscreen() !== 'wallets'" [class.bi-fullscreen-exit]="fullscreen() === 'wallets'"></i>
        </button>
        @if (walletsLoading() && !wallets().length) {
          <div class="p-3"><app-skeleton type="table" [rows]="6" [cols]="5" /></div>
        } @else if (wallets().length) {
          <div class="table-responsive">
            <table class="table table-sm mb-0 align-middle">
              <thead>
                <tr>
                  <th>Wallet</th>
                  <th>Sens</th>
                  <th>Produit</th>
                  <th class="text-end">Ops</th>
                  <th class="text-end">Succès</th>
                  <th class="text-end">USD succès</th>
                  <th class="text-end">USD échec</th>
                </tr>
              </thead>
              <tbody>
                @for (w of wallets(); track w.wallet + w.sens + w.produit) {
                  <tr>
                    <td class="font-monospace">{{ w.wallet }}</td>
                    <td>{{ w.sens || '—' }}</td>
                    <td>{{ w.produit || '—' }}</td>
                    <td class="text-end">{{ fmt(w.n) }}</td>
                    <td class="text-end">{{ fmt(w.n_ok) }}</td>
                    <td class="text-end">{{ money(w.usd_ok) }}</td>
                    <td class="text-end">{{ money(w.usd_fail) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (walletsMore()) {
            <div class="p-3">
              <button type="button" class="btn btn-outline-secondary btn-sm" [disabled]="walletsLoading()" (click)="plusWallets()">
                {{ walletsLoading() ? 'Chargement…' : 'Lot suivant' }}
              </button>
            </div>
          }
        } @else if (synthese()) {
          <p class="text-muted p-3 mb-0">Aucun wallet sur cette période.</p>
        }
      </app-section-card>
    </div>

    <div [class.analyse-fs]="fullscreen() === 'croisement'">
      <app-section-card
        title="Croisement réseau"
        subtitle="Les 8 wallets les plus actifs ici, recherchés sur les autres agences. Au-delà de 31 jours, le croisement porte sur les 31 derniers jours."
        [noPadding]="true"
      >
        <button actions type="button" class="btn btn-sm btn-outline-secondary" (click)="toggleFs('croisement')">
          <i class="bi" [class.bi-fullscreen]="fullscreen() !== 'croisement'" [class.bi-fullscreen-exit]="fullscreen() === 'croisement'"></i>
        </button>
        @if (croisementLoading()) {
          <div class="p-3"><app-skeleton type="table" [rows]="5" [cols]="4" /></div>
        } @else if (croisement(); as c) {
          @if (!c.disponible) {
            <p class="text-muted p-3 mb-0">{{ c.raison }}</p>
          } @else if (!c.items.length) {
            <p class="text-muted p-3 mb-0">Aucun wallet numérique à croiser.</p>
          } @else {
            @if (c.raison) {
              <p class="text-muted px-3 pt-3 mb-0">{{ c.raison }}</p>
            }
            <div class="table-responsive">
              <table class="table table-sm mb-0 align-middle">
                <thead>
                  <tr>
                    <th>Wallet</th>
                    <th class="text-end">USD ici</th>
                    <th class="text-end">Autres agences</th>
                    <th>Vu aussi</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of c.items; track row.wallet) {
                    <tr>
                      <td class="font-monospace">{{ row.wallet }}</td>
                      <td class="text-end">{{ money(row.usd_ok_ici) }}</td>
                      <td class="text-end">{{ row.autres_agences }}</td>
                      <td>{{ row.ailleurs || '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      </app-section-card>
    </div>

    <div [class.analyse-fs]="fullscreen() === 'journal'">
      <app-section-card
        title="Journal chronologique"
        subtitle="Du début à la fin de la période, par lots de 40 opérations"
        [noPadding]="true"
      >
        <button actions type="button" class="btn btn-sm btn-outline-secondary" (click)="toggleFs('journal')">
          <i class="bi" [class.bi-fullscreen]="fullscreen() !== 'journal'" [class.bi-fullscreen-exit]="fullscreen() === 'journal'"></i>
        </button>
        @if (fluxLoading() && !flux().length) {
          <div class="p-3"><app-skeleton type="table" [rows]="8" [cols]="6" /></div>
        } @else if (flux().length) {
          <div class="table-responsive">
            <table class="table table-sm mb-0 align-middle">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Sens</th>
                  <th>Produit</th>
                  <th>Statut</th>
                  <th class="text-end">Montant</th>
                  <th>Wallet</th>
                  <th>Bénéficiaire</th>
                  <th>Référence</th>
                </tr>
              </thead>
              <tbody>
                @for (row of flux(); track row.operation_id) {
                  <tr>
                    <td class="text-nowrap">{{ row.date_operation }}</td>
                    <td>{{ row.sens || '—' }}</td>
                    <td>{{ row.produit || '—' }}</td>
                    <td><app-status-badge [label]="row.statut" /></td>
                    <td class="text-end text-nowrap">{{ moneyNative(row.montant, row.devise) }}</td>
                    <td class="font-monospace">{{ row.wallet || '—' }}</td>
                    <td>{{ row.beneficiaire || '—' }}</td>
                    <td class="font-monospace">{{ row.reference || '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="p-3 d-flex align-items-center gap-2">
            <span class="text-muted small">{{ flux().length }} opération(s) affichée(s)</span>
            @if (fluxMore()) {
              <button type="button" class="btn btn-outline-secondary btn-sm" [disabled]="fluxLoading()" (click)="plusFlux()">
                {{ fluxLoading() ? 'Chargement…' : 'Lot suivant' }}
              </button>
            }
          </div>
        } @else if (synthese()) {
          <p class="text-muted p-3 mb-0">Aucune opération sur cette période.</p>
        }
      </app-section-card>
    </div>
  `,
  styles: `
    .analyse-filters {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .period-presets {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
    }
    .analyse-filter-row {
      display: grid;
      grid-template-columns: minmax(16rem, 2fr) repeat(3, minmax(0, 1fr));
      gap: 0.65rem 0.75rem;
      align-items: end;
    }
    @media (max-width: 991.98px) {
      .analyse-filter-row {
        grid-template-columns: 1fr 1fr;
      }
      .filter-field--wide {
        grid-column: span 2;
      }
    }
    .analyse-lot {
      margin: -0.5rem 0 1rem;
      font-size: 0.9rem;
    }
    .analyse-banner {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      align-items: center;
      padding: 0.85rem 1rem;
      border: 1px solid var(--card-border, #e5e7eb);
      border-radius: 0.75rem;
      background: var(--card-bg, #fff);
    }
    .analyse-banner[data-niveau='suspect'] {
      border-color: #f1aeb5;
      background: #fff5f5;
    }
    .analyse-banner[data-niveau='attention'] {
      border-color: #ffe08a;
      background: #fffbeb;
    }
    .analyse-lecture {
      margin-bottom: 0.75rem;
      line-height: 1.5;
    }
    .analyse-lecture:last-child {
      margin-bottom: 0;
    }
    .analyse-alertes {
      display: grid;
      gap: 0.75rem;
    }
    .analyse-alerte {
      border: 1px solid var(--card-border, #e5e7eb);
      border-radius: 0.65rem;
      padding: 0.75rem 0.9rem;
    }
    .analyse-alerte header {
      display: flex;
      justify-content: space-between;
      gap: 0.75rem;
      margin-bottom: 0.35rem;
    }
    .analyse-alerte p {
      margin: 0;
      color: var(--text-muted, #4b5563);
    }
    .analyse-alerte[data-sev='danger'] {
      border-color: #f1aeb5;
    }
    .analyse-alerte[data-sev='warning'] {
      border-color: #ffe08a;
    }
    .analyse-fs {
      position: fixed;
      inset: 0;
      z-index: 2000;
      background: var(--body-bg, #f6f7f9);
      padding: 1rem;
      overflow: auto;
    }
  `,
})
export class AnalysePageComponent implements OnInit {
  private readonly api = inject(AnalyseService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);

  readonly periodPresets = PERIOD_PRESETS;
  activePreset: PeriodPresetId | 'all' | null = '90d';
  draftFrom = '';
  draftTo = '';
  agenceId: number | null = null;

  readonly running = signal(false);
  readonly lotLabel = signal('');
  readonly synthese = signal<AnalyseSynthese | null>(null);
  readonly serieLoading = signal(false);
  readonly dailyChart = signal<ChartConfiguration | null>(null);
  readonly hourChart = signal<ChartConfiguration | null>(null);
  readonly wallets = signal<AnalyseWallet[]>([]);
  readonly walletsMore = signal(false);
  readonly walletsLoading = signal(false);
  readonly walletPage = signal(0);
  readonly croisement = signal<AnalyseCroisement | null>(null);
  readonly croisementLoading = signal(false);
  readonly flux = signal<AnalyseFluxRow[]>([]);
  readonly fluxMore = signal(false);
  readonly fluxLoading = signal(false);
  readonly fullscreen = signal<string | null>(null);
  readonly agenceLabel = signal('');

  private nextDate: string | null = null;
  private nextId: number | null = null;
  private runToken = 0;

  loadAgencies = (search: string, limit: number): Observable<SearchSelectOption[]> =>
    this.api.search(search, limit).pipe(
      map((rows) =>
        rows.map((a) => ({
          id: a.agence_id,
          label: `${this.flashId(a)} · ${a.nom}`,
          hint: a.categorie || a.code_agence,
        }))
      )
    );

  ngOnInit(): void {
    this.applyPreset('90d');
    const q = this.route.snapshot.queryParamMap.get('agence');
    if (q) {
      this.api.resolve(q).subscribe({
        next: (agence) => {
          this.agenceId = agence.agence_id;
          this.agenceLabel.set(`${this.flashId(agence)} · ${agence.nom}`);
          this.lancer();
        },
        error: () => this.toast.error('Agence introuvable'),
      });
    }
  }

  onAgence(id: number | null): void {
    this.agenceId = id;
    if (id == null) this.agenceLabel.set('');
  }

  applyPreset(id: PeriodPresetId): void {
    const range = periodPresetRange(id);
    this.activePreset = id;
    this.draftFrom = range.from;
    this.draftTo = range.to;
  }

  applyAll(): void {
    this.activePreset = 'all';
    this.draftFrom = '';
    this.draftTo = '';
  }

  lancer(): void {
    if (!this.agenceId) return;
    const token = ++this.runToken;
    const agenceId = this.agenceId;
    const periode = this.periode();
    this.running.set(true);
    this.synthese.set(null);
    this.dailyChart.set(null);
    this.hourChart.set(null);
    this.wallets.set([]);
    this.croisement.set(null);
    this.flux.set([]);
    this.lotLabel.set('Lot 1/5 · synthèse et lecture');
    this.api.synthese(agenceId, periode).subscribe({
      next: (data) => {
        if (token !== this.runToken) return;
        this.synthese.set(data);
        this.agenceLabel.set(`${this.flashId(data.agence)} · ${data.agence.nom}`);
        this.loadSerie(token, agenceId, periode);
      },
      error: (err) => {
        if (token !== this.runToken) return;
        this.running.set(false);
        this.lotLabel.set('');
        this.toast.error(err?.error?.message || 'Analyse impossible');
      },
    });
  }

  plusWallets(): void {
    if (!this.agenceId || this.walletsLoading()) return;
    const page = this.walletPage() + 1;
    this.walletsLoading.set(true);
    this.api.wallets(this.agenceId, this.periode(), page).subscribe({
      next: (res) => {
        this.wallets.update((rows) => [...rows, ...(res.items ?? [])]);
        this.walletsMore.set(res.more);
        this.walletPage.set(page);
        this.walletsLoading.set(false);
      },
      error: () => {
        this.walletsLoading.set(false);
        this.toast.error('Chargement des wallets impossible');
      },
    });
  }

  plusFlux(): void {
    if (!this.agenceId || this.fluxLoading() || !this.nextDate || !this.nextId) return;
    this.fluxLoading.set(true);
    this.api.flux(this.agenceId, this.periode(), this.nextDate, this.nextId).subscribe({
      next: (res) => {
        this.flux.update((rows) => [...rows, ...(res.items ?? [])]);
        this.fluxMore.set(res.more);
        this.nextDate = res.next_date;
        this.nextId = res.next_id;
        this.fluxLoading.set(false);
      },
      error: () => {
        this.fluxLoading.set(false);
        this.toast.error('Chargement du journal impossible');
      },
    });
  }

  toggleFs(section: string): void {
    this.fullscreen.set(this.fullscreen() === section ? null : section);
  }

  flashId(agence: AnalyseAgence): string {
    return agence.pos_id || agence.fp_agent || agence.code_agence || String(agence.agence_id);
  }

  fmt(n: number): string {
    return formatNumberFr(n ?? 0);
  }

  money(n: number): string {
    return formatValeurFr(Number(n ?? 0), 'USD');
  }

  moneyNative(n: number, devise: string): string {
    return formatValeurFr(Number(n ?? 0), devise || 'USD');
  }

  niveauLabel(niveau: string): string {
    if (niveau === 'suspect') return 'À contrôler';
    if (niveau === 'attention') return 'Attention';
    return 'Calme';
  }

  niveauClass(niveau: string): string {
    if (niveau === 'suspect') return 'text-bg-danger';
    if (niveau === 'attention') return 'text-bg-warning';
    return 'text-bg-success';
  }

  sevClass(severite: string): string {
    if (severite === 'danger') return 'text-bg-danger';
    if (severite === 'warning') return 'text-bg-warning';
    return 'text-bg-secondary';
  }

  private loadSerie(token: number, agenceId: number, periode: AnalysePeriode): void {
    this.lotLabel.set('Lot 2/5 · trafic');
    this.serieLoading.set(true);
    this.api.serie(agenceId, periode).subscribe({
      next: (serie) => {
        if (token !== this.runToken) return;
        this.serieLoading.set(false);
        this.dailyChart.set(this.buildDaily(serie));
        this.hourChart.set(this.buildHours(serie));
        this.loadWallets(token, agenceId, periode);
      },
      error: () => {
        if (token !== this.runToken) return;
        this.serieLoading.set(false);
        this.loadWallets(token, agenceId, periode);
      },
    });
  }

  private loadWallets(token: number, agenceId: number, periode: AnalysePeriode): void {
    this.lotLabel.set('Lot 3/5 · wallets');
    this.walletsLoading.set(true);
    this.walletPage.set(0);
    this.api.wallets(agenceId, periode, 0).subscribe({
      next: (res) => {
        if (token !== this.runToken) return;
        this.wallets.set(res.items ?? []);
        this.walletsMore.set(res.more);
        this.walletsLoading.set(false);
        this.loadCroisement(token, agenceId, periode);
      },
      error: () => {
        if (token !== this.runToken) return;
        this.walletsLoading.set(false);
        this.loadCroisement(token, agenceId, periode);
      },
    });
  }

  private loadCroisement(token: number, agenceId: number, periode: AnalysePeriode): void {
    this.lotLabel.set('Lot 4/5 · croisement réseau');
    this.croisementLoading.set(true);
    this.api.croisement(agenceId, periode).subscribe({
      next: (res) => {
        if (token !== this.runToken) return;
        this.croisement.set(res);
        this.croisementLoading.set(false);
        this.loadFlux(token, agenceId, periode);
      },
      error: () => {
        if (token !== this.runToken) return;
        this.croisementLoading.set(false);
        this.croisement.set({
          disponible: false,
          raison: 'Croisement indisponible pour le moment.',
          items: [],
        });
        this.loadFlux(token, agenceId, periode);
      },
    });
  }

  private loadFlux(token: number, agenceId: number, periode: AnalysePeriode): void {
    this.lotLabel.set('Lot 5/5 · journal');
    this.fluxLoading.set(true);
    this.api.flux(agenceId, periode).subscribe({
      next: (res) => {
        if (token !== this.runToken) return;
        this.flux.set(res.items ?? []);
        this.fluxMore.set(res.more);
        this.nextDate = res.next_date;
        this.nextId = res.next_id;
        this.fluxLoading.set(false);
        this.running.set(false);
        this.lotLabel.set('');
      },
      error: () => {
        if (token !== this.runToken) return;
        this.fluxLoading.set(false);
        this.running.set(false);
        this.lotLabel.set('');
        this.toast.error('Journal impossible à charger');
      },
    });
  }

  private periode(): AnalysePeriode {
    return {
      from: this.draftFrom || undefined,
      to: this.draftTo || undefined,
    };
  }

  private buildDaily(serie: AnalyseSerie): ChartConfiguration | null {
    const jours = serie.jours ?? [];
    if (!jours.length) return null;
    return {
      type: 'line',
      data: {
        labels: jours.map((j) => j.jour),
        datasets: [
          {
            label: 'Succès USD',
            data: jours.map((j) => Number(j.usd_ok ?? 0)),
            borderColor: '#111111',
            backgroundColor: 'rgba(255, 213, 0, 0.35)',
            fill: true,
            tension: 0.25,
            yAxisID: 'y',
          },
          {
            label: 'Échecs',
            data: jours.map((j) => j.n_fail),
            borderColor: '#dc3545',
            backgroundColor: 'transparent',
            tension: 0.2,
            yAxisID: 'y1',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          y: { position: 'left', title: { display: true, text: 'USD' } },
          y1: { position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'Échecs' } },
        },
      },
    };
  }

  private buildHours(serie: AnalyseSerie): ChartConfiguration | null {
    const byHour = new Map((serie.heures ?? []).map((h) => [h.heure, h]));
    const labels = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, '0')} h`);
    const data = labels.map((_, i) => byHour.get(i)?.n ?? 0);
    if (!data.some((n) => n > 0)) return null;
    return {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Opérations',
            data,
            backgroundColor: '#ffd500',
            borderColor: '#111111',
            borderWidth: 1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
      },
    };
  }
}
