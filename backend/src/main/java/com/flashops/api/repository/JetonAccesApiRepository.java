package com.flashops.api.repository;

import com.flashops.api.domain.JetonAccesApi;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

public interface JetonAccesApiRepository extends JpaRepository<JetonAccesApi, Long> {

  @EntityGraph(attributePaths = {"utilisateur", "utilisateur.role", "creePar"})
  List<JetonAccesApi> findAllByOrderByCreeLeDesc();

  @EntityGraph(attributePaths = {"utilisateur", "utilisateur.role", "creePar"})
  @Query("SELECT j FROM JetonAccesApi j WHERE j.id = :id")
  Optional<JetonAccesApi> findWithUserById(@Param("id") Long id);

  @EntityGraph(attributePaths = {"utilisateur", "utilisateur.role"})
  Optional<JetonAccesApi> findByEmpreinteJetonAndRevoqueLeIsNullAndActifTrue(String empreinteJeton);

  boolean existsByUtilisateur_IdAndNomIgnoreCaseAndRevoqueLeIsNull(Integer utilisateurId, String nom);

  @Modifying(clearAutomatically = true)
  @Transactional
  @Query(
      """
      UPDATE JetonAccesApi j
         SET j.derniereUtilisationLe = CURRENT_TIMESTAMP
       WHERE j.id = :id
      """)
  int touchLastUsed(@Param("id") Long id);
}
