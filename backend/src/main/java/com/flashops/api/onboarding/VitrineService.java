package com.flashops.api.onboarding;

import com.flashops.api.web.dto.VitrineDtos;
import java.io.IOException;
import java.nio.file.Path;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Service
public class VitrineService {
  private static final long MAX_BYTES = 2L * 1024 * 1024;
  private static final Set<String> EXTENSIONS = Set.of("svg", "png", "jpg", "jpeg", "webp", "gif");

  private final JdbcTemplate jdbc;
  private final VitrineStorage storage;

  public VitrineService(JdbcTemplate jdbc, VitrineStorage storage) {
    this.jdbc = jdbc;
    this.storage = storage;
  }

  public List<VitrineDtos.Produit> publics() {
    return jdbc.query(
        """
        SELECT id, code, libelle, description, service, image_defaut, image_personnalisee,
               colonne, ordre, actif, modifie_le
        FROM onboarding.vitrine_produits
        WHERE actif
        ORDER BY colonne, ordre, libelle
        """,
        (rs, n) -> map(rs, false));
  }

  public List<VitrineDtos.Produit> tous() {
    return jdbc.query(
        """
        SELECT id, code, libelle, description, service, image_defaut, image_personnalisee,
               colonne, ordre, actif, modifie_le
        FROM onboarding.vitrine_produits
        ORDER BY colonne, ordre, libelle
        """,
        (rs, n) -> map(rs, true));
  }

