-- Remove only the two verified duplicate lines of the original G5 workbook.
-- Record the full deleted rows in the audit log so the operation is reversible.
WITH confirmed(first_row, duplicate_row, reference, quantity) AS (
  VALUES (417, 418, 'blcl', 35), (932, 933, 'brh15w40', 5)
), removed AS (
  DELETE FROM logistics_inventory_tracking_movements duplicate
  USING confirmed, logistics_inventory_tracking_movements original, logistics_inventory_tracking_items item
  WHERE duplicate.source_row = confirmed.duplicate_row
    AND original.source_row = confirmed.first_row
    AND lower(duplicate.source_name) = 'g5-2025-de-suivi-stock.xlsx'
    AND duplicate.source_name = original.source_name
    AND duplicate.origin = 'import' AND original.origin = 'import'
    AND duplicate.version = 1 AND original.version = 1
    AND duplicate.item_id = original.item_id AND item.id = original.item_id
    AND item.normalized_reference = confirmed.reference
    AND duplicate.movement_type = 'exit' AND original.movement_type = 'exit'
    AND duplicate.quantity = confirmed.quantity AND original.quantity = confirmed.quantity
    AND ROW(duplicate.occurred_on, duplicate.requester, duplicate.vehicle_registration, duplicate.operation_label, duplicate.depot)
        IS NOT DISTINCT FROM ROW(original.occurred_on, original.requester, original.vehicle_registration, original.operation_label, original.depot)
  RETURNING duplicate.*, original.id AS retained_id
)
INSERT INTO logistics_audit_logs(action, entity_type, entity_id, before_data, details)
SELECT 'inventory_tracking.duplicate_removed', 'inventory_tracking_movement', removed.id,
       to_jsonb(removed) - 'retained_id', jsonb_build_object('retained_id', removed.retained_id)
FROM removed;
