package com.flashops.api.external;

import java.sql.Date;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class ExternalAgencesRepository {

  private final JdbcTemplate jdbc;

  public ExternalAgencesRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public List<Integer> defaultTransfertProduitIds() {
    return jdbc.query(
        """
        SELECT produit_id
        FROM pilotage.dim_produit
        WHERE produit_id <> 0
          AND upper(btrim(coalesce(module, ''))) IN ('WU', 'MONEYGRAM', 'RIA')
          AND lower(btrim(coalesce(ecran, ''))) IN ('envoi', 'envois', 'retrait', 'retraits')
        ORDER BY produit_id
        """,
        (rs, i) -> rs.getInt("produit_id"));
  }

  public List<ExternalAgencesDtos.AgenceActiviteRow> listActives(
      LocalDate monthStart, List<String> categories, List<Integer> produitIds) {
    var sql = new StringBuilder(
        """
        SELECT DISTINCT
               coalesce(
                 nullif(btrim(a.pos_id), ''),
                 nullif(btrim(a.fp_agent), ''),
                 ''
               ) AS flash_id,
               coalesce(nullif(btrim(a.nom), ''), '') AS nom_agence,
               coalesce(
                 nullif(btrim(gs.libelle), ''),
                 nullif(btrim(gs.code), ''),
                 ''
               ) AS groupe_sag,
               coalesce(nullif(btrim(a.categorie), ''), '') AS categorie,
               coalesce(nullif(btrim(rg.libelle), ''), '') AS region
        FROM pilotage.dim_agence AS a
        LEFT JOIN pilotage.dim_groupe_sag AS gs
          ON gs.groupe_sag_id = a.groupe_sag_id
         AND a.groupe_sag_id IS NOT NULL
         AND a.groupe_sag_id <> 0
        LEFT JOIN pilotage.dim_region AS rg
          ON rg.region_id = a.region_id
         AND a.region_id IS NOT NULL
         AND a.region_id <> 0
        WHERE a.agence_id <> 0
          AND coalesce(a.contrat_statut, 'actif') <> 'resilie'
          AND EXISTS (
            SELECT 1
            FROM pilotage.agg_operation_agence_jour AS agg
            WHERE agg.agence_id = a.agence_id
              AND agg.jour >= ?::date
              AND agg.jour < (?::date + INTERVAL '1 month')
              AND agg.produit_id = ANY(?)
          )
        """);
    var args = new ArrayList<Object>();
    args.add(Date.valueOf(monthStart));
    args.add(Date.valueOf(monthStart));
    args.add(produitIds.toArray(new Integer[0]));

    if (categories != null && !categories.isEmpty()) {
      // Mot-clé dans categorie OU groupe SAG (ex. SAG, CFC, FMI).
      sql.append(
          """
           AND EXISTS (
             SELECT 1
             FROM unnest(?) AS cat(val)
             WHERE lower(btrim(coalesce(a.categorie, ''))) LIKE ('%' || cat.val || '%')
                OR lower(btrim(coalesce(gs.libelle, ''))) LIKE ('%' || cat.val || '%')
                OR lower(btrim(coalesce(gs.code, ''))) LIKE ('%' || cat.val || '%')
           )
          """);
      args.add(
          categories.stream()
              .map(c -> c.trim().toLowerCase(Locale.ROOT))
              .filter(c -> !c.isEmpty())
              .distinct()
              .toArray(String[]::new));
    }

    sql.append(
        """
         ORDER BY nom_agence NULLS LAST, flash_id NULLS LAST
        """);

    return jdbc.query(
        sql.toString(),
        (rs, i) ->
            new ExternalAgencesDtos.AgenceActiviteRow(
                rs.getString("flash_id"),
                rs.getString("nom_agence"),
                rs.getString("groupe_sag"),
                rs.getString("categorie"),
                rs.getString("region")),
        args.toArray());
  }
}
