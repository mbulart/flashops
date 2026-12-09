import { CommonModule } from '@angular/common';
import { Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import {
  WorkflowActionConfig,
  WorkflowStep,
  WorkflowStudio,
  WorkflowStudioItem,
} from '../../core/models/onboarding.models';
import { OnboardingService } from '../../core/services/onboarding.service';
import { ToastService } from '../../core/services/toast.service';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SectionCardComponent } from '../../shared/components/section-card/section-card.component';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';

type Editor =
  | { kind: 'workflow' }
  | { kind: 'step'; step?: WorkflowStep }
  | { kind: 'action'; step: WorkflowStep; action?: WorkflowActionConfig };

const STEP_TYPES = [
  { value: 'etape', label: 'Étape' },
  { value: 'decision', label: 'Décision' },
  { value: 'attente', label: 'Attente / complément' },
  { value: 'fin_ok', label: 'Fin positive' },
  { value: 'fin_ko', label: 'Fin négative' },
];

const ACTION_TYPES = [
  { value: 'transition', label: 'Transition' },
  { value: 'validation', label: 'Validation' },
  { value: 'rejet', label: 'Rejet' },
  { value: 'retour', label: 'Retour pour correction' },
  { value: 'complement', label: 'Demande de complément' },
  { value: 'note', label: 'Sans transition' },
  { value: 'redirection', label: 'Redirection' },
  { value: 'cloture', label: 'Clôture' },
];

const COLORS = ['#191919', '#ffd500', '#146c36', '#7aa2ff', '#e0a100', '#9b2c2c', '#8b6cc1', '#5c5c5c'];

interface StudioDraft {
  id?: number;
  nom?: string;
  code?: string;
  description?: string;
  type_dossier?: string;
  libelle?: string;
  type?: string;
  icone?: string;
  couleur?: string;
  delai_heures?: number | null;
  pourcentage?: number | null;
  roles?: string;
  texte_bouton?: string;
  type_action?: string;
  destination_code?: string;
  ordre?: number;
  confirmation?: boolean;
  message_confirmation?: string;
  message_succes?: string;
  commentaire_requis?: boolean;
  motif_requis?: boolean;
  documents_requis?: boolean;
  notifier?: boolean;
  actif?: boolean;
}

interface DragSession {
  code: string;
  workflowId: number;
  offsetX: number;
  offsetY: number;
  width: number;
  ghost: HTMLElement;
  pointerId: number;
  order: string[];
  originOrder: string[];
}

