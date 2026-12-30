-- Prévention résiliation : listes de surveillance SAG WU (hors rôle VAS).

INSERT INTO permissions (code, libelle, module)
VALUES ('prevention.resiliation.lire', 'Prévention résiliation — lecture des listes', 'reporting')
ON CONFLICT (code) DO NOTHING;

INSERT INTO roles_permissions (role_id, permission_id)
SELECT DISTINCT rp.role_id, p_prev.id
FROM roles_permissions rp
JOIN permissions p_dash ON p_dash.id = rp.permission_id AND p_dash.code = 'dashboard.voir'
JOIN roles r ON r.id = rp.role_id AND r.code <> 'VAS'
JOIN permissions p_prev ON p_prev.code = 'prevention.resiliation.lire'
ON CONFLICT DO NOTHING;
