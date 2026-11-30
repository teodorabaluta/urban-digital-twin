const { postAi } = require('./aiClient')
const { getFacilityData } = require('./emergencyFacilities')

const CELL_SIZE_M = Number(process.env.EMERGENCY_CELL_SIZE_M ?? 500)
const REFERENCE_HOUR = Number(process.env.EMERGENCY_REFERENCE_HOUR ?? 8)
const THRESHOLDS_MINUTES = (process.env.EMERGENCY_THRESHOLDS_MINUTES ?? '5,10,15').split(',').map(Number)
const AI_TIMEOUT_MS = 45_000

function parseRouteInput(body) {
  const { destination, hospitalId = null, fireStationId = null } = body ?? {}
  if (!Number.isFinite(destination?.lat) || Math.abs(destination.lat) > 90 ||
      !Number.isFinite(destination?.lon) || Math.abs(destination.lon) > 180 ||
      [hospitalId, fireStationId].some((id) => id !== null && (typeof id !== 'string' || id.length > 80))) {
    return null
  }
  return { destination: { lat: destination.lat, lon: destination.lon }, hospitalId, fireStationId }
}

function createVulnerabilityLoader(load = getFacilityData, analyze = postAi) {
  let computation
  return async () => {
    const data = await load()
    if (!data.boundary) throw Object.assign(new Error('Bucharest boundary unavailable'), { status: 503 })
    if (computation?.fetchedAt !== data.fetchedAt) {
      const entry = { fetchedAt: data.fetchedAt }
      entry.promise = Promise.resolve().then(() => analyze('/emergency/vulnerability', {
        facilities: data.facilities, boundary: data.boundary,
        hour: REFERENCE_HOUR, cellSizeM: CELL_SIZE_M, thresholds: THRESHOLDS_MINUTES,
      }, { signal: AbortSignal.timeout(AI_TIMEOUT_MS) })).catch((error) => {
        if (computation === entry) computation = null
        throw error
      })
      computation = entry
    }
    return { ...await computation.promise, fetchedAt: data.fetchedAt, stale: Boolean(data.stale) }
  }
}

const getVulnerability = createVulnerabilityLoader()

async function getFacilities() {
  const { facilities, fetchedAt, stale } = await getFacilityData()
  return {
    facilities, fetchedAt, stale: Boolean(stale),
    counts: {
      hospitals: facilities.filter(({ type }) => type === 'hospital').length,
      fireStations: facilities.filter(({ type }) => type === 'fireStation').length,
    },
  }
}

async function getRoutes(destination, hospitalId, fireStationId) {
  const { facilities, fetchedAt, stale } = await getFacilityData()
  const result = await postAi('/emergency/routes', {
    facilities, destination, hospitalId, fireStationId, hour: REFERENCE_HOUR,
  }, { signal: AbortSignal.timeout(AI_TIMEOUT_MS) })
  return { ...result, fetchedAt, stale: Boolean(stale) }
}

module.exports = { getFacilities, getRoutes, getVulnerability, createVulnerabilityLoader, parseRouteInput }
