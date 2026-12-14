ALTER TABLE logistics_spare_parts
  ALTER COLUMN average_cost DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS stock_history_source_id uuid UNIQUE;

ALTER TABLE logistics_stock_movements
  ALTER COLUMN occurred_at DROP NOT NULL,
  ALTER COLUMN unit_cost DROP NOT NULL,
  ALTER COLUMN total_value DROP NOT NULL,
  ALTER COLUMN average_cost_after DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS stock_history_key text UNIQUE;

ALTER TABLE logistics_stock_movements DROP CONSTRAINT IF EXISTS logistics_stock_movement_native_fields_check;
ALTER TABLE logistics_stock_movements ADD CONSTRAINT logistics_stock_movement_native_fields_check CHECK (
  stock_history_key IS NOT NULL
  OR (occurred_at IS NOT NULL AND unit_cost IS NOT NULL AND total_value IS NOT NULL AND average_cost_after IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS logistics_stock_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spare_part_id uuid NOT NULL REFERENCES logistics_spare_parts(id) ON DELETE RESTRICT,
  counted_on date NOT NULL,
  physical_quantity numeric(14,3),
  calculated_quantity numeric(14,3) NOT NULL,
  undated_movements integer NOT NULL DEFAULT 0 CHECK (undated_movements >= 0),
  note text,
  source_name text NOT NULL,
  source_item_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL
);

CREATE OR REPLACE FUNCTION logistics_guard_transferred_stock_source()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_item uuid;
  new_item uuid;
BEGIN
  IF TG_TABLE_NAME = 'logistics_inventory_tracking_items' THEN
    old_item := OLD.id;
  ELSE
    IF TG_OP <> 'INSERT' THEN old_item := OLD.item_id; END IF;
    IF TG_OP <> 'DELETE' THEN new_item := NEW.item_id; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM logistics_spare_parts WHERE stock_history_source_id IN (old_item,new_item)) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='Article transféré. Utilisez le stock natif pour les modifications.';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS logistics_transferred_stock_items_guard ON logistics_inventory_tracking_items;
CREATE TRIGGER logistics_transferred_stock_items_guard BEFORE UPDATE OR DELETE ON logistics_inventory_tracking_items
FOR EACH ROW EXECUTE FUNCTION logistics_guard_transferred_stock_source();

DROP TRIGGER IF EXISTS logistics_transferred_stock_movements_guard ON logistics_inventory_tracking_movements;
CREATE TRIGGER logistics_transferred_stock_movements_guard BEFORE INSERT OR UPDATE OR DELETE ON logistics_inventory_tracking_movements
FOR EACH ROW EXECUTE FUNCTION logistics_guard_transferred_stock_source();
