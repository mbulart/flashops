-- Mémorise l'envoi unique du lien de suivi lors de l'enregistrement du brouillon.
ALTER TABLE onboarding.candidatures
  ADD COLUMN IF NOT EXISTS mail_brouillon_le TIMESTAMPTZ;