@Component({
  selector: 'app-workflow-studio',
  standalone: true,
  imports: [CommonModule, FormsModule, PageHeaderComponent, SectionCardComponent, SkeletonComponent],
  host: {
    '(document:click)': 'closeMenus()',
  },
  template: `
    <app-page-header title="Workflows" subtitle="Étapes, actions et transitions configurables" />
    @if (loading()) {
      <app-section-card><app-skeleton type="table" [rows]="6" [cols]="3" /></app-section-card>
    } @else {
      <div class="studio">
        <aside>
          <app-section-card title="Processus">
            <button type="button" class="btn btn-primary btn-sm w-100 mb-3" (click)="startWorkflow()">Nouveau workflow</button>
            @for (item of studio()?.workflows || []; track item.id) {
              <button type="button" class="process" [class.active]="item.id === selectedId()" (click)="select(item.id)">
                <strong>{{ item.libelle }}</strong>
                <small>{{ item.code }} · v{{ item.version || 1 }}</small>
              </button>
            }
          </app-section-card>
        </aside>
        <div>
          @if (workflow(); as current) {
            <app-section-card [title]="current.libelle" [subtitle]="'Version ' + (current.version || 1) + ' · ' + (current.type_dossier || '—')">
              <p class="text-muted">{{ current.description || 'Aucune description.' }}</p>
              <div class="d-flex flex-wrap gap-2">
                <button type="button" class="btn btn-outline-secondary btn-sm" (click)="editWorkflow()">Modifier la fiche</button>
                <button type="button" class="btn btn-primary btn-sm" (click)="startStep()">Ajouter une étape</button>
              </div>
            </app-section-card>
            <div class="steps" [class.is-sorting]="!!dragSession()">
              @for (step of displaySteps(current); track step.id) {
                <section
                  class="step"
                  [attr.data-step-code]="step.code"
                  [class.is-dragging]="dragSession()?.code === step.code"
                  [class.is-open]="isExpanded(step.id)"
                  [class.is-off]="step.actif === false"
                >
                  <div class="step-head">
                    <button
                      type="button"
                      class="grip"
                      title="Glisser pour réordonner"
                      aria-label="Réordonner"
                      (pointerdown)="onGripPointerDown($event, current, step)"
                    >
                      <i class="bi bi-grip-vertical"></i>
                    </button>
                    <button type="button" class="toggle" (click)="toggleStep(step.id)">
                      <i class="bi bi-chevron-right chevron"></i>
                      <span class="mark" [style.background]="step.couleur || '#191919'"></span>
                      <span class="titles">
                        <strong>{{ step.libelle }}@if (step.pourcentage != null) { <em class="pct">{{ step.pourcentage }}%</em> }</strong>
                        <small>{{ stepLabel(step.type) }} · {{ step.code }} · {{ (step.actions || []).length }} action(s){{ step.actif === false ? ' · inactive' : '' }}</small>
                      </span>
                    </button>
                    <div class="menu" (click)="$event.stopPropagation()">
                      <button type="button" class="btn btn-outline-secondary btn-sm icon" [attr.aria-expanded]="openMenu() === 'step-' + step.id" (click)="toggleMenu('step-' + step.id, $event)">
                        <i class="bi bi-three-dots-vertical"></i>
                      </button>
                      @if (openMenu() === 'step-' + step.id) {
                        <div class="menu-panel">
                          <button type="button" (click)="editStep(step); closeMenus()">Modifier l’étape</button>
                          <button type="button" (click)="startAction(step); closeMenus()">Ajouter une action</button>
                          @if (step.actif !== false) {
                            <button type="button" class="danger" (click)="disableStep(step); closeMenus()">Désactiver</button>
                          }
                        </div>
                      }
                    </div>
                  </div>
                  <div class="step-body-wrap" [class.is-open]="isExpanded(step.id)">
                    <div class="step-body">
                      @if (step.description) { <p class="text-muted mb-2">{{ step.description }}</p> }
                      <div class="actions">
                        @for (action of step.actions || []; track action.id) {
                          <article [class.is-off]="action.actif === false">
                            <div>
                              <strong>{{ action.texte_bouton || action.libelle }}</strong>
                              <small>{{ actionLabel(action.type_action) }}@if (action.destination_code) { → {{ action.destination_code }} }</small>
                            </div>
                            <div class="menu" (click)="$event.stopPropagation()">
                              <button type="button" class="btn btn-outline-secondary btn-sm icon" (click)="toggleMenu('action-' + action.id, $event)">
                                <i class="bi bi-three-dots-vertical"></i>
                              </button>
                              @if (openMenu() === 'action-' + action.id) {
                                <div class="menu-panel">
                                  <button type="button" (click)="editAction(step, action); closeMenus()">Modifier</button>
                                  @if (action.actif !== false) {
                                    <button type="button" class="danger" (click)="disableAction(action); closeMenus()">Désactiver</button>
                                  }
                                </div>
                              }
                            </div>
                          </article>
                        } @empty { <p class="text-muted mb-0">Aucune action.</p> }
                      </div>
                    </div>
                  </div>
                </section>
              } @empty {
                <app-section-card><p class="text-muted mb-0">Aucune étape configurée.</p></app-section-card>
              }
            </div>
          } @else {
            <app-section-card><p class="text-muted mb-0">Sélectionnez un workflow ou créez-en un.</p></app-section-card>
          }
        </div>
      </div>
    }
    @if (editor(); as form) {
      <div class="mask" (click)="close()">
        <form class="dialog" (click)="$event.stopPropagation()" (ngSubmit)="save()">
          @switch (form.kind) {
            @case ('workflow') {
              <h2>{{ workflow() && editingExisting() ? 'Modifier le workflow' : 'Nouveau workflow' }}</h2>
              <label>Nom<input class="form-control" name="nom" [(ngModel)]="draft.nom" required /></label>
              <label>Code<input class="form-control" name="code" [(ngModel)]="draft.code" [disabled]="editingExisting()" /></label>
              <label>Type de demande<input class="form-control" name="type" [(ngModel)]="draft.type_dossier" /></label>
              <label>Description<textarea class="form-control" name="description" rows="3" [(ngModel)]="draft.description"></textarea></label>
            }
            @case ('step') {
              <h2>{{ draft.id ? 'Modifier l’étape' : 'Nouvelle étape' }}</h2>
              <label>Libellé<input class="form-control" name="libelle" [(ngModel)]="draft.libelle" required /></label>
              <label>Code<input class="form-control" name="code" [(ngModel)]="draft.code" /></label>
              <label>Type
                <select class="form-select" name="type" [(ngModel)]="draft.type">
                  @for (type of stepTypes; track type.value) { <option [value]="type.value">{{ type.label }}</option> }
                </select>
              </label>
              <label>Description<textarea class="form-control" name="description" rows="2" [(ngModel)]="draft.description"></textarea></label>
              <div class="split">
                <label>Délai indicatif (heures)<input class="form-control" type="number" name="delai" [(ngModel)]="draft.delai_heures" /></label>
                <label>Pourcentage (0-100)<input class="form-control" type="number" min="0" max="100" name="pourcentage" [(ngModel)]="draft.pourcentage" /></label>
              </div>
              <label>Icône<input class="form-control" name="icone" [(ngModel)]="draft.icone" placeholder="bi-circle" /></label>
              <div class="swatches">
                @for (color of colors; track color) {
                  <button type="button" [style.background]="color" [class.on]="draft.couleur === color" (click)="draft.couleur = color"></button>
                }
              </div>
              <fieldset>
                <legend>Rôles autorisés</legend>
                @for (role of studio()?.roles || []; track role.code) {
                  <label class="check"><input type="checkbox" [checked]="hasRole(draft.roles, role.code)" (change)="toggleRole(role.code)" /> {{ role.libelle }}</label>
                }
              </fieldset>
            }
            @case ('action') {
              <h2>{{ draft.id ? 'Modifier l’action' : 'Nouvelle action' }}</h2>
              <label>Libellé<input class="form-control" name="libelle" [(ngModel)]="draft.libelle" required /></label>
              <label>Texte du bouton<input class="form-control" name="bouton" [(ngModel)]="draft.texte_bouton" /></label>
              <label>Type
                <select class="form-select" name="type" [(ngModel)]="draft.type_action">
                  @for (type of actionTypes; track type.value) { <option [value]="type.value">{{ type.label }}</option> }
                </select>
              </label>
              @if (draft.type_action !== 'note') {
                <label>Étape de destination
                  <select class="form-select" name="destination" [(ngModel)]="draft.destination_code">
                    <option value="">Choisir</option>
                    @for (step of workflow()?.etapes || []; track step.id) {
                      @if (step.type !== 'debut') { <option [value]="step.code">{{ step.libelle }}</option> }
                    }
                  </select>
                </label>
              }
              <label>Description<textarea class="form-control" name="description" rows="2" [(ngModel)]="draft.description"></textarea></label>
              <div class="split">
                <label>Icône<input class="form-control" name="icone" [(ngModel)]="draft.icone" placeholder="bi-arrow-right" /></label>
                <label>Ordre<input class="form-control" type="number" name="ordre" [(ngModel)]="draft.ordre" /></label>
              </div>
              <div class="swatches">
                @for (color of colors; track color) {
                  <button type="button" [style.background]="color" [class.on]="draft.couleur === color" (click)="draft.couleur = color"></button>
                }
              </div>
              <label class="check"><input type="checkbox" name="comment" [(ngModel)]="draft.commentaire_requis" /> Commentaire obligatoire</label>
              @if (needsMotif(draft.type_action)) {
                <label class="check"><input type="checkbox" name="motif" [(ngModel)]="draft.motif_requis" /> Motif obligatoire</label>
              }
              @if (needsDocuments(draft.type_action)) {
                <label class="check"><input type="checkbox" name="docs" [(ngModel)]="draft.documents_requis" /> Documents obligatoires validés</label>
              }
              <label class="check"><input type="checkbox" name="confirm" [(ngModel)]="draft.confirmation" /> Confirmation avant exécution</label>
              @if (draft.confirmation) {
                <label>Message de confirmation<textarea class="form-control" name="confirmMessage" rows="2" [(ngModel)]="draft.message_confirmation"></textarea></label>
              }
              <label>Message de succès<input class="form-control" name="succes" [(ngModel)]="draft.message_succes" /></label>
              <label class="check"><input type="checkbox" name="notify" [(ngModel)]="draft.notifier" /> Notifier le demandeur</label>
              <fieldset>
                <legend>Rôles autorisés</legend>
                @for (role of studio()?.roles || []; track role.code) {
                  <label class="check"><input type="checkbox" [checked]="hasRole(draft.roles, role.code)" (change)="toggleRole(role.code)" /> {{ role.libelle }}</label>
                }
              </fieldset>
            }
          }
          @if (error()) { <p class="error">{{ error() }}</p> }
          <div class="d-flex justify-content-end gap-2">
            <button type="button" class="btn btn-outline-secondary btn-sm" (click)="close()">Annuler</button>
            <button type="submit" class="btn btn-primary btn-sm" [disabled]="saving()">{{ saving() ? 'Enregistrement…' : 'Enregistrer' }}</button>
          </div>
        </form>
      </div>
    }
  `,
  styles: `
    .studio{display:grid;grid-template-columns:280px minmax(0,1fr);gap:1rem;align-items:start}
    .process{
      display:grid;width:100%;text-align:left;gap:.15rem;
      border:1px solid var(--bs-border-color);background:transparent;color:var(--bs-body-color);
      border-radius:.65rem;padding:.65rem .75rem;margin-bottom:.45rem;
    }
    .process strong{color:inherit}
    .process small,.titles small,.actions small{color:var(--bs-secondary-color)}
    .process:hover{background:color-mix(in srgb, var(--bs-body-color) 5%, transparent)}
    .process.active{
      border-color:#c9a800;
      background:color-mix(in srgb, #ffd500 34%, var(--bs-body-bg));
      color:var(--bs-body-color);
      box-shadow:inset 3px 0 0 #ffd500;
    }
    .process.active strong{color:var(--bs-body-color)}
    .process.active small{color:var(--bs-secondary-color)}
    .steps{display:grid;gap:.55rem}
    .steps.is-sorting{user-select:none;cursor:grabbing}
    .step{
      border:1px solid var(--bs-border-color);border-radius:.75rem;
      background:var(--card-bg, var(--bs-body-bg));overflow:hidden;
      transition:box-shadow .18s ease, border-color .18s ease, opacity .18s ease, transform .18s ease;
    }
    .step.is-off{opacity:.72}
    .step.is-dragging{
      opacity:.35;
      border-style:dashed;
      background:color-mix(in srgb, var(--bs-body-color) 4%, transparent);
    }
    .step-head{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:.35rem;align-items:center;padding:.55rem .65rem}
    .grip,.toggle,.icon{border:0;background:transparent;color:inherit}
    .grip{cursor:grab;color:var(--bs-secondary-color);padding:.2rem .15rem;font-size:1.1rem;line-height:1;touch-action:none}
    .grip:active,.steps.is-sorting .grip{cursor:grabbing}
    .toggle{display:grid;grid-template-columns:auto auto minmax(0,1fr);gap:.55rem;align-items:center;text-align:left;padding:.15rem .2rem;min-width:0}
    .toggle .chevron{
      color:var(--bs-secondary-color);
      transition:transform .28s ease;
      transform:rotate(0deg);
    }
    .step.is-open .toggle .chevron{transform:rotate(90deg)}
    .mark{width:.7rem;height:.7rem;border-radius:50%;display:inline-block;flex:0 0 auto}
    .titles{display:grid;min-width:0}
    .titles strong{font-size:.95rem;line-height:1.25;color:var(--bs-body-color)}
    .titles .pct{font-style:normal;font-size:.72rem;font-weight:700;margin-left:.4rem;color:#6b5600;background:#fff4c2;border-radius:999px;padding:.05rem .4rem}
    .titles small{font-size:.75rem}
    .menu{position:relative}
    .icon{width:2rem;height:2rem;border:1px solid var(--bs-border-color)!important;border-radius:.45rem;display:inline-grid;place-items:center;color:var(--bs-body-color)}
    .menu-panel{
      position:absolute;right:0;top:calc(100% + .25rem);z-index:20;min-width:11rem;display:grid;
      background:var(--card-bg, var(--bs-body-bg));color:var(--bs-body-color);
      border:1px solid var(--bs-border-color);border-radius:.55rem;
      box-shadow:0 12px 30px rgba(0,0,0,.18);padding:.25rem;
    }
    .menu-panel button{border:0;background:transparent;color:inherit;text-align:left;padding:.45rem .6rem;border-radius:.4rem;font-size:.85rem}
    .menu-panel button:hover{background:color-mix(in srgb, var(--bs-body-color) 8%, transparent)}
    .menu-panel .danger{color:#c45b5b}
    .step-body-wrap{
      display:grid;
      grid-template-rows:0fr;
      transition:grid-template-rows .32s cubic-bezier(.2,.7,.2,1);
    }
    .step-body-wrap.is-open{grid-template-rows:1fr}
    .step-body{overflow:hidden;min-height:0;border-top:1px solid transparent;padding:0 .85rem}
    .step-body-wrap.is-open .step-body{
      border-top-color:var(--bs-border-color);
      padding:.75rem .85rem .9rem;
      transition:padding .32s cubic-bezier(.2,.7,.2,1), border-top-color .2s ease;
    }
    .actions{display:grid;gap:.45rem}
    .actions article{
      display:flex;justify-content:space-between;gap:.75rem;align-items:center;
      border:1px solid var(--bs-border-color);border-radius:.6rem;padding:.55rem .7rem;
      background:color-mix(in srgb, var(--bs-body-color) 2.5%, transparent);
    }
    .actions article div:first-child{display:grid}
    .actions article strong{color:var(--bs-body-color)}
    .actions article.is-off{opacity:.55}
    .mask{position:fixed;inset:0;z-index:1080;background:rgba(0,0,0,.5);display:flex;align-items:flex-start;justify-content:center;padding:1.5rem;overflow:auto}
    .dialog{width:min(640px,100%);background:var(--card-bg, var(--bs-body-bg));color:var(--bs-body-color);border-radius:.8rem;padding:1.1rem;display:grid;gap:.7rem;border:1px solid var(--bs-border-color)}
    .dialog h2{font-size:1.15rem;margin:0;color:var(--bs-body-color)}
    .dialog label{display:grid;gap:.25rem;font-size:.82rem;font-weight:650;color:var(--bs-body-color)}
    .split{display:grid;grid-template-columns:1fr 1fr;gap:.7rem}
    .check{display:flex !important;align-items:center;gap:.45rem;font-weight:500}
    fieldset{border:1px solid var(--bs-border-color);border-radius:.6rem;padding:.6rem .75rem}
    legend{font-size:.75rem;font-weight:700;color:var(--bs-body-color)}
    .swatches{display:flex;gap:.4rem;flex-wrap:wrap}
    .swatches button{width:1.4rem;height:1.4rem;border-radius:50%;border:2px solid transparent}
    .swatches button.on{border-color:#ffd500;box-shadow:0 0 0 1px color-mix(in srgb, #ffd500 50%, transparent)}
    .error{color:#c45b5b;margin:0}
    :host-context([data-bs-theme='dark']) .process.active{
      background:color-mix(in srgb, #ffd500 16%, #252525);
      border-color:#ffd500;
      color:#f3f3f3;
    }
    :host-context([data-bs-theme='dark']) .process.active strong{color:#fff}
    :host-context([data-bs-theme='dark']) .process.active small{color:rgba(243,243,243,.72)}
    :host-context([data-bs-theme='dark']) .menu-panel .danger{color:#ff8f8f}
    :host-context([data-bs-theme='dark']) .step.is-dragging{
      background:rgba(255,255,255,.04);
      border-color:rgba(255,213,0,.45);
    }
    @media(max-width:900px){.studio,.split{grid-template-columns:1fr}}
  `,
})
export class WorkflowStudioPageComponent implements OnInit, OnDestroy {
  private readonly service = inject(OnboardingService);
  private readonly toast = inject(ToastService);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly studio = signal<WorkflowStudio | null>(null);
  readonly selectedId = signal<number | null>(null);
  readonly editor = signal<Editor | null>(null);
  readonly openMenu = signal<string | null>(null);
  readonly expanded = signal<Set<number>>(new Set());
  readonly dragSession = signal<DragSession | null>(null);
  readonly previewOrder = signal<string[] | null>(null);
  readonly error = signal('');
  readonly stepTypes = STEP_TYPES;
  readonly actionTypes = ACTION_TYPES;
  readonly colors = COLORS;
  draft: StudioDraft = {};
  readonly workflow = computed(() =>
    (this.studio()?.workflows || []).find((item) => item.id === this.selectedId()) || null
  );
  readonly editingExisting = computed(() => this.editor()?.kind === 'workflow' && !!this.draft.id);

