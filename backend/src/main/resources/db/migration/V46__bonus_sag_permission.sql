-- Bonus SAG : permission dédiée (hors rôle VAS qui garde dashboard/agences sans bonus).

INSERT INTO permissions (code, libelle, categorie)
VALUES ('bonus.sag.lire', 'Bonus SAG — lecture et calcul', 'reporting')
ON CONFLICT (code) DO NOTHING;

-- Tous les rôles avec tableau de bord, sauf VAS.
INSERT INTO roles_permissions (role_id, permission_id)
SELECT DISTINCT rp.role_id, p_bonus.id
FROM roles_permissions rp
JOIN permissions p_dash ON p_dash.id = rp.permission_id AND p_dash.code = 'dashboard.voir'
JOIN roles r ON r.id = rp.role_id AND r.code <> 'VAS'
JOIN permissions p_bonus ON p_bonus.code = 'bonus.sag.lire'
ON CONFLICT DO NOTHING;