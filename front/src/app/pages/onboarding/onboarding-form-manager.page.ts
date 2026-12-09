import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { FormlyFieldConfig, FormlyModule } from '@ngx-formly/core';
import { FormlyBootstrapModule } from '@ngx-formly/bootstrap';
import { firstValueFrom } from 'rxjs';
import {
  OnboardingFormDefinition,
  OnboardingFormField,
  OnboardingFormSchema,
  OnboardingFormStep,
  OnboardingFormWorkflowLink,
  WorkflowDefinition,
} from '../../core/models/onboarding.models';
import { OnboardingService } from '../../core/services/onboarding.service';
import { ToastService } from '../../core/services/toast.service';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SectionCardComponent } from '../../shared/components/section-card/section-card.component';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import { toFormlyFields } from './onboarding-formly.util';

const FIELD_TYPES = [
  { value: 'input', label: 'Texte' },
  { value: 'email', label: 'E-mail' },
  { value: 'tel', label: 'Téléphone' },
  { value: 'textarea', label: 'Zone de texte' },
  { value: 'select', label: 'Liste' },
  { value: 'geo-cascade', label: 'Localisation (geo)' },
  { value: 'services-choice', label: 'Services' },
  { value: 'outlets-array', label: 'Points de vente' },
  { value: 'documents-upload', label: 'Documents (fichiers)' },
  { value: 'recap', label: 'Récapitulatif' },
];

