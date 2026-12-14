-- Carburant : une date de plein hors de la plage [date d'acquisition du véhicule ; aujourd'hui]
-- indique une saisie erronée (ex. "Juillet 2002", "Septembre 2029"). La date d'acquisition de
-- référence est celle du Parc (logistics_fleet_history_vehicles.registered_on) ; si absente, on
-- retombe sur celle des Vidanges (logistics_oil_change_tracking.acquisition_date). Si aucune des
-- deux sources n'a de date, on ne peut valider que la borne haute (pas de date dans le futur) :
-- on ne devine jamais une borne basse qui n'existe nulle part.

CREATE OR REPLACE VIEW logistics_fuel_tracking_quality AS
SELECT e.*, to_char(e.occurred_on, 'YYYY-MM') AS period,
  (e.occurred_on < COALESCE(acq.acquisition_date, DATE '1900-01-01')
    OR e.occurred_on > (NOW() AT TIME ZONE 'Africa/Casablanca')::date) AS date_to_review,
  row_number() OVER (
    PARTITION BY e.vehicle_id, e.occurred_on, e.odometer, e.quantity
    ORDER BY (e.fill_type = 'initial'), (e.distance_travelled = 0), e.source_name, e.source_row, e.id
  ) AS duplicate_rank,
  acq.acquisition_date AS vehicle_acquisition_date
FROM logistics_fuel_tracking_entries e
JOIN logistics_fuel_tracking_vehicles v ON v.id = e.vehicle_id
LEFT JOIN LATERAL (
  SELECT COALESCE(
    (SELECT MIN(parc.registered_on) FROM logistics_fleet_history_vehicles parc
      WHERE regexp_replace(upper(parc.registration_number), '[^A-Z0-9]', '', 'g') = v.normalized_registration
        AND parc.registered_on IS NOT NULL),
    (SELECT MIN(vidange.acquisition_date) FROM logistics_oil_change_tracking vidange
      WHERE regexp_replace(upper(vidange.registration_number), '[^A-Z0-9]', '', 'g') = v.normalized_registration
        AND vidange.acquisition_date IS NOT NULL)
  ) AS acquisition_date
) acq ON true;
