const express = require('express')
const router = express.Router()
const pool = require('../config/db')

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8000'

router.post('/earthquake', async (req, res) => {
  const magnitude = Number(req.body.magnitude || 7.0)
  const epicenter = req.body.epicenter || 'vrancea'

  if (Number.isNaN(magnitude) || magnitude < 1 || magnitude > 15) {
    return res.status(400).json({
      error: 'Invalid magnitude. Use a number between 1 and 15.',
    })
  }

  let buildings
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
    `)
    buildings = result.rows
  } catch (error) {
    console.error('Simulation error:', error)
    return res.status(500).json({ error: 'Simulation failed' })
  }

  try {
    const response = await fetch(`${AI_SERVICE_URL}/simulate/earthquake`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ magnitude, epicenter, buildings }),
    })

    if (!response.ok) {
      console.error(`AI service responded with ${response.status}`)
      return res.status(502).json({ error: 'AI service unavailable' })
    }

    res.json(await response.json())
  } catch (error) {
    console.error('AI service error:', error)
    res.status(502).json({ error: 'AI service unavailable' })
  }
})

module.exports = router
