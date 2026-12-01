-- Rend le workflow configurable sans casser les dossiers déjà engagés sur une version.

ALTER TABLE workflow.nodes
  ADD COLUMN IF NOT EXISTS icone VARCHAR(80),
  ADD COLUMN IF NOT EXISTS couleur VARCHAR(20),
  ADD COLUMN IF NOT EXISTS actif BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS supprime_le TIMESTAMPTZ;

ALTER TABLE workflow.actions
  ADD COLUMN IF NOT EXISTS node_id BIGINT REFERENCES workflow.nodes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS texte_bouton VARCHAR(200),
  ADD COLUMN IF NOT EXISTS icone VARCHAR(80),
  ADD COLUMN IF NOT EXISTS couleur VARCHAR(20),
  ADD COLUMN IF NOT EXISTS ordre INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS confirmation BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS message_confirmation TEXT,
  ADD COLUMN IF NOT EXISTS message_succes VARCHAR(300),
  ADD COLUMN IF NOT EXISTS message_erreur VARCHAR(300),
  ADD COLUMN IF NOT EXISTS actif BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS supprime_le TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS roles VARCHAR(200),
  ADD COLUMN IF NOT EXISTS notifier BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS documents_requis BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS motif_obligatoire BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE workflow.actions a
SET node_id = t.node_source_id
FROM workflow.transitions t
WHERE t.action_id = a.id AND a.node_id IS NULL;

-- Démonstration configurable : traitement d'une demande de partenariat.
INSERT INTO workflow.definitions (code, nom, description, domaine, type_dossier, statut)
SELECT 'PARTENARIAT', 'Traitement d''une demande de partenariat',
  'Parcours de démonstration construit par configuration : réception, analyse, correction, validations et clôture.',
  'onboarding', 'partenariat', 'actif'
WHERE NOT EXISTS (SELECT 1 FROM workflow.definitions WHERE code = 'PARTENARIAT');

INSERT INTO workflow.versions (definition_id, numero, statut, publie_le, notes)
SELECT d.id, 1, 'publie', NOW(), 'Version de démonstration'
FROM workflow.definitions d
WHERE d.code = 'PARTENARIAT'
  AND NOT EXISTS (
    SELECT 1 FROM workflow.versions v WHERE v.definition_id = d.id AND v.numero = 1
  );

INSERT INTO workflow.nodes (
  version_id, code, nom, description, type_node, ordre_affichage, visible_candidat,
  libelle_candidat, icone, couleur, delai_cible_heures
)
SELECT v.id, n.code, n.nom, n.description, n.type_node, n.ordre, n.visible, n.libelle, n.icone, n.couleur, n.delai
FROM workflow.definitions d
JOIN workflow.versions v ON v.definition_id = d.id AND v.numero = 1
CROSS JOIN (VALUES
  ('DEBUT', 'Début', 'Point d''entrée technique.', 'debut', 0, FALSE, NULL, 'bi-play', '#d0d0d0', NULL::INT),
  ('RECEPTION', 'Réception', 'La demande vient d''arriver et doit être prise en charge.', 'etape', 10, TRUE, 'Dossier reçu', 'bi-inbox', '#ffd500', 24),
  ('ANALYSE', 'Analyse du dossier', 'Contrôle des pièces et de la cohérence du dossier.', 'etape', 20, TRUE, 'Analyse du dossier', 'bi-search', '#7aa2ff', 72),
  ('CORRECTION', 'Correction demandée', 'En attente des éléments demandés au demandeur.', 'attente', 30, TRUE, 'Corrections attendues', 'bi-arrow-counterclockwise', '#e0a100', 120),
  ('HIERARCHIQUE', 'Validation hiérarchique', 'Décision du responsable avant la validation finale.', 'decision', 40, TRUE, 'Validation hiérarchique', 'bi-person-check', '#8b6cc1', 48),
  ('FINALE', 'Validation finale', 'Dernière décision avant approbation.', 'decision', 50, TRUE, 'Validation finale', 'bi-check2-square', '#2f8f5b', 24),
  ('APPROUVEE', 'Demande approuvée', 'Le dossier est approuvé et peut être clôturé.', 'etape', 80, TRUE, 'Demande approuvée', 'bi-award', '#146c36', NULL),
  ('CLOTURE', 'Clôturée', 'Fin du traitement.', 'fin_ok', 90, TRUE, 'Dossier clôturé', 'bi-lock', '#146c36', NULL),
  ('REJETEE', 'Rejetée', 'Fin négative du traitement.', 'fin_ko', 91, TRUE, 'Demande non retenue', 'bi-x-circle', '#9b2c2c', NULL)
) AS n(code, nom, description, type_node, ordre, visible, libelle, icone, couleur, delai)
WHERE d.code = 'PARTENARIAT'
  AND NOT EXISTS (SELECT 1 FROM workflow.nodes x WHERE x.version_id = v.id AND x.code = n.code);

