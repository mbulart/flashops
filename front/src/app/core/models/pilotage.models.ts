/** Domaine métier pilotage — ne jamais agréger deux domaines entre eux. */
export type PilotageDomaine = 'transfert' | 'monnaie' | 'service';

export type PilotageJourFiltre = '' | 'hors_weekend' | 'feries' | 'par_mois';

export interface PilotageDomaineOption {
  code: PilotageDomaine;
  label: string;
}

export interface PilotageZoneActivite {
  code: string;
  volume: number;
  montant: number;
}

/** Feed live carte provinces. */
export interface PilotageLiveMapTransaction {
  operationId: number;
  dateOperation: string;
  /** Epoch secondes (horloge BDD). */
  tsEpoch: number;
  agenceId: number;
  codeAgence: string;
  agenceNom: string;
  /** FP / pos_id agence (vide si absent). */
  posId: string;
  latitude: number | null;
  longitude: number | null;
  produit: string;
  ecran: string;
  typeOperation: string;
  expediteur: string;
  beneficiaire: string;
  /** Montant (devise des critères). */
  montant: number;
  statut: string;
  /** Référence métier (WU/MG…) — sert à dédupliquer les rejeux ETL. */
  reference: string;
}

export interface PilotageLiveMapTransactions {
  serverTime: string;
  minutes: number;
  items: PilotageLiveMapTransaction[];
}

export interface PilotageMeta {
  domaines: PilotageDomaineOption[];
  devises: string[];
  dataFrom: string | null;
  dataTo: string | null;
  pilotageSchemaReady: boolean;
}

export interface PilotageProduit {
  produitId: number;
  module: string;
  produit: string;
  ecran: string;
  partenaire?: string;
}

export interface PilotageTypeOperation {
  typeOperationId: number;
  libelle: string;
}

export interface PilotageFiltres {
  produits: PilotageProduit[];
  categories: string[];
  typesOperation: PilotageTypeOperation[];
}

export interface PilotageAgence {
  agenceId: number;
  codeAgence: string;
  nom: string | null;
  categorie: string | null;
  pos_id?: string | null;
  fp_agent?: string | null;
}

export interface PilotageAgent {
  agentId: number;
  nom: string;
}

/** Périmètre agence (geo + RZ) — paramètres optionnels des recherches agence/agent. */
export interface PilotageAgenceScope {
  reseauRegions?: string[];
  zoneIds?: number[];
  paysId?: number | null;
  provinceId?: number | null;
  villeIds?: number[];
  territoireId?: number | null;
  communeIds?: number[];
}

export interface PilotageReseauRef {
  id: number;
  code: string;
  libelle: string;
}

/** Couloir origine → destination (code = « pays_origine_id|pays_destination_id »). */
export interface PilotageCouloir {
  code: string;
  label: string;
}

export interface PilotageLocationLabels {
  pays?: string;
  province?: string;
  ville?: string;
  territoire?: string;
  commune?: string;
  region?: string;
  zone?: string;
}

/** Critères validés au clic « Appliquer » (dates en YYYY-MM-DD). */
export interface PilotageCriteria {
  /** Premier domaine, conservé pour l’affichage d’un seul métier. */
  domaine: PilotageDomaine;
  domaines: PilotageDomaine[];
  /** Devise d’affichage (USD si conversion USD+CDF). */
  devise: string;
  /** Devises sélectionnées (filtre multi). */
  devises: string[];
  from: string;
  to: string;
  produitIds: number[];
  /** Libellés choisis dans la liste (pas le détail sens / partenaire). */
  produitLabels: string[];
  partenaire: string;
  modePaiement: '' | 'cash' | 'momo';
  sousProduit: string;
  ecran: string;
  statutUniformes: string[];
  categories: string[];
  agenceIds: number[];
  agentIds: number[];
  typeOperationIds: number[];
  jourFiltre: PilotageJourFiltre;
  paysId: number | null;
  provinceId: number | null;
  villeIds: number[];
  territoireId: number | null;
  communeIds: number[];
  reseauRegions: string[];
  zoneIds: number[];
  couloirCodes: string[];
  /**
   * Nom GeoJSON province (carte / Top provinces), ex. {@code North Kivu}.
   * Distinct de {@code provinceId} (référentiel admin).
   */
  geoProvince?: string | null;
  locationLabels: PilotageLocationLabels;
  /** actif : hors résiliés. tous : les inclure. resilie : seulement elles. */
  contrat?: 'actif' | 'tous' | 'resilie';
}

