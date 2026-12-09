export interface BonusSagGroupRow {
  groupe_sag_id: number;
  code: string;
  libelle: string;
  regle_fmi: boolean;
  envoi_nb: number;
  envoi_montant: number;
  envoi_commission: number;
  retrait_nb: number;
  retrait_montant: number;
  retrait_commission: number;
  montant_total: number;
  commission_total: number;
  bonus_valeur: number;
  bonus_commission: number;
  bonus_total: number;
}

export interface BonusSagAgenceRow {
  agence_id: number;
  code_agence: string;
  nom: string;
  pos_id: string;
  fp_agent: string;
  groupe_sag_id: number;
  groupe_sag: string;
  regle_fmi: boolean;
  envoi_nb: number;
  envoi_montant: number;
  envoi_commission: number;
  retrait_nb: number;
  retrait_montant: number;
  retrait_commission: number;
  montant_total: number;
  commission_total: number;
  bonus_valeur: number;
  bonus_commission: number;
  bonus_total: number;
}

export interface BonusSagEcarts {
  ops_hors_groupe: number;
  montant_hors_groupe: number;
  ops_autre_ecran: number;
}

export interface BonusSagTotals {
  nb_groupes: number;
  envoi_nb: number;
  envoi_montant: number;
  retrait_nb: number;
  retrait_montant: number;
  montant_total: number;
  commission_total: number;
  bonus_valeur: number;
  bonus_commission: number;
  bonus_total: number;
}

export interface BonusSagParametres {
  from: string;
  to: string;
  produit_ids: number[];
  taux_valeur: number;
  taux_commission_fmi: number;
  statut: string;
}

export interface BonusSagResult {
  parametres: BonusSagParametres;
  totals: BonusSagTotals;
  ecarts: BonusSagEcarts;
  groupes: BonusSagGroupRow[];
  agences: BonusSagAgenceRow[];
}

export interface BonusSagFilters {
  from: string;
  to: string;
  produit_ids?: number[];
}
