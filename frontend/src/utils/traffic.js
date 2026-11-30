export const ENVIRONMENT_SCENARIO_KEY = 'urbanflowEnvironmentScenario'
export const ENVIRONMENT_FOCUS_KEY = 'urbanflowEnvironmentFocusImpact'
const TRAFFIC_SCENARIO_KEY = 'urbanflowTrafficScenario'

function readScenario(storage, key) {
  try {
    const scenario = JSON.parse(storage.getItem(key))
    if (
      Number.isInteger(scenario?.hour) &&
      scenario.hour >= 0 &&
      scenario.hour <= 23 &&
      Array.isArray(scenario.restrictions)
    ) {
      return scenario
    }
  } catch {
    return null
  }
  return null
}

export function readEnvironmentScenario(storage = sessionStorage) {
  const scenario = readScenario(storage, ENVIRONMENT_SCENARIO_KEY)
  return scenario?.restrictions.length ? scenario : null
}

export function readTrafficScenario(storage = sessionStorage) {
  return (
    readScenario(storage, TRAFFIC_SCENARIO_KEY) ??
    readEnvironmentScenario(storage) ?? { hour: 8, restrictions: [] }
  )
}

export function saveTrafficScenario(scenario, storage = sessionStorage) {
  const serialized = JSON.stringify(scenario)
  storage.setItem(TRAFFIC_SCENARIO_KEY, serialized)
  if (scenario.restrictions.length) {
    storage.setItem(ENVIRONMENT_SCENARIO_KEY, serialized)
  } else {
    storage.removeItem(ENVIRONMENT_SCENARIO_KEY)
  }
}

export const LEVEL_KEYS = ['free', 'moderate', 'heavy', 'severe']
export const LEVEL_COLORS = ['#16a34a', '#eab308', '#f97316', '#dc2626']
export const CLOSED_COLOR = '#111827'
export const CLOSED_LEVEL = 4

export const IMPACT_COLORS = {
  worse: '#dc2626',
  slower: '#f97316',
  better: '#16a34a',
  unchanged: '#cbd5e1',
}

export function impactColor(level, delta) {
  if (level === CLOSED_LEVEL) return CLOSED_COLOR
  if (delta <= -10) return IMPACT_COLORS.worse
  if (delta <= -3) return IMPACT_COLORS.slower
  if (delta >= 3) return IMPACT_COLORS.better
  return IMPACT_COLORS.unchanged
}