  async ngOnInit(): Promise<void> {
    await this.reload();
    this.loading.set(false);
  }

  ngOnDestroy(): void {
    this.clearDrag(false);
  }

  select(id: number): void {
    this.selectedId.set(id);
    this.closeMenus();
  }

  visibleSteps(item: WorkflowStudioItem): WorkflowStep[] {
    return (item.etapes || []).filter((step) => step.type !== 'debut');
  }

  displaySteps(item: WorkflowStudioItem): WorkflowStep[] {
    const steps = this.visibleSteps(item);
    const order = this.previewOrder();
    if (!order?.length) return steps;
    const byCode = new Map(steps.map((step) => [step.code, step]));
    return order.map((code) => byCode.get(code)).filter((step): step is WorkflowStep => !!step);
  }

  isExpanded(id: number): boolean {
    return this.expanded().has(id);
  }

  toggleStep(id: number): void {
    const next = new Set(this.expanded());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.expanded.set(next);
  }

  toggleMenu(id: string, event?: Event): void {
    event?.stopPropagation();
    this.openMenu.set(this.openMenu() === id ? null : id);
  }

  closeMenus(): void {
    this.openMenu.set(null);
  }

  onGripPointerDown(event: PointerEvent, item: WorkflowStudioItem, step: WorkflowStep): void {
    if (event.button !== 0 || this.dragSession()) return;
    event.preventDefault();
    event.stopPropagation();
    this.closeMenus();

    const card = (event.currentTarget as HTMLElement).closest('.step') as HTMLElement | null;
    if (!card) return;

    const rect = card.getBoundingClientRect();
    const ghost = card.cloneNode(true) as HTMLElement;
    ghost.classList.add('wf-drag-ghost');
    ghost.classList.remove('is-dragging');
    ghost.querySelectorAll('.menu-panel').forEach((node) => node.remove());
    Object.assign(ghost.style, {
      position: 'fixed',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      margin: '0',
      zIndex: '12000',
      pointerEvents: 'none',
      opacity: '0.96',
      transform: 'scale(1.02)',
      boxShadow: '0 18px 40px rgba(0,0,0,.28)',
      borderRadius: '.75rem',
      border: '1px solid #ffd500',
      background: getComputedStyle(card).backgroundColor || 'var(--card-bg, #fff)',
    } as CSSStyleDeclaration);
    document.body.appendChild(ghost);
    document.body.classList.add('wf-sorting');

    const order = this.visibleSteps(item).map((s) => s.code);
    this.previewOrder.set([...order]);
    this.dragSession.set({
      code: step.code,
      workflowId: item.id,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      ghost,
      pointerId: event.pointerId,
      order: [...order],
      originOrder: [...order],
    });

    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
  }

