package com.flashops.api.bonus;

import com.flashops.api.bonus.BonusSagRepository.EcartCounts;
import com.flashops.api.bonus.BonusSagRepository.SensAggRow;
import com.flashops.api.web.dto.BonusSagDtos.BonusSagAgenceRow;
import com.flashops.api.web.dto.BonusSagDtos.BonusSagEcarts;
import com.flashops.api.web.dto.BonusSagDtos.BonusSagGroupRow;
import com.flashops.api.web.dto.BonusSagDtos.BonusSagParametres;
import com.flashops.api.web.dto.BonusSagDtos.BonusSagResult;
import com.flashops.api.web.dto.BonusSagDtos.BonusSagTotals;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class BonusSagService {

  /** 0,15 % des valeurs de transactions. */
  public static final BigDecimal TAUX_VALEUR = new BigDecimal("0.0015");

  /** 10 % sur commissions — groupe SAG FMI uniquement. */
  public static final BigDecimal TAUX_COMMISSION_FMI = new BigDecimal("0.10");

  private static final String STATUT = "Succès";
  private static final int MONEY_SCALE = 6;

  private final BonusSagRepository repo;

  public BonusSagService(BonusSagRepository repo) {
    this.repo = repo;
  }

  public BonusSagResult calcul(
      String from, String to, List<Integer> produitIds, List<Integer> restrictAgenceIds) {
    String fromDate = requireDate(from, "from");
    String toDate = requireDate(to, "to");
    if (LocalDate.parse(fromDate).isAfter(LocalDate.parse(toDate))) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "from must be <= to");
    }
    List<Integer> produits = cleanIds(produitIds);

    List<SensAggRow> byGroupe = repo.aggregateByGroupe(fromDate, toDate, produits, restrictAgenceIds);
    List<SensAggRow> byAgence = repo.aggregateByAgence(fromDate, toDate, produits, restrictAgenceIds);
    EcartCounts ecarts = repo.countEcarts(fromDate, toDate, produits, restrictAgenceIds);

    List<BonusSagGroupRow> groupes = pivotGroupes(byGroupe);
    List<BonusSagAgenceRow> agences = pivotAgences(byAgence);
    BonusSagTotals totals = sumTotals(groupes);

    return new BonusSagResult(
        new BonusSagParametres(
            fromDate, toDate, produits, TAUX_VALEUR, TAUX_COMMISSION_FMI, STATUT),
        totals,
        new BonusSagEcarts(
            ecarts.opsHorsGroupe(), ecarts.montantHorsGroupe(), ecarts.opsAutreEcran()),
        groupes,
        agences);
  }

  private static List<BonusSagGroupRow> pivotGroupes(List<SensAggRow> rows) {
    Map<Integer, Acc> map = new LinkedHashMap<>();
    for (SensAggRow r : rows) {
      Acc acc =
          map.computeIfAbsent(
              r.groupeSagId(),
              id -> new Acc(id, r.code(), r.libelle(), isFmi(r.code(), r.libelle())));
      applySens(acc, r);
    }
    List<BonusSagGroupRow> out = new ArrayList<>(map.size());
    for (Acc a : map.values()) {
      out.add(a.toGroupRow());
    }
    out.sort(Comparator.comparing(BonusSagGroupRow::libelle, String.CASE_INSENSITIVE_ORDER));
    return out;
  }

  private static List<BonusSagAgenceRow> pivotAgences(List<SensAggRow> rows) {
    Map<Integer, Acc> map = new LinkedHashMap<>();
    for (SensAggRow r : rows) {
      Acc acc =
          map.computeIfAbsent(
              r.agenceId(),
              id ->
                  new Acc(
                      r.groupeSagId(),
                      "",
                      r.libelle(),
                      isFmi("", r.libelle()),
                      id,
                      r.codeAgence(),
                      r.nom(),
                      r.posId(),
                      r.fpAgent()));
      applySens(acc, r);
    }
    List<BonusSagAgenceRow> out = new ArrayList<>(map.size());
    for (Acc a : map.values()) {
      out.add(a.toAgenceRow());
    }
    out.sort(
        Comparator.comparing(BonusSagAgenceRow::groupeSag, String.CASE_INSENSITIVE_ORDER)
            .thenComparing(BonusSagAgenceRow::nom, String.CASE_INSENSITIVE_ORDER));
    return out;
  }

  private static void applySens(Acc acc, SensAggRow r) {
    if ("envoi".equals(r.sens())) {
      acc.envoiNb += r.nb();
      acc.envoiMontant = acc.envoiMontant.add(nz(r.montant()));
      acc.envoiCommission = acc.envoiCommission.add(nz(r.commission()));
    } else if ("retrait".equals(r.sens())) {
      acc.retraitNb += r.nb();
      acc.retraitMontant = acc.retraitMontant.add(nz(r.montant()));
      acc.retraitCommission = acc.retraitCommission.add(nz(r.commission()));
    }
  }

  private static BonusSagTotals sumTotals(List<BonusSagGroupRow> groupes) {
    long envoiNb = 0;
    long retraitNb = 0;
    BigDecimal envoiMontant = BigDecimal.ZERO;
    BigDecimal retraitMontant = BigDecimal.ZERO;
    BigDecimal montantTotal = BigDecimal.ZERO;
    BigDecimal commissionTotal = BigDecimal.ZERO;
    BigDecimal bonusValeur = BigDecimal.ZERO;
    BigDecimal bonusCommission = BigDecimal.ZERO;
    BigDecimal bonusTotal = BigDecimal.ZERO;
    for (BonusSagGroupRow g : groupes) {
      envoiNb += g.envoiNb();
      retraitNb += g.retraitNb();
      envoiMontant = envoiMontant.add(g.envoiMontant());
      retraitMontant = retraitMontant.add(g.retraitMontant());
      montantTotal = montantTotal.add(g.montantTotal());
      commissionTotal = commissionTotal.add(g.commissionTotal());
      bonusValeur = bonusValeur.add(g.bonusValeur());
      bonusCommission = bonusCommission.add(g.bonusCommission());
      bonusTotal = bonusTotal.add(g.bonusTotal());
    }
    return new BonusSagTotals(
        groupes.size(),
        envoiNb,
        money(envoiMontant),
        retraitNb,
        money(retraitMontant),
        money(montantTotal),
        money(commissionTotal),
        money(bonusValeur),
        money(bonusCommission),
        money(bonusTotal));
  }

  static boolean isFmi(String code, String libelle) {
    String c = code == null ? "" : code.toLowerCase(Locale.ROOT);
    String l = libelle == null ? "" : libelle.toLowerCase(Locale.ROOT);
    return c.contains("fmi") || l.contains("fmi");
  }

  private static BigDecimal computeBonusValeur(BigDecimal montantTotal) {
    return money(nz(montantTotal).multiply(TAUX_VALEUR));
  }

  private static BigDecimal computeBonusCommission(boolean fmi, BigDecimal commissionTotal) {
    if (!fmi) {
      return money(BigDecimal.ZERO);
    }
    return money(nz(commissionTotal).multiply(TAUX_COMMISSION_FMI));
  }

  private static BigDecimal money(BigDecimal v) {
    return nz(v).setScale(MONEY_SCALE, RoundingMode.HALF_UP);
  }

  private static BigDecimal nz(BigDecimal v) {
    return v == null ? BigDecimal.ZERO : v;
  }

  private static String requireDate(String raw, String field) {
    if (raw == null || raw.isBlank()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, field + " is required");
    }
    try {
      return LocalDate.parse(raw.trim()).toString();
    } catch (DateTimeParseException ex) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, field + " must be yyyy-MM-dd");
    }
  }

  private static List<Integer> cleanIds(List<Integer> ids) {
    if (ids == null || ids.isEmpty()) {
      return List.of();
    }
    List<Integer> out = new ArrayList<>();
    for (Integer id : ids) {
      if (id != null && id > 0) {
        out.add(id);
      }
    }
    return List.copyOf(out);
  }

  private static final class Acc {
    final int groupeSagId;
    final String code;
    final String libelle;
    final boolean fmi;
    final int agenceId;
    final String codeAgence;
    final String nom;
    final String posId;
    final String fpAgent;
    long envoiNb;
    BigDecimal envoiMontant = BigDecimal.ZERO;
    BigDecimal envoiCommission = BigDecimal.ZERO;
    long retraitNb;
    BigDecimal retraitMontant = BigDecimal.ZERO;
    BigDecimal retraitCommission = BigDecimal.ZERO;

    Acc(int groupeSagId, String code, String libelle, boolean fmi) {
      this(groupeSagId, code, libelle, fmi, 0, "", "", "", "");
    }

    Acc(
        int groupeSagId,
        String code,
        String libelle,
        boolean fmi,
        int agenceId,
        String codeAgence,
        String nom,
        String posId,
        String fpAgent) {
      this.groupeSagId = groupeSagId;
      this.code = code == null ? "" : code;
      this.libelle = libelle == null ? "" : libelle;
      this.fmi = fmi;
      this.agenceId = agenceId;
      this.codeAgence = codeAgence == null ? "" : codeAgence;
      this.nom = nom == null ? "" : nom;
      this.posId = posId == null ? "" : posId;
      this.fpAgent = fpAgent == null ? "" : fpAgent;
    }

    BonusSagGroupRow toGroupRow() {
      BigDecimal montantTotal = money(envoiMontant.add(retraitMontant));
      BigDecimal commissionTotal = money(envoiCommission.add(retraitCommission));
      BigDecimal bonusValeur = computeBonusValeur(montantTotal);
      BigDecimal bonusCommission = computeBonusCommission(fmi, commissionTotal);
      return new BonusSagGroupRow(
          groupeSagId,
          code,
          libelle,
          fmi,
          envoiNb,
          money(envoiMontant),
          money(envoiCommission),
          retraitNb,
          money(retraitMontant),
          money(retraitCommission),
          montantTotal,
          commissionTotal,
          bonusValeur,
          bonusCommission,
          money(bonusValeur.add(bonusCommission)));
    }

    BonusSagAgenceRow toAgenceRow() {
      BigDecimal montantTotal = money(envoiMontant.add(retraitMontant));
      BigDecimal commissionTotal = money(envoiCommission.add(retraitCommission));
      BigDecimal bonusValeur = computeBonusValeur(montantTotal);
      BigDecimal bonusCommission = computeBonusCommission(fmi, commissionTotal);
      return new BonusSagAgenceRow(
          agenceId,
          codeAgence,
          nom,
          posId,
          fpAgent,
          groupeSagId,
          libelle,
          fmi,
          envoiNb,
          money(envoiMontant),
          money(envoiCommission),
          retraitNb,
          money(retraitMontant),
          money(retraitCommission),
          montantTotal,
          commissionTotal,
          bonusValeur,
          bonusCommission,
          money(bonusValeur.add(bonusCommission)));
    }
  }
}
