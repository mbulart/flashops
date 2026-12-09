import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import {
  BonusSagAgenceRow,
  BonusSagGroupRow,
  BonusSagResult,
} from '../../core/models/bonus-sag.models';
import { PilotageDomaine, PilotageProduit } from '../../core/models/pilotage.models';
import { BonusSagService } from '../../core/services/bonus-sag.service';
import { PilotageService } from '../../core/services/pilotage.service';
import { ToastService } from '../../core/services/toast.service';
import { FilterPanelComponent } from '../../shared/components/filter-panel/filter-panel.component';
import {
  MultiSelectComponent,
  MultiSelectOption,
} from '../../shared/components/multi-select/multi-select.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SectionCardComponent } from '../../shared/components/section-card/section-card.component';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import {
  PERIOD_PRESETS,
  PeriodPresetId,
  formatNumberFr,
  formatValeurFr,
  periodPresetRange,
} from '../../shared/utils/format.utils';
import {
  PilotageProduitVue,
  buildPilotageProduitChoices,
  resolvePilotageProduitIds,
} from '../pilotage/pilotage-filtres.config';
import { downloadBonusSagExcel } from './bonus-sag.export';

const DOMAINES: PilotageDomaine[] = ['transfert', 'monnaie', 'service'];

@Component({
  selector: 'app-bonus-sag-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    PageHeaderComponent,
    FilterPanelComponent,
    SectionCardComponent,
    SkeletonComponent,
    MultiSelectComponent,
  ],
  template: `
    <app-page-header
      title="Bonus SAG"
      subtitle="Calcul automatique du bonus par groupe SAG (0,15 % valeur · +10 % com. FMI)"
    >
      <div actions class="d-flex gap-2 flex-wrap">
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          [disabled]="!result() || exporting()"
          (click)="exportExcel()"
        >
          <i class="bi bi-file-earmark-excel me-1"></i>
          {{ exporting() ? 'Export…' : 'Exporter Excel' }}
        </button>
      </div>
    </app-page-header>

    <app-filter-panel title="Filtres" [expanded]="true">
      <div class="bonus-filters">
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
        </div>
        <div class="bonus-filter-row">
          <div class="filter-field">
            <label class="form-label" for="bonus-month">Mois</label>
            <input
              id="bonus-month"
              type="month"
              class="form-control"
              [(ngModel)]="draftMonth"
              (ngModelChange)="onMonthChange()"
            />
          </div>
          <div class="filter-field">
            <label class="form-label" for="bonus-from">Du</label>
            <input
              id="bonus-from"
              type="date"
              class="form-control"
              [(ngModel)]="draftFrom"
              (ngModelChange)="activePreset = null; draftMonth = monthFromDate(draftFrom)"
            />
          </div>
          <div class="filter-field">
            <label class="form-label" for="bonus-to">Au</label>
            <input
              id="bonus-to"
              type="date"
              class="form-control"
              [(ngModel)]="draftTo"
              (ngModelChange)="activePreset = null"
            />
          </div>
          <div class="filter-field filter-field--wide">
            <label class="form-label">Produits</label>
            @if (produitsLoading()) {
              <app-skeleton type="table" [rows]="1" [cols]="1" />
            } @else {
              <app-multi-select
                [options]="productOptions()"
                [selectedIds]="draftProduitIds"
                (selectedIdsChange)="draftProduitIds = $event"
                placeholder="Tous les produits"
              />
            }
          </div>
          <div class="filter-field filter-field--actions">
            <label class="form-label">&nbsp;</label>
            <button type="button" class="btn btn-primary" [disabled]="loading()" (click)="calculer()">
              {{ loading() ? 'Calcul…' : 'Calculer' }}
            </button>
          </div>
        </div>
      </div>
    </app-filter-panel>

    @if (result(); as res) {
      <div class="bonus-kpis mb-3">
        <div class="bonus-kpi">
          <div class="bonus-kpi__label">Bonus total</div>
          <div class="bonus-kpi__value">{{ money(res.totals.bonus_total) }}</div>
        </div>
        <div class="bonus-kpi">
          <div class="bonus-kpi__label">Groupes</div>
          <div class="bonus-kpi__value">{{ res.totals.nb_groupes }}</div>
        </div>
        <div class="bonus-kpi">
          <div class="bonus-kpi__label">Montant transactions</div>
          <div class="bonus-kpi__value">{{ money(res.totals.montant_total) }}</div>
        </div>
        <div class="bonus-kpi">
          <div class="bonus-kpi__label">Hors rattachement</div>
          <div class="bonus-kpi__value">
            {{ formatNb(res.ecarts.ops_hors_groupe) }} ops
            <span class="bonus-kpi__sub">{{ money(res.ecarts.montant_hors_groupe) }}</span>
          </div>
        </div>
      </div>
    }

    <app-section-card title="Bonus par groupe SAG" [subtitle]="tableSubtitle()">
      @if (loading()) {
        <app-skeleton type="table" [rows]="8" [cols]="8" />
      } @else if (!result()) {
        <p class="text-muted mb-0">Choisissez une période puis cliquez sur Calculer.</p>
      } @else if (!result()!.groupes.length) {
        <p class="text-muted mb-0">Aucun groupe SAG avec activité sur la période.</p>
      } @else {
        <div class="table-responsive">
          <table class="table table-sm table-hover align-middle bonus-table">
            <thead>
              <tr>
                <th>Groupe SAG</th>
                <th>Règle</th>
                <th class="text-end">Envoi nb</th>
                <th class="text-end">Envoi montant</th>
                <th class="text-end">Retrait nb</th>
                <th class="text-end">Retrait montant</th>
                <th class="text-end">Bonus 0,15%</th>
                <th class="text-end">Bonus 10% com</th>
                <th class="text-end">Total</th>
              </tr>
            </thead>
            <tbody>
              @for (g of result()!.groupes; track g.groupe_sag_id) {
                <tr
                  class="bonus-row"
                  [class.is-selected]="selectedGroupeId() === g.groupe_sag_id"
                  (click)="selectGroupe(g)"
                >
                  <td>
                    <div class="fw-semibold">{{ g.libelle || g.code }}</div>
                    @if (g.code && g.libelle && g.code !== g.libelle) {
                      <div class="text-muted small">{{ g.code }}</div>
                    }
                  </td>
                  <td>
                    <span class="badge" [class.text-bg-warning]="g.regle_fmi" [class.text-bg-secondary]="!g.regle_fmi">
                      {{ g.regle_fmi ? 'FMI' : 'Standard' }}
                    </span>
                  </td>
                  <td class="text-end">{{ formatNb(g.envoi_nb) }}</td>
                  <td class="text-end">{{ money(g.envoi_montant) }}</td>
                  <td class="text-end">{{ formatNb(g.retrait_nb) }}</td>
                  <td class="text-end">{{ money(g.retrait_montant) }}</td>
                  <td class="text-end">{{ money(g.bonus_valeur) }}</td>
                  <td class="text-end">{{ money(g.bonus_commission) }}</td>
                  <td class="text-end fw-semibold">{{ money(g.bonus_total) }}</td>
                </tr>
              }
            </tbody>
            <tfoot>
              <tr>
                <th colspan="2">Total</th>
                <th class="text-end">{{ formatNb(result()!.totals.envoi_nb) }}</th>
                <th class="text-end">{{ money(result()!.totals.envoi_montant) }}</th>
                <th class="text-end">{{ formatNb(result()!.totals.retrait_nb) }}</th>
                <th class="text-end">{{ money(result()!.totals.retrait_montant) }}</th>
                <th class="text-end">{{ money(result()!.totals.bonus_valeur) }}</th>
                <th class="text-end">{{ money(result()!.totals.bonus_commission) }}</th>
                <th class="text-end">{{ money(result()!.totals.bonus_total) }}</th>
              </tr>
            </tfoot>
          </table>
        </div>
      }
    </app-section-card>

    @if (selectedGroupeId(); as gid) {
      <app-section-card class="mt-3" [title]="'Détail agences — ' + selectedGroupeLabel()" subtitle="Cliquez une ligne groupe pour filtrer">
        <div class="table-responsive">
          <table class="table table-sm align-middle bonus-table">
            <thead>
              <tr>
                <th>Agence</th>
                <th>POS / FP</th>
                <th class="text-end">Envoi</th>
                <th class="text-end">Retrait</th>
                <th class="text-end">Montant</th>
                <th class="text-end">Bonus</th>
              </tr>
            </thead>
            <tbody>
              @for (a of agencesOfSelected(); track a.agence_id) {
                <tr>
                  <td>
                    <div class="fw-semibold">{{ a.nom || a.code_agence }}</div>
                    <div class="text-muted small">{{ a.code_agence }}</div>
                  </td>
                  <td class="small">{{ a.pos_id || '—' }} / {{ a.fp_agent || '—' }}</td>
                  <td class="text-end">{{ formatNb(a.envoi_nb) }} · {{ money(a.envoi_montant) }}</td>
                  <td class="text-end">{{ formatNb(a.retrait_nb) }} · {{ money(a.retrait_montant) }}</td>
                  <td class="text-end">{{ money(a.montant_total) }}</td>
                  <td class="text-end fw-semibold">{{ money(a.bonus_total) }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="6" class="text-muted">Aucune agence pour ce groupe.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </app-section-card>
    }
  `,
  styles: `
    .bonus-filters {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .period-presets {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
    }
    .bonus-filter-row {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 0.65rem 0.75rem;
      align-items: end;
    }
    .filter-field--wide {
      grid-column: span 2;
    }
    @media (max-width: 991.98px) {
      .bonus-filter-row {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .filter-field--wide {
        grid-column: span 2;
      }
    }
    .bonus-kpis {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 0.75rem;
    }
    @media (max-width: 767.98px) {
      .bonus-kpis {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    .bonus-kpi {
      background: var(--bs-body-bg, #fff);
      border: 1px solid rgba(0, 0, 0, 0.08);
      border-radius: 0.5rem;
      padding: 0.85rem 1rem;
    }
    .bonus-kpi__label {
      font-size: 0.78rem;
      color: #6b7280;
      margin-bottom: 0.2rem;
    }
    .bonus-kpi__value {
      font-size: 1.1rem;
      font-weight: 650;
    }
    .bonus-kpi__sub {
      display: block;
      font-size: 0.8rem;
      font-weight: 500;
      color: #6b7280;
    }
    .bonus-table {
      font-size: 0.875rem;
    }
    .bonus-row {
      cursor: pointer;
    }
    .bonus-row.is-selected {
      background: rgba(255, 213, 0, 0.18);
    }
  `,
})
export class BonusSagPageComponent implements OnInit {
  private readonly api = inject(BonusSagService);
  private readonly pilotage = inject(PilotageService);
  private readonly toast = inject(ToastService);

