import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import {
  Candidature,
  CandidatureDocument,
  CandidatureDraft,
  CandidaturePage,
  DemandesNonTraitees,
  GeoLieu,
  OnboardingFilters,
  OnboardingFormDefinition,
  OnboardingFormWorkflowLink,
  OnboardingReferentiels,
  OnboardingReglages,
  OnboardingTask,
  TaskActionInput,
  WorkflowDefinition,
  WorkflowStudio,
} from '../models/onboarding.models';
import { RuntimeConfigService } from './runtime-config.service';

type Envelope<T> = T | { data: T };

@Injectable({ providedIn: 'root' })
export class OnboardingService {
  private readonly http = inject(HttpClient);
  private readonly runtime = inject(RuntimeConfigService);

  private get publicUrl(): string {
    return `${this.runtime.apiUrl}/public/onboarding`;
  }

  private get onboardingUrl(): string {
    return `${this.runtime.apiUrl}/onboarding`;
  }

  private get workflowUrl(): string {
    return `${this.runtime.apiUrl}/workflow`;
  }

  provinces() {
    return this.http
      .get<Envelope<GeoLieu[]>>(`${this.publicUrl}/geo/provinces`)
      .pipe(map((value) => this.unwrap(value) ?? []));
  }

  villes(provinceId: number) {
    const params = new HttpParams().set('province_id', String(provinceId));
    return this.http
      .get<Envelope<GeoLieu[]>>(`${this.publicUrl}/geo/villes`, { params })
      .pipe(map((value) => this.unwrap(value) ?? []));
  }

  communes(villeId: number) {
    const params = new HttpParams().set('ville_id', String(villeId));
    return this.http
      .get<Envelope<GeoLieu[]>>(`${this.publicUrl}/geo/communes`, { params })
      .pipe(map((value) => this.unwrap(value) ?? []));
  }

  referentiels() {
    return this.http
      .get<Envelope<OnboardingReferentiels>>(`${this.publicUrl}/referentiels`)
      .pipe(map((value) => this.unwrap(value)));
  }

  publicForm() {
    return this.http
      .get<Envelope<OnboardingFormDefinition>>(`${this.publicUrl}/formulaire`)
      .pipe(map((value) => this.unwrap(value)));
  }

  getReglages() {
    return this.http
      .get<Envelope<OnboardingReglages>>(`${this.onboardingUrl}/reglages`)
      .pipe(map((value) => this.unwrap(value)));
  }

  saveReglages(body: Partial<OnboardingReglages>) {
    return this.http
      .put<Envelope<OnboardingReglages>>(`${this.onboardingUrl}/reglages`, body)
      .pipe(map((value) => this.unwrap(value)));
  }

  listForms() {
    return this.http
      .get<Envelope<OnboardingFormDefinition[]>>(`${this.onboardingUrl}/formulaires`)
      .pipe(map((value) => this.unwrap(value) ?? []));
  }

  getForm(id: number | string) {
    return this.http
      .get<Envelope<OnboardingFormDefinition>>(`${this.onboardingUrl}/formulaires/${id}`)
      .pipe(map((value) => this.unwrap(value)));
  }

  saveForm(body: Partial<OnboardingFormDefinition> & { schema?: unknown }, id?: number | string) {
    if (id != null) {
      return this.http
        .put<Envelope<OnboardingFormDefinition>>(`${this.onboardingUrl}/formulaires/${id}`, body)
        .pipe(map((value) => this.unwrap(value)));
    }
    return this.http
      .post<Envelope<OnboardingFormDefinition>>(`${this.onboardingUrl}/formulaires`, body)
      .pipe(map((value) => this.unwrap(value)));
  }

  attachFormWorkflows(formId: number | string, workflows: OnboardingFormWorkflowLink[]) {
    return this.http
      .put<Envelope<OnboardingFormDefinition>>(`${this.onboardingUrl}/formulaires/${formId}/workflows`, {
        workflows,
      })
      .pipe(map((value) => this.unwrap(value)));
  }

  captchaUrl(): string {
    return `${this.publicUrl}/captcha`;
  }

  verifyCaptcha(payload: string) {
    return this.http
      .post<Envelope<{ grant: string }>>(`${this.publicUrl}/captcha/valider`, { payload })
      .pipe(map((value) => this.unwrap(value).grant));
  }

  createDraft(body: CandidatureDraft, grant: string, notifyDraft = false) {
    return this.http
      .post<Envelope<Candidature>>(`${this.publicUrl}/candidatures`, body, {
        headers: this.draftHeaders(grant, notifyDraft),
      })
      .pipe(map((value) => this.unwrap(value)));
  }

