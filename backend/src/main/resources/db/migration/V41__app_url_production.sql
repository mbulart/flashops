-- URL publique utilisée dans les e-mails (candidatures, etc.)
UPDATE parametres_application
SET app_url = 'https://flash-ops.cloud',
    modifie_le = NOW()
WHERE id = 1
  AND (
    app_url IS NULL
    OR btrim(app_url) = ''
    OR app_url ILIKE '%localhost%'
    OR app_url ILIKE '%127.0.0.1%'
    OR app_url ILIKE '%chemindelavie%'
  );

ALTER TABLE parametres_application
  ALTER COLUMN app_url SET DEFAULT 'https://flash-ops.cloud';
