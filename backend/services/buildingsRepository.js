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
