import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  Candidature,
  OnboardingFormDefinition,
  OnboardingOption,
  OnboardingReferentiels,
  OnboardingReglages,
  WorkflowDefinition,
} from '../../core/models/onboarding.models';
import { AuthService } from '../../core/services/auth.service';
import { OnboardingService } from '../../core/services/onboarding.service';
import { ToastService } from '../../core/services/toast.service';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SectionCardComponent } from '../../shared/components/section-card/section-card.component';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';

type AdminTab = 'reglages' | 'referentiels' | 'workflows' | 'indicateurs';

@Component({
  selector: 'app-onboarding-admin',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, PageHeaderComponent, SectionCardComponent, SkeletonComponent],
  template: `
    <app-page-header title="Administration onboarding" subtitle="Réglages, référentiels, workflows et indicateurs" />
    <nav class="nav nav-tabs mb-3">
      <button type="button" class="nav-link" [class.active]="tab() === 'reglages'" (click)="tab.set('reglages')">Réglages</button>
      <button type="button" class="nav-link" [class.active]="tab() === 'referentiels'" (click)="tab.set('referentiels')">Référentiels</button>
      <button type="button" class="nav-link" [class.active]="tab() === 'workflows'" (click)="tab.set('workflows')">Workflows</button>
      <button type="button" class="nav-link" [class.active]="tab() === 'indicateurs'" (click)="tab.set('indicateurs')">Indicateurs</button>
    </nav>
    @if (loading()) { <app-section-card><app-skeleton type="table" [rows]="6" [cols]="4" /></app-section-card> }
    @else {
      @switch (tab()) {
        @case ('reglages') {
          <app-section-card title="Notifications" subtitle="Contrôle global des e-mails d’avancement">
            <label class="check">
              <input type="checkbox" [(ngModel)]="mailChaqueEtape" [disabled]="savingReglages()" (change)="saveMailSetting()" />
              Envoyer un e-mail à chaque étape / action
            </label>
            <p class="hint">Si la case est décochée, aucun mail n’est envoyé lors des transitions d’étape, actions workflow ou rejet de document. Les mails de brouillon / soumission restent actifs.</p>
          </app-section-card>
          <app-section-card title="Formulaire public" subtitle="Schéma dynamique Formly + workflows liés">
            <p class="mb-2">
              Formulaire actif :
              <strong>{{ reglages()?.formulaire_libelle || '—' }}</strong>
              <small class="text-muted font-monospace ms-1">{{ reglages()?.formulaire_code || '' }}</small>
            </p>
            <div class="d-flex flex-wrap gap-2">
              <a routerLink="/onboarding/formulaires" class="btn btn-primary btn-sm">Ouvrir le gestionnaire de formulaires</a>
              <a routerLink="/onboarding/workflows" class="btn btn-outline-secondary btn-sm">Concepteur de workflows</a>
            </div>
            @if (forms().length) {
              <label class="mt-3">Formulaire utilisé par le parcours public
                <select class="form-select form-select-sm" [(ngModel)]="formulaireActifId" [disabled]="savingReglages()" (ngModelChange)="saveActiveForm()">
                  @for (form of forms(); track form.id) {
                    <option [ngValue]="form.id">{{ form.libelle }} ({{ form.code }})</option>
                  }
                </select>
              </label>
            }
          </app-section-card>
        }
        @case ('referentiels') {
          @for (group of referenceGroups(); track group.key) {
            <app-section-card [title]="label(group.key)" [subtitle]="group.items.length + ' élément(s)'" [noPadding]="true">
              <div class="table-responsive"><table class="table table-sm mb-0"><thead><tr><th>Code</th><th>Libellé</th><th>Famille</th><th>État</th></tr></thead>
                <tbody>@for (item of group.items; track item.id || item.code) {
                  <tr><td class="font-monospace">{{ item.code }}</td><td>{{ item.libelle }}</td><td>{{ item.famille || '—' }}</td><td>{{ item.actif === false ? 'Inactif' : 'Actif' }}</td></tr>
                }</tbody></table></div>
            </app-section-card>
          } @empty { <app-section-card><p class="text-muted mb-0">Aucun référentiel disponible.</p></app-section-card> }
        }
        @case ('workflows') {
          <app-section-card title="Définitions et versions" subtitle="La conception se fait dans le module Workflows. L’attache au formulaire se gère dans le gestionnaire de formulaires.">
            <div class="d-flex flex-wrap gap-2 mb-3">
              <a routerLink="/onboarding/workflows" class="btn btn-primary btn-sm">Ouvrir le concepteur</a>
              <a routerLink="/onboarding/formulaires" class="btn btn-outline-secondary btn-sm">Attacher aux formulaires</a>
            </div>
          </app-section-card>
          <app-section-card title="Versions publiées" [noPadding]="true">
            <div class="table-responsive"><table class="table table-sm align-middle mb-0"><thead><tr><th>Workflow</th><th>Version</th><th>Statut</th><th>Nœuds</th><th>Mise à jour</th></tr></thead>
              <tbody>@for (workflow of workflows(); track workflow.id) {
                <tr><td><strong>{{ workflow.libelle }}</strong><small class="d-block text-muted font-monospace">{{ workflow.code }}</small></td><td>v{{ workflow.version || 1 }}</td><td><span class="badge text-bg-light border">{{ workflow.statut || '—' }}</span></td><td>{{ (workflow.nodes || []).length }}<small class="d-block text-muted">{{ nodeLabels(workflow) }}</small></td><td>{{ (workflow.updated_at | date:'dd/MM/yyyy') || '—' }}</td></tr>
              } @empty { <tr><td colspan="5" class="text-center text-muted py-4">Aucun workflow disponible.</td></tr> }</tbody>
            </table></div>
          </app-section-card>
        }
        @case ('indicateurs') {
          <div class="kpis">
            <article><span>Total</span><strong>{{ candidatures().length }}</strong></article>
            <article><span>Soumises</span><strong>{{ countStatus('SOUMISE') }}</strong></article>
            <article><span>En cours</span><strong>{{ countStatus('EN_COURS') }}</strong></article>
            <article><span>Acceptées</span><strong>{{ countStatus('ACCEPTEE') }}</strong></article>
            <article><span>Rejetées</span><strong>{{ countStatus('REJETEE') }}</strong></article>
          </div>
          <app-section-card title="Répartition par statut" subtitle="Comptage simple sur les candidatures chargées">
            @for (entry of statusCounts(); track entry.status) {
              <div class="status-row"><span>{{ entry.status }}</span><strong>{{ entry.count }}</strong></div>
            } @empty { <p class="text-muted mb-0">Aucune donnée.</p> }
          </app-section-card>
        }
      }
    }
  `,
  styles: `
    .nav-link{color:var(--bs-secondary-color)}.nav-link.active{font-weight:600;color:var(--bs-body-color)}th{font-size:.75rem;text-transform:uppercase;color:var(--bs-secondary-color)}td{padding:.65rem .75rem}
    .kpis{display:grid;grid-template-columns:repeat(5,1fr);gap:.75rem;margin-bottom:1rem}.kpis article{display:grid;background:var(--bs-body-bg);border:1px solid var(--bs-border-color);border-radius:.65rem;padding:1rem}.kpis span{font-size:.75rem;color:var(--bs-secondary-color)}.kpis strong{font-size:1.75rem}.status-row{display:flex;justify-content:space-between;border-bottom:1px solid var(--bs-border-color);padding:.65rem 0}
    .check{display:flex;align-items:flex-start;gap:.55rem;font-weight:650;margin:0}
    .hint{margin:.65rem 0 0;color:var(--bs-secondary-color);font-size:.85rem}
    @media(max-width:850px){.kpis{grid-template-columns:repeat(2,1fr)}}
  `,
})
export class OnboardingAdminPageComponent implements OnInit {
  private readonly service = inject(OnboardingService);
  readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  readonly tab = signal<AdminTab>('reglages');
  readonly loading = signal(true);
  readonly savingReglages = signal(false);
  readonly references = signal<OnboardingReferentiels>({});
  readonly workflows = signal<WorkflowDefinition[]>([]);
  readonly candidatures = signal<Candidature[]>([]);
  readonly reglages = signal<OnboardingReglages | null>(null);
  readonly forms = signal<OnboardingFormDefinition[]>([]);
  mailChaqueEtape = true;
  formulaireActifId: number | null = null;
  readonly referenceGroups = computed(() =>
    Object.entries(this.references())
      .filter((entry): entry is [string, OnboardingOption[]] => Array.isArray(entry[1]))
      .map(([key, items]) => ({ key, items }))
  );
  readonly statusCounts = computed(() => {
    const counts = new Map<string, number>();
    this.candidatures().forEach((item) => counts.set(item.statut || 'NON RENSEIGNÉ', (counts.get(item.statut || 'NON RENSEIGNÉ') || 0) + 1));
    return [...counts.entries()].map(([status, count]) => ({ status, count }));
  });

