package com.flashops.api.scope;

import com.flashops.api.domain.Utilisateur;
import com.flashops.api.repository.UtilisateurRepository;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class UserDataScopeService {

  private final UtilisateurRepository utilisateurs;
  private final JdbcTemplate jdbc;

  public UserDataScopeService(UtilisateurRepository utilisateurs, JdbcTemplate jdbc) {
    this.utilisateurs = utilisateurs;
    this.jdbc = jdbc;
  }

  public UserDataScope resolve(int userId) {
    Utilisateur u =
        utilisateurs
            .findWithRoleById(userId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "user not found"));
    String code = u.getRole() == null ? "" : u.getRole().getCode();
    if ("AGENT".equals(code)) {
      Integer agenceId = u.getAgenceId();
      if (agenceId == null || agenceId <= 0) {
        return UserDataScope.none();
      }
      return UserDataScope.restricted(resolveAgentAgenceIds(agenceId), List.of());
    }
    if ("RZ".equals(code)) {
      Integer rzId = u.getResponsableZoneId();
      if (rzId == null || rzId <= 0) {
        return UserDataScope.none();
      }
      List<Integer> zoneIds = unionIds(resolveRzZoneIds(rzId), resolveRzVisibleZoneIds(rzId));
      List<Integer> agenceIds =
          unionIds(resolveRzAgenceIds(rzId), resolveRzVisibleAgenceIds(rzId));
      return UserDataScope.restricted(agenceIds, zoneIds);
    }
    if ("BGFI".equals(code)) {
      return UserDataScope.restricted(resolveBgfiAgenceIds(), List.of());
    }
    return UserDataScope.all();
  }

  public void requireAgenceAccess(int userId, int agenceId) {
    UserDataScope scope = resolve(userId);
    if (!scope.allowsAgence(agenceId)) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "agence hors périmètre");
    }
  }

  private List<Integer> resolveAgentAgenceIds(int agenceId) {
    Integer parent =
        jdbc.query(
            """
            SELECT parent_agence_id
            FROM pilotage.dim_agence
            WHERE agence_id = ?
            """,
            rs -> rs.next() ? (Integer) rs.getObject("parent_agence_id") : null,
            agenceId);
    if (parent == null) {
      // Agence mère (ou orpheline) : elle-même + filles
      return jdbc.query(
          """
          SELECT agence_id
          FROM pilotage.dim_agence
          WHERE agence_id = ? OR parent_agence_id = ?
          ORDER BY agence_id
          """,
          (rs, i) -> rs.getInt("agence_id"),
          agenceId,
          agenceId);
    }
    // Agence fille : uniquement elle-même
    return List.of(agenceId);
  }

  private List<Integer> resolveBgfiAgenceIds() {
    return jdbc.query(
        """
        SELECT d.agence_id
        FROM pilotage.dim_agence AS d
        WHERE d.agence_id <> 0
          AND (
            coalesce(d.nom, '') ILIKE '%BGFI%'
            OR coalesce(d.code_agence, '') ILIKE '%BGFI%'
            OR coalesce(d.pos_id, '') ILIKE '%BGFI%'
            OR coalesce(d.fp_agent, '') ILIKE '%BGFI%'
          )
        ORDER BY d.agence_id
        """,
        (rs, i) -> rs.getInt("agence_id"));
  }

  /**
   * Périmètre agences d'un RZ.
   *
   * <p>L'assignation directe ({@code dim_agence.responsable_zone_id}) prime : une agence
   * rattachée à un autre RZ disparaît du périmètre zone, même si sa zone géo lui appartient.
   * À l'inverse, une assignation directe hors zone entre dans le périmètre du RZ cible.
   */
  private List<Integer> resolveRzAgenceIds(int responsableZoneId) {
    return jdbc.query(
        """
        SELECT DISTINCT d.agence_id
        FROM pilotage.dim_agence AS d
        LEFT JOIN pilotage.dim_zone AS zn ON zn.zone_id = d.zone_id
        LEFT JOIN public.zones AS z
          ON lower(btrim(z.libelle)) = lower(btrim(zn.libelle))
          OR (zn.code IS NOT NULL AND lower(btrim(z.code)) = lower(btrim(zn.code)))
        WHERE d.agence_id <> 0
          AND (
            d.responsable_zone_id = ?
            OR (
              d.responsable_zone_id IS NULL
              AND z.responsable_zone_id = ?
            )
          )
        ORDER BY d.agence_id
        """,
        (rs, i) -> rs.getInt("agence_id"),
        responsableZoneId,
        responsableZoneId);
  }

  private List<Integer> resolveRzZoneIds(int responsableZoneId) {
    return jdbc.query(
        """
        SELECT id
        FROM public.zones
        WHERE responsable_zone_id = ?
          AND actif = TRUE
        ORDER BY id
        """,
        (rs, i) -> rs.getInt("id"),
        responsableZoneId);
  }

  /** Zones accordées en plus de celles dont le RZ est titulaire. */
  private List<Integer> resolveRzVisibleZoneIds(int responsableZoneId) {
    return jdbc.query(
        """
        SELECT z.id
        FROM public.responsable_zone_visibilite AS v
        JOIN public.zones AS z ON z.id = v.zone_id
        WHERE v.responsable_zone_id = ?
          AND z.actif = TRUE
        ORDER BY z.id
        """,
        (rs, i) -> rs.getInt("id"),
        responsableZoneId);
  }

  /**
   * Agences des zones en visibilité : toute la zone, y compris les agences déjà
   * rattachées au RZ titulaire, plus les agences sans zone assignées à ce titulaire.
   */
  private List<Integer> resolveRzVisibleAgenceIds(int responsableZoneId) {
    return jdbc.query(
        """
        SELECT DISTINCT d.agence_id
        FROM pilotage.dim_agence AS d
        LEFT JOIN pilotage.dim_zone AS zn ON zn.zone_id = d.zone_id
        LEFT JOIN public.zones AS z
          ON lower(btrim(z.libelle)) = lower(btrim(zn.libelle))
          OR (zn.code IS NOT NULL AND lower(btrim(z.code)) = lower(btrim(zn.code)))
        WHERE d.agence_id <> 0
          AND EXISTS (
            SELECT 1
            FROM public.responsable_zone_visibilite AS v
            JOIN public.zones AS vz ON vz.id = v.zone_id AND vz.actif = TRUE
            WHERE v.responsable_zone_id = ?
              AND (
                z.id = vz.id
                OR (
                  d.zone_id IS NULL
                  AND vz.responsable_zone_id IS NOT NULL
                  AND d.responsable_zone_id = vz.responsable_zone_id
                )
              )
          )
        ORDER BY d.agence_id
        """,
        (rs, i) -> rs.getInt("agence_id"),
        responsableZoneId);
  }

  private static List<Integer> unionIds(List<Integer> first, List<Integer> second) {
    Set<Integer> ids = new LinkedHashSet<>();
    if (first != null) {
      ids.addAll(first);
    }
    if (second != null) {
      ids.addAll(second);
    }
    return new ArrayList<>(ids);
  }
}
