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
