package com.flashops.api.external;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

public final class ExternalAgencesDtos {

  private ExternalAgencesDtos() {}

  public record AgencesActiviteRequest(
      /** Une catégorie ou plusieurs (ex. SAG, CFC). Filtre exact case-insensitive sur dim_agence.categorie. */
      Object categorie,
      /** Mois d'activité 1–12. */
      Integer mois,
      /** Année d'activité (ex. 2026). */
      Integer annee,
      /**
       * Produits à considérer pour l'activité. Si omis / vide : Western Union, MoneyGram, RIA
       * (envois + retraits).
       */
      @JsonProperty("produit_ids") List<Integer> produitIds) {}

  public record AgenceActiviteRow(
      @JsonProperty("flash_id") String flashId,
      @JsonProperty("nom_agence") String nomAgence,
      @JsonProperty("groupe_sag") String groupeSag,
      String categorie,
      String region) {}
}
