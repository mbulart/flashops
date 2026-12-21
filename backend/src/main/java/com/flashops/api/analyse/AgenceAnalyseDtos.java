package com.flashops.api.analyse;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.math.BigDecimal;
import java.util.List;

public final class AgenceAnalyseDtos {

  private AgenceAnalyseDtos() {}

  public record AgenceBrief(
      @JsonProperty("agence_id") int agenceId,
      @JsonProperty("code_agence") String codeAgence,
      String nom,
      String categorie,
      @JsonProperty("pos_id") String posId,
      @JsonProperty("fp_agent") String fpAgent,
      @JsonProperty("contrat_statut") String contratStatut,
      String ville,
      String province) {}

  public record JourPoint(
      String jour,
      long n,
      @JsonProperty("n_ok") long nOk,
      @JsonProperty("n_fail") long nFail,
      @JsonProperty("usd_ok") BigDecimal usdOk) {}

  public record HeurePoint(int heure, long n, @JsonProperty("n_ok") long nOk) {}

  public record Serie(List<JourPoint> jours, List<HeurePoint> heures) {}

  public record Alerte(String code, String severite, String titre, String detail) {}

  public record Synthese(
      AgenceBrief agence,
      String from,
      String to,
      long n,
      @JsonProperty("n_ok") long nOk,
      @JsonProperty("n_fail") long nFail,
      @JsonProperty("n_attente") long nAttente,
      @JsonProperty("usd_ok") BigDecimal usdOk,
      @JsonProperty("premiere") String premiere,
      @JsonProperty("derniere") String derniere,
      @JsonProperty("n_jours") int nJours,
      @JsonProperty("rafales_10s") long rafales10s,
      long nuit,
      @JsonProperty("ref_invalides") long refInvalides,
      @JsonProperty("n_wallets_retrait") long nWalletsRetrait,
      String niveau,
      List<String> lecture,
      List<Alerte> alertes) {}

  public record WalletRow(
      String wallet,
      String sens,
      String produit,
      long n,
      @JsonProperty("n_ok") long nOk,
      @JsonProperty("usd_ok") BigDecimal usdOk,
      @JsonProperty("usd_fail") BigDecimal usdFail) {}

  public record WalletPage(List<WalletRow> items, int page, int size, boolean more) {}

  public record CroisementRow(
      String wallet,
      @JsonProperty("usd_ok_ici") BigDecimal usdOkIci,
      @JsonProperty("autres_agences") int autresAgences,
      String ailleurs) {}

  public record Croisement(boolean disponible, String raison, List<CroisementRow> items) {}

  public record FluxRow(
      @JsonProperty("operation_id") long operationId,
      @JsonProperty("date_operation") String dateOperation,
      String sens,
      String produit,
      String statut,
      BigDecimal montant,
      String devise,
      String wallet,
      String beneficiaire,
      String reference) {}

  public record FluxPage(
      List<FluxRow> items,
      @JsonProperty("next_date") String nextDate,
      @JsonProperty("next_id") Long nextId,
      boolean more) {}
}
