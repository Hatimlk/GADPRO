-- Batteries : un onglet sur la fiche actif, journal des remplacements de batterie
-- (date, voltage/capacité, quantité, coût, bon de commande/livraison). Pas de cycle de
-- vie complet comme pour les pneus : juste un historique consultable par actif.
CREATE TABLE logistics_asset_batteries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id UUID NOT NULL REFERENCES logistics_assets(id) ON DELETE CASCADE,
  installed_on DATE,
  voltage VARCHAR(40),
  quantity INTEGER CHECK (quantity IS NULL OR quantity > 0),
  unit_cost NUMERIC(12,2) CHECK (unit_cost IS NULL OR unit_cost >= 0),
  purchase_order_reference VARCHAR(80),
  delivery_note_reference VARCHAR(80),
  notes TEXT,
  historical_key TEXT UNIQUE,
  historical_data JSONB,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  deleted_by UUID,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX logistics_asset_batteries_asset_idx ON logistics_asset_batteries(asset_id) WHERE deleted_at IS NULL;