  updateDraft(
    id: number | string,
    body: CandidatureDraft,
    jeton: string,
    grant: string,
    notifyDraft = false
  ) {
    const params = new HttpParams().set('jeton', jeton);
    return this.http
      .put<Envelope<Candidature>>(`${this.publicUrl}/candidatures/${id}`, body, {
        params,
        headers: { ...this.draftHeaders(grant, notifyDraft), 'X-Candidature-Jeton': jeton },
      })
      .pipe(map((value) => this.unwrap(value)));
  }

  submit(id: number | string, jeton: string, grant: string) {
    const params = new HttpParams().set('jeton', jeton);
    return this.http
      .post<Envelope<Candidature>>(
        `${this.publicUrl}/candidatures/${id}/soumettre`,
        { jeton },
        { params, headers: { 'X-Candidature-Jeton': jeton, 'X-Onboarding-Grant': grant } }
      )
      .pipe(map((value) => this.unwrap(value)));
  }

  uploadDocument(
    id: number | string,
    typeCode: string,
    file: File,
    jeton: string,
    grant?: string | null
  ) {
    const body = new FormData();
    body.append('file', file, file.name);
    const params = new HttpParams().set('jeton', jeton);
    const headers: Record<string, string> = { 'X-Candidature-Jeton': jeton };
    if (grant) headers['X-Onboarding-Grant'] = grant;
    return this.http
      .post<Envelope<CandidatureDocument>>(
        `${this.publicUrl}/candidatures/${id}/documents/${typeCode}`,
        body,
        { params, headers }
      )
      .pipe(map((value) => this.unwrap(value)));
  }

  deleteDocument(
    id: number | string,
    typeCode: string,
    jeton: string,
    grant?: string | null
  ) {
    const params = new HttpParams().set('jeton', jeton);
    const headers: Record<string, string> = { 'X-Candidature-Jeton': jeton };
    if (grant) headers['X-Onboarding-Grant'] = grant;
    return this.http.delete<{ ok?: boolean }>(
      `${this.publicUrl}/candidatures/${id}/documents/${typeCode}`,
      { params, headers }
    );
  }

  downloadDocument(id: number | string, typeCode: string, jeton: string) {
    const params = new HttpParams().set('jeton', jeton);
    return this.http.get(
      `${this.publicUrl}/candidatures/${id}/documents/${typeCode}/fichier`,
      { params, headers: { 'X-Candidature-Jeton': jeton }, responseType: 'blob' }
    );
  }

  track(reference: string, jeton: string) {
    const params = new HttpParams().set('reference', reference).set('jeton', jeton);
    return this.http
      .get<Envelope<Candidature>>(`${this.publicUrl}/suivi`, { params })
      .pipe(map((value) => this.unwrap(value)));
  }

  trackByToken(jeton: string) {
    return this.http
      .get<Envelope<Candidature>>(`${this.publicUrl}/suivi/${encodeURIComponent(jeton)}`)
      .pipe(map((value) => this.unwrap(value)));
  }

