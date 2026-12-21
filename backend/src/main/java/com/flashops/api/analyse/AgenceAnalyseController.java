package com.flashops.api.analyse;

import com.flashops.api.admin.PermissionGuard;
import com.flashops.api.analyse.AgenceAnalyseDtos.AgenceBrief;
import com.flashops.api.analyse.AgenceAnalyseDtos.Croisement;
import com.flashops.api.analyse.AgenceAnalyseDtos.FluxPage;
import com.flashops.api.analyse.AgenceAnalyseDtos.Serie;
import com.flashops.api.analyse.AgenceAnalyseDtos.Synthese;
import com.flashops.api.analyse.AgenceAnalyseDtos.WalletPage;
import com.flashops.api.scope.UserDataScope;
import com.flashops.api.scope.UserDataScopeService;
import com.flashops.api.web.AuthSupport;
import java.time.LocalDate;
import java.util.List;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/analyse")
public class AgenceAnalyseController {

  private final AgenceAnalyseService service;
  private final PermissionGuard permissions;
  private final UserDataScopeService dataScope;

  public AgenceAnalyseController(
      AgenceAnalyseService service, PermissionGuard permissions, UserDataScopeService dataScope) {
    this.service = service;
    this.permissions = permissions;
    this.dataScope = dataScope;
  }

  @GetMapping("/agences")
  public List<AgenceBrief> search(
      @RequestParam(required = false, defaultValue = "") String q,
      @RequestParam(defaultValue = "20") int limit) {
    int userId = requireAccess();
    UserDataScope scope = dataScope.resolve(userId);
    return service.search(q, limit).stream().filter(a -> scope.allowsAgence(a.agenceId())).toList();
  }

  @GetMapping("/agence")
  public AgenceBrief resolve(@RequestParam String q) {
    int userId = requireAccess();
    AgenceBrief agence = service.resolve(q);
    dataScope.requireAgenceAccess(userId, agence.agenceId());
    return agence;
  }

  @GetMapping("/agence/{agenceId}/synthese")
  public Synthese synthese(
      @PathVariable int agenceId,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
    requireAgence(agenceId);
    return service.synthese(agenceId, from, to);
  }

  @GetMapping("/agence/{agenceId}/serie")
  public Serie serie(
      @PathVariable int agenceId,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
    requireAgence(agenceId);
    return service.serie(agenceId, from, to);
  }

  @GetMapping("/agence/{agenceId}/wallets")
  public WalletPage wallets(
      @PathVariable int agenceId,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    requireAgence(agenceId);
    return service.wallets(agenceId, from, to, page, size);
  }

  @GetMapping("/agence/{agenceId}/croisement")
  public Croisement croisement(
      @PathVariable int agenceId,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
    requireAgence(agenceId);
    return service.croisement(agenceId, from, to);
  }

  @GetMapping("/agence/{agenceId}/flux")
  public FluxPage flux(
      @PathVariable int agenceId,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
      @RequestParam(required = false) String afterDate,
      @RequestParam(required = false) Long afterId,
      @RequestParam(defaultValue = "40") int size) {
    requireAgence(agenceId);
    return service.flux(agenceId, from, to, afterDate, afterId, size);
  }

  private void requireAgence(int agenceId) {
    int userId = requireAccess();
    dataScope.requireAgenceAccess(userId, agenceId);
  }

  private int requireAccess() {
    int userId = AuthSupport.currentUserId();
    permissions.requireAny(userId, "dashboard.voir", "agences.lire", "transactions.lire");
    return userId;
  }
}