  @HostListener('document:pointermove', ['$event'])
  onPointerMove(event: PointerEvent): void {
    const session = this.dragSession();
    if (!session || event.pointerId !== session.pointerId) return;
    event.preventDefault();

    const x = event.clientX - session.offsetX;
    const y = event.clientY - session.offsetY;
    session.ghost.style.left = `${x}px`;
    session.ghost.style.top = `${y}px`;
    session.ghost.style.width = `${session.width}px`;

    const nextOrder = this.computeOrderAtPoint(session, event.clientY);
    if (nextOrder.join('|') !== session.order.join('|')) {
      session.order = nextOrder;
      this.previewOrder.set([...nextOrder]);
    }
  }

  @HostListener('document:pointerup', ['$event'])
  @HostListener('document:pointercancel', ['$event'])
  async onPointerUp(event: PointerEvent): Promise<void> {
    const session = this.dragSession();
    if (!session || event.pointerId !== session.pointerId) return;
    const changed = session.order.join('|') !== session.originOrder.join('|');
    const workflowId = session.workflowId;
    const order = [...session.order];
    this.clearDrag(false);
    if (!changed) return;
    try {
      this.apply(await firstValueFrom(this.service.reorderSteps(workflowId, order)));
      this.toast.success('Ordre des étapes mis à jour.');
    } catch (error) {
      this.toast.error(this.message(error));
      await this.reload();
    }
  }

