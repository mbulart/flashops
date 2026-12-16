package com.flashops.api.auth;

import com.flashops.api.admin.PermissionGuard;
import com.flashops.api.domain.JetonAccesApi;
import com.flashops.api.domain.Utilisateur;
import com.flashops.api.repository.JetonAccesApiRepository;
import com.flashops.api.repository.UtilisateurRepository;
import com.flashops.api.web.dto.AdminDtos;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AccessTokenService {

  public static final String TOKEN_PREFIX = "fo_atk_";

  private final JetonAccesApiRepository jetons;
  private final UtilisateurRepository utilisateurs;
  private final PermissionGuard permissions;

  public AccessTokenService(
      JetonAccesApiRepository jetons,
      UtilisateurRepository utilisateurs,
      PermissionGuard permissions) {
    this.jetons = jetons;
    this.utilisateurs = utilisateurs;
    this.permissions = permissions;
  }

  public List<AdminDtos.AccessTokenRow> list(int actorId) {
    requireTokenAdmin(actorId);
    return jetons.findAllByOrderByCreeLeDesc().stream().map(this::toRow).toList();
  }

  @Transactional
  public AdminDtos.AccessTokenCreateResult create(int actorId, AdminDtos.AccessTokenInput body) {
    requireTokenAdmin(actorId);
    if (body == null || body.name() == null || body.name().isBlank()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "name required");
    }
    if (body.userId() == null || body.userId() <= 0) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "user_id required");
    }
    Utilisateur owner =
        utilisateurs
            .findWithRoleById(body.userId())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "user not found"));
    if (!owner.isActif()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "user inactive");
    }
    Utilisateur actor =
        utilisateurs
            .findWithRoleById(actorId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "unauthorized"));

    String plain = newPlainToken();
    String prefix = plain.substring(0, Math.min(12, plain.length()));
    String scopes = normalizeScopes(body.scopes());

    JetonAccesApi j = new JetonAccesApi();
    j.setNom(body.name().trim());
    j.setUtilisateur(owner);
    j.setEmpreinteJeton(sha256(plain));
    j.setSecretStocke(plain);
    j.setPrefixe(prefix);
    j.setScopes(scopes);
    j.setActif(body.isActive());
    j.setCreePar(actor);
    jetons.save(j);

    return new AdminDtos.AccessTokenCreateResult(toRow(j), plain);
  }

  /** Renvoie le secret stocké — SUPER_ADMIN uniquement (copie permanente). */
  public AdminDtos.AccessTokenSecret reveal(int actorId, long id) {
    requireTokenAdmin(actorId);
    JetonAccesApi j =
        jetons
            .findWithUserById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "token not found"));
    if (j.getRevoqueLe() != null || !j.isActif()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "token revoked");
    }
    String secret = j.getSecretStocke();
    if (secret == null || secret.isBlank()) {
      throw new ResponseStatusException(
          HttpStatus.GONE, "secret unavailable — recreate the token");
    }
    return new AdminDtos.AccessTokenSecret(j.getId(), secret);
  }

  @Transactional
  public AdminDtos.AccessTokenRow update(int actorId, long id, AdminDtos.AccessTokenInput body) {
    requireTokenAdmin(actorId);
    JetonAccesApi j =
        jetons
            .findWithUserById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "token not found"));
    if (j.getRevoqueLe() != null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "token revoked");
    }
    if (body != null && body.name() != null && !body.name().isBlank()) {
      j.setNom(body.name().trim());
    }
    if (body != null) {
      j.setActif(body.isActive());
      if (body.scopes() != null) {
        j.setScopes(normalizeScopes(body.scopes()));
      }
    }
    jetons.save(j);
    return toRow(j);
  }

  @Transactional
  public void revoke(int actorId, long id) {
    requireTokenAdmin(actorId);
    JetonAccesApi j =
        jetons
            .findWithUserById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "token not found"));
    if (j.getRevoqueLe() == null) {
      j.setRevoqueLe(Instant.now());
      j.setActif(false);
      jetons.save(j);
    }
  }

  /** Authentifie un Bearer opaque {@code fo_atk_…}. */
  @Transactional
  public Integer authenticateOpaque(String rawToken) {
    if (rawToken == null || !rawToken.startsWith(TOKEN_PREFIX)) {
      return null;
    }
    var opt = jetons.findByEmpreinteJetonAndRevoqueLeIsNullAndActifTrue(sha256(rawToken));
    if (opt.isEmpty()) {
      return null;
    }
    JetonAccesApi j = opt.get();
    if (j.getExpireLe() != null && j.getExpireLe().isBefore(Instant.now())) {
      return null;
    }
    Utilisateur u = j.getUtilisateur();
    if (u == null || !u.isActif()) {
      return null;
    }
    jetons.touchLastUsed(j.getId());
    return u.getId();
  }

  public boolean tokenHasScope(String rawToken, String scope) {
    if (rawToken == null || scope == null || scope.isBlank()) {
      return false;
    }
    var opt = jetons.findByEmpreinteJetonAndRevoqueLeIsNullAndActifTrue(sha256(rawToken));
    if (opt.isEmpty()) {
      return false;
    }
    return hasScope(opt.get().getScopes(), scope);
  }

  private void requireTokenAdmin(int actorId) {
    if (!permissions.isSuperAdmin(actorId)) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "super admin only");
    }
  }

  private AdminDtos.AccessTokenRow toRow(JetonAccesApi j) {
    Utilisateur u = j.getUtilisateur();
    AdminDtos.AccessTokenUserBrief user =
        u == null
            ? null
            : new AdminDtos.AccessTokenUserBrief(u.getId(), u.getCourriel(), u.getNomComplet());
    Integer createdBy = j.getCreePar() == null ? null : j.getCreePar().getId();
    boolean active = j.isActif() && j.getRevoqueLe() == null;
    boolean canCopy = active && j.getSecretStocke() != null && !j.getSecretStocke().isBlank();
    return new AdminDtos.AccessTokenRow(
        j.getId(),
        j.getNom(),
        j.getPrefixe(),
        user,
        j.getScopes(),
        active,
        canCopy,
        createdBy,
        j.getDerniereUtilisationLe(),
        j.getCreeLe(),
        j.getModifieLe());
  }

  static String normalizeScopes(String raw) {
    if (raw == null || raw.isBlank()) {
      return "external.agences";
    }
    String cleaned =
        String.join(
            ",",
            java.util.Arrays.stream(raw.split("[,;\\s]+"))
                .map(s -> s.trim().toLowerCase(Locale.ROOT))
                .filter(s -> !s.isEmpty())
                .distinct()
                .toList());
    return cleaned.isEmpty() ? "external.agences" : cleaned;
  }

  static boolean hasScope(String scopes, String needed) {
    if (scopes == null || needed == null) {
      return false;
    }
    String n = needed.trim().toLowerCase(Locale.ROOT);
    for (String part : scopes.split(",")) {
      if (n.equals(part.trim().toLowerCase(Locale.ROOT))) {
        return true;
      }
    }
    return false;
  }

  static String newPlainToken() {
    byte[] buf = new byte[24];
    new SecureRandom().nextBytes(buf);
    return TOKEN_PREFIX + HexFormat.of().formatHex(buf);
  }

  public static String sha256(String value) {
    try {
      MessageDigest md = MessageDigest.getInstance("SHA-256");
      byte[] digest = md.digest(value.getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(digest);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }
}
