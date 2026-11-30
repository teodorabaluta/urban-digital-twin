const test = require('node:test')
const assert = require('node:assert/strict')
const { createPriorityZonesHandler } = require('../../routes/priorityZones')

const buildings = [{ id: 1, latitude: 44.43, longitude: 26.1, risk_class: 'RsI' }]
const result = { zones: [], noiseCount: 1 }

async function request(handler, query = {}) {
  const response = {
    statusCode: 200,
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) { this.body = body },
  }
  await handler({ query }, response)
  return { status: response.statusCode, body: response.body }
}

test('validates parameters and clamps query values before proxying', async () => {
  const calls = []
  const handler = createPriorityZonesHandler({
    loadBuildings: async () => buildings,
    requestAi: async (path, payload) => { calls.push([path, payload]); return result },
  })
  for (const query of [{ radius: '' }, { radius: ['50', '60'] }, { radius: 'Infinity' }, { min: '2.5' }, { min: 'text' }]) {
    assert.equal((await request(handler, query)).status, 400)
  }
  assert.equal(calls.length, 0)
  assert.deepEqual(await request(handler), { status: 200, body: result })
  await request(handler, { radius: '-10', min: '100' })
  await request(handler, { radius: '1200', min: '1' })
  assert.deepEqual(calls, [
    ['/seismic/clusters', { buildings, radiusM: 200, minBuildings: 5 }],
    ['/seismic/clusters', { buildings, radiusM: 50, minBuildings: 50 }],
    ['/seismic/clusters', { buildings, radiusM: 1000, minBuildings: 2 }],
  ])
})

test('reuses in-flight and cached responses per parameter pair until expiry', async () => {
  let calls = 0
  let time = 0
  const handler = createPriorityZonesHandler({
    loadBuildings: async () => buildings,
    requestAi: async () => { calls += 1; return result },
    now: () => time,
  })
  await Promise.all([request(handler), request(handler, { radius: '200', min: '5' })])
  await request(handler)
  assert.equal(calls, 1)
  await request(handler, { min: '6' })
  assert.equal(calls, 2)
  time = 300_001
  await request(handler)
  assert.equal(calls, 3)
})

test('maps AI failures to 502 and retries the next request', async () => {
  let calls = 0
  const handler = createPriorityZonesHandler({
    loadBuildings: async () => buildings,
    requestAi: async () => {
      if (++calls === 1) throw new Error('AI timeout')
      return result
    },
  })
  assert.equal((await request(handler)).status, 502)
  assert.deepEqual(await request(handler), { status: 200, body: result })
})
