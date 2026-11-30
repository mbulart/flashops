package com.flashops.api.web.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

public final class VitrineDtos {
  private VitrineDtos() {}

  public record Produit(
      long id,
      String code,
      String libelle,
      String description,
      String service,
      @JsonProperty("image_url") String imageUrl,
      @JsonProperty("image_defaut") String imageDefaut,
      @JsonProperty("image_personnalisee") boolean imagePersonnalisee,
      int colonne,
      int ordre,
      Boolean actif) {}

  public record Saisie(
      String libelle,
      String description,
      String service,
      Integer colonne,
      Integer ordre,
      Boolean actif) {}
}
