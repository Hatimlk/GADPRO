CREATE TABLE IF NOT EXISTS logistics_forklift_contradiction_resolutions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  serial_number text NOT NULL UNIQUE,
  resolved_site_code text NOT NULL,
  note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Le classeur réel SUIVI-REP-CHARIOT-ELEVA.xlsx contredit son propre registre MENU
-- sur le site de ces 3 chariots. Tranché par l'équipe le 2026-12-14 : la fiche
-- détaillée de chaque chariot (où sont rattachées les opérations) fait foi, et
-- chaque choix est corroboré par au moins une des deux feuilles de référence
-- (MENU ou "Chariots").
INSERT INTO logistics_forklift_contradiction_resolutions (serial_number, resolved_site_code, note) VALUES
  ('E1E353L01076', 'G1', 'N°63-G1 (Linde H60, conducteur youssef) : MENU indique G5, mais la fiche détaillée et la feuille "Chariots" concordent sur G1.'),
  ('E1X353U00638', 'G5', 'N°83-G5 (Linde H80, conducteur eddahmou) : la feuille "Chariots" indique G1, mais la fiche détaillée et MENU concordent sur G5.'),
  ('596955', 'G1', 'Manito-G1 (Manito MC50) : MENU indique G3, mais la fiche détaillée et la feuille "Chariots" concordent sur G1.')
ON CONFLICT (serial_number) DO NOTHING;
