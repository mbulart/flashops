package com.flashops.api.web;

import com.flashops.api.admin.PermissionGuard;
import com.flashops.api.onboarding.OnboardingService;
import com.flashops.api.web.dto.OnboardingDtos;
import com.flashops.api.web.dto.WorkflowDtos;
import java.util.List;
import java.util.Map;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/onboarding")
public class OnboardingController {
  private final OnboardingService onboarding;
  private final PermissionGuard permissions;

  public OnboardingController(OnboardingService onboarding, PermissionGuard permissions) {
    this.onboarding = onboarding;
    this.permissions = permissions;
  }

  @GetMapping("/candidatures")
  public Map<String, OnboardingDtos.CandidaturePage> list(
      @RequestParam(required = false) String q,
      @RequestParam(required = false) String statut,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "25") int size) {
    permissions.require(AuthSupport.currentUserId(), "onboarding.candidatures.lire");
    return Map.of("data", onboarding.list(q, statut, page, size));
  }

  @GetMapping("/candidatures/non-traitees")
  public Map<String, OnboardingDtos.DemandesNonTraitees> untreated() {
    permissions.require(AuthSupport.currentUserId(), "onboarding.candidatures.lire");
    return Map.of("data", onboarding.untreated());
  }

  @GetMapping("/candidatures/{id}")
  public Map<String, OnboardingDtos.Candidature> detail(@PathVariable long id) {
    permissions.require(AuthSupport.currentUserId(), "onboarding.candidatures.lire");
    return Map.of("data", onboarding.detail(id));
  }

  @GetMapping("/candidatures/{id}/documents/{typeCode}/fichier")
  public ResponseEntity<Resource> document(
      @PathVariable long id, @PathVariable String typeCode) {
    permissions.require(AuthSupport.currentUserId(), "onboarding.candidatures.lire");
    OnboardingService.StoredFile file = onboarding.openStaffDocument(id, typeCode);
    String filename = file.filename().replace("\"", "");
    return ResponseEntity.ok()
        .contentType(MediaType.parseMediaType(file.contentType()))
        .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + filename + "\"")
        .body(new FileSystemResource(file.path()));
  }

  @DeleteMapping("/candidatures/{id}")
  public Map<String, Object> delete(@PathVariable long id) {
    int userId = AuthSupport.currentUserId();
    if (!permissions.isSuperAdmin(userId)) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "réservé au SUPER_ADMIN");
    }
    onboarding.delete(id);
    return Map.of("ok", true);
  }

  @GetMapping("/taches")
  public Map<String, List<OnboardingDtos.Task>> tasks() {
    int userId = AuthSupport.currentUserId();
    permissions.require(userId, "onboarding.taches.lire");
    return Map.of("data", onboarding.tasks(userId));
  }

  @PostMapping("/taches/{id}/actions")
  public Map<String, OnboardingDtos.Candidature> act(
      @PathVariable long id, @RequestBody OnboardingDtos.TaskActionInput body) {
    int userId = AuthSupport.currentUserId();
    permissions.require(userId, "onboarding.taches.agir");
    return Map.of("data", onboarding.act(id, userId, body));
  }

  @PostMapping("/candidatures/{id}/actions")
  public Map<String, OnboardingDtos.Candidature> actOnCandidature(
      @PathVariable long id, @RequestBody OnboardingDtos.TaskActionInput body) {
    int userId = AuthSupport.currentUserId();
    permissions.require(userId, "onboarding.taches.agir");
    return Map.of("data", onboarding.actOnCandidature(id, userId, body));
  }

  @PostMapping("/candidatures/{id}/documents/{typeCode}/decision")
  public Map<String, OnboardingDtos.Candidature> decideDocument(
      @PathVariable long id,
      @PathVariable String typeCode,
      @RequestBody WorkflowDtos.DocumentDecision body) {
    int userId = AuthSupport.currentUserId();
    permissions.require(userId, "onboarding.taches.agir");
    return Map.of("data", onboarding.decideDocument(
        id, typeCode, userId,
        body == null ? null : body.decision(),
        body == null ? null : body.commentaire()));
  }

  @PutMapping("/candidatures/{id}/documents/{typeCode}/valeur")
  public Map<String, OnboardingDtos.Candidature> saveDocumentValeur(
      @PathVariable long id,
      @PathVariable String typeCode,
      @RequestBody(required = false) Map<String, String> body) {
    int userId = AuthSupport.currentUserId();
    permissions.require(userId, "onboarding.taches.agir");
    String valeur = body == null ? null : body.get("valeur");
    return Map.of("data", onboarding.saveDocumentValeur(id, typeCode, valeur));
  }

  @GetMapping("/reglages")
  public Map<String, Object> settings() {
    permissions.requireAny(
        AuthSupport.currentUserId(), "onboarding.admin", "workflow.admin");
    return Map.of("data", onboarding.settings());
  }

  @PutMapping("/reglages")
  public Map<String, Object> updateSettings(@RequestBody(required = false) Map<String, Object> body) {
    permissions.requireAny(
        AuthSupport.currentUserId(), "onboarding.admin", "workflow.admin");
    Boolean mail =
        body == null || body.get("mail_chaque_etape") == null
            ? null
            : Boolean.valueOf(String.valueOf(body.get("mail_chaque_etape")));
    Long formId = null;
    if (body != null && body.get("formulaire_actif_id") != null) {
      formId = Long.valueOf(String.valueOf(body.get("formulaire_actif_id")));
    }
    return Map.of("data", onboarding.updateSettings(mail, formId));
  }

  @GetMapping("/formulaires")
  public Map<String, Object> listForms() {
    permissions.requireAny(
        AuthSupport.currentUserId(), "onboarding.admin", "workflow.admin");
    return Map.of("data", onboarding.listForms());
  }

  @GetMapping("/formulaires/{id}")
  public Map<String, Object> getForm(@PathVariable long id) {
    permissions.requireAny(
        AuthSupport.currentUserId(), "onboarding.admin", "workflow.admin");
    return Map.of("data", onboarding.getForm(id));
  }

  @PostMapping("/formulaires")
  public Map<String, Object> createForm(@RequestBody Map<String, Object> body) {
    permissions.requireAny(
        AuthSupport.currentUserId(), "onboarding.admin", "workflow.admin");
    return Map.of(
        "data",
        onboarding.saveForm(
            null,
            str(body, "code"),
            str(body, "libelle"),
            str(body, "description"),
            bool(body, "actif"),
            body.get("schema")));
  }

  @PutMapping("/formulaires/{id}")
  public Map<String, Object> updateForm(
      @PathVariable long id, @RequestBody Map<String, Object> body) {
    permissions.requireAny(
        AuthSupport.currentUserId(), "onboarding.admin", "workflow.admin");
    return Map.of(
        "data",
        onboarding.saveForm(
            id,
            str(body, "code"),
            str(body, "libelle"),
            str(body, "description"),
            bool(body, "actif"),
            body.get("schema")));
  }

  @PutMapping("/formulaires/{id}/workflows")
  public Map<String, Object> attachWorkflows(
      @PathVariable long id, @RequestBody Map<String, Object> body) {
    permissions.requireAny(
        AuthSupport.currentUserId(), "onboarding.admin", "workflow.admin");
    @SuppressWarnings("unchecked")
    List<Map<String, Object>> workflows =
        body == null || body.get("workflows") == null
            ? List.of()
            : (List<Map<String, Object>>) body.get("workflows");
    return Map.of("data", onboarding.attachFormWorkflows(id, workflows));
  }

  private static String str(Map<String, Object> body, String key) {
    if (body == null || body.get(key) == null) return null;
    return String.valueOf(body.get(key));
  }

  private static Boolean bool(Map<String, Object> body, String key) {
    if (body == null || body.get(key) == null) return null;
    return Boolean.valueOf(String.valueOf(body.get(key)));
  }
}
