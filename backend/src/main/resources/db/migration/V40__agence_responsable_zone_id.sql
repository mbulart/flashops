-- RZ rattaché directement à une agence (cas particulier hors zone).
ALTER TABLE pilotage.dim_agence
    ADD COLUMN IF NOT EXISTS responsable_zone_id integer;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'dim_agence_responsable_zone_id_fkey'
    ) THEN
        ALTER TABLE pilotage.dim_agence
            ADD CONSTRAINT dim_agence_responsable_zone_id_fkey
            FOREIGN KEY (responsable_zone_id) REFERENCES public.responsables_zone (id)
            ON DELETE SET NULL;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS dim_agence_responsable_zone_idx
    ON pilotage.dim_agence (responsable_zone_id)
    WHERE responsable_zone_id IS NOT NULL;