  readonly periodPresets = PERIOD_PRESETS.filter((p) =>
    ['7d', '30d', 'month', 'prev_month'].includes(p.id)
  );

  draftFrom = '';
  draftTo = '';
  draftMonth = '';
  draftProduitIds: number[] = [];
  activePreset: PeriodPresetId | null = null;

  readonly produitsLoading = signal(false);
  readonly loading = signal(false);
  readonly exporting = signal(false);
  readonly produits = signal<PilotageProduitVue[]>([]);
  readonly result = signal<BonusSagResult | null>(null);
  readonly selectedGroupeId = signal<number | null>(null);

  readonly productChoices = computed(() => buildPilotageProduitChoices(this.produits(), ''));

  readonly productOptions = computed((): MultiSelectOption[] =>
    this.productChoices().map((c) => ({ id: c.id, label: c.label }))
  );

  readonly agencesOfSelected = computed((): BonusSagAgenceRow[] => {
    const id = this.selectedGroupeId();
    const res = this.result();
    if (id == null || !res) return [];
    return res.agences.filter((a) => a.groupe_sag_id === id);
  });

  ngOnInit(): void {
    this.applyPreset('prev_month');
    this.reloadProduits();
  }

  tableSubtitle(): string {
    const res = this.result();
    if (!res) return 'Filtrez puis calculez';
    return `${res.parametres.from} → ${res.parametres.to} · statut ${res.parametres.statut}`;
  }

