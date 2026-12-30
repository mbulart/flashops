package com.flashops.api.prevention;

/**
 * Règles de surveillance SAG WU. Ce n'est pas le modèle de prédiction : ce sont des listes
 * opérationnelles à contacter.
 */
public final class PreventionResiliationClassifier {

  public static final int PRIORITY_MAX_ACTIVE_DAYS = 7;
  public static final int DECLINE_MAX_ACTIVE_DAYS = 10;
  public static final long DECLINE_MIN_PREVIOUS_VOLUME = 5;
  public static final double DECLINE_RATIO = 0.80;
  public static final int SILENT_MIN_DAYS = 30;
  public static final int SILENT_MAX_DAYS = 120;

  private PreventionResiliationClassifier() {}

  public static boolean prioritaire(int joursActifs30) {
    return joursActifs30 > 0 && joursActifs30 <= PRIORITY_MAX_ACTIVE_DAYS;
  }

  public static boolean baisse(int joursActifs30, long volume60, long volume60Avant) {
    if (joursActifs30 <= 0 || joursActifs30 > DECLINE_MAX_ACTIVE_DAYS) {
      return false;
    }
    if (volume60Avant < DECLINE_MIN_PREVIOUS_VOLUME) {
      return false;
    }
    return volume60 < DECLINE_RATIO * volume60Avant;
  }

  public static boolean silencieuse(int joursActifs30, Integer joursInactivite) {
    return joursActifs30 <= 0
        && joursInactivite != null
        && joursInactivite >= SILENT_MIN_DAYS
        && joursInactivite <= SILENT_MAX_DAYS;
  }

  public static Double ratio60(long volume60, long volume60Avant) {
    if (volume60Avant <= 0) {
      return null;
    }
    return volume60 / (double) volume60Avant;
  }
}
