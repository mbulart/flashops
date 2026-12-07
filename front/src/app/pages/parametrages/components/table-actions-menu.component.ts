import { CommonModule, DOCUMENT } from '@angular/common';
import { Component, HostListener, Input, inject, signal } from '@angular/core';

const PANEL_MIN_WIDTH = 148;
const PANEL_EST_HEIGHT = 48;
const PANEL_SIDE_GAP = 6;
const VIEWPORT_MARGIN = 8;

let closeActiveMenu: (() => void) | null = null;

@Component({
  selector: 'app-table-actions-menu',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="table-actions-menu" [class.is-open]="open()" [class.is-compact]="compact">
      <button
        type="button"
        class="btn btn-icon btn-sm table-actions-menu__toggle"
        (click)="toggle($event)"
        [attr.aria-expanded]="open()"
        aria-haspopup="true"
        aria-label="Actions"
      >
        <i class="bi bi-three-dots-vertical" aria-hidden="true"></i>
      </button>
    </div>

    @if (open()) {
      <div
        class="table-actions-menu__panel table-actions-menu__panel--fixed shadow-sm"
        [class.is-compact]="compact"
        role="menu"
        [style.top.px]="panelTop()"
        [style.left.px]="panelLeft()"
        (click)="$event.stopPropagation()"
      >
        <ng-content />
      </div>
    }
  `,
  styles: `
    .table-actions-menu {
      position: relative;
      display: inline-flex;
      justify-content: flex-end;
    }

    .table-actions-menu__toggle .bi-three-dots-vertical {
      font-size: 1.1rem;
      line-height: 1;
    }

    .table-actions-menu.is-compact .table-actions-menu__toggle {
      padding: 0.15rem 0.3rem;
      line-height: 1;
    }

    .table-actions-menu.is-compact .table-actions-menu__toggle .bi-three-dots-vertical {
      font-size: 0.95rem;
    }

    .table-actions-menu__panel--fixed {
      position: fixed;
      z-index: 1100;
      min-width: 9.25rem;
      padding: 0.35rem 0;
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: var(--flash-radius, 0.75rem);
      box-shadow: 0 8px 24px rgba(17, 17, 17, 0.14);
    }

    .table-actions-menu__panel--fixed.is-compact {
      min-width: 8.25rem;
      padding: 0.2rem 0;
      border-radius: 0.55rem;
      box-shadow: 0 4px 14px rgba(17, 17, 17, 0.12);
    }

    :host ::ng-deep .table-actions-menu__item {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      width: 100%;
      padding: 0.45rem 0.85rem;
      border: 0;
      background: transparent;
      color: var(--text-primary);
      font-size: 0.875rem;
      text-align: left;
    }

    :host ::ng-deep .table-actions-menu__panel--fixed.is-compact .table-actions-menu__item {
      gap: 0.4rem;
      padding: 0.28rem 0.65rem;
      font-size: 0.78rem;
      font-weight: 500;
    }

    :host ::ng-deep .table-actions-menu__item:hover:not(:disabled) {
      background: var(--flash-gray-100);
    }

    :host ::ng-deep .table-actions-menu__item:disabled {
      opacity: 0.5;
    }
  `,
})
export class TableActionsMenuComponent {
  private readonly document = inject(DOCUMENT);

  /** `side` ouvre le menu à gauche/droite du bouton ; `below` sous/au-dessus. */
  @Input() placement: 'below' | 'side' = 'below';
  @Input() compact = false;

  readonly open = signal(false);
  readonly panelTop = signal(0);
  readonly panelLeft = signal(0);

  private readonly dismiss = (): void => {
    this.open.set(false);
    if (closeActiveMenu === this.dismiss) {
      closeActiveMenu = null;
    }
  };

  toggle(event: Event): void {
    event.stopPropagation();
    if (this.open()) {
      this.dismiss();
      return;
    }
    if (closeActiveMenu && closeActiveMenu !== this.dismiss) {
      closeActiveMenu();
    }
    const btn = event.currentTarget as HTMLElement | null;
    if (!btn) return;

    const rect = btn.getBoundingClientRect();
    const maxBottom = this.maxOpenBottom();
    const panelWidth = this.compact ? 132 : PANEL_MIN_WIDTH;
    const panelHeight = this.compact ? 108 : Math.max(PANEL_EST_HEIGHT, 120);

    let top: number;
    let left: number;

    if (this.placement === 'side') {
      const spaceLeft = rect.left - VIEWPORT_MARGIN;
      const openLeft = spaceLeft >= panelWidth + PANEL_SIDE_GAP;
      left = openLeft
        ? rect.left - panelWidth - PANEL_SIDE_GAP
        : rect.right + PANEL_SIDE_GAP;
      top = rect.top + (rect.height - panelHeight) / 2;
    } else {
      const spaceBelow = maxBottom - rect.bottom;
      const openDown = spaceBelow >= panelHeight + VIEWPORT_MARGIN;
      top = openDown ? rect.bottom + 4 : rect.top - panelHeight - 4;
      left = rect.right - panelWidth;
    }

    top = Math.max(VIEWPORT_MARGIN, Math.min(top, maxBottom - panelHeight - VIEWPORT_MARGIN));
    left = Math.max(VIEWPORT_MARGIN, Math.min(left, window.innerWidth - panelWidth - VIEWPORT_MARGIN));

    this.panelTop.set(top);
    this.panelLeft.set(left);
    this.open.set(true);
    closeActiveMenu = this.dismiss;
  }

  close(): void {
    this.dismiss();
  }

  private maxOpenBottom(): number {
    const footers = this.document.querySelectorAll('.parametrages-table-footer');
    let limit = window.innerHeight - VIEWPORT_MARGIN;
    footers.forEach((el) => {
      const top = el.getBoundingClientRect().top;
      if (top > 0 && top < limit) {
        limit = top - 4;
      }
    });
    return limit;
  }

  @HostListener('document:click')
  onDocumentClick(): void {
    this.dismiss();
  }

  @HostListener('window:scroll')
  @HostListener('window:resize')
  onViewportChange(): void {
    this.dismiss();
  }
}
