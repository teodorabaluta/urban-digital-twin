const test = require('node:test')
const assert = require('node:assert/strict')
const { parseFacilities, createFacilityLoader } = require('../../services/emergencyFacilities')
const { createVulnerabilityLoader } = require('../../services/emergency')

const node = (id, tags, lon = 26.10) => ({ type: 'node', id, tags, lat: 44.43, lon })
const buildings = [
  node(1, { amenity: 'hospital', name: 'Spitalul Sfântul Ioan', 'addr:street': 'Strada A' }),
  node(2, { healthcare: 'hospital', name: 'Spitalul Sfantul Ioan', emergency: 'yes' }, 26.1001),
  node(3, { healthcare: 'hospital' }, 26.14),
  node(4, { amenity: 'fire_station', name: 'Stația A' }, 26.12),
  node(5, { emergency: 'yes', amenity: 'pharmacy' }),
]
const boundary = {
  type: 'relation', id: 20, tags: { 'ISO3166-2': 'RO-B', boundary: 'administrative' },
  members: [{
    role: 'outer', geometry: [[26, 44.4], [26.2, 44.4], [26.2, 44.5], [26, 44.5], [26, 44.4]]
      .map(([lon, lat]) => ({ lon, lat })),
  }],
}

test('recognizes OSM facility tags, merges duplicates, and preserves unknown values', () => {
  const { facilities } = parseFacilities(buildings)
  assert.equal(facilities.length, 3)
  assert.equal(facilities[0].emergencyDepartment, true)
  assert.equal(facilities[0].address, 'Strada A')
  assert.equal(facilities[1].name, null)
  assert.equal(facilities[1].address, null)
  assert.equal(facilities[1].sector, null)
  assert.equal(facilities[1].emergencyDepartment, null)
  assert.equal(facilities[2].type, 'fireStation')
})

test('facility loads share requests, cache results, and fall back only to real cached data', async () => {
  let calls = 0
  let now = 0
  const load = createFacilityLoader(async () => {
    if (++calls > 1) throw new Error('provider unavailable')
    return { elements: [...buildings, boundary, node(6, { amenity: 'fire_station' }, 26.3)] }
  }, () => now)
  const [first, second] = await Promise.all([load(), load()])
  assert.equal(first, second)
  assert.equal(first.facilities.length, 3)
  assert.equal(calls, 1)
  now = 7 * 60 * 60 * 1000
  assert.equal((await load()).stale, true)
  assert.equal((await load()).stale, true)
  assert.equal(calls, 2)
  await assert.rejects(createFacilityLoader(async () => { throw new Error('offline') })(), /offline/)
})

test('accessibility cache recalculates only when the OSM snapshot changes and recovers from errors', async () => {
  let calls = 0
  let fetchedAt = 'first'
  const load = createVulnerabilityLoader(async () => ({ boundary: {}, facilities: [], fetchedAt }), async () => {
    calls++
    if (calls === 2) throw new Error('AI offline')
    return { calculation: calls }
  })
  const results = await Promise.all([load(), load()])
  assert.equal(results[0].calculation, 1)
  assert.equal(results[1].calculation, 1)
  fetchedAt = 'second'
  await assert.rejects(load(), /AI offline/)
  assert.equal((await load()).calculation, 3)
})
