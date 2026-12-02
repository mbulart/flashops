import {
  Component,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  inject,
  signal,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { PilotageAgenceRank, PilotageCriteria } from '../../../core/models/pilotage.models';
import { PilotageService } from '../../../core/services/pilotage.service';
import { SkeletonComponent } from '../../../shared/components/skeleton/skeleton.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { formatNumberFr, formatValeurFr } from '../../../shared/utils/format.utils';

export type PilotageScopeKind = 'province' | 'region' | 'zone' | 'couloir';

export interface PilotageScopeAgenciesTarget {
  kind: PilotageScopeKind;
  code: string;
  label: string;
  criteria: PilotageCriteria;
}

@Component({
  selector: 'app-pilotage-scope-agencies-modal',
  standalone: true,
  imports: [SkeletonComponent, EmptyStateComponent],
  template: `
    <div class="scope-modal" (click)="closed.emit()">
      <section
        class="scope-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scope-agencies-title"
        (click)="$event.stopPropagation()"
      >
        <header class="scope-sheet__head">
          <div class="scope-sheet__identity">
            <p class="scope-sheet__kicker">{{ kindLabel() }}</p>
            <h2 id="scope-agencies-title">{{ target.label }}</h2>
            <p class="scope-sheet__meta">
              {{ formatJour(target.criteria.from) }} – {{ formatJour(target.criteria.to) }}
              <span class="scope-sheet__dot" aria-hidden="true"></span>
              {{ target.criteria.devise }}
              <span class="scope-sheet__dot" aria-hidden="true"></span>
              {{ total() }} agence(s)
            </p>
          </div>
          <div class="scope-sheet__actions">
            <button
              type="button"
              class="btn btn-sm btn-outline-secondary"
              [disabled]="exporting || loading() || !rows().length"
              (click)="exportRequested.emit()"
            >
              <i class="bi bi-download" aria-hidden="true"></i>
              Exporter
            </button>
            <button type="button" class="scope-sheet__close" (click)="closed.emit()" aria-label="Fermer">
              <i class="bi bi-x-lg"></i>
            </button>
          </div>
        </header>

        <div class="scope-sheet__body">
          @if (loading()) {
            <app-skeleton type="table" [rows]="8" [cols]="4" />
          } @else if (error()) {
            <app-empty-state title="Chargement impossible" message="Réessayez dans un instant." />
          } @else if (!rows().length) {
            <app-empty-state
              title="Aucune agence"
              message="Pas de volume agence sur cet élément pour le périmètre courant."
            />
          } @else {
            <div class="table-responsive">
              <table class="table table-sm align-middle mb-0 scope-agencies-table">
                <thead>
                  <tr>
                    <th style="width: 3rem">#</th>
                    <th>Agence</th>
                    <th class="text-end">Volume</th>
                    <th class="text-end">Montant</th>
                    @if (showCommission) {
                      <th class="text-end">Commission</th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (item of pageRows(); track item.row.agenceId) {
                    <tr
                      class="scope-agency-row"
                      tabindex="0"
                      (click)="agencyOpen.emit(item.row)"
                      (keydown.enter)="agencyOpen.emit(item.row)"
                    >
                      <td>
                        <span class="scope-rank-badge">{{ item.rank + 1 }}</span>
                      </td>
                      <td>
                        <span class="d-block fw-semibold">{{ item.row.nom || item.row.codeAgence }}</span>
                        @if (codeLine(item.row); as line) {
                          <small class="text-muted font-monospace">{{ line }}</small>
                        }
                      </td>
                      <td class="text-end text-nowrap">{{ formatVolume(item.row.volume) }}</td>
                      <td
                        class="text-end text-nowrap"
                        [title]="formatValeurFr(item.row.montant, target.criteria.devise)"
                      >
                        {{ formatMontant(item.row.montant, target.criteria.devise) }}
                      </td>
                      @if (showCommission) {
                        <td
                          class="text-end text-nowrap"
                          [title]="formatValeurFr(item.row.commission, target.criteria.devise)"
                        >
                          {{ formatMontant(item.row.commission, target.criteria.devise) }}
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <div class="scope-pager">
              <button
                type="button"
                class="btn btn-sm btn-outline-secondary"
                [disabled]="page() <= 1"
                (click)="setPage(page() - 1)"
              >
                Précédent
              </button>
              <span>{{ rangeLabel() }}</span>
              <button
                type="button"
                class="btn btn-sm btn-outline-secondary"
                [disabled]="page() >= pageCount()"
                (click)="setPage(page() + 1)"
              >
                Suivant
              </button>
            </div>
          }
        </div>
      </section>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }

    .scope-modal {
      position: fixed;
      inset: 0;
      z-index: 9990;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      background: rgba(17, 17, 17, 0.46);
    }

    .scope-sheet {
      display: flex;
      flex-direction: column;
      width: min(52rem, 100%);
      max-height: calc(100vh - 2rem);
      max-height: calc(100dvh - 2rem);
      overflow: hidden;
      border-radius: 1rem;
      background: var(--card-bg, #fff);
      border: 1px solid var(--card-border, #e5e7eb);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.22);
    }

    .scope-sheet__head {
      display: flex;
      align-items: flex-start;
      gap: 1rem;
      padding: 1rem 1.1rem 0.85rem;
      border-bottom: 1px solid var(--card-border, #e5e7eb);
    }

    .scope-sheet__identity {
      min-width: 0;
      flex: 1;
    }

    .scope-sheet__kicker {
      margin: 0;
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--text-muted, #6b7280);
    }

    .scope-sheet__identity h2 {
      margin: 0.15rem 0 0;
      font-size: 1.15rem;
      font-weight: 650;
      letter-spacing: -0.02em;
      line-height: 1.25;
    }

    .scope-sheet__meta {
      margin: 0.25rem 0 0;
      color: var(--text-muted, #6b7280);
      font-size: 0.8125rem;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.4rem;
    }

    .scope-sheet__dot {
      width: 3px;
      height: 3px;
      border-radius: 50%;
      background: currentColor;
      opacity: 0.55;
    }

    .scope-sheet__actions {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex: 0 0 auto;
    }

    .scope-sheet__close {
      width: 2rem;
      height: 2rem;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: inherit;
      display: grid;
      place-items: center;
    }

    .scope-sheet__close:hover {
      background: color-mix(in srgb, currentColor 8%, transparent);
    }

    .scope-sheet__body {
      padding: 0.75rem 1.1rem 1rem;
      overflow: auto;
    }

    .scope-agency-row {
      cursor: pointer;
    }

    .scope-agency-row:hover {
      background: color-mix(in srgb, var(--bs-primary, #0d6efd) 6%, transparent);
    }

    .scope-rank-badge {
      display: inline-grid;
      place-items: center;
      min-width: 1.5rem;
      height: 1.5rem;
      padding: 0 0.35rem;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
      background: #f3f4f6;
      color: #374151;
    }

    .scope-pager {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      margin-top: 0.75rem;
      font-size: 0.8125rem;
      color: var(--text-muted, #6b7280);
    }
  `,
})
export class PilotageScopeAgenciesModalComponent implements OnChanges, OnDestroy {
  private readonly pilotage = inject(PilotageService);
  private sub: Subscription | null = null;

  @Input({ required: true }) target!: PilotageScopeAgenciesTarget;
  @Input() ordre: 'top' | 'pire' = 'top';
  @Input() tri: 'montant' | 'volume' = 'montant';
  @Input() showCommission = false;
  @Input() exporting = false;
  @Input() pageSize = 10;

  @Output() readonly closed = new EventEmitter<void>();
  @Output() readonly agencyOpen = new EventEmitter<PilotageAgenceRank>();
  @Output() readonly exportRequested = new EventEmitter<void>();

  readonly loading = signal(true);
  readonly error = signal(false);
  readonly rows = signal<PilotageAgenceRank[]>([]);
  readonly total = signal(0);
  readonly page = signal(1);

  readonly formatValeurFr = formatValeurFr;

  formatVolume(n: number): string {
    return formatNumberFr(n, { maximumFractionDigits: 0 });
  }

  formatMontant(amount: number, devise: string): string {
    const cur = (devise || 'USD').trim().toUpperCase();
    const abs = Math.abs(amount);
    if (abs >= 1_000_000) {
      return `${formatNumberFr(amount, { notation: 'compact', maximumFractionDigits: 2 })}\u00A0${cur}`;
    }
    if (abs >= 100_000) {
      return `${formatNumberFr(amount, { maximumFractionDigits: 0 })}\u00A0${cur}`;
    }
    return formatValeurFr(amount, cur);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['target'] || changes['ordre'] || changes['tri'] || changes['pageSize']) {
      this.page.set(1);
      this.reload();
    }
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
  }

  kindLabel(): string {
    switch (this.target.kind) {
      case 'province':
        return 'Top agences · Province';
      case 'region':
        return 'Top agences · Région';
      case 'zone':
        return 'Top agences · Zone';
      case 'couloir':
        return 'Top agences · Corridor';
    }
  }

  pageCount(): number {
    return Math.max(1, Math.ceil(this.total() / this.pageSize));
  }

  pageRows(): { row: PilotageAgenceRank; rank: number }[] {
    const size = this.pageSize;
    const start = (this.page() - 1) * size;
    return this.rows().map((row, index) => ({ row, rank: start + index }));
  }

  rangeLabel(): string {
    const total = this.total();
    if (!total) return '0';
    const size = this.pageSize;
    const start = (this.page() - 1) * size + 1;
    const end = Math.min(this.page() * size, total);
    return `${start}–${end} / ${total}`;
  }

  setPage(next: number): void {
    const page = Math.min(Math.max(1, next), this.pageCount());
    if (page === this.page()) return;
    this.page.set(page);
    this.reload();
  }

  codeLine(row: PilotageAgenceRank): string {
    const code = (row.codeAgence || '').trim();
    const pos = (row.posId || '').trim();
    const title = (row.nom || code).trim();
    const parts: string[] = [];
    if (code && code !== title) parts.push(code);
    if (pos) parts.push(pos);
    return parts.join(' · ');
  }

  formatJour(iso: string): string {
    if (!iso) return '—';
    const [y, m, d] = iso.split('-');
    if (!y || !m || !d) return iso;
    return `${d}/${m}/${y}`;
  }

  private reload(): void {
    this.sub?.unsubscribe();
    this.loading.set(true);
    this.error.set(false);
    this.sub = this.pilotage
      .loadClassementAgences(this.target.criteria, this.ordre, this.page(), this.pageSize, this.tri)
      .subscribe({
        next: (data) => {
          this.rows.set(data.items ?? []);
          this.total.set(data.total ?? 0);
          this.loading.set(false);
        },
        error: () => {
          this.rows.set([]);
          this.total.set(0);
          this.error.set(true);
          this.loading.set(false);
        },
      });
  }
}
