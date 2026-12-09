package com.flashops.api.workflow;

import com.flashops.api.web.dto.WorkflowDtos;
import com.flashops.api.web.dto.WorkflowDtos.ActionInput;
import com.flashops.api.web.dto.WorkflowDtos.ActionView;
import com.flashops.api.web.dto.WorkflowDtos.StepInput;
import com.flashops.api.web.dto.WorkflowDtos.StepView;
import com.flashops.api.web.dto.WorkflowDtos.Studio;
import com.flashops.api.web.dto.WorkflowDtos.WorkflowInput;
import com.flashops.api.web.dto.WorkflowDtos.WorkflowView;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.web.server.ResponseStatusException;

@Repository
public class WorkflowStudioRepository {
  private static final Set<String> STEP_TYPES =
      Set.of("debut", "etape", "decision", "attente", "fin_ok", "fin_ko");
  private static final Set<String> ACTION_TYPES =
      Set.of("transition", "validation", "rejet", "retour", "complement", "note",
          "redirection", "cloture", "submit", "validate", "request_info", "forward",
          "approve", "reject", "resume", "custom");

  private final JdbcTemplate jdbc;

  public WorkflowStudioRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public Studio studio() {
    List<WorkflowView> workflows = jdbc.query(
        """
        SELECT d.id, d.code, d.nom, d.description, d.statut, d.type_dossier, v.id, v.numero
        FROM workflow.definitions d
        LEFT JOIN LATERAL (
          SELECT id, numero FROM workflow.versions
          WHERE definition_id = d.id AND statut = 'publie'
          ORDER BY numero DESC LIMIT 1
        ) v ON TRUE
        ORDER BY d.nom
        """,
        (rs, n) -> {
          long versionId = rs.getLong(7);
          boolean hasVersion = !rs.wasNull();
          return new WorkflowView(
              rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
              rs.getString(6), rs.getObject(8) == null ? null : rs.getInt(8),
              hasVersion ? versionId : 0,
              hasVersion ? steps(versionId) : List.of());
        });
    List<WorkflowDtos.RoleOption> roles = jdbc.query(
        "SELECT code, libelle FROM roles ORDER BY libelle",
        (rs, n) -> new WorkflowDtos.RoleOption(rs.getString(1), rs.getString(2)));
    return new Studio(workflows, roles);
  }

  public Studio createWorkflow(WorkflowInput input) {
    String code = code(input == null ? null : input.code(), input == null ? null : input.nom());
    String nom = text(input == null ? null : input.nom(), 200);
    if (nom == null) throw bad("le nom du workflow est requis");
    String type = input == null || input.typeDossier() == null || input.typeDossier().isBlank()
        ? "candidature_sag" : clip(input.typeDossier().trim().toLowerCase(Locale.ROOT), 80);
    Integer exists = jdbc.queryForObject(
        "SELECT count(*) FROM workflow.definitions WHERE code=?", Integer.class, code);
    if (exists != null && exists > 0) throw conflict("ce code de workflow existe déjà");
    Long definitionId = jdbc.queryForObject(
        """
        INSERT INTO workflow.definitions (code, nom, description, domaine, type_dossier, statut)
        VALUES (?, ?, ?, 'onboarding', ?, 'actif') RETURNING id
        """,
        Long.class, code, nom, text(input.description(), 2000), type);
    Long versionId = jdbc.queryForObject(
        """
        INSERT INTO workflow.versions (definition_id, numero, statut, publie_le, notes)
        VALUES (?, 1, 'publie', NOW(), 'Version initiale') RETURNING id
        """, Long.class, definitionId);
    jdbc.update(
        """
        INSERT INTO workflow.nodes
          (version_id, code, nom, type_node, ordre_affichage, visible_candidat, icone, couleur)
        VALUES (?, 'DEBUT', 'Début', 'debut', 0, FALSE, 'bi-play', '#d0d0d0')
        """, versionId);
    return studio();
  }

