INSERT INTO logistics_sites (code, name) VALUES
  ('G4', 'G4 (Settat)'),
  ('PORT', 'Port')
ON CONFLICT (code) DO NOTHING;

INSERT INTO logistics_asset_categories (code, name, meter_type, requires_registration) VALUES
  ('tractor', 'Tracteur', 'odometer', true),
  ('porteur', 'Porteur', 'odometer', true),
  ('minibus', 'Minibus', 'odometer', true),
  ('trailer', 'Semi-remorque', 'none', true)
ON CONFLICT (code) DO NOTHING;

-- Ces 3 codes restent sur les actifs déjà créés avec, mais ne doivent plus être
-- proposés à la création : remplacés par la typologie réelle ci-dessus.
UPDATE logistics_asset_categories SET active = false, updated_at = NOW()
WHERE code IN ('truck', 'forklift', 'light_commercial') AND active = true;