  startWorkflow(): void {
    this.draft = { nom: '', code: '', description: '', type_dossier: 'partenariat' };
    this.error.set('');
    this.editor.set({ kind: 'workflow' });
  }

  editWorkflow(): void {
    const current = this.workflow();
    if (!current) return;
    this.draft = {
      id: current.id,
      nom: current.libelle,
      code: current.code,
      description: current.description || '',
      type_dossier: current.type_dossier || '',
    };
    this.error.set('');
    this.editor.set({ kind: 'workflow' });
  }

  startStep(): void {
    this.draft = {
      libelle: '', code: '', type: 'etape', description: '', icone: 'bi-circle', couleur: '#191919',
      roles: 'ONBOARDING', pourcentage: 0,
    };
    this.error.set('');
    this.editor.set({ kind: 'step' });
  }

  editStep(step: WorkflowStep): void {
    this.draft = { ...step, roles: step.roles || 'ONBOARDING' };
    this.error.set('');
    this.editor.set({ kind: 'step', step });
  }

  startAction(step: WorkflowStep): void {
    this.draft = {
      libelle: '', code: '', texte_bouton: '', type_action: 'transition', destination_code: '',
      icone: 'bi-arrow-right', couleur: '#191919', ordre: (step.actions || []).length + 1,
      confirmation: true, notifier: true, roles: step.roles || 'ONBOARDING',
    };
    this.error.set('');
    this.editor.set({ kind: 'action', step });
  }