export interface PilotageKpiBlock {
  volume: number;
  montant: number;
  ticketMoyen: number;
  volumeSucces: number;
  momMontantPct: number | null;
  yoyMontantPct: number | null;
  compareMois: string;
  momStatut: string;
  momReference: number | null;
  momEcart: number | null;
  momPeriode: string;
  yoyStatut: string;
  yoyReference: number | null;
  yoyEcart: number | null;
  yoyPeriode: string;
  commission: number;
  commissionFcn: number;
  commissionAgent: number;
  commissionFcnAgent: number;
}

export interface PilotageTimeseriesPoint {
  jour: string;
  volume: number;
  montant: number;
}

export interface PilotageProductSlice {
  produitId: number;
  module: string;
  produit: string;
  ecran: string;
  partenaire?: string;
  volume: number;
  montant: number;
}

/** Série journalière d’un produit (vue Courbes). */
export interface PilotageProductTimeseriesPoint {
  jour: string;
  produitId: number;
  module: string;
  produit: string;
  ecran: string;
  partenaire?: string;
  volume: number;
  montant: number;
}

export interface PilotageLigneExport {
  agence: string;
  codeAgence: string;
  posId: string;
  nom: string;
  expediteur: string;
  beneficiaire: string;
  telephone: string;
  telephoneExpediteur: string;
  numero: string;
  jour: string;
  montant: number;
  statut: string;
}

export interface PilotageExport {
  agencies: PilotageAgenceRank[];
  lignes: PilotageLigneExport[];
  lignesTronquees: boolean;
  lignesLimite: number;
}

export interface PilotageProductMonthlyRow {
  mois: string;
  produitId: number;
  module: string;
  produit: string;
  ecran: string;
  partenaire?: string;
  volume: number;
  montant: number;
}

export interface PilotageProduitsMensuelExport {
  from: string;
  to: string;
  domaine: string;
  devise: string;
  rows: PilotageProductMonthlyRow[];
}

export interface PilotageAgencePeriodeBucket {
  periode: string;
  label: string;
  periodeDebut: string;
  periodeFin: string;
  volume: number;
  montant: number;
  commission: number;
  commissionFcn: number;
  commissionAgent: number;
  commissionFcnAgent: number;
  agencies: PilotageAgenceRank[];
}

export interface PilotageAgencesPeriodiqueExport {
  grain: 'month' | 'week' | string;
  from: string;
  to: string;
  domaine: string;
  devise: string;
  periods: PilotageAgencePeriodeBucket[];
}

export interface PilotageAgenceProduitRank {
  agenceId: number;
  codeAgence: string;
  nom: string;
  categorie: string;
  posId: string;
  region: string;
  zone: string;
  produitId: number;
  produit: string;
  volume: number;
  montant: number;
  commission: number;
  commissionFcn: number;
  commissionAgent: number;
  commissionFcnAgent: number;
}

export interface PilotageAgenceProduitPeriodeBucket {
  periode: string;
  label: string;
  periodeDebut: string;
  periodeFin: string;
  volume: number;
  montant: number;
  commission: number;
  commissionFcn: number;
  commissionAgent: number;
  commissionFcnAgent: number;
  rows: PilotageAgenceProduitRank[];
}

export interface PilotageAgencesProduitsPeriodiqueExport {
  grain: 'month' | 'week' | string;
  from: string;
  to: string;
  domaine: string;
  devise: string;
  periods: PilotageAgenceProduitPeriodeBucket[];
}

export interface PilotageAgenceRank {
  agenceId: number;
  codeAgence: string;
  nom: string;
  categorie: string;
  posId: string;
  region: string;
  zone: string;
  volume: number;
  montant: number;
  commission: number;
  commissionFcn: number;
  commissionAgent: number;
  commissionFcnAgent: number;
}

