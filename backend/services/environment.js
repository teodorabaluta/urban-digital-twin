const AIR_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality'
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast'
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter'
const { points: GRID, forecastWeather: WEATHER_VARIABLES } = require('./environmentGrid.json')
const { readOsmSnapshot } = require('./osmSnapshot')
const CITY = {
  south: 44.31,
  north: 44.58,
  west: 25.88,
  east: 26.34,
}
const CITY_BBOX = `${CITY.south},${CITY.west},${CITY.north},${CITY.east}`
const GREEN_SPACES_QUERY = `[out:json][timeout:35];(way["leisure"~"^(park|garden)$"](${CITY_BBOX});relation["leisure"~"^(park|garden)$"](${CITY_BBOX});way["landuse"~"^(grass|forest|recreation_ground)$"](${CITY_BBOX});relation["landuse"~"^(grass|forest|recreation_ground)$"](${CITY_BBOX});way["natural"="wood"](${CITY_BBOX});relation["natural"="wood"](${CITY_BBOX});relation["boundary"="administrative"]["admin_level"="9"](${CITY_BBOX}););out geom;`
const cache = new Map()
const providerTimeoutMs = Number(process.env.ENV_PROVIDER_TIMEOUT_MS || 40000)
const providerCacheMs = Number(process.env.ENV_PROVIDER_CACHE_MS || 30 * 60 * 1000)
const greenCacheMs = Number(process.env.ENV_GREEN_CACHE_MS || 6 * 60 * 60 * 1000)
const OVERPASS_TIMEOUT_RETRIES = 3

async function cached(key, ttlMs, loader) {
  const now = Date.now()
  const entry = cache.get(key)
  if (entry?.expiresAt > now) return entry.value
  try {
    const value = await loader()
    cache.set(key, { value, expiresAt: now + ttlMs })
    return value
  } catch (error) {
    if (entry) return { ...entry.value, stale: true }
    throw error
  }
}

async function requestJson(url, options = {}) {
  const signal = AbortSignal.timeout(providerTimeoutMs)
  try {
    const response = await fetch(url, {
      ...options,
      signal,
      headers: { ...options.headers, 'User-Agent': 'UrbanFlow-Digital-Twin/1.0 (environment module)' },
    })
    if (!response.ok) {
      throw Object.assign(new Error(`Environmental provider responded ${response.status}`), {
        providerStatus: response.status,
      })
    }
    return await response.json()
  } catch (error) {
    signal.throwIfAborted()
    throw error
  }
}

async function requestOverpass(query, retries = OVERPASS_TIMEOUT_RETRIES) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const data = await requestJson(OVERPASS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }),
      })
      if (/runtime error:.*\b(?:timed out|timeout)\b/i.test(data.remark ?? '')) {
        throw new DOMException(data.remark, 'TimeoutError')
      }
      return data
    } catch (error) {
      const timedOut = error.name === 'TimeoutError' || error.providerStatus === 504
      if (!timedOut || attempt === retries) throw error
    }
  }
}

function locationsFrom(data) {
  return Array.isArray(data) ? data : [data]
}

function locationQuery(base, hourly) {
  const url = new URL(base)
  url.searchParams.set('latitude', GRID.map(([lat]) => lat).join(','))
  url.searchParams.set('longitude', GRID.map(([, lon]) => lon).join(','))
  url.searchParams.set('hourly', hourly.join(','))
  url.searchParams.set('timezone', 'Europe/Bucharest')
  url.searchParams.set('forecast_days', '5')
  return url
}

function toGrid(data, variables) {
  const cells = new Map()
  for (const location of locationsFrom(data)) {
    const key = `${location.latitude},${location.longitude}`
    if (!cells.has(key)) cells.set(key, {
      lat: location.latitude,
      lon: location.longitude,
      elevationM: location.elevation,
      hourly: location.hourly,
    })
  }
  return {
    cells: [...cells.values()],
    times: locationsFrom(data)[0]?.hourly?.time ?? [],
    units: data.hourly_units ?? locationsFrom(data)[0]?.hourly_units ?? {},
    variables,
    utcOffsetSeconds: locationsFrom(data)[0]?.utc_offset_seconds,
  }
}

