package com.flashops.api.workflow;

import com.flashops.api.web.dto.WorkflowDtos;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class WorkflowService {
  private final WorkflowRepository workflows;
  private final WorkflowStudioRepository studio;

  public WorkflowService(WorkflowRepository workflows, WorkflowStudioRepository studio) {
    this.workflows = workflows;
    this.studio = studio;
  }

  public List<WorkflowDtos.Definition> definitions(int userId) {
    requireAny(userId, "workflow.lire", "workflow.admin");
    return workflows.definitions();
  }

  @Transactional
  public WorkflowDtos.Definition update(
      long id, int userId, WorkflowDtos.DefinitionUpdate body) {
    requireAny(userId, "workflow.admin", "onboarding.admin");
    workflows.updateDefinition(id, body);
    return workflows.definitions().stream()
        .filter(item -> item.id() == id)
        .findFirst()
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
  }

  public WorkflowDtos.Studio studio(int userId) {
    requireAny(userId, "workflow.lire", "workflow.admin", "onboarding.admin");
    return studio.studio();
  }

  @Transactional
  public WorkflowDtos.Studio createWorkflow(int userId, WorkflowDtos.WorkflowInput body) {
    requireDesigner(userId);
    return studio.createWorkflow(body);
  }

  @Transactional
  public WorkflowDtos.Studio updateWorkflow(long id, int userId, WorkflowDtos.WorkflowInput body) {
    requireDesigner(userId);
    return studio.updateWorkflow(id, body);
  }

  @Transactional
  public WorkflowDtos.Studio createStep(long id, int userId, WorkflowDtos.StepInput body) {
    requireDesigner(userId);
    return studio.createStep(id, body);
  }

  @Transactional
  public WorkflowDtos.Studio updateStep(long id, int userId, WorkflowDtos.StepInput body) {
    requireDesigner(userId);
    return studio.updateStep(id, body);
  }

  @Transactional
  public WorkflowDtos.Studio deactivateStep(long id, int userId) {
    requireDesigner(userId);
    return studio.deactivateStep(id);
  }

  @Transactional
  public WorkflowDtos.Studio reorder(long id, int userId, WorkflowDtos.ReorderInput body) {
    requireDesigner(userId);
    return studio.reorder(id, body == null ? List.of() : body.codes());
  }

  @Transactional
  public WorkflowDtos.Studio createAction(long stepId, int userId, WorkflowDtos.ActionInput body) {
    requireDesigner(userId);
    return studio.saveAction(null, stepId, body);
  }

  @Transactional
  public WorkflowDtos.Studio updateAction(long id, int userId, WorkflowDtos.ActionInput body) {
    requireDesigner(userId);
    return studio.saveAction(id, null, body);
  }

  @Transactional
  public WorkflowDtos.Studio deactivateAction(long id, int userId) {
    requireDesigner(userId);
    return studio.deactivateAction(id);
  }

  private void requireDesigner(int userId) {
    requireAny(userId, "workflow.admin", "onboarding.admin");
  }

  private void requireAny(int userId, String... expected) {
    WorkflowRepository.UserAccess access = workflows.access(userId);
    if ("SUPER_ADMIN".equals(access.role())) return;
    for (String permission : expected) {
      if (access.permissions().contains(permission)) return;
    }
    throw new ResponseStatusException(HttpStatus.FORBIDDEN, "insufficient permissions");
  }
}
