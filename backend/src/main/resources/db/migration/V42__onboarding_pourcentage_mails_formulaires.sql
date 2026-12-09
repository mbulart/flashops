-- Progression explicite par étape + réglages mails + formulaires dynamiques.

ALTER TABLE workflow.nodes
  ADD COLUMN IF NOT EXISTS pourcentage SMALLINT;

ALTER TABLE workflow.nodes
  DROP CONSTRAINT IF EXISTS workflow_nodes_pourcentage_check;

ALTER TABLE workflow.nodes
  ADD CONSTRAINT workflow_nodes_pourcentage_check
  CHECK (pourcentage IS NULL OR (pourcentage >= 0 AND pourcentage <= 100));

COMMENT ON COLUMN workflow.nodes.pourcentage IS
  'Avancement affiché au candidat (0-100). Les étapes de complément/rejet peuvent rester hors courbe.';

-- CANDIDATURE_SAG : avancement métier (complément = même % que vérif docs, rejet = 0)
UPDATE workflow.nodes n
SET pourcentage = v.pct
FROM workflow.definitions d
JOIN workflow.versions ver ON ver.definition_id = d.id
JOIN (VALUES
  ('DEBUT', 0),
  ('VERIF_DOCS', 25),
  ('COMPLEMENT', 25),
  ('CONTROLE', 50),
  ('DECISION', 75),
  ('FIN_OK', 100),
  ('FIN_KO', 0)
) AS v(code, pct) ON TRUE
WHERE d.code = 'CANDIDATURE_SAG'
  AND n.version_id = ver.id
  AND n.code = v.code
  AND n.pourcentage IS NULL;

-- PARTENARIAT (démo)
UPDATE workflow.nodes n
SET pourcentage = v.pct
FROM workflow.definitions d
JOIN workflow.versions ver ON ver.definition_id = d.id
JOIN (VALUES
  ('DEBUT', 0),
  ('RECEPTION', 15),
  ('ANALYSE', 35),
  ('CORRECTION', 35),
  ('HIERARCHIQUE', 55),
  ('FINALE', 75),
  ('APPROUVEE', 90),
  ('CLOTURE', 100),
  ('REJETEE', 0)
) AS v(code, pct) ON TRUE
WHERE d.code = 'PARTENARIAT'
  AND n.version_id = ver.id
  AND n.code = v.code
  AND n.pourcentage IS NULL;

-- Fallback pour toute autre étape encore NULL : proportion ordre / max (arrondi)
UPDATE workflow.nodes n
SET pourcentage = LEAST(100, GREATEST(0,
  CASE WHEN mx.max_ordre = 0 THEN 0
       ELSE ROUND(n.ordre_affichage::numeric * 100 / mx.max_ordre)::int
  END))
FROM (
  SELECT version_id, COALESCE(MAX(ordre_affichage), 0) AS max_ordre
  FROM workflow.nodes
  WHERE supprime_le IS NULL
  GROUP BY version_id
) mx
WHERE n.version_id = mx.version_id
  AND n.pourcentage IS NULL
  AND n.supprime_le IS NULL;

