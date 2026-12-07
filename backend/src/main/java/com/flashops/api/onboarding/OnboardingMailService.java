package com.flashops.api.onboarding;

import com.flashops.api.admin.AppParametersService;
import com.flashops.api.admin.AuditJournalService;
import com.flashops.api.admin.SmtpTestService;
import com.flashops.api.domain.ParametresApplication;
import com.flashops.api.web.dto.OnboardingDtos;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Service
public class OnboardingMailService {
  public static final String PROCESSOR_EMAIL = "a.mbelu@flash.one";

  private static final Logger log = LoggerFactory.getLogger(OnboardingMailService.class);

  private final JdbcTemplate jdbc;
  private final AppParametersService parameters;
  private final SmtpTestService smtp;
  private final AuditJournalService audit;
  private final OnboardingRepository onboarding;

  public OnboardingMailService(
      JdbcTemplate jdbc,
      AppParametersService parameters,
      SmtpTestService smtp,
      AuditJournalService audit,
      OnboardingRepository onboarding) {
    this.jdbc = jdbc;
    this.parameters = parameters;
    this.smtp = smtp;
    this.audit = audit;
    this.onboarding = onboarding;
  }

  public boolean canReach(OnboardingDtos.Candidature candidature) {
    return applicant(candidature) != null
        && candidature.jeton() != null
        && !candidature.jeton().isBlank();
  }

  public void notifyDraft(OnboardingDtos.Candidature candidature) {
    schedule(() -> deliverApplicant(candidature, Kind.DRAFT, null, null));
  }

  public void notifySubmitted(OnboardingDtos.Candidature candidature) {
    schedule(() -> {
      deliverApplicant(candidature, Kind.SUBMITTED, null, null);
      deliverStaff(candidature);
    });
  }

  public void notifyProgress(
      OnboardingDtos.Candidature candidature, Integer actorId, String note) {
    schedule(() -> deliverApplicant(candidature, Kind.PROGRESS, actorId, note));
  }

  public void notifyDocumentRejected(
      OnboardingDtos.Candidature candidature, Integer actorId, String documentLabel, String motif) {
    String label = documentLabel == null || documentLabel.isBlank() ? "document" : documentLabel.trim();
    String reason = motif == null || motif.isBlank() ? null : motif.trim();
    String note = reason == null
        ? "Le document « " + label + " » a été rejeté. Merci de le redéposer via votre lien de suivi."
        : "Le document « " + label + " » a été rejeté. Motif : " + reason
            + "\nMerci de le redéposer via votre lien de suivi.";
    schedule(() -> deliverApplicant(candidature, Kind.DOC_REJECTED, actorId, note));
  }

  private void deliverApplicant(
      OnboardingDtos.Candidature candidature, Kind kind, Integer actorId, String note) {
    OnboardingDtos.Candidature dossier = withSuiviLink(candidature);
    String to = applicant(dossier);
    if (to == null) {
      log.warn("candidature {} sans destinataire", candidature == null ? "?" : candidature.reference());
      return;
    }
    if (dossier.jeton() == null || dossier.jeton().isBlank()) {
      log.warn("candidature {} sans lien de suivi — mail requérant non envoyé", dossier.reference());
      record(actorId, "onboarding.mail.echec", "E-mail non envoyé : lien de suivi manquant", to, dossier, subject(kind, dossier));
      return;
    }
    String subject = subject(kind, dossier);
    try {
      ParametresApplication settings = parameters.requireRow();
      smtp.send(settings, to, subject, applicantBody(kind, dossier, settings, note));
      record(actorId, kind.code, kind.label, to, dossier, subject);
    } catch (Exception e) {
      log.warn("envoi {} {} impossible: {}", kind.code, dossier.reference(), e.getMessage());
      if (kind == Kind.DRAFT && dossier.id() != null) {
        try {
          onboarding.releaseDraftMail(dossier.id());
        } catch (Exception release) {
          log.warn("libération du mail brouillon {} impossible", dossier.reference());
        }
      }
      record(actorId, "onboarding.mail.echec", "E-mail non délivré au demandeur", to, dossier, subject);
    }
  }

