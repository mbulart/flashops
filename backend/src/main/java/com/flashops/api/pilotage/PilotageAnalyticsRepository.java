package com.flashops.api.pilotage;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class PilotageAnalyticsRepository {

  private static final Logger log = LoggerFactory.getLogger(PilotageAnalyticsRepository.class);

  /** Flash App n’exporte pas de noms de personnes : origine / destination portent les deux bouts. */
  private static final String POINT_JOINS =
      """
       LEFT JOIN pilotage.dim_point AS pto ON pto.point_id = f.point_origine_id
       LEFT JOIN pilotage.dim_point AS ptd ON ptd.point_id = f.point_destination_id
      """;

  private static final String EXPEDITEUR_SQL =
      """
      coalesce(
        nullif(btrim(f.expediteur), ''),
        nullif(btrim(f.telephone_expediteur), ''),
        CASE
          WHEN p.module = 'FLASH_APP' AND p.ecran IN ('Cashin', 'Cashout', 'TransfertFond')
            THEN nullif(btrim(pto.nom), '')
        END,
        ''
      )
      """;

  private static final String BENEFICIAIRE_SQL =
      """
      coalesce(
        nullif(btrim(f.beneficiaire), ''),
        nullif(btrim(f.telephone), ''),
        CASE
          WHEN p.module = 'FLASH_APP' AND p.ecran IN ('Cashin', 'Cashout', 'TransfertFond')
            THEN nullif(btrim(ptd.nom), '')
        END,
        ''
      )
      """;

  private final JdbcTemplate jdbc;

  public PilotageAnalyticsRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public Optional<TotalsRow> loadPeriodTotals(PilotageBundleQuery q) {
    try {
      if (q.couloirOnFact()) {
        return loadFaitTotals(q);
      }
      Grain grain = resolveGrain(q);
      var scoped = PilotageSqlScope.build(jdbc, q, grain.table(), grain.alias(), grain.joinAgence(), grain.agent());
      boolean statutScoped = PilotageSqlScope.hasExplicitStatutFilter(q);
      var nbMontantExpr =
          grain.hasNbMontant()
              ? (statutScoped
                  ? "coalesce(sum(g.nb_montant), 0)::bigint"
                  : "coalesce(sum(g.nb_montant) FILTER (WHERE g.statut_uniforme = 'Succès'), 0)::bigint")
              : (statutScoped
                  ? "coalesce(sum(g.nb), 0)::bigint"
                  : "coalesce(sum(g.nb) FILTER (WHERE g.statut_uniforme = 'Succès'), 0)::bigint");
      var montantExpr =
          statutScoped
              ? PilotageMoneySql.sum("g", "montant", q)
              : PilotageMoneySql.sumSucces("g", "montant", q);
      var sql =
          new StringBuilder(
              "SELECT coalesce(sum(g.nb), 0)::bigint AS nb, "
                  + nbMontantExpr
                  + " AS nb_montant, "
                  + montantExpr
                  + " AS montant, "
                  + commissionSelect(grain.table(), "g", q)
                  + ", coalesce(sum(g.nb) FILTER (WHERE g.statut_uniforme = 'Succès'), 0)::bigint AS nb_succes");
      sql.append(scoped.fromAndWhere());
      return Optional.ofNullable(
          jdbc.query(
                  sql.toString(),
                  rs -> {
                    if (!rs.next()) {
                      return null;
                    }
                    return mapTotals(rs);
                  },
                  scoped.args().toArray())
              );
    } catch (DataAccessException ex) {
      log.error("Totaux pilotage indisponibles", ex);
      return Optional.empty();
    }
  }

  public List<TimeseriesRow> loadTimeseries(PilotageBundleQuery q) {
    try {
      if (q.couloirOnFact()) {
        return loadFaitTimeseries(q);
      }
      Grain grain = resolveGrain(q);
      var scoped = PilotageSqlScope.build(jdbc, q, grain.table(), grain.alias(), grain.joinAgence(), grain.agent());
      var sql =
          new StringBuilder(
              """
              SELECT g.jour::text AS jour,
                     coalesce(sum(g.nb), 0)::bigint AS nb,
                     coalesce(sum(g.montant), 0) AS montant
              """);
      sql.append(scoped.fromAndWhere());
      sql.append(" GROUP BY g.jour ORDER BY g.jour");
      return jdbc.query(
          sql.toString(),
          (rs, rowNum) ->
              new TimeseriesRow(rs.getString("jour"), rs.getLong("nb"), rs.getBigDecimal("montant")),
          scoped.args().toArray());
    } catch (DataAccessException ex) {
      return List.of();
    }
  }

  /**
   * Série journalière des N premiers produits (par montant période) pour le graphique « Courbes ».
   */
  public List<ProductTimeseriesRow> loadProductTimeseries(PilotageBundleQuery q, List<Integer> produitIds) {
    if (produitIds == null || produitIds.isEmpty()) {
      return List.of();
    }
    try {
      if (q.couloirOnFact()) {
        return loadFaitProductTimeseries(q, produitIds);
      }
      Grain grain = resolveGrain(q);
      var scoped = PilotageSqlScope.build(jdbc, q, grain.table(), grain.alias(), grain.joinAgence(), grain.agent());
      var fromWhere = scoped.fromAndWhere();
      var joinProduit = " INNER JOIN pilotage.dim_produit AS p ON p.produit_id = g.produit_id";
      String body;
      if (fromWhere.contains(" WHERE 1=1")) {
        body = fromWhere.replace(" WHERE 1=1", joinProduit + " WHERE 1=1");
      } else if (fromWhere.contains(" WHERE p.produit_id <> 0")) {
        body = fromWhere.replace(" WHERE p.produit_id <> 0", joinProduit + " WHERE p.produit_id <> 0");
      } else {
        body = fromWhere + joinProduit;
      }
      body = body + " AND g.produit_id = ANY(?)";
      var domainFilter = new StringBuilder();
      PilotageProductRules.appendDimProduitDomaines(
          "p",
          q.resolvedDomaines(),
          domainFilter,
          q.extraProductKeys(),
          q.transfertRestrictedToExtras());
      body = body + domainFilter;
      String montantExpr = productMontantExpr("g", q, false);
      var sql =
          new StringBuilder(
              """
              SELECT g.jour::text AS jour,
                     g.produit_id,
                     coalesce(nullif(btrim(p.module), ''), '?') AS module,
                     coalesce(nullif(btrim(p.produit), ''), 'Non renseigné') AS produit,
                     coalesce(nullif(btrim(p.ecran), ''), '') AS ecran,
                     coalesce(nullif(btrim(p.partenaire), ''), '') AS partenaire,
                     coalesce(sum(g.nb), 0)::bigint AS nb,
                     """
                  + montantExpr
                  + " AS montant ");
      sql.append(body);
      sql.append(
          """
           GROUP BY g.jour, g.produit_id, p.module, p.produit, p.ecran, p.partenaire
           ORDER BY g.jour, g.produit_id
          """);
      var args = new ArrayList<>(scoped.args());
      args.add(produitIds.toArray(new Integer[0]));
      return jdbc.query(
          sql.toString(),
          (rs, rowNum) ->
              new ProductTimeseriesRow(
                  rs.getString("jour"),
                  rs.getInt("produit_id"),
                  rs.getString("module"),
                  rs.getString("produit"),
                  rs.getString("ecran"),
                  rs.getString("partenaire"),
                  rs.getLong("nb"),
                  rs.getBigDecimal("montant")),
          args.toArray());
    } catch (DataAccessException ex) {
      log.error("Product timeseries pilotage indisponible", ex);
      return List.of();
    }
  }

  public List<ProductRow> loadProductBreakdown(PilotageBundleQuery q) {
    try {
      if (q.couloirOnFact()) {
        return loadFaitProducts(q);
      }
      Grain grain = resolveGrain(q);
      var scoped = PilotageSqlScope.build(jdbc, q, grain.table(), grain.alias(), grain.joinAgence(), grain.agent());
      var fromWhere = scoped.fromAndWhere();
      var joinProduit = " INNER JOIN pilotage.dim_produit AS p ON p.produit_id = g.produit_id";
      // Le périmètre lieu contient déjà des WHERE dans ses sous-requêtes.
      // La jointure produit se place sur le WHERE principal, pas sur le premier trouvé.
      String body;
      if (fromWhere.contains(" WHERE 1=1")) {
        body = fromWhere.replace(" WHERE 1=1", joinProduit + " WHERE 1=1");
      } else if (fromWhere.contains(" WHERE p.produit_id <> 0")) {
        body = fromWhere.replace(" WHERE p.produit_id <> 0", joinProduit + " WHERE p.produit_id <> 0");
      } else {
        body = fromWhere + joinProduit;
      }
      body = body + " AND g.produit_id <> 0";
      var domainFilter = new StringBuilder();
      PilotageProductRules.appendDimProduitDomaines(
          "p",
          q.resolvedDomaines(),
          domainFilter,
          q.extraProductKeys(),
          q.transfertRestrictedToExtras());
      body = body + domainFilter;
      String montantExpr = productMontantExpr("g", q, false);
      var sql =
          new StringBuilder(
              """
              SELECT g.produit_id,
                     coalesce(nullif(btrim(p.module), ''), '?') AS module,
                     coalesce(nullif(btrim(p.produit), ''), 'Non renseigné') AS produit,
                     coalesce(nullif(btrim(p.ecran), ''), '') AS ecran,
                     coalesce(nullif(btrim(p.partenaire), ''), '') AS partenaire,
                     coalesce(sum(g.nb), 0)::bigint AS nb,
                     """
                  + montantExpr
                  + " AS montant ");
      sql.append(body);
      sql.append(
          " GROUP BY g.produit_id, p.module, p.produit, p.ecran, p.partenaire ORDER BY "
              + montantExpr
              + " DESC, sum(g.nb) DESC LIMIT 24");
      return jdbc.query(
          sql.toString(),
          (rs, rowNum) ->
              new ProductRow(
                  rs.getInt("produit_id"),
                  rs.getString("module"),
                  rs.getString("produit"),
                  rs.getString("ecran"),
                  rs.getString("partenaire"),
                  rs.getLong("nb"),
                  rs.getBigDecimal("montant")),
          scoped.args().toArray());
    } catch (DataAccessException ex) {
      log.error("Ventilation produits pilotage indisponible", ex);
      return List.of();
    }
  }

  /** Volume et valeur par mois pour chaque produit du périmètre (sans limite). */
  public List<ProductMonthlyRow> loadProductMonthly(PilotageBundleQuery q) {
    try {
      if (q.couloirOnFact()) {
        return loadFaitProductMonthly(q);
      }
      Grain grain = resolveGrain(q);
      var scoped = PilotageSqlScope.build(jdbc, q, grain.table(), grain.alias(), grain.joinAgence(), grain.agent());
      var fromWhere = scoped.fromAndWhere();
      var joinProduit = " INNER JOIN pilotage.dim_produit AS p ON p.produit_id = g.produit_id";
      String body;
      if (fromWhere.contains(" WHERE 1=1")) {
        body = fromWhere.replace(" WHERE 1=1", joinProduit + " WHERE 1=1");
      } else if (fromWhere.contains(" WHERE p.produit_id <> 0")) {
        body = fromWhere.replace(" WHERE p.produit_id <> 0", joinProduit + " WHERE p.produit_id <> 0");
      } else {
        body = fromWhere + joinProduit;
      }
      body = body + " AND g.produit_id <> 0";
      var domainFilter = new StringBuilder();
      PilotageProductRules.appendDimProduitDomaines(
          "p",
          q.resolvedDomaines(),
          domainFilter,
          q.extraProductKeys(),
          q.transfertRestrictedToExtras());
      body = body + domainFilter;
      String montantExpr = productMontantExpr("g", q, false);
      var sql =
          new StringBuilder(
              """
              SELECT to_char(date_trunc('month', g.jour::date), 'YYYY-MM') AS mois,
                     g.produit_id,
                     coalesce(nullif(btrim(p.module), ''), '?') AS module,
                     coalesce(nullif(btrim(p.produit), ''), 'Non renseigné') AS produit,
                     coalesce(nullif(btrim(p.ecran), ''), '') AS ecran,
                     coalesce(nullif(btrim(p.partenaire), ''), '') AS partenaire,
                     coalesce(sum(g.nb), 0)::bigint AS nb,
                     """
                  + montantExpr
                  + " AS montant ");
      sql.append(body);
      sql.append(
          " GROUP BY 1, g.produit_id, p.module, p.produit, p.ecran, p.partenaire ORDER BY 1, "
              + montantExpr
              + " DESC, sum(g.nb) DESC");
      return jdbc.query(
          sql.toString(),
          (rs, rowNum) ->
              new ProductMonthlyRow(
                  rs.getString("mois"),
                  rs.getInt("produit_id"),
                  rs.getString("module"),
                  rs.getString("produit"),
                  rs.getString("ecran"),
                  rs.getString("partenaire"),
                  rs.getLong("nb"),
                  rs.getBigDecimal("montant")),
          scoped.args().toArray());
    } catch (DataAccessException ex) {
      log.error("Ventilation mensuelle produits indisponible", ex);
      return List.of();
    }
  }

  public Optional<MonthCompareRow> loadMonthCompare(PilotageBundleQuery q, String moisIso) {
    try {
      if (q.hasCouloir()) {
        var start = java.time.LocalDate.parse(moisIso);
        var end = start.withDayOfMonth(start.lengthOfMonth());
        return loadPeriodTotals(q.withPeriod(start.toString(), end.toString()))
            .map(t -> new MonthCompareRow(t.nb(), t.montant()));
      }
      var scoped = PilotageSqlScope.buildSingleMonth(q, moisIso);
      String montantExpr =
          PilotageSqlScope.hasExplicitStatutFilter(q)
              ? PilotageMoneySql.sum("g", "montant", q)
              : PilotageMoneySql.sumSucces("g", "montant", q);
      var sql =
          new StringBuilder(
              """
              SELECT coalesce(sum(g.nb), 0)::bigint AS nb,
                     """
                  + montantExpr
                  + " AS montant ");
      sql.append(scoped.fromAndWhere());
      var args = new ArrayList<>(scoped.args());
      return Optional.ofNullable(
          jdbc.query(
              sql.toString(),
              rs -> {
                if (!rs.next()) {
                  return null;
                }
                return new MonthCompareRow(rs.getLong("nb"), rs.getBigDecimal("montant"));
              },
              args.toArray()));
    } catch (DataAccessException ex) {
      return Optional.empty();
    }
  }

  private Optional<TotalsRow> loadFaitTotals(PilotageBundleQuery q) {
    var scoped = PilotageSqlScope.buildFait(jdbc, q);
    boolean statutScoped = PilotageSqlScope.hasExplicitStatutFilter(q);
    String nbMontant =
        statutScoped
            ? "count(*) FILTER (WHERE f.montant IS NOT NULL)::bigint"
            : "count(*) FILTER (WHERE f.montant IS NOT NULL AND s.statut_uniforme = 'Succès')::bigint";
    String montant =
        statutScoped
            ? PilotageMoneySql.sum("f", "montant", q)
            : "coalesce(sum(CASE WHEN s.statut_uniforme = 'Succès' THEN "
                + (q.convertsToUsd()
                    ? PilotageMoneySql.value("f", "montant", q)
                    : "f.montant")
                + " ELSE 0 END), 0)";
    var sql =
        """
        SELECT count(*)::bigint AS nb,
               """
            + nbMontant
            + " AS nb_montant, "
            + montant
            + " AS montant, "
            + commissionSelect("pilotage.fait_operation", "f", q)
            + """
               ,
               count(*) FILTER (WHERE s.statut_uniforme = 'Succès')::bigint AS nb_succes
        """
            + scoped.fromAndWhere();
    return Optional.ofNullable(
        jdbc.query(
            sql,
            rs -> {
              if (!rs.next()) {
                return null;
              }
              return mapTotals(rs);
            },
            scoped.args().toArray()));
  }

  private List<TimeseriesRow> loadFaitTimeseries(PilotageBundleQuery q) {
    var scoped = PilotageSqlScope.buildFait(jdbc, q);
    var sql =
        """
        SELECT d.jour::text AS jour,
               count(*)::bigint AS nb,
               coalesce(sum(f.montant), 0) AS montant
        """
            + scoped.fromAndWhere()
            + " GROUP BY d.jour ORDER BY d.jour";
    return jdbc.query(
        sql,
        (rs, rowNum) ->
            new TimeseriesRow(rs.getString("jour"), rs.getLong("nb"), rs.getBigDecimal("montant")),
        scoped.args().toArray());
  }

  private List<ProductTimeseriesRow> loadFaitProductTimeseries(
      PilotageBundleQuery q, List<Integer> produitIds) {
    var scoped = PilotageSqlScope.buildFait(jdbc, q);
    String montantExpr = productMontantExpr("f", q, true);
    var sql =
        """
        SELECT d.jour::text AS jour,
               f.produit_id,
               coalesce(nullif(btrim(p.module), ''), '?') AS module,
               coalesce(nullif(btrim(p.produit), ''), 'Non renseigné') AS produit,
               coalesce(nullif(btrim(p.ecran), ''), '') AS ecran,
               coalesce(nullif(btrim(p.partenaire), ''), '') AS partenaire,
               count(*)::bigint AS nb,
               """
            + montantExpr
            + " AS montant "
            + scoped.fromAndWhere()
            + """
             AND f.produit_id = ANY(?)
             GROUP BY d.jour, f.produit_id, p.module, p.produit, p.ecran, p.partenaire
             ORDER BY d.jour, f.produit_id
            """;
    var args = new ArrayList<>(scoped.args());
    args.add(produitIds.toArray(new Integer[0]));
    return jdbc.query(
        sql,
        (rs, rowNum) ->
            new ProductTimeseriesRow(
                rs.getString("jour"),
                rs.getInt("produit_id"),
                rs.getString("module"),
                rs.getString("produit"),
                rs.getString("ecran"),
                rs.getString("partenaire"),
                rs.getLong("nb"),
                rs.getBigDecimal("montant")),
        args.toArray());
  }

  private List<ProductMonthlyRow> loadFaitProductMonthly(PilotageBundleQuery q) {
    var scoped = PilotageSqlScope.buildFait(jdbc, q);
    String montantExpr = productMontantExpr("f", q, true);
    var sql =
        """
        SELECT to_char(date_trunc('month', d.jour::date), 'YYYY-MM') AS mois,
               f.produit_id,
               coalesce(nullif(btrim(p.module), ''), '?') AS module,
               coalesce(nullif(btrim(p.produit), ''), 'Non renseigné') AS produit,
               coalesce(nullif(btrim(p.ecran), ''), '') AS ecran,
               coalesce(nullif(btrim(p.partenaire), ''), '') AS partenaire,
               count(*)::bigint AS nb,
               """
            + montantExpr
            + " AS montant "
            + scoped.fromAndWhere()
            + " GROUP BY 1, f.produit_id, p.module, p.produit, p.ecran, p.partenaire ORDER BY 1, "
            + montantExpr
            + " DESC, count(*) DESC";
    return jdbc.query(
        sql,
        (rs, rowNum) ->
            new ProductMonthlyRow(
                rs.getString("mois"),
                rs.getInt("produit_id"),
                rs.getString("module"),
                rs.getString("produit"),
                rs.getString("ecran"),
                rs.getString("partenaire"),
                rs.getLong("nb"),
                rs.getBigDecimal("montant")),
        scoped.args().toArray());
  }

  private List<ProductRow> loadFaitProducts(PilotageBundleQuery q) {
    var scoped = PilotageSqlScope.buildFait(jdbc, q);
    String montantExpr = productMontantExpr("f", q, true);
    var sql =
        """
        SELECT f.produit_id,
               coalesce(nullif(btrim(p.module), ''), '?') AS module,
               coalesce(nullif(btrim(p.produit), ''), 'Non renseigné') AS produit,
               coalesce(nullif(btrim(p.ecran), ''), '') AS ecran,
               coalesce(nullif(btrim(p.partenaire), ''), '') AS partenaire,
               count(*)::bigint AS nb,
               """
            + montantExpr
            + " AS montant "
            + scoped.fromAndWhere()
            + " GROUP BY f.produit_id, p.module, p.produit, p.ecran, p.partenaire ORDER BY "
            + montantExpr
            + " DESC, count(*) DESC LIMIT 24";
    return jdbc.query(
        sql,
        (rs, rowNum) ->
            new ProductRow(
                rs.getInt("produit_id"),
                rs.getString("module"),
                rs.getString("produit"),
                rs.getString("ecran"),
                rs.getString("partenaire"),
                rs.getLong("nb"),
                rs.getBigDecimal("montant")),
        scoped.args().toArray());
  }

  public LignesExport loadLignes(PilotageBundleQuery q, int limit) {
    int cap = Math.min(Math.max(limit, 1), 20000);
    try {
      var scoped = PilotageSqlScope.buildLignes(jdbc, q);
      var sql =
          """
          SELECT coalesce(nullif(btrim(ag.nom), ''), coalesce(nullif(btrim(ag.code_agence), ''), '')) AS agence,
                 coalesce(nullif(btrim(ag.code_agence), ''), '') AS code_agence,
                 coalesce(nullif(btrim(ag.pos_id), ''), '') AS pos_id,
                 """
              + EXPEDITEUR_SQL
              + " AS expediteur, "
              + BENEFICIAIRE_SQL
              + """
                  AS beneficiaire,
                 coalesce(nullif(btrim(f.telephone), ''), '') AS telephone,
                 coalesce(nullif(btrim(f.telephone_expediteur), ''), '') AS telephone_expediteur,
                 coalesce(nullif(btrim(f.reference), ''), nullif(btrim(f.source_id), ''), '') AS numero,
                 d.jour::text AS jour,
                 f.montant,
                 coalesce(s.statut_uniforme, '') AS statut
          """
              + scoped
                  .fromAndWhere()
                  .replace(
                      " FROM pilotage.fait_operation AS f",
                      " FROM pilotage.fait_operation AS f" + POINT_JOINS)
              + """
               AND f.agence_id <> 0
               ORDER BY ag.nom, ag.code_agence, d.jour, f.operation_id
               LIMIT ?
              """;
      var args = new ArrayList<>(scoped.args());
      args.add(cap + 1);
      var rows = jdbc.query(sql, this::mapLigne, args.toArray());
      boolean truncated = rows.size() > cap;
      if (truncated) {
        rows = rows.subList(0, cap);
      }
      return new LignesExport(rows, truncated, cap);
    } catch (DataAccessException ex) {
      log.error("Lignes pilotage indisponibles", ex);
      return new LignesExport(List.of(), false, cap);
    }
  }

  public Optional<AgenceFicheRow> loadAgenceFiche(int agenceId) {
    var sql =
        """
        SELECT d.agence_id,
               coalesce(nullif(btrim(d.code_agence), ''), '') AS code_agence,
               coalesce(nullif(btrim(d.nom), ''), '') AS nom,
               coalesce(nullif(btrim(d.nom_commercial), ''), '') AS nom_commercial,
               coalesce(nullif(btrim(d.categorie), ''), '') AS categorie,
               coalesce(nullif(btrim(d.pos_id), ''), '') AS pos_id,
               coalesce(nullif(nullif(btrim(rg.libelle), ''), 'Non renseigné'), '') AS region,
               coalesce(nullif(nullif(btrim(zn.libelle), ''), 'Non renseigné'), '') AS zone,
               coalesce(nullif(btrim(d.ville), ''), '') AS ville,
               coalesce(nullif(btrim(d.commune), ''), '') AS commune,
               coalesce(nullif(btrim(d.province), ''), '') AS province,
               coalesce(nullif(btrim(d.pays), ''), '') AS pays,
               d.latitude,
               d.longitude
        FROM pilotage.dim_agence AS d
        LEFT JOIN pilotage.dim_region AS rg ON rg.region_id = d.region_id
        LEFT JOIN pilotage.dim_zone AS zn ON zn.zone_id = d.zone_id
        WHERE d.agence_id = ?
          AND d.agence_id <> 0
        """;
    return jdbc.query(sql, this::mapAgenceFiche, agenceId).stream().findFirst();
  }

  /**
   * Transactions d’une agence dans le périmètre du tableau de bord. La moyenne porte sur tout le
   * périmètre, pas seulement la page.
   */
  public AgenceTransactions loadAgenceTransactions(
      PilotageBundleQuery q, int agenceId, int page, int size, String partyQuery) {
    return loadAgenceTransactions(q, agenceId, page, size, partyQuery, false);
  }

  public AgenceTransactions loadAgenceTransactions(
      PilotageBundleQuery q,
      int agenceId,
      int page,
      int size,
      String partyQuery,
      boolean exportAll) {
    q = q.withContrat("tous");
    int safeSize = Math.min(Math.max(size, 1), exportAll ? 5_000 : 50);
    int safePage = Math.max(page, 1);
    long offset = (long) (safePage - 1) * safeSize;
    if (offset > 200_000L) {
      safePage = (int) (200_000L / safeSize) + 1;
      offset = (long) (safePage - 1) * safeSize;
    }
    var scoped = PilotageSqlScope.buildLignes(jdbc, q);
    // Le front envoie Succès par défaut ; si l’utilisateur vide le filtre statut, on montre tout.
    // Fiche : agence d’exploitation, Cashin reçu par l’agence, Cashout émis par l’agence.
    // Les points et produits sont résolus une fois, puis lus par identifiant pour garder les index.
    var fiche = loadFicheAgenceLookup(agenceId);
    var cteArgs = new ArrayList<>();
    String cte = ficheOpsCte(q, agenceId, fiche, cteArgs);
    String scope =
        scoped
                .fromAndWhere()
                .replaceFirst(
                    " FROM pilotage.fait_operation AS f",
                    " FROM fiche_ops INNER JOIN pilotage.fait_operation AS f"
                        + " ON f.operation_id = fiche_ops.operation_id")
            + ficheTwinPredicate(fiche);
    var args = new ArrayList<>(cteArgs);
    args.addAll(scoped.args());
    addFicheTwinArgs(args, agenceId, fiche);
    String party = partyQuery == null ? "" : partyQuery.trim();
    if (!party.isEmpty()) {
      scope +=
          " AND (f.expediteur ILIKE ? OR f.beneficiaire ILIKE ? OR f.telephone ILIKE ?"
              + " OR f.telephone_expediteur ILIKE ? OR pto.nom ILIKE ? OR ptd.nom ILIKE ?)";
      String like = "%" + party.replace("%", "").replace("_", "") + "%";
      args.add(like);
      args.add(like);
      args.add(like);
      args.add(like);
      args.add(like);
      args.add(like);
    }
    String statsScope =
        party.isEmpty()
            ? scope
            : scope.replaceFirst(
                " FROM fiche_ops INNER JOIN pilotage.fait_operation AS f",
                " FROM fiche_ops INNER JOIN pilotage.fait_operation AS f" + POINT_JOINS);
    String montantExpr = PilotageMoneySql.value("f", "montant", q);
    String walletFlow = walletFlowDirectionSql();
    // scope inclut déjà dim_produit AS p (PilotageSqlScope) : ne pas re-déclarer p.
    String statsJoinSuffix =
        " LEFT JOIN pilotage.dim_type_operation AS typ ON typ.type_operation_id = f.type_operation_id"
            + (statsScope.contains("dim_point AS pto") ? "" : POINT_JOINS);
    String statsScopeJoined =
        statsScope.replaceFirst(
            "(ON f\\.operation_id = fiche_ops\\.operation_id)", "$1" + statsJoinSuffix);
    var stats =
        jdbc.queryForObject(
            cte
                + "SELECT count(*)::bigint AS total,"
                + " coalesce(avg("
                + montantExpr
                + "), 0) AS moyenne,"
                + " coalesce(sum("
                + montantExpr
                + "), 0) AS montant_total,"
                + " coalesce(sum(CASE WHEN ("
                + walletFlow
                + ") = 1 THEN "
                + montantExpr
                + " ELSE 0 END), 0) AS montant_wallet_entree,"
                + " coalesce(sum(CASE WHEN ("
                + walletFlow
                + ") = -1 THEN "
                + montantExpr
                + " ELSE 0 END), 0) AS montant_wallet_sortie "
                + statsScopeJoined,
            (rs, rowNum) ->
                new AgenceTxStats(
                    rs.getLong("total"),
                    rs.getBigDecimal("moyenne"),
                    rs.getBigDecimal("montant_total"),
                    rs.getBigDecimal("montant_wallet_entree"),
                    rs.getBigDecimal("montant_wallet_sortie")),
            args.toArray());
    var sql =
        cte
            + """
        SELECT f.operation_id,
               d.jour::text AS jour,
               coalesce(
                 to_char(f.date_operation, 'HH24:MI'),
                 CASE
                   WHEN f.heure IS NULL THEN NULL
                   ELSE lpad(f.heure::text, 2, '0') || ':00'
                 END
               ) AS heure,
               coalesce(nullif(btrim(p.produit), ''), '') AS produit,
               coalesce(nullif(btrim(p.ecran), ''), '') AS ecran,
               coalesce(nullif(btrim(typ.libelle), ''), '') AS type_operation,
               coalesce(nullif(btrim(agent.nom), ''), '') AS operateur,
               """
            + EXPEDITEUR_SQL
            + " AS expediteur, "
            + BENEFICIAIRE_SQL
            + """
               AS beneficiaire,
               coalesce(s.statut_uniforme, '') AS statut,
               coalesce(nullif(btrim(f.commentaire), ''), '') AS commentaire,
               """
            + montantExpr
            + " AS montant "
            + scope.replace(
                " FROM fiche_ops INNER JOIN pilotage.fait_operation AS f",
                " FROM fiche_ops INNER JOIN pilotage.fait_operation AS f"
                    + " LEFT JOIN pilotage.dim_agent AS agent ON agent.agent_id = f.agent_id"
                    + " LEFT JOIN pilotage.dim_type_operation AS typ ON typ.type_operation_id = f.type_operation_id"
                    + POINT_JOINS)
            + """
             ORDER BY d.jour DESC, coalesce(f.date_operation, d.jour::timestamp) DESC, f.operation_id DESC
             LIMIT ? OFFSET ?
            """;
    var pageArgs = new ArrayList<>(args);
    pageArgs.add(safeSize);
    pageArgs.add((int) offset);
    var rows = jdbc.query(sql, this::mapAgenceTransaction, pageArgs.toArray());
    long total = stats == null ? 0L : stats.total();
    BigDecimal moyenne = stats == null || stats.moyenne() == null ? BigDecimal.ZERO : stats.moyenne();
    BigDecimal montantTotal =
        stats == null || stats.montantTotal() == null ? BigDecimal.ZERO : stats.montantTotal();
    BigDecimal montantWalletEntree =
        stats == null || stats.montantWalletEntree() == null
            ? BigDecimal.ZERO
            : stats.montantWalletEntree();
    BigDecimal montantWalletSortie =
        stats == null || stats.montantWalletSortie() == null
            ? BigDecimal.ZERO
            : stats.montantWalletSortie();
    return new AgenceTransactions(
        total,
        safePage,
        safeSize,
        moyenne,
        montantTotal,
        montantWalletEntree,
        montantWalletSortie,
        rows);
  }

  /**
   * Points dont le nom normalisé est celui de l’agence, plus les produits Flash App Cashin / Cashout
   * / TransfertFond. Résolu une fois par fiche, puis réutilisé par identifiant.
   */
  private FicheAgenceLookup loadFicheAgenceLookup(int agenceId) {
    var pointIds =
        jdbc.query(
            """
            SELECT pt.point_id
            FROM pilotage.dim_agence AS a
            INNER JOIN pilotage.dim_point AS pt
              ON pt.point_id <> 0
             AND pilotage.normaliser_libelle_point(pt.nom)
                 = pilotage.normaliser_libelle_point(a.nom)
            WHERE a.agence_id = ?
            """,
            (rs, rowNum) -> rs.getInt("point_id"),
            agenceId);
    return new FicheAgenceLookup(
        pointIds,
        flashAppProduitIds("Cashin"),
        flashAppProduitIds("Cashout"),
        flashAppProduitIds("TransfertFond"));
  }

  private List<Integer> flashAppProduitIds(String ecran) {
    return jdbc.query(
        """
        SELECT produit_id
        FROM pilotage.dim_produit
        WHERE produit_id <> 0
          AND upper(btrim(module)) = 'FLASH_APP'
          AND btrim(ecran) = ?
        """,
        (rs, rowNum) -> rs.getInt("produit_id"),
        ecran);
  }

  /**
   * Identifiants d’opérations de la fiche : exploitation, Cashin reçus, Cashout émis. UNION dédoublonne
   * les Cashin déjà rattachés à l’agence.
   */
  private static String ficheOpsCte(
      PilotageBundleQuery q, int agenceId, FicheAgenceLookup fiche, List<Object> args) {
    var sql = new StringBuilder();
    sql.append(
        """
        WITH fiche_ops AS (
          SELECT f.operation_id
          FROM pilotage.fait_operation AS f
          WHERE f.agence_id = ?
            AND f.date_id IN (
              SELECT dd.date_id
              FROM pilotage.dim_date AS dd
              WHERE dd.jour >= ?::date AND dd.jour <= ?::date
            )
        """);
    args.add(agenceId);
    args.add(q.from());
    args.add(q.to());
    if (!fiche.pointIds().isEmpty() && !fiche.cashinIds().isEmpty()) {
      sql.append(
          """
          UNION
          SELECT f.operation_id
          FROM pilotage.fait_operation AS f
          WHERE f.produit_id = ANY(?)
            AND f.point_destination_id = ANY(?)
            AND coalesce(f.point_destination_id, 0) <> 0
            AND f.date_id IN (
              SELECT dd.date_id
              FROM pilotage.dim_date AS dd
              WHERE dd.jour >= ?::date AND dd.jour <= ?::date
            )
          """);
      args.add(fiche.cashinIds().toArray(new Integer[0]));
      args.add(fiche.pointIds().toArray(new Integer[0]));
      args.add(q.from());
      args.add(q.to());
    }
    if (!fiche.pointIds().isEmpty() && !fiche.cashoutIds().isEmpty()) {
      sql.append(
          """
          UNION
          SELECT f.operation_id
          FROM pilotage.fait_operation AS f
          WHERE f.produit_id = ANY(?)
            AND f.point_origine_id = ANY(?)
            AND coalesce(f.point_origine_id, 0) <> 0
            AND f.date_id IN (
              SELECT dd.date_id
              FROM pilotage.dim_date AS dd
              WHERE dd.jour >= ?::date AND dd.jour <= ?::date
            )
          """);
      args.add(fiche.cashoutIds().toArray(new Integer[0]));
      args.add(fiche.pointIds().toArray(new Integer[0]));
      args.add(q.from());
      args.add(q.to());
    }
    sql.append(
        """
        ),
        agency_wallet_labels AS (
          SELECT DISTINCT pilotage.normaliser_libelle_point(lbl) AS label
          FROM (
            SELECT nom AS lbl
            FROM pilotage.dim_agence
            WHERE agence_id = ?
            UNION ALL
            SELECT nom_commercial
            FROM pilotage.dim_agence
            WHERE agence_id = ?
              AND btrim(coalesce(nom_commercial, '')) <> ''
          ) x
          WHERE btrim(coalesce(lbl, '')) <> ''
        )
        """);
    args.add(agenceId);
    args.add(agenceId);
    return sql.toString();
  }

  /** 1 = entrée wallet, -1 = sortie wallet, sinon NULL (hors wallet). Aligné sur le front pilotage. */
  private String walletFlowDirectionSql() {
    String ecran = "btrim(coalesce(p.ecran, ''))";
    String typeNorm =
        "upper(regexp_replace(btrim(coalesce(typ.libelle, '')), '[^A-Z0-9]', '', 'g'))";
    String benefMatch =
        "EXISTS (SELECT 1 FROM agency_wallet_labels aw WHERE aw.label <> ''"
            + " AND aw.label = pilotage.normaliser_libelle_point("
            + BENEFICIAIRE_SQL
            + "))";
    String expMatch =
        "EXISTS (SELECT 1 FROM agency_wallet_labels aw WHERE aw.label <> ''"
            + " AND aw.label = pilotage.normaliser_libelle_point("
            + EXPEDITEUR_SQL
            + "))";
    return "CASE "
        + "WHEN "
        + ecran
        + " = 'Envois' THEN 1 "
        + "WHEN "
        + ecran
        + " = 'Retraits' THEN -1 "
        + "WHEN "
        + ecran
        + " = 'MobileMoney' AND ("
        + typeNorm
        + " LIKE '%RETRAIT%' OR "
        + typeNorm
        + " LIKE '%CASHOUT%' OR "
        + typeNorm
        + " LIKE '%WITHDRAW%') THEN 1 "
        + "WHEN "
        + ecran
        + " = 'MobileMoney' AND ("
        + typeNorm
        + " LIKE '%DEPOT%' OR "
        + typeNorm
        + " LIKE '%CASHIN%' OR "
        + typeNorm
        + " LIKE '%DEPOSIT%') THEN -1 "
        + "WHEN "
        + ecran
        + " IN ('Cashin', 'Cashout', 'TransfertFond') AND ("
        + benefMatch
        + ") THEN 1 "
        + "WHEN "
        + ecran
        + " IN ('Cashin', 'Cashout', 'TransfertFond') AND ("
        + expMatch
        + ") THEN -1 "
        + "WHEN "
        + ecran
        + " = 'Cashin' THEN 1 "
        + "WHEN "
        + ecran
        + " = 'Cashout' THEN -1 "
        + "WHEN "
        + ecran
        + " IN ('RechargesUnites', 'RechargesMega', 'ReportingCanal', 'ReportingEasyTV', 'ReportingBluesat', 'ReportingBleusat', 'Transactions') THEN 1 "
        + "ELSE NULL END";
  }

  /**
   * Un TransfertFond déjà présent comme Cashout jumeau (même source, même instant, même montant) est
   * écarté pour ne pas doubler la ligne.
   */
  private static String ficheTwinPredicate(FicheAgenceLookup fiche) {
    if (fiche.pointIds().isEmpty()
        || fiche.cashoutIds().isEmpty()
        || fiche.transfertFondIds().isEmpty()) {
      return "";
    }
    return """
         AND NOT (
           f.agence_id = ?
           AND f.produit_id = ANY(?)
           AND nullif(btrim(f.source_id), '') IS NOT NULL
           AND EXISTS (
             SELECT 1
             FROM pilotage.fait_operation AS c
             WHERE c.date_id = f.date_id
               AND c.produit_id = ANY(?)
               AND c.source_id = f.source_id
               AND c.date_operation IS NOT DISTINCT FROM f.date_operation
               AND c.montant IS NOT DISTINCT FROM f.montant
               AND c.operation_id <> f.operation_id
               AND c.point_origine_id = ANY(?)
           )
         )
        """;
  }

  private static void addFicheTwinArgs(List<Object> args, int agenceId, FicheAgenceLookup fiche) {
    if (fiche.pointIds().isEmpty()
        || fiche.cashoutIds().isEmpty()
        || fiche.transfertFondIds().isEmpty()) {
      return;
    }
    args.add(agenceId);
    args.add(fiche.transfertFondIds().toArray(new Integer[0]));
    args.add(fiche.cashoutIds().toArray(new Integer[0]));
    args.add(fiche.pointIds().toArray(new Integer[0]));
  }

  private record FicheAgenceLookup(
      List<Integer> pointIds,
      List<Integer> cashinIds,
      List<Integer> cashoutIds,
      List<Integer> transfertFondIds) {}

  /**
   * Liste paginée globale des transactions du périmètre (DESC par défaut : plus récent → plus
   * ancien).
   */
  public TransactionsPage loadTransactions(
      PilotageBundleQuery q, int page, int size, String partyQuery) {
    int safeSize = Math.min(Math.max(size, 1), 100);
    int safePage = Math.max(page, 1);
    long offset = (long) (safePage - 1) * safeSize;
    if (offset > 200_000L) {
      safePage = (int) (200_000L / safeSize) + 1;
      offset = (long) (safePage - 1) * safeSize;
    }
    var scoped = PilotageSqlScope.buildLignes(jdbc, q);
    String scope = scoped.fromAndWhere() + " AND f.agence_id <> 0";
    var args = new ArrayList<>(scoped.args());
    String party = partyQuery == null ? "" : partyQuery.trim();
    if (!party.isEmpty()) {
      scope +=
          " AND (f.expediteur ILIKE ? OR f.beneficiaire ILIKE ? OR f.reference ILIKE ?"
              + " OR pto.nom ILIKE ? OR ptd.nom ILIKE ?)";
      String like = "%" + party.replace("%", "").replace("_", "") + "%";
      args.add(like);
      args.add(like);
      args.add(like);
      args.add(like);
      args.add(like);
    }
    String statsScope =
        party.isEmpty()
            ? scope
            : scope.replaceFirst(
                " FROM pilotage.fait_operation AS f",
                " FROM pilotage.fait_operation AS f" + POINT_JOINS);
    var stats =
        jdbc.queryForObject(
            "SELECT count(*)::bigint AS total,"
                + " coalesce(avg(f.montant), 0) AS moyenne,"
                + " coalesce(sum(f.montant), 0) AS montant_total "
                + statsScope,
            (rs, rowNum) ->
                new TxPageStats(
                    rs.getLong("total"), rs.getBigDecimal("moyenne"), rs.getBigDecimal("montant_total")),
            args.toArray());
    var sql =
        """
        SELECT f.operation_id,
               d.jour::text AS jour,
               coalesce(
                 to_char(f.date_operation, 'HH24:MI'),
                 CASE
                   WHEN f.heure IS NULL THEN NULL
                   ELSE lpad(f.heure::text, 2, '0') || ':00'
                 END
               ) AS heure,
               f.agence_id,
               coalesce(nullif(btrim(ag.code_agence), ''), '') AS code_agence,
               coalesce(nullif(btrim(ag.nom), ''), '') AS agence_nom,
               coalesce(nullif(btrim(p.produit), ''), '') AS produit,
               coalesce(nullif(btrim(p.ecran), ''), '') AS ecran,
               coalesce(nullif(btrim(typ.libelle), ''), '') AS type_operation,
               coalesce(nullif(btrim(agent.nom), ''), '') AS operateur,
               """
            + EXPEDITEUR_SQL
            + " AS expediteur, "
            + BENEFICIAIRE_SQL
            + """
               AS beneficiaire,
               coalesce(s.statut_uniforme, '') AS statut,
               coalesce(nullif(btrim(dv.code), ''), '') AS devise,
               f.montant
        """
            + scope.replace(
                " FROM pilotage.fait_operation AS f",
                " FROM pilotage.fait_operation AS f"
                    + " LEFT JOIN pilotage.dim_agent AS agent ON agent.agent_id = f.agent_id"
                    + " LEFT JOIN pilotage.dim_type_operation AS typ ON typ.type_operation_id = f.type_operation_id"
                    + POINT_JOINS)
            + """
             ORDER BY d.jour DESC, coalesce(f.date_operation, d.jour::timestamp) DESC, f.operation_id DESC
             LIMIT ? OFFSET ?
            """;
    var pageArgs = new ArrayList<>(args);
    pageArgs.add(safeSize);
    pageArgs.add((int) offset);
    var rows = jdbc.query(sql, this::mapTransactionListItem, pageArgs.toArray());
    long total = stats == null ? 0L : stats.total();
    BigDecimal moyenne = stats == null || stats.moyenne() == null ? BigDecimal.ZERO : stats.moyenne();
    BigDecimal montantTotal =
        stats == null || stats.montantTotal() == null ? BigDecimal.ZERO : stats.montantTotal();
    return new TransactionsPage(total, safePage, safeSize, moyenne, montantTotal, rows);
  }

  /**
   * Flux carte provinces : opérations des {@code minutes} dernières minutes, avec coords agence.
   * Tri ASC pour rejouer les écarts de temps côté front.
   */
  public List<LiveMapTransactionRow> loadLiveMapTransactions(
      PilotageBundleQuery q, int minutes, int limit) {
    int safeMinutes = Math.min(Math.max(minutes, 1), 60);
    int safeLimit = Math.min(Math.max(limit, 1), 3_000);
    var scoped = PilotageSqlScope.buildLignes(jdbc, q);
    String scope =
        scoped.fromAndWhere()
            + " AND f.agence_id <> 0"
            + " AND f.date_operation IS NOT NULL"
            + " AND f.date_operation >= (now() - make_interval(mins => ?))"
            + " AND ag.latitude IS NOT NULL AND ag.longitude IS NOT NULL"
            + " AND ag.latitude <> 0 AND ag.longitude <> 0";
    var args = new ArrayList<>(scoped.args());
    args.add(safeMinutes);
    String montantExpr = PilotageMoneySql.value("f", "montant", q);
    // Même source que le module Transactions (fait_operation + buildLignes).
    // DISTINCT ON : 1 ligne métier (référence WU/MG) — l’ETL recrée parfois de nouveaux operation_id.
    String innerFrom =
        scope.replace(
            " FROM pilotage.fait_operation AS f",
            " FROM pilotage.fait_operation AS f"
                + " LEFT JOIN pilotage.dim_type_operation AS typ"
                + " ON typ.type_operation_id = f.type_operation_id"
                + POINT_JOINS);
    var sql =
        """
        SELECT * FROM (
          SELECT DISTINCT ON (dedupe_key)
                 f.operation_id,
                 to_char(f.date_operation, 'YYYY-MM-DD"T"HH24:MI:SS.MS') AS date_operation,
                 extract(epoch FROM f.date_operation) AS ts_epoch,
                 f.agence_id,
                 coalesce(nullif(btrim(ag.code_agence), ''), '') AS code_agence,
                 coalesce(nullif(btrim(ag.nom), ''), '') AS agence_nom,
                 coalesce(nullif(btrim(ag.pos_id), ''), '') AS pos_id,
                 ag.latitude,
                 ag.longitude,
                 coalesce(nullif(btrim(p.produit), ''), '') AS produit,
                 coalesce(nullif(btrim(p.ecran), ''), '') AS ecran,
                 coalesce(nullif(btrim(typ.libelle), ''), '') AS type_operation,
                 """
            + EXPEDITEUR_SQL
            + " AS expediteur, "
            + BENEFICIAIRE_SQL
            + """
                 AS beneficiaire,
                 coalesce(
        """
            + montantExpr
            + """
                   , 0) AS montant,
                 coalesce(nullif(btrim(s.statut_uniforme), ''), '') AS statut,
                 coalesce(nullif(btrim(f.reference), ''), '') AS reference,
                 CASE
                   WHEN nullif(btrim(f.reference), '') IS NOT NULL
                    AND btrim(f.reference) NOT IN ('-1', '!')
                   THEN 'r:' || btrim(f.reference)
                   ELSE 'id:' || f.operation_id::text
                 END AS dedupe_key
        """
            + innerFrom
            + """
           ORDER BY dedupe_key, f.date_operation DESC NULLS LAST, f.operation_id DESC
        ) AS live_dedup
         ORDER BY ts_epoch ASC NULLS LAST, operation_id ASC
         LIMIT ?
        """;
    args.add(safeLimit);
    return jdbc.query(
        sql,
        (rs, rowNum) ->
            new LiveMapTransactionRow(
                rs.getLong("operation_id"),
                nullToEmpty(rs.getString("date_operation")),
                rs.getDouble("ts_epoch"),
                rs.getInt("agence_id"),
                nullToEmpty(rs.getString("code_agence")),
                nullToEmpty(rs.getString("agence_nom")),
                nullToEmpty(rs.getString("pos_id")),
                coord(rs, "latitude"),
                coord(rs, "longitude"),
                nullToEmpty(rs.getString("produit")),
                nullToEmpty(rs.getString("ecran")),
                nullToEmpty(rs.getString("type_operation")),
                nullToEmpty(rs.getString("expediteur")),
                nullToEmpty(rs.getString("beneficiaire")),
                money(rs, "montant"),
                nullToEmpty(rs.getString("statut")),
                nullToEmpty(rs.getString("reference"))),
        args.toArray());
  }

  public Optional<TransactionDetailRow> loadTransactionDetail(
      long operationId, List<Integer> restrictAgenceIds) {
    if (operationId <= 0) {
      return Optional.empty();
    }
    if (restrictAgenceIds != null && restrictAgenceIds.isEmpty()) {
      return Optional.empty();
    }
    var sql = new StringBuilder(transactionDetailSelectSql());
    sql.append(" WHERE f.operation_id = ?");
    var args = new ArrayList<Object>();
    args.add(operationId);
    appendAgenceRestrict(sql, args, restrictAgenceIds);
    sql.append(" LIMIT 1");
    return jdbc.query(sql.toString(), this::mapTransactionDetail, args.toArray()).stream()
        .findFirst();
  }

  /**
   * Dernière ligne pour une référence métier (WU/MG…) — utile quand l’ETL a recyclé
   * l’{@code operation_id} vu dans le Live.
   */
  public Optional<TransactionDetailRow> loadLatestTransactionDetailByReference(
      String reference, List<Integer> restrictAgenceIds) {
    String ref = reference == null ? "" : reference.trim();
    if (ref.isEmpty() || "-1".equals(ref) || "!".equals(ref)) {
      return Optional.empty();
    }
    if (restrictAgenceIds != null && restrictAgenceIds.isEmpty()) {
      return Optional.empty();
    }
    var sql = new StringBuilder(transactionDetailSelectSql());
    sql.append(" WHERE btrim(f.reference) = btrim(?)");
    var args = new ArrayList<Object>();
    args.add(ref);
    appendAgenceRestrict(sql, args, restrictAgenceIds);
    sql.append(" ORDER BY f.date_operation DESC NULLS LAST, f.operation_id DESC LIMIT 1");
    return jdbc.query(sql.toString(), this::mapTransactionDetail, args.toArray()).stream()
        .findFirst();
  }

  private static void appendAgenceRestrict(
      StringBuilder sql, ArrayList<Object> args, List<Integer> restrictAgenceIds) {
    if (restrictAgenceIds != null) {
      sql.append(" AND f.agence_id = ANY(?)");
      args.add(restrictAgenceIds.toArray(new Integer[0]));
    }
  }

  private static String transactionDetailSelectSql() {
    return """
        SELECT f.operation_id,
               d.jour::text AS jour,
               coalesce(
                 to_char(f.date_operation, 'HH24:MI'),
                 CASE
                   WHEN f.heure IS NULL THEN NULL
                   ELSE lpad(f.heure::text, 2, '0') || ':00'
                 END
               ) AS heure,
               to_char(f.date_operation, 'YYYY-MM-DD HH24:MI:SS') AS date_operation,
               coalesce(nullif(btrim(f.reference), ''), '') AS reference,
               coalesce(nullif(btrim(f.source_id), ''), '') AS source_id,
               coalesce(nullif(btrim(f.id_externe), ''), '') AS id_externe,
               coalesce(nullif(btrim(f.cle_metier), ''), '') AS cle_metier,
               f.agence_id,
               coalesce(nullif(btrim(ag.code_agence), ''), '') AS code_agence,
               coalesce(nullif(btrim(ag.nom), ''), '') AS agence_nom,
               coalesce(nullif(btrim(f.pos_id), ''), nullif(btrim(ag.pos_id), ''), '') AS pos_id,
               coalesce(nullif(btrim(f.fp_agent), ''), '') AS fp_agent,
               coalesce(nullif(btrim(p.produit), ''), '') AS produit,
               coalesce(nullif(btrim(p.module), ''), '') AS module,
               coalesce(nullif(btrim(p.ecran), ''), '') AS ecran,
               coalesce(nullif(btrim(p.partenaire), ''), '') AS partenaire,
               coalesce(nullif(btrim(agent.nom), ''), '') AS operateur,
               """
        + EXPEDITEUR_SQL
        + " AS expediteur, "
        + BENEFICIAIRE_SQL
        + """
               AS beneficiaire,
               coalesce(nullif(btrim(f.telephone), ''), '') AS telephone,
               coalesce(nullif(btrim(f.telephone_expediteur), ''), '') AS telephone_expediteur,
               coalesce(nullif(btrim(f.numero_abonnement), ''), '') AS numero_abonnement,
               coalesce(nullif(btrim(f.numero_id), ''), '') AS numero_id,
               coalesce(nullif(btrim(f.commentaire), ''), '') AS commentaire,
               coalesce(s.statut_uniforme, '') AS statut,
               coalesce(nullif(btrim(dv.code), ''), '') AS devise,
               coalesce(nullif(btrim(dvr.code), ''), '') AS devise_reception,
               coalesce(nullif(btrim(typ.libelle), ''), '') AS type_operation,
               coalesce(nullif(btrim(po.libelle), ''), '') AS pays_origine,
               coalesce(nullif(btrim(pd.libelle), ''), '') AS pays_destination,
               coalesce(nullif(btrim(f.ville_origine), ''), '') AS ville_origine,
               f.montant,
               f.montant_total,
               f.montant_caisse,
               f.montant_paye,
               f.frais,
               f.taxes,
               f.marge,
               f.commission,
               f.commission_fcn,
               f.commission_agent,
               f.commission_fcn_agent,
               f.taux,
               f.montant_reception,
               f.taux_change
        FROM pilotage.fait_operation AS f
        INNER JOIN pilotage.dim_date AS d ON d.date_id = f.date_id
        INNER JOIN pilotage.dim_produit AS p ON p.produit_id = f.produit_id
        INNER JOIN pilotage.dim_statut AS s ON s.statut_id = f.statut_id
        INNER JOIN pilotage.dim_devise AS dv ON dv.devise_id = f.devise_id
        LEFT JOIN pilotage.dim_devise AS dvr ON dvr.devise_id = f.devise_reception_id
        LEFT JOIN pilotage.dim_agence AS ag ON ag.agence_id = f.agence_id
        LEFT JOIN pilotage.dim_agent AS agent ON agent.agent_id = f.agent_id
        LEFT JOIN pilotage.dim_type_operation AS typ ON typ.type_operation_id = f.type_operation_id
        LEFT JOIN pilotage.dim_pays AS po ON po.pays_id = f.pays_origine_id
        LEFT JOIN pilotage.dim_pays AS pd ON pd.pays_id = f.pays_destination_id
        LEFT JOIN pilotage.dim_point AS pto ON pto.point_id = f.point_origine_id
        LEFT JOIN pilotage.dim_point AS ptd ON ptd.point_id = f.point_destination_id
        """;
  }

  public List<AgenceRankRow> loadTopAgences(PilotageBundleQuery q, int limit) {
    return loadTopAgences(q, limit, false);
  }

  /** Toutes les agences avec coordonnées, éventuellement bornées au périmètre user. */
  public List<AgenceGeoRow> loadAllLocatedAgences(List<Integer> restrictAgenceIds) {
    if (restrictAgenceIds != null && restrictAgenceIds.isEmpty()) {
      return List.of();
    }
    try {
      var sql =
          new StringBuilder(
              """
              SELECT d.agence_id,
                     coalesce(nullif(btrim(d.code_agence), ''), '') AS code_agence,
                     coalesce(nullif(btrim(d.nom), ''), '') AS nom,
                     d.latitude,
                     d.longitude,
                     0::bigint AS nb,
                     0::numeric AS montant,
                     coalesce(nullif(btrim(d.categorie), ''), '') AS categorie
              FROM pilotage.dim_agence AS d
              WHERE d.agence_id <> 0
                AND coalesce(d.contrat_statut, 'actif') <> 'resilie'
                AND d.latitude IS NOT NULL AND d.longitude IS NOT NULL
                AND d.latitude <> 0 AND d.longitude <> 0
              """);
      var args = new ArrayList<Object>();
      if (restrictAgenceIds != null) {
        sql.append(" AND d.agence_id = ANY(?)");
        args.add(restrictAgenceIds.toArray(new Integer[0]));
      }
      sql.append(" ORDER BY d.nom, d.code_agence LIMIT 5000");
      return jdbc.query(sql.toString(), this::mapAgenceGeo, args.toArray());
    } catch (DataAccessException ex) {
      log.error("Geo all agences indisponible", ex);
      return List.of();
    }
  }

  /**
   * Activité agrégée par province et ville d’agence. Quelques dizaines de lignes, sans charger les
   * agences. Le service rapproche ensuite les anciens libellés (Katanga, Lubumbashi…) des 26 provinces.
   */
  public List<ZoneActiviteRow> loadZoneActivite(PilotageBundleQuery q) {
    try {
      if (q.couloirOnFact()) {
        return loadFaitZoneActivite(q);
      }
      return loadGrainZoneActivite(q);
    } catch (DataAccessException ex) {
      log.error("Activité provinces pilotage indisponible", ex);
      return List.of();
    }
  }

  private List<ZoneActiviteRow> loadGrainZoneActivite(PilotageBundleQuery q) {
    Grain grain = resolveAgenceRankGrain(q);
    var scoped = PilotageSqlScope.build(jdbc, q, grain.table(), grain.alias(), true, grain.agent());
    // Province/ville vides → « Non renseigné » (ex. Bleusat / POS sans fiche geo).
    String province = "coalesce(nullif(" + cleaned("d", "province") + ", ''), 'Non renseigné')";
    String ville = "coalesce(nullif(" + cleaned("d", "ville") + ", ''), 'Non renseigné')";
    String body =
        scoped.fromAndWhere()
            + " AND g.agence_id <> 0 GROUP BY "
            + province
            + ", "
            + ville;
    String sql =
        "SELECT "
            + province
            + " AS code, "
            + ville
            + " AS ville, coalesce(sum(g.nb), 0)::bigint AS nb, "
            + PilotageMoneySql.sum("g", "montant", q)
            + " AS montant "
            + body;
    return jdbc.query(sql, this::mapZoneActivite, scoped.args().toArray());
  }

  private List<ZoneActiviteRow> loadFaitZoneActivite(PilotageBundleQuery q) {
    var scoped = PilotageSqlScope.buildFait(jdbc, q);
    String from = scoped.fromAndWhere();
    if (scoped.agenceAlias() == null) {
      from =
          from.replaceFirst(
              " WHERE ",
              " INNER JOIN pilotage.dim_agence AS ag ON ag.agence_id = f.agence_id WHERE ");
    }
    String ag = scoped.agenceAlias() != null ? scoped.agenceAlias() : "ag";
    String province = "coalesce(nullif(" + cleaned(ag, "province") + ", ''), 'Non renseigné')";
    String ville = "coalesce(nullif(" + cleaned(ag, "ville") + ", ''), 'Non renseigné')";
    String sql =
        "SELECT "
            + province
            + " AS code, "
            + ville
            + " AS ville, count(*)::bigint AS nb, "
            + PilotageMoneySql.sum("f", "montant", q)
            + " AS montant "
            + from
            + " AND f.agence_id <> 0 GROUP BY "
            + province
            + ", "
            + ville;
    return jdbc.query(sql, this::mapZoneActivite, scoped.args().toArray());
  }

  private static String cleaned(String alias, String column) {
    return "btrim(replace(replace(coalesce("
        + alias
        + "."
        + column
        + ", ''), chr(13), ''), chr(10), ''))";
  }

  private ZoneActiviteRow mapZoneActivite(java.sql.ResultSet rs, int rowNum) throws java.sql.SQLException {
    return new ZoneActiviteRow(
        rs.getString("code"), rs.getString("ville"), rs.getLong("nb"), rs.getBigDecimal("montant"));
  }

  /**
   * Agences du périmètre avec coordonnées valides (carte). Tri montant DESC, plafond {@code limit}.
   */
  public List<AgenceGeoRow> loadGeoAgences(PilotageBundleQuery q, int limit) {
    int cap = Math.min(Math.max(limit, 1), 2000);
    try {
      if (q.couloirOnFact()) {
        return loadFaitGeoAgences(q, cap);
      }
      return loadGrainGeoAgences(q, cap);
    } catch (DataAccessException ex) {
      log.error("Geo agences pilotage indisponible", ex);
      return List.of();
    }
  }

  private List<AgenceGeoRow> loadGrainGeoAgences(PilotageBundleQuery q, int limit) {
    Grain grain = resolveAgenceRankGrain(q);
    var scoped =
        PilotageSqlScope.build(jdbc, q, grain.table(), grain.alias(), true, grain.agent());
    String montantSum = productMontantExpr("g", q, false);
    String grouped =
        withAgenceGeo(scoped.fromAndWhere(), "d")
            + """
             AND g.agence_id <> 0
             AND d.latitude IS NOT NULL AND d.longitude IS NOT NULL
             AND d.latitude <> 0 AND d.longitude <> 0
             GROUP BY g.agence_id, d.code_agence, d.nom, d.latitude, d.longitude, d.categorie
            """;
    var sql =
        """
        SELECT g.agence_id,
               coalesce(nullif(btrim(d.code_agence), ''), '') AS code_agence,
               coalesce(nullif(btrim(d.nom), ''), '') AS nom,
               d.latitude,
               d.longitude,
               coalesce(sum(g.nb), 0)::bigint AS nb,
               """
            + montantSum
            + """
                AS montant,
               coalesce(nullif(btrim(d.categorie), ''), '') AS categorie
        """
            + grouped
            + " ORDER BY "
            + montantSum
            + " DESC, sum(g.nb) DESC LIMIT ?";
    var args = new ArrayList<>(scoped.args());
    args.add(limit);
    return jdbc.query(sql, this::mapAgenceGeo, args.toArray());
  }

  private List<AgenceGeoRow> loadFaitGeoAgences(PilotageBundleQuery q, int limit) {
    var scoped = PilotageSqlScope.buildFait(jdbc, q);
    String montantSum = productMontantExpr("f", q, true);
    String from = scoped.fromAndWhere();
    if (scoped.agenceAlias() == null) {
      from =
          from.replaceFirst(
              " WHERE ",
              " INNER JOIN pilotage.dim_agence AS ag ON ag.agence_id = f.agence_id WHERE ");
    }
    String ag = scoped.agenceAlias() != null ? scoped.agenceAlias() : "ag";
    String grouped =
        from
            + " AND f.agence_id <> 0"
            + " AND "
            + ag
            + ".latitude IS NOT NULL AND "
            + ag
            + ".longitude IS NOT NULL"
            + " AND "
            + ag
            + ".latitude <> 0 AND "
            + ag
            + ".longitude <> 0"
            + " GROUP BY f.agence_id, "
            + ag
            + ".code_agence, "
            + ag
            + ".nom, "
            + ag
            + ".latitude, "
            + ag
            + ".longitude, "
            + ag
            + ".categorie";
    var sql =
        "SELECT f.agence_id,"
            + " coalesce(nullif(btrim("
            + ag
            + ".code_agence), ''), '') AS code_agence,"
            + " coalesce(nullif(btrim("
            + ag
            + ".nom), ''), '') AS nom,"
            + " "
            + ag
            + ".latitude,"
            + " "
            + ag
            + ".longitude,"
            + " count(*)::bigint AS nb,"
            + " "
            + montantSum
            + " AS montant,"
            + " coalesce(nullif(btrim("
            + ag
            + ".categorie), ''), '') AS categorie"
            + grouped
            + " ORDER BY "
            + montantSum
            + " DESC, count(*) DESC LIMIT ?";
    var args = new ArrayList<>(scoped.args());
    args.add(limit);
    return jdbc.query(sql, this::mapAgenceGeo, args.toArray());
  }

  private AgenceGeoRow mapAgenceGeo(java.sql.ResultSet rs, int rowNum) throws java.sql.SQLException {
    Double lat = coord(rs, "latitude");
    Double lng = coord(rs, "longitude");
    String categorie = "";
    try {
      categorie = rs.getString("categorie");
    } catch (java.sql.SQLException ignored) {
      categorie = "";
    }
    return new AgenceGeoRow(
        rs.getInt("agence_id"),
        rs.getString("code_agence"),
        rs.getString("nom"),
        lat == null ? 0d : lat,
        lng == null ? 0d : lng,
        rs.getLong("nb"),
        rs.getBigDecimal("montant"),
        categorie == null ? "" : categorie);
  }

  /** Bundle / export : LIMIT seul, sans count (peut aller jusqu’à 5 000). */
  public List<AgenceRankRow> loadTopAgences(PilotageBundleQuery q, int limit, boolean worst) {
    return loadTopAgences(q, limit, worst, false);
  }

  public List<AgenceRankRow> loadTopAgences(
      PilotageBundleQuery q, int limit, boolean worst, boolean byVolume) {
    int cap = Math.min(Math.max(limit, 1), 5000);
    try {
      if (q.couloirOnFact()) {
        return loadFaitTopAgences(q, cap, 0, worst, false, byVolume).rows();
      }
      return loadGrainTopAgences(q, cap, 0, worst, false, byVolume).rows();
    } catch (DataAccessException ex) {
      log.error("Top agences pilotage indisponible", ex);
      return List.of();
    }
  }

  /** Classement UI : page SQL + total (size plafonné à 50). */
  public AgenceClassement loadTopAgencesPage(
      PilotageBundleQuery q, int page, int size, boolean worst) {
    return loadTopAgencesPage(q, page, size, worst, false);
  }

  public AgenceClassement loadTopAgencesPage(
      PilotageBundleQuery q, int page, int size, boolean worst, boolean byVolume) {
    int safeSize = Math.min(Math.max(size, 1), 50);
    int safePage = Math.max(page, 1);
    long offset = (long) (safePage - 1) * safeSize;
    if (offset > 200_000L) {
      safePage = (int) (200_000L / safeSize) + 1;
      offset = (long) (safePage - 1) * safeSize;
    }
    try {
      if (q.couloirOnFact()) {
        return loadFaitTopAgences(q, safeSize, (int) offset, worst, true, byVolume)
            .withPage(safePage, safeSize);
      }
      return loadGrainTopAgences(q, safeSize, (int) offset, worst, true, byVolume)
          .withPage(safePage, safeSize);
    } catch (DataAccessException ex) {
      log.error("Top agences pilotage indisponible", ex);
      return new AgenceClassement(0, safePage, safeSize, List.of());
    }
  }

  private static String orderByMontantVolume(
      String montantExpr, String volumeExpr, boolean worst, boolean byVolume) {
    if (byVolume) {
      return worst
          ? " ORDER BY " + volumeExpr + " ASC, " + montantExpr + " ASC "
          : " ORDER BY " + volumeExpr + " DESC, " + montantExpr + " DESC ";
    }
    return worst
        ? " ORDER BY " + montantExpr + " ASC, " + volumeExpr + " ASC "
        : " ORDER BY " + montantExpr + " DESC, " + volumeExpr + " DESC ";
  }

  /**
   * Classement agences découpé par mois ou semaine ISO (pour export comparatif).
   *
   * @param grain {@code month} ou {@code week}
   */
  public List<AgencePeriodiqueRow> loadAgencesPeriodiques(
      PilotageBundleQuery q, String grain, boolean worst, boolean byVolume) {
    String trunc = "week".equalsIgnoreCase(grain) ? "week" : "month";
    try {
      if (q.couloirOnFact()) {
        return loadFaitAgencesPeriodiques(q, trunc, worst, byVolume);
      }
      return loadGrainAgencesPeriodiques(q, trunc, worst, byVolume);
    } catch (DataAccessException ex) {
      log.error("Agences périodiques pilotage indisponibles", ex);
      return List.of();
    }
  }

  private List<AgencePeriodiqueRow> loadGrainAgencesPeriodiques(
      PilotageBundleQuery q, String trunc, boolean worst, boolean byVolume) {
    String montantSum = PilotageMoneySql.sum("g", "montant", q);
    String order =
        " ORDER BY periode DESC, "
            + orderByMontantVolume(
                    PilotageMoneySql.sumRaw("g", "montant", q), "sum(g.nb)", worst, byVolume)
                .replace(" ORDER BY ", "");
    Grain grain = resolveAgenceRankGrain(q);
    var scoped =
        PilotageSqlScope.build(jdbc, q, grain.table(), grain.alias(), true, grain.agent());
    String periodSelect = periodSelectSql("g.jour", trunc);
    String periodGroup = periodGroupSql("g.jour", trunc);
    String grouped =
        withAgenceGeo(
                PilotageSqlScope.restrictToSuccesIfNoStatut(q, "g", scoped.fromAndWhere()), "d")
            + """
             AND g.agence_id <> 0
             GROUP BY
            """
            + periodGroup
            + ", g.agence_id, d.code_agence, d.nom, d.categorie, d.pos_id, rg.libelle, zn.libelle";
    var sql =
        """
        SELECT
        """
            + periodSelect
            + """
               g.agence_id,
               coalesce(nullif(btrim(d.code_agence), ''), '') AS code_agence,
               coalesce(nullif(btrim(d.nom), ''), '') AS nom,
               coalesce(nullif(btrim(d.categorie), ''), '') AS categorie,
               coalesce(nullif(btrim(d.pos_id), ''), '') AS pos_id,
        """
            + AGENCE_GEO_SELECT
            + """
               coalesce(sum(g.nb), 0)::bigint AS nb,
               """
            + montantSum
            + " AS montant, "
            + commissionSelect(grain.table(), "g", q)
            + grouped
            + order;
    return jdbc.query(sql, this::mapAgencePeriodique, scoped.args().toArray());
  }

  private List<AgencePeriodiqueRow> loadFaitAgencesPeriodiques(
      PilotageBundleQuery q, String trunc, boolean worst, boolean byVolume) {
    String montantSum = PilotageMoneySql.sum("f", "montant", q);
    String order =
        " ORDER BY periode DESC, "
            + orderByMontantVolume(
                    PilotageMoneySql.sumRaw("f", "montant", q), "count(*)", worst, byVolume)
                .replace(" ORDER BY ", "");
    var scoped = PilotageSqlScope.buildFait(jdbc, q);
    String from = PilotageSqlScope.restrictToSuccesIfNoStatut(q, "s", scoped.fromAndWhere());
    if (scoped.agenceAlias() == null) {
      from =
          from.replaceFirst(
              " WHERE ",
              " INNER JOIN pilotage.dim_agence AS ag ON ag.agence_id = f.agence_id WHERE ");
    }
    from = withAgenceGeo(from, "ag");
    String periodSelect = periodSelectSql("d.jour", trunc);
    String periodGroup = periodGroupSql("d.jour", trunc);
    String grouped =
        from
            + """
             AND f.agence_id <> 0
             GROUP BY
            """
            + periodGroup
            + ", f.agence_id, ag.code_agence, ag.nom, ag.categorie, ag.pos_id, rg.libelle, zn.libelle";
    var sql =
        """
        SELECT
        """
            + periodSelect
            + """
               f.agence_id,
               coalesce(nullif(btrim(ag.code_agence), ''), '') AS code_agence,
               coalesce(nullif(btrim(ag.nom), ''), '') AS nom,
               coalesce(nullif(btrim(ag.categorie), ''), '') AS categorie,
               coalesce(nullif(btrim(ag.pos_id), ''), '') AS pos_id,
        """
            + AGENCE_GEO_SELECT
            + """
               count(*)::bigint AS nb,
               """
            + montantSum
            + " AS montant, "
            + commissionSelect("pilotage.fait_operation", "f", q)
            + grouped
            + order;
    return jdbc.query(sql, this::mapAgencePeriodique, scoped.args().toArray());
  }

  private static String periodSelectSql(String jourExpr, String trunc) {
    if ("week".equals(trunc)) {
      return """
          to_char(date_trunc('week', %s::date), 'IYYY') || '-W' || to_char(date_trunc('week', %s::date), 'IW') AS periode,
          date_trunc('week', %s::date)::date AS periode_debut,
          (date_trunc('week', %s::date) + interval '6 days')::date AS periode_fin,
          """
          .formatted(jourExpr, jourExpr, jourExpr, jourExpr);
    }
    return """
        to_char(date_trunc('month', %s::date), 'YYYY-MM') AS periode,
        date_trunc('month', %s::date)::date AS periode_debut,
        (date_trunc('month', %s::date) + interval '1 month - 1 day')::date AS periode_fin,
        """
        .formatted(jourExpr, jourExpr, jourExpr);
  }

  private static String periodGroupSql(String jourExpr, String trunc) {
    if ("week".equals(trunc)) {
      return """
          to_char(date_trunc('week', %s::date), 'IYYY') || '-W' || to_char(date_trunc('week', %s::date), 'IW'),
          date_trunc('week', %s::date)::date,
          (date_trunc('week', %s::date) + interval '6 days')::date
          """
          .formatted(jourExpr, jourExpr, jourExpr, jourExpr);
    }
    return """
        to_char(date_trunc('month', %s::date), 'YYYY-MM'),
        date_trunc('month', %s::date)::date,
        (date_trunc('month', %s::date) + interval '1 month - 1 day')::date
        """
        .formatted(jourExpr, jourExpr, jourExpr);
  }

  private AgencePeriodiqueRow mapAgencePeriodique(java.sql.ResultSet rs, int rowNum)
      throws java.sql.SQLException {
    java.sql.Date debut = rs.getDate("periode_debut");
    java.sql.Date fin = rs.getDate("periode_fin");
    return new AgencePeriodiqueRow(
        rs.getString("periode"),
        debut == null ? "" : debut.toLocalDate().toString(),
        fin == null ? "" : fin.toLocalDate().toString(),
        rs.getInt("agence_id"),
        rs.getString("code_agence"),
        rs.getString("nom"),
        rs.getString("categorie"),
        rs.getString("pos_id"),
        rs.getString("region"),
        rs.getString("zone"),
        rs.getLong("nb"),
        money(rs, "montant"),
        money(rs, "commission"),
        money(rs, "commission_fcn"),
        money(rs, "commission_agent"),
        money(rs, "commission_fcn_agent"));
  }

  /**
   * Export agence × produit découpé par mois (ou semaine ISO).
   * Tri : période DESC, total agence (montant/volume top|pire), puis ligne produit.
   */
  public List<AgenceProduitPeriodiqueRow> loadAgencesProduitsPeriodiques(
      PilotageBundleQuery q, String grain, boolean worst, boolean byVolume) {
    String trunc = "week".equalsIgnoreCase(grain) ? "week" : "month";
    try {
      if (q.couloirOnFact()) {
        return loadFaitAgencesProduitsPeriodiques(q, trunc, worst, byVolume);
      }
      return loadGrainAgencesProduitsPeriodiques(q, trunc, worst, byVolume);
    } catch (DataAccessException ex) {
      log.error("Agences×produits périodiques pilotage indisponibles", ex);
      return List.of();
    }
  }

  private List<AgenceProduitPeriodiqueRow> loadGrainAgencesProduitsPeriodiques(
      PilotageBundleQuery q, String trunc, boolean worst, boolean byVolume) {
    Grain grain = resolveAgenceRankGrain(q);
    var scoped =
        PilotageSqlScope.build(jdbc, q, grain.table(), grain.alias(), true, grain.agent());
    String periodSelect = periodSelectSql("g.jour", trunc);
    String periodGroup = periodGroupSql("g.jour", trunc);
    String montantSum = PilotageMoneySql.sum("g", "montant", q);
    String from =
        ensureProduitJoin(
            withAgenceGeo(
                PilotageSqlScope.restrictToSuccesIfNoStatut(q, "g", scoped.fromAndWhere()), "d"),
            "g");
    String order =
        " ORDER BY periode DESC, "
            + orderByMontantVolume(
                    PilotageMoneySql.sumRaw("g", "montant", q), "sum(g.nb)", worst, byVolume)
                .replace(" ORDER BY ", "");
    StringBuilder sql = new StringBuilder();
    sql.append("SELECT ").append(periodSelect);
    sql.append(
        """
        g.agence_id,
        coalesce(nullif(btrim(d.code_agence), ''), '') AS code_agence,
        coalesce(nullif(btrim(d.nom), ''), '') AS nom,
        coalesce(nullif(btrim(d.categorie), ''), '') AS categorie,
        coalesce(nullif(btrim(d.pos_id), ''), '') AS pos_id,
        """);
    sql.append(AGENCE_GEO_SELECT);
    sql.append(" g.produit_id, ");
    sql.append(produitLabelWithEcranSql("p"));
    sql.append(
        """
         AS produit,
        coalesce(sum(g.nb), 0)::bigint AS nb,
        """);
    sql.append(montantSum).append(" AS montant, ");
    sql.append(commissionSelect(grain.table(), "g", q));
    sql.append(from);
    sql.append(
        """
         AND g.agence_id <> 0
         AND g.produit_id <> 0
         GROUP BY
        """);
    sql.append(periodGroup);
    sql.append(
        """
        , g.agence_id, d.code_agence, d.nom, d.categorie, d.pos_id, rg.libelle, zn.libelle,
          g.produit_id, p.module, p.produit, p.ecran
        """);
    sql.append(order);
    return jdbc.query(sql.toString(), this::mapAgenceProduitPeriodique, scoped.args().toArray());
  }

  private List<AgenceProduitPeriodiqueRow> loadFaitAgencesProduitsPeriodiques(
      PilotageBundleQuery q, String trunc, boolean worst, boolean byVolume) {
    var scoped = PilotageSqlScope.buildFait(jdbc, q);
    String montantSum = PilotageMoneySql.sum("f", "montant", q);
    String from = PilotageSqlScope.restrictToSuccesIfNoStatut(q, "s", scoped.fromAndWhere());
    if (scoped.agenceAlias() == null) {
      from =
          from.replaceFirst(
              " WHERE ",
              " INNER JOIN pilotage.dim_agence AS ag ON ag.agence_id = f.agence_id WHERE ");
    }
    String ag = scoped.agenceAlias() != null ? scoped.agenceAlias() : "ag";
    from = ensureProduitJoin(withAgenceGeo(from, ag), "f");
    String periodSelect = periodSelectSql("d.jour", trunc);
    String periodGroup = periodGroupSql("d.jour", trunc);
    String order =
        " ORDER BY periode DESC, "
            + orderByMontantVolume(
                    PilotageMoneySql.sumRaw("f", "montant", q), "count(*)", worst, byVolume)
                .replace(" ORDER BY ", "");
    StringBuilder sql = new StringBuilder();
    sql.append("SELECT ").append(periodSelect);
    sql.append(" f.agence_id, ");
    sql.append("coalesce(nullif(btrim(").append(ag).append(".code_agence), ''), '') AS code_agence, ");
    sql.append("coalesce(nullif(btrim(").append(ag).append(".nom), ''), '') AS nom, ");
    sql.append("coalesce(nullif(btrim(").append(ag).append(".categorie), ''), '') AS categorie, ");
    sql.append("coalesce(nullif(btrim(").append(ag).append(".pos_id), ''), '') AS pos_id, ");
    sql.append(AGENCE_GEO_SELECT);
    sql.append(" f.produit_id, ");
    sql.append(produitLabelWithEcranSql("p"));
    sql.append(
        """
         AS produit,
        count(*)::bigint AS nb,
        """);
    sql.append(montantSum).append(" AS montant, ");
    sql.append(commissionSelect("pilotage.fait_operation", "f", q));
    sql.append(from);
    sql.append(
        """
         AND f.agence_id <> 0
         AND f.produit_id <> 0
         GROUP BY
        """);
    sql.append(periodGroup);
    sql.append(", f.agence_id, ")
        .append(ag)
        .append(".code_agence, ")
        .append(ag)
        .append(".nom, ")
        .append(ag)
        .append(".categorie, ")
        .append(ag)
        .append(".pos_id, rg.libelle, zn.libelle, f.produit_id, p.module, p.produit, p.ecran ");
    sql.append(order);
    return jdbc.query(sql.toString(), this::mapAgenceProduitPeriodique, scoped.args().toArray());
  }

  private AgenceProduitPeriodiqueRow mapAgenceProduitPeriodique(java.sql.ResultSet rs, int rowNum)
      throws java.sql.SQLException {
    java.sql.Date debut = rs.getDate("periode_debut");
    java.sql.Date fin = rs.getDate("periode_fin");
    return new AgenceProduitPeriodiqueRow(
        rs.getString("periode"),
        debut == null ? "" : debut.toLocalDate().toString(),
        fin == null ? "" : fin.toLocalDate().toString(),
        rs.getInt("agence_id"),
        rs.getString("code_agence"),
        rs.getString("nom"),
        rs.getString("categorie"),
        rs.getString("pos_id"),
        rs.getString("region"),
        rs.getString("zone"),
        rs.getInt("produit_id"),
        rs.getString("produit"),
        rs.getLong("nb"),
        money(rs, "montant"),
        money(rs, "commission"),
        money(rs, "commission_fcn"),
        money(rs, "commission_agent"),
        money(rs, "commission_fcn_agent"));
  }

  private static String ensureProduitJoin(String fromWhere, String factAlias) {
    if (fromWhere.contains("pilotage.dim_produit AS p")
        || fromWhere.contains("pilotage.dim_produit as p")) {
      return fromWhere;
    }
    String joinProduit =
        " INNER JOIN pilotage.dim_produit AS p ON p.produit_id = " + factAlias + ".produit_id";
    if (fromWhere.contains(" WHERE 1=1")) {
      return fromWhere.replace(" WHERE 1=1", joinProduit + " WHERE 1=1");
    }
    if (fromWhere.contains(" WHERE p.produit_id <> 0")) {
      return fromWhere.replace(" WHERE p.produit_id <> 0", joinProduit + " WHERE p.produit_id <> 0");
    }
    return fromWhere.replaceFirst(" WHERE ", joinProduit + " WHERE ");
  }

  /**
   * Libellé produit avec sens d’écran : {@code WESTERN UNION — Envoi} / {@code — Retrait}, etc.
   * Aligné sur l’export « Produits par mois ».
   */
  private static String produitLabelWithEcranSql(String pAlias) {
    String name =
        "coalesce(nullif(btrim("
            + pAlias
            + ".produit), ''), nullif(btrim("
            + pAlias
            + ".module), ''), 'Non renseigné')";
    String ecran = "nullif(btrim(" + pAlias + ".ecran), '')";
    return "CASE"
        + " WHEN "
        + ecran
        + " IS NULL THEN "
        + name
        + " WHEN lower("
        + ecran
        + ") IN ('envois', 'envoi') THEN "
        + name
        + " || ' — Envoi'"
        + " WHEN lower("
        + ecran
        + ") IN ('retraits', 'retrait') THEN "
        + name
        + " || ' — Retrait'"
        + " WHEN lower("
        + ecran
        + ") = 'transfertfond' THEN "
        + name
        + " || ' — Transfert de fonds'"
        + " WHEN lower("
        + ecran
        + ") = 'mobilemoney' THEN "
        + name
        + " || ' — Mobile Money'"
        + " ELSE "
        + name
        + " || ' — ' || "
        + ecran
        + " END";
  }

  private AgenceClassement loadGrainTopAgences(
      PilotageBundleQuery q,
      int limit,
      int offset,
      boolean worst,
      boolean withTotal,
      boolean byVolume) {
    String montantSum = PilotageMoneySql.sum("g", "montant", q);
    String order =
        orderByMontantVolume(PilotageMoneySql.sumRaw("g", "montant", q), "sum(g.nb)", worst, byVolume);
    Grain grain = resolveAgenceRankGrain(q);
    var scoped =
        PilotageSqlScope.build(jdbc, q, grain.table(), grain.alias(), true, grain.agent());
    String baseFrom =
        PilotageSqlScope.restrictToSuccesIfNoStatut(q, "g", scoped.fromAndWhere());
    String grouped =
        withAgenceGeo(baseFrom, "d")
            + """
             AND g.agence_id <> 0
             GROUP BY g.agence_id, d.code_agence, d.nom, d.categorie, d.pos_id, rg.libelle, zn.libelle
            """;
    long total = 0L;
    if (withTotal) {
      Long counted =
          jdbc.queryForObject(
              "SELECT count(*)::bigint FROM (SELECT g.agence_id " + grouped + ") t",
              Long.class,
              scoped.args().toArray());
      total = counted == null ? 0L : counted;
    }
    var sql =
        """
        SELECT g.agence_id,
               coalesce(nullif(btrim(d.code_agence), ''), '') AS code_agence,
               coalesce(nullif(btrim(d.nom), ''), '') AS nom,
               coalesce(nullif(btrim(d.categorie), ''), '') AS categorie,
               coalesce(nullif(btrim(d.pos_id), ''), '') AS pos_id,
        """
            + AGENCE_GEO_SELECT
            + """
               coalesce(sum(g.nb), 0)::bigint AS nb,
               """
            + montantSum
            + " AS montant, "
            + commissionSelect(grain.table(), "g", q)
            + grouped
            + order
            + """
             LIMIT ? OFFSET ?
            """;
    var args = new ArrayList<>(scoped.args());
    args.add(limit);
    args.add(offset);
    var rows = jdbc.query(sql, this::mapAgenceRank, args.toArray());
    return new AgenceClassement(total, 1, limit, rows);
  }

  private AgenceClassement loadFaitTopAgences(
      PilotageBundleQuery q,
      int limit,
      int offset,
      boolean worst,
      boolean withTotal,
      boolean byVolume) {
    String montantSum = PilotageMoneySql.sum("f", "montant", q);
    String order =
        orderByMontantVolume(PilotageMoneySql.sumRaw("f", "montant", q), "count(*)", worst, byVolume);
    var scoped = PilotageSqlScope.buildFait(jdbc, q);
    String from = PilotageSqlScope.restrictToSuccesIfNoStatut(q, "s", scoped.fromAndWhere());
    if (scoped.agenceAlias() == null) {
      from =
          from.replaceFirst(
              " WHERE ",
              " INNER JOIN pilotage.dim_agence AS ag ON ag.agence_id = f.agence_id WHERE ");
    }
    from = withAgenceGeo(from, "ag");
    String grouped =
        from
            + """
             AND f.agence_id <> 0
             GROUP BY f.agence_id, ag.code_agence, ag.nom, ag.categorie, ag.pos_id, rg.libelle, zn.libelle
            """;
    long total = 0L;
    if (withTotal) {
      Long counted =
          jdbc.queryForObject(
              "SELECT count(*)::bigint FROM (SELECT f.agence_id " + grouped + ") t",
              Long.class,
              scoped.args().toArray());
      total = counted == null ? 0L : counted;
    }
    var sql =
        """
        SELECT f.agence_id,
               coalesce(nullif(btrim(ag.code_agence), ''), '') AS code_agence,
               coalesce(nullif(btrim(ag.nom), ''), '') AS nom,
               coalesce(nullif(btrim(ag.categorie), ''), '') AS categorie,
               coalesce(nullif(btrim(ag.pos_id), ''), '') AS pos_id,
        """
            + AGENCE_GEO_SELECT
            + """
               count(*)::bigint AS nb,
               """
            + montantSum
            + " AS montant, "
            + commissionSelect("pilotage.fait_operation", "f", q)
            + grouped
            + order
            + """
             LIMIT ? OFFSET ?
            """;
    var args = new ArrayList<>(scoped.args());
    args.add(limit);
    args.add(offset);
    var rows = jdbc.query(sql, this::mapAgenceRank, args.toArray());
    return new AgenceClassement(total, 1, limit, rows);
  }

  /**
   * Classement zones réseau (et régions via join). Liste complète plafonnée — assez petite pour
   * pagination / agrégation côté front sans round-trips.
   */
  public List<ReseauZoneRankRow> loadReseauZoneRanks(PilotageBundleQuery q) {
    try {
      if (q.couloirOnFact()) {
        return loadFaitReseauZoneRanks(q);
      }
      return loadGrainReseauZoneRanks(q);
    } catch (DataAccessException ex) {
      log.error("Classement zones réseau pilotage indisponible", ex);
      return List.of();
    }
  }

  private List<ReseauZoneRankRow> loadGrainReseauZoneRanks(PilotageBundleQuery q) {
    Grain grain = resolveAgenceRankGrain(q);
    var scoped = PilotageSqlScope.build(jdbc, q, grain.table(), grain.alias(), true, grain.agent());
    String baseFrom =
        PilotageSqlScope.restrictToSuccesIfNoStatut(q, "g", scoped.fromAndWhere());
    String grouped =
        withAgenceGeo(baseFrom, "d")
            + """
             AND g.agence_id <> 0
             GROUP BY coalesce(zn.zone_id, 0), zn.libelle, rg.libelle
            """;
    String sql =
        """
        SELECT coalesce(zn.zone_id, 0) AS zone_id,
               coalesce(nullif(nullif(btrim(zn.libelle), ''), 'Non renseigné'), 'Non renseigné') AS zone,
               coalesce(nullif(nullif(btrim(rg.libelle), ''), 'Non renseigné'), 'Non renseigné') AS region,
               coalesce(sum(g.nb), 0)::bigint AS nb,
        """
            + PilotageMoneySql.sum("g", "montant", q)
            + " AS montant "
            + grouped
            + """
             ORDER BY montant DESC, nb DESC
             LIMIT 200
            """;
    return jdbc.query(sql, this::mapReseauZoneRank, scoped.args().toArray());
  }

  private List<ReseauZoneRankRow> loadFaitReseauZoneRanks(PilotageBundleQuery q) {
    var scoped = PilotageSqlScope.buildFait(jdbc, q);
    String from = scoped.fromAndWhere();
    if (scoped.agenceAlias() == null) {
      from =
          from.replaceFirst(
              " WHERE ",
              " INNER JOIN pilotage.dim_agence AS ag ON ag.agence_id = f.agence_id WHERE ");
    }
    String ag = scoped.agenceAlias() != null ? scoped.agenceAlias() : "ag";
    String grouped =
        withAgenceGeo(from, ag)
            + """
             AND f.agence_id <> 0
             GROUP BY coalesce(zn.zone_id, 0), zn.libelle, rg.libelle
            """;
    String sql =
        """
        SELECT coalesce(zn.zone_id, 0) AS zone_id,
               coalesce(nullif(nullif(btrim(zn.libelle), ''), 'Non renseigné'), 'Non renseigné') AS zone,
               coalesce(nullif(nullif(btrim(rg.libelle), ''), 'Non renseigné'), 'Non renseigné') AS region,
               count(*)::bigint AS nb,
        """
            + PilotageMoneySql.sum("f", "montant", q)
            + " AS montant "
            + grouped
            + """
             ORDER BY montant DESC, nb DESC
             LIMIT 200
            """;
    return jdbc.query(sql, this::mapReseauZoneRank, scoped.args().toArray());
  }

  private ReseauZoneRankRow mapReseauZoneRank(java.sql.ResultSet rs, int rowNum)
      throws java.sql.SQLException {
    return new ReseauZoneRankRow(
        rs.getInt("zone_id"),
        rs.getString("zone"),
        rs.getString("region"),
        rs.getLong("nb"),
        money(rs, "montant"));
  }

  /** Classement corridors (par volume = requêtes). */
  public CouloirClassement loadTopCorridorsPage(
      PilotageBundleQuery q, int page, int size, boolean worst) {
    int safeSize = Math.min(Math.max(size, 1), 50);
    int safePage = Math.max(page, 1);
    long offset = (long) (safePage - 1) * safeSize;
    if (offset > 200_000L) {
      safePage = (int) (200_000L / safeSize) + 1;
      offset = (long) (safePage - 1) * safeSize;
    }
    try {
      if (q.usesAgentGrain()
          || (q.typeOperationIds() != null && !q.typeOperationIds().isEmpty())) {
        return loadFaitTopCorridors(q, safeSize, (int) offset, worst, true)
            .withPage(safePage, safeSize);
      }
      return loadGrainTopCorridors(q, safeSize, (int) offset, worst, true)
          .withPage(safePage, safeSize);
    } catch (DataAccessException ex) {
      log.error("Top corridors pilotage indisponible", ex);
      return new CouloirClassement(0, safePage, safeSize, List.of());
    }
  }

  private CouloirClassement loadGrainTopCorridors(
      PilotageBundleQuery q, int limit, int offset, boolean worst, boolean withTotal) {
    String montantSum = PilotageMoneySql.sum("g", "montant", q);
    String order =
        orderByMontantVolume(PilotageMoneySql.sumRaw("g", "montant", q), "sum(g.nb)", worst, true);
    var scoped =
        PilotageSqlScope.build(jdbc, q, "pilotage.agg_couloir_jour", "g", q.usesAgenceGrain(), false);
    String base =
        withCorridorPaysJoins(
            PilotageSqlScope.restrictToSuccesIfNoStatut(q, "g", scoped.fromAndWhere()));
    String groupSql =
        base
            + """
             AND g.pays_origine_id <> 0
             AND g.pays_destination_id <> 0
             GROUP BY g.pays_origine_id, g.pays_destination_id, po.libelle, pd.libelle
            """;
    long total = 0L;
    if (withTotal) {
      Long counted =
          jdbc.queryForObject(
              "SELECT count(*)::bigint FROM (SELECT g.pays_origine_id "
                  + groupSql
                  + ") t",
              Long.class,
              scoped.args().toArray());
      total = counted == null ? 0L : counted;
    }
    var sql =
        """
        SELECT g.pays_origine_id::text || '|' || g.pays_destination_id::text AS code,
               coalesce(nullif(btrim(po.libelle), ''), 'Pays ' || g.pays_origine_id::text)
                 || ' → '
                 || coalesce(nullif(btrim(pd.libelle), ''), 'Pays ' || g.pays_destination_id::text) AS label,
               coalesce(sum(g.nb), 0)::bigint AS nb,
               """
            + montantSum
            + " AS montant "
            + groupSql
            + order
            + """
             LIMIT ? OFFSET ?
            """;
    var args = new ArrayList<>(scoped.args());
    args.add(limit);
    args.add(offset);
    var rows = jdbc.query(sql, this::mapCouloirRank, args.toArray());
    return new CouloirClassement(total, 1, limit, rows);
  }

  private CouloirClassement loadFaitTopCorridors(
      PilotageBundleQuery q, int limit, int offset, boolean worst, boolean withTotal) {
    String montantSum = PilotageMoneySql.sum("f", "montant", q);
    String order =
        orderByMontantVolume(PilotageMoneySql.sumRaw("f", "montant", q), "count(*)", worst, true);
    var scoped = PilotageSqlScope.buildFait(jdbc, q);
    String base =
        withCorridorPaysJoinsFait(
            PilotageSqlScope.restrictToSuccesIfNoStatut(q, "s", scoped.fromAndWhere()));
    String groupSql =
        base
            + """
             AND f.pays_origine_id <> 0
             AND f.pays_destination_id <> 0
             GROUP BY f.pays_origine_id, f.pays_destination_id, po.libelle, pd.libelle
            """;
    long total = 0L;
    if (withTotal) {
      Long counted =
          jdbc.queryForObject(
              "SELECT count(*)::bigint FROM (SELECT f.pays_origine_id "
                  + groupSql
                  + ") t",
              Long.class,
              scoped.args().toArray());
      total = counted == null ? 0L : counted;
    }
    var sql =
        """
        SELECT f.pays_origine_id::text || '|' || f.pays_destination_id::text AS code,
               coalesce(nullif(btrim(po.libelle), ''), 'Pays ' || f.pays_origine_id::text)
                 || ' → '
                 || coalesce(nullif(btrim(pd.libelle), ''), 'Pays ' || f.pays_destination_id::text) AS label,
               count(*)::bigint AS nb,
               """
            + montantSum
            + " AS montant "
            + groupSql
            + order
            + """
             LIMIT ? OFFSET ?
            """;
    var args = new ArrayList<>(scoped.args());
    args.add(limit);
    args.add(offset);
    var rows = jdbc.query(sql, this::mapCouloirRank, args.toArray());
    return new CouloirClassement(total, 1, limit, rows);
  }

  private static String withCorridorPaysJoins(String fromAndWhere) {
    String joins =
        " INNER JOIN pilotage.dim_pays AS po ON po.pays_id = g.pays_origine_id"
            + " INNER JOIN pilotage.dim_pays AS pd ON pd.pays_id = g.pays_destination_id";
    if (fromAndWhere.contains(" WHERE 1=1")) {
      return fromAndWhere.replace(" WHERE 1=1", joins + " WHERE 1=1");
    }
    if (fromAndWhere.contains(" WHERE p.produit_id <> 0")) {
      return fromAndWhere.replace(" WHERE p.produit_id <> 0", joins + " WHERE p.produit_id <> 0");
    }
    return fromAndWhere.replaceFirst(" WHERE ", joins + " WHERE ");
  }

  private static String withCorridorPaysJoinsFait(String fromAndWhere) {
    String joins =
        " INNER JOIN pilotage.dim_pays AS po ON po.pays_id = f.pays_origine_id"
            + " INNER JOIN pilotage.dim_pays AS pd ON pd.pays_id = f.pays_destination_id";
    if (fromAndWhere.contains(" WHERE p.produit_id <> 0")) {
      return fromAndWhere.replace(" WHERE p.produit_id <> 0", joins + " WHERE p.produit_id <> 0");
    }
    return fromAndWhere.replaceFirst(" WHERE ", joins + " WHERE ");
  }

  private CouloirRankRow mapCouloirRank(java.sql.ResultSet rs, int rowNum)
      throws java.sql.SQLException {
    return new CouloirRankRow(
        rs.getString("code"),
        rs.getString("label"),
        rs.getLong("nb"),
        rs.getBigDecimal("montant"));
  }

  private LigneExportRow mapLigne(java.sql.ResultSet rs, int rowNum) throws java.sql.SQLException {
    String expediteur = rs.getString("expediteur");
    String beneficiaire = rs.getString("beneficiaire");
    String nom = expediteur != null && !expediteur.isBlank() ? expediteur : beneficiaire;
    return new LigneExportRow(
        rs.getString("agence"),
        rs.getString("code_agence"),
        rs.getString("pos_id"),
        nom == null ? "" : nom,
        expediteur == null ? "" : expediteur,
        beneficiaire == null ? "" : beneficiaire,
        rs.getString("telephone"),
        rs.getString("telephone_expediteur"),
        rs.getString("numero"),
        rs.getString("jour"),
        rs.getBigDecimal("montant"),
        rs.getString("statut"));
  }

  private AgenceFicheRow mapAgenceFiche(java.sql.ResultSet rs, int rowNum) throws java.sql.SQLException {
    return new AgenceFicheRow(
        rs.getInt("agence_id"),
        rs.getString("code_agence"),
        rs.getString("nom"),
        rs.getString("nom_commercial"),
        rs.getString("categorie"),
        rs.getString("pos_id"),
        rs.getString("region"),
        rs.getString("zone"),
        rs.getString("ville"),
        rs.getString("commune"),
        rs.getString("province"),
        rs.getString("pays"),
        coord(rs, "latitude"),
        coord(rs, "longitude"));
  }

  private AgenceTransactionRow mapAgenceTransaction(java.sql.ResultSet rs, int rowNum)
      throws java.sql.SQLException {
    String heure = rs.getString("heure");
    String expediteur = rs.getString("expediteur");
    String beneficiaire = rs.getString("beneficiaire");
    String ecran = rs.getString("ecran");
    String typeOperation = rs.getString("type_operation");
    String operateur = rs.getString("operateur");
    return new AgenceTransactionRow(
        rs.getLong("operation_id"),
        rs.getString("jour"),
        heure == null ? "" : heure,
        rs.getString("produit"),
        ecran == null ? "" : ecran,
        typeOperation == null ? "" : typeOperation,
        operateur == null ? "" : operateur,
        expediteur == null ? "" : expediteur,
        beneficiaire == null ? "" : beneficiaire,
        rs.getString("statut"),
        nullToEmpty(rs.getString("commentaire")),
        rs.getBigDecimal("montant"));
  }

  private TransactionListRow mapTransactionListItem(java.sql.ResultSet rs, int rowNum)
      throws java.sql.SQLException {
    String heure = rs.getString("heure");
    return new TransactionListRow(
        rs.getLong("operation_id"),
        rs.getString("jour"),
        heure == null ? "" : heure,
        rs.getInt("agence_id"),
        nullToEmpty(rs.getString("code_agence")),
        nullToEmpty(rs.getString("agence_nom")),
        nullToEmpty(rs.getString("produit")),
        nullToEmpty(rs.getString("ecran")),
        nullToEmpty(rs.getString("type_operation")),
        nullToEmpty(rs.getString("operateur")),
        nullToEmpty(rs.getString("expediteur")),
        nullToEmpty(rs.getString("beneficiaire")),
        nullToEmpty(rs.getString("statut")),
        nullToEmpty(rs.getString("devise")),
        rs.getBigDecimal("montant"));
  }

  private TransactionDetailRow mapTransactionDetail(java.sql.ResultSet rs, int rowNum)
      throws java.sql.SQLException {
    boolean tauxChangeNull = rs.getObject("taux_change") == null;
    Boolean tauxChange = tauxChangeNull ? null : rs.getBoolean("taux_change");
    return new TransactionDetailRow(
        rs.getLong("operation_id"),
        nullToEmpty(rs.getString("jour")),
        nullToEmpty(rs.getString("heure")),
        nullToEmpty(rs.getString("date_operation")),
        nullToEmpty(rs.getString("reference")),
        nullToEmpty(rs.getString("source_id")),
        nullToEmpty(rs.getString("id_externe")),
        nullToEmpty(rs.getString("cle_metier")),
        rs.getInt("agence_id"),
        nullToEmpty(rs.getString("code_agence")),
        nullToEmpty(rs.getString("agence_nom")),
        nullToEmpty(rs.getString("pos_id")),
        nullToEmpty(rs.getString("fp_agent")),
        nullToEmpty(rs.getString("produit")),
        nullToEmpty(rs.getString("module")),
        nullToEmpty(rs.getString("ecran")),
        nullToEmpty(rs.getString("partenaire")),
        nullToEmpty(rs.getString("operateur")),
        nullToEmpty(rs.getString("expediteur")),
        nullToEmpty(rs.getString("beneficiaire")),
        nullToEmpty(rs.getString("telephone")),
        nullToEmpty(rs.getString("telephone_expediteur")),
        nullToEmpty(rs.getString("numero_abonnement")),
        nullToEmpty(rs.getString("numero_id")),
        nullToEmpty(rs.getString("commentaire")),
        nullToEmpty(rs.getString("statut")),
        nullToEmpty(rs.getString("devise")),
        nullToEmpty(rs.getString("devise_reception")),
        nullToEmpty(rs.getString("type_operation")),
        nullToEmpty(rs.getString("pays_origine")),
        nullToEmpty(rs.getString("pays_destination")),
        nullToEmpty(rs.getString("ville_origine")),
        rs.getBigDecimal("montant"),
        rs.getBigDecimal("montant_total"),
        rs.getBigDecimal("montant_caisse"),
        rs.getBigDecimal("montant_paye"),
        rs.getBigDecimal("frais"),
        rs.getBigDecimal("taxes"),
        rs.getBigDecimal("marge"),
        rs.getBigDecimal("commission"),
        rs.getBigDecimal("commission_fcn"),
        rs.getBigDecimal("commission_agent"),
        rs.getBigDecimal("commission_fcn_agent"),
        rs.getBigDecimal("taux"),
        rs.getBigDecimal("montant_reception"),
        tauxChange);
  }

  private static String nullToEmpty(String value) {
    return value == null ? "" : value;
  }

  private static Double coord(java.sql.ResultSet rs, String column) throws java.sql.SQLException {
    BigDecimal value = rs.getBigDecimal(column);
    if (value == null || value.signum() == 0) {
      return null;
    }
    double n = value.doubleValue();
    return Double.isFinite(n) ? n : null;
  }

  private AgenceRankRow mapAgenceRank(java.sql.ResultSet rs, int rowNum) throws java.sql.SQLException {
    return new AgenceRankRow(
        rs.getInt("agence_id"),
        rs.getString("code_agence"),
        rs.getString("nom"),
        rs.getString("categorie"),
        rs.getString("pos_id"),
        rs.getString("region"),
        rs.getString("zone"),
        rs.getLong("nb"),
        money(rs, "montant"),
        money(rs, "commission"),
        money(rs, "commission_fcn"),
        money(rs, "commission_agent"),
        money(rs, "commission_fcn_agent"));
  }

  private static TotalsRow mapTotals(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new TotalsRow(
        rs.getLong("nb"),
        rs.getLong("nb_montant"),
        money(rs, "montant"),
        rs.getLong("nb_succes"),
        money(rs, "commission"),
        money(rs, "commission_fcn"),
        money(rs, "commission_agent"),
        money(rs, "commission_fcn_agent"));
  }

  /**
   * Montant produits aligné sur les KPI : conversion CDF/FCN→USD si active, et Succès
   * seulement quand aucun filtre statut n’est posé.
   *
   * @param fait {@code true} = grain fait ({@code s.statut_uniforme}), sinon agrégat grain
   */
  private static String productMontantExpr(String alias, PilotageBundleQuery q, boolean fait) {
    boolean statutScoped = PilotageSqlScope.hasExplicitStatutFilter(q);
    if (!fait) {
      return statutScoped
          ? PilotageMoneySql.sum(alias, "montant", q)
          : PilotageMoneySql.sumSucces(alias, "montant", q);
    }
    if (statutScoped) {
      return PilotageMoneySql.sum(alias, "montant", q);
    }
    String unit =
        q.convertsToUsd()
            ? PilotageMoneySql.value(alias, "montant", q)
            : alias + ".montant";
    return "coalesce(sum(CASE WHEN s.statut_uniforme = 'Succès' THEN "
        + unit
        + " ELSE 0 END), 0)";
  }

  /**
   * Sommes commissions selon le grain : l’agrégat agent n’a que {@code commission_agent},
   * le couloir n’a pas {@code commission_fcn_agent}.
   */
  private static String commissionSelect(String table, String alias, PilotageBundleQuery q) {
    String t = table == null ? "" : table;
    if (t.contains("agg_agent_jour")) {
      return """
          0::numeric AS commission,
          0::numeric AS commission_fcn,
          %s AS commission_agent,
          0::numeric AS commission_fcn_agent
          """
          .formatted(PilotageMoneySql.sum(alias, "commission_agent", q));
    }
    if (t.contains("agg_couloir_jour")) {
      return """
          %s AS commission,
          %s AS commission_fcn,
          %s AS commission_agent,
          0::numeric AS commission_fcn_agent
          """
          .formatted(
              PilotageMoneySql.sum(alias, "commission", q),
              PilotageMoneySql.sum(alias, "commission_fcn", q),
              PilotageMoneySql.sum(alias, "commission_agent", q));
    }
    return """
        %s AS commission,
        %s AS commission_fcn,
        %s AS commission_agent,
        %s AS commission_fcn_agent
        """
        .formatted(
            PilotageMoneySql.sum(alias, "commission", q),
            PilotageMoneySql.sum(alias, "commission_fcn", q),
            PilotageMoneySql.sum(alias, "commission_agent", q),
            PilotageMoneySql.sum(alias, "commission_fcn_agent", q));
  }

  private static BigDecimal money(java.sql.ResultSet rs, String column) throws java.sql.SQLException {
    BigDecimal value = rs.getBigDecimal(column);
    return value == null ? BigDecimal.ZERO : value;
  }

  private static String withAgenceGeo(String from, String agenceAlias) {
    String joins =
        " LEFT JOIN pilotage.dim_region AS rg ON rg.region_id = "
            + agenceAlias
            + ".region_id"
            + " LEFT JOIN pilotage.dim_zone AS zn ON zn.zone_id = "
            + agenceAlias
            + ".zone_id";
    if (from.contains(" WHERE 1=1")) {
      return from.replace(" WHERE 1=1", joins + " WHERE 1=1");
    }
    if (from.contains(" WHERE p.produit_id <> 0")) {
      return from.replace(" WHERE p.produit_id <> 0", joins + " WHERE p.produit_id <> 0");
    }
    return from.replaceFirst(" WHERE ", joins + " WHERE ");
  }

  private static Grain resolveAgenceRankGrain(PilotageBundleQuery q) {
    if (q.couloirOnAggregate()) {
      return new Grain("pilotage.agg_couloir_jour", "g", true, false, false);
    }
    if (q.usesAgentGrain()) {
      return new Grain("pilotage.agg_agent_jour", "g", true, true, false);
    }
    return new Grain("pilotage.agg_operation_agence_jour", "g", true, false, true);
  }

  private static Grain resolveGrain(PilotageBundleQuery q) {
    if (q.couloirOnAggregate()) {
      return new Grain("pilotage.agg_couloir_jour", "g", q.usesAgenceGrain(), false, false);
    }
    if (q.usesAgentGrain()) {
      return new Grain("pilotage.agg_agent_jour", "g", true, true, false);
    }
    if (q.usesAgenceGrain()) {
      return new Grain("pilotage.agg_operation_agence_jour", "g", true, false, true);
    }
    return new Grain("pilotage.agg_operation_jour", "g", false, false, true);
  }

  /**
   * Commission WU des agences SAG WU uniquement ({@code dim_agence.categorie} contient « SAG » et
   * « WU »). 0 s’il n’y en a pas dans le périmètre.
   */
  public BigDecimal loadSagWuCommission(PilotageBundleQuery q) {
    try {
      if (q.couloirOnFact() || q.usesAgentGrain()) {
        return loadFaitSagWuCommission(q);
      }
      Grain grain = resolveAgenceRankGrain(q);
      if (grain.agent() || !tableHasCommission(grain.table())) {
        return BigDecimal.ZERO;
      }
      var scoped =
          PilotageSqlScope.build(jdbc, q, grain.table(), grain.alias(), true, grain.agent());
      String commissionExpr =
          q.convertsToUsd()
              ? PilotageMoneySql.value(grain.alias(), "commission", q)
              : grain.alias() + ".commission";
      var sql =
          "SELECT coalesce(sum("
              + commissionExpr
              + ") FILTER (WHERE "
              + sagWuPredicate("d")
              + "), 0) AS commission"
              + scoped.fromAndWhere();
      BigDecimal value =
          jdbc.query(
              sql,
              rs -> rs.next() ? rs.getBigDecimal("commission") : BigDecimal.ZERO,
              scoped.args().toArray());
      return value == null ? BigDecimal.ZERO : value;
    } catch (DataAccessException ex) {
      log.error("Commission SAG WU indisponible", ex);
      return BigDecimal.ZERO;
    }
  }

  private BigDecimal loadFaitSagWuCommission(PilotageBundleQuery q) {
    var scoped = PilotageSqlScope.buildFait(jdbc, q);
    String from = scoped.fromAndWhere();
    String agenceAlias = scoped.agenceAlias();
    if (agenceAlias == null) {
      from =
          from.replaceFirst(
              " WHERE ",
              " INNER JOIN pilotage.dim_agence AS ag ON ag.agence_id = f.agence_id WHERE ");
      agenceAlias = "ag";
    }
    String commissionExpr =
        q.convertsToUsd() ? PilotageMoneySql.value("f", "commission", q) : "f.commission";
    var sql =
        "SELECT coalesce(sum("
            + commissionExpr
            + ") FILTER (WHERE "
            + sagWuPredicate(agenceAlias)
            + "), 0) AS commission"
            + from;
    BigDecimal value =
        jdbc.query(
            sql,
            rs -> rs.next() ? rs.getBigDecimal("commission") : BigDecimal.ZERO,
            scoped.args().toArray());
    return value == null ? BigDecimal.ZERO : value;
  }

  /** Catégorie commerciale « SAG WU » (ex. {@code SAG WU}). */
  static String sagWuPredicate(String agenceAlias) {
    return "upper(btrim(" + agenceAlias + ".categorie)) LIKE '%SAG%WU%'";
  }

  private static boolean tableHasCommission(String table) {
    String t = table == null ? "" : table;
    return !t.contains("agg_agent_jour");
  }

  /** Totaux agent : pas de nb_montant — on retombe sur nb pour le ticket. */
  public record TotalsRow(
      long nb,
      long nbMontant,
      BigDecimal montant,
      long nbSucces,
      BigDecimal commission,
      BigDecimal commissionFcn,
      BigDecimal commissionAgent,
      BigDecimal commissionFcnAgent) {
    TotalsRow withCommission(BigDecimal next) {
      return new TotalsRow(
          nb,
          nbMontant,
          montant,
          nbSucces,
          next == null ? BigDecimal.ZERO : next,
          commissionFcn,
          commissionAgent,
          commissionFcnAgent);
    }
  }

  public record TimeseriesRow(String jour, long nb, BigDecimal montant) {}

  public record ProductTimeseriesRow(
      String jour,
      int produitId,
      String module,
      String produit,
      String ecran,
      String partenaire,
      long nb,
      BigDecimal montant) {}

  public record ProductRow(
      int produitId,
      String module,
      String produit,
      String ecran,
      String partenaire,
      long nb,
      BigDecimal montant) {}

  public record ProductMonthlyRow(
      String mois,
      int produitId,
      String module,
      String produit,
      String ecran,
      String partenaire,
      long nb,
      BigDecimal montant) {}

  public record MonthCompareRow(long nb, BigDecimal montant) {}

  private static final String AGENCE_GEO_SELECT =
      """
         coalesce(nullif(nullif(btrim(rg.libelle), ''), 'Non renseigné'), '') AS region,
         coalesce(nullif(nullif(btrim(zn.libelle), ''), 'Non renseigné'), '') AS zone,
      """;

  public record AgenceFicheRow(
      int agenceId,
      String codeAgence,
      String nom,
      String nomCommercial,
      String categorie,
      String posId,
      String region,
      String zone,
      String ville,
      String commune,
      String province,
      String pays,
      Double latitude,
      Double longitude) {}

  public record AgenceTransactionRow(
      long operationId,
      String jour,
      String heure,
      String produit,
      String ecran,
      String typeOperation,
      String operateur,
      String expediteur,
      String beneficiaire,
      String statut,
      String commentaire,
      BigDecimal montant) {}

  public record AgenceTransactions(
      long total,
      int page,
      int size,
      BigDecimal moyenne,
      BigDecimal montantTotal,
      BigDecimal montantWalletEntree,
      BigDecimal montantWalletSortie,
      List<AgenceTransactionRow> rows) {}

  public record TransactionListRow(
      long operationId,
      String jour,
      String heure,
      int agenceId,
      String codeAgence,
      String agenceNom,
      String produit,
      String ecran,
      String typeOperation,
      String operateur,
      String expediteur,
      String beneficiaire,
      String statut,
      String devise,
      BigDecimal montant) {}

  public record TransactionsPage(
      long total,
      int page,
      int size,
      BigDecimal moyenne,
      BigDecimal montantTotal,
      List<TransactionListRow> rows) {}

  public record TransactionDetailRow(
      long operationId,
      String jour,
      String heure,
      String dateOperation,
      String reference,
      String sourceId,
      String idExterne,
      String cleMetier,
      int agenceId,
      String codeAgence,
      String agenceNom,
      String posId,
      String fpAgent,
      String produit,
      String module,
      String ecran,
      String partenaire,
      String operateur,
      String expediteur,
      String beneficiaire,
      String telephone,
      String telephoneExpediteur,
      String numeroAbonnement,
      String numeroId,
      String commentaire,
      String statut,
      String devise,
      String deviseReception,
      String typeOperation,
      String paysOrigine,
      String paysDestination,
      String villeOrigine,
      BigDecimal montant,
      BigDecimal montantTotal,
      BigDecimal montantCaisse,
      BigDecimal montantPaye,
      BigDecimal frais,
      BigDecimal taxes,
      BigDecimal marge,
      BigDecimal commission,
      BigDecimal commissionFcn,
      BigDecimal commissionAgent,
      BigDecimal commissionFcnAgent,
      BigDecimal taux,
      BigDecimal montantReception,
      Boolean tauxChange) {}

  private record TxPageStats(long total, BigDecimal moyenne, BigDecimal montantTotal) {}

  private record AgenceTxStats(
      long total,
      BigDecimal moyenne,
      BigDecimal montantTotal,
      BigDecimal montantWalletEntree,
      BigDecimal montantWalletSortie) {}

  public record AgenceRankRow(
      int agenceId,
      String codeAgence,
      String nom,
      String categorie,
      String posId,
      String region,
      String zone,
      long nb,
      BigDecimal montant,
      BigDecimal commission,
      BigDecimal commissionFcn,
      BigDecimal commissionAgent,
      BigDecimal commissionFcnAgent) {}

  public record AgencePeriodiqueRow(
      String periode,
      String periodeDebut,
      String periodeFin,
      int agenceId,
      String codeAgence,
      String nom,
      String categorie,
      String posId,
      String region,
      String zone,
      long nb,
      BigDecimal montant,
      BigDecimal commission,
      BigDecimal commissionFcn,
      BigDecimal commissionAgent,
      BigDecimal commissionFcnAgent) {}

  public record AgenceProduitPeriodiqueRow(
      String periode,
      String periodeDebut,
      String periodeFin,
      int agenceId,
      String codeAgence,
      String nom,
      String categorie,
      String posId,
      String region,
      String zone,
      int produitId,
      String produit,
      long nb,
      BigDecimal montant,
      BigDecimal commission,
      BigDecimal commissionFcn,
      BigDecimal commissionAgent,
      BigDecimal commissionFcnAgent) {}

  public record LiveMapTransactionRow(
      long operationId,
      String dateOperation,
      double tsEpoch,
      int agenceId,
      String codeAgence,
      String agenceNom,
      String posId,
      Double latitude,
      Double longitude,
      String produit,
      String ecran,
      String typeOperation,
      String expediteur,
      String beneficiaire,
      BigDecimal montant,
      String statut,
      String reference) {}

  public record ZoneActiviteRow(String code, String ville, long nb, BigDecimal montant) {}

  public record AgenceGeoRow(
      int agenceId,
      String codeAgence,
      String nom,
      double latitude,
      double longitude,
      long nb,
      BigDecimal montant,
      String categorie) {}

  public record CouloirRankRow(String code, String label, long nb, BigDecimal montant) {}

  public record CouloirClassement(long total, int page, int size, List<CouloirRankRow> rows) {
    CouloirClassement withPage(int page, int size) {
      return new CouloirClassement(total, page, size, rows);
    }
  }

  /** Agrégat réseau commercial : une ligne par zone (région jointe), plafond bas. */
  public record ReseauZoneRankRow(
      int zoneId, String zone, String region, long nb, BigDecimal montant) {}

  public record AgenceClassement(long total, int page, int size, List<AgenceRankRow> rows) {
    AgenceClassement withPage(int page, int size) {
      return new AgenceClassement(total, page, size, rows);
    }
  }

  public record LigneExportRow(
      String agence,
      String codeAgence,
      String posId,
      String nom,
      String expediteur,
      String beneficiaire,
      String telephone,
      String telephoneExpediteur,
      String numero,
      String jour,
      BigDecimal montant,
      String statut) {}

  public record LignesExport(List<LigneExportRow> rows, boolean truncated, int limit) {}

  private record Grain(String table, String alias, boolean joinAgence, boolean agent, boolean hasNbMontant) {}
}
