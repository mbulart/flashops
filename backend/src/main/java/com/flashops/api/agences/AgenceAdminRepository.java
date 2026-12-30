package com.flashops.api.agences;

import com.flashops.api.web.dto.AgenceAdminDtos.AgenceAdminInput;
import com.flashops.api.web.dto.AgenceAdminDtos.AgenceAdminPage;
import com.flashops.api.web.dto.AgenceAdminDtos.AgenceAdminRow;
import com.flashops.api.web.dto.PublicAgencesDtos;
import java.math.BigDecimal;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class AgenceAdminRepository {

  private static final Logger log = LoggerFactory.getLogger(AgenceAdminRepository.class);

  /** Aligné sur le badge UI : 1ʳᵉ tx ≤ 30j → Nouveau ; dernière tx > 90j / absente → Inactif ; sinon Actif. */
  private static final String STATUT_ACTIVITE_EXPR =
      """
      CASE
        WHEN last_tx.premiere_tx IS NULL THEN 'Inactif'
        WHEN last_tx.premiere_tx >= (CURRENT_DATE - 30) THEN 'Nouveau'
        WHEN last_tx.derniere_tx IS NULL
          OR last_tx.derniere_tx < (CURRENT_DATE - 90) THEN 'Inactif'
        ELSE 'Actif'
      END
      """;

  /**
   * Première / dernière transaction de l'agence, tous produits de l'agrégat journalier. Taptap Send
   * (FLASHPAYMENT, partenaire TAPTAPSEND) y est déjà inclus : il avance la date comme les autres.
   */
  private static final String ACTIVITY_JOIN =
      """
      LEFT JOIN (
        SELECT agence_id,
               MIN(jour)::date AS premiere_tx,
               MAX(jour)::date AS derniere_tx
        FROM pilotage.agg_operation_agence_jour
        GROUP BY agence_id
      ) last_tx ON last_tx.agence_id = d.agence_id
      """;

  private static final String SELECT_LIST =
      """
      SELECT d.agence_id,
             coalesce(nullif(btrim(d.code_agence), ''), '') AS code_agence,
             coalesce(nullif(btrim(d.nom), ''), '') AS nom,
             coalesce(nullif(btrim(d.nom_commercial), ''), '') AS nom_commercial,
             coalesce(nullif(btrim(d.categorie), ''), '') AS categorie,
             coalesce(nullif(btrim(d.pos_id), ''), '') AS pos_id,
             coalesce(nullif(btrim(d.fp_agent), ''), '') AS fp_agent,
             coalesce(nullif(btrim(d.ville), ''), '') AS ville,
             coalesce(nullif(btrim(d.commune), ''), '') AS commune,
             coalesce(nullif(btrim(d.province), ''), '') AS province,
             coalesce(nullif(btrim(d.pays), ''), '') AS pays,
             coalesce(nullif(btrim(d.adresse), ''), '') AS adresse,
             d.latitude,
             d.longitude,
             d.region_id,
             d.zone_id,
             coalesce(nullif(nullif(btrim(rg.libelle), ''), 'Non renseigné'), '') AS region,
             coalesce(nullif(nullif(btrim(zn.libelle), ''), 'Non renseigné'), '') AS zone,
             coalesce(
               nullif(btrim(rz_direct.nom), ''),
               nullif(btrim(rz.nom), ''),
               nullif(btrim(d.responsable_zone_nom), ''),
               ''
             ) AS responsable_zone,
             d.responsable_zone_id,
             d.parent_agence_id,
             coalesce(nullif(btrim(mere.code_agence), ''), '') AS mere_code,
             coalesce(nullif(btrim(mere.nom), ''), '') AS mere_nom,
             CASE
               WHEN d.groupe_sag_id IS NULL OR d.groupe_sag_id = 0 THEN NULL
               ELSE d.groupe_sag_id
             END AS groupe_sag_id,
             coalesce(
               nullif(nullif(btrim(gs.libelle), ''), 'Non renseigné'),
               nullif(nullif(btrim(gs.code), ''), 'Non renseigné'),
               ''
             ) AS groupe_sag,
             to_char(last_tx.premiere_tx, 'YYYY-MM-DD') AS premiere_transaction,
             to_char(last_tx.derniere_tx, 'YYYY-MM-DD') AS derniere_transaction,
             """
          + """
             CASE
               WHEN coalesce(d.contrat_statut, 'actif') = 'resilie' THEN 'Résilié'
               ELSE (
             """
          + STATUT_ACTIVITE_EXPR
          + """
               )
             END
             AS statut_activite,
             CASE
               WHEN last_tx.derniere_tx IS NULL THEN NULL
               ELSE (CURRENT_DATE - last_tx.derniere_tx::date)
             END AS jours_inactivite
      FROM pilotage.dim_agence AS d
      LEFT JOIN pilotage.dim_region AS rg ON rg.region_id = d.region_id
      LEFT JOIN pilotage.dim_zone AS zn ON zn.zone_id = d.zone_id
      LEFT JOIN public.zones AS az ON lower(btrim(az.libelle)) = lower(btrim(zn.libelle))
      LEFT JOIN public.responsables_zone AS rz ON rz.id = az.responsable_zone_id
      LEFT JOIN public.responsables_zone AS rz_direct ON rz_direct.id = d.responsable_zone_id
      LEFT JOIN pilotage.dim_agence AS mere ON mere.agence_id = d.parent_agence_id
      LEFT JOIN pilotage.dim_groupe_sag AS gs
        ON gs.groupe_sag_id = d.groupe_sag_id
       AND d.groupe_sag_id IS NOT NULL
       AND d.groupe_sag_id <> 0
      """
          + ACTIVITY_JOIN;

  private final JdbcTemplate jdbc;

  public AgenceAdminRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public AgenceAdminPage list(AgenceAdminQuery q) {
    int size = Math.min(Math.max(q.size(), 1), 200);
    int page = Math.max(q.page(), 1);
    long offset = (long) (page - 1) * size;

    var where = new StringBuilder(" WHERE d.agence_id <> 0 ");
    var args = new ArrayList<Object>();
    appendFilters(where, args, q);

    Long total =
        jdbc.queryForObject(
            "SELECT COUNT(*) FROM pilotage.dim_agence AS d " + ACTIVITY_JOIN + where,
            Long.class,
            args.toArray());

    var pageArgs = new ArrayList<>(args);
    pageArgs.add(size);
    pageArgs.add(offset);
    List<AgenceAdminRow> items =
        jdbc.query(
            SELECT_LIST
                + where
                + " ORDER BY last_tx.derniere_tx DESC NULLS LAST, d.nom NULLS LAST, d.agence_id "
                + " LIMIT ? OFFSET ? ",
            this::mapRow,
            pageArgs.toArray());
    return new AgenceAdminPage(total == null ? 0L : total, page, size, items);
  }

  public Optional<AgenceAdminRow> findById(int agenceId) {
    var sql = SELECT_LIST + " WHERE d.agence_id = ? AND d.agence_id <> 0 ";
    try {
      return Optional.ofNullable(jdbc.queryForObject(sql, this::mapRow, agenceId));
    } catch (EmptyResultDataAccessException ex) {
      return Optional.empty();
    }
  }

  /** Export : tous les résultats filtrés, sans plafond de pagination. */
  public List<AgenceAdminRow> listForExport(AgenceAdminQuery q) {
    var where = new StringBuilder(" WHERE d.agence_id <> 0 ");
    var args = new ArrayList<Object>();
    appendFilters(where, args, q);
    return jdbc.query(
        SELECT_LIST
            + where
            + " ORDER BY last_tx.derniere_tx DESC NULLS LAST, d.nom NULLS LAST, d.agence_id ",
        this::mapRow,
        args.toArray());
  }

  public int create(AgenceAdminInput body) {
    Integer rzId = positiveOrNull(body.responsableZoneId());
    Integer id =
        jdbc.queryForObject(
            """
            INSERT INTO pilotage.dim_agence (
              code_agence, nom, nom_commercial, categorie, pos_id, fp_agent,
              ville, commune, province, pays, adresse,
              latitude, longitude, region_id, zone_id, parent_agence_id,
              groupe_sag_id, responsable_zone_id, responsable_zone_nom
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            RETURNING agence_id
            """,
            Integer.class,
            blankToNull(body.codeAgence()),
            blankToNull(body.nom()),
            blankToNull(body.nomCommercial()),
            blankToNull(body.categorie()),
            blankToNull(body.posId()),
            blankToNull(body.fpAgent()),
            blankToNull(body.ville()),
            blankToNull(body.commune()),
            blankToNull(body.province()),
            blankToNull(body.pays()),
            blankToNull(body.adresse()),
            body.latitude(),
            body.longitude(),
            body.regionId(),
            body.zoneId(),
            body.parentAgenceId(),
            positiveOrNull(body.groupeSagId()),
            rzId,
            resolveResponsableZoneNom(rzId));
    return id == null ? 0 : id;
  }

  public boolean update(int agenceId, AgenceAdminInput body) {
    Integer rzId = positiveOrNull(body.responsableZoneId());
    int n =
        jdbc.update(
            """
            UPDATE pilotage.dim_agence SET
              code_agence = ?,
              nom = ?,
              nom_commercial = ?,
              categorie = ?,
              pos_id = ?,
              fp_agent = ?,
              ville = ?,
              commune = ?,
              province = ?,
              pays = ?,
              adresse = ?,
              latitude = ?,
              longitude = ?,
              region_id = ?,
              zone_id = ?,
              parent_agence_id = ?,
              groupe_sag_id = ?,
              responsable_zone_id = ?,
              responsable_zone_nom = ?
            WHERE agence_id = ? AND agence_id <> 0
            """,
            blankToNull(body.codeAgence()),
            blankToNull(body.nom()),
            blankToNull(body.nomCommercial()),
            blankToNull(body.categorie()),
            blankToNull(body.posId()),
            blankToNull(body.fpAgent()),
            blankToNull(body.ville()),
            blankToNull(body.commune()),
            blankToNull(body.province()),
            blankToNull(body.pays()),
            blankToNull(body.adresse()),
            body.latitude(),
            body.longitude(),
            body.regionId(),
            body.zoneId(),
            body.parentAgenceId(),
            positiveOrNull(body.groupeSagId()),
            rzId,
            resolveResponsableZoneNom(rzId),
            agenceId);
    return n > 0;
  }

  public boolean groupeSagExists(int groupeSagId) {
    if (groupeSagId <= 0) return false;
    Integer n =
        jdbc.query(
                "SELECT 1 FROM pilotage.dim_groupe_sag WHERE groupe_sag_id = ? AND groupe_sag_id <> 0 LIMIT 1",
                (rs, i) -> 1,
                groupeSagId)
            .stream()
            .findFirst()
            .orElse(null);
    return n != null;
  }

  public List<com.flashops.api.web.dto.AgenceAdminDtos.GroupeSagOption> listGroupesSag() {
    return jdbc.query(
        """
        SELECT groupe_sag_id,
               coalesce(nullif(btrim(code), ''), '') AS code,
               coalesce(
                 nullif(nullif(btrim(libelle), ''), 'Non renseigné'),
                 nullif(btrim(code), ''),
                 ''
               ) AS libelle
        FROM pilotage.dim_groupe_sag
        WHERE groupe_sag_id <> 0
          AND coalesce(nullif(nullif(btrim(libelle), ''), 'Non renseigné'), nullif(btrim(code), ''), '') <> ''
        ORDER BY libelle NULLS LAST, code NULLS LAST, groupe_sag_id
        """,
        (rs, i) ->
            new com.flashops.api.web.dto.AgenceAdminDtos.GroupeSagOption(
                rs.getInt("groupe_sag_id"), rs.getString("code"), rs.getString("libelle")));
  }

  public boolean responsableZoneExists(int responsableZoneId) {
    Integer n =
        jdbc.queryForObject(
            """
            SELECT 1
            FROM public.responsables_zone
            WHERE id = ?
            LIMIT 1
            """,
            Integer.class,
            responsableZoneId);
    return n != null;
  }

  private String resolveResponsableZoneNom(Integer responsableZoneId) {
    if (responsableZoneId == null) return null;
    try {
      return jdbc.queryForObject(
          """
          SELECT nullif(btrim(nom), '')
          FROM public.responsables_zone
          WHERE id = ?
          """,
          String.class,
          responsableZoneId);
    } catch (EmptyResultDataAccessException ex) {
      return null;
    }
  }

  public List<String> listCategories() {
    return jdbc.query(
        """
        SELECT DISTINCT btrim(categorie) AS categorie
        FROM pilotage.dim_agence
        WHERE agence_id <> 0 AND nullif(btrim(categorie), '') IS NOT NULL
        ORDER BY 1
        """,
        (rs, i) -> rs.getString(1));
  }

  public List<com.flashops.api.web.dto.AgenceAdminDtos.ProduitOption> listProduits() {
    return jdbc.query(
        """
        SELECT produit_id,
               coalesce(nullif(btrim(module), ''), '') AS module,
               coalesce(nullif(btrim(produit), ''), '') AS produit,
               coalesce(nullif(btrim(ecran), ''), '') AS ecran,
               coalesce(nullif(btrim(partenaire), ''), '') AS partenaire
        FROM pilotage.dim_produit
        WHERE produit_id <> 0
          AND NOT (
            upper(btrim(coalesce(module, ''))) = 'TELCO'
            AND btrim(coalesce(produit, '')) IN ('0902828912', '0997822855')
          )
        ORDER BY module, produit, ecran, produit_id
        """,
        (rs, i) ->
            new com.flashops.api.web.dto.AgenceAdminDtos.ProduitOption(
                rs.getInt("produit_id"),
                rs.getString("module"),
                rs.getString("produit"),
                rs.getString("ecran"),
                rs.getString("partenaire")));
  }

  private void appendFilters(StringBuilder where, List<Object> args, AgenceAdminQuery q) {
    if (notBlank(q.q())) {
      String like = "%" + q.q().trim() + "%";
      where.append(
          """
           AND (
             d.nom ILIKE ?
             OR coalesce(d.nom_commercial, '') ILIKE ?
             OR d.code_agence ILIKE ?
             OR coalesce(d.pos_id, '') ILIKE ?
             OR coalesce(d.fp_agent, '') ILIKE ?
             OR coalesce(d.ville, '') ILIKE ?
             OR coalesce(d.commune, '') ILIKE ?
             OR CAST(d.agence_id AS text) ILIKE ?
           )
          """);
      args.add(like);
      args.add(like);
      args.add(like);
      args.add(like);
      args.add(like);
      args.add(like);
      args.add(like);
      args.add(like);
    }
    if (notBlank(q.identifiant())) {
      String id = q.identifiant().trim();
      where.append(
          """
           AND (
             CAST(d.agence_id AS text) = ?
             OR lower(btrim(d.code_agence)) = lower(?)
             OR lower(btrim(coalesce(d.pos_id, ''))) = lower(?)
             OR lower(btrim(coalesce(d.fp_agent, ''))) = lower(?)
           )
          """);
      args.add(id);
      args.add(id);
      args.add(id);
      args.add(id);
    }
    if (q.regionIds() != null && !q.regionIds().isEmpty()) {
      List<Integer> regionIds =
          q.regionIds().stream().filter(id -> id != null && id > 0).distinct().toList();
      if (!regionIds.isEmpty()) {
        where.append(" AND d.region_id = ANY(?) ");
        args.add(regionIds.toArray(new Integer[0]));
      }
    }
    if (q.zoneId() != null && q.zoneId() > 0) {
      where.append(" AND d.zone_id = ? ");
      args.add(q.zoneId());
    }
    if (notBlank(q.ville())) {
      where.append(" AND d.ville ILIKE ? ");
      args.add(q.ville().trim());
    }
    if (notBlank(q.commune())) {
      where.append(" AND d.commune ILIKE ? ");
      args.add(q.commune().trim());
    }
    if (notBlank(q.province())) {
      where.append(" AND d.province ILIKE ? ");
      args.add(q.province().trim());
    }
    if (notBlank(q.pays())) {
      where.append(" AND d.pays ILIKE ? ");
      args.add(q.pays().trim());
    }
    if (q.categories() != null && !q.categories().isEmpty()) {
      List<String> cats =
          q.categories().stream()
              .filter(AgenceAdminRepository::notBlank)
              .map(s -> s.trim().toLowerCase())
              .distinct()
              .toList();
      if (!cats.isEmpty()) {
        where.append(" AND lower(btrim(d.categorie)) = ANY(?) ");
        args.add(cats.toArray(new String[0]));
      }
    }
    if (q.parentAgenceId() != null && q.parentAgenceId() > 0) {
      where.append(" AND d.parent_agence_id = ? ");
      args.add(q.parentAgenceId());
    }
    if (q.restrictAgenceIds() != null && !q.restrictAgenceIds().isEmpty()) {
      where.append(" AND d.agence_id = ANY(?) ");
      args.add(q.restrictAgenceIds().toArray(new Integer[0]));
    }
    if (Boolean.TRUE.equals(q.sansCoords())) {
      where.append(
          " AND (d.latitude IS NULL OR d.longitude IS NULL OR (d.latitude = 0 AND d.longitude = 0)) ");
    }
    appendProduitFilter(where, args, q);
    if (q.activityDays() != null && q.activityDays() > 0) {
      where.append(" AND last_tx.derniere_tx >= (CURRENT_DATE - ?::int) ");
      args.add(q.activityDays());
    }
    if (q.inactiveSinceDays() != null && q.inactiveSinceDays() > 0) {
      // Année en cours, inactivité d'au moins N jours, sans dépasser N+10 jours.
      where.append(
          """
           AND last_tx.premiere_tx IS NOT NULL
           AND last_tx.derniere_tx IS NOT NULL
           AND last_tx.derniere_tx >= date_trunc('year', CURRENT_DATE)::date
           AND last_tx.derniere_tx BETWEEN (CURRENT_DATE - (?::int + 10)) AND (CURRENT_DATE - ?::int)
          """);
      args.add(q.inactiveSinceDays());
      args.add(q.inactiveSinceDays());
    }
    String activityMonth = normalizeActivityMonth(q.activityMonth());
    if (activityMonth != null) {
      // Au moins une journée d'opération dans le mois civil sélectionné.
      where.append(
          """
           AND EXISTS (
             SELECT 1
             FROM pilotage.agg_operation_agence_jour a
             WHERE a.agence_id = d.agence_id
               AND a.jour >= ?::date
               AND a.jour < (?::date + INTERVAL '1 month')
           )
          """);
      args.add(activityMonth + "-01");
      args.add(activityMonth + "-01");
    }
    if (q.premiereTxYear() != null && q.premiereTxYear() >= 1990 && q.premiereTxYear() <= 2100) {
      where.append(
          """
           AND last_tx.premiere_tx IS NOT NULL
           AND EXTRACT(YEAR FROM last_tx.premiere_tx)::int = ?
          """);
      args.add(q.premiereTxYear());
    }
    List<String> asked = q.statutActivites() == null ? List.of() : q.statutActivites();
    boolean wantResilie =
        asked.stream()
            .filter(AgenceAdminRepository::notBlank)
            .map(s -> s.trim().toLowerCase(java.util.Locale.ROOT))
            .anyMatch(s -> s.equals("résilié") || s.equals("resilie") || s.equals("resilié"));
    List<String> activity =
        asked.stream()
            .filter(AgenceAdminRepository::notBlank)
            .map(String::trim)
            .map(
                s -> {
                  if (s.equalsIgnoreCase("Nouveau")) return "Nouveau";
                  if (s.equalsIgnoreCase("Actif")) return "Actif";
                  if (s.equalsIgnoreCase("Inactif")) return "Inactif";
                  return null;
                })
            .filter(s -> s != null)
            .distinct()
            .toList();
    if (!wantResilie && activity.isEmpty()) {
      where.append(" AND coalesce(d.contrat_statut, 'actif') <> 'resilie' ");
    } else if (wantResilie && activity.isEmpty()) {
      where.append(" AND d.contrat_statut = 'resilie' ");
    } else if (!wantResilie) {
      where.append(" AND coalesce(d.contrat_statut, 'actif') <> 'resilie' ");
      where.append(" AND (").append(STATUT_ACTIVITE_EXPR).append(") = ANY(?) ");
      args.add(activity.toArray(new String[0]));
    } else {
      where.append(" AND (d.contrat_statut = 'resilie' OR (");
      where.append(STATUT_ACTIVITE_EXPR).append(") = ANY(?)) ");
      args.add(activity.toArray(new String[0]));
    }
    if (notBlank(q.from()) && notBlank(q.to())) {
      where.append(
          """
           AND EXISTS (
             SELECT 1 FROM pilotage.agg_operation_agence_jour g
             WHERE g.agence_id = d.agence_id
               AND g.jour::date BETWEEN ?::date AND ?::date
           )
          """);
      args.add(Date.valueOf(q.from().trim()));
      args.add(Date.valueOf(q.to().trim()));
    }
  }

  /**
   * Au moins une transaction sur l’un des produits. Un mois, « Active dans les » ou from/to
   * restreint cette transaction produit à la même fenêtre.
   */
  private void appendProduitFilter(StringBuilder where, List<Object> args, AgenceAdminQuery q) {
    if (q.produitIds() == null || q.produitIds().isEmpty()) return;
    List<Integer> produitIds =
        q.produitIds().stream().filter(id -> id != null && id > 0).distinct().toList();
    if (produitIds.isEmpty()) return;
    where.append(
        """
         AND d.agence_id IN (
           SELECT a.agence_id
           FROM pilotage.agg_operation_agence_jour a
           WHERE a.produit_id = ANY(?)
        """);
    args.add(produitIds.toArray(new Integer[0]));
    if (q.activityDays() != null && q.activityDays() > 0) {
      where.append(" AND a.jour >= (CURRENT_DATE - ?::int) ");
      args.add(q.activityDays());
    }
    String activityMonth = normalizeActivityMonth(q.activityMonth());
    if (activityMonth != null) {
      where.append(" AND a.jour >= ?::date AND a.jour < (?::date + INTERVAL '1 month') ");
      args.add(activityMonth + "-01");
      args.add(activityMonth + "-01");
    }
    if (notBlank(q.from()) && notBlank(q.to())) {
      where.append(" AND a.jour::date BETWEEN ?::date AND ?::date ");
      args.add(Date.valueOf(q.from().trim()));
      args.add(Date.valueOf(q.to().trim()));
    }
    where.append(" ) ");
  }

  /** Agences CFC géolocalisées, actives sur 90 jours — page publique. */
  public List<PublicAgencesDtos.AgenceGeo> loadLocatedPublic() {
    String sql =
        """
        SELECT d.agence_id,
               coalesce(nullif(btrim(d.code_agence), ''), '') AS code,
               coalesce(nullif(btrim(d.nom), ''), '') AS nom,
               coalesce(
                 nullif(btrim(d.adresse), ''),
                 nullif(
                   concat_ws(
                     ', ',
                     nullif(btrim(d.commune), ''),
                     nullif(btrim(d.ville), '')
                   ),
                   ''
                 ),
                 ''
               ) AS adresse,
               d.latitude,
               d.longitude,
               coalesce(nullif(btrim(d.categorie), ''), '') AS categorie,
               coalesce(act.volume, 0)::bigint AS volume,
               coalesce(act.montant, 0) AS montant
        FROM pilotage.dim_agence AS d
        LEFT JOIN LATERAL (
          SELECT coalesce(sum(g.nb), 0) AS volume,
                 coalesce(sum(
                   CASE
                     WHEN g.statut_uniforme = 'Succès' THEN
                       CASE
                         WHEN upper(btrim(dv.code)) = 'USD' THEN g.montant
                         WHEN upper(btrim(dv.code)) = 'CDF'
                           THEN g.montant / NULLIF(p.taux_change_usd_cdf, 0)
                         WHEN upper(btrim(dv.code)) = 'FCN'
                           THEN g.montant / NULLIF(p.taux_change_usd_fcn, 0)
                         ELSE g.montant / NULLIF(p.taux_change_usd_cdf, 0)
                       END
                     ELSE 0
                   END
                 ), 0) AS montant
          FROM pilotage.agg_operation_agence_jour g
          INNER JOIN pilotage.dim_devise AS dv ON dv.devise_id = g.devise_id
          LEFT JOIN parametres_application AS p ON p.id = 1
          WHERE g.agence_id = d.agence_id
            AND g.jour::date >= (CURRENT_DATE - 90)
        ) AS act ON true
        WHERE d.agence_id <> 0
          AND d.latitude IS NOT NULL
          AND d.longitude IS NOT NULL
          AND d.latitude <> 0
          AND d.longitude <> 0
          AND upper(btrim(coalesce(d.categorie, ''))) LIKE '%CFC%'
          AND EXISTS (
            SELECT 1
            FROM pilotage.agg_operation_agence_jour g
            WHERE g.agence_id = d.agence_id
              AND g.jour::date >= (CURRENT_DATE - 90)
          )
        ORDER BY d.nom, d.code_agence
        LIMIT 5000
        """;
    try {
      return jdbc.query(sql, this::mapPublicGeo);
    } catch (DataAccessException ex) {
      log.error("Geo publique agences indisponible", ex);
      return List.of();
    }
  }

  private PublicAgencesDtos.AgenceGeo mapPublicGeo(ResultSet rs, int rowNum) throws SQLException {
    BigDecimal lat = (BigDecimal) rs.getObject("latitude");
    BigDecimal lng = (BigDecimal) rs.getObject("longitude");
    BigDecimal montant = rs.getBigDecimal("montant");
    return new PublicAgencesDtos.AgenceGeo(
        rs.getInt("agence_id"),
        rs.getString("code"),
        rs.getString("nom"),
        rs.getString("adresse"),
        lat == null ? 0d : lat.doubleValue(),
        lng == null ? 0d : lng.doubleValue(),
        rs.getString("categorie"),
        rs.getLong("volume"),
        montant == null ? 0d : montant.doubleValue(),
        "USD");
  }

  private AgenceAdminRow mapRow(ResultSet rs, int rowNum) throws SQLException {
    return new AgenceAdminRow(
        rs.getInt("agence_id"),
        rs.getString("code_agence"),
        rs.getString("nom"),
        rs.getString("nom_commercial"),
        rs.getString("categorie"),
        rs.getString("pos_id"),
        rs.getString("fp_agent"),
        rs.getString("ville"),
        rs.getString("commune"),
        rs.getString("province"),
        rs.getString("pays"),
        rs.getString("adresse"),
        (BigDecimal) rs.getObject("latitude"),
        (BigDecimal) rs.getObject("longitude"),
        (Integer) rs.getObject("region_id"),
        (Integer) rs.getObject("zone_id"),
        rs.getString("region"),
        rs.getString("zone"),
        rs.getString("responsable_zone"),
        (Integer) rs.getObject("responsable_zone_id"),
        (Integer) rs.getObject("parent_agence_id"),
        rs.getString("mere_code"),
        rs.getString("mere_nom"),
        (Integer) rs.getObject("groupe_sag_id"),
        rs.getString("groupe_sag"),
        rs.getString("premiere_transaction"),
        rs.getString("derniere_transaction"),
        rs.getString("statut_activite"),
        (Integer) rs.getObject("jours_inactivite"));
  }

  private static boolean notBlank(String v) {
    return v != null && !v.isBlank();
  }

  private static String blankToNull(String v) {
    if (v == null) return null;
    String t = v.trim();
    return t.isEmpty() ? null : t;
  }

  /** Accepte YYYY-MM ; sinon null. */
  private static String normalizeActivityMonth(String raw) {
    if (!notBlank(raw)) return null;
    String v = raw.trim();
    if (!v.matches("\\d{4}-(0[1-9]|1[0-2])")) return null;
    int year = Integer.parseInt(v.substring(0, 4));
    if (year < 1990 || year > 2100) return null;
    return v;
  }

  private static Integer positiveOrNull(Integer v) {
    return v != null && v > 0 ? v : null;
  }

}
