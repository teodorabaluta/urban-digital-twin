const { readFile } = require('node:fs/promises')
const { normalizeStreet } = require('../../services/address')
const { parseFacilities } = require('../../services/emergencyFacilities')
const { contains } = require('../../services/environment')
const { readOsmSnapshot } = require('../../services/osmSnapshot')

const streetTypes = {
  str: 'strada', bd: 'bulevardul', bld: 'bulevardul', bulevard: 'bulevardul',
  sos: 'soseaua', cal: 'calea', pta: 'piata', al: 'aleea',
}
const duplicateDistanceM = 25

function addressKey(street, number) {
  const [type, ...words] = normalizeStreet(street).normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ')
  const house = String(number ?? '').trim().replace(/\s*\([^)]*\)$/, '').trim().toLowerCase()
  if (!type || !/^\d+\s*[a-z]?$/.test(house)) return null
  return `${[streetTypes[type] ?? type, ...words].join(' ')}|${house.replace(/\s/g, '')}`
}

function distanceMeters(a, b) {
  const latitudeScale = 111320
  const longitudeScale = latitudeScale * Math.cos(a.lat * Math.PI / 180)
  return Math.hypot((a.lat - b.lat) * latitudeScale, (a.lon - b.lon) * longitudeScale)
}

function matchAddresses(buildings, records, boundary) {
  const keys = new Set(buildings.map(({ street, street_number }) => addressKey(street, street_number)).filter(Boolean))
  const candidates = new Map()
  for (const record of records) {
    const { lat, lon, street, number } = record
    const key = addressKey(street, number)
    if (!keys.has(key) || !Number.isFinite(lat) || !Number.isFinite(lon) || !contains(boundary, [lon, lat])) continue
    if (!candidates.has(key)) candidates.set(key, [])
    candidates.get(key).push(record)
  }
  const matches = []
  let ambiguous = 0
  for (const { id, street, street_number } of buildings) {
    const positions = candidates.get(addressKey(street, street_number))
    if (!positions?.length) continue
    const [first, ...others] = positions
    if (others.some((candidate) => distanceMeters(first, candidate) > duplicateDistanceM)) {
      ambiguous++
      continue
    }
    matches.push({ id, lat: first.lat, lon: first.lon, street, street_number })
  }
  return { matches, ambiguous }
}

async function main() {
  const [filename, flag] = process.argv.slice(2)
  if (!filename || (flag && flag !== '--apply')) {
    throw new Error('Usage: node matchOsmAddresses.js <OSM address JSON> [--apply]')
  }
  const { records, sourceDate } = JSON.parse(await readFile(filename, 'utf8'))
  if (!Array.isArray(records) || !records.length || !Number.isFinite(Date.parse(sourceDate))) {
    throw new Error('Invalid source extract')
  }
  const snapshot = await readOsmSnapshot('emergency-facilities')
  const boundary = snapshot && parseFacilities(snapshot.elements).boundary
  if (!boundary) throw new Error('A local OSM snapshot containing the Bucharest boundary is required')

  const pool = require('../../config/db')
  try {
    const { rows } = await pool.query(`
      SELECT id, street, street_number FROM risk_buildings
      WHERE latitude IS NULL AND longitude IS NULL ORDER BY id
    `)
    const { matches, ambiguous } = matchAddresses(rows, records, boundary)
    console.log(JSON.stringify({ records: records.length, eligible: rows.length, matched: matches.length, ambiguous, sourceDate }))
    if (flag === '--apply' && matches.length) {
      const { rowCount } = await pool.query(`
        UPDATE risk_buildings AS b
        SET latitude = m.lat, longitude = m.lon, geocoding_status = 'osm_address_match'
        FROM jsonb_to_recordset($1::jsonb) AS m(id int, lat float8, lon float8, street text, street_number text)
        WHERE b.id = m.id AND b.street = m.street AND b.street_number = m.street_number
          AND b.latitude IS NULL AND b.longitude IS NULL
      `, [JSON.stringify(matches)])
      console.log(JSON.stringify({ updated: rowCount }))
    }
  } finally {
    await pool.end()
  }
}

if (require.main === module) main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})

module.exports = { matchAddresses }
