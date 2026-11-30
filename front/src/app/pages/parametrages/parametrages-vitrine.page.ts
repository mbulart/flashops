import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { VitrineProduit, VitrineService } from '../../core/services/vitrine.service';
import { SectionCardComponent } from '../../shared/components/section-card/section-card.component';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';

@Component({
  selector: 'app-parametrages-vitrine',
  standalone: true,
  imports: [CommonModule, FormsModule, SectionCardComponent, SkeletonComponent],
  template: `
    <app-section-card title="Produits de la page Devenir distributeur">
      <p class="intro">
        Ces fiches alimentent uniquement la page publique. Elles ne modifient pas le catalogue des opérations.
      </p>
      @if (loading()) {
        <app-skeleton type="card" />
      } @else {
        @if (canWrite()) {
          <form class="create" (ngSubmit)="create()">
            <input class="form-control" name="newLabel" [(ngModel)]="draft.libelle" placeholder="Nouveau produit" required />
            <input class="form-control" name="newService" [(ngModel)]="draft.service" placeholder="Service" />
            <button class="btn btn-primary btn-sm" type="submit" [disabled]="saving()">Ajouter</button>
          </form>
        }
        <div class="list">
          @for (item of items(); track item.id) {
            <article>
              <div class="preview" [class.is-custom]="item.image_personnalisee">
                @if (item.image_url) {
                  <img [src]="item.image_url" [alt]="item.libelle" />
                } @else {
                  <span>{{ item.libelle }}</span>
                }
              </div>
              <div class="fields">
                <input class="form-control form-control-sm" [(ngModel)]="item.libelle" [name]="'libelle' + item.id" [disabled]="!canWrite()" />
                <input class="form-control form-control-sm" [(ngModel)]="item.service" [name]="'service' + item.id" [disabled]="!canWrite()" placeholder="Service" />
                <textarea class="form-control form-control-sm" rows="2" [(ngModel)]="item.description" [name]="'desc' + item.id" [disabled]="!canWrite()"></textarea>
                <div class="meta">
                  <label>Colonne
                    <input class="form-control form-control-sm" type="number" min="0" max="5" [(ngModel)]="item.colonne" [name]="'col' + item.id" [disabled]="!canWrite()" />
                  </label>
                  <label>Ordre
                    <input class="form-control form-control-sm" type="number" [(ngModel)]="item.ordre" [name]="'ordre' + item.id" [disabled]="!canWrite()" />
                  </label>
                  <label class="check">
                    <input type="checkbox" [(ngModel)]="item.actif" [name]="'actif' + item.id" [disabled]="!canWrite()" />
                    Visible
                  </label>
                </div>
                @if (canWrite()) {
                  <div class="actions">
                    <label class="btn btn-outline-secondary btn-sm">
                      Changer l'image
                      <input type="file" accept="image/*,.svg" hidden (change)="onFile(item, $event)" />
                    </label>
                    @if (item.image_personnalisee) {
                      <button type="button" class="btn btn-outline-secondary btn-sm" (click)="resetImage(item)">Image d'origine</button>
                    }
                    <button type="button" class="btn btn-primary btn-sm" (click)="save(item)">Enregistrer</button>
                    <button type="button" class="btn btn-outline-danger btn-sm" (click)="remove(item)">Retirer</button>
                  </div>
                }
              </div>
            </article>
          }
        </div>
      }
    </app-section-card>
  `,
  styles: `
    .intro { color: var(--bs-secondary-color); margin: 0 0 1rem; }
    .create { display: flex; gap: 0.5rem; margin-bottom: 1rem; flex-wrap: wrap; }
    .create input { max-width: 16rem; }
    .list { display: grid; gap: 0.75rem; }
    article {
      display: grid;
      grid-template-columns: 5.5rem 1fr;
      gap: 0.9rem;
      padding: 0.75rem;
      border: 1px solid var(--bs-border-color);
      border-radius: 0.75rem;
      background: var(--bs-body-bg);
    }
    .preview {
      width: 5.5rem;
      height: 5.5rem;
      display: grid;
      place-items: center;
      overflow: hidden;
      clip-path: polygon(25% 6.7%, 75% 6.7%, 100% 50%, 75% 93.3%, 25% 93.3%, 0% 50%);
    }
    .preview img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center;
    }
    .preview.is-custom {
      display: grid;
      place-items: center;
      background: #fff;
    }
    .preview.is-custom img {
      width: 50%;
      height: 86.6%;
      object-fit: contain;
    }
    .preview span {
      font-size: 0.7rem;
      font-weight: 700;
      text-align: center;
    }
    .fields { display: grid; gap: 0.4rem; }
    .meta { display: flex; gap: 0.75rem; align-items: end; flex-wrap: wrap; }
    .meta label { display: grid; gap: 0.2rem; font-size: 0.75rem; color: var(--bs-secondary-color); }
    .meta input[type='number'] { width: 5rem; }
    .check { display: flex !important; align-items: center; gap: 0.35rem; margin-bottom: 0.35rem; }
    .actions { display: flex; flex-wrap: wrap; gap: 0.4rem; }
    .actions label { margin: 0; }
    @media (max-width: 640px) {
      article { grid-template-columns: 1fr; }
    }
  `,
})
export class ParametragesVitrinePageComponent implements OnInit {
  private readonly vitrine = inject(VitrineService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  readonly items = signal<VitrineProduit[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly canWrite = () => this.auth.can('auth.parametres.ecrire');
  draft = { libelle: '', service: '' };

  async ngOnInit(): Promise<void> {
    await this.reload();
  }

  async reload(): Promise<void> {
    this.loading.set(true);
    try {
      this.items.set(await firstValueFrom(this.vitrine.listAdmin()));
    } catch {
      this.toast.error('Impossible de charger les produits de la page.');
    } finally {
      this.loading.set(false);
    }
  }

  async create(): Promise<void> {
    const libelle = this.draft.libelle.trim();
    if (!libelle || this.saving()) return;
    this.saving.set(true);
    try {
      await firstValueFrom(
        this.vitrine.create({
          libelle,
          service: this.draft.service.trim(),
          description: '',
          colonne: this.items().length % 6,
          ordre: 99,
        })
      );
      this.draft = { libelle: '', service: '' };
      this.toast.success('Produit ajouté.');
      await this.reload();
    } catch {
      this.toast.error("Impossible d'ajouter le produit.");
    } finally {
      this.saving.set(false);
    }
  }

  async save(item: VitrineProduit): Promise<void> {
    try {
      const saved = await firstValueFrom(
        this.vitrine.update(item.id, {
          libelle: item.libelle.trim(),
          description: item.description,
          service: item.service,
          colonne: Number(item.colonne),
          ordre: Number(item.ordre),
          actif: !!item.actif,
        })
      );
      this.replace(saved);
      this.toast.success('Produit enregistré.');
    } catch {
      this.toast.error("Impossible d'enregistrer le produit.");
    }
  }

  async onFile(item: VitrineProduit, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 2_000_000) {
      this.toast.error('Image trop volumineuse (2 Mo maximum).');
      return;
    }
    try {
      this.replace(await firstValueFrom(this.vitrine.upload(item.id, file)));
      this.toast.success('Image mise à jour.');
    } catch {
      this.toast.error("Impossible de changer l'image.");
    }
  }

  async resetImage(item: VitrineProduit): Promise<void> {
    try {
      this.replace(await firstValueFrom(this.vitrine.resetImage(item.id)));
      this.toast.success("Image d'origine rétablie.");
    } catch {
      this.toast.error("Impossible de rétablir l'image.");
    }
  }

  async remove(item: VitrineProduit): Promise<void> {
    if (!confirm(`Retirer « ${item.libelle} » de la page Devenir distributeur ?`)) return;
    try {
      await firstValueFrom(this.vitrine.remove(item.id));
      this.items.update((rows) => rows.filter((row) => row.id !== item.id));
      this.toast.success('Produit retiré de la page.');
    } catch {
      this.toast.error('Impossible de retirer le produit.');
    }
  }

  private replace(saved: VitrineProduit): void {
    this.items.update((rows) => rows.map((row) => (row.id === saved.id ? saved : row)));
  }
}
