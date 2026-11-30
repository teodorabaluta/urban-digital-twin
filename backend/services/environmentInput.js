// Validation and payload assembly shared by /api/environment/simulate and the AI report route
function parseSimulationInput(body) {
  const { hour = 8, restrictions = [], wind, background } = body ?? {}
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    return { error: 'hour must be an integer from 0 to 23.' }
  }
  if (!Array.isArray(restrictions) || restrictions.length > 20) {
    return { error: 'restrictions must be an array of at most 20 items.' }
  }
  if (wind && (!Number.isFinite(wind.speedKmh) || !Number.isFinite(wind.directionDeg))) {
    return { error: 'wind must contain numeric speedKmh and directionDeg.' }
  }
  return {
    payload: { hour, restrictions, wind: wind ?? null, background: background ?? null },
  }
}

module.exports = { parseSimulationInput }
