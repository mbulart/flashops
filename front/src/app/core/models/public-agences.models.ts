export interface PublicAgenceGeo {
  agenceId: number;
  code: string;
  nom: string;
  adresse: string;
  latitude: number;
  longitude: number;
  categorie?: string;
  volume?: number;
  montant?: number;
  devise?: string;
}
