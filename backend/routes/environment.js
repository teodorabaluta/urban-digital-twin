const express = require('express')
const router = express.Router()
const { callAi, postAi } = require('../services/aiClient')
const {
  getAirQuality,
  getTemperature,
  getGreenSpaces,
} = require('../services/environment')

async function sendProvider(res, loader) {
  try {
    res.set('Cache-Control', 'public, max-age=300')
    res.json(await loader())
  } catch (error) {
    console.error('Environment provider error:', error.message)
    res.status(error.status ?? 502).json({ error: error.status ? error.message : 'Environmental data is temporarily unavailable.' })
  }
}

router.get('/overview', async (_req, res) => {
  try {
    const [air, weather] = await Promise.all([getAirQuality(), getTemperature()])
    res.json({
      airQuality: { source: air.source, fetchedAt: air.fetchedAt, resolutionKm: air.resolutionKm },
      weather: { source: weather.source, fetchedAt: weather.fetchedAt },
    })
  } catch (error) {
    console.error('Environment overview error:', error.message)
    res.status(502).json({ error: 'Environmental overview is temporarily unavailable.' })
  }
})

router.get('/air-quality', (_req, res) => sendProvider(res, getAirQuality))
router.get('/pollution', (_req, res) => sendProvider(res, getAirQuality))
router.get('/temperature', (_req, res) => sendProvider(res, getTemperature))

router.get('/green-spaces', (req, res) => sendProvider(res, () => {
  const category = req.query.category ? String(req.query.category) : undefined
  const sector = req.query.sector ? String(req.query.sector) : undefined
  const allowed = new Set(['park', 'garden', 'grass', 'forest', 'recreation_ground', 'wood'])
  if (category && !allowed.has(category)) {
    const error = new Error('Invalid green-space category')
    error.status = 400
    throw error
  }
  if (sector && !/^Sector [1-6]$/.test(sector)) {
    const error = new Error('Invalid administrative sector')
    error.status = 400
    throw error
  }
  return getGreenSpaces({ category, sector })
}))

router.get('/green-spaces/stats', async (_req, res) => {
  try {
    const data = await getGreenSpaces()
    res.set('Cache-Control', 'public, max-age=300')
    res.json(data.stats)
  } catch (error) {
    console.error('Green-space statistics error:', error.message)
    res.status(502).json({ error: 'Green-space data is temporarily unavailable.' })
  }
})

router.get('/stations', async (_req, res) => {
  try {
    const data = await callAi('/environment/stations')
    res.set('Cache-Control', 'public, max-age=300')
    res.json(data)
  } catch (error) {
    console.error('Air-quality station error:', error.message)
    res.status(502).json({ error: 'Monitoring-station data is temporarily unavailable.' })
  }
})

router.post('/simulate', async (req, res) => {
  const { hour = 8, restrictions = [], wind, background } = req.body ?? {}
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    return res.status(400).json({ error: 'hour must be an integer from 0 to 23.' })
  }
  if (!Array.isArray(restrictions) || restrictions.length > 20) {
    return res.status(400).json({ error: 'restrictions must be an array of at most 20 items.' })
  }
  if (wind && (!Number.isFinite(wind.speedKmh) || !Number.isFinite(wind.directionDeg))) {
    return res.status(400).json({ error: 'wind must contain numeric speedKmh and directionDeg.' })
  }
  try {
    res.json(await postAi('/environment/simulate', {
      hour,
      restrictions,
      wind: wind ?? null,
      background: background ?? null,
    }))
  } catch (error) {
    console.error('Environmental simulation error:', error.message)
    res.status(error.status ?? 502).json({ error: 'Environmental simulation is temporarily unavailable.' })
  }
})

module.exports = router
