package com.flashops.api.web.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;

public final class AgenceAdminDtos {

  private AgenceAdminDtos() {}

  public record AgenceAdminRow(
      int agenceId,
      @JsonProperty("code_agence") String codeAgence,
      String nom,
      @JsonProperty("nom_commercial") String nomCommercial,
      String categorie,
      @JsonProperty("pos_id") String posId,
      @JsonProperty("fp_agent") String fpAgent,
      String ville,
      String commune,
      String province,
      String pays,
      String adresse,
      BigDecimal latitude,
      BigDecimal longitude,
      Integer regionId,
      Integer zoneId,
      String region,
      String zone,
      @JsonProperty("responsable_zone") String responsableZone,
      @JsonProperty("responsable_zone_id") Integer responsableZoneId,
      Integer parentAgenceId,
      @JsonProperty("mere_code") String mereCode,
      @JsonProperty("mere_nom") String mereNom,
      @JsonProperty("groupe_sag_id") Integer groupeSagId,
      @JsonProperty("groupe_sag") String groupeSag,
      @JsonProperty("premiere_transaction") String premiereTransaction,
      @JsonProperty("derniere_transaction") String derniereTransaction,
      /** Nouveau | Actif | Inactif */
      @JsonProperty("statut_activite") String statutActivite,
      /** Jours depuis la dernière tx ; null si aucune activité connue. */
      @JsonProperty("jours_inactivite") Integer joursInactivite) {}

  public record AgenceAdminPage(
      long total, int page, int size, List<AgenceAdminRow> items) {}

  public record AgenceAdminInput(
      @NotBlank @Size(max = 80) @JsonProperty("code_agence") String codeAgence,
      @NotBlank @Size(max = 200) String nom,
      @Size(max = 200) @JsonProperty("nom_commercial") String nomCommercial,
      @Size(max = 80) String categorie,
      @Size(max = 80) @JsonProperty("pos_id") String posId,
      @Size(max = 80) @JsonProperty("fp_agent") String fpAgent,
      @Size(max = 120) String ville,
      @Size(max = 120) String commune,
      @Size(max = 120) String province,
      @Size(max = 80) String pays,
      @Size(max = 500) String adresse,
      BigDecimal latitude,
      BigDecimal longitude,
      Integer regionId,
      Integer zoneId,
      Integer parentAgenceId,
      @JsonProperty("groupe_sag_id") Integer groupeSagId,
      @JsonProperty("responsable_zone_id") Integer responsableZoneId) {}

  public record GroupeSagOption(int id, String code, String libelle) {}

  public record ProduitOption(
      int produitId, String module, String produit, String ecran, String partenaire) {}
}