  /** Garantit la présence du jeton de suivi pour construire le lien dossier. */
  private OnboardingDtos.Candidature withSuiviLink(OnboardingDtos.Candidature candidature) {
    if (candidature == null) return null;
    if (candidature.jeton() != null && !candidature.jeton().isBlank()) return candidature;
    if (candidature.id() == null) return candidature;
    try {
      return onboarding.get(candidature.id(), false, true);
    } catch (Exception e) {
      log.warn("rechargement jeton suivi {} impossible: {}", candidature.reference(), e.getMessage());
      return candidature;
    }
  }

  private void deliverStaff(OnboardingDtos.Candidature candidature) {
    try {
      ParametresApplication settings = parameters.requireRow();
      String subject = "Nouvelle candidature " + shown(candidature.reference());
      String body = staffBody(candidature, baseUrl(settings.getAppUrl()));
      for (String staff : staffRecipients()) {
        try {
          smtp.send(settings, staff, subject, body);
          record(null, "onboarding.mail.equipe", "E-mail envoyé à l'équipe onboarding",
              staff, candidature, subject);
        } catch (Exception e) {
          log.warn("envoi équipe {} vers {} impossible: {}", candidature.reference(), staff, e.getMessage());
          record(null, "onboarding.mail.echec", "E-mail non délivré à l'équipe onboarding",
              staff, candidature, subject);
        }
      }
    } catch (Exception e) {
      log.warn("préparation du mail équipe {} impossible: {}", candidature.reference(), e.getMessage());
    }
  }

  private void record(
      Integer actorId, String code, String label, String to,
      OnboardingDtos.Candidature candidature, String subject) {
    try {
      Map<String, Object> details = new LinkedHashMap<>();
      details.put("destinataire", to == null ? "" : to);
      details.put("reference", shown(candidature.reference()));
      details.put("sujet", subject == null ? "" : subject);
      if (candidature.id() != null) details.put("candidature_id", candidature.id());
      audit.log(actorId, code, "onboarding", label, details);
    } catch (Exception e) {
      log.warn("journal du mail {} impossible: {}", candidature.reference(), e.getMessage());
    }
  }

  private List<String> staffRecipients() {
    List<String> rows = jdbc.query(
        """
        SELECT DISTINCT lower(btrim(u.courriel))
        FROM utilisateurs u
        JOIN roles r ON r.id = u.role_id
        WHERE u.actif
          AND u.courriel IS NOT NULL
          AND btrim(u.courriel) <> ''
          AND (
            r.code = 'SUPER_ADMIN'
            OR r.id = (
              SELECT role_id FROM utilisateurs
              WHERE lower(courriel) = lower(?)
              LIMIT 1
            )
          )
        ORDER BY 1
        """,
        (rs, n) -> rs.getString(1),
        PROCESSOR_EMAIL);
    Set<String> unique = new LinkedHashSet<>();
    for (String row : rows) {
      if (row != null && row.contains("@")) unique.add(row);
    }
    return List.copyOf(unique);
  }

  private static String applicantBody(
      Kind kind, OnboardingDtos.Candidature c, ParametresApplication settings, String note) {
    String link = baseUrl(settings.getAppUrl()) + "/devenir-distributeur/suivi/" + c.jeton().trim();
    String greeting = greeting(c);
    String reference = shown(c.reference());
    String company = company(c);
    String cleanedNote = note(note);
    String step = step(c);
    String opening = switch (kind) {
      case DRAFT -> """
          Nous avons enregistré le brouillon de votre candidature distributeur, sous la référence %s.
          Ce dossier ne sera instruit qu'après l'envoi définitif de la candidature."""
          .formatted(reference);
      case SUBMITTED -> """
          Nous avons bien reçu votre candidature distributeur, sous la référence %s.
          Elle est maintenant en cours d'instruction. Nous vous écrivons à cette adresse à chaque évolution du dossier."""
          .formatted(reference);
      case PROGRESS -> """
          Votre candidature %s a évolué.
          Étape actuelle : %s."""
          .formatted(reference, step);
      case DOC_REJECTED -> """
          Votre candidature %s nécessite un complément documentaire.
          Un document a été rejeté lors du contrôle. Vous pouvez le redéposer depuis votre fiche de suivi."""
          .formatted(reference);
    };
    String noteBlock = cleanedNote == null
        ? ""
        : "\nPrécision du service :\n" + cleanedNote + "\n";
    String companyLine = company == null ? "" : "Société : " + company + "\n";
    return """
        %s

        %s
        %s%s
        Pour consulter ou compléter votre dossier, ouvrez le lien personnel ci-dessous :

        %s

        Conservez ce lien : il vous est réservé.

        Service des candidatures
        Flash OPS
        """.formatted(greeting, opening.strip(), companyLine, noteBlock, link);
  }

