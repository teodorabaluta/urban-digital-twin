const express = require('express')
const { rateLimit } = require('express-rate-limit')
const { callAi, postAi } = require('../services/aiClient')
const { findGeocodedBuildings } = require('../services/buildingsRepository')
const { parseSimulationInput } = require('../services/environmentInput')
const { getRoutes, getVulnerability, parseRouteInput } = require('../services/emergency')

const router = express.Router()

const limiter = rateLimit({
  windowMs: Number(process.env.ASSISTANT_RATE_WINDOW_MS) || 60_000,
  limit: Number(process.env.ASSISTANT_RATE_LIMIT) || 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'rate_limited' },
})

router.use(limiter)

router.get('/status', async (req, res) => {
  try {
    const { available } = await callAi('/assistant/status')
    res.json({ available: Boolean(available) })
  } catch (error) {
    res.json({ available: false })
  }
})

const reportLimiter = rateLimit({
  windowMs: Number(process.env.ASSISTANT_RATE_WINDOW_MS) || 60_000,
  limit: Number(process.env.ASSISTANT_REPORT_RATE_LIMIT) || 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'rate_limited' },
})

const PROXY_TIMEOUT_MS = () => Number(process.env.ASSISTANT_PROXY_TIMEOUT_MS) || 30_000

function parseLang(body) {
  return body?.lang === 'ro' ? 'ro' : body?.lang === 'en' || body?.lang === undefined ? 'en' : null
}

// Proxies a report request; the AI service owns every number and the fallback logic
async function proxyReport(res, module, path, payload) {
  try {
    const report = await postAi(path, payload, { signal: AbortSignal.timeout(PROXY_TIMEOUT_MS()) })
    console.info(`Assistant report module=${module} source=${report.source}`)
    res.json(report)
  } catch (error) {
    const timedOut = error.name === 'TimeoutError' || error.name === 'AbortError'
    if (timedOut || error.status === 503) {
      console.warn(`Assistant report module=${module} unavailable`)
      return res.status(503).json({ error: 'assistant_unavailable' })
    }
    console.error('Assistant report error:', error.message)
    res.status(502).json({ error: 'AI service unavailable' })
  }
}

router.use('/report', reportLimiter)

router.post('/report/earthquake', async (req, res) => {
  const magnitude = Number(req.body?.magnitude || 7.0)
  const epicenter = req.body?.epicenter || 'vrancea'
  const lang = parseLang(req.body)
  if (Number.isNaN(magnitude) || magnitude < 1 || magnitude > 15) {
    return res.status(400).json({ error: 'Invalid magnitude. Use a number between 1 and 15.' })
  }
  if (typeof epicenter !== 'string') {
    return res.status(400).json({ error: 'epicenter must be a string.' })
  }
  if (!lang) return res.status(400).json({ error: 'lang must be "ro" or "en".' })

  let buildings
  try {
    buildings = await findGeocodedBuildings()
  } catch (error) {
    console.error('Assistant report error:', error)
    return res.status(500).json({ error: 'Report failed' })
  }
  proxyReport(res, 'earthquake', '/assistant/report/earthquake', {
    magnitude,
    epicenter,
    lang,
    buildings,
  })
})

router.post('/report/traffic', (req, res) => {
  const { hour = 8, restrictions = [] } = req.body ?? {}
  const lang = parseLang(req.body)
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    return res.status(400).json({ error: 'hour must be an integer from 0 to 23.' })
  }
  if (!Array.isArray(restrictions) || restrictions.length > 20) {
    return res.status(400).json({ error: 'restrictions must be an array of at most 20 items.' })
  }
  if (!lang) return res.status(400).json({ error: 'lang must be "ro" or "en".' })
  proxyReport(res, 'traffic', '/assistant/report/traffic', { hour, restrictions, lang })
})

router.post('/report/environment', (req, res) => {
  const { error, payload } = parseSimulationInput(req.body)
  const lang = parseLang(req.body)
  if (error) return res.status(400).json({ error })
  if (!lang) return res.status(400).json({ error: 'lang must be "ro" or "en".' })
  proxyReport(res, 'environment', '/assistant/report/environment', { ...payload, lang })
})

router.post('/report/emergency', async (req, res) => {
  const { mode, metric = 'combined' } = req.body ?? {}
  const lang = parseLang(req.body)
  if (!lang) return res.status(400).json({ error: 'lang must be "ro" or "en".' })
  if (!['vulnerability', 'routes'].includes(mode)) {
    return res.status(400).json({ error: 'mode must be "vulnerability" or "routes".' })
  }
  const input = mode === 'routes' ? parseRouteInput(req.body) : null
  if ((mode === 'routes' && !input) || (mode === 'vulnerability' && !['combined', 'hospital', 'fireStation'].includes(metric))) {
    return res.status(400).json({ error: 'Invalid emergency report inputs.' })
  }
  try {
    const payload = { mode, lang }
    if (mode === 'vulnerability') {
      const data = await getVulnerability()
      payload.hour = data.hour
      payload.metric = metric
      payload.counts = data.counts[metric]
      payload.travelTimes = {}
      for (const kind of ['hospital', 'fireStation']) {
        if (metric !== 'combined' && metric !== kind) continue
        payload.travelTimes[kind] = data.grid.features
          .map(({ properties }) => properties[kind])
          .filter((result) => result?.status === 'available')
          .map((result) => result.seconds)
      }
    } else {
      const data = await getRoutes(input.destination, input.hospitalId, input.fireStationId)
      payload.hour = data.hour
      for (const kind of ['hospital', 'fireStation']) {
        const { status = 'missing', seconds, distanceM } = data[kind] ?? {}
        payload[kind] = { status, seconds, distanceM }
      }
    }
    return proxyReport(res, 'emergency', '/assistant/report/emergency', payload)
  } catch (error) {
    console.warn('Emergency report facts unavailable:', error.message)
    return res.status(503).json({ error: 'assistant_unavailable' })
  }
})

module.exports = router