  async ngOnInit(): Promise<void> {
    try {
      const [references, workflows, candidatures, reglages, forms] = await Promise.all([
        firstValueFrom(this.service.referentiels()),
        firstValueFrom(this.service.listWorkflows()).catch(() => []),
        firstValueFrom(this.service.listCandidatures({ page: 1, size: 1000 })).catch(() => ({ items: [], total: 0 })),
        firstValueFrom(this.service.getReglages()).catch(() => null),
        firstValueFrom(this.service.listForms()).catch(() => []),
      ]);
      this.references.set(references || {});
      this.workflows.set(workflows || []);
      this.candidatures.set(candidatures.items || []);
      this.forms.set(forms || []);
      if (reglages) {
        this.reglages.set(reglages);
        this.mailChaqueEtape = !!reglages.mail_chaque_etape;
        this.formulaireActifId = reglages.formulaire_actif_id ?? null;
      }
    } catch {
      this.toast.error('Impossible de charger l’administration onboarding.');
    } finally {
      this.loading.set(false);
    }
  }

  async saveMailSetting(): Promise<void> {
    if (this.savingReglages()) return;
    this.savingReglages.set(true);
    try {
      const next = await firstValueFrom(
        this.service.saveReglages({
          mail_chaque_etape: this.mailChaqueEtape,
          formulaire_actif_id: this.formulaireActifId,
        })
      );
      this.reglages.set(next);
      this.toast.success(this.mailChaqueEtape ? 'E-mails d’étape activés.' : 'E-mails d’étape désactivés.');
    } catch {
      this.toast.error('Impossible d’enregistrer le réglage mail.');
      this.mailChaqueEtape = !!this.reglages()?.mail_chaque_etape;
    } finally {
      this.savingReglages.set(false);
    }
  }

  async saveActiveForm(): Promise<void> {
    if (this.savingReglages()) return;
    this.savingReglages.set(true);
    try {
      const next = await firstValueFrom(
        this.service.saveReglages({
          mail_chaque_etape: this.mailChaqueEtape,
          formulaire_actif_id: this.formulaireActifId,
        })
      );
      this.reglages.set(next);
      this.toast.success('Formulaire actif mis à jour.');
    } catch {
      this.toast.error('Impossible de changer le formulaire actif.');
      this.formulaireActifId = this.reglages()?.formulaire_actif_id ?? null;
    } finally {
      this.savingReglages.set(false);
    }
  }

  label(key: string): string { return key.replaceAll('_', ' ').replace(/^\w/, (letter) => letter.toUpperCase()); }
  nodeLabels(workflow: WorkflowDefinition): string { return (workflow.nodes || []).map((node) => node.libelle).join(' · ') || '—'; }
  countStatus(status: string): number { return this.candidatures().filter((item) => item.statut === status).length; }
}
