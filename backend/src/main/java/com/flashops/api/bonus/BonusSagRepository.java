package com.flashops.api.bonus;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class BonusSagRepository {

  private final JdbcTemplate jdbc;

  public BonusSagRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public List<SensAggRow> aggregateByGroupe(
      String from, String to, List<Integer> produitIds, List<Integer> restrictAgenceIds) {
    var sql = new StringBuilder(
        """
        SELECT g.groupe_sag_id,
               coalesce(nullif(btrim(g.code), ''), '') AS code,
               coalesce(nullif(btrim(g.libelle), ''), '') AS libelle,
               CASE
                 WHEN lower(coalesce(nullif(btrim(p.ecran), ''), '')) IN ('envoi', 'envois') THEN 'envoi'
                 WHEN lower(coalesce(nullif(btrim(p.ecran), ''), '')) IN ('retrait', 'retraits') THEN 'retrait'
                 ELSE 'autre'
               END AS sens,
               count(*)::bigint AS nb,
               coalesce(sum(f.montant), 0) AS montant,
               coalesce(sum(f.commission), 0) AS commission
        FROM pilotage.fait_operation AS f
        INNER JOIN pilotage.dim_date AS d ON d.date_id = f.date_id
        INNER JOIN pilotage.dim_produit AS p ON p.produit_id = f.produit_id
        INNER JOIN pilotage.dim_statut AS s ON s.statut_id = f.statut_id
        INNER JOIN pilotage.dim_agence AS a ON a.agence_id = f.agence_id
        INNER JOIN pilotage.dim_groupe_sag AS g ON g.groupe_sag_id = a.groupe_sag_id
        WHERE a.groupe_sag_id IS NOT NULL
          AND a.groupe_sag_id <> 0
          AND g.groupe_sag_id <> 0
          AND d.jour >= ?::date
          AND d.jour <= ?::date
          AND s.statut_uniforme = 'Succès'
          AND lower(coalesce(nullif(btrim(p.ecran), ''), '')) IN ('envoi', 'envois', 'retrait', 'retraits')
        """);
    var args = new ArrayList<Object>();
    args.add(from);
    args.add(to);
    appendProduitFilter(sql, args, produitIds);
    appendAgenceFilter(sql, args, restrictAgenceIds);
    sql.append(
        """
         GROUP BY g.groupe_sag_id, g.code, g.libelle, 4
         ORDER BY libelle NULLS LAST, g.groupe_sag_id, sens
        """);
    return jdbc.query(
        sql.toString(),
        (rs, i) ->
            new SensAggRow(
                rs.getInt("groupe_sag_id"),
                rs.getString("code"),
                rs.getString("libelle"),
                0,
                "",
                "",
                "",
                "",
                rs.getString("sens"),
                rs.getLong("nb"),
                bd(rs.getBigDecimal("montant")),
                bd(rs.getBigDecimal("commission"))),
        args.toArray());
  }

  public List<SensAggRow> aggregateByAgence(
      String from, String to, List<Integer> produitIds, List<Integer> restrictAgenceIds) {
    var sql = new StringBuilder(
        """
        SELECT a.agence_id,
               coalesce(nullif(btrim(a.code_agence), ''), '') AS code_agence,
               coalesce(nullif(btrim(a.nom), ''), '') AS nom,
               coalesce(nullif(btrim(a.pos_id), ''), '') AS pos_id,
               coalesce(nullif(btrim(a.fp_agent), ''), '') AS fp_agent,
               g.groupe_sag_id,
               coalesce(nullif(btrim(g.libelle), ''), nullif(btrim(g.code), ''), '') AS groupe_sag,
               CASE
                 WHEN lower(coalesce(nullif(btrim(p.ecran), ''), '')) IN ('envoi', 'envois') THEN 'envoi'
                 WHEN lower(coalesce(nullif(btrim(p.ecran), ''), '')) IN ('retrait', 'retraits') THEN 'retrait'
                 ELSE 'autre'
               END AS sens,
               count(*)::bigint AS nb,
               coalesce(sum(f.montant), 0) AS montant,
               coalesce(sum(f.commission), 0) AS commission
        FROM pilotage.fait_operation AS f
        INNER JOIN pilotage.dim_date AS d ON d.date_id = f.date_id
        INNER JOIN pilotage.dim_produit AS p ON p.produit_id = f.produit_id
        INNER JOIN pilotage.dim_statut AS s ON s.statut_id = f.statut_id
        INNER JOIN pilotage.dim_agence AS a ON a.agence_id = f.agence_id
        INNER JOIN pilotage.dim_groupe_sag AS g ON g.groupe_sag_id = a.groupe_sag_id
        WHERE a.groupe_sag_id IS NOT NULL
          AND a.groupe_sag_id <> 0
          AND g.groupe_sag_id <> 0
          AND d.jour >= ?::date
          AND d.jour <= ?::date
          AND s.statut_uniforme = 'Succès'
          AND lower(coalesce(nullif(btrim(p.ecran), ''), '')) IN ('envoi', 'envois', 'retrait', 'retraits')
        """);
    var args = new ArrayList<Object>();
    args.add(from);
    args.add(to);
    appendProduitFilter(sql, args, produitIds);
    appendAgenceFilter(sql, args, restrictAgenceIds);
    sql.append(
        """
         GROUP BY a.agence_id, a.code_agence, a.nom, a.pos_id, a.fp_agent,
                  g.groupe_sag_id, g.libelle, g.code, 8
         ORDER BY groupe_sag NULLS LAST, a.nom NULLS LAST, a.agence_id, sens
        """);
    return jdbc.query(
        sql.toString(),
        (rs, i) ->
            new SensAggRow(
                rs.getInt("groupe_sag_id"),
                "",
                rs.getString("groupe_sag"),
                rs.getInt("agence_id"),
                rs.getString("code_agence"),
                rs.getString("nom"),
                rs.getString("pos_id"),
                rs.getString("fp_agent"),
                rs.getString("sens"),
                rs.getLong("nb"),
                bd(rs.getBigDecimal("montant")),
                bd(rs.getBigDecimal("commission"))),
        args.toArray());
  }

  public EcartCounts countEcarts(
      String from, String to, List<Integer> produitIds, List<Integer> restrictAgenceIds) {
    var sql = new StringBuilder(
        """
        SELECT
          count(*) FILTER (
            WHERE a.agence_id IS NULL
               OR a.groupe_sag_id IS NULL
               OR a.groupe_sag_id = 0
          )::bigint AS ops_hors_groupe,
          coalesce(sum(f.montant) FILTER (
            WHERE a.agence_id IS NULL
               OR a.groupe_sag_id IS NULL
               OR a.groupe_sag_id = 0
          ), 0) AS montant_hors_groupe,
          count(*) FILTER (
            WHERE a.agence_id IS NOT NULL
              AND a.groupe_sag_id IS NOT NULL
              AND a.groupe_sag_id <> 0
              AND lower(coalesce(nullif(btrim(p.ecran), ''), ''))
                    NOT IN ('envoi', 'envois', 'retrait', 'retraits')
          )::bigint AS ops_autre_ecran
        FROM pilotage.fait_operation AS f
        INNER JOIN pilotage.dim_date AS d ON d.date_id = f.date_id
        INNER JOIN pilotage.dim_produit AS p ON p.produit_id = f.produit_id
        INNER JOIN pilotage.dim_statut AS s ON s.statut_id = f.statut_id
        LEFT JOIN pilotage.dim_agence AS a ON a.agence_id = f.agence_id
        WHERE d.jour >= ?::date
          AND d.jour <= ?::date
          AND s.statut_uniforme = 'Succès'
        """);
    var args = new ArrayList<Object>();
    args.add(from);
    args.add(to);
    appendProduitFilter(sql, args, produitIds);
    if (restrictAgenceIds != null && !restrictAgenceIds.isEmpty()) {
      sql.append(" AND f.agence_id = ANY(?)");
      args.add(restrictAgenceIds.toArray(new Integer[0]));
    }
    return jdbc.query(
            sql.toString(),
            (rs, i) ->
                new EcartCounts(
                    rs.getLong("ops_hors_groupe"),
                    bd(rs.getBigDecimal("montant_hors_groupe")),
                    rs.getLong("ops_autre_ecran")),
            args.toArray())
        .stream()
        .findFirst()
        .orElse(new EcartCounts(0, BigDecimal.ZERO, 0));
  }

  private static void appendProduitFilter(
      StringBuilder sql, List<Object> args, List<Integer> produitIds) {
    if (produitIds != null && !produitIds.isEmpty()) {
      sql.append(" AND p.produit_id = ANY(?)");
      args.add(produitIds.toArray(new Integer[0]));
    }
  }

  private static void appendAgenceFilter(
      StringBuilder sql, List<Object> args, List<Integer> restrictAgenceIds) {
    if (restrictAgenceIds != null && !restrictAgenceIds.isEmpty()) {
      sql.append(" AND a.agence_id = ANY(?)");
      args.add(restrictAgenceIds.toArray(new Integer[0]));
    }
  }

  private static BigDecimal bd(BigDecimal v) {
    return v == null ? BigDecimal.ZERO : v;
  }

  public record SensAggRow(
      int groupeSagId,
      String code,
      String libelle,
      int agenceId,
      String codeAgence,
      String nom,
      String posId,
      String fpAgent,
      String sens,
      long nb,
      BigDecimal montant,
      BigDecimal commission) {}

  public record EcartCounts(long opsHorsGroupe, BigDecimal montantHorsGroupe, long opsAutreEcran) {}
}
