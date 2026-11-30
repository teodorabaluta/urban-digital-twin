const router = require('express').Router()
const { postAi } = require('../services/aiClient')
const { findGeocodedBuildings } = require('../services/buildingsRepository')

const CACHE_TTL_MS = 5 * 60_000
const CACHE_MAX_SIZE = 32
const AI_TIMEOUT_MS = 30_000

function parseParameter(value, fallback, min, max, integer = false) {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || !value.trim()) return null
  const number = Number(value)
  if (!Number.isFinite(number) || (integer && !Number.isInteger(number))) return null
  return Math.min(max, Math.max(min, number))
}

function createPriorityZonesHandler({
  loadBuildings = findGeocodedBuildings,
  requestAi = postAi,
  now = Date.now,
} = {}) {
  const cache = new Map()

  return async (req, res) => {
    const radiusM = parseParameter(req.query.radius, 200, 50, 1000)
    const minBuildings = parseParameter(req.query.min, 5, 2, 50, true)
    if (radiusM === null || minBuildings === null) {
      return res.status(400).json({ error: 'radius must be a number and min must be an integer.' })
    }

    const key = `${radiusM},${minBuildings}`
    let entry = cache.get(key)
    if (!entry || entry.expiresAt <= now()) {
      cache.delete(key)
      if (cache.size >= CACHE_MAX_SIZE) cache.delete(cache.keys().next().value)
      entry = { expiresAt: Infinity }
      const pending = entry
      pending.promise = Promise.resolve().then(async () => {
        const buildings = await loadBuildings()
        const result = await requestAi('/seismic/clusters', { buildings, radiusM, minBuildings }, {
          signal: AbortSignal.timeout(AI_TIMEOUT_MS),
        })
        pending.expiresAt = now() + CACHE_TTL_MS
        return result
      }).catch((error) => {
        if (cache.get(key) === pending) cache.delete(key)
        throw error
      })
      cache.set(key, pending)
    }
    try {
      return res.json(await entry.promise)
    } catch (error) {
      console.error('Priority zones unavailable:', error.message)
      return res.status(502).json({ error: 'Priority zones unavailable' })
    }
  }
}

router.get('/', createPriorityZonesHandler())
module.exports = router
module.exports.createPriorityZonesHandler = createPriorityZonesHandler