CREATE TABLE IF NOT EXISTS onboarding.reglages (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  mail_chaque_etape BOOLEAN NOT NULL DEFAULT TRUE,
  formulaire_actif_id BIGINT,
  modifie_le TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO onboarding.reglages (id, mail_chaque_etape)
VALUES (1, TRUE)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS onboarding.formulaires (
  id BIGSERIAL PRIMARY KEY,
  code VARCHAR(80) NOT NULL UNIQUE,
  libelle VARCHAR(200) NOT NULL,
  description TEXT,
  actif BOOLEAN NOT NULL DEFAULT TRUE,
  schema_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  cree_le TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  modifie_le TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS onboarding.formulaire_workflows (
  formulaire_id BIGINT NOT NULL REFERENCES onboarding.formulaires(id) ON DELETE CASCADE,
  workflow_definition_id BIGINT NOT NULL REFERENCES workflow.definitions(id) ON DELETE CASCADE,
  principal BOOLEAN NOT NULL DEFAULT FALSE,
  ordre INT NOT NULL DEFAULT 0,
  PRIMARY KEY (formulaire_id, workflow_definition_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_formulaire_workflow_principal
  ON onboarding.formulaire_workflows (formulaire_id)
  WHERE principal;

ALTER TABLE onboarding.reglages
  DROP CONSTRAINT IF EXISTS reglages_formulaire_actif_fk;

ALTER TABLE onboarding.reglages
  ADD CONSTRAINT reglages_formulaire_actif_fk
  FOREIGN KEY (formulaire_actif_id) REFERENCES onboarding.formulaires(id) ON DELETE SET NULL;

-- Formulaire public existant (Formly-compatible)
INSERT INTO onboarding.formulaires (code, libelle, description, actif, schema_json)
SELECT
  'DEVENIR_DISTRIBUTEUR',
  'Devenir distributeur',
  'Formulaire public de candidature distributeur / SAG.',
  TRUE,
  $json${
    "version": 1,
    "steps": [
      {
        "key": "identification",
        "label": "Identification",
        "fields": [
          {"key": "email", "type": "email", "label": "E-mail", "required": true, "className": "col-md-6"},
          {"key": "telephone", "type": "tel", "label": "Téléphone", "required": true, "className": "col-md-6"}
        ]
      },
      {
        "key": "gerant",
        "label": "Gérant",
        "fields": [
          {"key": "representant.prenom", "type": "input", "label": "Prénom", "required": true, "className": "col-md-6"},
          {"key": "representant.nom", "type": "input", "label": "Nom", "required": true, "className": "col-md-6"},
          {"key": "representant.fonction", "type": "input", "label": "Fonction", "required": false, "className": "col-md-6"},
          {"key": "representant.telephone", "type": "tel", "label": "Téléphone du gérant", "required": true, "className": "col-md-6"},
          {"key": "representant.email", "type": "email", "label": "E-mail du gérant", "required": true, "className": "col-md-6"},
          {"key": "representant.piece_identite", "type": "input", "label": "N° pièce d'identité", "required": false, "className": "col-md-6"}
        ]
      },
      {
        "key": "entreprise",
        "label": "Entreprise",
        "fields": [
          {"key": "entreprise.raison_sociale", "type": "input", "label": "Raison sociale", "required": true, "className": "col-md-6"},
          {"key": "entreprise.nom_commercial", "type": "input", "label": "Nom commercial", "required": false, "className": "col-md-6"},
          {"key": "entreprise.forme_juridique", "type": "select", "label": "Forme juridique", "required": true, "className": "col-md-6", "optionsSource": "formes_juridiques"},
          {"key": "entreprise.adresse", "type": "textarea", "label": "Adresse du siège", "required": true, "className": "col-12"},
          {"key": "entreprise.geo", "type": "geo-cascade", "label": "Localisation", "required": true, "className": "col-12", "props": {"target": "entreprise"}}
        ]
      },
      {
        "key": "services",
        "label": "Services",
        "fields": [
          {"key": "services", "type": "services-choice", "label": "Services demandés", "required": true, "className": "col-12"}
        ]
      },
      {
        "key": "points",
        "label": "Points de vente",
        "fields": [
          {"key": "points_vente", "type": "outlets-array", "label": "Points de vente", "required": true, "className": "col-12"}
        ]
      },
      {
        "key": "documents",
        "label": "Documents",
        "fields": [
          {"key": "documents", "type": "documents-upload", "label": "Pièces à fournir", "required": true, "className": "col-12"}
        ]
      },
      {
        "key": "recap",
        "label": "Récapitulatif",
        "fields": [
          {"key": "recap", "type": "recap", "label": "Vérifiez vos informations", "required": false, "className": "col-12"}
        ]
      }
    ]
  }$json$::jsonb
WHERE NOT EXISTS (SELECT 1 FROM onboarding.formulaires WHERE code = 'DEVENIR_DISTRIBUTEUR');

UPDATE onboarding.reglages r
SET formulaire_actif_id = f.id
FROM onboarding.formulaires f
WHERE r.id = 1
  AND f.code = 'DEVENIR_DISTRIBUTEUR'
  AND r.formulaire_actif_id IS NULL;

INSERT INTO onboarding.formulaire_workflows (formulaire_id, workflow_definition_id, principal, ordre)
SELECT f.id, d.id, TRUE, 0
FROM onboarding.formulaires f
JOIN workflow.definitions d ON d.code = 'CANDIDATURE_SAG'
WHERE f.code = 'DEVENIR_DISTRIBUTEUR'
  AND NOT EXISTS (
    SELECT 1 FROM onboarding.formulaire_workflows fw
    WHERE fw.formulaire_id = f.id AND fw.workflow_definition_id = d.id
  );
