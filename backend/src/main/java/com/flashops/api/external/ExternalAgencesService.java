package com.flashops.api.external;

import com.flashops.api.admin.PermissionGuard;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ExternalAgencesService {

  private final ExternalAgencesRepository repository;
  private final PermissionGuard permissions;

  public ExternalAgencesService(ExternalAgencesRepository repository, PermissionGuard permissions) {
    this.repository = repository;
    this.permissions = permissions;
  }

  public List<ExternalAgencesDtos.AgenceActiviteRow> listActives(
      int userId, ExternalAgencesDtos.AgencesActiviteRequest body) {
    permissions.require(userId, "api.external.agences");
    if (body == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "body required");
    }
    Integer mois = body.mois();
    Integer annee = body.annee();
    if (mois == null || mois < 1 || mois > 12) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "mois must be 1..12");
    }
    if (annee == null || annee < 1990 || annee > 2100) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "annee invalid");
    }

    List<Integer> produitIds = resolveProduitIds(body.produitIds());
    if (produitIds.isEmpty()) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "aucun produit WU/MoneyGram/RIA trouvé");
    }

    LocalDate monthStart = LocalDate.of(annee, mois, 1);
    List<String> categories = parseCategories(body.categorie());
    return repository.listActives(monthStart, categories, produitIds);
  }

  private List<Integer> resolveProduitIds(List<Integer> requested) {
    if (requested != null && !requested.isEmpty()) {
      return requested.stream().filter(id -> id != null && id > 0).distinct().toList();
    }
    return repository.defaultTransfertProduitIds();
  }

  @SuppressWarnings("unchecked")
  private static List<String> parseCategories(Object raw) {
    if (raw == null) {
      return List.of();
    }
    List<String> out = new ArrayList<>();
    if (raw instanceof String s) {
      if (!s.isBlank()) {
        for (String part : s.split("[,;|]")) {
          if (part != null && !part.isBlank()) {
            out.add(part.trim());
          }
        }
      }
    } else if (raw instanceof Collection<?> col) {
      for (Object item : col) {
        if (item != null && !String.valueOf(item).isBlank()) {
          out.add(String.valueOf(item).trim());
        }
      }
    } else {
      String s = String.valueOf(raw).trim();
      if (!s.isEmpty() && !"null".equalsIgnoreCase(s)) {
        out.add(s);
      }
    }
    return out.stream()
        .map(s -> s.toLowerCase(Locale.ROOT))
        .distinct()
        .toList();
  }
}