  public Path image(long id) {
    String relative =
        jdbc.query(
                "SELECT image_personnalisee FROM onboarding.vitrine_produits WHERE id=?",
                (rs, n) -> rs.getString(1),
                id)
            .stream()
            .findFirst()
            .orElse(null);
    return storage
        .resolve(relative)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "image introuvable"));
  }

  @Transactional
  public VitrineDtos.Produit creer(VitrineDtos.Saisie saisie) {
    String libelle = requis(saisie == null ? null : saisie.libelle(), "libellé requis");
    String code = codeLibre(slug(libelle));
    int colonne = saisie.colonne() == null ? prochaineColonne() : borneColonne(saisie.colonne());
    int ordre = saisie.ordre() == null ? prochainOrdre(colonne) : saisie.ordre();
    Long id =
        jdbc.queryForObject(
            """
            INSERT INTO onboarding.vitrine_produits
              (code, libelle, description, service, image_defaut, colonne, ordre)
            VALUES (?, ?, ?, ?, '', ?, ?)
            RETURNING id
            """,
            Long.class,
            code,
            libelle,
            propre(saisie.description()),
            propre(saisie.service()),
            colonne,
            ordre);
    return un(id);
  }

  @Transactional
  public VitrineDtos.Produit modifier(long id, VitrineDtos.Saisie saisie) {
    if (saisie == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "contenu manquant");
    }
    String libelle = requis(saisie.libelle(), "libellé requis");
    int updated =
        jdbc.update(
            """
            UPDATE onboarding.vitrine_produits
            SET libelle=?, description=?, service=?, colonne=?, ordre=?, actif=?, modifie_le=NOW()
            WHERE id=?
            """,
            libelle,
            propre(saisie.description()),
            propre(saisie.service()),
            borneColonne(saisie.colonne() == null ? 0 : saisie.colonne()),
            saisie.ordre() == null ? 0 : saisie.ordre(),
            saisie.actif() == null || saisie.actif(),
            id);
    if (updated == 0) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "produit introuvable");
    }
    return un(id);
  }

  @Transactional
  public VitrineDtos.Produit remplacerImage(long id, MultipartFile file) {
    exiger(id);
    if (file == null || file.isEmpty()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "fichier manquant");
    }
    if (file.getSize() > MAX_BYTES) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "image trop volumineuse");
    }
    String ext = extension(file.getOriginalFilename(), file.getContentType());
    if (ext == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "format d'image non accepté");
    }
    String previous = chemin(id);
    String stored;
    try {
      stored = storage.save(id, ext, file.getInputStream());
    } catch (IOException e) {
      throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "enregistrement impossible");
    }
    jdbc.update(
        "UPDATE onboarding.vitrine_produits SET image_personnalisee=?, modifie_le=NOW() WHERE id=?",
        stored,
        id);
    if (previous != null && !previous.equals(stored)) {
      storage.delete(previous);
    }
    return un(id);
  }

  @Transactional
  public VitrineDtos.Produit retirerImage(long id) {
    exiger(id);
    String previous = chemin(id);
    jdbc.update(
        "UPDATE onboarding.vitrine_produits SET image_personnalisee=NULL, modifie_le=NOW() WHERE id=?",
        id);
    storage.delete(previous);
    return un(id);
  }

  @Transactional
  public void supprimer(long id) {
    String previous = chemin(id);
    int removed = jdbc.update("DELETE FROM onboarding.vitrine_produits WHERE id=?", id);
    if (removed == 0) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "produit introuvable");
    }
    storage.delete(previous);
  }

  private VitrineDtos.Produit un(long id) {
    return jdbc.query(
            """
            SELECT id, code, libelle, description, service, image_defaut, image_personnalisee,
                   colonne, ordre, actif, modifie_le
            FROM onboarding.vitrine_produits WHERE id=?
            """,
            (rs, n) -> map(rs, true),
            id)
        .stream()
        .findFirst()
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "produit introuvable"));
  }

  private VitrineDtos.Produit map(java.sql.ResultSet rs, boolean admin) throws java.sql.SQLException {
    long id = rs.getLong("id");
    String custom = rs.getString("image_personnalisee");
    String defaut = rs.getString("image_defaut");
    boolean customOk = custom != null && storage.resolve(custom).isPresent();
    OffsetDateTime maj = rs.getObject("modifie_le", OffsetDateTime.class);
    long version = maj == null ? 0 : maj.toEpochSecond();
    String image =
        customOk
            ? "/api/v1/public/onboarding/vitrine/" + id + "/image?v=" + version
            : (defaut == null ? "" : defaut);
    return new VitrineDtos.Produit(
        id,
        rs.getString("code"),
        rs.getString("libelle"),
        rs.getString("description"),
        rs.getString("service"),
        image,
        defaut == null ? "" : defaut,
        customOk,
        rs.getInt("colonne"),
        rs.getInt("ordre"),
        admin ? rs.getBoolean("actif") : null);
  }

  private void exiger(long id) {
    Integer found =
        jdbc.query("SELECT 1 FROM onboarding.vitrine_produits WHERE id=?", (rs, n) -> 1, id)
            .stream()
            .findFirst()
            .orElse(null);
    if (found == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "produit introuvable");
    }
  }

  private String chemin(long id) {
    return jdbc.query(
            "SELECT image_personnalisee FROM onboarding.vitrine_produits WHERE id=?",
            (rs, n) -> rs.getString(1),
            id)
        .stream()
        .findFirst()
        .orElse(null);
  }

  private int prochaineColonne() {
    Integer n =
        jdbc.queryForObject("SELECT count(*) FROM onboarding.vitrine_produits", Integer.class);
    return (n == null ? 0 : n) % 6;
  }

  private int prochainOrdre(int colonne) {
    Integer n =
        jdbc.queryForObject(
            "SELECT COALESCE(MAX(ordre), 0) + 1 FROM onboarding.vitrine_produits WHERE colonne=?",
            Integer.class,
            colonne);
    return n == null ? 1 : n;
  }

  private String codeLibre(String base) {
    String code = base.isBlank() ? "produit" : base;
    String candidate = code;
    int i = 2;
    while (existe(candidate)) {
      candidate = code + "-" + i;
      i++;
    }
    return candidate.length() > 40 ? candidate.substring(0, 40) : candidate;
  }

  private boolean existe(String code) {
    Integer n =
        jdbc.queryForObject(
            "SELECT count(*) FROM onboarding.vitrine_produits WHERE code=?", Integer.class, code);
    return n != null && n > 0;
  }

  private static int borneColonne(int colonne) {
    if (colonne < 0) return 0;
    return Math.min(colonne, 5);
  }

  private static String requis(String value, String message) {
    if (value == null || value.isBlank()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
    String trimmed = value.trim();
    return trimmed.length() > 120 ? trimmed.substring(0, 120) : trimmed;
  }

  private static String propre(String value) {
    if (value == null) return "";
    String trimmed = value.trim();
    return trimmed.length() > 500 ? trimmed.substring(0, 500) : trimmed;
  }

  private static String slug(String value) {
    String normalized =
        java.text.Normalizer.normalize(value, java.text.Normalizer.Form.NFD)
            .replaceAll("\\p{M}", "")
            .toLowerCase(Locale.ROOT)
            .replaceAll("[^a-z0-9]+", "-")
            .replaceAll("^-|-$", "");
    return normalized.length() > 32 ? normalized.substring(0, 32) : normalized;
  }

  private static String extension(String filename, String contentType) {
    String ext = "";
    if (filename != null) {
      int dot = filename.lastIndexOf('.');
      if (dot >= 0 && dot < filename.length() - 1) {
        ext = filename.substring(dot + 1).toLowerCase(Locale.ROOT);
      }
    }
    if (!EXTENSIONS.contains(ext)) {
      ext =
          switch (contentType == null ? "" : contentType.toLowerCase(Locale.ROOT)) {
            case "image/svg+xml" -> "svg";
            case "image/png" -> "png";
            case "image/webp" -> "webp";
            case "image/gif" -> "gif";
            case "image/jpeg" -> "jpg";
            default -> "";
          };
    }
    return EXTENSIONS.contains(ext) ? ext : null;
  }
}