  selectedGroupeLabel(): string {
    const id = this.selectedGroupeId();
    const g = this.result()?.groupes.find((x) => x.groupe_sag_id === id);
    return g?.libelle || g?.code || String(id ?? '');
  }

  applyPreset(id: PeriodPresetId): void {
    const range = periodPresetRange(id);
    this.draftFrom = range.from;
    this.draftTo = range.to;
    this.draftMonth = this.monthFromDate(range.from);
    this.activePreset = id;
  }

  onMonthChange(): void {
    if (!/^\d{4}-\d{2}$/.test(this.draftMonth)) return;
    const [y, m] = this.draftMonth.split('-').map(Number);
    const from = new Date(y, m - 1, 1);
    const to = new Date(y, m, 0);
    this.draftFrom = this.iso(from);
    this.draftTo = this.iso(to);
    this.activePreset = null;
  }

  monthFromDate(iso: string): string {
    return iso && iso.length >= 7 ? iso.slice(0, 7) : '';
  }

  selectGroupe(g: BonusSagGroupRow): void {
    this.selectedGroupeId.update((cur) => (cur === g.groupe_sag_id ? null : g.groupe_sag_id));
  }

  money(n: number | null | undefined): string {
    return formatValeurFr(Number(n) || 0);
  }

  formatNb(n: number | null | undefined): string {
    return formatNumberFr(Number(n) || 0, { maximumFractionDigits: 0 });
  }

