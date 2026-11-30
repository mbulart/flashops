package com.flashops.api.onboarding;

import com.flashops.api.config.FlashOpsProperties;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Optional;
import org.springframework.stereotype.Component;

@Component
public class VitrineStorage {
  private final Path root;

  public VitrineStorage(FlashOpsProperties properties) {
    String configured =
        properties.storage() == null ? null : properties.storage().documentsDir();
    Path documents =
        Path.of(configured == null || configured.isBlank() ? "data/documents" : configured)
            .toAbsolutePath()
            .normalize();
    this.root = documents.resolve("vitrine");
  }

  public String save(long id, String extension, InputStream data) throws IOException {
    Files.createDirectories(root);
    String name = id + "." + extension.toLowerCase(Locale.ROOT);
    Path target = root.resolve(name).normalize();
    if (!target.startsWith(root)) {
      throw new IOException("chemin invalide");
    }
    Files.copy(data, target, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
    return "vitrine/" + name;
  }

  public Optional<Path> resolve(String relative) {
    if (relative == null || relative.isBlank() || relative.contains("..")) {
      return Optional.empty();
    }
    Path documents = root.getParent();
    Path path = documents.resolve(relative).normalize();
    if (!path.startsWith(documents) || !Files.isRegularFile(path)) {
      return Optional.empty();
    }
    return Optional.of(path);
  }

  public void delete(String relative) {
    resolve(relative)
        .ifPresent(
            path -> {
              try {
                Files.deleteIfExists(path);
              } catch (IOException ignored) {
                /* le fichier pourra être repris plus tard */
              }
            });
  }
}
