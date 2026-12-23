package com.flashops.api.agences;

import java.util.List;

/** Filtres liste agences (pagination backend). */
public record AgenceAdminQuery(
    String q,
    String identifiant,
    List<Integer> regionIds,
    Integer zoneId,
    String ville,
    String commune,
    String province,
    String pays,
    List<String> categories,
    /**
     * Produits : agences ayant au moins une transaction sur l’un des produits.
     * Si un mois, une fenêtre de jours ou from/to est aussi posé, la transaction
     * produit doit tomber dans cette fenêtre.
     */
    List<Integer> produitIds,
    Integer activityDays,
    /**
     * Âge de la dernière transaction (jours).
     * Bornes presets : 3→[3,7), 7→[7,15), 15→[15,30), 30→[30,60), 60→[60,90), 90→[90,+∞).
     * Saisie libre N → fenêtre [N, N+1) (ex. 1 = TX hier, exclut les vieux inactifs).
     */
    Integer inactiveSinceDays,
    /**
     * Mois civil d'activité (format YYYY-MM). Agences ayant au moins une transaction
     * dans ce mois. null / blank = pas de filtre.
     */
    String activityMonth,
    /** Année civile de la 1ʳᵉ transaction (ex. 2024). null = pas de filtre. */
    Integer premiereTxYear,
    /** Nouveau | Actif | Inactif — vide = pas de filtre. */
    List<String> statutActivites,
    String from,
    String to,
    Integer parentAgenceId,
    Boolean sansCoords,
    int page,
    int size,
    /** null = pas de restriction ; sinon filtre `agence_id = ANY(...)`. */
    List<Integer> restrictAgenceIds) {}
