package com.flashops.api.web;

import com.flashops.api.admin.PermissionGuard;
import com.flashops.api.onboarding.VitrineService;
import com.flashops.api.web.dto.VitrineDtos;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/onboarding/vitrine")
public class VitrineAdminController {
  private final VitrineService vitrine;
  private final PermissionGuard permissions;

  public VitrineAdminController(VitrineService vitrine, PermissionGuard permissions) {
    this.vitrine = vitrine;
    this.permissions = permissions;
  }

  @GetMapping
  public Map<String, List<VitrineDtos.Produit>> list() {
    permissions.require(AuthSupport.currentUserId(), "auth.parametres.lire");
    return Map.of("data", vitrine.tous());
  }

  @PostMapping
  public Map<String, VitrineDtos.Produit> create(@RequestBody VitrineDtos.Saisie body) {
    permissions.require(AuthSupport.currentUserId(), "auth.parametres.ecrire");
    return Map.of("data", vitrine.creer(body));
  }

  @PutMapping("/{id}")
  public Map<String, VitrineDtos.Produit> update(
      @PathVariable long id, @RequestBody VitrineDtos.Saisie body) {
    permissions.require(AuthSupport.currentUserId(), "auth.parametres.ecrire");
    return Map.of("data", vitrine.modifier(id, body));
  }

  @PostMapping("/{id}/image")
  public Map<String, VitrineDtos.Produit> image(
      @PathVariable long id, @RequestPart("file") MultipartFile file) {
    permissions.require(AuthSupport.currentUserId(), "auth.parametres.ecrire");
    return Map.of("data", vitrine.remplacerImage(id, file));
  }

  @DeleteMapping("/{id}/image")
  public Map<String, VitrineDtos.Produit> resetImage(@PathVariable long id) {
    permissions.require(AuthSupport.currentUserId(), "auth.parametres.ecrire");
    return Map.of("data", vitrine.retirerImage(id));
  }

  @DeleteMapping("/{id}")
  public Map<String, Object> delete(@PathVariable long id) {
    permissions.require(AuthSupport.currentUserId(), "auth.parametres.ecrire");
    vitrine.supprimer(id);
    return Map.of("ok", true);
  }
}
