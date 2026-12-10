import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SkeletonComponent } from '../skeleton/skeleton.component';

@Component({
  selector: 'app-kpi-card',
  standalone: true,
  imports: [CommonModule, SkeletonComponent],
  template: `
    <div
      class="kpi-card"
      [class.kpi-card--collapsible]="collapsible"
      [class.kpi-card--collapsed]="collapsible && collapsed"
      [attr.role]="collapsible ? 'button' : null"
      [attr.tabindex]="collapsible ? 0 : null"
      [attr.aria-expanded]="collapsible ? !collapsed : null"
      [attr.title]="collapsible ? (collapsed ? 'Afficher la commission' : 'Masquer la commission') : null"
      (click)="onCardClick($event)"
      (keydown.enter)="onCardKey($event)"
      (keydown.space)="onCardKey($event)"
    >
      <div class="kpi-card-icon" [ngClass]="'text-' + variant">
        <i [class]="collapsed && collapsible ? 'bi bi-eye-slash' : icon"></i>
      </div>
      <div class="kpi-card-content">
        <span class="kpi-card-label">
          {{ label }}
          @if (collapsible) {
            <i class="bi kpi-card-chevron" [class.bi-chevron-up]="!collapsed" [class.bi-chevron-down]="collapsed" aria-hidden="true"></i>
          }
        </span>
        @if (collapsible && collapsed) {
          <span class="kpi-card-value kpi-card-value--masked">Masqué</span>
          <span class="kpi-card-hint">Cliquer pour afficher</span>
        } @else if (loading) {
          <app-skeleton type="text" width="72%" height="1.35rem" />
        } @else if (growthDetail) {
          <span class="kpi-card-value" [attr.title]="valueTitle || null">{{ value }}</span>
          @if (statut === 'insuffisant') {
            <span class="kpi-card-delta kpi-card-delta--flat">Données insuffisantes</span>
          } @else if (statut === 'nouveau') {
            <span class="kpi-card-delta kpi-card-delta--flat">Nouveau</span>
          } @else if (delta != null) {
            <span
              class="kpi-card-delta"
              [class.kpi-card-delta--up]="delta > 0"
              [class.kpi-card-delta--down]="delta < 0"
              [class.kpi-card-delta--flat]="delta === 0"
            >
              <i
                class="bi"
                [class.bi-arrow-up-short]="delta > 0"
                [class.bi-arrow-down-short]="delta < 0"
                [class.bi-dash]="delta === 0"
              ></i>
              {{ delta > 0 ? '+' : '' }}{{ delta | number: '1.1-1' }}%
            </span>
          }
          @if (amountsLine || hint) {
            <span class="kpi-card-meta" [attr.title]="metaTitle || metaLine">
              @if (amountsLine) {
                <span class="kpi-card-meta-line">{{ amountsLine }}</span>
              }
              @if (hint) {
                <span class="kpi-card-meta-line">{{ hint }}</span>
              }
            </span>
          }
        } @else if (growthMetric) {
          @if (delta != null) {
            <span
              class="kpi-card-value kpi-card-value--growth"
              [class.kpi-card-delta--up]="delta > 0"
              [class.kpi-card-delta--down]="delta < 0"
              [class.kpi-card-delta--flat]="delta === 0"
            >
              <i
                class="bi"
                [class.bi-arrow-up-short]="delta > 0"
                [class.bi-arrow-down-short]="delta < 0"
                [class.bi-dash]="delta === 0"
              ></i>
              {{ delta > 0 ? '+' : '' }}{{ delta | number: '1.1-1' }}%
            </span>
          } @else {
            <span class="kpi-card-value">—</span>
          }
          @if (hint) {
            <span class="kpi-card-hint">{{ hint }}</span>
          }
        } @else {
          <span class="kpi-card-value" [attr.title]="valueTitle || null">{{ value }}</span>
          @if (!loading && delta != null) {
            <span
              class="kpi-card-delta"
              [class.kpi-card-delta--up]="delta > 0"
              [class.kpi-card-delta--down]="delta < 0"
              [class.kpi-card-delta--flat]="delta === 0"
            >
              <i
                class="bi"
                [class.bi-arrow-up-short]="delta > 0"
                [class.bi-arrow-down-short]="delta < 0"
                [class.bi-dash]="delta === 0"
              ></i>
              {{ delta > 0 ? '+' : '' }}{{ delta | number: '1.1-1' }}%
              @if (deltaHint) {
                <span class="kpi-card-delta-hint">{{ deltaHint }}</span>
              }
            </span>
          } @else if (hint) {
            <span class="kpi-card-hint">{{ hint }}</span>
          }
        }
      </div>
    </div>
  `,
  styles: `
    .kpi-card--collapsible {
      cursor: pointer;
      user-select: none;
    }
    .kpi-card--collapsible:focus-visible {
      outline: 2px solid #ffd500;
      outline-offset: 2px;
    }
    .kpi-card-chevron {
      margin-left: 0.35rem;
      font-size: 0.75em;
      opacity: 0.7;
    }
    .kpi-card--collapsed {
      opacity: 0.92;
    }
    .kpi-card-value--masked {
      letter-spacing: 0.04em;
      color: #6b7280;
      font-style: italic;
    }
  `,
})
export class KpiCardComponent {
  @Input({ required: true }) label!: string;
  @Input() value: string | number = '—';
  /** Infobulle (valeur complète si affichage compact). */
  @Input() valueTitle = '';
  /** MoM / YoY : le pourcentage devient la valeur principale colorée. */
  @Input() growthMetric = false;
  /** MoM / YoY : montant courant, badge, référence, écart et période. */
  @Input() growthDetail = false;
  @Input() statut = '';
  @Input() referenceLabel = '';
  @Input() ecartLabel = '';
  @Input() hint = '';
  /** Infobulle du détail (montants exacts). */
  @Input() metaTitle = '';
  @Input() delta: number | null = null;
  @Input() deltaHint = '';
  @Input() icon = 'bi bi-graph-up';
  @Input() variant: 'primary' | 'secondary' | 'muted' = 'primary';
  @Input() loading = false;
  /** Présentations partenaires : masque la valeur au clic. */
  @Input() collapsible = false;
  @Input() collapsed = false;
  @Output() collapsedChange = new EventEmitter<boolean>();

  get amountsLine(): string {
    return [this.referenceLabel, this.ecartLabel].filter(Boolean).join(' · ');
  }

  get metaLine(): string {
    return [this.amountsLine, this.hint].filter(Boolean).join(' · ');
  }

  onCardClick(ev: Event): void {
    if (!this.collapsible) return;
    ev.preventDefault();
    ev.stopPropagation();
    this.collapsedChange.emit(!this.collapsed);
  }

  onCardKey(ev: Event): void {
    if (!this.collapsible) return;
    ev.preventDefault();
    ev.stopPropagation();
    this.collapsedChange.emit(!this.collapsed);
  }
}
