import { CommonModule } from '@angular/common';
import { Component, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  Candidature,
  CandidatureDocument,
  OnboardingReferentiels,
} from '../../core/models/onboarding.models';
import { AppSettingsService } from '../../core/services/app-settings.service';
import { OnboardingService } from '../../core/services/onboarding.service';
import { ToastService } from '../../core/services/toast.service';

const MAX_FILE = 8 * 1024 * 1024;

interface PreviewState {
  typeCode: string;
  name: string;
  url: string;
  kind: 'image' | 'pdf';
  mode: 'confirm' | 'view';
  file?: File;
}

@Component({
  selector: 'app-onboarding-suivi',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <main class="track-shell">
      <header>
        <a routerLink="/devenir-distributeur" class="brand" aria-label="Flash OPS">
          <img [src]="logoUrl()" alt="Flash" class="brand-logo" />
          <span class="brand-name">FLASH OPS</span>
        </a>
      </header>
      <section class="track-card">
        <div class="track-title">
          <span class="text-muted small">Candidature distributeur</span>
          <h1>Suivre ma candidature</h1>
        </div>

        @if (loading()) {
          <p class="hint">Consultation du dossier…</p>
        } @else if (candidature(); as item) {
          <div class="result">
            <div class="result-head">
              <div>
                <span>Référence</span>
                <strong>{{ item.reference }}</strong>
              </div>
              <span class="status-pill" [class.is-ko]="isRejectedStatus(item.statut)" [class.is-ok]="isOkStatus(item.statut)">
                {{ pretty(item.statut, 'En traitement') }}
              </span>
            </div>
            <div class="progress-block">
              <div class="progress-meta">
                <span>{{ item.etape || 'Traitement du dossier' }}</span>
                <span>{{ item.progression || 0 }} %</span>
              </div>
              <div
                class="progress"
                role="progressbar"
                [attr.aria-valuenow]="item.progression || 0"
                aria-valuemin="0"
                aria-valuemax="100"
                [attr.aria-label]="item.etape || 'Traitement du dossier'"
              >
                <div class="progress-bar" [style.width.%]="item.progression || 0"></div>
              </div>
            </div>

            <h3>Récapitulatif de votre dossier</h3>
            <div class="recap">
              <div><span>Contact</span><strong>{{ item.email || '—' }} · {{ item.telephone || '—' }}</strong></div>
              <div>
                <span>Gérant</span>
                <strong>{{ personLabel(item) }}</strong>
              </div>
              <div><span>Entreprise</span><strong>{{ item.entreprise?.raison_sociale || '—' }}</strong></div>
              <div>
                <span>Lieu</span>
                <strong>{{ lieuLabel(item.entreprise?.province, item.entreprise?.ville, item.entreprise?.commune) }}</strong>
              </div>
              <div><span>Forme juridique</span><strong>{{ formeLabel(item.entreprise?.forme_juridique) }}</strong></div>
              <div><span>Soumise le</span><strong>{{ (item.soumis_le | date:'dd/MM/yyyy HH:mm') || '—' }}</strong></div>
            </div>

            <h3>Services demandés</h3>
            <ul class="chips">
              @for (code of item.services || []; track code) {
                <li>{{ serviceLabel(code) }}</li>
              } @empty {
                <li class="muted">Aucun service renseigné.</li>
              }
            </ul>

            <h3>Points de vente</h3>
            <div class="outlets">
              @for (pv of item.points_vente || []; track pv.id || $index) {
                <article>
                  <strong>{{ pv.nom || 'Point de vente' }} @if (pv.principal) { <em>Principal</em> }</strong>
                  <span>{{ pv.adresse || '—' }}</span>
                  <span>{{ lieuLabel(pv.province, pv.ville, pv.commune) }}</span>
                </article>
              } @empty {
                <p class="text-muted small mb-0">Aucun point de vente.</p>
              }
            </div>

            <h3>Documents</h3>
            @if (needsAction()) {
              <p class="action-note">
                Un ou plusieurs documents doivent être complétés ou redéposés. Choisissez un nouveau fichier ci-dessous.
              </p>
            }
            <div class="document-list">
              @for (doc of item.documents || []; track doc.id || doc.type_code) {
                <div class="document-row" [class.needs-action]="canReplace(doc)">
                  <div>
                    <span>{{ doc.type_libelle || doc.type_code }}</span>
                    <small [class.is-ok]="isOkDoc(doc)" [class.is-ko]="isRejectedDoc(doc)">
                      {{ docStatusLabel(doc) }}
                    </small>
                    @if (doc.note && isRejectedDoc(doc)) {
                      <em class="doc-note">Motif : {{ doc.note }}</em>
                    }
                    @if (doc.a_fichier && doc.nom_fichier) {
                      <button type="button" class="linkish" (click)="openDoc(doc)">{{ doc.nom_fichier }}</button>
                    }
                  </div>
                  <div class="doc-actions">
                    @if (canReplace(doc)) {
                      <label class="btn btn-outline-primary btn-sm mb-0">
                        {{ uploadingCode() === doc.type_code ? 'Envoi…' : (doc.a_fichier ? 'Remplacer' : 'Déposer') }}
                        <input
                          type="file"
                          hidden
                          accept="application/pdf,image/jpeg,image/png,image/webp,image/gif"
                          [disabled]="!!uploadingCode()"
                          (change)="pickDocument(doc, $event)"
                        />
                      </label>
                    } @else if (doc.a_fichier) {
                      <button type="button" class="btn btn-outline-secondary btn-sm" (click)="openDoc(doc)">Voir</button>
                    }
                  </div>
                </div>
              } @empty {
                <p class="text-muted small mb-0">Aucun document renseigné.</p>
              }
            </div>
          </div>
        } @else {
          <p class="hint">
            Le suivi de votre dossier se fait depuis le lien personnel envoyé par e-mail
            lorsque vous enregistrez un brouillon ou lorsque vous envoyez votre candidature.
          </p>
        }
      </section>
    </main>

    @if (preview(); as file) {
      <div class="file-modal" role="dialog" aria-modal="true" (click)="closePreview()">
        <div class="file-dialog" (click)="$event.stopPropagation()">
          <header>
            <strong>{{ file.name }}</strong>
            <button type="button" class="btn-close" aria-label="Fermer" [disabled]="!!uploadingCode()" (click)="closePreview()"></button>
          </header>
          <div class="file-stage">
            @if (file.kind === 'image') {
              <img [src]="file.url" [alt]="file.name" />
            } @else if (previewUrl(); as src) {
              <iframe [src]="src" title="Aperçu du document"></iframe>
            }
          </div>
          <footer>
            @if (file.mode === 'confirm') {
              <button type="button" class="btn btn-outline-secondary btn-sm" [disabled]="!!uploadingCode()" (click)="closePreview()">Annuler</button>
              <button type="button" class="btn btn-primary btn-sm" [disabled]="!!uploadingCode()" (click)="confirmUpload()">
                {{ uploadingCode() === file.typeCode ? 'Envoi…' : 'Valider et déposer' }}
              </button>
            } @else {
              <button type="button" class="btn btn-primary btn-sm" (click)="closePreview()">Fermer</button>
            }
          </footer>
        </div>
      </div>
    }
  `,
  styles: `
    :host { display:block; min-height:100vh; background:#f5f5f3; }
    .track-shell { max-width:860px; margin:auto; padding:.75rem .75rem 2rem; }
    header { margin-bottom:.75rem; }
    .brand { display:inline-flex; align-items:center; gap:.55rem; text-decoration:none; color:#191919; }
    .brand-logo { height:1.85rem; width:auto; display:block; object-fit:contain; }
    .brand-name { font-size:.92rem; font-weight:800; letter-spacing:.06em; line-height:1; }
    .track-card { background:var(--bs-body-bg); border:1px solid var(--bs-border-color); border-radius:.85rem; padding:1rem 1.1rem; box-shadow:0 8px 24px rgba(0,0,0,.05); }
    h1 { font-size:1.25rem; margin:.1rem 0 0; }
    h3 { font-size:.85rem; font-weight:700; margin:1rem 0 .35rem; }
    .hint { margin:.9rem 0 0; color:var(--bs-secondary-color); font-size:.92rem; line-height:1.45; }
    .result { margin-top:.9rem; }
    .result-head { display:flex; justify-content:space-between; align-items:flex-start; gap:.75rem; }
    .result-head span, .recap span, .outlets span { color:var(--bs-secondary-color); font-size:.72rem; }
    .result-head strong { display:block; font-size:1.05rem; margin-top:.1rem; }
    .status-pill { background:#fff4c2; color:#6b5600; border-radius:999px; padding:.22rem .6rem; font-size:.72rem; font-weight:700; white-space:nowrap; }
    .status-pill.is-ok { background:#e8f7ee; color:#146c36; }
    .status-pill.is-ko { background:#fdecea; color:#9b2c2c; }
    .progress-block { margin:.75rem 0 .15rem; }
    .progress-meta { display:flex; justify-content:space-between; gap:.75rem; font-size:.78rem; margin-bottom:.35rem; }
    .progress { height:.3rem; background:#f0e7b0; border-radius:999px; overflow:hidden; }
    .progress-bar { background:#ffd500 !important; transition:width .35s ease; }
    .recap { display:grid; grid-template-columns:1fr 1fr; gap:.55rem; }
    .recap div { border:1px solid var(--bs-border-color); border-radius:.5rem; padding:.55rem .7rem; display:grid; }
    .chips { list-style:none; margin:0; padding:0; display:flex; flex-wrap:wrap; gap:.35rem; }
    .chips li { background:#f5f5f3; border:1px solid var(--bs-border-color); border-radius:999px; padding:.2rem .55rem; font-size:.78rem; }
    .chips li.muted { background:transparent; border:0; color:var(--bs-secondary-color); padding-left:0; }
    .outlets { display:grid; gap:.45rem; }
    .outlets article { border:1px solid var(--bs-border-color); border-radius:.5rem; padding:.55rem .7rem; display:grid; gap:.15rem; }
    .outlets strong { font-size:.86rem; display:flex; gap:.4rem; align-items:center; }
    .outlets em { font-style:normal; font-size:.68rem; background:#fff4c2; color:#6b5600; border-radius:999px; padding:.1rem .4rem; font-weight:700; }
    .action-note { background:#fff7df; color:#6b5600; border-radius:.45rem; padding:.45rem .65rem; font-size:.82rem; margin:0 0 .55rem; }
    .document-list { display:grid; }
    .document-row { display:flex; justify-content:space-between; align-items:flex-start; gap:.75rem; padding:.55rem 0; border-bottom:1px solid var(--bs-border-color); }
    .document-row.needs-action { background:#fffdf5; margin:0 -.35rem; padding:.55rem .35rem; border-radius:.4rem; }
    .document-row span { display:block; font-size:.85rem; font-weight:600; }
    .document-row small { display:block; color:var(--bs-secondary-color); font-size:.75rem; margin-top:.1rem; }
    .document-row small.is-ok { color:#146c36; font-weight:600; }
    .document-row small.is-ko { color:#9b2c2c; font-weight:600; }
    .doc-note { display:block; font-size:.75rem; color:#9b2c2c; margin-top:.15rem; font-style:normal; }
    .linkish { display:block; border:0; background:transparent; color:#0d6efd; padding:0; margin-top:.15rem; font-size:.75rem; text-align:left; }
    .doc-actions { display:flex; align-items:center; gap:.5rem; flex-shrink:0; }
    .file-modal { position:fixed; inset:0; z-index:1080; background:rgba(0,0,0,.55); display:flex; align-items:center; justify-content:center; padding:1rem; }
    .file-dialog { width:min(920px, 100%); max-height:min(92vh, 820px); background:#fff; border-radius:.75rem; display:flex; flex-direction:column; overflow:hidden; }
    .file-dialog header, .file-dialog footer { display:flex; align-items:center; justify-content:space-between; gap:.5rem; padding:.65rem .85rem; }
    .file-dialog header { border-bottom:1px solid var(--bs-border-color); }
    .file-dialog footer { border-top:1px solid var(--bs-border-color); justify-content:flex-end; }
    .file-stage { flex:1; min-height:240px; background:#f3f3f1; display:flex; align-items:center; justify-content:center; }
    .file-stage img, .file-stage iframe { width:100%; height:min(68vh, 640px); border:0; object-fit:contain; background:#fff; }
    @media (prefers-reduced-motion: reduce) { .progress-bar { transition:none; } }
    @media (max-width:650px) {
      .recap, .document-row { grid-template-columns:1fr; display:grid; }
      .doc-actions { justify-content:flex-start; }
    }
  `,
})
export class OnboardingSuiviPageComponent implements OnInit {
  private readonly service = inject(OnboardingService);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);
  private readonly appSettings = inject(AppSettingsService);
  private readonly sanitizer = inject(DomSanitizer);

  readonly logoUrl = computed(
    () => this.appSettings.settings().logo_light || '/branding/logo-light1.png'
  );
  readonly loading = signal(false);
  readonly candidature = signal<Candidature | null>(null);
  readonly uploadingCode = signal<string | null>(null);
  readonly refs = signal<OnboardingReferentiels>({});
  readonly preview = signal<PreviewState | null>(null);
  readonly previewUrl = computed<SafeResourceUrl | null>(() => {
    const current = this.preview();
    return current?.kind === 'pdf'
      ? this.sanitizer.bypassSecurityTrustResourceUrl(current.url)
      : null;
  });

  private jeton = '';

  ngOnInit(): void {
    void this.loadRefs();
    const pathToken = (this.route.snapshot.paramMap.get('jeton') || '').trim();
    const queryToken = (this.route.snapshot.queryParamMap.get('jeton') || '').trim();
    const reference = (this.route.snapshot.queryParamMap.get('reference') || '').trim();
    if (pathToken) {
      void this.openToken(pathToken);
      return;
    }
    if (reference && queryToken) void this.openLegacy(reference, queryToken);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closePreview();
  }

  pretty(value: string | null | undefined, fallback: string): string {
    const raw = (value || '').trim();
    if (!raw) return fallback;
    const text = raw.replace(/[_-]+/g, ' ').toLocaleLowerCase('fr-FR');
    return text.charAt(0).toLocaleUpperCase('fr-FR') + text.slice(1);
  }

  isOkStatus(statut: string | null | undefined): boolean {
    const key = (statut || '').trim().toLocaleLowerCase('fr-FR');
    return key === 'acceptee' || key === 'approuvee' || key === 'validee';
  }

  isRejectedStatus(statut: string | null | undefined): boolean {
    const key = (statut || '').trim().toLocaleLowerCase('fr-FR');
    return key === 'rejetee' || key === 'rejete' || key === 'rejeté';
  }

  isOkDoc(doc: CandidatureDocument): boolean {
    const key = (doc.statut || '').trim().toLocaleLowerCase('fr-FR');
    return key === 'conforme' || key === 'valide' || key === 'validé' || key === 'fourni';
  }

  isRejectedDoc(doc: CandidatureDocument): boolean {
    const key = (doc.statut || '').trim().toLocaleLowerCase('fr-FR');
    return key === 'non_conforme' || key === 'rejete' || key === 'rejeté';
  }

  canReplace(doc: CandidatureDocument): boolean {
    const item = this.candidature();
    if (!item?.id || !this.jeton) return false;
    const admin = (item.statut || '').trim().toLocaleLowerCase('fr-FR');
    if (admin === 'rejetee' || admin === 'acceptee' || admin === 'approuvee') return false;
    if (admin === 'brouillon') return true;
    const key = (doc.statut || '').trim().toLocaleLowerCase('fr-FR');
    if (key === 'conforme' || key === 'valide' || key === 'validé') return false;
    if (
      key === 'non_conforme' ||
      key === 'non_fourni' ||
      key === 'a_fournir' ||
      key === 'à fournir' ||
      !doc.a_fichier
    ) {
      return true;
    }
    return admin === 'complement' || admin === 'complément';
  }

  needsAction(): boolean {
    return (this.candidature()?.documents || []).some((doc) => this.canReplace(doc));
  }

  docStatusLabel(doc: CandidatureDocument): string {
    if (this.isRejectedDoc(doc)) return 'Rejeté — à redéposer';
    if (!doc.a_fichier) return 'À fournir';
    const key = (doc.statut || '').trim().toLocaleLowerCase('fr-FR');
    if (key === 'conforme' || key === 'valide' || key === 'validé') return 'Validé';
    if (key === 'fourni') return 'Fourni — en contrôle';
    return this.pretty(doc.statut, 'À fournir');
  }

  personLabel(item: Candidature): string {
    const prenom = item.representant?.prenom?.trim() || '';
    const nom = item.representant?.nom?.trim() || '';
    const full = `${prenom} ${nom}`.trim();
    return full || '—';
  }

  lieuLabel(
    province?: string | null,
    ville?: string | null,
    commune?: string | null
  ): string {
    return [province, ville, commune].map((v) => (v || '').trim()).filter(Boolean).join(' · ') || '—';
  }

  formeLabel(code?: string | null): string {
    const key = (code || '').trim();
    if (!key) return '—';
    const hit = (this.refs().formes_juridiques || []).find((item) => item.code === key);
    return hit?.libelle || key;
  }

  serviceLabel(code: string): string {
    const hit = (this.refs().services || []).find((item) => item.code === code);
    return hit?.libelle || code;
  }

  pickDocument(doc: CandidatureDocument, event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!this.candidature()?.id || !this.jeton) return;
    if (file.size > MAX_FILE) {
      this.toast.error('Fichier trop volumineux (8 Mo max).');
      return;
    }
    const okType = file.type === 'application/pdf' || file.type.startsWith('image/');
    if (!okType) {
      this.toast.error('Format accepté : PDF ou image.');
      return;
    }
    const kind = file.type.startsWith('image/') ? 'image' : 'pdf';
    this.closePreview();
    this.preview.set({
      typeCode: doc.type_code,
      name: file.name || doc.type_libelle || doc.type_code,
      url: URL.createObjectURL(file),
      kind,
      mode: 'confirm',
      file,
    });
  }

  async confirmUpload(): Promise<void> {
    const staged = this.preview();
    const item = this.candidature();
    if (!staged?.file || staged.mode !== 'confirm' || !item?.id || !this.jeton) return;
    this.uploadingCode.set(staged.typeCode);
    try {
      const uploaded = await firstValueFrom(
        this.service.uploadDocument(item.id, staged.typeCode, staged.file, this.jeton)
      );
      const next = structuredClone(item);
      next.documents = (next.documents || []).map((row) =>
        row.type_code === staged.typeCode
          ? {
              ...row,
              ...uploaded,
              a_fichier: true,
              statut: uploaded.statut || 'fourni',
              note: uploaded.note || undefined,
            }
          : row
      );
      this.candidature.set(next);
      this.closePreview(true);
      this.toast.success('Document déposé. Merci, nous le contrôlerons.');
    } catch {
      this.toast.error('Impossible de déposer ce document.');
    } finally {
      this.uploadingCode.set(null);
    }
  }

  async openDoc(doc: CandidatureDocument): Promise<void> {
    const item = this.candidature();
    if (!item?.id || !this.jeton || !doc.a_fichier) return;
    try {
      const blob = await firstValueFrom(
        this.service.downloadDocument(item.id, doc.type_code, this.jeton)
      );
      const kind = (blob.type || '').startsWith('image/') ? 'image' : 'pdf';
      this.closePreview();
      this.preview.set({
        typeCode: doc.type_code,
        name: doc.nom_fichier || doc.type_libelle || doc.type_code,
        url: URL.createObjectURL(blob),
        kind,
        mode: 'view',
      });
    } catch {
      this.toast.error('Impossible d’ouvrir le document.');
    }
  }

  closePreview(force = false): void {
    if (this.uploadingCode() && !force) return;
    const current = this.preview();
    if (current?.url) URL.revokeObjectURL(current.url);
    this.preview.set(null);
  }

  private async loadRefs(): Promise<void> {
    try {
      this.refs.set((await firstValueFrom(this.service.referentiels())) || {});
    } catch {
      this.refs.set({});
    }
  }

  private async openToken(jeton: string): Promise<void> {
    this.jeton = jeton;
    this.loading.set(true);
    try {
      this.candidature.set(await firstValueFrom(this.service.trackByToken(jeton)));
    } catch {
      this.candidature.set(null);
      this.toast.error('Ce lien de suivi est invalide.');
    } finally {
      this.loading.set(false);
    }
  }

  private async openLegacy(reference: string, jeton: string): Promise<void> {
    this.jeton = jeton;
    this.loading.set(true);
    try {
      this.candidature.set(await firstValueFrom(this.service.track(reference, jeton)));
    } catch {
      this.candidature.set(null);
      this.toast.error('Ce lien de suivi est invalide.');
    } finally {
      this.loading.set(false);
    }
  }
}
