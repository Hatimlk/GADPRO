-- Les écrans de revue des coûts, le calcul des dates carburant et le calcul des écarts
-- de stock reposent sur des vues (022_import_quality.sql) : aucune ligne n'est mutée
-- quand elles s'activent, donc aucun événement n'était écrit dans le journal d'audit.
-- Cette migration enregistre une fois, de façon rétroactive, l'état qu'elles ont déjà
-- produit, avec le nombre de lignes concerné, pour que le journal reflète ce qui a eu
-- lieu. actor_user_id reste NULL : l'opération vient du schéma, pas d'un utilisateur.

INSERT INTO logistics_audit_logs(action, entity_type, details)
SELECT 'fleet_history.cost_threshold_review_backfilled', 'fleet_history_entry',
  jsonb_build_object(
    'interventions_importees', count(*) FILTER (WHERE origin = 'import'),
    'a_revoir', count(*) FILTER (WHERE cost_issue IS NOT NULL),
    'cout_total_retenu', COALESCE(sum(eligible_cost), 0)
  )
FROM logistics_fleet_history_quality;

INSERT INTO logistics_audit_logs(action, entity_type, details)
SELECT 'fuel_tracking.date_and_consumption_review_backfilled', 'fuel_tracking_entry',
  jsonb_build_object(
    'lignes', count(*),
    'pleins_initiaux_exclus', count(*) FILTER (WHERE fill_type = 'initial'),
    'dates_a_revoir', count(*) FILTER (WHERE date_to_review),
    'doublons', count(*) FILTER (WHERE duplicate_rank > 1),
    'periodes', count(DISTINCT period)
  )
FROM logistics_fuel_tracking_quality;

INSERT INTO logistics_audit_logs(action, entity_type, details)
SELECT 'inventory_tracking.stock_variance_backfilled', 'inventory_tracking_item',
  jsonb_build_object(
    'articles', count(*),
    'ecarts_inventaire_physique', count(*) FILTER (WHERE abs(calculated - inventory_quantity) > 0.0001),
    'ecarts_fichier_declare', count(*) FILTER (WHERE abs(calculated - declared_quantity) > 0.0001)
  )
FROM (
  SELECT i.inventory_quantity, i.declared_quantity,
    i.opening_quantity + COALESCE(SUM(CASE m.movement_type WHEN 'entry' THEN m.quantity ELSE -m.quantity END), 0) AS calculated
  FROM logistics_inventory_tracking_items i
  LEFT JOIN logistics_inventory_tracking_movements m ON m.item_id = i.id
  GROUP BY i.id
) balances;