@Component({
  selector: 'app-onboarding-form-manager',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    RouterLink,
    FormlyModule,
    FormlyBootstrapModule,
    PageHeaderComponent,
    SectionCardComponent,
    SkeletonComponent,
  ],
  template: `
    <app-page-header title="Gestionnaire de formulaires" subtitle="Schéma dynamique (Formly) et workflows liés">
      <div actions class="d-flex flex-wrap gap-2">
        <a routerLink="/onboarding/admin" class="btn btn-outline-secondary btn-sm">Retour admin</a>
        <button type="button" class="btn btn-primary btn-sm" [disabled]="saving()" (click)="save()">
          {{ saving() ? 'Enregistrement…' : 'Enregistrer' }}
        </button>
      </div>
    </app-page-header>

    @if (loading()) {
      <app-section-card><app-skeleton type="text" [rows]="8" /></app-section-card>
    } @else if (form(); as current) {
      <div class="layout">
        <div>
          <app-section-card title="Fiche formulaire">
            <div class="grid2">
              <label>Code<input class="form-control" [(ngModel)]="draftCode" [disabled]="true" /></label>
              <label>Libellé<input class="form-control" [(ngModel)]="draftLibelle" /></label>
            </div>
            <label>Description<textarea class="form-control" rows="2" [(ngModel)]="draftDescription"></textarea></label>
            <label class="check"><input type="checkbox" [(ngModel)]="draftActif" /> Formulaire actif</label>
          </app-section-card>

          <app-section-card title="Étapes du formulaire" subtitle="Ordre = parcours public">
            <div class="d-flex flex-wrap gap-2 mb-3">
              <button type="button" class="btn btn-outline-primary btn-sm" (click)="addStep()">Ajouter une étape</button>
            </div>
            @for (step of steps(); track step.key; let i = $index) {
              <article class="step" [class.on]="selectedStep() === i">
                <header>
                  <button type="button" class="linkish" (click)="selectStep(i)">
                    <strong>{{ step.label || 'Étape' }}</strong>
                    <small>{{ step.key }} · {{ (step.fields || []).length }} champ(s)</small>
                  </button>
                  <div class="ops">
                    <button type="button" class="btn btn-outline-secondary btn-sm" [disabled]="i === 0" (click)="moveStep(i, -1)">↑</button>
                    <button type="button" class="btn btn-outline-secondary btn-sm" [disabled]="i === steps().length - 1" (click)="moveStep(i, 1)">↓</button>
                    <button type="button" class="btn btn-outline-danger btn-sm" (click)="removeStep(i)">Suppr.</button>
                  </div>
                </header>
                @if (selectedStep() === i) {
                  <div class="step-body">
                    <div class="grid2">
                      <label>Clé<input class="form-control form-control-sm" [(ngModel)]="step.key" /></label>
                      <label>Libellé<input class="form-control form-control-sm" [(ngModel)]="step.label" (ngModelChange)="refreshPreview()" /></label>
                    </div>
                    <div class="fields">
                      @for (field of step.fields || []; track $index; let fi = $index) {
                        <div class="field">
                          <div class="grid3">
                            <label>Clé<input class="form-control form-control-sm" [(ngModel)]="field.key" (ngModelChange)="refreshPreview()" /></label>
                            <label>Libellé<input class="form-control form-control-sm" [(ngModel)]="field.label" (ngModelChange)="refreshPreview()" /></label>
                            <label>Type
                              <select class="form-select form-select-sm" [(ngModel)]="field.type" (ngModelChange)="refreshPreview()">
                                @for (t of fieldTypes; track t.value) {
                                  <option [value]="t.value">{{ t.label }}</option>
                                }
                              </select>
                            </label>
                          </div>
                          <div class="field-ops">
                            <label class="check"><input type="checkbox" [(ngModel)]="field.required" (ngModelChange)="refreshPreview()" /> Obligatoire</label>
                            <button type="button" class="btn btn-outline-danger btn-sm" (click)="removeField(i, fi)">Retirer</button>
                          </div>
                        </div>
                      }
                    </div>
                    <button type="button" class="btn btn-outline-secondary btn-sm" (click)="addField(i)">Ajouter un champ</button>
                  </div>
                }
              </article>
            }
          </app-section-card>

          <app-section-card title="Workflows attachés" subtitle="Le workflow principal démarre à la soumission">
            @for (wf of availableWorkflows(); track wf.id) {
              <label class="wf">
                <input type="checkbox" [checked]="isAttached(wf.id)" (change)="toggleWorkflow(wf)" />
                <span>
                  <strong>{{ wf.libelle }}</strong>
                  <small>{{ wf.code }} · {{ wf.type_dossier || '—' }}</small>
                </span>
                @if (isAttached(wf.id)) {
                  <label class="check ms-auto">
                    <input type="radio" name="principal" [checked]="isPrincipal(wf.id)" (change)="setPrincipal(wf.id)" />
                    Principal
                  </label>
                }
              </label>
            } @empty {
              <p class="text-muted mb-0">Aucun workflow publié.</p>
            }
          </app-section-card>
        </div>

        <aside>
          <app-section-card [title]="'Aperçu · ' + (previewStepLabel() || 'Étape')" subtitle="Rendu Formly / Bootstrap">
            <div class="preview-nav">
              @for (step of steps(); track step.key; let i = $index) {
                <button type="button" class="btn btn-sm" [class.btn-dark]="previewStep() === i" [class.btn-outline-secondary]="previewStep() !== i" (click)="previewStep.set(i); refreshPreview()">
                  {{ step.label }}
                </button>
              }
            </div>
            <form [formGroup]="previewForm" class="preview-form">
              <formly-form [form]="previewForm" [fields]="previewFields()" [model]="previewModel" />
            </form>
            <p class="hint">Les types spéciaux (documents, points de vente, geo, services, récap) restent gérés par les composants métier du parcours public, avec prévisualisation fichier inchangée.</p>
          </app-section-card>
        </aside>
      </div>
    }
  `,
  styles: `
    .layout{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(280px,.9fr);gap:1rem;align-items:start}
    .grid2,.grid3{display:grid;gap:.65rem}.grid2{grid-template-columns:1fr 1fr}.grid3{grid-template-columns:1.1fr 1.2fr .9fr}
    label{display:grid;gap:.28rem;font-size:.78rem;font-weight:650;margin:0 0 .75rem}
    .check{display:flex;align-items:center;gap:.45rem;font-weight:600;margin:0}
    .step{border:1px solid var(--bs-border-color);border-radius:.65rem;margin-bottom:.65rem;overflow:hidden;background:var(--bs-body-bg)}
    .step.on{border-color:#191919}
    .step header{display:flex;justify-content:space-between;gap:.75rem;padding:.65rem .8rem;align-items:center}
    .linkish{border:0;background:transparent;text-align:left;padding:0;display:grid}.linkish small{color:var(--bs-secondary-color)}
    .ops{display:flex;gap:.35rem;flex:0 0 auto}
    .step-body{padding:0 .8rem .8rem;border-top:1px solid var(--bs-border-color)}
    .field{border:1px dashed var(--bs-border-color);border-radius:.5rem;padding:.65rem;margin:.65rem 0}
    .field-ops{display:flex;justify-content:space-between;align-items:center;gap:.5rem;margin-top:.35rem}
    .wf{display:flex;align-items:center;gap:.65rem;padding:.55rem 0;border-bottom:1px solid var(--bs-border-color)}
    .wf span{display:grid}.wf small{color:var(--bs-secondary-color)}
    .preview-nav{display:flex;flex-wrap:wrap;gap:.35rem;margin-bottom:.75rem}
    .preview-form{border:1px solid var(--bs-border-color);border-radius:.65rem;padding:.85rem;background:#fafaf8;min-height:160px}
    .hint{margin:.75rem 0 0;color:var(--bs-secondary-color);font-size:.78rem}
    @media(max-width:980px){.layout{grid-template-columns:1fr}.grid3{grid-template-columns:1fr}}
  `,
})
export class OnboardingFormManagerPageComponent implements OnInit {
  private readonly service = inject(OnboardingService);
  private readonly toast = inject(ToastService);

