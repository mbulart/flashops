import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppSettingsService } from '../../core/services/app-settings.service';
import { VitrineProduit, VitrineService } from '../../core/services/vitrine.service';

function hiveColumnCount(width: number, tile: number): number {
  const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const size = tile > 8 ? tile : Math.min(root * 8.2, width / 1.866);
  let count = 2;
  for (let columns = 2; columns <= 6; columns++) {
    if (size * (0.134 + 0.866 * columns) <= width + 1) count = columns;
  }
  return count;
}

const SERVICES = [
  'Dépôt et retrait',
  "Transfert d'argent",
  'Mobile Money',
  'Recharge mobile',
  'Réabonnement TV',
  'Internet',
  'Flash Change',
  'Flash Pay',
  'Flash Money',
  'FlashShop',
];

@Component({
  selector: 'app-onboarding-landing',
  standalone: true,
  imports: [RouterLink],
  template: `
    <main class="public-page">
      <nav class="public-nav">
        <a routerLink="/devenir-distributeur" class="brand" aria-label="Flash">
          <img [src]="logoUrl()" alt="Flash" class="brand-logo" />
        </a>
        <a routerLink="/devenir-distributeur/suivi" class="btn btn-outline-dark btn-sm">
          Suivre ma candidature
        </a>
      </nav>

      <section class="hero">
        <p class="eyebrow">Devenir distributeur</p>
        <h1>Proposez les produits Flash à vos clients.</h1>
        <p class="lead">
          Transfert, mobile money, recharge, télévision et paiement, depuis un seul réseau.
        </p>
        <a routerLink="/devenir-distributeur/candidature" class="btn btn-primary btn-lg">
          Déposer une candidature
        </a>
      </section>

      <section class="services" aria-labelledby="services-title">
        <h2 id="services-title">Les services</h2>
        <ul>
          @for (service of services; track service) {
            <li>{{ service }}</li>
          }
        </ul>
      </section>

      <section class="products" aria-labelledby="products-title">
        <h2 id="products-title">Produits disponibles</h2>
        <p class="hint">Cliquez sur un produit pour plus d’information</p>
        <div class="hive" #hive>
          @for (column of columns(); track $index) {
            <div class="hive-col" [class.is-offset]="$index % 2 === 1">
              @for (product of column; track product.id) {
                <button
                  type="button"
                  class="tile"
                  [class.is-on]="selected()?.id === product.id"
                  [class.is-custom]="product.image_personnalisee"
                  (click)="choose(product)"
                >
                  @if (product.image_url) {
                    <img [src]="product.image_url" [alt]="product.libelle" />
                  } @else {
                    <span class="tile-fallback">{{ product.libelle }}</span>
                  }
                </button>
              }
            </div>
          }
        </div>
        @if (selected(); as product) {
          <article class="detail">
            @if (product.image_url) {
              <img [class.is-custom]="product.image_personnalisee" [src]="product.image_url" alt="" />
            }
            <div>
              @if (product.service) {
                <p>{{ product.service }}</p>
              }
              <h3>{{ product.libelle }}</h3>
              <p>{{ product.description || 'Produit disponible dans le réseau Flash.' }}</p>
            </div>
          </article>
        }
      </section>

      <p class="closing">
        <a routerLink="/devenir-distributeur/candidature">Déposer une candidature</a>
      </p>
    </main>
  `,
  styles: `
    :host {
      display: block;
      min-height: 100vh;
      background:
        radial-gradient(900px 420px at 100% 0%, rgba(255, 213, 0, 0.28), transparent 60%),
        #fff;
      color: #191919;
    }
    .public-page {
      max-width: 1120px;
      margin: auto;
      padding: 1.25rem 2rem 4rem;
    }
    .public-nav {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      text-decoration: none;
    }
    .brand-logo {
      height: 2.4rem;
      width: auto;
      display: block;
      object-fit: contain;
    }
    .hero {
      padding: 4.5rem 0 3rem;
      max-width: 40rem;
    }
    .eyebrow {
      margin: 0 0 0.75rem;
      font-size: 0.78rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    h1 {
      font-size: clamp(2.2rem, 5vw, 3.6rem);
      line-height: 1.02;
      margin: 0;
      letter-spacing: -0.04em;
      font-weight: 800;
    }
    .lead {
      margin: 1rem 0 1.6rem;
      font-size: 1.05rem;
      line-height: 1.5;
      max-width: 34rem;
      color: #3a3a3a;
    }
    .services {
      padding: 0.5rem 0 2rem;
    }
    h2 {
      font-size: 1.35rem;
      margin: 0 0 0.9rem;
      letter-spacing: -0.02em;
    }
    .services ul {
      list-style: none;
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin: 0;
      padding: 0;
    }
    .services li {
      border: 1px solid rgba(0, 0, 0, 0.08);
      background: #fff;
      border-radius: 999px;
      padding: 0.4rem 0.8rem;
      font-size: 0.88rem;
      font-weight: 600;
    }
    .products {
      margin-top: 0.5rem;
      padding: 2rem 1.25rem 2.4rem;
      border-radius: 1.5rem;
      background: #1c1c1c;
      color: #f6f6f6;
    }
    .hint {
      margin: -0.35rem 0 1.4rem;
      color: #c9c9c9;
    }
    .hive {
      --tile: min(8.2rem, calc(100% / 1.866));
      display: flex;
      flex-wrap: nowrap;
      justify-content: center;
      align-items: flex-start;
      width: 100%;
    }
    .hive-col {
      display: flex;
      flex-direction: column;
      width: var(--tile);
      flex: 0 0 var(--tile);
    }
    .hive-col + .hive-col {
      margin-left: calc(var(--tile) * -0.134);
    }
    .hive-col.is-offset {
      margin-top: calc(var(--tile) / 2);
    }
    .hive-col:empty {
      display: none;
    }
    .tile {
      width: 100%;
      aspect-ratio: 1;
      padding: 0;
      border: 0;
      background: transparent;
      cursor: pointer;
      line-height: 0;
      overflow: hidden;
      clip-path: polygon(25% 6.7%, 75% 6.7%, 100% 50%, 75% 93.3%, 25% 93.3%, 0% 50%);
    }
    .tile img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center;
      display: block;
      transition: transform 0.18s ease;
    }
    .tile.is-custom {
      display: grid;
      place-items: center;
      background: #fff;
    }
    .tile.is-custom img {
      width: 50%;
      height: 86.6%;
      object-fit: contain;
    }
    .tile:hover img,
    .tile.is-on img {
      transform: translateY(-3px) scale(1.04);
    }
    .tile.is-custom:hover img,
    .tile.is-custom.is-on img {
      transform: none;
    }
    .tile-fallback {
      display: grid;
      place-items: center;
      width: 100%;
      aspect-ratio: 1;
      clip-path: polygon(25% 6.7%, 75% 6.7%, 100% 50%, 75% 93.3%, 25% 93.3%, 0% 50%);
      background: #ffd500;
      color: #191919;
      font-size: 0.72rem;
      font-weight: 700;
      line-height: 1.2;
      text-align: center;
      padding: 1rem;
    }
    .detail {
      display: flex;
      gap: 1rem;
      align-items: center;
      max-width: 36rem;
      margin: 1.6rem auto 0;
      padding: 0.9rem 1rem;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 1rem;
      background: #2a2a2a;
      color: #f6f6f6;
    }
    .detail img {
      width: 4.2rem;
      height: 4.2rem;
      object-fit: cover;
      object-position: center;
      clip-path: polygon(25% 6.7%, 75% 6.7%, 100% 50%, 75% 93.3%, 25% 93.3%, 0% 50%);
    }
    .detail img.is-custom {
      object-fit: contain;
      background: #fff;
      padding: 6.7% 25%;
      box-sizing: border-box;
    }
    .detail p {
      margin: 0;
      color: #d0d0d0;
      font-size: 0.92rem;
    }
    .detail h3 {
      margin: 0.1rem 0 0.25rem;
      font-size: 1.15rem;
    }
    .closing {
      margin: 2.5rem 0 0;
      text-align: center;
    }
    .closing a {
      color: #191919;
      font-weight: 700;
    }
    @media (max-width: 860px) {
      .public-page { padding: 1rem 0.75rem 3rem; }
      .hero { padding: 2.5rem 0 2rem; }
      .brand-logo { height: 2rem; }
      .products { padding: 1.4rem 0.35rem 1.6rem; }
    }
  `,
})
export class OnboardingLandingPageComponent {
  private readonly appSettings = inject(AppSettingsService);
  private readonly vitrine = inject(VitrineService);
  private readonly hive = viewChild<ElementRef<HTMLElement>>('hive');
  private readonly columnCount = signal(6);