  private static String staffBody(OnboardingDtos.Candidature c, String base) {
    return """
        Bonjour,

        Une candidature distributeur vient d'être envoyée.
        Référence : %s
        Société : %s
        Adresse du demandeur : %s

        Le dossier est disponible dans Flash OPS :
        %s

        Service des candidatures
        Flash OPS
        """.formatted(
        shown(c.reference()),
        company(c) == null ? "non renseignée" : company(c),
        applicant(c) == null ? "non renseignée" : applicant(c),
        base + "/onboarding/candidatures/" + c.id());
  }

  private static String subject(Kind kind, OnboardingDtos.Candidature c) {
    String reference = shown(c.reference());
    return switch (kind) {
      case DRAFT -> "Candidature " + reference + " — enregistrement";
      case SUBMITTED -> "Candidature " + reference + " — accusé de réception";
      case PROGRESS -> "Candidature " + reference + " — mise à jour";
      case DOC_REJECTED -> "Candidature " + reference + " — document à redéposer";
    };
  }

  private static String greeting(OnboardingDtos.Candidature c) {
    OnboardingDtos.Representant person = c.representant();
    String prenom = person == null || person.prenom() == null ? "" : person.prenom().trim();
    String nom = person == null || person.nom() == null ? "" : person.nom().trim();
    String name = (prenom + " " + nom).trim().replaceAll("\\s+", " ");
    if (name.isBlank()) return "Bonjour,";
    return "Bonjour " + name + ",";
  }

  private static String company(OnboardingDtos.Candidature c) {
    if (c.entreprise() == null || c.entreprise().raisonSociale() == null) return null;
    String value = c.entreprise().raisonSociale().trim();
    return value.isBlank() ? null : value;
  }

  private static String step(OnboardingDtos.Candidature c) {
    if (c.etape() != null && !c.etape().isBlank()) return c.etape().trim();
    return switch (c.statut() == null ? "" : c.statut()) {
      case "approuvee" -> "Candidature approuvée";
      case "rejetee" -> "Candidature non retenue";
      case "complement" -> "Complément d'information demandé";
      case "suspendue" -> "Dossier suspendu";
      case "soumise", "en_cours" -> "Dossier en cours d'instruction";
      default -> "Dossier en cours de traitement";
    };
  }

  static String applicant(OnboardingDtos.Candidature c) {
    if (c == null) return null;
    String direct = address(c.email());
    if (direct != null) return direct;
    return c.representant() == null ? null : address(c.representant().email());
  }

  private static String address(String value) {
    if (value == null) return null;
    String email = value.trim();
    return email.contains("@") && !email.contains(" ") ? email : null;
  }

  private static String note(String value) {
    if (value == null) return null;
    String cleaned = value.replaceAll("[\\p{Cntrl}&&[^\\r\\n\\t]]", "").trim();
    if (cleaned.isBlank()) return null;
    return cleaned.length() > 800 ? cleaned.substring(0, 800) : cleaned;
  }

  private static String shown(String reference) {
    return reference == null || reference.isBlank() ? "en cours" : reference.trim();
  }

  private static String baseUrl(String appUrl) {
    String base = appUrl == null ? "" : appUrl.trim();
    if (base.isBlank()) base = "https://flash-ops.cloud";
    while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
    return base;
  }

  private static void schedule(Runnable task) {
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
        @Override
        public void afterCommit() {
          Thread.startVirtualThread(task);
        }
      });
      return;
    }
    Thread.startVirtualThread(task);
  }

  private enum Kind {
    DRAFT("onboarding.mail.brouillon", "E-mail envoyé au demandeur — brouillon enregistré"),
    SUBMITTED("onboarding.mail.reception", "E-mail envoyé au demandeur — candidature reçue"),
    PROGRESS("onboarding.mail.evolution", "E-mail envoyé au demandeur — évolution du dossier"),
    DOC_REJECTED("onboarding.mail.document_rejete", "E-mail envoyé au demandeur — document rejeté");

    final String code;
    final String label;

    Kind(String code, String label) {
      this.code = code;
      this.label = label;
    }
  }
}
