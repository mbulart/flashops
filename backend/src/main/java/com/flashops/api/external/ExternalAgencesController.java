package com.flashops.api.external;

import com.flashops.api.web.AuthSupport;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/external")
public class ExternalAgencesController {

  private final ExternalAgencesService service;

  public ExternalAgencesController(ExternalAgencesService service) {
    this.service = service;
  }

  /**
   * Liste des agences actives sur un mois/année pour des produits donnés (défaut WU/MG/RIA
   * envois+retraits). Auth : JWT session ou jeton API {@code fo_atk_…}.
   */
  @PostMapping("/agences")
  public Map<String, List<ExternalAgencesDtos.AgenceActiviteRow>> listAgences(
      @RequestBody ExternalAgencesDtos.AgencesActiviteRequest body) {
    int userId = AuthSupport.currentUserId();
    return Map.of("data", service.listActives(userId, body));
  }
}