const AIR_VARIABLES = [
  'european_aqi', 'pm2_5', 'pm10', 'nitrogen_dioxide',
  'carbon_monoxide', 'sulphur_dioxide', 'ozone',
]
function getAirQuality() {
  const url = locationQuery(AIR_URL, AIR_VARIABLES)
  return cached('air-quality', providerCacheMs, async () => ({
    ...toGrid(await requestJson(url), AIR_VARIABLES),
    source: 'Open-Meteo Air Quality API (CAMS Europe)',
    sourceUrl: 'https://open-meteo.com/en/docs/air-quality-api',
    resolutionKm: 11,
    mode: 'modelled forecast',
    fetchedAt: new Date().toISOString(),
  }))
}

function getTemperature() {
  return cached('temperature', providerCacheMs, async () => {
    let variables = WEATHER_VARIABLES
    let data
    try {
      data = await requestJson(locationQuery(WEATHER_URL, variables))
    } catch (error) {
      if (error.providerStatus !== 400) throw error
      // The original weather layer can still work if the provider rejects the extra ML fields.
      variables = WEATHER_VARIABLES.filter((key) => !['boundary_layer_height', 'surface_pressure'].includes(key))
      data = await requestJson(locationQuery(WEATHER_URL, variables))
    }
    return {
      ...toGrid(data, variables),
      source: 'Open-Meteo Forecast API',
      sourceUrl: 'https://open-meteo.com/en/docs',
      mode: 'model forecast',
      fetchedAt: new Date().toISOString(),
    }
  })
}

const tagsForGreen = [
  ['leisure', 'park'], ['leisure', 'garden'], ['landuse', 'grass'],
  ['landuse', 'forest'], ['landuse', 'recreation_ground'], ['natural', 'wood'],
]
const categoryName = (tags) => tags.leisure || tags.landuse || tags.natural || 'green'

function closeRing(points) {
  if (!Array.isArray(points) || points.length < 3) return null
  const ring = points.map(({ lon, lat }) => [lon, lat])
  if (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]) ring.push(ring[0])
  return ring.length >= 4 ? ring : null
}

function stitchRings(members, role) {
  const lines = members.filter((member) => member.role === role && member.geometry?.length > 1)
    .map((member) => member.geometry.map(({ lon, lat }) => [lon, lat]))
  const rings = []
  while (lines.length) {
    const ring = lines.shift()
    let changed = true
    while (changed && (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1])) {
      changed = false
      const end = ring.at(-1)
      const match = lines.findIndex((line) => {
        const first = line[0]
        const last = line.at(-1)
        return (first[0] === end[0] && first[1] === end[1]) || (last[0] === end[0] && last[1] === end[1])
      })
      if (match >= 0) {
        let next = lines.splice(match, 1)[0]
        if (next.at(-1)[0] === end[0] && next.at(-1)[1] === end[1]) next = next.reverse()
        ring.push(...next.slice(1))
        changed = true
      }
    }
    if (ring.length >= 4 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]) rings.push(ring)
  }
  return rings
}

function elementFeature(element) {
  const props = element.tags ?? {}
  if (element.type === 'way') {
    const ring = closeRing(element.geometry)
    return ring ? { type: 'Feature', id: `way/${element.id}`, geometry: { type: 'Polygon', coordinates: [ring] }, properties: props } : null
  }
  const outer = stitchRings(element.members ?? [], 'outer')
  const inner = stitchRings(element.members ?? [], 'inner')
  if (!outer.length) return null
  const polygons = outer.map((ring) => [ring])
  // Overpass supplies closed member rings for most city park relations; keep
  // unassigned inner rings separate rather than incorrectly filling them.
  for (const hole of inner) {
    const parent = polygons.find((polygon) => pointInRing(hole[0], polygon[0]))
    if (parent) parent.push(hole)
  }
  return {
    type: 'Feature',
    id: `relation/${element.id}`,
    geometry: polygons.length === 1
      ? { type: 'Polygon', coordinates: polygons[0] }
      : { type: 'MultiPolygon', coordinates: polygons },
    properties: props,
  }
}

