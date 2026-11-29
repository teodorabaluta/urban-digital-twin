const router = require('express').Router()
const { getFacilities, getRoutes, getVulnerability } = require('../services/emergency')

function response(load) {
  return async (req, res) => {
    try {
      res.json(await load(req))
    } catch (error) {
      console.error('Emergency accessibility:', error.message)
      const status = error.status === 422 ? 422 : error.name === 'TimeoutError' ? 504 : 503
      res.status(status).json({ error: 'emergencyDataUnavailable' })
    }
  }
}

router.get('/facilities', response(getFacilities))
router.get('/vulnerability', response(getVulnerability))
router.post('/routes', response(({ body }) => {
  const { destination, hospitalId = null, fireStationId = null } = body ?? {}
  if (!Number.isFinite(destination?.lat) || Math.abs(destination.lat) > 90 ||
      !Number.isFinite(destination?.lon) || Math.abs(destination.lon) > 180 ||
      [hospitalId, fireStationId].some((id) => id !== null && (typeof id !== 'string' || id.length > 80))) {
    throw Object.assign(new Error('Invalid route request'), { status: 422 })
  }
  return getRoutes({ lat: destination.lat, lon: destination.lon }, hospitalId, fireStationId)
}))

module.exports = router
