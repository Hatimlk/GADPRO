ALTER TABLE logistics_assets DROP CONSTRAINT IF EXISTS logistics_assets_status_check;
ALTER TABLE logistics_assets ADD CONSTRAINT logistics_assets_status_check CHECK (
  status IN ('available','in_operation','under_maintenance','immobilized','out_of_service','sold','decommissioned','inventory_review')
);

CREATE TABLE IF NOT EXISTS logistics_forklift_history_links (
  source_key text PRIMARY KEY,
  source_signature char(64) NOT NULL,
  intervention_id uuid NOT NULL UNIQUE REFERENCES logistics_maintenance_interventions(id) ON DELETE RESTRICT
);