  calculer(): void {
    if (!this.draftFrom || !this.draftTo) {
      this.toast.error('Indiquez une période');
      return;
    }
    const produitIds = this.draftProduitIds.length
      ? resolvePilotageProduitIds(this.productChoices(), this.draftProduitIds, '', '')
      : [];
    this.loading.set(true);
    this.selectedGroupeId.set(null);
    this.api.calcul({ from: this.draftFrom, to: this.draftTo, produit_ids: produitIds }).subscribe({
      next: (data) => {
        this.result.set(data);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.toast.error(err?.error?.message || 'Calcul bonus impossible');
      },
    });
  }

  async exportExcel(): Promise<void> {
    const res = this.result();
    if (!res) return;
    this.exporting.set(true);
    try {
      const labels = this.productChoices()
        .filter((c) => !this.draftProduitIds.length || this.draftProduitIds.includes(c.id))
        .map((c) => c.label);
      await downloadBonusSagExcel({
        filename: `bonus-sag_${res.parametres.from}_${res.parametres.to}.xlsx`,
        result: res,
        produitLabels: labels,
      });
    } catch {
      this.toast.error('Export Excel impossible');
    } finally {
      this.exporting.set(false);
    }
  }

  private reloadProduits(): void {
    this.produitsLoading.set(true);
    forkJoin(
      DOMAINES.map((d) =>
        this.pilotage.loadFiltres(d).pipe(
          map((f) =>
            (f.produits ?? []).map(
              (p: PilotageProduit): PilotageProduitVue => ({
                produitId: p.produitId,
                module: p.module,
                produit: p.produit,
                ecran: p.ecran,
                partenaire: p.partenaire,
                domaine: d,
              })
            )
          ),
          catchError(() => of([] as PilotageProduitVue[]))
        )
      )
    ).subscribe({
      next: (lists) => {
        this.produits.set(lists.flat());
        this.produitsLoading.set(false);
      },
      error: () => {
        this.produits.set([]);
        this.produitsLoading.set(false);
      },
    });
  }

  private iso(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
}
