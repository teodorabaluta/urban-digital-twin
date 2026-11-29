const pool = require('../config/db')

async function findGeocodedBuildings() {
  const result = await pool.query(`
    SELECT
      id,
      street,
      street_number,
      sector,
      year_built,
      risk_class,
      'AMCCRS' AS source,
      to_jsonb(risk_buildings)->>'assessment_year' AS assessment_year,
      to_jsonb(risk_buildings)->>'source_updated_at' AS source_updated_at,
      to_jsonb(risk_buildings)->>'imported_at' AS imported_at,
      latitude,
      longitude
    FROM risk_buildings
    WHERE latitude IS NOT NULL
      AND longitude IS NOT NULL
    ORDER BY id
  `)

  return result.rows
}

module.exports = { findGeocodedBuildings }
