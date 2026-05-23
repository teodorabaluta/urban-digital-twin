const express = require('express')
const router = express.Router()
const pool = require('../config/db')

router.get('/', async (req, res) => {
  try {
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
      LIMIT 5000
    `)

    res.json(result.rows)
  } catch (error) {
    console.error('DB error:', error)
    res.status(500).json({ error: 'Database error' })
  }
})

module.exports = router