  editAction(step: WorkflowStep, action: WorkflowActionConfig): void {
    this.draft = { ...action, roles: action.roles || step.roles || '' };
    this.error.set('');
    this.editor.set({ kind: 'action', step, action });
  }

  close(): void {
    this.editor.set(null);
  }

  hasRole(value: string | undefined, code: string): boolean {
    return (value || '').split(',').map((item) => item.trim()).includes(code);
  }

  toggleRole(code: string): void {
    const current = new Set((this.draft.roles || '').split(',').map((item) => item.trim()).filter(Boolean));
    if (current.has(code)) current.delete(code);
    else current.add(code);
    this.draft.roles = [...current].join(',');
  }

  needsMotif(type?: string): boolean {
    return ['rejet', 'retour', 'complement', 'reject', 'request_info'].includes(type || '');
  }

  needsDocuments(type?: string): boolean {
    return ['validation', 'cloture', 'transition', 'validate', 'approve'].includes(type || '');
  }

  stepLabel(type: string): string {
    return STEP_TYPES.find((item) => item.value === type)?.label || type;
  }

  actionLabel(type?: string): string {
    return ACTION_TYPES.find((item) => item.value === type)?.label || type || 'Action';
  }

  async save(): Promise<void> {
    const form = this.editor();
    const current = this.workflow();
    this.saving.set(true);
    this.error.set('');
    try {
      let next: WorkflowStudio;
      if (form?.kind === 'workflow' && this.draft.id) {
        next = await firstValueFrom(this.service.saveWorkflow(this.draft.id, {
          nom: this.draft.nom || '',
          description: this.draft.description,
          type_dossier: this.draft.type_dossier,
        }));
      } else if (form?.kind === 'workflow') {
        next = await firstValueFrom(this.service.createWorkflow({
          nom: this.draft.nom || '',
          code: this.draft.code,
          description: this.draft.description,
          type_dossier: this.draft.type_dossier,
        }));
      } else if (form?.kind === 'step' && current && this.draft.id) {
        next = await firstValueFrom(this.service.updateStep(this.draft.id, this.payloadStep()));
      } else if (form?.kind === 'step' && current) {
        next = await firstValueFrom(this.service.saveStep(current.id, this.payloadStep()));
      } else if (form?.kind === 'action' && this.draft.id) {
        next = await firstValueFrom(this.service.updateAction(this.draft.id, this.payloadAction()));
      } else if (form?.kind === 'action') {
        next = await firstValueFrom(this.service.saveAction(form.step.id, this.payloadAction()));
      } else {
        return;
      }
      this.apply(next);
      this.close();
      this.toast.success('Configuration enregistrée.');
    } catch (error) {
      this.error.set(this.message(error));
    } finally {
      this.saving.set(false);
    }
  }

