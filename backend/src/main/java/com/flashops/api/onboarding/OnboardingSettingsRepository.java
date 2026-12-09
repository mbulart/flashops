package com.flashops.api.onboarding;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class OnboardingSettingsRepository {
  private final JdbcTemplate jdbc;

  public OnboardingSettingsRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public boolean mailChaqueEtape() {
    Boolean value =
        jdbc.query(
                "SELECT mail_chaque_etape FROM onboarding.reglages WHERE id=1",
                (rs, n) -> rs.getBoolean(1))
            .stream()
            .findFirst()
            .orElse(Boolean.TRUE);
    return Boolean.TRUE.equals(value);
  }

  public Long formulaireActifId() {
    return jdbc.query(
            "SELECT formulaire_actif_id FROM onboarding.reglages WHERE id=1",
            (rs, n) -> (Long) rs.getObject(1))
        .stream()
        .findFirst()
        .orElse(null);
  }

  public Map<String, Object> get() {
    return jdbc.query(
            """
            SELECT r.mail_chaque_etape, r.formulaire_actif_id, r.modifie_le,
              f.code AS formulaire_code, f.libelle AS formulaire_libelle
            FROM onboarding.reglages r
            LEFT JOIN onboarding.formulaires f ON f.id = r.formulaire_actif_id
            WHERE r.id = 1
            """,
            (rs, n) -> {
              Map<String, Object> row = new HashMap<>();
              row.put("mail_chaque_etape", rs.getBoolean("mail_chaque_etape"));
              row.put("formulaire_actif_id", rs.getObject("formulaire_actif_id"));
              row.put("formulaire_code", rs.getString("formulaire_code"));
              row.put("formulaire_libelle", rs.getString("formulaire_libelle"));
              row.put("modifie_le", rs.getObject("modifie_le"));
              return row;
            })
        .stream()
        .findFirst()
        .orElseGet(
            () -> {
              Map<String, Object> fallback = new HashMap<>();
              fallback.put("mail_chaque_etape", true);
              return fallback;
            });
  }

  public Map<String, Object> update(Boolean mailChaqueEtape, Long formulaireActifId) {
    Boolean currentMail = mailChaqueEtape();
    Long currentForm = formulaireActifId();
    boolean mail = mailChaqueEtape == null ? Boolean.TRUE.equals(currentMail) : mailChaqueEtape;
    Long form = formulaireActifId != null ? formulaireActifId : currentForm;
    jdbc.update(
        """
        INSERT INTO onboarding.reglages (id, mail_chaque_etape, formulaire_actif_id, modifie_le)
        VALUES (1, ?, ?, NOW())
        ON CONFLICT (id) DO UPDATE SET
          mail_chaque_etape = EXCLUDED.mail_chaque_etape,
          formulaire_actif_id = EXCLUDED.formulaire_actif_id,
          modifie_le = NOW()
        """,
        mail,
        form);
    return get();
  }

  public String principalWorkflowCode() {
    Long formId = formulaireActifId();
    if (formId == null) return "CANDIDATURE_SAG";
    List<String> codes =
        jdbc.query(
            """
            SELECT d.code
            FROM onboarding.formulaire_workflows fw
            JOIN workflow.definitions d ON d.id = fw.workflow_definition_id
            WHERE fw.formulaire_id = ?
            ORDER BY fw.principal DESC, fw.ordre, fw.workflow_definition_id
            LIMIT 1
            """,
            (rs, n) -> rs.getString(1),
            formId);
    return codes.isEmpty() ? "CANDIDATURE_SAG" : codes.get(0);
  }
}