function ringsOf(geometry) {
  return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
}

function pointInRing(point, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    const cross = ((yi > point[1]) !== (yj > point[1])) &&
      (point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi || 1e-12) + xi)
    if (cross) inside = !inside
  }
  return inside
}

function contains(geometry, point) {
  return ringsOf(geometry).some((polygon) =>
    pointInRing(point, polygon[0]) && !polygon.slice(1).some((hole) => pointInRing(point, hole)),
  )
}

function ringAreaM2(ring) {
  const radius = 6371008.8
  let area = 0
  for (let i = 0; i < ring.length - 1; i++) {
    const [lon1, lat1] = ring[i]
    const [lon2, lat2] = ring[i + 1]
    area += (lon2 - lon1) * Math.PI / 180 *
      (2 + Math.sin(lat1 * Math.PI / 180) + Math.sin(lat2 * Math.PI / 180))
  }
  return Math.abs(area * radius * radius / 2)
}

function featureArea(feature) {
  return ringsOf(feature.geometry).reduce((sum, polygon) =>
    sum + ringAreaM2(polygon[0]) - polygon.slice(1).reduce((holes, ring) => holes + ringAreaM2(ring), 0), 0,
  )
}

function ringPoint(ring) {
  return [ring.slice(0, -1).reduce((sum, point) => sum + point[0], 0) / (ring.length - 1),
    ring.slice(0, -1).reduce((sum, point) => sum + point[1], 0) / (ring.length - 1)]
}

function sectorFor(point, sectors) {
  return sectors.find((feature) => contains(feature.geometry, point))
}

function rasterCoverage(greens, sectors, resolutionM = 100) {
  if (!sectors.length) return { mappedAreaM2: greens.reduce((sum, f) => sum + f.properties.areaM2, 0), coveragePercent: null, sectors: [] }
  const greenCells = new Set()
  const sectorCells = new Map(sectors.map((feature) => [feature.id, 0]))
  const greenBySector = new Map(sectors.map((feature) => [feature.id, 0]))
  const minLat = 44.31, maxLat = 44.58, minLon = 25.88, maxLon = 26.34
  const latStep = resolutionM / 111320
  const lonStep = resolutionM / (111320 * Math.cos(44.43 * Math.PI / 180))
  const cols = Math.ceil((maxLon - minLon) / lonStep)
  const greenBuckets = new Map()
  const bucketDegrees = 0.01
  greens.forEach((feature, index) => {
    const rings = ringsOf(feature.geometry)
    const points = rings.flatMap((polygon) => polygon[0])
    const minX = Math.floor(Math.min(...points.map((point) => point[0])) / bucketDegrees)
    const maxX = Math.floor(Math.max(...points.map((point) => point[0])) / bucketDegrees)
    const minY = Math.floor(Math.min(...points.map((point) => point[1])) / bucketDegrees)
    const maxY = Math.floor(Math.max(...points.map((point) => point[1])) / bucketDegrees)
    for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) {
      const key = `${x}:${y}`
      if (!greenBuckets.has(key)) greenBuckets.set(key, [])
      greenBuckets.get(key).push({ index, rings })
    }
  })
  for (let row = 0; row <= Math.ceil((maxLat - minLat) / latStep); row++) {
    const lat = minLat + (row + 0.5) * latStep
    for (let col = 0; col < cols; col++) {
      const lon = minLon + (col + 0.5) * lonStep
      const point = [lon, lat]
      const sector = sectorFor(point, sectors)
      if (!sector) continue
      sectorCells.set(sector.id, sectorCells.get(sector.id) + 1)
      const candidates = greenBuckets.get(`${Math.floor(lon / bucketDegrees)}:${Math.floor(lat / bucketDegrees)}`) ?? []
      if (candidates.some(({ rings }) => rings.some((polygon) =>
        pointInRing(point, polygon[0]) && !polygon.slice(1).some((hole) => pointInRing(point, hole)),
      ))) {
        const key = `${row}:${col}`
        greenCells.add(key)
        greenBySector.set(sector.id, greenBySector.get(sector.id) + 1)
      }
    }
  }
  const cellArea = latStep * 111320 * lonStep * 111320 * Math.cos(44.43 * Math.PI / 180)
  const bySector = sectors.map((feature) => {
    const total = sectorCells.get(feature.id) * cellArea
    const green = greenBySector.get(feature.id) * cellArea
    return { id: feature.id, name: feature.properties.name ?? `Sector ${feature.properties.ref ?? '?'}`,
      mappedAreaM2: Math.round(green), sectorAreaM2: Math.round(total),
      coveragePercent: total ? Math.round(green / total * 1000) / 10 : 0 }
  })
  const totalSectorCells = [...sectorCells.values()].reduce((sum, value) => sum + value, 0)
  return { mappedAreaM2: Math.round(greenCells.size * cellArea),
    coveragePercent: totalSectorCells ? Math.round(greenCells.size / totalSectorCells * 1000) / 10 : null,
    sectors: bySector }
}

