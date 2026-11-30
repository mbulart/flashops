-- Vitrine de la page publique « Devenir distributeur ».
-- Indépendante de pilotage.dim_produit : aucune donnée d'opération n'est lue ni écrite ici.

CREATE TABLE IF NOT EXISTS onboarding.vitrine_produits (
  id                   SERIAL PRIMARY KEY,
  code                 VARCHAR(40) NOT NULL UNIQUE,
  libelle              VARCHAR(120) NOT NULL,
  description          TEXT NOT NULL DEFAULT '',
  service              VARCHAR(80) NOT NULL DEFAULT '',
  image_defaut         VARCHAR(255) NOT NULL DEFAULT '',
  image_personnalisee  TEXT,
  colonne              INT NOT NULL DEFAULT 0,
  ordre                INT NOT NULL DEFAULT 0,
  actif                BOOLEAN NOT NULL DEFAULT TRUE,
  modifie_le           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO onboarding.vitrine_produits
  (code, libelle, description, service, image_defaut, colonne, ordre)
VALUES
  ('flash-cash', 'Flash Cash', 'Transfert d''argent Flash Cash.', 'Transfert d''argent', '/vitrine/flash-cash.svg', 0, 1),
  ('western-union', 'Western Union', 'Envoi et réception d''argent Western Union.', 'Transfert d''argent', '/vitrine/western-union.svg', 0, 2),
  ('startimes', 'StarTimes', 'Réabonnement StarTimes.', 'Réabonnement TV', '/vitrine/startimes.svg', 0, 3),
  ('paytax', 'Paytax', 'Paiement des taxes.', 'Flash Pay', '/vitrine/paytax.svg', 0, 4),
  ('moneygram', 'MoneyGram', 'Transfert d''argent MoneyGram.', 'Transfert d''argent', '/vitrine/moneygram.svg', 1, 1),
  ('flash-pay', 'Flash Pay', 'Paiement des factures, taxes et achats.', 'Flash Pay', '/vitrine/flash-pay.svg', 1, 2),
  ('flash-net', 'Flash Net', 'Internet mobile et accès data.', 'Internet', '/vitrine/flash-net.svg', 1, 3),
  ('canal-plus', 'Canal+', 'Réabonnement Canal+.', 'Réabonnement TV', '/vitrine/canal-plus.svg', 2, 1),
  ('visa', 'Visa', 'Carte Visa.', 'Flash Money', '/vitrine/visa.svg', 2, 2),
  ('konnect', 'Konnect', 'Internet par satellite Konnect.', 'Internet', '/vitrine/konnect.svg', 2, 3),
  ('flash-bank', 'Flash Bank', 'Opérations bancaires Flash.', 'Transfert d''argent', '/vitrine/flash-bank.svg', 2, 4),
  ('flash-change', 'Flash Change', 'Bureau de change au meilleur taux.', 'Flash Change', '/vitrine/flash-change.svg', 3, 1),
  ('easy-tv', 'Easy TV', 'Réabonnement Easy TV.', 'Réabonnement TV', '/vitrine/easy-tv.svg', 3, 2),
  ('payschool', 'Payschool', 'Paiement des frais scolaires.', 'Flash Pay', '/vitrine/payschool.svg', 3, 3),
  ('airtel', 'Airtel', 'Recharge mobile Airtel.', 'Recharge mobile', '/vitrine/airtel.svg', 3, 4),
  ('vodacom', 'Vodacom', 'Recharge mobile Vodacom.', 'Recharge mobile', '/vitrine/vodacom.svg', 4, 1),
  ('africell', 'Africell', 'Recharge mobile Africell.', 'Recharge mobile', '/vitrine/africell.svg', 4, 2),
  ('flash-money', 'Flash Money', 'Carte Visa Flash Money.', 'Flash Money', '/vitrine/flash-money.svg', 4, 3),
  ('mtn', 'MTN', 'Mobile Money MTN.', 'Mobile Money', '/vitrine/mtn.svg', 4, 4),
  ('m-pesa', 'M-Pesa', 'Mobile Money M-Pesa.', 'Mobile Money', '/vitrine/m-pesa.svg', 5, 1),
  ('orange', 'Orange', 'Recharge mobile Orange.', 'Recharge mobile', '/vitrine/orange.svg', 5, 2),
  ('afrimoney', 'Afrimoney', 'Mobile Money Afrimoney.', 'Mobile Money', '/vitrine/afrimoney.svg', 5, 3),
  ('orange-money', 'Orange Money', 'Mobile Money Orange.', 'Mobile Money', '/vitrine/orange-money.svg', 5, 4)
ON CONFLICT (code) DO NOTHING;
