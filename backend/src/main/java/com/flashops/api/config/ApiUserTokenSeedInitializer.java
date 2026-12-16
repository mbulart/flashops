package com.flashops.api.config;

import com.flashops.api.auth.AccessTokenService;
import com.flashops.api.domain.JetonAccesApi;
import com.flashops.api.domain.Role;
import com.flashops.api.domain.Utilisateur;
import com.flashops.api.repository.JetonAccesApiRepository;
import com.flashops.api.repository.RoleRepository;
import com.flashops.api.repository.UtilisateurRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Seed : utilisateur Guy Piret (rôle API) + jeton opaque pour {@code POST /api/v1/external/agences}.
 */
@Component
@Order(28)
public class ApiUserTokenSeedInitializer implements ApplicationRunner {

  private static final Logger log = LoggerFactory.getLogger(ApiUserTokenSeedInitializer.class);

  static final String EMAIL = "guy.piret@flash.one";
  static final String FULL_NAME = "Guy Piret";
  static final String TOKEN_NAME = "Guy Piret — agences";
  /** Jeton fixe seed (SHA-256 stocké). À communiquer une fois au consommateur. */
  static final String PLAIN_TOKEN = "fo_atk_guy_piret_7c4e91a2b8d05f36e1a9c0d4b7f2e835";

  private final UtilisateurRepository utilisateurs;
  private final RoleRepository roles;
  private final JetonAccesApiRepository jetons;
  private final PasswordEncoder passwordEncoder;

  public ApiUserTokenSeedInitializer(
      UtilisateurRepository utilisateurs,
      RoleRepository roles,
      JetonAccesApiRepository jetons,
      PasswordEncoder passwordEncoder) {
    this.utilisateurs = utilisateurs;
    this.roles = roles;
    this.jetons = jetons;
    this.passwordEncoder = passwordEncoder;
  }

  @Override
  @Transactional
  public void run(ApplicationArguments args) {
    Role apiRole =
        roles
            .findByCode("API")
            .orElseThrow(() -> new IllegalStateException("Rôle API manquant (Flyway V43)"));

    Utilisateur user =
        utilisateurs
            .findByCourrielIgnoreCase(EMAIL)
            .orElseGet(
                () -> {
                  Utilisateur u = new Utilisateur();
                  u.setCourriel(EMAIL);
                  u.setNomComplet(FULL_NAME);
                  u.setRole(apiRole);
                  u.setActif(true);
                  u.setMotDePasseHash(passwordEncoder.encode(DirectorSeedInitializer.DEFAULT_PASSWORD));
                  u.setVersionSession(0L);
                  Utilisateur saved = utilisateurs.save(u);
                  log.info("Compte API créé : {} ({})", EMAIL, FULL_NAME);
                  return saved;
                });

    boolean changed = false;
    if (user.getRole() == null || !"API".equals(user.getRole().getCode())) {
      user.setRole(apiRole);
      changed = true;
    }
    if (!FULL_NAME.equals(user.getNomComplet())) {
      user.setNomComplet(FULL_NAME);
      changed = true;
    }
    if (!user.isActif()) {
      user.setActif(true);
      changed = true;
    }
    if (changed) {
      utilisateurs.save(user);
    }

    String hash = AccessTokenService.sha256(PLAIN_TOKEN);
    var existing = jetons.findByEmpreinteJetonAndRevoqueLeIsNullAndActifTrue(hash);
    if (existing.isPresent()) {
      JetonAccesApi cur = existing.get();
      if (cur.getSecretStocke() == null || cur.getSecretStocke().isBlank()) {
        cur.setSecretStocke(PLAIN_TOKEN);
        jetons.save(cur);
        log.info("Secret jeton Guy Piret rétabli pour copie SUPER_ADMIN");
      }
      return;
    }

    // Révoquer d'éventuels jetons homonymes puis (re)créer le seed connu.
    for (JetonAccesApi j : jetons.findAllByOrderByCreeLeDesc()) {
      if (j.getUtilisateur() != null
          && user.getId().equals(j.getUtilisateur().getId())
          && TOKEN_NAME.equalsIgnoreCase(j.getNom())
          && j.getRevoqueLe() == null) {
        j.setRevoqueLe(java.time.Instant.now());
        j.setActif(false);
        jetons.save(j);
      }
    }

    JetonAccesApi token = new JetonAccesApi();
    token.setNom(TOKEN_NAME);
    token.setUtilisateur(user);
    token.setEmpreinteJeton(hash);
    token.setSecretStocke(PLAIN_TOKEN);
    token.setPrefixe(PLAIN_TOKEN.substring(0, 12));
    token.setScopes("external.agences");
    token.setActif(true);
    token.setCreePar(user);
    jetons.save(token);
    log.warn(
        "Jeton API Guy Piret créé (à communiquer au consommateur) : prefix={}…",
        token.getPrefixe());
  }
}