INSERT INTO workflow.actions (
  version_id, node_id, code, libelle, description, type_action, commentaire_obligatoire,
  texte_bouton, icone, couleur, ordre, confirmation, message_confirmation, message_succes,
  roles, notifier, documents_requis, motif_obligatoire
)
SELECT v.id, src.id, a.code, a.libelle, a.description, a.type_action, a.commentaire,
  a.bouton, a.icone, a.couleur, a.ordre, a.confirmation, a.confirme, a.succes,
  'ONBOARDING,SUPER_ADMIN', a.notifier, a.docs, a.motif
FROM workflow.definitions d
JOIN workflow.versions v ON v.definition_id = d.id AND v.numero = 1
JOIN workflow.nodes src ON src.version_id = v.id
JOIN (VALUES
  ('RECEPTION', 'AFFECTER', 'Affecter à un agent', 'Note interne, sans changer d''étape.', 'note', FALSE, 'Affecter', 'bi-person-plus', '#5c5c5c', 1, FALSE, NULL, 'Affectation enregistrée.', FALSE, FALSE, FALSE),
  ('RECEPTION', 'TRANSMETTRE_ANALYSE', 'Transmettre à l''analyse', 'Passe le dossier en analyse.', 'transition', FALSE, 'Transmettre à l''analyse', 'bi-arrow-right', '#191919', 2, TRUE, 'Transmettre ce dossier à l''analyse ?', 'Le dossier est en analyse.', TRUE, FALSE, FALSE),
  ('ANALYSE', 'VALIDER_PIECES', 'Valider les documents', 'Exige que les pièces obligatoires soient validées.', 'validation', FALSE, 'Valider les documents', 'bi-check-lg', '#146c36', 1, TRUE, 'Confirmer la validation des documents ?', 'Les documents sont validés.', TRUE, TRUE, FALSE),
  ('ANALYSE', 'DEMANDER_COMPLEMENT', 'Demander un complément', 'Met le dossier en attente d''éléments.', 'complement', TRUE, 'Demander un complément', 'bi-chat-left-text', '#e0a100', 2, TRUE, 'Envoyer la demande de complément ?', 'Le demandeur est informé du complément attendu.', TRUE, FALSE, FALSE),
  ('ANALYSE', 'REJETER_ANALYSE', 'Rejeter', 'Clôt le dossier négativement.', 'rejet', FALSE, 'Rejeter', 'bi-x-lg', '#9b2c2c', 3, TRUE, 'Rejeter ce dossier ?', 'Le dossier est rejeté.', TRUE, FALSE, TRUE),
  ('CORRECTION', 'CORRECTIONS_RECUES', 'Recevoir les corrections', 'Reprend l''analyse après complément.', 'retour', TRUE, 'Corrections reçues', 'bi-arrow-return-left', '#191919', 1, FALSE, NULL, 'Le dossier retourne en analyse.', TRUE, FALSE, FALSE),
  ('HIERARCHIQUE', 'APPROUVER_HIERARCHIE', 'Approuver', 'Transmet le dossier à la validation finale.', 'validation', FALSE, 'Approuver', 'bi-check-lg', '#146c36', 1, TRUE, 'Approuver et transmettre en validation finale ?', 'Le dossier est en validation finale.', TRUE, FALSE, FALSE),
  ('HIERARCHIQUE', 'REJETER_HIERARCHIE', 'Rejeter', 'Refuse le dossier.', 'rejet', FALSE, 'Rejeter', 'bi-x-lg', '#9b2c2c', 2, TRUE, 'Rejeter ce dossier ?', 'Le dossier est rejeté.', TRUE, FALSE, TRUE),
  ('HIERARCHIQUE', 'RETOUR_ANALYSE', 'Retourner en analyse', 'Renvoie le dossier pour un nouvel examen.', 'retour', TRUE, 'Retourner en analyse', 'bi-arrow-counterclockwise', '#7aa2ff', 3, FALSE, NULL, 'Le dossier est renvoyé en analyse.', TRUE, FALSE, FALSE),
  ('FINALE', 'VALIDER_DEFINITIF', 'Valider définitivement', 'Approuve la demande.', 'validation', FALSE, 'Valider définitivement', 'bi-award', '#146c36', 1, TRUE, 'Valider définitivement cette demande ?', 'La demande est approuvée.', TRUE, TRUE, FALSE),
  ('FINALE', 'CORRECTION_FINALE', 'Demander une correction', 'Renvoie le dossier en analyse.', 'retour', TRUE, 'Demander une correction', 'bi-pencil', '#e0a100', 2, FALSE, NULL, 'Une correction est demandée.', TRUE, FALSE, FALSE),
  ('APPROUVEE', 'CLOTURER', 'Clôturer le dossier', 'Termine le traitement.', 'cloture', FALSE, 'Clôturer', 'bi-lock', '#146c36', 1, TRUE, 'Clôturer définitivement ce dossier ?', 'Le dossier est clôturé.', FALSE, FALSE, FALSE)
) AS a(src, code, libelle, description, type_action, commentaire, bouton, icone, couleur, ordre, confirmation, confirme, succes, notifier, docs, motif)
  ON src.code = a.src
