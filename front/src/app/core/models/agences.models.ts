export interface AgenceAdmin {
  agenceId: number;
  code_agence: string;
  nom: string;
  nom_commercial: string;
  categorie: string;
  pos_id: string;
  fp_agent: string;
  ville: string;
  commune: string;
  province: string;
  pays: string;
  adresse: string;
  latitude: number | null;
  longitude: number | null;
  regionId: number | null;
  zoneId: number | null;
  region: string;
  zone: string;
  responsable_zone: string;
  responsable_zone_id: number | null;
  parentAgenceId: number | null;
  mere_code: string;
  mere_nom: string;
  groupe_sag_id?: number | null;
  groupe_sag?: string | null;
  premiere_transaction: string | null;
  derniere_transaction: string | null;
  /** Nouveau | Actif | Inactif */
  statut_activite: 'Nouveau' | 'Actif' | 'Inactif' | string;
  /** Jours depuis la dernière transaction ; null = aucune tx connue. */
  jours_inactivite?: number | null;
}

export interface AgenceAdminPage {
  total: number;
  page: number;
  size: number;
  items: AgenceAdmin[];
}

export interface AgenceAdminInput {
  code_agence: string;
  nom: string;
  nom_commercial?: string;
  categorie?: string;
  pos_id?: string;
  fp_agent?: string;
  ville?: string;
  commune?: string;
  province?: string;
  pays?: string;
  adresse?: string;
  latitude?: number | null;
  longitude?: number | null;
  regionId?: number | null;
  zoneId?: number | null;
  parentAgenceId?: number | null;
  groupe_sag_id?: number | null;
  responsable_zone_id?: number | null;
}

export interface GroupeSagOption {
  id: number;
  code: string;
  libelle: string;
}

export interface AgenceProduitOption {
  produitId: number;
  module: string;
  produit: string;
  ecran: string;
  partenaire?: string;
}

export interface AgenceAdminFilters {
  q?: string;
  identifiant?: string;
  region_ids?: number[];
  zone_id?: number | null;
  ville?: string;
  commune?: string;
  province?: string;
  pays?: string;
  categories?: string[];
  /** Produits : agences ayant transacté au moins une fois sur l’un d’eux. */
  produit_ids?: number[];
  activity_days?: number | null;
  /**
   * Dernière transaction dans l'année en cours, entre N et N+10 jours.
   */
  inactive_since_days?: number | null;
  /** Mois civil d'activité (YYYY-MM) : au moins une transaction dans le mois. */
  activity_month?: string | null;
  /** Année civile de la 1ʳᵉ transaction. */
  premiere_tx_year?: number | null;
  /** Nouveau | Actif | Inactif */
  statut_activite?: string[];
  from?: string;
  to?: string;
  parent_agence_id?: number | null;
  sans_coords?: boolean;
  page?: number;
  size?: number;
}

/** Catégories réseau Flash affichées par défaut dans le registre. */
export const DEFAULT_AGENCE_CATEGORIES = ['SAG WU', 'Franchise BGFI', 'CFC'] as const;
