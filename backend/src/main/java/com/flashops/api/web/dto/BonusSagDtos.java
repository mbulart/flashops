package com.flashops.api.web.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.math.BigDecimal;
import java.util.List;

public final class BonusSagDtos {

  private BonusSagDtos() {}

  public record BonusSagGroupRow(
      @JsonProperty("groupe_sag_id") int groupeSagId,
      String code,
      String libelle,
      @JsonProperty("regle_fmi") boolean regleFmi,
      @JsonProperty("envoi_nb") long envoiNb,
      @JsonProperty("envoi_montant") BigDecimal envoiMontant,
      @JsonProperty("envoi_commission") BigDecimal envoiCommission,
      @JsonProperty("retrait_nb") long retraitNb,
      @JsonProperty("retrait_montant") BigDecimal retraitMontant,
      @JsonProperty("retrait_commission") BigDecimal retraitCommission,
      @JsonProperty("montant_total") BigDecimal montantTotal,
      @JsonProperty("commission_total") BigDecimal commissionTotal,
      @JsonProperty("bonus_valeur") BigDecimal bonusValeur,
      @JsonProperty("bonus_commission") BigDecimal bonusCommission,
      @JsonProperty("bonus_total") BigDecimal bonusTotal) {}

  public record BonusSagAgenceRow(
      @JsonProperty("agence_id") int agenceId,
      @JsonProperty("code_agence") String codeAgence,
      String nom,
      @JsonProperty("pos_id") String posId,
      @JsonProperty("fp_agent") String fpAgent,
      @JsonProperty("groupe_sag_id") int groupeSagId,
      @JsonProperty("groupe_sag") String groupeSag,
      @JsonProperty("regle_fmi") boolean regleFmi,
      @JsonProperty("envoi_nb") long envoiNb,
      @JsonProperty("envoi_montant") BigDecimal envoiMontant,
      @JsonProperty("envoi_commission") BigDecimal envoiCommission,
      @JsonProperty("retrait_nb") long retraitNb,
      @JsonProperty("retrait_montant") BigDecimal retraitMontant,
      @JsonProperty("retrait_commission") BigDecimal retraitCommission,
      @JsonProperty("montant_total") BigDecimal montantTotal,
      @JsonProperty("commission_total") BigDecimal commissionTotal,
      @JsonProperty("bonus_valeur") BigDecimal bonusValeur,
      @JsonProperty("bonus_commission") BigDecimal bonusCommission,
      @JsonProperty("bonus_total") BigDecimal bonusTotal) {}

  public record BonusSagEcarts(
      @JsonProperty("ops_hors_groupe") long opsHorsGroupe,
      @JsonProperty("montant_hors_groupe") BigDecimal montantHorsGroupe,
      @JsonProperty("ops_autre_ecran") long opsAutreEcran) {}

  public record BonusSagTotals(
      @JsonProperty("nb_groupes") int nbGroupes,
      @JsonProperty("envoi_nb") long envoiNb,
      @JsonProperty("envoi_montant") BigDecimal envoiMontant,
      @JsonProperty("retrait_nb") long retraitNb,
      @JsonProperty("retrait_montant") BigDecimal retraitMontant,
      @JsonProperty("montant_total") BigDecimal montantTotal,
      @JsonProperty("commission_total") BigDecimal commissionTotal,
      @JsonProperty("bonus_valeur") BigDecimal bonusValeur,
      @JsonProperty("bonus_commission") BigDecimal bonusCommission,
      @JsonProperty("bonus_total") BigDecimal bonusTotal) {}

  public record BonusSagParametres(
      String from,
      String to,
      @JsonProperty("produit_ids") List<Integer> produitIds,
      @JsonProperty("taux_valeur") BigDecimal tauxValeur,
      @JsonProperty("taux_commission_fmi") BigDecimal tauxCommissionFmi,
      @JsonProperty("statut") String statut) {}

  public record BonusSagResult(
      BonusSagParametres parametres,
      BonusSagTotals totals,
      BonusSagEcarts ecarts,
      List<BonusSagGroupRow> groupes,
      List<BonusSagAgenceRow> agences) {}
}