  readonly services = SERVICES;
  readonly products = signal<VitrineProduit[]>([]);
  readonly selected = signal<VitrineProduit | null>(null);
  readonly logoUrl = computed(
    () => this.appSettings.settings().logo_light || '/branding/logo-light1.png'
  );
  readonly columns = computed(() => {
    const count = this.columnCount();
    const cols: VitrineProduit[][] = Array.from({ length: count }, () => []);
    const ordered = [...this.products()].sort(
      (a, b) => a.colonne - b.colonne || a.ordre - b.ordre || a.id - b.id
    );
    const perColumn = Math.max(1, Math.ceil(ordered.length / count));
    ordered.forEach((product, index) => {
      cols[Math.min(count - 1, Math.floor(index / perColumn))].push(product);
    });
    return cols;
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    this.vitrine.listPublic().subscribe({
      next: (items) => this.products.set(items),
      error: () => this.products.set([]),
    });
    afterNextRender(() => {
      const element = this.hive()?.nativeElement;
      if (!element) return;
      const apply = () => {
        const sample = element.querySelector('.hive-col');
        const tile = sample?.getBoundingClientRect().width || 0;
        this.columnCount.set(hiveColumnCount(element.clientWidth, tile));
      };
      apply();
      const observer = new ResizeObserver(apply);
      observer.observe(element);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  choose(product: VitrineProduit): void {
    this.selected.set(this.selected()?.id === product.id ? null : product);
  }
}
