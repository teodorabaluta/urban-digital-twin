export const AQI_STEPS = [
  { max: 20, key: 'good', color: '#2563eb' },
  { max: 40, key: 'fair', color: '#60a5fa' },
  { max: 60, key: 'moderate', color: '#f4d03f' },
  { max: 80, key: 'poor', color: '#ed8936' },
  { max: 100, key: 'veryPoor', color: '#e53e3e' },
  { max: Infinity, key: 'extremelyPoor', color: '#805ad5' },
]

export function canUseMlBackground(forecast, camsFetchedAt) {
  return (
    forecast?.source === 'ml' &&
    (forecast.model?.passedGate === true ||
      forecast.model?.experimental === true) &&
    forecast.camsFetchedAt === camsFetchedAt
  )
}

export function preferredForecastTime(times, requestedTime, correction) {
  return (
    requestedTime || times.find((time) => correction?.[time]) || times[0] || ''
  )
}

export function pmForecastValue(value, pollutant, offsets) {
  const delta = offsets?.[pollutant]?.p50
  return value === null || !Number.isFinite(delta)
    ? value
    : Math.max(0, value + delta)
}

export function dispersionBackground(cells, hourIndex, offsets) {
  return cells.map((cell) => {
    const corrected = (variable, pollutant) =>
      pmForecastValue(cellValue(cell, variable, hourIndex), pollutant, offsets)
    return {
      lat: cell.lat,
      lon: cell.lon,
      background: {
        'PM2.5': corrected('pm2_5', 'PM2.5'),
        PM10: corrected('pm10', 'PM10'),
      },
    }
  })
}

export const POLLUTANT_STOPS = {
  pm2_5: [0, 5, 15, 25, 50, 100],
  pm10: [0, 15, 30, 50, 100, 200],
  nitrogen_dioxide: [0, 20, 40, 80, 120, 200],
  carbon_monoxide: [0, 1000, 5000, 10000, 20000, 50000],
  sulphur_dioxide: [0, 20, 40, 100, 200, 500],
  ozone: [0, 60, 100, 120, 160, 240],
}

export const CONCENTRATION_COLORS = [
  '#2563eb',
  '#14b8a6',
  '#a3e635',
  '#facc15',
  '#f97316',
  '#dc2626',
]

const TEMPERATURE_BANDS = [
  { below: 5, color: '#2563eb' },
  { below: 15, color: '#0ea5e9' },
  { below: 25, color: '#16a34a' },
  { below: 35, color: '#f97316' },
  { below: Infinity, color: '#dc2626' },
]

export function temperatureScale(weather, hourIndex) {
  const values = weather.cells
    .map((cell) => cellValue(cell, 'temperature_2m', hourIndex))
    .filter((value) => value !== null)
  if (!values.length) return []
  const min = Math.min(...values)
  const max = Math.max(...values)
  const minBand = TEMPERATURE_BANDS.find(({ below }) => min < below)
  const maxBand = TEMPERATURE_BANDS.find(({ below }) => max < below)
  if (min === max) return [[min, minBand.color]]
  return [
    [min, minBand.color],
    [max, maxBand.color],
  ]
}

export function concentrationGrid(
  air,
  pollutant,
  hourIndex,
  dispersion,
  view,
  offsets,
) {
  const { features } = gridGeoJson(air, pollutant, hourIndex)
  if (!['pm2_5', 'pm10'].includes(pollutant)) return features
  const metric = pollutant === 'pm10' ? 'PM10' : 'PM2.5'
  const offset = offsets?.[metric]?.p50
  const background = (feature) =>
    Number.isFinite(offset)
      ? {
          ...feature,
          properties: {
            ...feature.properties,
            value: pmForecastValue(feature.properties.value, metric, offsets),
          },
        }
      : feature
  if (!dispersion?.available) return features.map(background)
  const cells = new Map(
    (dispersion.cells ?? []).map((cell) => [`${cell.lat},${cell.lon}`, cell]),
  )
  const field = {
    before: 'beforeUgM3',
    after: 'afterUgM3',
    difference: 'deltaUgM3',
  }[view]
  return features.flatMap((feature) => {
    const { lat, lon } = feature.properties
    const value = cells.get(`${lat},${lon}`)?.[field]?.[metric]
    if (Number.isFinite(value)) {
      return [{ ...feature, properties: { lat, lon, value } }]
    }
    return view === 'difference' ? [] : [background(feature)]
  })
}

export const CONCENTRATION_DIFFERENCE_COLORS = [
  [-Infinity, '#16a34a'],
  [-0.02, '#94a3b8'],
  [0.02, '#dc2626'],
]

export function concentrationColors(pollutant) {
  return (POLLUTANT_STOPS[pollutant] ?? POLLUTANT_STOPS.pm2_5).map(
    (value, index) => [value, CONCENTRATION_COLORS[index]],
  )
}

const SURFACE_CENTER = [26.11, 44.445]
const SURFACE_RADIUS = [0.34, 0.225]
const LONGITUDE_KM = 111 * Math.cos((SURFACE_CENTER[1] * Math.PI) / 180)

