export interface OnboardingOption {
  id?: number | string;
  code: string;
  libelle: string;
  famille?: string;
  description?: string;
  obligatoire?: boolean;
  actif?: boolean;
}

export interface OnboardingReferentiels {
  services?: OnboardingOption[];
  types_documents?: OnboardingOption[];
  formes_juridiques?: OnboardingOption[];
  provinces?: OnboardingOption[];
  [key: string]: OnboardingOption[] | undefined;
}

export interface Representant {
  nom: string;
  prenom: string;
  telephone: string;
  email: string;
  fonction?: string;
  piece_identite?: string;
}

export interface Entreprise {
  raison_sociale: string;
  nom_commercial?: string;
  forme_juridique?: string;
  rccm?: string;
  id_nat?: string;
  nif?: string;
  adresse?: string;
  ville?: string;
  province?: string;
  commune?: string;
}

export interface PointVente {
  id?: number | string;
  nom: string;
  adresse: string;
  ville?: string;
  province?: string;
  commune?: string;
  telephone?: string;
  principal: boolean;
}

export interface CandidatureDocument {
  id?: number | string;
  type_code: string;
  type_libelle?: string;
  nom_fichier?: string;
  statut?: string;
  note?: string;
  url?: string;
  content_type?: string;
  a_fichier?: boolean;
}

export interface GeoLieu {
  id: number;
  libelle: string;
}

export interface WorkflowAction {
  code: string;
  libelle: string;
  commentaire_requis?: boolean;
  texte_bouton?: string;
  icone?: string;
  couleur?: string;
  type_action?: string;
  confirmation?: boolean;
  message_confirmation?: string;
  message_succes?: string;
  motif_requis?: boolean;
  documents_requis?: boolean;
}

export interface EtapeParcours {
  code: string;
  libelle: string;
  couleur?: string;
  icone?: string;
  actuelle?: boolean;
  franchie?: boolean;
  terminale?: boolean;
}

export interface WorkflowHistorique {
  id?: number | string;
  etape?: string;
  statut?: string;
  action?: string;
  commentaire?: string;
  acteur?: string;
  date?: string;
}

export interface Candidature {
  id?: number | string;
  reference?: string;
  jeton?: string;
  statut?: string;
  etape?: string;
  progression?: number;
  email?: string;
  telephone?: string;
  representant: Representant;
  entreprise: Entreprise;
  services: string[];
  points_vente: PointVente[];
  documents: CandidatureDocument[];
  workflow_historique?: WorkflowHistorique[];
  actions_disponibles?: WorkflowAction[];
  etapes?: EtapeParcours[];
  cree_le?: string;
  modifie_le?: string;
  soumis_le?: string;
}

export type CandidatureDraft = Omit<
  Candidature,
  'id' | 'reference' | 'jeton' | 'statut' | 'workflow_historique' | 'actions_disponibles'
>;

export interface CandidaturePage {
  items: Candidature[];
  total: number;
  page?: number;
  size?: number;
}

export interface OnboardingFilters {
  q?: string;
  statut?: string;
  page?: number;
  size?: number;
}

export interface OnboardingTask {
  id: number | string;
  candidature_id?: number | string;
  reference?: string;
  libelle?: string;
  etape?: string;
  statut?: string;
  assignee?: string;
  echeance?: string;
  actions_disponibles?: WorkflowAction[];
}

export interface TaskActionInput {
  action: string;
  commentaire?: string;
}

export interface WorkflowNode {
  id?: number | string;
  code: string;
  libelle: string;
  type?: string;
}

export interface DemandeNonTraitee {
  id: number;
  reference: string;
  statut: string;
  raison_sociale?: string | null;
  soumis_le?: string | null;
}

export interface DemandesNonTraitees {
  count: number;
  items: DemandeNonTraitee[];
}

export interface WorkflowDefinition {
  id: number | string;
  code: string;
  libelle: string;
  description?: string;
  version?: number;
  statut?: string;
  type_dossier?: string;
  nodes?: WorkflowNode[];
  updated_at?: string;
}

export interface WorkflowRole {
  code: string;
  libelle: string;
}

export interface WorkflowActionConfig {
  id: number;
  code: string;
  libelle: string;
  description?: string;
  texte_bouton?: string;
  icone?: string;
  couleur?: string;
  type_action?: string;
  ordre?: number;
  actif?: boolean;
  confirmation?: boolean;
  message_confirmation?: string;
  message_succes?: string;
  message_erreur?: string;
  commentaire_requis?: boolean;
  motif_requis?: boolean;
  documents_requis?: boolean;
  notifier?: boolean;
  roles?: string;
  destination_code?: string;
}

export interface WorkflowStep {
  id: number;
  code: string;
  libelle: string;
  description?: string;
  type: string;
  icone?: string;
  couleur?: string;
  ordre?: number;
  pourcentage?: number | null;
  actif?: boolean;
  initiale?: boolean;
  terminale?: boolean;
  delai_heures?: number | null;
  roles?: string;
  actions?: WorkflowActionConfig[];
}

export interface OnboardingFormField {
  key: string;
  type: string;
  label: string;
  required?: boolean;
  className?: string;
  optionsSource?: string;
  props?: Record<string, unknown>;
}

export interface OnboardingFormStep {
  key: string;
  label: string;
  fields: OnboardingFormField[];
}

export interface OnboardingFormSchema {
  version?: number;
  steps: OnboardingFormStep[];
}

export interface OnboardingFormWorkflowLink {
  workflow_definition_id: number | string;
  principal?: boolean;
  ordre?: number;
  code?: string;
  libelle?: string;
  type_dossier?: string;
  statut?: string;
  workflow_code?: string;
}

export interface OnboardingFormDefinition {
  id: number;
  code: string;
  libelle: string;
  description?: string;
  actif?: boolean;
  schema?: OnboardingFormSchema;
  workflows?: OnboardingFormWorkflowLink[];
  workflows_count?: number;
}

export interface OnboardingReglages {
  mail_chaque_etape: boolean;
  formulaire_actif_id?: number | null;
  formulaire_code?: string;
  formulaire_libelle?: string;
}

export interface WorkflowStudioItem {
  id: number;
  code: string;
  libelle: string;
  description?: string;
  statut?: string;
  type_dossier?: string;
  version?: number;
  version_id?: number;
  etapes?: WorkflowStep[];
}

export interface WorkflowStudio {
  workflows: WorkflowStudioItem[];
  roles: WorkflowRole[];
}