WHERE d.code = 'PARTENARIAT'
  AND NOT EXISTS (SELECT 1 FROM workflow.actions x WHERE x.version_id = v.id AND x.code = a.code);

INSERT INTO workflow.transitions (version_id, code, node_source_id, node_dest_id, action_id)
SELECT v.id, t.code, src.id, dst.id, ac.id
FROM workflow.definitions d
JOIN workflow.versions v ON v.definition_id = d.id AND v.numero = 1
JOIN workflow.nodes src ON src.version_id = v.id
JOIN workflow.nodes dst ON dst.version_id = v.id
JOIN workflow.actions ac ON ac.version_id = v.id
JOIN (VALUES
  ('T_AFFECTER', 'RECEPTION', 'RECEPTION', 'AFFECTER'),
  ('T_ANALYSE', 'RECEPTION', 'ANALYSE', 'TRANSMETTRE_ANALYSE'),
  ('T_PIECES', 'ANALYSE', 'HIERARCHIQUE', 'VALIDER_PIECES'),
  ('T_COMPLEMENT', 'ANALYSE', 'CORRECTION', 'DEMANDER_COMPLEMENT'),
  ('T_REJET_A', 'ANALYSE', 'REJETEE', 'REJETER_ANALYSE'),
  ('T_REPRISE', 'CORRECTION', 'ANALYSE', 'CORRECTIONS_RECUES'),
  ('T_HIER_OK', 'HIERARCHIQUE', 'FINALE', 'APPROUVER_HIERARCHIE'),
  ('T_HIER_KO', 'HIERARCHIQUE', 'REJETEE', 'REJETER_HIERARCHIE'),
  ('T_HIER_RETOUR', 'HIERARCHIQUE', 'ANALYSE', 'RETOUR_ANALYSE'),
  ('T_FINAL_OK', 'FINALE', 'APPROUVEE', 'VALIDER_DEFINITIF'),
  ('T_FINAL_RETOUR', 'FINALE', 'ANALYSE', 'CORRECTION_FINALE'),
  ('T_CLOTURE', 'APPROUVEE', 'CLOTURE', 'CLOTURER')
) AS t(code, src_code, dst_code, act)
  ON src.code = t.src_code AND dst.code = t.dst_code AND ac.code = t.act
WHERE d.code = 'PARTENARIAT'
  AND NOT EXISTS (SELECT 1 FROM workflow.transitions x WHERE x.version_id = v.id AND x.code = t.code);

INSERT INTO workflow.actor_rules (node_id, mode_affectation, role_code, mode_validation)
SELECT n.id, 'role', 'ONBOARDING', 'un'
FROM workflow.definitions d
JOIN workflow.versions v ON v.definition_id = d.id AND v.numero = 1
JOIN workflow.nodes n ON n.version_id = v.id
WHERE d.code = 'PARTENARIAT'
  AND n.type_node IN ('etape', 'decision', 'attente')
  AND NOT EXISTS (SELECT 1 FROM workflow.actor_rules ar WHERE ar.node_id = n.id);