export function sampleEnvironmentalSurface(points, lon, lat) {
  const edge = Math.hypot(
    (lon - SURFACE_CENTER[0]) / SURFACE_RADIUS[0],
    (lat - SURFACE_CENTER[1]) / SURFACE_RADIUS[1],
  )
  const fade = Math.min(1, Math.max(0, (1 - edge) / 0.4))
  if (!fade) return null

  let nearestDistance = Infinity
  let weightedValue = 0
  let weightSum = 0
  for (const point of points) {
    const distance =
      ((lon - point.lon) * LONGITUDE_KM) ** 2 + ((lat - point.lat) * 111) ** 2
    const weight = 1 / Math.max(distance, 1e-6)
    weightedValue += weight * point.value
    weightSum += weight
    nearestDistance = Math.min(nearestDistance, distance)
  }
  return {
    value: weightedValue / weightSum,
    opacity:
      (0.26 + 0.44 * Math.exp(-nearestDistance / 9)) *
      fade ** 2 *
      (3 - 2 * fade),
  }
}

export function environmentalSurfaceImage(
  features,
  colors,
  sectorGeometry,
  stepped,
) {
  if (!features.length || !colors.length) return null

  const [lon, lat] = SURFACE_CENTER
  const [radiusX, radiusY] = SURFACE_RADIUS
  const west = lon - radiusX
  const east = lon + radiusX
  const north = lat + radiusY
  const south = lat - radiusY
  const mercatorY = (latitude) =>
    Math.asinh(Math.tan((latitude * Math.PI) / 180))
  const northY = mercatorY(north)
  const southY = mercatorY(south)
  const width = 512
  const height = 480
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return null

  const pixels = context.createImageData(width, height)
  const points = features.map(({ properties }) => properties)
  const rgb = (hex) =>
    [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16))
  const stops = colors.map(([value, color]) => [value, rgb(color)])
  for (let row = 0; row < height; row += 1) {
    const latitude =
      (Math.atan(
        Math.sinh(northY + ((southY - northY) * (row + 0.5)) / height),
      ) *
        180) /
      Math.PI
    for (let column = 0; column < width; column += 1) {
      const longitude = west + ((east - west) * (column + 0.5)) / width
      const point = sampleEnvironmentalSurface(points, longitude, latitude)
      if (!point) continue
      const next = stops.findIndex(([value]) => point.value < value)
      const lower = next === -1 ? stops.length - 1 : Math.max(0, next - 1)
      const [min, from] = stops[lower]
      const [max, to] = stops[next === -1 ? lower : next]
      const mix = stepped || min === max ? 0 : (point.value - min) / (max - min)
      const index = 4 * (row * width + column)
      for (let channel = 0; channel < 3; channel += 1)
        pixels.data[index + channel] =
          from[channel] + (to[channel] - from[channel]) * mix
      pixels.data[index + 3] = point.opacity * 255
    }
  }
  context.putImageData(pixels, 0, 0)

  if (sectorGeometry) {
    const polygons =
      sectorGeometry.type === 'Polygon'
        ? [sectorGeometry.coordinates]
        : sectorGeometry.coordinates
    context.beginPath()
    context.rect(0, 0, width, height)
    for (const polygon of polygons) {
      for (const ring of polygon) {
        for (const [index, [longitude, latitude]] of ring.entries()) {
          const x = ((longitude - west) / (east - west)) * width
          const y =
            ((northY - mercatorY(latitude)) / (northY - southY)) * height
          if (index === 0) context.moveTo(x, y)
          else context.lineTo(x, y)
        }
        context.closePath()
      }
    }
    context.globalCompositeOperation = 'destination-out'
    context.filter = 'blur(8px)'
    context.fill('evenodd')
  }

  return {
    url: canvas.toDataURL(),
    coordinates: [
      [west, north],
      [east, north],
      [east, south],
      [west, south],
    ],
  }
}

export function aqiCategory(value) {
  return AQI_STEPS.find((step) => value <= step.max) ?? AQI_STEPS.at(-1)
}

export function pollutantUnit(key) {
  return key === 'carbon_monoxide' ? 'µg/m³' : 'µg/m³'
}

export function cellValue(cell, variable, hourIndex = 0) {
  const value = cell?.hourly?.[variable]?.[hourIndex]
  return Number.isFinite(value) ? value : null
}

export function gridGeoJson(data, variable, hourIndex = 0) {
  return {
    type: 'FeatureCollection',
    features: (data?.cells ?? []).flatMap((cell) => {
      const value = cellValue(cell, variable, hourIndex)
      if (value === null) return []
      return [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [cell.lon, cell.lat] },
          properties: { value, lat: cell.lat, lon: cell.lon },
        },
      ]
    }),
  }
}

export function featureCollection(items = []) {
  return { type: 'FeatureCollection', features: items }
}

export function matchesGreenSector(name, sector) {
  const number = String(name ?? '').match(/^sector(?:ul)?\s*([1-6])\b/i)?.[1]
  return name === sector || (number && `Sector ${number}` === sector)
}

export function greenSpaceStats(data, sector) {
  if (!data?.stats || sector === 'all') return data?.stats

  const item = data.stats.bySector.find(({ name }) =>
    matchesGreenSector(name, sector),
  )
  const features = data.features.filter(
    ({ properties }) =>
      properties.boundary !== 'administrative' &&
      matchesGreenSector(properties.sector, sector),
  )
  return {
    totalMappedAreaM2: item?.mappedAreaM2,
    coveragePercent: item?.coveragePercent,
    greenSpaceCount: features.length,
    parkCount: features.filter(
      ({ properties }) => properties.category === 'park',
    ).length,
    bySector: item ? [item] : [],
  }
}

export function pointInGeometry(point, geometry) {
  const inRing = (ring) => {
    let inside = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      if (
        yi > point[1] !== yj > point[1] &&
        point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi || 1e-12) + xi
      )
        inside = !inside
    }
    return inside
  }
  const polygons =
    geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  return polygons.some(
    (polygon) => inRing(polygon[0]) && !polygon.slice(1).some(inRing),
  )
}
