const express = require('express')
const router = express.Router()
const { postAi } = require('../services/aiClient')
const { findGeocodedBuildings } = require('../services/buildingsRepository')

router.post('/earthquake', async (req, res) => {
  const magnitude = Number(req.body.magnitude || 7.0)
  const epicenter = req.body.epicenter || 'vrancea'
  const lang = req.body.lang === 'ro' ? 'ro' : 'en'

  if (Number.isNaN(magnitude) || magnitude < 1 || magnitude > 15) {
    return res.status(400).json({
      error: 'Invalid magnitude. Use a number between 1 and 15.',
    })
  }

  let buildings
  try {
    buildings = await findGeocodedBuildings()
  } catch (error) {
    console.error('Simulation error:', error)
    return res.status(500).json({ error: 'Simulation failed' })
  }

  try {
    const result = await postAi('/simulate/earthquake', { magnitude, epicenter, lang, buildings })
    res.json({ ...result, calculatedAt: new Date().toISOString() })
  } catch (error) {
    console.error('AI service error:', error)
    res.status(502).json({ error: 'AI service unavailable' })
  }
})

module.exports = router
