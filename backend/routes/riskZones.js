const express = require('express')
const router = express.Router()
const { findGeocodedBuildings } = require('../services/buildingsRepository')

router.get('/', async (req, res) => {
  try {
    res.json(await findGeocodedBuildings())
  } catch (error) {
    console.error('DB error:', error)
    res.status(500).json({ error: 'Database error' })
  }
})

module.exports = router