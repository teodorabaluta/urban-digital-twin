const express = require('express')
const router = express.Router()
const { callAi, postAi } = require('../services/aiClient')

let roadsCache = null

router.get('/roads', async (req, res) => {
  try {
    roadsCache = roadsCache || (await callAi('/traffic/roads'))
    res.set('Cache-Control', 'public, max-age=3600')
    res.json(roadsCache)
  } catch (error) {
    console.error('Traffic roads error:', error)
    res.status(502).json({ error: 'Traffic service unavailable' })
  }
})

const TOMTOM_TILE_URL = 'https://api.tomtom.com/traffic/map/4/tile/flow/relative0'

router.get('/live/status', (req, res) => {
  res.json({ available: Boolean(process.env.TOMTOM_API_KEY) })
})

// Proxy so the TomTom key never reaches the browser
router.get('/live/tiles/:z/:x/:y.png', async (req, res) => {
  const key = process.env.TOMTOM_API_KEY
  if (!key) return res.status(503).json({ error: 'Live traffic not configured' })

  const { z, x, y } = req.params
  if (![z, x, y].every((value) => /^\d{1,7}$/.test(value))) {
    return res.status(400).json({ error: 'Invalid tile' })
  }

  try {
    const upstream = await fetch(`${TOMTOM_TILE_URL}/${z}/${x}/${y}.png?key=${key}&tileSize=256`)
    if (!upstream.ok) return res.status(502).json({ error: 'Live traffic unavailable' })
    res.set('Content-Type', 'image/png')
    res.set('Cache-Control', 'public, max-age=60')
    res.send(Buffer.from(await upstream.arrayBuffer()))
  } catch (error) {
    console.error('Live traffic tile error:', error.message)
    res.status(502).json({ error: 'Live traffic unavailable' })
  }
})

router.post('/state', async (req, res) => {
  const hour = Number(req.body.hour ?? 8)
  const closures = req.body.closures ?? []
  const speedZones = req.body.speedZones ?? []

  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    return res.status(400).json({ error: 'Invalid hour. Use an integer from 0 to 23.' })
  }
  if (!Array.isArray(closures) || !Array.isArray(speedZones)) {
    return res.status(400).json({ error: 'closures and speedZones must be arrays.' })
  }

  try {
    res.json(
      await postAi('/traffic/state', {
        hour,
        closures: closures.map(({ lat, lon, radiusM }) => ({
          lat,
          lon,
          radius_m: radiusM,
        })),
        speed_zones: speedZones.map(({ lat, lon, radiusM, maxSpeed }) => ({
          lat,
          lon,
          radius_m: radiusM,
          max_speed: maxSpeed,
        })),
      }),
    )
  } catch (error) {
    console.error('Traffic state error:', error)
    res.status(502).json({ error: 'Traffic service unavailable' })
  }
})

module.exports = router