export interface PilotageAgenceClassementPage {
  total: number;
  page: number;
  size: number;
  items: PilotageAgenceRank[];
}

export interface PilotageCouloirRank {
  code: string;
  label: string;
  volume: number;
  montant: number;
}

export interface PilotageCouloirClassementPage {
  total: number;
  page: number;
  size: number;
  items: PilotageCouloirRank[];
}

/** Zone réseau commerciale (réponse légère `/zones/classement`). */
export interface PilotageReseauZoneRank {
  zoneId: number;
  zone: string;
  region: string;
  volume: number;
  montant: number;
}

/** Ligne affichée pour Top provinces / régions / zones (pagination front). */
export interface PilotageGeoRankRow {
  code: string;
  label: string;
  detail?: string;
  volume: number;
  montant: number;
}

export interface PilotageAgenceFiche {
  agenceId: number;
  codeAgence: string;
  nom: string;
  nom_commercial?: string;
  categorie: string;
  posId: string;
  region: string;
  zone: string;
  ville: string;
  commune: string;
  province: string;
  pays: string;
  latitude: number | null;
  longitude: number | null;
}

export interface PilotageAgenceTransaction {
  operationId: number;
  jour: string;
  heure: string;
  produit: string;
  ecran: string;
  type_operation: string;
  operateur: string;
  expediteur: string;
  beneficiaire: string;
  statut: string;
  commentaire: string;
  montant: number;
}

export interface PilotageAgenceTransactionsPage {
  total: number;
  page: number;
  size: number;
  moyenne: number;
  montantTotal: number;
  montant_wallet_entree: number;
  montant_wallet_sortie: number;
  lignes: PilotageAgenceTransaction[];
}

/** Liste globale module Transactions. */
export interface PilotageTransactionListItem {
  operationId: number;
  jour: string;
  heure: string;
  agenceId: number;
  code_agence: string;
  agence_nom: string;
  produit: string;
  ecran: string;
  type_operation: string;
  operateur: string;
  expediteur: string;
  beneficiaire: string;
  statut: string;
  devise: string;
  montant: number;
}

export interface PilotageTransactionsPage {
  total: number;
  page: number;
  size: number;
  moyenne: number;
  montantTotal: number;
  lignes: PilotageTransactionListItem[];
}

export interface PilotageTransactionDetail {
  operationId: number;
  jour: string;
  heure: string;
  date_operation: string;
  reference: string;
  source_id: string;
  id_externe: string;
  cle_metier: string;
  agenceId: number;
  code_agence: string;
  agence_nom: string;
  pos_id: string;
  fp_agent: string;
  produit: string;
  module: string;
  ecran: string;
  partenaire: string;
  operateur: string;
  expediteur: string;
  beneficiaire: string;
  telephone: string;
  telephone_expediteur: string;
  numero_abonnement: string;
  numero_id: string;
  commentaire: string;
  statut: string;
  devise: string;
  devise_reception: string;
  type_operation: string;
  pays_origine: string;
  pays_destination: string;
  ville_origine: string;
  montant: number | null;
  montant_total: number | null;
  montant_caisse: number | null;
  montant_paye: number | null;
  frais: number | null;
  taxes: number | null;
  marge: number | null;
  commission: number | null;
  commission_fcn: number | null;
  commission_agent: number | null;
  commission_fcn_agent: number | null;
  taux: number | null;
  montant_reception: number | null;
  taux_change: boolean | null;
}

export interface PilotageAgenceGeoPoint {
  agenceId: number;
  codeAgence: string;
  nom: string;
  latitude: number;
  longitude: number;
  volume: number;
  montant: number;
  categorie?: string;
}

export interface PilotageBundle {
  from: string;
  to: string;
  domaine: PilotageDomaine;
  devise: string;
  kpis: PilotageKpiBlock;
  timeseries: PilotageTimeseriesPoint[];
  products: PilotageProductSlice[];
  productTimeseries: PilotageProductTimeseriesPoint[];
  agencies: PilotageAgenceRank[];
  geoPoints: PilotageAgenceGeoPoint[];
  couloirIgnored: boolean;
}
