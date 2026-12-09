package com.flashops.api.onboarding;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.web.server.ResponseStatusException;

@Repository
public class OnboardingFormRepository {
  private final JdbcTemplate jdbc;
  private final ObjectMapper mapper;

  public OnboardingFormRepository(JdbcTemplate jdbc, ObjectMapper mapper) {
    this.jdbc = jdbc;
    this.mapper = mapper;
  }

  public List<Map<String, Object>> list() {
    return jdbc.query(
        """
        SELECT f.id, f.code, f.libelle, f.description, f.actif, f.schema_json,
          f.cree_le, f.modifie_le,
          (SELECT COUNT(*) FROM onboarding.formulaire_workflows fw WHERE fw.formulaire_id = f.id) AS workflows_count
        FROM onboarding.formulaires f
        ORDER BY f.libelle, f.id
        """,
        this::mapForm);
  }

  public Map<String, Object> get(long id) {
    return jdbc.query(
            """
            SELECT f.id, f.code, f.libelle, f.description, f.actif, f.schema_json,
              f.cree_le, f.modifie_le,
              (SELECT COUNT(*) FROM onboarding.formulaire_workflows fw WHERE fw.formulaire_id = f.id) AS workflows_count
            FROM onboarding.formulaires f
            WHERE f.id = ?
            """,
            this::mapForm,
            id)
        .stream()
        .findFirst()
        .map(this::withWorkflows)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "formulaire introuvable"));
  }

  public Map<String, Object> getByCode(String code) {
    String key = code == null ? "" : code.trim().toUpperCase(Locale.ROOT);
    return jdbc.query(
            """
            SELECT f.id, f.code, f.libelle, f.description, f.actif, f.schema_json,
              f.cree_le, f.modifie_le,
              (SELECT COUNT(*) FROM onboarding.formulaire_workflows fw WHERE fw.formulaire_id = f.id) AS workflows_count
            FROM onboarding.formulaires f
            WHERE f.code = ?
            """,
            this::mapForm,
            key)
        .stream()
        .findFirst()
        .map(this::withWorkflows)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "formulaire introuvable"));
  }

  public Map<String, Object> activePublic() {
    Long id =
        jdbc.query(
                "SELECT formulaire_actif_id FROM onboarding.reglages WHERE id=1",
                (rs, n) -> (Long) rs.getObject(1))
            .stream()
            .findFirst()
            .orElse(null);
    if (id != null) {
      Map<String, Object> form = get(id);
      if (Boolean.TRUE.equals(form.get("actif"))) return form;
    }
    return jdbc.query(
            """
            SELECT f.id, f.code, f.libelle, f.description, f.actif, f.schema_json,
              f.cree_le, f.modifie_le,
              (SELECT COUNT(*) FROM onboarding.formulaire_workflows fw WHERE fw.formulaire_id = f.id) AS workflows_count
            FROM onboarding.formulaires f
            WHERE f.actif
            ORDER BY f.id
            LIMIT 1
            """,
            this::mapForm)
        .stream()
        .findFirst()
        .map(this::withWorkflows)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "aucun formulaire actif"));
  }

  public Map<String, Object> save(Long id, String code, String libelle, String description,
      Boolean actif, Object schema) {
    String formCode = requireCode(code);
    String label = requireLabel(libelle);
    String schemaJson = toJson(schema);
    if (id == null) {
      Long created =
          jdbc.queryForObject(
              """
              INSERT INTO onboarding.formulaires (code, libelle, description, actif, schema_json)
              VALUES (?,?,?,?,?::jsonb) RETURNING id
              """,
              Long.class,
              formCode,
              label,
              blankToNull(description),
              actif == null || actif,
              schemaJson);
      return get(created);
    }
    int updated =
        jdbc.update(
            """
            UPDATE onboarding.formulaires SET
              code = ?,
              libelle = ?,
              description = ?,
              actif = coalesce(?, actif),
              schema_json = ?::jsonb,
              modifie_le = NOW()
            WHERE id = ?
            """,
            formCode,
            label,
            blankToNull(description),
            actif,
            schemaJson,
            id);
    if (updated == 0) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "formulaire introuvable");
    }
    return get(id);
  }

  public Map<String, Object> attachWorkflows(long formId, List<Map<String, Object>> workflows) {
    get(formId);
    jdbc.update("DELETE FROM onboarding.formulaire_workflows WHERE formulaire_id=?", formId);
    if (workflows == null || workflows.isEmpty()) return get(formId);
    boolean principalSet = false;
    int ordre = 0;
    for (Map<String, Object> item : workflows) {
      if (item == null) continue;
      Long definitionId = asLong(item.get("workflow_definition_id"));
      String workflowCode = item.get("workflow_code") == null ? null : String.valueOf(item.get("workflow_code"));
      if (definitionId == null && workflowCode != null && !workflowCode.isBlank()) {
        definitionId =
            jdbc.query(
                    "SELECT id FROM workflow.definitions WHERE code=?",
                    (rs, n) -> rs.getLong(1),
                    workflowCode.trim().toUpperCase(Locale.ROOT))
                .stream()
                .findFirst()
                .orElse(null);
      }
      if (definitionId == null) continue;
      boolean principal = Boolean.TRUE.equals(item.get("principal")) && !principalSet;
      if (principal) principalSet = true;
      jdbc.update(
          """
          INSERT INTO onboarding.formulaire_workflows
            (formulaire_id, workflow_definition_id, principal, ordre)
          VALUES (?,?,?,?)
          ON CONFLICT (formulaire_id, workflow_definition_id) DO UPDATE SET
            principal = EXCLUDED.principal,
            ordre = EXCLUDED.ordre
          """,
          formId,
          definitionId,
          principal,
          ordre++);
    }
    if (!principalSet) {
      jdbc.update(
          """
          UPDATE onboarding.formulaire_workflows
          SET principal = TRUE
          WHERE formulaire_id = ?
            AND workflow_definition_id = (
              SELECT workflow_definition_id FROM onboarding.formulaire_workflows
              WHERE formulaire_id = ? ORDER BY ordre, workflow_definition_id LIMIT 1
            )
          """,
          formId,
          formId);
    }
    return get(formId);
  }

  private Map<String, Object> withWorkflows(Map<String, Object> form) {
    Long id = asLong(form.get("id"));
    List<Map<String, Object>> workflows =
        jdbc.query(
            """
            SELECT fw.workflow_definition_id, fw.principal, fw.ordre,
              d.code, d.nom, d.type_dossier, d.statut
            FROM onboarding.formulaire_workflows fw
            JOIN workflow.definitions d ON d.id = fw.workflow_definition_id
            WHERE fw.formulaire_id = ?
            ORDER BY fw.principal DESC, fw.ordre, fw.workflow_definition_id
            """,
            (rs, n) -> {
              Map<String, Object> row = new LinkedHashMap<>();
              row.put("workflow_definition_id", rs.getLong("workflow_definition_id"));
              row.put("principal", rs.getBoolean("principal"));
              row.put("ordre", rs.getInt("ordre"));
              row.put("code", rs.getString("code"));
              row.put("libelle", rs.getString("nom"));
              row.put("type_dossier", rs.getString("type_dossier"));
              row.put("statut", rs.getString("statut"));
              return row;
            },
            id);
    form.put("workflows", workflows);
    return form;
  }

  private Map<String, Object> mapForm(ResultSet rs, int rowNum) throws SQLException {
    Map<String, Object> row = new LinkedHashMap<>();
    row.put("id", rs.getLong("id"));
    row.put("code", rs.getString("code"));
    row.put("libelle", rs.getString("libelle"));
    row.put("description", rs.getString("description"));
    row.put("actif", rs.getBoolean("actif"));
    row.put("schema", parseJson(rs.getString("schema_json")));
    row.put("workflows_count", rs.getInt("workflows_count"));
    row.put("cree_le", rs.getObject("cree_le"));
    row.put("modifie_le", rs.getObject("modifie_le"));
    return row;
  }

  private Object parseJson(String raw) {
    if (raw == null || raw.isBlank()) return Map.of();
    try {
      JsonNode node = mapper.readTree(raw);
      return mapper.convertValue(node, Object.class);
    } catch (JsonProcessingException ex) {
      return Map.of();
    }
  }

  private String toJson(Object schema) {
    try {
      if (schema == null) return "{}";
      if (schema instanceof String s) {
        mapper.readTree(s);
        return s;
      }
      return mapper.writeValueAsString(schema);
    } catch (JsonProcessingException ex) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "schéma JSON invalide");
    }
  }

  private static String requireCode(String code) {
    if (code == null || code.isBlank()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "code requis");
    }
    return code.trim().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9_]+", "_");
  }

  private static String requireLabel(String libelle) {
    if (libelle == null || libelle.isBlank()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "libellé requis");
    }
    return libelle.trim();
  }

  private static String blankToNull(String value) {
    return value == null || value.isBlank() ? null : value.trim();
  }

  private static Long asLong(Object value) {
    if (value == null) return null;
    if (value instanceof Number n) return n.longValue();
    try {
      return Long.parseLong(String.valueOf(value));
    } catch (NumberFormatException ex) {
      return null;
    }
  }
}
