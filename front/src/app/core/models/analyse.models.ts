export interface AnalyseAgence {
  agence_id: number;
  code_agence: string;
  nom: string;
  categorie: string;
  pos_id: string;
  fp_agent: string;
  contrat_statut: string;
  ville: string;
  province: string;
}

export interface AnalyseAlerte {
  code: string;
  severite: 'danger' | 'warning' | 'info' | string;
  titre: string;
  detail: string;
}

export interface AnalyseSynthese {
  agence: AnalyseAgence;
  from: string | null;
  to: string | null;
  n: number;
  n_ok: number;
  n_fail: number;
  n_attente: number;
  usd_ok: number;
  premiere: string | null;
  derniere: string | null;
  n_jours: number;
  rafales_10s: number;
  nuit: number;
  ref_invalides: number;
  n_wallets_retrait: number;
  niveau: 'calme' | 'attention' | 'suspect' | string;
  lecture: string[];
  alertes: AnalyseAlerte[];
}

export interface AnalyseJour {
  jour: string;
  n: number;
  n_ok: number;
  n_fail: number;
  usd_ok: number;
}

export interface AnalyseHeure {
  heure: number;
  n: number;
  n_ok: number;
}

export interface AnalyseSerie {
  jours: AnalyseJour[];
  heures: AnalyseHeure[];
}

export interface AnalyseWallet {
  wallet: string;
  sens: string;
  produit: string;
  n: number;
  n_ok: number;
  usd_ok: number;
  usd_fail: number;
}

export interface AnalyseWalletPage {
  items: AnalyseWallet[];
  page: number;
  size: number;
  more: boolean;
}

export interface AnalyseCroisementRow {
  wallet: string;
  usd_ok_ici: number;
  autres_agences: number;
  ailleurs: string;
}

export interface AnalyseCroisement {
  disponible: boolean;
  raison: string | null;
  items: AnalyseCroisementRow[];
}

export interface AnalyseFluxRow {
  operation_id: number;
  date_operation: string;
  sens: string;
  produit: string;
  statut: string;
  montant: number;
  devise: string;
  wallet: string;
  beneficiaire: string;
  reference: string;
}

export interface AnalyseFluxPage {
  items: AnalyseFluxRow[];
  next_date: string | null;
  next_id: number | null;
  more: boolean;
}

export interface AnalysePeriode {
  from?: string;
  to?: string;
}
