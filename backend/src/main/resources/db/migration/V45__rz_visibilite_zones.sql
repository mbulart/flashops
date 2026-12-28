-- Visibilité multi-zones : un responsable peut voir des zones sans en devenir le titulaire.
-- Les RZ de zone restent limités aux zones dont ils sont responsables.

CREATE TABLE IF NOT EXISTS responsable_zone_visibilite (
    responsable_zone_id INTEGER NOT NULL REFERENCES responsables_zone (id) ON DELETE CASCADE,
    zone_id             INTEGER NOT NULL REFERENCES zones (id) ON DELETE CASCADE,
    PRIMARY KEY (responsable_zone_id, zone_id)
);

INSERT INTO responsables_zone (code, nom, perimetre, actif)
VALUES ('PATRICK_KUPA', 'PATRICK KUPA', 'Intérieur', TRUE)
ON CONFLICT (code) DO UPDATE SET
    nom = EXCLUDED.nom,
    perimetre = EXCLUDED.perimetre,
    actif = TRUE,
    modifie_le = NOW();

INSERT INTO responsable_zone_visibilite (responsable_zone_id, zone_id)
SELECT rz.id, z.id
FROM responsables_zone rz
JOIN zones z ON z.code IN ('EST_1', 'EST_2', 'KATANGA')
WHERE rz.code = 'PATRICK_KUPA'
ON CONFLICT DO NOTHING;
