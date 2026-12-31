package com.flashops.api.prevention;

import com.flashops.api.prevention.PreventionResiliationRepository.AgenceMetrics;
import com.flashops.api.web.dto.PreventionResiliationDtos.AgenceRow;
import com.flashops.api.web.dto.PreventionResiliationDtos.Listes;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class PreventionResiliationService {

  private final PreventionResiliationRepository repository;

  public PreventionResiliationService(PreventionResiliationRepository repository) {
    this.repository = repository;
  }

  public Listes listes(List<Integer> restrictAgenceIds) {
    List<AgenceMetrics> rows = repository.loadSagActives(restrictAgenceIds);
    var prioritaires = new ArrayList<AgenceRow>();
    var baisses = new ArrayList<AgenceRow>();
    var silencieuses = new ArrayList<AgenceRow>();
    for (AgenceMetrics m : rows) {
      AgenceRow row = toRow(m);
      if (PreventionResiliationClassifier.prioritaire(m.joursActifs30())) {
        prioritaires.add(row);
      }
      if (PreventionResiliationClassifier.baisse(m.joursActifs30(), m.volume60(), m.volume60Avant())) {
        baisses.add(row);
      }
      if (PreventionResiliationClassifier.silencieuse(m.joursActifs30(), m.joursInactivite())) {
        silencieuses.add(row);
      }
    }
    prioritaires.sort(
        Comparator.comparingInt(AgenceRow::joursActifs30)
            .thenComparingLong(AgenceRow::volume30)
            .thenComparing(AgenceRow::nom, String.CASE_INSENSITIVE_ORDER));
    baisses.sort(
        Comparator.comparing(
                (AgenceRow r) -> r.ratio60() == null ? 1d : r.ratio60(), Comparator.naturalOrder())
            .thenComparingInt(AgenceRow::joursActifs30)
            .thenComparing(AgenceRow::nom, String.CASE_INSENSITIVE_ORDER));
    silencieuses.sort(
        Comparator.comparing(
                (AgenceRow r) -> r.joursInactivite() == null ? Integer.MAX_VALUE : r.joursInactivite(),
                Comparator.reverseOrder())
            .thenComparing(AgenceRow::nom, String.CASE_INSENSITIVE_ORDER));
    return new Listes(repository.asOf().toString(), prioritaires, baisses, silencieuses);
  }

  private static AgenceRow toRow(AgenceMetrics m) {
    return new AgenceRow(
        m.agenceId(),
        m.codeAgence(),
        m.nom(),
        m.categorie(),
        m.posId(),
        m.fpAgent(),
        m.region(),
        m.zone(),
        m.responsableZone(),
        m.derniereTx() == null ? null : m.derniereTx().toString(),
        m.joursInactivite(),
        m.joursActifs30(),
        m.volume30(),
        m.volume60(),
        m.volume60Avant(),
        PreventionResiliationClassifier.ratio60(m.volume60(), m.volume60Avant()),
        m.wu30(),
        m.produits30());
  }
}