async function loadGreenSpaces() {
  return cached('green-spaces', greenCacheMs, async () => {
    const raw = await readOsmSnapshot('green-spaces') ?? await requestOverpass(GREEN_SPACES_QUERY)
    const greens = []
    const sectors = []
    const seen = new Set()
    for (const element of raw.elements ?? []) {
      const feature = elementFeature(element)
      if (!feature || seen.has(feature.id)) continue
      seen.add(feature.id)
      feature.properties.osmId = element.id
      feature.properties.name = element.tags?.name ?? null
      if (element.tags?.boundary === 'administrative') {
        sectors.push(feature)
        continue
      }
      feature.properties.category = categoryName(element.tags ?? {})
      feature.properties.areaM2 = Math.round(featureArea(feature))
      feature.properties.sector = sectorFor(ringPoint(ringsOf(feature.geometry)[0][0]), sectors)?.properties?.name ?? null
      feature.properties.publicAccess = ['yes', 'permissive', 'public'].includes(element.tags?.access)
        ? true : element.tags?.access === 'private' ? false : null
      greens.push(feature)
    }
    for (const green of greens) {
      green.properties.sector = sectorFor(ringPoint(ringsOf(green.geometry)[0][0]), sectors)?.properties?.name ?? null
    }
    const coverage = rasterCoverage(greens, sectors)
    const sectorStats = coverage.sectors
    return {
      type: 'FeatureCollection', features: [...greens, ...sectors],
      stats: {
        totalMappedAreaM2: coverage.mappedAreaM2,
        coveragePercent: coverage.coveragePercent,
        greenSpaceCount: greens.length,
        parkCount: greens.filter((f) => f.properties.category === 'park').length,
        bySector: sectorStats,
        lowerCoverageSectors: [...sectorStats].sort((a, b) => a.coveragePercent - b.coveragePercent).slice(0, 2),
        rasterResolutionM: 100,
      },
      fetchedAt: raw.sourceDate ?? new Date().toISOString(),
      sourceDate: raw.sourceDate,
      source: raw.snapshot ? 'OpenStreetMap' : 'OpenStreetMap via Overpass API',
      sourceUrl: 'https://www.openstreetmap.org/copyright',
      attribution: '© OpenStreetMap contributors',
      mode: 'mapped features; completeness varies',
    }
  })
}

async function getGreenSpaces({ category, sector } = {}) {
  const data = await loadGreenSpaces()
  const features = data.features.filter((feature) => {
    if (feature.properties.boundary === 'administrative') return true
    if (category && feature.properties.category !== category) return false
    if (sector && feature.properties.sector !== sector) return false
    return true
  })
  return { ...data, features }
}

module.exports = {
  AIR_VARIABLES,
  WEATHER_VARIABLES,
  CITY,
  CITY_BBOX,
  GREEN_SPACES_QUERY,
  getAirQuality,
  getTemperature,
  getGreenSpaces,
  // Export parsing/math helpers for deterministic unit tests.
  toGrid,
  elementFeature,
  featureArea,
  contains,
  rasterCoverage,
  requestOverpass,
}
