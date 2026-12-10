import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  signal,
} from '@angular/core';
import { Chart, ChartConfiguration, ChartOptions, registerables } from 'chart.js';
import zoomPlugin from 'chartjs-plugin-zoom';

Chart.register(...registerables, zoomPlugin);

const ENTER_MS = 720;

@Component({
  selector: 'app-chart-host',
  standalone: true,
  template: `
    <div
      class="chart-host-shell"
      [class.chart-host-shell--fullscreen]="fullscreen()"
      [class.chart-host-shell--fs-enabled]="allowFullscreen"
    >
      @if (allowFullscreen) {
        <button
          type="button"
          class="chart-fs-btn"
          [class.chart-fs-btn--exit]="fullscreen()"
          (click)="toggleFullscreen($event)"
          [attr.aria-label]="fullscreen() ? 'Quitter le plein écran' : 'Plein écran'"
          [title]="fullscreen() ? 'Réduire' : 'Plein écran'"
        >
          <i class="bi" [class.bi-fullscreen]="!fullscreen()" [class.bi-fullscreen-exit]="fullscreen()"></i>
          <span>{{ fullscreen() ? 'Réduire' : 'Plein écran' }}</span>
        </button>
      }
      @if (fullscreen()) {
        <div class="chart-fs-hint">Échap ou Réduire pour quitter</div>
      }
      <div class="chart-host" [style.height]="fullscreen() ? null : height">
        <canvas #canvas [class.is-entering]="entering" (animationend)="onEnterEnd($event)"></canvas>
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .chart-host-shell {
        position: relative;
        width: 100%;
      }

      .chart-host-shell--fullscreen {
        position: fixed;
        inset: 0;
        z-index: 1040;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        height: 100% !important;
        background: var(--card-bg, #fff);
        padding: 0.75rem;
        padding-top: max(0.75rem, env(safe-area-inset-top, 0px));
        padding-bottom: max(0.75rem, env(safe-area-inset-bottom, 0px));
        padding-left: max(0.75rem, env(safe-area-inset-left, 0px));
        padding-right: max(0.75rem, env(safe-area-inset-right, 0px));
      }

      .chart-fs-btn {
        position: absolute;
        top: 0.45rem;
        right: 0.45rem;
        z-index: 5;
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0.3rem 0.55rem;
        border: 1px solid color-mix(in srgb, var(--card-border, #ccc) 80%, transparent);
        border-radius: 0.4rem;
        background: color-mix(in srgb, var(--card-bg, #fff) 92%, transparent);
        color: inherit;
        font-size: 0.75rem;
        font-weight: 600;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1);
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
        touch-action: manipulation;
      }

      .chart-host-shell--fullscreen .chart-fs-btn {
        position: static;
        align-self: flex-end;
        padding: 0.5rem 0.85rem;
        font-size: 0.85rem;
      }

      .chart-fs-btn:hover {
        filter: brightness(1.05);
      }

      .chart-fs-hint {
        font-size: 0.75rem;
        opacity: 0.65;
        text-align: right;
      }

      .chart-host {
        position: relative;
        width: 100%;
        min-height: 12rem;
      }

      .chart-host-shell--fullscreen .chart-host {
        flex: 1 1 auto;
        min-height: 0;
        height: 100%;
      }

      canvas.is-entering {
        animation: chart-panel-in 0.28s ease;
      }

      @keyframes chart-panel-in {
        from {
          opacity: 0;
        }
        to {
          opacity: 1;
        }
      }

      @media (prefers-reduced-motion: reduce) {
        canvas.is-entering {
          animation: none;
        }
      }
    `,
  ],
})
export class ChartHostComponent implements OnChanges, OnDestroy {
  @ViewChild('canvas', { static: true }) canvasRef!: ElementRef<HTMLCanvasElement>;
  @Input() config: ChartConfiguration | null = null;
  /** CSS height of the chart area (e.g. 16rem, 240px). */
  @Input() height = '280px';
  /** Mouse wheel zoom (horizontal) + drag to pan when cursor is over the chart. */
  @Input() enableZoom = false;
  /** Affiche le bouton plein écran. */
  @Input() allowFullscreen = false;
  @Output() fullscreenChange = new EventEmitter<boolean>();

  readonly fullscreen = signal(false);
  entering = false;

