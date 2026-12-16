package com.flashops.api.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "jetons_acces_api")
public class JetonAccesApi {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(nullable = false, length = 120)
  private String nom;

  @ManyToOne(fetch = FetchType.EAGER)
  @JoinColumn(name = "utilisateur_id", nullable = false)
  private Utilisateur utilisateur;

  @Column(name = "empreinte_jeton", nullable = false, unique = true, length = 64)
  private String empreinteJeton;

  /** Secret en clair pour copie SUPER_ADMIN (jamais exposé hors reveal). */
  @Column(name = "secret_stocke", length = 128)
  private String secretStocke;

  @Column(nullable = false, length = 24)
  private String prefixe;

  @Column(nullable = false, length = 500)
  private String scopes = "external.agences";

  @Column(nullable = false)
  private boolean actif = true;

  @ManyToOne(fetch = FetchType.LAZY)
  @JoinColumn(name = "cree_par")
  private Utilisateur creePar;

  @Column(name = "derniere_utilisation_le")
  private Instant derniereUtilisationLe;

  @Column(name = "expire_le")
  private Instant expireLe;

  @Column(name = "revoque_le")
  private Instant revoqueLe;

  @Column(name = "cree_le", nullable = false)
  private Instant creeLe;

  @Column(name = "modifie_le", nullable = false)
  private Instant modifieLe;

  @PrePersist
  void onCreate() {
    Instant now = Instant.now();
    if (creeLe == null) {
      creeLe = now;
    }
    modifieLe = now;
  }

  @PreUpdate
  void onUpdate() {
    modifieLe = Instant.now();
  }

  public Long getId() {
    return id;
  }

  public String getNom() {
    return nom;
  }

  public void setNom(String nom) {
    this.nom = nom;
  }

  public Utilisateur getUtilisateur() {
    return utilisateur;
  }

  public void setUtilisateur(Utilisateur utilisateur) {
    this.utilisateur = utilisateur;
  }

  public String getEmpreinteJeton() {
    return empreinteJeton;
  }

  public void setEmpreinteJeton(String empreinteJeton) {
    this.empreinteJeton = empreinteJeton;
  }

  public String getSecretStocke() {
    return secretStocke;
  }

  public void setSecretStocke(String secretStocke) {
    this.secretStocke = secretStocke;
  }

  public String getPrefixe() {
    return prefixe;
  }

  public void setPrefixe(String prefixe) {
    this.prefixe = prefixe;
  }

  public String getScopes() {
    return scopes;
  }

  public void setScopes(String scopes) {
    this.scopes = scopes;
  }

  public boolean isActif() {
    return actif;
  }

  public void setActif(boolean actif) {
    this.actif = actif;
  }

  public Utilisateur getCreePar() {
    return creePar;
  }

  public void setCreePar(Utilisateur creePar) {
    this.creePar = creePar;
  }

  public Instant getDerniereUtilisationLe() {
    return derniereUtilisationLe;
  }

  public void setDerniereUtilisationLe(Instant derniereUtilisationLe) {
    this.derniereUtilisationLe = derniereUtilisationLe;
  }

  public Instant getExpireLe() {
    return expireLe;
  }

  public void setExpireLe(Instant expireLe) {
    this.expireLe = expireLe;
  }

  public Instant getRevoqueLe() {
    return revoqueLe;
  }

  public void setRevoqueLe(Instant revoqueLe) {
    this.revoqueLe = revoqueLe;
  }

  public Instant getCreeLe() {
    return creeLe;
  }

  public Instant getModifieLe() {
    return modifieLe;
  }
}
