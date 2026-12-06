const { mkdir, rename, writeFile } = require('node:fs/promises')
const { join } = require('node:path')
const { GREEN_SPACES_QUERY, elementFeature } = require('../../services/environment')
const { FACILITIES_QUERY, parseFacilities } = require('../../services/emergencyFacilities')

const expectedSectors = ['Sector 1', 'Sector 2', 'Sector 3', 'Sector 4', 'Sector 5', 'Sector 6']

async function download(endpoint, query) {
  const url = new URL(endpoint)
  url.searchParams.set('data', query)
  const response = await fetch(url, {
    signal: AbortSignal.timeout(90_000),
    headers: { 'User-Agent': 'UrbanFlow-Digital-Twin/1.0 (OSM snapshot refresh)' },
  })
  if (!response.ok) throw new Error(`Overpass returned HTTP ${response.status}`)
  const data = await response.json()
  const sourceDate = data.osm3s?.timestamp_osm_base
  if (data.remark || !data.elements?.length || !Number.isFinite(Date.parse(sourceDate))) {
    throw new Error('Overpass returned incomplete OSM data')
  }
  return { elements: data.elements, sourceDate }
}

function validate(name, { elements }) {
  const sectors = new Set(elements.filter((element) =>
    element.tags?.boundary === 'administrative' && element.tags.admin_level === '9' && elementFeature(element),
  ).map(({ tags }) => tags.name))
  if (!expectedSectors.every((sector) => sectors.has(sector))) {
    throw new Error(`${name} is missing one or more Bucharest sectors`)
  }
  if (name === 'green-spaces') {
    if (!elements.some((element) => !element.tags?.boundary && elementFeature(element))) {
      throw new Error('No usable green-space polygons')
    }
    return
  }
  const { boundary, facilities } = parseFacilities(elements)
  if (!boundary || !['hospital', 'fireStation'].every((type) => facilities.some((facility) => facility.type === type))) {
    throw new Error('Missing Bucharest boundary, hospitals or fire stations')
  }
}

async function main() {
  const [directory, endpoint] = process.argv.slice(2)
  if (!directory || !endpoint) throw new Error('Usage: node backend/scripts/osm/refreshSnapshots.js <directory> <Overpass interpreter URL>')
  const snapshots = new Map()
  for (const [name, query] of [['green-spaces', GREEN_SPACES_QUERY], ['emergency-facilities', FACILITIES_QUERY]]) {
    const snapshot = await download(endpoint, query)
    validate(name, snapshot)
    snapshots.set(name, snapshot)
  }
  await mkdir(directory, { recursive: true })
  for (const [name, snapshot] of snapshots) {
    const destination = join(directory, `${name}.json`)
    const temporary = `${destination}.${process.pid}.tmp`
    await writeFile(temporary, JSON.stringify(snapshot), { flag: 'wx' })
    await rename(temporary, destination)
    console.log(`${name}: ${snapshot.elements.length} OSM records as of ${snapshot.sourceDate}`)
  }
}

if (require.main === module) main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})

module.exports = { validate }
