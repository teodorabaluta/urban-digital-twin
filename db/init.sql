CREATE TABLE IF NOT EXISTS risk_buildings (
  id SERIAL PRIMARY KEY,
  street TEXT,
  street_number TEXT,
  sector TEXT,
  year_built TEXT,
  risk_class TEXT,
  geocode_address_short TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  geocoding_status TEXT
);

ALTER TABLE risk_buildings
  ADD COLUMN IF NOT EXISTS assessment_year TEXT,
  ADD COLUMN IF NOT EXISTS source_updated_at DATE,
  ADD COLUMN IF NOT EXISTS imported_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE risk_buildings
  ALTER COLUMN imported_at SET DEFAULT CURRENT_TIMESTAMP;

UPDATE risk_buildings
SET imported_at = CURRENT_TIMESTAMP
WHERE imported_at IS NULL;
