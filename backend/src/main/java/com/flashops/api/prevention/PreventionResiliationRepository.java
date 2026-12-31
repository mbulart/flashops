package com.flashops.api.prevention;

import java.sql.Date;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class PreventionResiliationRepository {

  private final JdbcTemplate jdbc;

  public PreventionResiliationRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public LocalDate asOf() {
    Date d = jdbc.queryForObject("SELECT CURRENT_DATE", Date.class);
    return d == null ? LocalDate.now() : d.toLocalDate();
  }

  public List<AgenceMetrics> loadSagActives(List<Integer> restrictAgenceIds) {
    var sql =
        new StringBuilder(
            """
            SELECT d.agence_id,
                   coalesce(nullif(btrim(d.code_agence), ''), '') AS code_agence,
                   coalesce(nullif(btrim(d.nom), ''), '') AS nom,
                   coalesce(nullif(btrim(d.categorie), ''), '') AS categorie,
                   coalesce(nullif(btrim(d.pos_id), ''), '') AS pos_id,
                   coalesce(nullif(btrim(d.fp_agent), ''), '') AS fp_agent,
                   coalesce(nullif(nullif(btrim(rg.libelle), ''), 'Non renseigné'), '') AS region,
                   coalesce(nullif(nullif(btrim(zn.libelle), ''), 'Non renseigné'), '') AS zone,
                   coalesce(
                     nullif(btrim(rz_direct.nom), ''),
                     nullif(btrim(rz.nom), ''),
                     nullif(btrim(d.responsable_zone_nom), ''),
                     ''
                   ) AS responsable_zone,
                   last_tx.derniere_tx,
                   CASE
                     WHEN last_tx.derniere_tx IS NULL THEN NULL
                     ELSE (CURRENT_DATE - last_tx.derniere_tx)
                   END AS jours_inactivite,
                   coalesce(win.jours_30, 0) AS jours_30,
                   coalesce(win.volume_30, 0) AS volume_30,
                   coalesce(win.volume_60, 0) AS volume_60,
                   coalesce(win.volume_60_avant, 0) AS volume_60_avant,
                   coalesce(win.wu_30, 0) AS wu_30,
                   coalesce(win.produits_30, 0) AS produits_30
            FROM pilotage.dim_agence AS d
            LEFT JOIN pilotage.dim_region AS rg ON rg.region_id = d.region_id
            LEFT JOIN pilotage.dim_zone AS zn ON zn.zone_id = d.zone_id
            LEFT JOIN public.zones AS az ON lower(btrim(az.libelle)) = lower(btrim(zn.libelle))
            LEFT JOIN public.responsables_zone AS rz ON rz.id = az.responsable_zone_id
            LEFT JOIN public.responsables_zone AS rz_direct ON rz_direct.id = d.responsable_zone_id
            LEFT JOIN (
              SELECT agence_id, MAX(jour)::date AS derniere_tx
              FROM pilotage.agg_operation_agence_jour
              GROUP BY agence_id
            ) last_tx ON last_tx.agence_id = d.agence_id
            LEFT JOIN (
              SELECT g.agence_id,
                     COUNT(DISTINCT g.jour) FILTER (
                       WHERE g.jour >= (CURRENT_DATE - 29)
                     )::int AS jours_30,
                     coalesce(SUM(g.nb) FILTER (
                       WHERE g.jour >= (CURRENT_DATE - 29)
                     ), 0)::bigint AS volume_30,
                     coalesce(SUM(g.nb) FILTER (
                       WHERE g.jour >= (CURRENT_DATE - 59)
                     ), 0)::bigint AS volume_60,
                     coalesce(SUM(g.nb) FILTER (
                       WHERE g.jour >= (CURRENT_DATE - 119)
                         AND g.jour <= (CURRENT_DATE - 60)
                     ), 0)::bigint AS volume_60_avant,
                     coalesce(SUM(g.nb) FILTER (
                       WHERE g.jour >= (CURRENT_DATE - 29)
                         AND upper(coalesce(p.module, '')) = 'WU'
                     ), 0)::bigint AS wu_30,
                     COUNT(DISTINCT upper(coalesce(nullif(btrim(p.module), ''), '?'))) FILTER (
                       WHERE g.jour >= (CURRENT_DATE - 29)
                     )::int AS produits_30
              FROM pilotage.agg_operation_agence_jour AS g
              LEFT JOIN pilotage.dim_produit AS p ON p.produit_id = g.produit_id
              WHERE g.jour >= (CURRENT_DATE - 119)
              GROUP BY g.agence_id
            ) win ON win.agence_id = d.agence_id
            WHERE d.agence_id <> 0
              AND coalesce(d.contrat_statut, 'actif') <> 'resilie'
              AND upper(btrim(coalesce(d.categorie, ''))) = 'SAG WU'
            """);
    var args = new ArrayList<Object>();
    if (restrictAgenceIds != null && !restrictAgenceIds.isEmpty()) {
      sql.append(" AND d.agence_id = ANY(?)");
      args.add(restrictAgenceIds.toArray(new Integer[0]));
    }
    sql.append(" ORDER BY d.nom, d.code_agence");
    return jdbc.query(
        sql.toString(),
        (rs, i) -> {
          Date last = rs.getDate("derniere_tx");
          Integer jours =
              rs.getObject("jours_inactivite") == null ? null : rs.getInt("jours_inactivite");
          return new AgenceMetrics(
              rs.getInt("agence_id"),
              rs.getString("code_agence"),
              rs.getString("nom"),
              rs.getString("categorie"),
              rs.getString("pos_id"),
              rs.getString("fp_agent"),
              rs.getString("region"),
              rs.getString("zone"),
              rs.getString("responsable_zone"),
              last == null ? null : last.toLocalDate(),
              jours,
              rs.getInt("jours_30"),
              rs.getLong("volume_30"),
              rs.getLong("volume_60"),
              rs.getLong("volume_60_avant"),
              rs.getLong("wu_30"),
              rs.getInt("produits_30"));
        },
        args.toArray());
  }

  public record AgenceMetrics(
      int agenceId,
      String codeAgence,
      String nom,
      String categorie,
      String posId,
      String fpAgent,
      String region,
      String zone,
      String responsableZone,
      LocalDate derniereTx,
      Integer joursInactivite,
      int joursActifs30,
      long volume30,
      long volume60,
      long volume60Avant,
      long wu30,
      int produits30) {}
}