  readonly fieldTypes = FIELD_TYPES;
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly form = signal<OnboardingFormDefinition | null>(null);
  readonly steps = signal<OnboardingFormStep[]>([]);
  readonly selectedStep = signal(0);
  readonly previewStep = signal(0);
  readonly availableWorkflows = signal<WorkflowDefinition[]>([]);
  readonly attached = signal<OnboardingFormWorkflowLink[]>([]);
  readonly previewFields = signal<FormlyFieldConfig[]>([]);
  readonly previewForm = new FormGroup({});
  previewModel: Record<string, unknown> = {};

  draftCode = '';
  draftLibelle = '';
  draftDescription = '';
  draftActif = true;

  readonly previewStepLabel = computed(() => this.steps()[this.previewStep()]?.label || '');

  async ngOnInit(): Promise<void> {
    try {
      const [forms, workflows] = await Promise.all([
        firstValueFrom(this.service.listForms()),
        firstValueFrom(this.service.listWorkflows()).catch(() => [] as WorkflowDefinition[]),
      ]);
      this.availableWorkflows.set(workflows || []);
      const current = (forms || [])[0];
      if (!current) {
        this.toast.error('Aucun formulaire à éditer.');
        return;
      }
      const detail = await firstValueFrom(this.service.getForm(current.id));
      this.applyForm(detail);
    } catch {
      this.toast.error('Impossible de charger le gestionnaire de formulaires.');
    } finally {
      this.loading.set(false);
    }
  }

  selectStep(index: number): void {
    this.selectedStep.set(index);
    this.previewStep.set(index);
    this.refreshPreview();
  }

  addStep(): void {
    const key = `etape_${this.steps().length + 1}`;
    this.steps.update((items) => [...items, { key, label: 'Nouvelle étape', fields: [] }]);
    this.selectStep(this.steps().length - 1);
  }

  removeStep(index: number): void {
    if (!confirm('Supprimer cette étape ?')) return;
    this.steps.update((items) => items.filter((_, i) => i !== index));
    this.selectedStep.set(Math.max(0, Math.min(index, this.steps().length - 1)));
    this.previewStep.set(this.selectedStep());
    this.refreshPreview();
  }

