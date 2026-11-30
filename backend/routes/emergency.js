const router = require('express').Router()
const { getFacilities, getRoutes, getVulnerability, parseRouteInput } = require('../services/emergency')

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
  const input = parseRouteInput(body)
  if (!input) {
    throw Object.assign(new Error('Invalid route request'), { status: 422 })
  }
  return getRoutes(input.destination, input.hospitalId, input.fireStationId)
}))

module.exports = router
