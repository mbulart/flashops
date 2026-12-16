-- Conservé pour réaffichage / copie SUPER_ADMIN (style console cloud).
ALTER TABLE jetons_acces_api
  ADD COLUMN IF NOT EXISTS secret_stocke VARCHAR(128);
