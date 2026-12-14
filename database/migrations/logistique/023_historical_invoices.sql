ALTER TABLE logistics_invoices
  ALTER COLUMN purchase_order_id DROP NOT NULL,
  ALTER COLUMN intervention_id DROP NOT NULL,
  ALTER COLUMN subtotal DROP NOT NULL,
  ALTER COLUMN tax_amount DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS external_order_reference varchar(120),
  ADD COLUMN IF NOT EXISTS external_delivery_reference varchar(120);

ALTER TABLE logistics_invoices DROP CONSTRAINT IF EXISTS logistics_invoices_status_check;
ALTER TABLE logistics_invoices ADD CONSTRAINT logistics_invoices_status_check
  CHECK (status IN ('draft','pending_validation','validated','rejected','cancelled','historical'));
ALTER TABLE logistics_invoices DROP CONSTRAINT IF EXISTS logistics_invoices_workflow_data_check;
ALTER TABLE logistics_invoices ADD CONSTRAINT logistics_invoices_workflow_data_check CHECK (
  (status = 'historical' AND purchase_order_id IS NULL AND intervention_id IS NULL
    AND subtotal IS NULL AND tax_amount IS NULL AND total_amount >= 0
    AND submitted_at IS NULL AND validated_at IS NULL AND validated_by IS NULL)
  OR
  (status <> 'historical' AND purchase_order_id IS NOT NULL AND intervention_id IS NOT NULL
    AND subtotal IS NOT NULL AND tax_amount IS NOT NULL)
);

ALTER TABLE logistics_import_jobs DROP CONSTRAINT IF EXISTS logistics_import_jobs_import_type_check;
ALTER TABLE logistics_import_jobs ADD CONSTRAINT logistics_import_jobs_import_type_check CHECK (
  import_type IN ('assets','fuel','spare_parts','drivers','providers','maintenance_history','historical_invoices','historical_providers')
);
