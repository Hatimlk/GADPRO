ALTER TABLE logistics_assets ADD COLUMN IF NOT EXISTS attached_to_asset_id UUID REFERENCES logistics_assets(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS logistics_assets_attached_to_idx ON logistics_assets(attached_to_asset_id) WHERE attached_to_asset_id IS NOT NULL;
