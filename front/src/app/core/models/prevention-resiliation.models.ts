export interface PreventionAgenceRow {
  agence_id: number;
  code_agence: string;
  nom: string;
  categorie: string;
  pos_id: string;
  fp_agent: string;
  region: string;
  zone: string;
  responsable_zone: string;
  derniere_tx: string | null;
  jours_inactivite: number | null;
  jours_actifs_30: number;
  volume_30: number;
  volume_60: number;
  volume_60_avant: number;
  ratio_60: number | null;
  wu_30: number;
  produits_30: number;
}

export interface PreventionListes {
  as_of: string;
  prioritaires: PreventionAgenceRow[];
  baisses: PreventionAgenceRow[];
  silencieuses: PreventionAgenceRow[];
}

export type PreventionPane = 'prioritaires' | 'baisses' | 'silencieuses';
