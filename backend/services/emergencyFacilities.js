const { CITY_BBOX, contains, elementFeature, requestOverpass } = require('./environment')
const { readOsmSnapshot } = require('./osmSnapshot')

const FACILITIES_QUERY = `[out:json][timeout:35];
(
  relation["boundary"="administrative"]["ISO3166-2"="RO-B"];
  relation["boundary"="administrative"]["admin_level"="9"](${CITY_BBOX});
  nwr["amenity"~"^(hospital|fire_station)$"](${CITY_BBOX});
  nwr["healthcare"="hospital"](${CITY_BBOX});
  nwr["emergency"="emergency_ward"](${CITY_BBOX});
);
out geom;`
const CACHE_MS = 6 * 60 * 60 * 1000
const DUPLICATE_DISTANCE_DEGREES = 0.0015

function getPoint(element, geometry) {
  const center = element.type === 'node' ? element : element.center
  if (Number.isFinite(center?.lat) && Number.isFinite(center?.lon)) {
    return [center.lon, center.lat]
  }
  if (!geometry) return null
  const ring = geometry.type === 'Polygon' ? geometry.coordinates[0] : geometry.coordinates[0][0]
  const vertices = ring.slice(0, -1)
  const point = vertices.reduce(([x, y], [lon, lat]) => [x + lon / vertices.length, y + lat / vertices.length], [0, 0])
  return contains(geometry, point) ? point : ring[0]
}

function formatAddress(tags) {
  return tags['addr:full'] || [
    tags['addr:street'] || tags['addr:place'], tags['addr:housenumber'],
  ].filter(Boolean).join(' ') || null
}

function nameKey(name) {
  return name?.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function sameFacility(a, b) {
  if (a.type !== b.type) return false
  if (a.wikidata && a.wikidata === b.wikidata) return true
  const nearby = Math.hypot(a.lon - b.lon, a.lat - b.lat) < DUPLICATE_DISTANCE_DEGREES
  const contained = (a.geometry && contains(a.geometry, [b.lon, b.lat])) ||
    (b.geometry && contains(b.geometry, [a.lon, a.lat]))
  if (!nearby && !contained) return false
  if (a.name && b.name) return nameKey(a.name) === nameKey(b.name)
  return Boolean(a.address && a.address === b.address)
}

function parseFacilities(elements) {
  const city = elements.find(({ tags }) => tags?.['ISO3166-2'] === 'RO-B' && tags.boundary === 'administrative')
  const boundary = city ? elementFeature(city)?.geometry ?? null : null
  const sectors = elements.filter(({ tags }) => tags?.boundary === 'administrative' && tags.admin_level === '9')
    .map(elementFeature).filter(Boolean)
  const wards = elements.filter(({ tags }) => tags?.emergency === 'emergency_ward')
    .map((element) => getPoint(element, element.type === 'node' ? null : elementFeature(element)?.geometry)).filter(Boolean)
  const facilities = []
  const seen = new Set()
  const candidates = [...elements].sort((a, b) => Number(a.type === 'node') - Number(b.type === 'node'))
  for (const element of candidates) {
    const tags = element.tags ?? {}
    const isHospital = tags.amenity === 'hospital' || tags.healthcare === 'hospital'
    if (!isHospital && tags.amenity !== 'fire_station') continue
    const id = `${element.type}/${element.id}`
    if (seen.has(id)) continue
    seen.add(id)
    const geometry = element.type === 'node' ? null : elementFeature(element)?.geometry
    const point = getPoint(element, geometry)
    if (!point || (boundary && !contains(boundary, point))) continue
    const [lon, lat] = point
    const area = sectors.find((sector) => contains(sector.geometry, point))
    const emergencyDepartment = !isHospital ? null
      : ['yes', 'emergency_ward'].includes(tags.emergency) || (geometry && wards.some((ward) => contains(geometry, ward)))
        ? true : tags.emergency === 'no' ? false : null
    const facility = {
      id, type: isHospital ? 'hospital' : 'fireStation', name: tags.name ?? null,
      address: formatAddress(tags), sector: area?.properties.name ?? null,
      emergencyDepartment, lat, lon, geometry, wikidata: tags.wikidata,
    }
    const existing = facilities.find((item) => sameFacility(item, facility))
    if (existing) {
      for (const key of ['name', 'address', 'sector']) existing[key] ??= facility[key]
      if (facility.emergencyDepartment === true) existing.emergencyDepartment = true
      else existing.emergencyDepartment ??= facility.emergencyDepartment
    } else {
      facilities.push(facility)
    }
  }
  return {
    boundary,
    facilities: facilities.map(({ geometry: _geometry, wikidata: _wikidata, ...facility }) => facility),
  }
}

function createFacilityLoader(request = requestOverpass, now = Date.now) {
  let cached
  let pending
  return async () => {
    if (cached?.expiresAt > now()) return cached.value
    if (!pending) {
      pending = Promise.resolve().then(async () => {
        const data = await readOsmSnapshot('emergency-facilities') ?? await request(FACILITIES_QUERY, 0)
        if (data.remark) throw new Error('Overpass returned an incomplete result')
        const parsed = parseFacilities(data.elements ?? [])
        if (!parsed.boundary) throw new Error('Bucharest OSM boundary unavailable')
        const value = { ...parsed, fetchedAt: data.sourceDate ?? new Date(now()).toISOString() }
        cached = { value, expiresAt: now() + CACHE_MS }
        return value
      }).catch((error) => {
        if (cached) {
          cached.expiresAt = now() + 60_000
          cached.value = { ...cached.value, stale: true }
          return cached.value
        }
        throw error
      }).finally(() => { pending = null })
    }
    return pending
  }
}

module.exports = { getFacilityData: createFacilityLoader(), createFacilityLoader, parseFacilities, FACILITIES_QUERY }
