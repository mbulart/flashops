package com.flashops.api.prevention;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class PreventionResiliationClassifierTest {

  @Test
  void prioritaire_siPeuDeJoursActifs() {
    assertTrue(PreventionResiliationClassifier.prioritaire(1));
    assertTrue(PreventionResiliationClassifier.prioritaire(7));
    assertFalse(PreventionResiliationClassifier.prioritaire(0));
    assertFalse(PreventionResiliationClassifier.prioritaire(8));
  }

  @Test
  void baisse_siVolumeSous80PourcentEtHistorique() {
    assertTrue(PreventionResiliationClassifier.baisse(4, 39, 50));
    assertFalse(PreventionResiliationClassifier.baisse(4, 40, 50));
    assertFalse(PreventionResiliationClassifier.baisse(4, 10, 4));
    assertFalse(PreventionResiliationClassifier.baisse(11, 10, 50));
    assertFalse(PreventionResiliationClassifier.baisse(0, 10, 50));
  }

  @Test
  void silencieuse_siSilenceEntre30Et120Jours() {
    assertTrue(PreventionResiliationClassifier.silencieuse(0, 30));
    assertTrue(PreventionResiliationClassifier.silencieuse(0, 120));
    assertFalse(PreventionResiliationClassifier.silencieuse(0, 29));
    assertFalse(PreventionResiliationClassifier.silencieuse(0, 121));
    assertFalse(PreventionResiliationClassifier.silencieuse(0, 1806));
    assertFalse(PreventionResiliationClassifier.silencieuse(0, null));
    assertFalse(PreventionResiliationClassifier.silencieuse(1, 30));
  }

  @Test
  void ratio_nullSansHistorique() {
    assertNull(PreventionResiliationClassifier.ratio60(10, 0));
    assertEquals(0.5, PreventionResiliationClassifier.ratio60(25, 50));
  }
}
