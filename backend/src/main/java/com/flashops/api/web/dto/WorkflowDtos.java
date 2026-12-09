package com.flashops.api.web.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.time.OffsetDateTime;
import java.util.List;

public final class WorkflowDtos {
  private WorkflowDtos() {}

  public record Node(Long id, String code, String libelle, String type) {}

  public record Definition(
      Long id,
      String code,
      String libelle,
      String description,
      Integer version,
      String statut,
      List<Node> nodes,
      @JsonProperty("updated_at") OffsetDateTime updatedAt) {}

  public record DefinitionUpdate(
      String nom, String libelle, String description, String statut) {}

  public record RoleOption(String code, String libelle) {}

  public record Studio(List<WorkflowView> workflows, List<RoleOption> roles) {}

  public record WorkflowView(
      long id,
      String code,
      String libelle,
      String description,
      String statut,
      @JsonProperty("type_dossier") String typeDossier,
      Integer version,
      @JsonProperty("version_id") long versionId,
      List<StepView> etapes) {}

  public record StepView(
      long id,
      String code,
      String libelle,
      String description,
      String type,
      String icone,
      String couleur,
      int ordre,
      Integer pourcentage,
      boolean actif,
      boolean initiale,
      boolean terminale,
      @JsonProperty("delai_heures") Integer delaiHeures,
      String roles,
      List<ActionView> actions) {}

  public record ActionView(
      long id,
      String code,
      String libelle,
      String description,
      @JsonProperty("texte_bouton") String texteBouton,
      String icone,
      String couleur,
      @JsonProperty("type_action") String typeAction,
      int ordre,
      boolean actif,
      boolean confirmation,
      @JsonProperty("message_confirmation") String messageConfirmation,
      @JsonProperty("message_succes") String messageSucces,
      @JsonProperty("message_erreur") String messageErreur,
      @JsonProperty("commentaire_requis") boolean commentaireRequis,
      @JsonProperty("motif_requis") boolean motifRequis,
      @JsonProperty("documents_requis") boolean documentsRequis,
      boolean notifier,
      String roles,
      @JsonProperty("destination_code") String destinationCode) {}

  public record WorkflowInput(
      String code,
      String nom,
      String description,
      @JsonProperty("type_dossier") String typeDossier) {}

  public record StepInput(
      String code,
      String libelle,
      String description,
      String type,
      String icone,
      String couleur,
      Integer ordre,
      Integer pourcentage,
      Boolean actif,
      @JsonProperty("delai_heures") Integer delaiHeures,
      String roles) {}

  public record ActionInput(
      String code,
      String libelle,
      String description,
      @JsonProperty("texte_bouton") String texteBouton,
      String icone,
      String couleur,
      @JsonProperty("type_action") String typeAction,
      Integer ordre,
      Boolean actif,
      Boolean confirmation,
      @JsonProperty("message_confirmation") String messageConfirmation,
      @JsonProperty("message_succes") String messageSucces,
      @JsonProperty("message_erreur") String messageErreur,
      @JsonProperty("commentaire_requis") Boolean commentaireRequis,
      @JsonProperty("motif_requis") Boolean motifRequis,
      @JsonProperty("documents_requis") Boolean documentsRequis,
      Boolean notifier,
      String roles,
      @JsonProperty("destination_code") String destinationCode) {}

  public record ReorderInput(List<String> codes) {}

  public record DocumentDecision(String decision, String commentaire) {}
}
