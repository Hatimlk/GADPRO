ALTER TABLE logistics_tires
  ALTER COLUMN brand DROP NOT NULL,
  ALTER COLUMN size DROP NOT NULL;
ALTER TABLE logistics_tires DROP CONSTRAINT IF EXISTS logistics_tires_status_check;
ALTER TABLE logistics_tires ADD CONSTRAINT logistics_tires_status_check
  CHECK (status IN ('stock','installed','repair','retired','scrapped','historical'));
ALTER TABLE logistics_tires DROP CONSTRAINT IF EXISTS logistics_tires_operational_specs_check;
ALTER TABLE logistics_tires ADD CONSTRAINT logistics_tires_operational_specs_check
  CHECK (status='historical' OR (brand IS NOT NULL AND size IS NOT NULL));

ALTER TABLE logistics_tire_movements
  ALTER COLUMN tire_id DROP NOT NULL,
  ALTER COLUMN occurred_at DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS historical_key text UNIQUE,
  ADD COLUMN IF NOT EXISTS historical_asset_id uuid REFERENCES logistics_assets(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS historical_data jsonb;
ALTER TABLE logistics_tire_movements DROP CONSTRAINT IF EXISTS logistics_tire_movements_operation_check;
ALTER TABLE logistics_tire_movements ADD CONSTRAINT logistics_tire_movements_operation_check
  CHECK (operation IN ('received','installed','removed','transferred','sent_repair','returned_repair','retired','scrapped','historical'));
ALTER TABLE logistics_tire_movements DROP CONSTRAINT IF EXISTS logistics_tire_movements_history_check;
ALTER TABLE logistics_tire_movements ADD CONSTRAINT logistics_tire_movements_history_check CHECK (
  (operation='historical' AND historical_key IS NOT NULL AND historical_data IS NOT NULL
    AND source_asset_id IS NULL AND target_asset_id IS NULL AND source_position_id IS NULL
    AND target_position_id IS NULL AND intervention_id IS NULL AND cost IS NULL)
  OR
  (operation<>'historical' AND tire_id IS NOT NULL AND occurred_at IS NOT NULL
    AND historical_key IS NULL AND historical_asset_id IS NULL AND historical_data IS NULL)
);
CREATE INDEX IF NOT EXISTS logistics_tire_movements_history_asset_idx
  ON logistics_tire_movements(historical_asset_id,occurred_at DESC) WHERE operation='historical';
