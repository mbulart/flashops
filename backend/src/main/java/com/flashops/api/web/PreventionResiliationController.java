package com.flashops.api.web;

import com.flashops.api.admin.PermissionGuard;
import com.flashops.api.prevention.PreventionResiliationService;
import com.flashops.api.scope.UserDataScope;
import com.flashops.api.scope.UserDataScopeService;
import com.flashops.api.web.dto.PreventionResiliationDtos;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/prevention-resiliation")
public class PreventionResiliationController {

  private final PreventionResiliationService prevention;
  private final PermissionGuard permissions;
  private final UserDataScopeService dataScope;

  public PreventionResiliationController(
      PreventionResiliationService prevention,
      PermissionGuard permissions,
      UserDataScopeService dataScope) {
    this.prevention = prevention;
    this.permissions = permissions;
    this.dataScope = dataScope;
  }

  @GetMapping
  public Map<String, PreventionResiliationDtos.Listes> listes() {
    int userId = AuthSupport.currentUserId();
    permissions.require(userId, "prevention.resiliation.lire");
    UserDataScope scope = dataScope.resolve(userId);
    List<Integer> restrict = scope.unrestricted() ? null : scope.intersectAgences(List.of());
    return Map.of("data", prevention.listes(restrict));
  }
}
