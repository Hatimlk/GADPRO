-- Le Parc, les Vidanges et le Carburant tiennent chacun leur propre registre de véhicules,
-- liés seulement par immatriculation normalisée. Cette vue fusionne tous les relevés de
-- kilométrage connus par véhicule, toutes sources confondues, triés par date, et calcule
-- l'écart entre deux relevés consécutifs. Un écart supérieur à 50 000 km signale une saisie
-- probablement erronée dans l'une des deux sources ; c'est à l'utilisateur de trancher.

CREATE OR REPLACE VIEW logistics_mileage_readings AS
SELECT regexp_replace(upper(v.registration_number), '[^A-Z0-9]', '', 'g') AS normalized_registration,
  v.registration_number, 'parc'::text AS source, e.occurred_on AS reading_date, e.mileage AS mileage_value
FROM logistics_fleet_history_entries e
JOIN logistics_fleet_history_vehicles v ON v.id = e.vehicle_id
WHERE e.mileage IS NOT NULL AND e.mileage > 0 AND e.occurred_on IS NOT NULL

UNION ALL
SELECT regexp_replace(upper(o.registration_number), '[^A-Z0-9]', '', 'g'),
  o.registration_number, 'vidange', COALESCE(o.mileage_updated_at, o.last_service_date), o.current_mileage
FROM logistics_oil_change_tracking o
WHERE o.current_mileage > 0 AND COALESCE(o.mileage_updated_at, o.last_service_date) IS NOT NULL

UNION ALL
SELECT regexp_replace(upper(o.registration_number), '[^A-Z0-9]', '', 'g'),
  o.registration_number, 'vidange', h.service_date, h.service_mileage
FROM logistics_oil_change_history h
JOIN logistics_oil_change_tracking o ON o.id = h.tracking_id
WHERE h.service_mileage > 0 AND h.service_date IS NOT NULL

UNION ALL
SELECT f.normalized_registration, f.registration_number, 'carburant', e.occurred_on, e.odometer
FROM logistics_fuel_tracking_entries e
JOIN logistics_fuel_tracking_vehicles f ON f.id = e.vehicle_id
WHERE e.odometer IS NOT NULL AND e.odometer > 0;

CREATE OR REPLACE VIEW logistics_mileage_jump_quality AS
SELECT normalized_registration,
  source AS source_from, registration_number AS registration_from, reading_date AS date_from, mileage_value AS mileage_from,
  next_source AS source_to, next_registration AS registration_to, next_date AS date_to, next_mileage AS mileage_to,
  abs(next_mileage - mileage_value) AS mileage_gap
FROM (
  SELECT normalized_registration, source, registration_number, reading_date, mileage_value,
    LEAD(source) OVER w AS next_source, LEAD(registration_number) OVER w AS next_registration,
    LEAD(reading_date) OVER w AS next_date, LEAD(mileage_value) OVER w AS next_mileage
  FROM logistics_mileage_readings
  WINDOW w AS (PARTITION BY normalized_registration ORDER BY reading_date, mileage_value)
) ordered
WHERE next_mileage IS NOT NULL AND abs(next_mileage - mileage_value) > 50000;
