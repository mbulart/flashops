package com.flashops.api.analyse;

import com.flashops.api.analyse.AgenceAnalyseDtos.Alerte;
import com.flashops.api.analyse.AgenceAnalyseDtos.AgenceBrief;
import com.flashops.api.analyse.AgenceAnalyseDtos.Croisement;
import com.flashops.api.analyse.AgenceAnalyseDtos.CroisementRow;
import com.flashops.api.analyse.AgenceAnalyseDtos.FluxPage;
import com.flashops.api.analyse.AgenceAnalyseDtos.FluxRow;
import com.flashops.api.analyse.AgenceAnalyseDtos.JourPoint;
import com.flashops.api.analyse.AgenceAnalyseDtos.Serie;
import com.flashops.api.analyse.AgenceAnalyseDtos.Synthese;
import com.flashops.api.analyse.AgenceAnalyseDtos.WalletPage;
import com.flashops.api.analyse.AgenceAnalyseDtos.WalletRow;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AgenceAnalyseService {

  private final AgenceAnalyseRepository repository;

  public AgenceAnalyseService(AgenceAnalyseRepository repository) {
    this.repository = repository;
  }

  public AgenceBrief resolve(String q) {
    return repository
        .findAgence(q)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Agence introuvable"));
  }

  public List<AgenceBrief> search(String q, int limit) {
    return repository.searchAgences(q, limit);
  }

  public Synthese synthese(int agenceId, LocalDate from, LocalDate to) {
    AgenceBrief agence = requireAgence(agenceId);
    var totaux = repository.loadTotaux(agenceId, from, to);
    List<JourPoint> jours = repository.loadJours(agenceId, from, to);
    long rafales = totaux.n() == 0 ? 0 : repository.countRafales10s(agenceId, from, to);
    long nuit = totaux.n() == 0 ? 0 : repository.countNuit(agenceId, from, to);
    long refInvalides = totaux.n() == 0 ? 0 : repository.countRefInvalides(agenceId, from, to);
    long wallets = totaux.n() == 0 ? 0 : repository.countWalletsRetraitOk(agenceId, from, to);
    List<AgenceAnalyseRepository.MontantRepete> repetes =
        totaux.n() == 0 ? List.of() : repository.montantsRepetes(agenceId, from, to);

    List<Alerte> alertes = new ArrayList<>();
    JourPoint pic = jours.stream().max(Comparator.comparing(JourPoint::usdOk)).orElse(null);
    BigDecimal mediane = medianeUsd(jours);
    if (pic != null
        && pic.usdOk().compareTo(new BigDecimal("1000")) >= 0
        && mediane.signum() > 0
        && pic.usdOk().compareTo(mediane.multiply(new BigDecimal("8"))) >= 0) {
      alertes.add(
          new Alerte(
              "SPIKE_JOUR",
              "danger",
              "Pic de volume",
              "Le "
                  + pic.jour()
                  + " concentre "
                  + money(pic.usdOk())
                  + " USD de succès, soit nettement plus que la médiane des jours actifs ("
                  + money(mediane)
                  + " USD)."));
    } else if (pic != null
        && pic.usdOk().compareTo(new BigDecimal("5000")) >= 0
        && mediane.compareTo(new BigDecimal("500")) < 0) {
      alertes.add(
          new Alerte(
              "SPIKE_JOUR",
              "danger",
              "Pic de volume",
              "Le " + pic.jour() + " atteint " + money(pic.usdOk()) + " USD de succès, loin du rythme habituel de l'agence."));
    }

    if (totaux.n() >= 20 && totaux.nFail() * 100 / totaux.n() >= 35) {
      alertes.add(
          new Alerte(
              "ECHECS",
              "warning",
              "Taux d'échec élevé",
              totaux.nFail()
                  + " échecs sur "
                  + totaux.n()
                  + " opérations ("
                  + (totaux.nFail() * 100 / totaux.n())
                  + " %). Les reprises après échec doivent être lues avec le journal."));
    }
    if (rafales >= 8) {
      alertes.add(
          new Alerte(
              "RAFALE",
              "danger",
              "Cadence très serrée",
              rafales
                  + " intervalles de moins de 10 secondes entre deux opérations. Une telle cadence est inhabituelle pour un guichet manuel."));
    } else if (rafales >= 3) {
      alertes.add(
          new Alerte(
              "RAFALE",
              "warning",
              "Opérations rapprochées",
              rafales + " intervalles de moins de 10 secondes."));
    }
    if (nuit >= 3) {
      alertes.add(
          new Alerte(
              "NUIT",
              "warning",
              "Activité nocturne",
              nuit + " opérations entre 00 h et 06 h."));
    }
    if (refInvalides >= 5) {
      alertes.add(
          new Alerte(
              "REF_INVALIDE",
              "warning",
              "Références invalides",
              refInvalides + " opérations portent une référence -1 ou 0, souvent associée à un échec opérateur."));
    }
    if (!repetes.isEmpty()) {
      var top = repetes.get(0);
      alertes.add(
          new Alerte(
              "MONTANTS_REPES",
              "warning",
              "Montants ronds répétés",
              "Le "
                  + top.jour()
                  + " : "
                  + top.n()
                  + " succès au même montant de "
                  + money(top.montant())
                  + " USD."));
    }
    if (wallets >= 8 && totaux.usdOk().compareTo(new BigDecimal("3000")) >= 0) {
      alertes.add(
          new Alerte(
              "MULTI_WALLETS",
              "danger",
              "Retraits répartis sur plusieurs wallets",
              wallets
                  + " numéros distincts ont initié un retrait réussi. Sur un retrait, EMETTEUR est le wallet qui a demandé le cash-out ; BENEFICIAIRE vaut souvent CFC et n'identifie pas la personne au guichet."));
    }
    if (totaux.nAttente() > 0 && totaux.n() > 0) {
      alertes.add(
          new Alerte(
              "ATTENTE",
              "info",
              "Opérations en attente",
              totaux.nAttente() + " opération(s) encore en attente sur la période."));
    }

    String niveau = "calme";
    if (alertes.stream().anyMatch(a -> "danger".equals(a.severite()))) {
      niveau = "suspect";
    } else if (alertes.stream().anyMatch(a -> "warning".equals(a.severite()))) {
      niveau = "attention";
    }

    List<String> lecture = new ArrayList<>();
    String label = firstNonBlank(agence.posId(), agence.fpAgent(), agence.codeAgence());
    if (totaux.n() == 0) {
      lecture.add("Aucune opération pour " + agence.nom() + " (" + label + ") sur la période choisie.");
    } else {
      lecture.add(
          agence.nom()
              + " ("
              + label
              + ") compte "
              + totaux.n()
              + " opérations sur "
              + totaux.nJours()
              + " jour(s), dont "
              + totaux.nOk()
              + " succès pour "
              + money(totaux.usdOk())
              + " USD de succès, CDF et FCN convertis au taux système.");
      lecture.add(
          "Première opération : "
              + AgenceAnalyseRepository.ts(totaux.premiere())
              + ". Dernière : "
              + AgenceAnalyseRepository.ts(totaux.derniere())
              + ". Échecs : "
              + totaux.nFail()
              + ". En attente : "
              + totaux.nAttente()
              + ".");
      lecture.add(
          "Lecture des numéros : sur un RETRAIT, EMETTEUR est le wallet qui a initié le cash-out. Sur un DÉPÔT, EMETTEUR vaut souvent CFC et BENEFICIAIRE est le wallet crédité. Le numéro de la personne qui reçoit l'espèce au guichet n'est pas dans les données.");
      if ("suspect".equals(niveau)) {
        lecture.add(
            "Le croisement volume, cadence, wallets et horaires fait ressortir un comportement à contrôler. Le journal, du début à la fin, permet de rejouer la séquence.");
      } else if ("attention".equals(niveau)) {
        lecture.add("Plusieurs signaux méritent une relecture, sans qu'un seul indicateur suffise à conclure.");
      } else {
        lecture.add("Aucun signal fort sur cette période. Les alertes ci-dessous restent disponibles si un seuil est franchi.");
      }
    }

    return new Synthese(
        agence,
        from == null ? null : from.toString(),
        to == null ? null : to.toString(),
        totaux.n(),
        totaux.nOk(),
        totaux.nFail(),
        totaux.nAttente(),
        totaux.usdOk(),
        AgenceAnalyseRepository.ts(totaux.premiere()),
        AgenceAnalyseRepository.ts(totaux.derniere()),
        totaux.nJours(),
        rafales,
        nuit,
        refInvalides,
        wallets,
        niveau,
        lecture,
        alertes);
  }

  public Serie serie(int agenceId, LocalDate from, LocalDate to) {
    requireAgence(agenceId);
    return new Serie(repository.loadJours(agenceId, from, to), repository.loadHeures(agenceId, from, to));
  }

  public WalletPage wallets(int agenceId, LocalDate from, LocalDate to, int page, int size) {
    requireAgence(agenceId);
    int safeSize = Math.min(Math.max(size, 10), 50);
    int safePage = Math.max(page, 0);
    List<WalletRow> rows = repository.loadWallets(agenceId, from, to, safeSize, safePage * safeSize);
    boolean more = rows.size() > safeSize;
    if (more) {
      rows = rows.subList(0, safeSize);
    }
    return new WalletPage(rows, safePage, safeSize, more);
  }

  public Croisement croisement(int agenceId, LocalDate from, LocalDate to) {
    requireAgence(agenceId);
    LocalDate croiseFrom = from;
    LocalDate croiseTo = to;
    String raison = null;
    if (croiseTo == null) {
      croiseTo = LocalDate.now();
    }
    if (croiseFrom == null || ChronoUnit.DAYS.between(croiseFrom, croiseTo) > 31) {
      croiseFrom = croiseTo.minusDays(30);
      raison = "Croisement limité aux 31 derniers jours de la période filtrée.";
    }
    List<CroisementRow> rows = repository.loadCroisement(agenceId, croiseFrom, croiseTo);
    return new Croisement(true, raison, rows);
  }

  public FluxPage flux(int agenceId, LocalDate from, LocalDate to, String afterDate, Long afterId, int size) {
    requireAgence(agenceId);
    int safeSize = Math.min(Math.max(size, 20), 80);
    long cursorId = afterId == null ? 0L : afterId;
    List<FluxRow> rows = repository.loadFlux(agenceId, from, to, afterDate, cursorId, safeSize);
    boolean more = rows.size() > safeSize;
    if (more) {
      rows = rows.subList(0, safeSize);
    }
    FluxRow last = rows.isEmpty() ? null : rows.get(rows.size() - 1);
    return new FluxPage(
        rows,
        last == null ? null : last.dateOperation(),
        last == null ? null : last.operationId(),
        more);
  }

  private AgenceBrief requireAgence(int agenceId) {
    return repository
        .findAgence(String.valueOf(agenceId))
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Agence introuvable"));
  }

  private static BigDecimal medianeUsd(List<JourPoint> jours) {
    List<BigDecimal> values =
        jours.stream().map(JourPoint::usdOk).filter(v -> v.signum() > 0).sorted().toList();
    if (values.isEmpty()) {
      return BigDecimal.ZERO;
    }
    return values.get(values.size() / 2);
  }

  private static String money(BigDecimal value) {
    if (value == null) return "0";
    return String.format(java.util.Locale.FRANCE, "%,d", value.setScale(0, RoundingMode.HALF_UP).longValue())
        .replace('\u00a0', ' ')
        .replace('\u202f', ' ');
  }

  private static String firstNonBlank(String... values) {
    for (String value : values) {
      if (value != null && !value.isBlank()) return value;
    }
    return "—";
  }
}
