ALTER TABLE parametres_application
  ADD COLUMN IF NOT EXISTS dashboard_refresh_secondes INT NOT NULL DEFAULT 120;

COMMENT ON COLUMN parametres_application.dashboard_refresh_secondes IS
  'Intervalle de rafraîchissement silencieux du tableau de bord (secondes).';
