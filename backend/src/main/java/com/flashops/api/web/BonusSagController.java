package com.flashops.api.web;

import com.flashops.api.admin.PermissionGuard;
import com.flashops.api.bonus.BonusSagService;
import com.flashops.api.scope.UserDataScope;
import com.flashops.api.scope.UserDataScopeService;
import com.flashops.api.web.dto.BonusSagDtos;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/bonus-sag")
public class BonusSagController {

  private final BonusSagService bonusSag;
  private final PermissionGuard permissions;
  private final UserDataScopeService dataScope;

  public BonusSagController(
      BonusSagService bonusSag, PermissionGuard permissions, UserDataScopeService dataScope) {
    this.bonusSag = bonusSag;
    this.permissions = permissions;
    this.dataScope = dataScope;
  }

  @GetMapping("/calcul")
  public Map<String, BonusSagDtos.BonusSagResult> calcul(
      @RequestParam("from") String from,
      @RequestParam("to") String to,
      @RequestParam(value = "produit_id", required = false) List<Integer> produitIds) {
    int userId = AuthSupport.currentUserId();
    permissions.requireAny(userId, "dashboard.voir", "agences.lire");
    UserDataScope scope = dataScope.resolve(userId);
    List<Integer> restrict =
        scope.unrestricted() ? null : scope.intersectAgences(List.of());
    return Map.of("data", bonusSag.calcul(from, to, produitIds, restrict));
  }
}
