package com.flashops.api.agences;

import com.flashops.api.web.dto.AgenceAdminDtos.AgenceAdminInput;
import com.flashops.api.web.dto.AgenceAdminDtos.AgenceAdminPage;
import com.flashops.api.web.dto.AgenceAdminDtos.AgenceAdminRow;
import com.flashops.api.web.dto.AgenceAdminDtos.GroupeSagOption;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AgenceAdminService {

  private final AgenceAdminRepository repo;

  public AgenceAdminService(AgenceAdminRepository repo) {
    this.repo = repo;
  }

  public AgenceAdminPage list(AgenceAdminQuery q) {
    return repo.list(q);
  }

  public List<AgenceAdminRow> export(AgenceAdminQuery q) {
    return repo.listForExport(q);
  }

  public AgenceAdminRow get(int agenceId) {
    return repo.findById(agenceId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Agence introuvable"));
  }

  public AgenceAdminRow create(AgenceAdminInput body) {
    validateParent(body.parentAgenceId(), null);
    validateGroupeSag(body.groupeSagId());
    validateResponsableZone(body.responsableZoneId());
    int id = repo.create(body);
    return get(id);
  }

  public AgenceAdminRow update(int agenceId, AgenceAdminInput body) {
    validateParent(body.parentAgenceId(), agenceId);
    validateGroupeSag(body.groupeSagId());
    validateResponsableZone(body.responsableZoneId());
    if (!repo.update(agenceId, body)) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Agence introuvable");
    }
    return get(agenceId);
  }

  public List<String> categories() {
    return repo.listCategories();
  }

  public List<com.flashops.api.web.dto.AgenceAdminDtos.ProduitOption> produits() {
    return repo.listProduits();
  }

  public List<GroupeSagOption> groupesSag() {
    return repo.listGroupesSag();
  }

  private void validateParent(Integer parentId, Integer selfId) {
    if (parentId == null || parentId <= 0) return;
    if (selfId != null && parentId.equals(selfId)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Une agence ne peut pas être sa propre mère");
    }
    repo.findById(parentId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Agence mère introuvable"));
  }

  private void validateGroupeSag(Integer groupeSagId) {
    if (groupeSagId == null || groupeSagId <= 0) return;
    if (!repo.groupeSagExists(groupeSagId)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Groupe SAG introuvable");
    }
  }

  private void validateResponsableZone(Integer responsableZoneId) {
    if (responsableZoneId == null || responsableZoneId <= 0) return;
    if (!repo.responsableZoneExists(responsableZoneId)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Responsable de zone introuvable");
    }
  }
}
