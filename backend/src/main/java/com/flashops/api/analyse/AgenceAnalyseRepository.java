package com.flashops.api.analyse;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class AgenceAnalyseRepository {

  private final JdbcTemplate jdbc;

  public AgenceAnalyseRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public Optional<AgenceAnalyseDtos.AgenceBrief> findAgence(String raw) {
    String q = raw == null ? "" : raw.trim();
    if (q.isEmpty()) {
      return Optional.empty();
    }
    Integer id = null;
    try {
      id = Integer.valueOf(q);
    } catch (NumberFormatException ignored) {
      id = null;
    }
    String sql =
        """
        SELECT agence_id, code_agence, nom, categorie, pos_id, fp_agent, contrat_statut, ville, province
        FROM pilotage.dim_agence
        WHERE agence_id <> 0
          AND (
            (?::int IS NOT NULL AND agence_id = ?::int)
            OR lower(btrim(coalesce(pos_id, ''))) = lower(?)
            OR lower(btrim(coalesce(fp_agent, ''))) = lower(?)
            OR lower(btrim(coalesce(code_agence, ''))) = lower(?)
            OR lower(btrim(coalesce(nom, ''))) = lower(?)
          )
        ORDER BY
          CASE
            WHEN lower(btrim(coalesce(pos_id, ''))) = lower(?) THEN 0
            WHEN lower(btrim(coalesce(code_agence, ''))) = lower(?) THEN 1
            ELSE 2
          END
        LIMIT 1
        """;
    List<AgenceAnalyseDtos.AgenceBrief> rows =
        jdbc.query(sql, this::mapAgence, id, id, q, q, q, q, q, q);
    return rows.stream().findFirst();
  }

  public List<AgenceAnalyseDtos.AgenceBrief> searchAgences(String raw, int limit) {
    String q = raw == null ? "" : raw.trim();
    int safe = Math.min(Math.max(limit, 5), 30);
    String like = "%" + q + "%";
    String sql =
        """
        SELECT agence_id, code_agence, nom, categorie, pos_id, fp_agent, contrat_statut, ville, province
        FROM pilotage.dim_agence
        WHERE agence_id <> 0
          AND (
            ? = ''
            OR coalesce(pos_id, '') ILIKE ?
            OR coalesce(fp_agent, '') ILIKE ?
            OR coalesce(code_agence, '') ILIKE ?
            OR coalesce(nom, '') ILIKE ?
          )
        ORDER BY
          CASE WHEN lower(btrim(coalesce(pos_id, ''))) = lower(?) THEN 0 ELSE 1 END,
          nom
        LIMIT ?
        """;
    return jdbc.query(sql, this::mapAgence, q, like, like, like, like, q, safe);
  }

  public Totaux loadTotaux(int agenceId, LocalDate from, LocalDate to) {
    String usd = montantUsd();
    var sql =
        new StringBuilder(
            """
            SELECT count(*) AS n,
                   count(*) FILTER (WHERE s.statut_uniforme = 'Succès') AS n_ok,
                   count(*) FILTER (WHERE s.statut_uniforme = 'Echouée') AS n_fail,
                   count(*) FILTER (WHERE s.statut_uniforme = 'En attente') AS n_attente,
                   coalesce(sum("""
                + usd
                + """
                   ) FILTER (WHERE s.statut_uniforme = 'Succès'), 0) AS usd_ok,
                   min(f.date_operation) AS premiere,
                   max(f.date_operation) AS derniere,
                   count(DISTINCT f.date_operation::date) AS n_jours
            FROM pilotage.fait_operation f
            JOIN pilotage.dim_statut s ON s.statut_id = f.statut_id
            JOIN pilotage.dim_devise dv ON dv.devise_id = f.devise_id
            WHERE f.agence_id = ?
            """);
    var args = new ArrayList<>();
    args.add(agenceId);
    appendPeriod(sql, args, "f.date_operation", from, to);
    return jdbc.queryForObject(
        sql.toString(),
        (rs, i) ->
            new Totaux(
                rs.getLong("n"),
                rs.getLong("n_ok"),
                rs.getLong("n_fail"),
                rs.getLong("n_attente"),
                rs.getBigDecimal("usd_ok"),
                rs.getTimestamp("premiere"),
                rs.getTimestamp("derniere"),
                rs.getInt("n_jours")),
        args.toArray());
  }

  public List<AgenceAnalyseDtos.JourPoint> loadJours(int agenceId, LocalDate from, LocalDate to) {
    String usd = montantUsd();
    var sql =
        new StringBuilder(
            """
            SELECT f.date_operation::date AS jour,
                   count(*) AS n,
                   count(*) FILTER (WHERE s.statut_uniforme = 'Succès') AS n_ok,
                   count(*) FILTER (WHERE s.statut_uniforme = 'Echouée') AS n_fail,
                   coalesce(sum("""
                + usd
                + """
                   ) FILTER (WHERE s.statut_uniforme = 'Succès'), 0) AS usd_ok
            FROM pilotage.fait_operation f
            JOIN pilotage.dim_statut s ON s.statut_id = f.statut_id
            JOIN pilotage.dim_devise dv ON dv.devise_id = f.devise_id
            WHERE f.agence_id = ?
            """);
    var args = new ArrayList<>();
    args.add(agenceId);
    appendPeriod(sql, args, "f.date_operation", from, to);
    sql.append(" GROUP BY 1 ORDER BY 1");
    return jdbc.query(
        sql.toString(),
        (rs, i) ->
            new AgenceAnalyseDtos.JourPoint(
                rs.getDate("jour").toLocalDate().toString(),
                rs.getLong("n"),
                rs.getLong("n_ok"),
                rs.getLong("n_fail"),
                rs.getBigDecimal("usd_ok")),
        args.toArray());
  }

  public List<AgenceAnalyseDtos.HeurePoint> loadHeures(int agenceId, LocalDate from, LocalDate to) {
    var sql =
        new StringBuilder(
            """
            SELECT extract(hour FROM f.date_operation)::int AS heure,
                   count(*) AS n,
                   count(*) FILTER (WHERE s.statut_uniforme = 'Succès') AS n_ok
            FROM pilotage.fait_operation f
            JOIN pilotage.dim_statut s ON s.statut_id = f.statut_id
            WHERE f.agence_id = ?
            """);
    var args = new ArrayList<>();
    args.add(agenceId);
    appendPeriod(sql, args, "f.date_operation", from, to);
    sql.append(" GROUP BY 1 ORDER BY 1");
    return jdbc.query(
        sql.toString(),
        (rs, i) -> new AgenceAnalyseDtos.HeurePoint(rs.getInt("heure"), rs.getLong("n"), rs.getLong("n_ok")),
        args.toArray());
  }

  public long countRafales10s(int agenceId, LocalDate from, LocalDate to) {
    var sql =
        new StringBuilder(
            """
            WITH t AS (
              SELECT f.date_operation,
                     lag(f.date_operation) OVER (ORDER BY f.date_operation, f.operation_id) AS prev
              FROM pilotage.fait_operation f
              WHERE f.agence_id = ?
            """);
    var args = new ArrayList<>();
    args.add(agenceId);
    appendPeriod(sql, args, "f.date_operation", from, to);
    sql.append(
        """
        )
        SELECT count(*)
        FROM t
        WHERE prev IS NOT NULL AND date_operation - prev < interval '10 seconds'
        """);
    Long n = jdbc.queryForObject(sql.toString(), Long.class, args.toArray());
    return n == null ? 0L : n;
  }

  public long countNuit(int agenceId, LocalDate from, LocalDate to) {
    var sql =
        new StringBuilder(
            """
            SELECT count(*)
            FROM pilotage.fait_operation f
            WHERE f.agence_id = ?
              AND extract(hour FROM f.date_operation) < 6
            """);
    var args = new ArrayList<>();
    args.add(agenceId);
    appendPeriod(sql, args, "f.date_operation", from, to);
    Long n = jdbc.queryForObject(sql.toString(), Long.class, args.toArray());
    return n == null ? 0L : n;
  }

  public long countRefInvalides(int agenceId, LocalDate from, LocalDate to) {
    var sql =
        new StringBuilder(
            """
            SELECT count(*)
            FROM pilotage.fait_operation f
            WHERE f.agence_id = ?
              AND btrim(coalesce(f.reference, '')) IN ('-1', '0')
            """);
    var args = new ArrayList<>();
    args.add(agenceId);
    appendPeriod(sql, args, "f.date_operation", from, to);
    Long n = jdbc.queryForObject(sql.toString(), Long.class, args.toArray());
    return n == null ? 0L : n;
  }

  public List<MontantRepete> montantsRepetes(int agenceId, LocalDate from, LocalDate to) {
    String usd = montantUsd();
    var sql =
        new StringBuilder(
            """
            SELECT f.date_operation::date AS jour, round("""
                + usd
                + """
                , 0) AS montant, count(*) AS n
            FROM pilotage.fait_operation f
            JOIN pilotage.dim_statut s ON s.statut_id = f.statut_id
            JOIN pilotage.dim_devise dv ON dv.devise_id = f.devise_id
            WHERE f.agence_id = ?
              AND s.statut_uniforme = 'Succès'
              AND """
                + usd
                + " >= 200 ");
    var args = new ArrayList<>();
    args.add(agenceId);
    appendPeriod(sql, args, "f.date_operation", from, to);
    sql.append(" GROUP BY 1, 2 HAVING count(*) >= 4 ORDER BY n DESC, montant DESC LIMIT 12");
    return jdbc.query(
        sql.toString(),
        (rs, i) ->
            new MontantRepete(rs.getDate("jour").toLocalDate().toString(), rs.getBigDecimal("montant"), rs.getLong("n")),
        args.toArray());
  }

  public long countWalletsRetraitOk(int agenceId, LocalDate from, LocalDate to) {
    var sql =
        new StringBuilder(
            """
            SELECT count(DISTINCT nullif(btrim(coalesce(nullif(btrim(l.emetteur), ''), l.ligne->>'EMETTEUR')), ''))
            FROM pilotage.fait_operation f
            JOIN public.import_ligne l ON l.id = f.import_ligne_id
            JOIN pilotage.dim_statut s ON s.statut_id = f.statut_id
            LEFT JOIN pilotage.dim_type_operation typ ON typ.type_operation_id = f.type_operation_id
            WHERE f.agence_id = ?
              AND s.statut_uniforme = 'Succès'
              AND upper(coalesce(typ.libelle, '')) = 'RETRAIT'
              AND btrim(coalesce(nullif(btrim(l.emetteur), ''), l.ligne->>'EMETTEUR', '')) ~ '^[0-9]'
            """);
    var args = new ArrayList<>();
    args.add(agenceId);
    appendPeriod(sql, args, "f.date_operation", from, to);
    Long n = jdbc.queryForObject(sql.toString(), Long.class, args.toArray());
    return n == null ? 0L : n;
  }

  public List<AgenceAnalyseDtos.WalletRow> loadWallets(
      int agenceId, LocalDate from, LocalDate to, int limit, int offset) {
    String usd = montantUsd();
    var sql =
        new StringBuilder(
            """
            SELECT coalesce(nullif(btrim(coalesce(nullif(btrim(l.emetteur), ''), l.ligne->>'EMETTEUR')), ''), '(vide)') AS wallet,
                   coalesce(nullif(btrim(typ.libelle), ''), '') AS sens,
                   coalesce(nullif(btrim(p.produit), ''), '') AS produit,
                   count(*) AS n,
                   count(*) FILTER (WHERE s.statut_uniforme = 'Succès') AS n_ok,
                   coalesce(sum("""
                + usd
                + """
                   ) FILTER (WHERE s.statut_uniforme = 'Succès'), 0) AS usd_ok,
                   coalesce(sum("""
                + usd
                + """
                   ) FILTER (WHERE s.statut_uniforme = 'Echouée'), 0) AS usd_fail
            FROM pilotage.fait_operation f
            JOIN public.import_ligne l ON l.id = f.import_ligne_id
            JOIN pilotage.dim_statut s ON s.statut_id = f.statut_id
            JOIN pilotage.dim_devise dv ON dv.devise_id = f.devise_id
            JOIN pilotage.dim_produit p ON p.produit_id = f.produit_id
            LEFT JOIN pilotage.dim_type_operation typ ON typ.type_operation_id = f.type_operation_id
            WHERE f.agence_id = ?
            """);
    var args = new ArrayList<>();
    args.add(agenceId);
    appendPeriod(sql, args, "f.date_operation", from, to);
    sql.append(
        """
         GROUP BY 1, 2, 3
         ORDER BY usd_ok DESC, n DESC
         LIMIT ? OFFSET ?
        """);
    args.add(limit + 1);
    args.add(offset);
    return jdbc.query(
        sql.toString(),
        (rs, i) ->
            new AgenceAnalyseDtos.WalletRow(
                rs.getString("wallet"),
                rs.getString("sens"),
                rs.getString("produit"),
                rs.getLong("n"),
                rs.getLong("n_ok"),
                rs.getBigDecimal("usd_ok"),
                rs.getBigDecimal("usd_fail")),
        args.toArray());
  }

  public List<AgenceAnalyseDtos.CroisementRow> loadCroisement(int agenceId, LocalDate from, LocalDate to) {
    String usd = montantUsd();
    var sql =
        new StringBuilder(
            """
            WITH topw AS (
              SELECT nullif(btrim(coalesce(nullif(btrim(l.emetteur), ''), l.ligne->>'EMETTEUR')), '') AS wallet,
                     coalesce(sum("""
                + usd
                + """
                     ) FILTER (WHERE s.statut_uniforme = 'Succès'), 0) AS usd_ok
              FROM pilotage.fait_operation f
              JOIN public.import_ligne l ON l.id = f.import_ligne_id
              JOIN pilotage.dim_statut s ON s.statut_id = f.statut_id
              JOIN pilotage.dim_devise dv ON dv.devise_id = f.devise_id
              WHERE f.agence_id = ?
                AND btrim(coalesce(nullif(btrim(l.emetteur), ''), l.ligne->>'EMETTEUR', '')) ~ '^[0-9]'
            """);
    var args = new ArrayList<>();
    args.add(agenceId);
    appendPeriod(sql, args, "f.date_operation", from, to);
    sql.append(
        """
               GROUP BY 1
               ORDER BY usd_ok DESC
               LIMIT 8
            ),
            hits AS (
              SELECT f2.agence_id,
                     nullif(btrim(coalesce(nullif(btrim(l2.emetteur), ''), l2.ligne->>'EMETTEUR')), '') AS wallet
              FROM pilotage.fait_operation f2
              JOIN public.import_ligne l2 ON l2.id = f2.import_ligne_id
              WHERE nullif(btrim(coalesce(nullif(btrim(l2.emetteur), ''), l2.ligne->>'EMETTEUR')), '')
                    IN (SELECT wallet FROM topw)
            """);
    appendPeriod(sql, args, "f2.date_operation", from, to);
    sql.append(
        """
            )
            SELECT t.wallet,
                   t.usd_ok,
                   count(DISTINCT h.agence_id) FILTER (WHERE h.agence_id <> ?) AS autres,
                   coalesce(string_agg(DISTINCT
                     coalesce(nullif(btrim(ag.pos_id), ''), ag.code_agence) || ' ' || coalesce(ag.nom, ''),
                     ' · ') FILTER (WHERE h.agence_id <> ?), '') AS ailleurs
            FROM topw t
            LEFT JOIN hits h ON h.wallet = t.wallet
            LEFT JOIN pilotage.dim_agence ag ON ag.agence_id = h.agence_id
            """);
    args.add(agenceId);
    args.add(agenceId);
    sql.append(" GROUP BY t.wallet, t.usd_ok ORDER BY t.usd_ok DESC");
    return jdbc.query(
        sql.toString(),
        (rs, i) ->
            new AgenceAnalyseDtos.CroisementRow(
                rs.getString("wallet"),
                rs.getBigDecimal("usd_ok"),
                rs.getInt("autres"),
                rs.getString("ailleurs")),
        args.toArray());
  }

  public List<AgenceAnalyseDtos.FluxRow> loadFlux(
      int agenceId, LocalDate from, LocalDate to, String afterDate, long afterId, int limit) {
    var sql =
        new StringBuilder(
            """
            SELECT f.operation_id,
                   to_char(f.date_operation, 'YYYY-MM-DD HH24:MI:SS') AS date_operation,
                   coalesce(nullif(btrim(typ.libelle), ''), '') AS sens,
                   coalesce(nullif(btrim(p.produit), ''), '') AS produit,
                   coalesce(s.statut_uniforme, '') AS statut,
                   f.montant,
                   coalesce(dv.code, '') AS devise,
                   coalesce(nullif(btrim(coalesce(nullif(btrim(l.emetteur), ''), l.ligne->>'EMETTEUR')), ''), '') AS wallet,
                   coalesce(nullif(btrim(f.beneficiaire), ''), '') AS beneficiaire,
                   coalesce(nullif(btrim(f.reference), ''), '') AS reference
            FROM pilotage.fait_operation f
            JOIN pilotage.dim_statut s ON s.statut_id = f.statut_id
            JOIN pilotage.dim_devise dv ON dv.devise_id = f.devise_id
            JOIN pilotage.dim_produit p ON p.produit_id = f.produit_id
            LEFT JOIN pilotage.dim_type_operation typ ON typ.type_operation_id = f.type_operation_id
            LEFT JOIN public.import_ligne l ON l.id = f.import_ligne_id
            WHERE f.agence_id = ?
            """);
    var args = new ArrayList<>();
    args.add(agenceId);
    appendPeriod(sql, args, "f.date_operation", from, to);
    if (afterDate != null && !afterDate.isBlank() && afterId > 0) {
      sql.append(" AND (f.date_operation, f.operation_id) > (?::timestamp, ?) ");
      args.add(afterDate);
      args.add(afterId);
    }
    sql.append(" ORDER BY f.date_operation, f.operation_id LIMIT ?");
    args.add(limit + 1);
    return jdbc.query(
        sql.toString(),
        (rs, i) ->
            new AgenceAnalyseDtos.FluxRow(
                rs.getLong("operation_id"),
                rs.getString("date_operation"),
                rs.getString("sens"),
                rs.getString("produit"),
                rs.getString("statut"),
                rs.getBigDecimal("montant"),
                rs.getString("devise"),
                rs.getString("wallet"),
                rs.getString("beneficiaire"),
                rs.getString("reference")),
        args.toArray());
  }

  private AgenceAnalyseDtos.AgenceBrief mapAgence(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
    return new AgenceAnalyseDtos.AgenceBrief(
        rs.getInt("agence_id"),
        nz(rs.getString("code_agence")),
        nz(rs.getString("nom")),
        nz(rs.getString("categorie")),
        nz(rs.getString("pos_id")),
        nz(rs.getString("fp_agent")),
        nz(rs.getString("contrat_statut")),
        nz(rs.getString("ville")),
        nz(rs.getString("province")));
  }

  private String montantUsd() {
    BigDecimal[] taux = loadTaux();
    StringBuilder sql = new StringBuilder("(CASE WHEN upper(btrim(dv.code)) = 'USD' THEN f.montant ");
    if (positive(taux[0])) {
      sql.append("WHEN upper(btrim(dv.code)) = 'CDF' THEN f.montant / NULLIF(")
          .append(taux[0].toPlainString())
          .append("::numeric, 0) ");
    }
    if (positive(taux[1])) {
      sql.append("WHEN upper(btrim(dv.code)) = 'FCN' THEN f.montant / NULLIF(")
          .append(taux[1].toPlainString())
          .append("::numeric, 0) ");
    }
    sql.append("ELSE 0 END)");
    return sql.toString();
  }

  private BigDecimal[] loadTaux() {
    return jdbc.query(
            """
            SELECT taux_change_usd_cdf, taux_change_usd_fcn
            FROM parametres_application
            WHERE id = 1
            """,
            (rs, i) ->
                new BigDecimal[] {
                  rs.getBigDecimal("taux_change_usd_cdf"), rs.getBigDecimal("taux_change_usd_fcn")
                })
        .stream()
        .findFirst()
        .orElse(new BigDecimal[] {BigDecimal.ZERO, BigDecimal.valueOf(1000)});
  }

  private static boolean positive(BigDecimal value) {
    return value != null && value.compareTo(BigDecimal.ZERO) > 0;
  }

  private static void appendPeriod(
      StringBuilder sql, List<Object> args, String column, LocalDate from, LocalDate to) {
    if (from != null) {
      sql.append(" AND ").append(column).append(" >= ? ");
      args.add(Timestamp.valueOf(from.atStartOfDay()));
    }
    if (to != null) {
      sql.append(" AND ").append(column).append(" < ? ");
      args.add(Timestamp.valueOf(to.plusDays(1).atStartOfDay()));
    }
  }

  private static String nz(String value) {
    return value == null ? "" : value.trim();
  }

  public record Totaux(
      long n,
      long nOk,
      long nFail,
      long nAttente,
      BigDecimal usdOk,
      Timestamp premiere,
      Timestamp derniere,
      int nJours) {}

  public record MontantRepete(String jour, BigDecimal montant, long n) {}

  static String ts(Timestamp value) {
    if (value == null) return null;
    LocalDateTime ldt = value.toLocalDateTime();
    return ldt.toString().replace('T', ' ');
  }
}