  listCandidatures(filters: OnboardingFilters = {}) {
    let params = new HttpParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') params = params.set(key, String(value));
    });
    return this.http
      .get<Envelope<CandidaturePage | Candidature[]>>(`${this.onboardingUrl}/candidatures`, { params })
      .pipe(
        map((value) => this.unwrap(value)),
        map((value) =>
          Array.isArray(value) ? { items: value, total: value.length } : value
        )
      );
  }

  untreated() {
    return this.http
      .get<Envelope<DemandesNonTraitees>>(`${this.onboardingUrl}/candidatures/non-traitees`)
      .pipe(map((value) => this.unwrap(value)));
  }

  getCandidature(id: number | string) {
    return this.http
      .get<Envelope<Candidature>>(`${this.onboardingUrl}/candidatures/${id}`)
      .pipe(map((value) => this.unwrap(value)));
  }

  downloadStaffDocument(id: number | string, typeCode: string) {
    return this.http.get(
      `${this.onboardingUrl}/candidatures/${id}/documents/${encodeURIComponent(typeCode)}/fichier`,
      { responseType: 'blob' }
    );
  }

  deleteCandidature(id: number | string) {
    return this.http.delete<{ ok?: boolean }>(`${this.onboardingUrl}/candidatures/${id}`);
  }

  listTasks() {
    return this.http
      .get<Envelope<OnboardingTask[]>>(`${this.onboardingUrl}/taches`)
      .pipe(map((value) => this.unwrap(value)));
  }

  actOnTask(id: number | string, body: TaskActionInput) {
    return this.http
      .post<Envelope<Candidature>>(`${this.onboardingUrl}/taches/${id}/actions`, body)
      .pipe(map((value) => this.unwrap(value)));
  }

  actOnCandidature(id: number | string, body: TaskActionInput) {
    return this.http
      .post<Envelope<Candidature>>(`${this.onboardingUrl}/candidatures/${id}/actions`, body)
      .pipe(map((value) => this.unwrap(value)));
  }

  decideDocument(id: number | string, typeCode: string, body: { decision: string; commentaire?: string }) {
    return this.http
      .post<Envelope<Candidature>>(
        `${this.onboardingUrl}/candidatures/${id}/documents/${encodeURIComponent(typeCode)}/decision`,
        body
      )
      .pipe(map((value) => this.unwrap(value)));
  }

  saveDocumentValeur(id: number | string, typeCode: string, valeur: string) {
    return this.http
      .put<Envelope<Candidature>>(
        `${this.onboardingUrl}/candidatures/${id}/documents/${encodeURIComponent(typeCode)}/valeur`,
        { valeur }
      )
      .pipe(map((value) => this.unwrap(value)));
  }

  workflowStudio() {
    return this.http
      .get<Envelope<WorkflowStudio>>(`${this.workflowUrl}/studio`)
      .pipe(map((value) => this.unwrap(value)));
  }

  createWorkflow(body: { code?: string; nom: string; description?: string; type_dossier?: string }) {
    return this.http
      .post<Envelope<WorkflowStudio>>(`${this.workflowUrl}/definitions`, body)
      .pipe(map((value) => this.unwrap(value)));
  }

  saveWorkflow(id: number, body: { nom: string; description?: string; type_dossier?: string }) {
    return this.http
      .put<Envelope<WorkflowStudio>>(`${this.workflowUrl}/definitions/${id}/fiche`, body)
      .pipe(map((value) => this.unwrap(value)));
  }

  saveStep(workflowId: number, body: unknown) {
    return this.http
      .post<Envelope<WorkflowStudio>>(`${this.workflowUrl}/definitions/${workflowId}/etapes`, body)
      .pipe(map((value) => this.unwrap(value)));
  }

  updateStep(id: number, body: unknown) {
    return this.http
      .put<Envelope<WorkflowStudio>>(`${this.workflowUrl}/etapes/${id}`, body)
      .pipe(map((value) => this.unwrap(value)));
  }

  deactivateStep(id: number) {
    return this.http
      .delete<Envelope<WorkflowStudio>>(`${this.workflowUrl}/etapes/${id}`)
      .pipe(map((value) => this.unwrap(value)));
  }

  reorderSteps(workflowId: number, codes: string[]) {
    return this.http
      .post<Envelope<WorkflowStudio>>(`${this.workflowUrl}/definitions/${workflowId}/ordre`, { codes })
      .pipe(map((value) => this.unwrap(value)));
  }

  saveAction(stepId: number, body: unknown) {
    return this.http
      .post<Envelope<WorkflowStudio>>(`${this.workflowUrl}/etapes/${stepId}/actions`, body)
      .pipe(map((value) => this.unwrap(value)));
  }

  updateAction(id: number, body: unknown) {
    return this.http
      .put<Envelope<WorkflowStudio>>(`${this.workflowUrl}/actions/${id}`, body)
      .pipe(map((value) => this.unwrap(value)));
  }

  deactivateAction(id: number) {
    return this.http
      .delete<Envelope<WorkflowStudio>>(`${this.workflowUrl}/actions/${id}`)
      .pipe(map((value) => this.unwrap(value)));
  }

  listWorkflows() {
    return this.http
      .get<Envelope<WorkflowDefinition[]>>(`${this.workflowUrl}/definitions`)
      .pipe(map((value) => this.unwrap(value)));
  }

  updateWorkflow(id: number | string, body: Partial<WorkflowDefinition>) {
    return this.http
      .put<Envelope<WorkflowDefinition>>(`${this.workflowUrl}/definitions/${id}`, body)
      .pipe(map((value) => this.unwrap(value)));
  }

  private draftHeaders(grant: string, notifyDraft: boolean): Record<string, string> {
    const headers: Record<string, string> = { 'X-Onboarding-Grant': grant };
    if (notifyDraft) headers['X-Onboarding-Avis'] = 'brouillon';
    return headers;
  }

  private unwrap<T>(value: Envelope<T>): T {
    return typeof value === 'object' && value !== null && 'data' in value
      ? (value as { data: T }).data
      : (value as T);
  }
}