  public Studio updateWorkflow(long id, WorkflowInput input) {
    if (input == null) throw bad("données requises");
    jdbc.query(
        "SELECT code FROM workflow.definitions WHERE id=?",
        (rs, n) -> rs.getString(1), id).stream().findFirst()
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "workflow introuvable"));
    String nom = text(input.nom(), 200);
    jdbc.update(
        """
        UPDATE workflow.definitions
        SET nom = coalesce(?, nom),
            description = coalesce(?, description),
            type_dossier = coalesce(?, type_dossier),
            modifie_le = NOW()
        WHERE id = ?
        """,
        nom, text(input.description(), 2000),
        input.typeDossier() == null || input.typeDossier().isBlank()
            ? null : clip(input.typeDossier().trim().toLowerCase(Locale.ROOT), 80),
        id);
    return studio();
  }

  public Studio createStep(long definitionId, StepInput input) {
    if (input == null) throw bad("données requises");
    long versionId = editable(published(definitionId));
    String type = stepType(input == null ? null : input.type());
    if ("debut".equals(type)) throw bad("l'étape initiale existe déjà");
    String stepCode = code(input == null ? null : input.code(), input == null ? null : input.libelle());
    String libelle = text(input == null ? null : input.libelle(), 200);
    if (libelle == null) throw bad("le libellé de l'étape est requis");
    Integer max = jdbc.queryForObject(
        "SELECT coalesce(max(ordre_affichage), 0) FROM workflow.nodes WHERE version_id=?",
        Integer.class, versionId);
    int ordre = input != null && input.ordre() != null ? input.ordre() : (max == null ? 10 : max + 10);
    Long nodeId = jdbc.queryForObject(
        """
        INSERT INTO workflow.nodes
          (version_id, code, nom, description, type_node, ordre_affichage, delai_cible_heures,
           visible_candidat, libelle_candidat, icone, couleur, actif, pourcentage)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id
        """,
        Long.class, versionId, stepCode, libelle, text(input.description(), 2000), type, ordre,
        input.delaiHeures(), !"debut".equals(type), libelle,
        clip(blankToNull(input.icone()), 80), clip(blankToNull(input.couleur()), 20),
        input.actif() == null || input.actif(), clampPct(input.pourcentage()));
    replaceRules(nodeId, input.roles());
    return studio();
  }

  public Studio updateStep(long nodeId, StepInput input) {
    if (input == null) throw bad("données requises");
    long target = remapNode(nodeId);
    String type = input.type() == null || input.type().isBlank() ? null : stepType(input.type());
    if ("debut".equals(type)) throw bad("le type initial est réservé au début du parcours");
    String libelle = text(input.libelle(), 200);
    jdbc.update(
        """
        UPDATE workflow.nodes SET
          code = coalesce(?, code),
          nom = coalesce(?, nom),
          description = coalesce(?, description),
          type_node = coalesce(?, type_node),
          ordre_affichage = coalesce(?, ordre_affichage),
          delai_cible_heures = ?,
          libelle_candidat = coalesce(?, libelle_candidat),
          icone = ?,
          couleur = ?,
          actif = coalesce(?, actif),
          pourcentage = coalesce(?, pourcentage)
        WHERE id = ?
        """,
        input.code() == null || input.code().isBlank() ? null : code(input.code(), input.libelle()),
        libelle, text(input.description(), 2000), type, input.ordre(), input.delaiHeures(), libelle,
        clip(blankToNull(input.icone()), 80), clip(blankToNull(input.couleur()), 20),
        input.actif(), clampPct(input.pourcentage()), target);
    if (input.roles() != null) replaceRules(target, input.roles());
    return studio();
  }

  public Studio deactivateStep(long nodeId) {
    long target = remapNode(nodeId);
    String type = jdbc.queryForObject(
        "SELECT type_node FROM workflow.nodes WHERE id=?", String.class, target);
    if ("debut".equals(type)) throw bad("l'étape initiale ne peut pas être désactivée");
    jdbc.update("UPDATE workflow.nodes SET actif=FALSE WHERE id=?", target);
    return studio();
  }

  public Studio reorder(long definitionId, List<String> codes) {
    if (codes == null || codes.isEmpty()) throw bad("ordre requis");
    long versionId = editable(published(definitionId));
    int ordre = 10;
    for (String raw : codes) {
      if (raw == null || raw.isBlank() || "DEBUT".equalsIgnoreCase(raw.trim())) continue;
      jdbc.update(
          "UPDATE workflow.nodes SET ordre_affichage=? WHERE version_id=? AND code=?",
          ordre, versionId, raw.trim().toUpperCase(Locale.ROOT));
      ordre += 10;
    }
    return studio();
  }

  public Studio saveAction(Long actionId, Long nodeId, ActionInput input) {
    if (input == null) throw bad("données requises");
    long sourceId = actionId == null ? remapNode(required(nodeId, "étape requise")) : remapActionNode(actionId);
    long versionId = jdbc.queryForObject(
        "SELECT version_id FROM workflow.nodes WHERE id=?", Long.class, sourceId);
    String type = actionType(input.typeAction());
    String actionCode = actionId == null
        ? code(input.code(), input.libelle())
        : (input.code() == null || input.code().isBlank()
            ? jdbc.queryForObject(
                "SELECT code FROM workflow.actions WHERE id=?", String.class, actionId)
            : code(input.code(), input.libelle()));
    if (actionId != null) {
      String previous = jdbc.queryForObject(
          "SELECT code FROM workflow.actions WHERE id=?", String.class, actionId);
      Long mapped = jdbc.query(
          "SELECT id FROM workflow.actions WHERE version_id=? AND code=?",
          (rs, n) -> rs.getLong(1), versionId, previous).stream().findFirst()
          .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "action introuvable"));
      actionId = mapped;
      if (input.code() != null && !input.code().isBlank()) actionCode = code(input.code(), input.libelle());
    }
    String libelle = text(input.libelle(), 200);
    if (libelle == null && actionId == null) throw bad("le libellé de l'action est requis");
    String destination = "note".equals(type)
        ? jdbc.queryForObject("SELECT code FROM workflow.nodes WHERE id=?", String.class, sourceId)
        : blankToNull(input.destinationCode());
    if (destination == null && "cloture".equals(type)) {
      destination = jdbc.query(
          """
          SELECT code FROM workflow.nodes
          WHERE version_id=? AND type_node='fin_ok' AND supprime_le IS NULL
          ORDER BY ordre_affichage LIMIT 1
          """,
          (rs, n) -> rs.getString(1), versionId).stream().findFirst().orElse(null);
    }
    if (destination == null) throw bad("l'étape de destination est requise");
    long destId = jdbc.query(
        """
        SELECT id FROM workflow.nodes
        WHERE version_id=? AND code=? AND supprime_le IS NULL
        """,
        (rs, n) -> rs.getLong(1), versionId, destination.trim().toUpperCase(Locale.ROOT))
        .stream().findFirst()
        .orElseThrow(() -> bad("étape de destination introuvable"));
    boolean comment = Boolean.TRUE.equals(input.commentaireRequis()) || Boolean.TRUE.equals(input.motifRequis());
    if (actionId == null) {
      actionId = jdbc.queryForObject(
          """
          INSERT INTO workflow.actions
            (version_id, node_id, code, libelle, description, type_action, commentaire_obligatoire,
             texte_bouton, icone, couleur, ordre, confirmation, message_confirmation, message_succes,
             message_erreur, actif, roles, notifier, documents_requis, motif_obligatoire)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id
          """,
          Long.class, versionId, sourceId, actionCode, libelle, text(input.description(), 2000), type,
          comment, clip(first(input.texteBouton(), libelle), 200), clip(blankToNull(input.icone()), 80),
          clip(blankToNull(input.couleur()), 20), input.ordre() == null ? 0 : input.ordre(),
          Boolean.TRUE.equals(input.confirmation()), text(input.messageConfirmation(), 2000),
          clip(blankToNull(input.messageSucces()), 300), clip(blankToNull(input.messageErreur()), 300),
          input.actif() == null || input.actif(), clip(blankToNull(input.roles()), 200),
          input.notifier() == null || input.notifier(), Boolean.TRUE.equals(input.documentsRequis()),
          Boolean.TRUE.equals(input.motifRequis()));
    } else {
      jdbc.update(
          """
          UPDATE workflow.actions SET
            node_id=?, code=?, libelle=coalesce(?, libelle), description=?, type_action=?,
            commentaire_obligatoire=?, texte_bouton=?, icone=?, couleur=?, ordre=coalesce(?, ordre),
            confirmation=?, message_confirmation=?, message_succes=?, message_erreur=?,
            actif=coalesce(?, actif), roles=?, notifier=?, documents_requis=?, motif_obligatoire=?
          WHERE id=?
          """,
          sourceId, actionCode, libelle, text(input.description(), 2000), type, comment,
          clip(first(input.texteBouton(), libelle), 200), clip(blankToNull(input.icone()), 80),
          clip(blankToNull(input.couleur()), 20), input.ordre(), Boolean.TRUE.equals(input.confirmation()),
          text(input.messageConfirmation(), 2000), clip(blankToNull(input.messageSucces()), 300),
          clip(blankToNull(input.messageErreur()), 300), input.actif(), clip(blankToNull(input.roles()), 200),
          input.notifier() == null || input.notifier(), Boolean.TRUE.equals(input.documentsRequis()),
          Boolean.TRUE.equals(input.motifRequis()), actionId);
    }
    jdbc.update("DELETE FROM workflow.transitions WHERE action_id=?", actionId);
    String transitionCode = clip("T_" + actionCode, 80);
    jdbc.update(
        """
        INSERT INTO workflow.transitions (version_id, code, node_source_id, node_dest_id, action_id)
        VALUES (?,?,?,?,?)
        """, versionId, transitionCode, sourceId, destId, actionId);
    return studio();
  }

  public Studio deactivateAction(long actionId) {
    long versionId = jdbc.queryForObject(
        "SELECT version_id FROM workflow.actions WHERE id=?", Long.class, actionId);
    String code = jdbc.queryForObject(
        "SELECT code FROM workflow.actions WHERE id=?", String.class, actionId);
    long editable = editable(versionId);
    jdbc.update(
        "UPDATE workflow.actions SET actif=FALSE WHERE version_id=? AND code=?", editable, code);
    return studio();
  }

  private List<StepView> steps(long versionId) {
    List<ActionView> actions = jdbc.query(
        """
        SELECT a.id, a.node_id, a.code, a.libelle, a.description, a.texte_bouton, a.icone, a.couleur,
          a.type_action, a.ordre, a.actif, a.confirmation, a.message_confirmation, a.message_succes,
          a.message_erreur, a.commentaire_obligatoire, a.motif_obligatoire, a.documents_requis,
          a.notifier, a.roles, nd.code
        FROM workflow.actions a
        LEFT JOIN LATERAL (
          SELECT node_dest_id FROM workflow.transitions WHERE action_id=a.id ORDER BY id LIMIT 1
        ) t ON TRUE
        LEFT JOIN workflow.nodes nd ON nd.id=t.node_dest_id
        WHERE a.version_id=? AND a.supprime_le IS NULL
        ORDER BY a.ordre, a.id
        """,
        (rs, n) -> new ActionView(
            rs.getLong(1), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6),
            rs.getString(7), rs.getString(8), rs.getString(9), rs.getInt(10), rs.getBoolean(11),
            rs.getBoolean(12), rs.getString(13), rs.getString(14), rs.getString(15),
            rs.getBoolean(16), rs.getBoolean(17), rs.getBoolean(18), rs.getBoolean(19),
            rs.getString(20), rs.getString(21)), versionId);
    Map<Long, List<ActionView>> byNode = new HashMap<>();
    List<Map<String, Object>> links = jdbc.queryForList(
        "SELECT id, node_id FROM workflow.actions WHERE version_id=? AND supprime_le IS NULL", versionId);
    Map<Long, Long> nodeOf = new HashMap<>();
    for (Map<String, Object> link : links) {
      if (link.get("node_id") != null) nodeOf.put(lng(link.get("id")), lng(link.get("node_id")));
    }
    for (ActionView action : actions) {
      Long owner = nodeOf.get(action.id());
      if (owner == null) continue;
      byNode.computeIfAbsent(owner, key -> new ArrayList<>()).add(action);
    }
    return jdbc.query(
        """
        SELECT n.id, n.code, n.nom, n.description, n.type_node, n.icone, n.couleur, n.ordre_affichage,
          n.pourcentage, n.actif, n.delai_cible_heures,
          (SELECT string_agg(ar.role_code, ',' ORDER BY ar.id)
           FROM workflow.actor_rules ar WHERE ar.node_id=n.id)
        FROM workflow.nodes n
        WHERE n.version_id=? AND n.supprime_le IS NULL
        ORDER BY n.ordre_affichage, n.id
        """,
        (rs, n) -> {
          String type = rs.getString(5);
          return new StepView(
              rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4), type,
              rs.getString(6), rs.getString(7), rs.getInt(8), (Integer) rs.getObject(9),
              rs.getBoolean(10),
              "debut".equals(type), type != null && type.startsWith("fin_"),
              (Integer) rs.getObject(11), rs.getString(12),
              byNode.getOrDefault(rs.getLong(1), List.of()));
        }, versionId);
  }

  private long published(long definitionId) {
    return jdbc.query(
        """
        SELECT v.id FROM workflow.versions v
        WHERE v.definition_id=? AND v.statut='publie'
        ORDER BY v.numero DESC LIMIT 1
        """,
        (rs, n) -> rs.getLong(1), definitionId).stream().findFirst()
        .orElseThrow(() -> conflict("aucune version publiée"));
  }

  private long editable(long versionId) {
    Boolean used = jdbc.queryForObject(
        "SELECT EXISTS(SELECT 1 FROM workflow.instances WHERE version_id=?)",
        Boolean.class, versionId);
    if (!Boolean.TRUE.equals(used)) return versionId;
    return cloneVersion(versionId);
  }

  private long cloneVersion(long versionId) {
    Map<String, Object> meta = jdbc.queryForMap(
        "SELECT definition_id, numero FROM workflow.versions WHERE id=?", versionId);
    Long newId = jdbc.queryForObject(
        """
        INSERT INTO workflow.versions (definition_id, numero, statut, publie_le, notes)
        VALUES (?, ?, 'publie', NOW(), 'Version publiée pour préserver les dossiers en cours')
        RETURNING id
        """,
        Long.class, lng(meta.get("definition_id")), intOf(meta.get("numero")) + 1);
    jdbc.update("UPDATE workflow.versions SET statut='archive' WHERE id=?", versionId);
    Map<Long, Long> nodes = new HashMap<>();
    for (Map<String, Object> row : jdbc.queryForList(
        "SELECT * FROM workflow.nodes WHERE version_id=? ORDER BY id", versionId)) {
      Long copy = jdbc.queryForObject(
          """
          INSERT INTO workflow.nodes
            (version_id, code, nom, description, type_node, ordre_affichage, delai_cible_heures,
             delai_max_heures, visible_candidat, libelle_candidat, icone, couleur, actif, supprime_le,
             pourcentage)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id
          """,
          Long.class, newId, row.get("code"), row.get("nom"), row.get("description"),
          row.get("type_node"), intOf(row.get("ordre_affichage")), intOrNull(row.get("delai_cible_heures")),
          intOrNull(row.get("delai_max_heures")), bool(row.get("visible_candidat")),
          row.get("libelle_candidat"), row.get("icone"), row.get("couleur"),
          row.get("actif") == null || bool(row.get("actif")), row.get("supprime_le"),
          intOrNull(row.get("pourcentage")));
      nodes.put(lng(row.get("id")), copy);
    }
    Map<Long, Long> actions = new HashMap<>();
    for (Map<String, Object> row : jdbc.queryForList(
        "SELECT * FROM workflow.actions WHERE version_id=? ORDER BY id", versionId)) {
      Long nodeId = row.get("node_id") == null ? null : nodes.get(lng(row.get("node_id")));
      Long copy = jdbc.queryForObject(
          """
          INSERT INTO workflow.actions
            (version_id, node_id, code, libelle, description, type_action, commentaire_obligatoire,
             texte_bouton, icone, couleur, ordre, confirmation, message_confirmation, message_succes,
             message_erreur, actif, supprime_le, roles, notifier, documents_requis, motif_obligatoire)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id
          """,
          Long.class, newId, nodeId, row.get("code"), row.get("libelle"), row.get("description"),
          row.get("type_action"), bool(row.get("commentaire_obligatoire")), row.get("texte_bouton"),
          row.get("icone"), row.get("couleur"), intOf(row.get("ordre")), bool(row.get("confirmation")),
          row.get("message_confirmation"), row.get("message_succes"), row.get("message_erreur"),
          row.get("actif") == null || bool(row.get("actif")), row.get("supprime_le"), row.get("roles"),
          row.get("notifier") == null || bool(row.get("notifier")), bool(row.get("documents_requis")),
          bool(row.get("motif_obligatoire")));
      actions.put(lng(row.get("id")), copy);
    }
    for (Map<String, Object> row : jdbc.queryForList(
        "SELECT * FROM workflow.transitions WHERE version_id=? ORDER BY id", versionId)) {
      Long actionId = row.get("action_id") == null ? null : actions.get(lng(row.get("action_id")));
      jdbc.update(
          """
          INSERT INTO workflow.transitions
            (version_id, code, node_source_id, node_dest_id, action_id)
          VALUES (?,?,?,?,?)
          """,
          newId, row.get("code"), nodes.get(lng(row.get("node_source_id"))),
          nodes.get(lng(row.get("node_dest_id"))), actionId);
    }
    for (Map<String, Object> row : jdbc.queryForList(
        """
        SELECT ar.* FROM workflow.actor_rules ar
        JOIN workflow.nodes n ON n.id=ar.node_id
        WHERE n.version_id=?
        """, versionId)) {
      jdbc.update(
          """
          INSERT INTO workflow.actor_rules
            (node_id, mode_affectation, role_code, permission_code, utilisateur_id, mode_validation, minimum_acteurs)
          VALUES (?,?,?,?,?,?,?)
          """,
          nodes.get(lng(row.get("node_id"))), row.get("mode_affectation"), row.get("role_code"),
          row.get("permission_code"), intOrNull(row.get("utilisateur_id")), row.get("mode_validation"),
          intOrNull(row.get("minimum_acteurs")));
    }
    return newId;
  }

  private long remapNode(long nodeId) {
    Map<String, Object> row = jdbc.queryForMap(
        "SELECT version_id, code FROM workflow.nodes WHERE id=? AND supprime_le IS NULL", nodeId);
    long versionId = editable(lng(row.get("version_id")));
    return jdbc.queryForObject(
        "SELECT id FROM workflow.nodes WHERE version_id=? AND code=?",
        Long.class, versionId, row.get("code"));
  }

  private long remapActionNode(long actionId) {
    Map<String, Object> row = jdbc.queryForMap(
        """
        SELECT a.version_id, a.code, n.code node_code
        FROM workflow.actions a LEFT JOIN workflow.nodes n ON n.id=a.node_id
        WHERE a.id=?
        """, actionId);
    long versionId = editable(lng(row.get("version_id")));
    if (row.get("node_code") == null) throw bad("cette action n'est pas rattachée à une étape");
    return jdbc.queryForObject(
        "SELECT id FROM workflow.nodes WHERE version_id=? AND code=?",
        Long.class, versionId, row.get("node_code"));
  }

  private void replaceRules(long nodeId, String roles) {
    jdbc.update("DELETE FROM workflow.actor_rules WHERE node_id=?", nodeId);
    String raw = roles == null || roles.isBlank() ? "ONBOARDING" : roles;
    for (String part : raw.split(",")) {
      String role = part.trim();
      if (role.isEmpty()) continue;
      jdbc.update(
          """
          INSERT INTO workflow.actor_rules (node_id, mode_affectation, role_code, mode_validation)
          VALUES (?, 'role', ?, 'un')
          """, nodeId, clip(role, 30));
    }
  }

  private static String stepType(String value) {
    String type = value == null || value.isBlank() ? "etape" : value.trim().toLowerCase(Locale.ROOT);
    if (!STEP_TYPES.contains(type)) throw bad("type d'étape inconnu");
    return type;
  }

  private static String actionType(String value) {
    String type = value == null || value.isBlank() ? "transition" : value.trim().toLowerCase(Locale.ROOT);
    if (!ACTION_TYPES.contains(type)) throw bad("type d'action inconnu");
    return type;
  }

  private static String code(String value, String fallback) {
    String raw = value == null || value.isBlank() ? fallback : value;
    if (raw == null || raw.isBlank()) throw bad("le code est requis");
    String cleaned = raw.trim().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]+", "_");
    cleaned = cleaned.replaceAll("^_+|_+$", "");
    if (cleaned.isBlank()) throw bad("le code est requis");
    return clip(cleaned, 80);
  }

  private static String text(String value, int max) {
    return clip(blankToNull(value), max);
  }

  private static String blankToNull(String value) {
    return value == null || value.isBlank() ? null : value.trim();
  }

  private static String first(String value, String fallback) {
    return value == null || value.isBlank() ? fallback : value;
  }

  private static String clip(String value, int max) {
    if (value == null) return null;
    String trimmed = value.trim();
    return trimmed.length() <= max ? trimmed : trimmed.substring(0, max);
  }

  private static long required(Long value, String message) {
    if (value == null) throw bad(message);
    return value;
  }

  private static long lng(Object value) {
    return ((Number) value).longValue();
  }

  private static int intOf(Object value) {
    return value == null ? 0 : ((Number) value).intValue();
  }

  private static Integer clampPct(Integer value) {
    if (value == null) return null;
    return Math.min(100, Math.max(0, value));
  }

  private static Integer intOrNull(Object value) {
    return value == null ? null : ((Number) value).intValue();
  }

  private static boolean bool(Object value) {
    return value instanceof Boolean flag ? flag : value != null && Boolean.parseBoolean(value.toString());
  }

  private static ResponseStatusException bad(String message) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
  }

  private static ResponseStatusException conflict(String message) {
    return new ResponseStatusException(HttpStatus.CONFLICT, message);
  }
}