  moveStep(index: number, delta: number): void {
    const target = index + delta;
    const items = [...this.steps()];
    if (target < 0 || target >= items.length) return;
    const [row] = items.splice(index, 1);
    items.splice(target, 0, row);
    this.steps.set(items);
    this.selectedStep.set(target);
    this.previewStep.set(target);
    this.refreshPreview();
  }

  addField(stepIndex: number): void {
    this.steps.update((items) => {
      const next = items.map((step, i) => {
        if (i !== stepIndex) return step;
        const fields = [...(step.fields || [])];
        fields.push({ key: `champ_${fields.length + 1}`, type: 'input', label: 'Nouveau champ', required: false, className: 'col-md-6' });
        return { ...step, fields };
      });
      return next;
    });
    this.refreshPreview();
  }

  removeField(stepIndex: number, fieldIndex: number): void {
    this.steps.update((items) =>
      items.map((step, i) =>
        i !== stepIndex
          ? step
          : { ...step, fields: (step.fields || []).filter((_, fi) => fi !== fieldIndex) }
      )
    );
    this.refreshPreview();
  }

  isAttached(id: number | string): boolean {
    return this.attached().some((item) => String(item.workflow_definition_id) === String(id));
  }

  isPrincipal(id: number | string): boolean {
    return this.attached().some(
      (item) => String(item.workflow_definition_id) === String(id) && item.principal
    );
  }

  toggleWorkflow(wf: WorkflowDefinition): void {
    if (this.isAttached(wf.id)) {
      this.attached.update((items) => {
        const next = items.filter((item) => String(item.workflow_definition_id) !== String(wf.id));
        if (next.length && !next.some((item) => item.principal)) next[0].principal = true;
        return [...next];
      });
      return;
    }
    this.attached.update((items) => [
      ...items,
      {
        workflow_definition_id: Number(wf.id),
        workflow_code: wf.code,
        code: wf.code,
        libelle: wf.libelle,
        principal: items.length === 0,
        ordre: items.length,
      },
    ]);
  }

  setPrincipal(id: number | string): void {
    this.attached.update((items) =>
      items.map((item) => ({
        ...item,
        principal: String(item.workflow_definition_id) === String(id),
      }))
    );
  }

  refreshPreview(): void {
    const step = this.steps()[this.previewStep()];
    this.previewFields.set(toFormlyFields(step?.fields || [], { preview: true }));
  }

  async save(): Promise<void> {
    const current = this.form();
    if (!current || this.saving()) return;
    this.saving.set(true);
    try {
      const schema: OnboardingFormSchema = { version: 1, steps: this.steps() };
      const saved = await firstValueFrom(
        this.service.saveForm(
          {
            code: this.draftCode,
            libelle: this.draftLibelle,
            description: this.draftDescription,
            actif: this.draftActif,
            schema,
          },
          current.id
        )
      );
      const linked = await firstValueFrom(this.service.attachFormWorkflows(saved.id, this.attached()));
      this.applyForm(linked);
      this.toast.success('Formulaire enregistré.');
    } catch {
      this.toast.error('Enregistrement du formulaire impossible.');
    } finally {
      this.saving.set(false);
    }
  }

  private applyForm(detail: OnboardingFormDefinition): void {
    this.form.set(detail);
    this.draftCode = detail.code;
    this.draftLibelle = detail.libelle;
    this.draftDescription = detail.description || '';
    this.draftActif = detail.actif !== false;
    this.steps.set([...(detail.schema?.steps || [])].map((step) => ({
      key: step.key,
      label: step.label,
      fields: [...(step.fields || [])].map((field) => ({ ...field })),
    })));
    this.attached.set([...(detail.workflows || [])]);
    this.selectedStep.set(0);
    this.previewStep.set(0);
    this.refreshPreview();
  }
}
