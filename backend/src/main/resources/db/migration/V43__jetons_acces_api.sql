-- Jetons d'accès API (Bearer opaque) liés à un utilisateur.
-- Gestion réservée au SUPER_ADMIN (permissions + bypass rôle).

CREATE TABLE IF NOT EXISTS jetons_acces_api (
    id                      BIGSERIAL PRIMARY KEY,
    nom                     VARCHAR(120) NOT NULL,
    utilisateur_id          INT NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
    empreinte_jeton         VARCHAR(64) NOT NULL UNIQUE,
    prefixe                 VARCHAR(24) NOT NULL,
    scopes                  VARCHAR(500) NOT NULL DEFAULT 'external.agences',
    actif                   BOOLEAN NOT NULL DEFAULT TRUE,
    cree_par                INT REFERENCES utilisateurs(id) ON DELETE SET NULL,
    derniere_utilisation_le TIMESTAMPTZ,
    expire_le               TIMESTAMPTZ,
    revoque_le              TIMESTAMPTZ,
    cree_le                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modifie_le              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_jetons_acces_api_utilisateur
    ON jetons_acces_api (utilisateur_id)
    WHERE revoque_le IS NULL AND actif;

CREATE INDEX IF NOT EXISTS idx_jetons_acces_api_empreinte
    ON jetons_acces_api (empreinte_jeton)
    WHERE revoque_le IS NULL AND actif;

INSERT INTO permissions (code, libelle, module) VALUES
    ('auth.access_tokens.lire', 'Jetons API — lecture', 'auth'),
    ('auth.access_tokens.ecrire', 'Jetons API — création / révocation', 'auth'),
    ('api.external.agences', 'API externe — liste agences actives', 'api')
ON CONFLICT (code) DO NOTHING;

INSERT INTO roles (code, libelle) VALUES
    ('API', 'Consommateur API')
ON CONFLICT (code) DO UPDATE SET libelle = EXCLUDED.libelle;

-- SUPER_ADMIN : toutes les permissions (y compris nouvelles)
INSERT INTO roles_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.code = 'SUPER_ADMIN'
ON CONFLICT DO NOTHING;

-- Rôle API : uniquement l'endpoint agences externe
INSERT INTO roles_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.code = 'API'
  AND p.code = 'api.external.agences'
ON CONFLICT DO NOTHING;
