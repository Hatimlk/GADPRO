ALTER TABLE logistics_fleet_history_entries
  ADD COLUMN IF NOT EXISTS cost_import_issue text,
  ADD COLUMN IF NOT EXISTS cost_review_decision text
    CHECK (cost_review_decision IN ('accepted', 'corrected', 'ignored')),
  ADD COLUMN IF NOT EXISTS cost_review_amount numeric(14,2);

INSERT INTO logistics_module_settings(key,setting_group,label,description,value)
VALUES ('imports.intervention_cost_review_threshold','imports','Plafond de revue des interventions',
        'Montant en DH au-delà duquel un coût importé doit être validé.','100000'::jsonb)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS logistics_registration_aliases (
  alias text PRIMARY KEY,
  registration text NOT NULL CHECK (registration ~ '^[0-9]{5}-[A-Z]-[0-9]{2}$')
);

INSERT INTO logistics_registration_aliases(alias,registration) VALUES
  ('52434','52134-A-34'), ('52434-A-34','52134-A-34'), ('23980-A-35','23980-A-34'),
  ('39591-A-35','39591-A-34'), ('28344-A2-34','28344-A-34'), ('49141-A-14','49141-A-34')
ON CONFLICT (alias) DO NOTHING;

CREATE TABLE IF NOT EXISTS logistics_import_review_rows (
  domain text NOT NULL,
  source_name text NOT NULL,
  source_sheet text NOT NULL,
  source_row integer NOT NULL,
  rule text NOT NULL,
  source_data jsonb NOT NULL,
  recorded_by uuid NOT NULL,
  PRIMARY KEY (domain,source_name,source_sheet,source_row,rule)
);

CREATE OR REPLACE VIEW logistics_fleet_history_quality AS
WITH classified AS (
  SELECT e.*, CASE
    WHEN e.origin <> 'import' THEN NULL
    WHEN NULLIF(e.cost_import_issue, '') IS NOT NULL THEN e.cost_import_issue
    WHEN e.cost_amount > COALESCE((SELECT (value #>> '{}')::numeric FROM logistics_module_settings
      WHERE key='imports.intervention_cost_review_threshold'), 100000) THEN 'Montant supérieur au plafond'
    WHEN e.cost_amount > 0 AND e.mileage > 0 AND abs(e.cost_amount - e.mileage) <= greatest(1, e.mileage * 0.005)
      THEN 'Montant proche du kilométrage'
    WHEN e.cost_import_issue IS NULL AND e.cost_note ~ '[+*/=]' THEN 'Montant textuel à contrôler'
  END AS cost_issue
  FROM logistics_fleet_history_entries e
)
SELECT classified.*, CASE
  WHEN cost_review_decision = 'corrected' THEN cost_review_amount
  WHEN cost_review_decision = 'ignored' THEN NULL
  WHEN cost_review_decision = 'accepted' OR cost_issue IS NULL THEN cost_amount
END AS eligible_cost
FROM classified;

CREATE OR REPLACE VIEW logistics_fuel_tracking_quality AS
SELECT e.*, to_char(occurred_on, 'YYYY-MM') AS period,
  occurred_on < DATE '2022-01-01' OR occurred_on > (NOW() AT TIME ZONE 'Africa/Casablanca')::date AS date_to_review,
  row_number() OVER (
    PARTITION BY vehicle_id, occurred_on, odometer, quantity
    ORDER BY (fill_type = 'initial'), (distance_travelled = 0), source_name, source_row, id
  ) AS duplicate_rank
FROM logistics_fuel_tracking_entries e;
