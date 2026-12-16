import { CommonModule } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AccessToken, AccessTokenInput, User } from '../../core/models/api.models';
import { AdminService } from '../../core/services/admin.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { SectionCardComponent } from '../../shared/components/section-card/section-card.component';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';

@Component({
  selector: 'app-parametrages-access-tokens',
  standalone: true,
  imports: [CommonModule, FormsModule, SectionCardComponent, SkeletonComponent],
  template: `
    <app-section-card title="Jetons d'accès API" [noPadding]="true">
      @if (auth.isSuperAdmin()) {
        <button actions type="button" class="btn btn-primary btn-sm" (click)="openCreate()">
          <i class="bi bi-plus-lg me-1"></i>Nouveau jeton
        </button>
      }
      @if (loading()) {
        <app-skeleton type="table" [rows]="4" [cols]="5" />
      } @else {
        <div class="parametrages-table-scroll">
          <table class="table table-hover align-middle mb-0">
            <thead>
              <tr>
                <th>Nom</th>
                <th>Utilisateur</th>
                <th>Préfixe</th>
                <th>Scopes</th>
                <th>Statut</th>
                <th>Dernier usage</th>
                @if (auth.isSuperAdmin()) {
                  <th class="text-end" style="width: 9rem"></th>
                }
              </tr>
            </thead>
            <tbody>
              @for (token of tokens(); track token.id) {
                <tr>
                  <td class="fw-semibold">{{ token.name }}</td>
                  <td>
                    @if (token.user) {
                      <span class="d-block">{{ token.user.full_name }}</span>
                      <small class="text-muted">{{ token.user.email }}</small>
                    } @else {
                      —
                    }
                  </td>
                  <td>
                    <div class="d-flex align-items-center gap-2">
                      <code>{{ token.token_prefix }}…</code>
                      @if (token.is_active && token.can_copy) {
                        <button
                          type="button"
                          class="btn btn-outline-secondary btn-sm py-0 px-2"
                          title="Copier le jeton"
                          [disabled]="busyId() === token.id"
                          (click)="copyToken(token)"
                        >
                          <i
                            class="bi"
                            [class.bi-clipboard]="copiedId() !== token.id"
                            [class.bi-check2]="copiedId() === token.id"
                          ></i>
                        </button>
                      }
                    </div>
                  </td>
                  <td class="small"><code>{{ token.scopes }}</code></td>
                  <td>
                    <span
                      class="badge"
                      [class.text-bg-success-subtle]="token.is_active"
                      [class.text-bg-secondary-subtle]="!token.is_active"
                    >
                      {{ token.is_active ? 'Actif' : 'Révoqué' }}
                    </span>
                  </td>
                  <td class="text-muted small">
                    {{ token.last_used_at ? (token.last_used_at | date: 'dd/MM/yyyy HH:mm') : 'Jamais' }}
                  </td>
                  @if (auth.isSuperAdmin()) {
                    <td class="text-end text-nowrap">
                      @if (token.is_active && token.can_copy) {
                        <button
                          type="button"
                          class="btn btn-outline-primary btn-sm me-1"
                          [disabled]="busyId() === token.id"
                          (click)="copyToken(token)"
                        >
                          <i class="bi bi-clipboard me-1"></i>
                          {{ copiedId() === token.id ? 'Copié' : 'Copier' }}
                        </button>
                      }
                      @if (token.is_active) {
                        <button
                          type="button"
                          class="btn btn-outline-danger btn-sm"
                          [disabled]="busyId() === token.id"
                          (click)="revoke(token)"
                        >
                          Révoquer
                        </button>
                      }
                    </td>
                  }
                </tr>
              } @empty {
                <tr>
                  <td [attr.colspan]="auth.isSuperAdmin() ? 7 : 6" class="text-center text-muted py-4">
                    Aucun jeton
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </app-section-card>

    @if (editorOpen()) {
      <div class="modal fade show d-block" tabindex="-1" role="dialog" style="background: rgba(0,0,0,.45)">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content">
            <div class="modal-header">
              <h5 class="modal-title">Nouveau jeton API</h5>
              <button type="button" class="btn-close" (click)="closeEditor()" [disabled]="saving()"></button>
            </div>
            <div class="modal-body">
              <div class="mb-3">
                <label class="form-label">Nom</label>
                <input class="form-control" [(ngModel)]="form.name" placeholder="Ex. Intégration partenaire" />
              </div>
              <div class="mb-3">
                <label class="form-label">Utilisateur</label>
                <select class="form-select" [(ngModel)]="form.user_id">
                  <option [ngValue]="0" disabled>Choisir…</option>
                  @for (u of users(); track u.id) {
                    <option [ngValue]="u.id">{{ u.full_name }} — {{ u.email }}</option>
                  }
                </select>
              </div>
              <div class="mb-3">
                <label class="form-label">Scopes</label>
                <input
                  class="form-control"
                  [(ngModel)]="form.scopes"
                  placeholder="external.agences"
                />
                <div class="form-text">Séparer par des virgules. Défaut : external.agences</div>
              </div>
              @if (plainToken()) {
                <div class="alert alert-warning mb-0">
                  <div class="fw-semibold mb-2">Jeton créé — copiez-le maintenant (non réaffichable)</div>
                  <div class="d-flex flex-wrap align-items-center gap-2">
                    <code class="user-select-all flex-grow-1 text-break">{{ plainToken() }}</code>
                    <button type="button" class="btn btn-sm btn-dark" (click)="copyPlainToken()">
                      <i class="bi bi-clipboard me-1"></i>{{ copied() ? 'Copié' : 'Copier' }}
                    </button>
                  </div>
                </div>
              }
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-outline-secondary" (click)="closeEditor()" [disabled]="saving()">
                {{ plainToken() ? 'Fermer' : 'Annuler' }}
              </button>
              @if (plainToken()) {
                <button type="button" class="btn btn-primary" (click)="copyPlainToken()">
                  <i class="bi bi-clipboard me-1"></i>{{ copied() ? 'Copié' : 'Copier le jeton' }}
                </button>
              } @else {
                <button type="button" class="btn btn-primary" (click)="save()" [disabled]="saving()">
                  {{ saving() ? 'Création…' : 'Créer' }}
                </button>
              }
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class ParametragesAccessTokensPageComponent {
  readonly auth = inject(AuthService);
  private readonly admin = inject(AdminService);
  private readonly toast = inject(ToastService);

  readonly loading = signal(true);
  readonly tokens = signal<AccessToken[]>([]);
  readonly users = signal<User[]>([]);
  readonly editorOpen = signal(false);
  readonly saving = signal(false);
  readonly busyId = signal<number | null>(null);
  readonly plainToken = signal<string | null>(null);
  readonly copied = signal(false);
  readonly copiedId = signal<number | null>(null);
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;

  form: AccessTokenInput & { scopes: string } = {
    name: '',
    user_id: 0,
    scopes: 'external.agences',
    is_active: true,
  };

  constructor() {
    void this.reload();
  }

  async copyPlainToken(): Promise<void> {
    const token = this.plainToken();
    if (!token) return;
    await this.writeClipboard(token);
    this.copied.set(true);
    if (this.copiedTimer) clearTimeout(this.copiedTimer);
    this.copiedTimer = setTimeout(() => this.copied.set(false), 2000);
  }

  async copyToken(token: AccessToken): Promise<void> {
    this.busyId.set(token.id);
    try {
      const res = await firstValueFrom(this.admin.revealAccessToken(token.id));
      const plain = res.data?.plain_token;
      if (!plain) {
        this.toast.error('Secret indisponible — recréez le jeton.');
        return;
      }
      await this.writeClipboard(plain);
      this.copiedId.set(token.id);
      if (this.copiedTimer) clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => this.copiedId.set(null), 2000);
    } catch {
      this.toast.error('Impossible de récupérer / copier le jeton.');
    } finally {
      this.busyId.set(null);
    }
  }

  private async writeClipboard(value: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      this.toast.success('Jeton copié dans le presse-papiers.');
    } catch {
      this.toast.error('Impossible de copier le jeton.');
      throw new Error('clipboard');
    }
  }

  async reload(): Promise<void> {
    this.loading.set(true);
    try {
      const [tokensRes, usersRes] = await Promise.all([
        firstValueFrom(this.admin.listAccessTokens()),
        firstValueFrom(this.admin.listUsers()),
      ]);
      this.tokens.set(tokensRes.data ?? []);
      this.users.set(usersRes.data ?? []);
    } catch {
      this.toast.error('Impossible de charger les jetons API.');
    } finally {
      this.loading.set(false);
    }
  }

  openCreate(): void {
    this.plainToken.set(null);
    this.copied.set(false);
    this.form = { name: '', user_id: 0, scopes: 'external.agences', is_active: true };
    this.editorOpen.set(true);
  }

  closeEditor(): void {
    this.editorOpen.set(false);
    this.plainToken.set(null);
    this.copied.set(false);
  }

  async save(): Promise<void> {
    if (!this.form.name.trim() || !this.form.user_id) {
      this.toast.error('Nom et utilisateur requis.');
      return;
    }
    this.saving.set(true);
    try {
      const res = await firstValueFrom(
        this.admin.createAccessToken({
          name: this.form.name.trim(),
          user_id: this.form.user_id,
          scopes: this.form.scopes?.trim() || 'external.agences',
          is_active: true,
        })
      );
      this.plainToken.set(res.data.plain_token);
      this.toast.success('Jeton créé — copiez la valeur affichée.');
      await this.reload();
    } catch {
      this.toast.error('Création du jeton impossible.');
    } finally {
      this.saving.set(false);
    }
  }

  async revoke(token: AccessToken): Promise<void> {
    if (!confirm(`Révoquer le jeton « ${token.name} » ?`)) return;
    this.busyId.set(token.id);
    try {
      await firstValueFrom(this.admin.deleteAccessToken(token.id));
      this.toast.success('Jeton révoqué.');
      await this.reload();
    } catch {
      this.toast.error('Révocation impossible.');
    } finally {
      this.busyId.set(null);
    }
  }
}
