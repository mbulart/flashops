package com.flashops.api.workflow;

import com.flashops.api.onboarding.OnboardingMailService;
import com.flashops.api.onboarding.OnboardingRepository;
import com.flashops.api.onboarding.OnboardingSettingsRepository;
import com.flashops.api.web.dto.OnboardingDtos;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class WorkflowEngine {
  private final WorkflowRepository workflows;
  private final OnboardingRepository onboarding;
  private final OnboardingSettingsRepository settings;

  public WorkflowEngine(
      WorkflowRepository workflows,
      OnboardingRepository onboarding,
      OnboardingSettingsRepository settings) {
    this.workflows = workflows;
    this.onboarding = onboarding;
    this.settings = settings;
  }

  @Transactional
  public void submit(long candidatureId) {
    OnboardingDtos.Candidature candidature = onboarding.get(candidatureId, false, true);
    String workflowCode = settings.principalWorkflowCode();
    WorkflowRepository.Version version = workflows.activeVersion(workflowCode);
    onboarding.markSubmitted(candidatureId);
    long instanceId =
        workflows.createInstance(version, candidatureId, candidature.reference());
    WorkflowRepository.Transition transition;
    try {
      transition = workflows.transition(version.id(), version.startNodeId(), "SOUMETTRE");
    } catch (ResponseStatusException ex) {
      transition = workflows.firstOutgoing(version.id(), version.startNodeId());
    }
    workflows.move(instanceId, transition);
    workflows.openTask(instanceId, transition.destinationId());
    workflows.log(instanceId, null, transition, version.startNodeId(), null, null);
    onboarding.updateStatus(candidatureId, "en_cours");
  }

  @Transactional
  public ActOutcome act(long taskId, int userId, OnboardingDtos.TaskActionInput input) {
    if (input == null || input.action() == null || input.action().isBlank()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "action requise");
    }
    WorkflowRepository.TaskContext task = workflows.lockOpenTask(taskId);
    WorkflowRepository.Transition transition =
        workflows.transition(task.versionId(), task.currentNodeId(), input.action());
    requireActor(userId, transition);
    if (transition.commentRequired()
        && (input.commentaire() == null || input.commentaire().isBlank())) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "un commentaire ou un motif est requis");
    }
    if (transition.documentsRequired()) {
      var missing = onboarding.missingValidatedDocuments(task.candidatureId());
      if (!missing.isEmpty()) {
        throw new ResponseStatusException(
            HttpStatus.CONFLICT,
            "Transition impossible : documents obligatoires non validés — " + String.join(", ", missing));
      }
    }

    boolean stay = "note".equalsIgnoreCase(transition.typeAction())
        || transition.destinationId() == task.currentNodeId();
    if (!stay) {
      workflows.closeTask(taskId, userId);
      workflows.move(task.instanceId(), transition);
      if (isTaskNode(transition.destinationType())) {
        workflows.openTask(task.instanceId(), transition.destinationId());
      }
      switch (transition.destinationType()) {
        case "fin_ok" -> onboarding.updateStatus(task.candidatureId(), "approuvee");
        case "fin_ko" -> onboarding.updateStatus(task.candidatureId(), "rejetee");
        case "attente" -> onboarding.updateStatus(task.candidatureId(), "complement");
        default -> onboarding.updateStatus(task.candidatureId(), "en_cours");
      }
    }
    workflows.log(task.instanceId(), taskId, transition, task.currentNodeId(), userId,
        input.commentaire());
    String note = null;
    if (transition.commentRequired()
        && input.commentaire() != null
        && !input.commentaire().isBlank()) {
      note = input.commentaire().trim();
    }
    boolean shouldNotify = transition.shouldNotify() && !"note".equalsIgnoreCase(transition.typeAction());
    return new ActOutcome(task.candidatureId(), note, shouldNotify);
  }

  public record ActOutcome(long candidatureId, String noteDemandeur, boolean shouldNotify) {}

  private void requireActor(int userId, WorkflowRepository.Transition transition) {
    WorkflowRepository.UserAccess access = workflows.access(userId);
    String email = access.email() == null ? "" : access.email().trim();
    if ("SUPER_ADMIN".equals(access.role())
        || OnboardingMailService.PROCESSOR_EMAIL.equalsIgnoreCase(email)) {
      return;
    }
    String roles = transition.roles();
    if (roles != null) {
      for (String role : roles.split(",")) {
        if (role.trim().equalsIgnoreCase(access.role())) return;
      }
    }
    throw new ResponseStatusException(
        HttpStatus.FORBIDDEN, "vous n'êtes pas autorisé à exécuter cette action");
  }

  private static boolean isTaskNode(String type) {
    return "etape".equals(type) || "decision".equals(type) || "attente".equals(type);
  }
}
