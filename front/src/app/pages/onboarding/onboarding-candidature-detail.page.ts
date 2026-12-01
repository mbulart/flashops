import { CommonModule } from '@angular/common';
import { Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Candidature, CandidatureDocument } from '../../core/models/onboarding.models';
import { AuthService } from '../../core/services/auth.service';
import { OnboardingService } from '../../core/services/onboarding.service';
import { ToastService } from '../../core/services/toast.service';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SectionCardComponent } from '../../shared/components/section-card/section-card.component';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';

type DetailTab = 'apercu' | 'entreprise' | 'points' | 'documents' | 'workflow';

interface DocPreview {
  title: string;
  name: string;
  kind: 'image' | 'pdf' | 'other';
  url: string;
}

@Component({
  selector: 'app-onboarding-candidature-detail',
  standalone: true,
  imports: [CommonModule, RouterLink, PageHeaderComponent, SectionCardComponent, SkeletonComponent],
  template: `
    <app-page-header [title]="item()?.reference || 'Candidature'" subtitle="Détail du dossier">
      <div actions class="d-flex flex-wrap gap-2">
        <a routerLink="/onboarding/candidatures" class="btn btn-outline-secondary btn-sm"><i class="bi bi-arrow-left me-1"></i>Retour</a>
        @if (isSuperAdmin()) {
          <button
            type="button"
            class="btn btn-outline-danger btn-sm"
            [disabled]="deleting()"
            (click)="deleteCandidature()"
          >
            <i class="bi bi-trash me-1"></i>{{ deleting() ? 'Suppression…' : 'Supprimer' }}
          </button>
        }
      </div>
    </app-page-header>
    @if (loading()) { <app-section-card><app-skeleton type="text" [rows]="8" /></app-section-card> }
    @else if (item(); as c) {
      <div class="summary">
        <article>
          <span>Statut</span>
          <strong><em class="pill" [ngClass]="tone(c.statut)">{{ label(c.statut) }}</em></strong>
        </article>
        <article>
          <span>Étape</span>
          <strong>{{ c.etape || '—' }}</strong>
          @if (c.progression) {
            <i class="meter" aria-hidden="true"><b [style.width.%]="c.progression"></b></i>
          }
        </article>
        <article>
          <span>Entreprise</span>
          <strong>{{ c.entreprise?.raison_sociale || '—' }}</strong>
          @if (c.entreprise?.nom_commercial) {
            <small>{{ c.entreprise?.nom_commercial }}</small>
          }
        </article>
        <article>
          <span>Soumise le</span>
          <strong>{{ (c.soumis_le | date:'dd/MM/yyyy HH:mm') || '—' }}</strong>
        </article>
      </div>
      @if (canTreat() && (c.actions_disponibles || []).length) {
        <app-section-card title="Actions disponibles">
          <div class="d-flex flex-wrap gap-2">
            @for (action of c.actions_disponibles || []; track action.code) {
              <button class="btn btn-primary btn-sm" [title]="action.commentaire_requis ? 'Un commentaire sera requis dans la tâche' : ''">{{ action.libelle }}</button>
            }
          </div>
        </app-section-card>
      }
      <nav class="nav nav-tabs mb-3">
        @for (tab of tabs; track tab.key) {
          <button class="nav-link" [class.active]="activeTab() === tab.key" (click)="activeTab.set(tab.key)">{{ tab.label }}</button>
        }
      </nav>
      <app-section-card>
        @switch (activeTab()) {
          @case ('apercu') {
            <div class="details">
              <article>
                <span>Gérant</span>
                <strong>{{ personName(c) }}</strong>
                @if (c.representant?.fonction) { <small>{{ c.representant?.fonction }}</small> }
              </article>
              <article>
                <span>Pièce d'identité</span>
                <strong>{{ c.representant?.piece_identite || '—' }}</strong>
              </article>
              <article>
                <span>Téléphone</span>
                <strong>
                  @if (phone(c); as tel) { <a [href]="'tel:' + tel">{{ tel }}</a> } @else { — }
                </strong>
              </article>
              <article>
                <span>E-mail</span>
                <strong>
                  @if (mail(c); as email) { <a [href]="'mailto:' + email">{{ email }}</a> } @else { — }
                </strong>
              </article>
              <article class="span-2">
                <span>Services</span>
                @if (c.services?.length) {
                  <div class="tags">
                    @for (service of c.services; track service) {
                      <em class="pill is-wait">{{ label(service) }}</em>
                    }
                  </div>
                } @else { <strong>—</strong> }
              </article>
            </div>
          }
          @case ('entreprise') {
            <div class="details">
              <article>
                <span>Raison sociale</span>
                <strong>{{ c.entreprise?.raison_sociale || '—' }}</strong>
              </article>
              <article>
                <span>Nom commercial</span>
                <strong>{{ c.entreprise?.nom_commercial || '—' }}</strong>
              </article>
              <article>
                <span>Forme juridique</span>
                <strong>
                  @if (c.entreprise?.forme_juridique) {
                    <em class="pill is-muted">{{ label(c.entreprise?.forme_juridique) }}</em>
                  } @else { — }
                </strong>
              </article>
              <article>
                <span>RCCM</span>
                <strong class="mono">{{ c.entreprise?.rccm || '—' }}</strong>
              </article>
              <article>
                <span>Identification nationale</span>
                <strong class="mono">{{ c.entreprise?.id_nat || '—' }}</strong>
              </article>
              <article>
                <span>Numéro d'impôt</span>
                <strong class="mono">{{ c.entreprise?.nif || '—' }}</strong>
              </article>
              <article class="span-2">
                <span>Adresse</span>
                <strong>{{ c.entreprise?.adresse || '—' }}</strong>
                <small>{{ place(c.entreprise?.commune, c.entreprise?.ville, c.entreprise?.province) }}</small>
              </article>
            </div>
          }
          @case ('points') {
            <div class="table-responsive">
              <table class="table table-sm align-middle mb-0 points">
                <thead><tr><th>Point de vente</th><th>Adresse</th><th>Localité</th><th>Téléphone</th><th></th></tr></thead>
                <tbody>
                  @for (point of c.points_vente || []; track point.id || $index) {
                    <tr>
                      <td><strong>{{ point.nom || '—' }}</strong></td>
                      <td>{{ point.adresse || '—' }}</td>
                      <td>{{ place(point.commune, point.ville, point.province) }}</td>
                      <td class="text-nowrap">{{ point.telephone || '—' }}</td>
                      <td>@if (point.principal) { <em class="pill is-wait">Principal</em> }</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="5" class="text-center text-muted py-4">Aucun point de vente.</td></tr>
                  }
                </tbody>
              </table>
            </div>
          }
          @case ('documents') {
            <div class="list">
              @for (doc of c.documents || []; track doc.id || doc.type_code) {
                <div>
                  <div class="doc-name">
                    <strong>{{ doc.type_libelle || label(doc.type_code) }}</strong>
                    @if (doc.nom_fichier) { <small>{{ doc.nom_fichier }}</small> }
                    @if (doc.note) { <small>{{ doc.note }}</small> }
                  </div>
                  <div class="doc-side">
                    @if (doc.a_fichier) {
                      <button type="button" class="btn btn-outline-secondary btn-sm" [disabled]="previewBusy()" (click)="openPreview(doc)">
                        <i class="bi bi-eye me-1"></i>Voir
                      </button>
                    }
                    <em class="pill" [ngClass]="tone(doc.statut || (doc.a_fichier ? 'fourni' : 'a_fournir'))">
                      {{ label(doc.statut, doc.a_fichier ? 'Fourni' : 'À fournir') }}
                    </em>
                  </div>
                </div>
              } @empty { <p class="text-muted mb-0">Aucun document.</p> }
            </div>
          }
          @case ('workflow') {
            <div class="timeline">
              @for (event of c.workflow_historique || []; track event.id || $index) {
                <article>
                  <span></span>
                  <div>
                    <strong>{{ event.action || event.etape || 'Événement' }}</strong>
                    <small>{{ event.acteur || 'Système' }} · {{ (event.date | date:'dd/MM/yyyy HH:mm') || '—' }}</small>
                    @if (event.commentaire) { <p>{{ event.commentaire }}</p> }
                  </div>
                </article>
              } @empty { <p class="text-muted mb-0">Aucun historique.</p> }
            </div>
          }
        }
      </app-section-card>
    }
    @if (preview(); as file) {
      <div class="file-modal" role="dialog" aria-modal="true" aria-labelledby="doc-preview-title" (click)="closePreview()">
        <div class="file-dialog" (click)="$event.stopPropagation()">
          <header>
            <div>
              <strong id="doc-preview-title">{{ file.title }}</strong>
              <small>{{ file.name }}</small>
            </div>
            <button type="button" class="btn-close" aria-label="Fermer" (click)="closePreview()"></button>
          </header>
          <div class="file-stage">
            @if (file.kind === 'image') {
              <img [src]="file.url" [alt]="file.title" />
            } @else if (file.kind === 'pdf') {
              @if (previewUrl(); as src) {
                <iframe [src]="src" title="Aperçu du document"></iframe>
              }
            } @else {
              <p>Cet aperçu n’est pas disponible pour ce format.</p>
            }
          </div>
          <footer>
            <a class="btn btn-outline-secondary btn-sm" [href]="file.url" [attr.download]="file.name">Télécharger</a>
            <button type="button" class="btn btn-primary btn-sm" (click)="closePreview()">Fermer</button>
          </footer>
        </div>
      </div>
    }
  `,
  styles: `
    .summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.75rem;margin-bottom:1rem}
    .summary article,.details article{display:grid;align-content:start;gap:.15rem;border:1px solid var(--bs-border-color);border-radius:.65rem;padding:.85rem .9rem;background:var(--bs-body-bg);min-width:0}
    .summary span,.details span{font-size:.68rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--bs-secondary-color)}
    .summary strong,.details strong{font-size:.98rem;font-weight:650;line-height:1.35}
    .summary small,.details small,.doc-name small{color:var(--bs-secondary-color);font-size:.78rem}
    .summary a,.details a{color:inherit;text-decoration:none}
    .summary a:hover,.details a:hover{text-decoration:underline}
    .mono{font-variant-numeric:tabular-nums;letter-spacing:.01em}
    .meter{display:block;height:.28rem;margin-top:.45rem;border-radius:999px;background:#f0e7b0;overflow:hidden}
    .meter b{display:block;height:100%;background:#ffd500}
    .details{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.75rem}
    .span-2{grid-column:span 2}
    .tags{display:flex;flex-wrap:wrap;gap:.35rem;margin-top:.35rem}
    .pill{display:inline-flex;align-items:center;width:max-content;max-width:100%;border-radius:999px;padding:.18rem .55rem;font-size:.72rem;font-style:normal;font-weight:700;line-height:1.3}
    .pill.is-ok{background:#e7f6ec;color:#146c36}
    .pill.is-wait{background:#fff4c2;color:#6b5600}
    .pill.is-ko{background:#fdecea;color:#9b2c2c}
    .pill.is-muted{background:#f6f6f4;color:#4d4d4d;border:1px solid var(--bs-border-color)}
    .nav-link{color:var(--bs-secondary-color)}.nav-link.active{color:var(--bs-body-color);font-weight:600}
    .points th{font-size:.68rem;letter-spacing:.04em;text-transform:uppercase;color:var(--bs-secondary-color);white-space:nowrap}
    .list > div{display:flex;justify-content:space-between;align-items:center;gap:.75rem;padding:.75rem 0;border-bottom:1px solid var(--bs-border-color)}
    .doc-name{display:grid;gap:.05rem;min-width:0}
    .doc-name strong{font-size:.92rem}
    .doc-side{display:flex;align-items:center;gap:.65rem;flex:0 0 auto}
    .file-modal{position:fixed;inset:0;z-index:1080;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:1rem}
    .file-dialog{width:min(920px,100%);max-height:min(92vh,820px);background:var(--bs-body-bg);border-radius:.75rem;display:flex;flex-direction:column;overflow:hidden}
    .file-dialog header,.file-dialog footer{display:flex;align-items:center;justify-content:space-between;gap:.75rem;padding:.7rem .9rem}
    .file-dialog header{border-bottom:1px solid var(--bs-border-color)}
    .file-dialog header div{display:grid}
    .file-dialog header small{color:var(--bs-secondary-color)}
    .file-dialog footer{border-top:1px solid var(--bs-border-color);justify-content:flex-end}
    .file-stage{flex:1;min-height:240px;background:#f3f3f1;display:flex;align-items:center;justify-content:center}
    .file-stage img,.file-stage iframe{width:100%;height:min(68vh,640px);border:0;object-fit:contain;background:#fff}
    .file-stage p{margin:0;color:var(--bs-secondary-color)}
    .timeline article{display:flex;gap:.8rem}.timeline article>span{width:.65rem;height:.65rem;background:var(--bs-primary);border-radius:50%;margin-top:.3rem;flex:0 0 auto}.timeline article div{border-left:1px solid var(--bs-border-color);padding:0 0 1.2rem 1rem;display:grid}.timeline small{color:var(--bs-secondary-color)}.timeline p{margin:.2rem 0 0}
    @media(max-width:850px){.summary{grid-template-columns:1fr 1fr}}
    @media(max-width:640px){.details{grid-template-columns:1fr}.span-2{grid-column:auto}.list > div{align-items:flex-start;flex-direction:column}}
    @media(max-width:500px){.summary{grid-template-columns:1fr}}
  `,
})
export class OnboardingCandidatureDetailPageComponent implements OnInit, OnDestroy {
  private readonly service = inject(OnboardingService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly sanitizer = inject(DomSanitizer);
  readonly loading = signal(true);
  readonly deleting = signal(false);
  readonly previewBusy = signal(false);
  readonly preview = signal<DocPreview | null>(null);
  readonly previewUrl = computed<SafeResourceUrl | null>(() => {
    const file = this.preview();
    return file?.kind === 'pdf' ? this.sanitizer.bypassSecurityTrustResourceUrl(file.url) : null;
  });
  readonly item = signal<Candidature | null>(null);
  readonly activeTab = signal<DetailTab>('apercu');
  readonly isSuperAdmin = computed(() => this.auth.roleCode() === 'SUPER_ADMIN');
  readonly canTreat = computed(() => this.auth.canTreatCandidatures());
  readonly tabs: { key: DetailTab; label: string }[] = [
    { key: 'apercu', label: 'Aperçu' }, { key: 'entreprise', label: 'Entreprise' },
    { key: 'points', label: 'Points de vente' }, { key: 'documents', label: 'Documents' },
    { key: 'workflow', label: 'Historique' },
  ];

  async ngOnInit(): Promise<void> {
    try {
      this.item.set(await firstValueFrom(this.service.getCandidature(this.route.snapshot.paramMap.get('id')!)));
    } catch {
      this.toast.error('Impossible de charger la candidature.');
    } finally {
      this.loading.set(false);
    }
  }

  ngOnDestroy(): void {
    this.closePreview();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closePreview();
  }

  async openPreview(doc: CandidatureDocument): Promise<void> {
    const id = this.item()?.id;
    if (!id || !doc.a_fichier || this.previewBusy()) return;
    this.previewBusy.set(true);
    try {
      const blob = await firstValueFrom(this.service.downloadStaffDocument(id, doc.type_code));
      const name = doc.nom_fichier || doc.type_libelle || doc.type_code;
      const type = (blob.type || doc.content_type || '').toLowerCase();
      const kind = type.startsWith('image/')
        ? 'image'
        : type.includes('pdf') || name.toLowerCase().endsWith('.pdf')
          ? 'pdf'
          : 'other';
      this.closePreview();
      this.preview.set({
        title: doc.type_libelle || doc.type_code,
        name,
        kind,
        url: URL.createObjectURL(blob),
      });
    } catch {
      this.toast.error('Impossible d’ouvrir le document.');
    } finally {
      this.previewBusy.set(false);
    }
  }

  closePreview(): void {
    const current = this.preview();
    if (current) URL.revokeObjectURL(current.url);
    this.preview.set(null);
  }

  label(value: string | null | undefined, fallback = '—'): string {
    const raw = (value || '').trim();
    if (!raw) return fallback;
    const text = raw.replace(/[_-]+/g, ' ').toLocaleLowerCase('fr-FR');
    return text.charAt(0).toLocaleUpperCase('fr-FR') + text.slice(1);
  }

  tone(value: string | null | undefined): string {
    const key = (value || '').trim().toLocaleLowerCase('fr-FR');
    if (['approuvee', 'acceptee', 'valide', 'validé', 'fourni'].includes(key)) return 'is-ok';
    if (['rejetee', 'rejete', 'rejeté'].includes(key)) return 'is-ko';
    if (['en_cours', 'soumise', 'complement', 'complément'].includes(key)) return 'is-wait';
    return 'is-muted';
  }

  personName(c: Candidature): string {
    const name = `${c.representant?.prenom || ''} ${c.representant?.nom || ''}`.trim();
    return name || '—';
  }

  phone(c: Candidature): string {
    return (c.telephone || c.representant?.telephone || '').trim();
  }

  mail(c: Candidature): string {
    return (c.email || c.representant?.email || '').trim();
  }

  place(...parts: Array<string | null | undefined>): string {
    const text = parts.map((part) => (part || '').trim()).filter(Boolean).join(' · ');
    return text || '—';
  }

  async deleteCandidature(): Promise<void> {
    const c = this.item();
    const id = c?.id ?? this.route.snapshot.paramMap.get('id');
    if (!c || !id || this.deleting()) return;
    const ref = c.reference || `#${id}`;
    if (!confirm(`Supprimer définitivement la candidature ${ref} ? Cette action est irréversible.`)) {
      return;
    }
    this.deleting.set(true);
    try {
      await firstValueFrom(this.service.deleteCandidature(id));
      this.toast.success('Candidature supprimée.');
      await this.router.navigateByUrl('/onboarding/candidatures');
    } catch {
      this.toast.error('Impossible de supprimer la candidature.');
    } finally {
      this.deleting.set(false);
    }
  }
}
