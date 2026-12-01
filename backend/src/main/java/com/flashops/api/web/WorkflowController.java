package com.flashops.api.web;

import com.flashops.api.web.dto.WorkflowDtos;
import com.flashops.api.workflow.WorkflowService;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/workflow")
public class WorkflowController {
  private final WorkflowService workflows;

  public WorkflowController(WorkflowService workflows) {
    this.workflows = workflows;
  }

  @GetMapping("/definitions")
  public Map<String, List<WorkflowDtos.Definition>> definitions() {
    return Map.of("data", workflows.definitions(AuthSupport.currentUserId()));
  }

  @PutMapping("/definitions/{id}")
  public Map<String, WorkflowDtos.Definition> update(
      @PathVariable long id, @RequestBody WorkflowDtos.DefinitionUpdate body) {
    return Map.of("data", workflows.update(id, AuthSupport.currentUserId(), body));
  }

  @GetMapping("/studio")
  public Map<String, WorkflowDtos.Studio> studio() {
    return Map.of("data", workflows.studio(AuthSupport.currentUserId()));
  }

  @PostMapping("/definitions")
  public Map<String, WorkflowDtos.Studio> create(@RequestBody WorkflowDtos.WorkflowInput body) {
    return Map.of("data", workflows.createWorkflow(AuthSupport.currentUserId(), body));
  }

  @PutMapping("/definitions/{id}/fiche")
  public Map<String, WorkflowDtos.Studio> updateFiche(
      @PathVariable long id, @RequestBody WorkflowDtos.WorkflowInput body) {
    return Map.of("data", workflows.updateWorkflow(id, AuthSupport.currentUserId(), body));
  }

  @PostMapping("/definitions/{id}/etapes")
  public Map<String, WorkflowDtos.Studio> createStep(
      @PathVariable long id, @RequestBody WorkflowDtos.StepInput body) {
    return Map.of("data", workflows.createStep(id, AuthSupport.currentUserId(), body));
  }

  @PutMapping("/etapes/{id}")
  public Map<String, WorkflowDtos.Studio> updateStep(
      @PathVariable long id, @RequestBody WorkflowDtos.StepInput body) {
    return Map.of("data", workflows.updateStep(id, AuthSupport.currentUserId(), body));
  }

  @DeleteMapping("/etapes/{id}")
  public Map<String, WorkflowDtos.Studio> deactivateStep(@PathVariable long id) {
    return Map.of("data", workflows.deactivateStep(id, AuthSupport.currentUserId()));
  }

  @PostMapping("/definitions/{id}/ordre")
  public Map<String, WorkflowDtos.Studio> reorder(
      @PathVariable long id, @RequestBody WorkflowDtos.ReorderInput body) {
    return Map.of("data", workflows.reorder(id, AuthSupport.currentUserId(), body));
  }

  @PostMapping("/etapes/{id}/actions")
  public Map<String, WorkflowDtos.Studio> createAction(
      @PathVariable long id, @RequestBody WorkflowDtos.ActionInput body) {
    return Map.of("data", workflows.createAction(id, AuthSupport.currentUserId(), body));
  }

  @PutMapping("/actions/{id}")
  public Map<String, WorkflowDtos.Studio> updateAction(
      @PathVariable long id, @RequestBody WorkflowDtos.ActionInput body) {
    return Map.of("data", workflows.updateAction(id, AuthSupport.currentUserId(), body));
  }

  @DeleteMapping("/actions/{id}")
  public Map<String, WorkflowDtos.Studio> deactivateAction(@PathVariable long id) {
    return Map.of("data", workflows.deactivateAction(id, AuthSupport.currentUserId()));
  }
}