  async disableStep(step: WorkflowStep): Promise<void> {
    try {
      this.apply(await firstValueFrom(this.service.deactivateStep(step.id)));
      this.toast.success('Étape désactivée. Les dossiers en cours conservent leur version.');
    } catch (error) {
      this.toast.error(this.message(error));
    }
  }

  async disableAction(action: WorkflowActionConfig): Promise<void> {
    try {
      this.apply(await firstValueFrom(this.service.deactivateAction(action.id)));
      this.toast.success('Action désactivée.');
    } catch (error) {
      this.toast.error(this.message(error));
    }
  }

  private computeOrderAtPoint(session: DragSession, clientY: number): string[] {
    const cards = Array.from(
      document.querySelectorAll<HTMLElement>('.steps .step[data-step-code]')
    ).filter((card) => card.getAttribute('data-step-code') !== session.code);
    const without = session.order.filter((code) => code !== session.code);
    if (!without.length) return [session.code];

    let insertAt = without.length;
    for (const card of cards) {
      const code = card.getAttribute('data-step-code') || '';
      const rect = card.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        const idx = without.indexOf(code);
        insertAt = idx < 0 ? without.length : idx;
        break;
      }
    }
    const next = [...without];
    next.splice(insertAt, 0, session.code);
    return next;
  }

  private clearDrag(_commit: boolean): void {
    const session = this.dragSession();
    if (session?.ghost?.parentElement) {
      session.ghost.remove();
    }
    document.body.classList.remove('wf-sorting');
    this.dragSession.set(null);
    this.previewOrder.set(null);
  }

  private payloadStep() {
    const rawPct = this.draft.pourcentage;
    const pourcentage =
      rawPct == null || rawPct === ('' as unknown)
        ? null
        : Math.min(100, Math.max(0, Number(rawPct)));
    return {
      code: this.draft.code,
      libelle: this.draft.libelle,
      description: this.draft.description,
      type: this.draft.type,
      icone: this.draft.icone,
      couleur: this.draft.couleur,
      ordre: this.draft.ordre,
      pourcentage: Number.isFinite(pourcentage as number) ? pourcentage : null,
      delai_heures: this.draft.delai_heures,
      roles: this.draft.roles,
      actif: this.draft.actif !== false,
    };
  }

  private payloadAction() {
    return {
      code: this.draft.code,
      libelle: this.draft.libelle,
      description: this.draft.description,
      texte_bouton: this.draft.texte_bouton || this.draft.libelle,
      icone: this.draft.icone,
      couleur: this.draft.couleur,
      type_action: this.draft.type_action,
      ordre: this.draft.ordre,
      confirmation: !!this.draft.confirmation,
      message_confirmation: this.draft.message_confirmation,
      message_succes: this.draft.message_succes,
      commentaire_requis: !!this.draft.commentaire_requis,
      motif_requis: !!this.draft.motif_requis,
      documents_requis: !!this.draft.documents_requis,
      notifier: this.draft.notifier !== false,
      roles: this.draft.roles,
      destination_code: this.draft.destination_code,
      actif: this.draft.actif !== false,
    };
  }

  private apply(next: WorkflowStudio): void {
    this.studio.set(next);
    if (!this.selectedId() || !(next.workflows || []).some((item) => item.id === this.selectedId())) {
      this.selectedId.set(next.workflows?.[0]?.id ?? null);
    }
  }

  private async reload(): Promise<void> {
    try {
      const data = await firstValueFrom(this.service.workflowStudio());
      this.apply(data);
    } catch {
      this.toast.error('Impossible de charger les workflows.');
    }
  }

  private message(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const body = error.error as { error?: string } | null;
      if (body && typeof body.error === 'string' && body.error) return body.error;
    }
    return 'Enregistrement impossible.';
  }
}
