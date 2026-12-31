package com.flashops.api.web.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

public final class PreventionResiliationDtos {

  private PreventionResiliationDtos() {}

  public record AgenceRow(
      @JsonProperty("agence_id") int agenceId,
      @JsonProperty("code_agence") String codeAgence,
      String nom,
      String categorie,
      @JsonProperty("pos_id") String posId,
      @JsonProperty("fp_agent") String fpAgent,
      String region,
      String zone,
      @JsonProperty("responsable_zone") String responsableZone,
      @JsonProperty("derniere_tx") String derniereTx,
      @JsonProperty("jours_inactivite") Integer joursInactivite,
      @JsonProperty("jours_actifs_30") int joursActifs30,
      @JsonProperty("volume_30") long volume30,
      @JsonProperty("volume_60") long volume60,
      @JsonProperty("volume_60_avant") long volume60Avant,
      @JsonProperty("ratio_60") Double ratio60,
      @JsonProperty("wu_30") long wu30,
      @JsonProperty("produits_30") int produits30) {}

  public record Listes(
      @JsonProperty("as_of") String asOf,
      List<AgenceRow> prioritaires,
      List<AgenceRow> baisses,
      List<AgenceRow> silencieuses) {}
}
