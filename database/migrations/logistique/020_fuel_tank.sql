CREATE TABLE logistics_fuel_tank_import (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  filename text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE logistics_fuel_tank_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('delivery','dispense','station','reading')),
  day date,
  liters numeric(14,3) CHECK (liters > 0),
  pump numeric(14,3),
  beneficiary text,
  vehicle text,
  registration text,
  km_start numeric(14,3),
  km_end numeric(14,3),
  unit_price numeric(14,6),
  source_amount numeric(16,3),
  source_balance numeric(14,3),
  adjustment numeric(14,3) NOT NULL DEFAULT 0,
  note text,
  source_sheet text,
  source_row integer,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (source_sheet, source_row)
);

CREATE INDEX logistics_fuel_tank_entries_day_idx ON logistics_fuel_tank_entries(day, id);