  private chart?: Chart;
  private chartType?: string;
  private zoomOn = false;
  private ticket = 0;
  private pendingFrame = 0;
  private resizeTimer?: ReturnType<typeof setTimeout>;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['config'] || changes['enableZoom']) {
      this.render();
    }
  }

  ngOnDestroy(): void {
    this.ticket += 1;
    this.cancelFrame();
    if (this.resizeTimer != null) clearTimeout(this.resizeTimer);
    if (this.fullscreen()) this.setFullscreen(false);
    this.destroyChart();
  }

  onEnterEnd(event: AnimationEvent): void {
    if (event.target !== this.canvasRef?.nativeElement) return;
    this.entering = false;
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

  private setFullscreen(on: boolean): void {
    if (on === this.fullscreen()) return;
    if (on && document.body.classList.contains('agency-modal-open')) return;
    this.fullscreen.set(on);
    if (on) {
      document.body.classList.add('geo-map-fs-open');
    } else {
      requestAnimationFrame(() => {
        if (
          !document.querySelector('app-geo-map .geo-map-shell--fullscreen') &&
          !document.querySelector('app-rdc-province-map .rdc-shell--fullscreen') &&
          !document.querySelector('app-chart-host .chart-host-shell--fullscreen')
        ) {
          document.body.classList.remove('geo-map-fs-open');
        }
      });
    }
    this.fullscreenChange.emit(on);
    this.scheduleResize();
  }

  private scheduleResize(): void {
    if (this.resizeTimer != null) clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      this.resizeTimer = undefined;
      this.chart?.resize();
    }, 60);
    requestAnimationFrame(() => this.chart?.resize());
  }

  private render(): void {
    const ticket = ++this.ticket;
    this.cancelFrame();
    if (!this.config) {
      this.destroyChart();
      this.entering = false;
      return;
    }
    const next = this.decorate(this.withZoomOptions(this.config));
    if (this.chart && this.chartType === next.type && this.zoomOn === this.enableZoom) {
      // Remount si les plugins chart-level changent (ex. labels %).
      const prevPluginIds = (this.chart.config.plugins ?? [])
        .map((p) => (p && typeof p === 'object' && 'id' in p ? String(p.id) : ''))
        .join('|');
      const nextPluginIds = (next.plugins ?? [])
        .map((p) => (p && typeof p === 'object' && 'id' in p ? String(p.id) : ''))
        .join('|');
      if (prevPluginIds === nextPluginIds) {
        this.chart.data = next.data;
        this.chart.options = (next.options ?? {}) as ChartOptions;
        this.chart.update();
        this.scheduleResize();
        return;
      }
    }
    this.destroyChart();
    this.pendingFrame = requestAnimationFrame(() => {
      this.pendingFrame = 0;
      if (ticket !== this.ticket || !this.config) return;
      this.mount(next);
    });
  }

  private mount(config: ChartConfiguration): void {
    const canvas = this.canvasRef?.nativeElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    this.chart = new Chart(ctx, config);
    this.chartType = String(config.type);
    this.zoomOn = this.enableZoom;
    this.restartEnter();
    this.scheduleResize();
  }

  private restartEnter(): void {
    if (this.reducedMotion()) {
      this.entering = false;
      return;
    }
    this.entering = false;
    requestAnimationFrame(() => {
      this.entering = true;
    });
  }

  private destroyChart(): void {
    this.chart?.destroy();
    this.chart = undefined;
    this.chartType = undefined;
    this.zoomOn = false;
  }

  private cancelFrame(): void {
    if (!this.pendingFrame) return;
    cancelAnimationFrame(this.pendingFrame);
    this.pendingFrame = 0;
  }

  /**
   * Le resize responsive de Chart.js relance un update immédiat qui annulait
   * l'animation d'entrée. On lui donne la même durée pour qu'elle se joue.
   */
  private decorate(config: ChartConfiguration): ChartConfiguration {
    const options: ChartOptions = { ...(config.options ?? {}) };
    if (options.animation === false || this.reducedMotion()) {
      options.animation = false;
      return { ...config, data: config.data, options };
    }
    const current =
      typeof options.animation === 'object' && options.animation ? options.animation : {};
    options.animation = { ...current, duration: ENTER_MS, easing: 'easeOutQuart' };
    options.transitions = {
      ...(options.transitions ?? {}),
      resize: { animation: { duration: ENTER_MS, easing: 'easeOutQuart' } },
      active: { animation: { duration: 420, easing: 'easeOutQuart' } },
    };
    return { ...config, data: config.data, options };
  }

  private reducedMotion(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private withZoomOptions(config: ChartConfiguration): ChartConfiguration {
    if (!this.enableZoom) return config;

    const options = { ...(config.options ?? {}) };
    const plugins = { ...(options.plugins ?? {}) };
    plugins['zoom'] = {
      pan: {
        enabled: true,
        mode: 'x',
        modifierKey: 'shift',
      },
      zoom: {
        wheel: { enabled: true, speed: 0.08 },
        pinch: { enabled: true },
        drag: { enabled: false },
        mode: 'x',
      },
      limits: {
        x: { minRange: 3 },
      },
    };
    options.plugins = plugins;
    return { ...config, options };
  }
}
