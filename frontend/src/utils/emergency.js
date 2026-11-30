export const EMERGENCY_COLORS = {
  good: '#22c55e',
  moderate: '#eab308',
  high: '#f97316',
  veryHigh: '#dc2626',
  inaccessible: '#581c87',
  missing: '#64748b',
}

export const facilityLabel = (facility, t) =>
  facility?.name || t('emergency.unnamed')

export function displayMinutes(seconds, lang) {
  return (seconds / 60).toLocaleString(lang, { maximumFractionDigits: 1 })
}

export function groupCorridorSegments(features) {
  const groups = new Map()
  for (const feature of features) {
    const name = feature.properties.name?.trim()
    const id = name ? `road:${name}` : `edge:${feature.id}`
    if (!groups.has(id)) groups.set(id, { id, name, features: [] })
    groups.get(id).features.push(feature)
  }
  return [...groups.values()]
}

export function corridorBounds(features) {
  const points = features.flatMap(({ geometry }) => geometry.coordinates)
  if (!points.length) return null
  const longitudes = points.map(([lon]) => lon)
  const latitudes = points.map(([, lat]) => lat)
  return [
    [Math.min(...longitudes), Math.min(...latitudes)],
    [Math.max(...longitudes), Math.max(...latitudes)],
  ]
}

export function matchingCorridorRoad(roads, name) {
  if (!name) return []
  const normalizedName = name.normalize('NFC').trim().toLowerCase()
  return roads.filter(
    ({ properties }) =>
      properties.name?.normalize('NFC').trim().toLowerCase() === normalizedName,
  )
}
