const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, writeFile, rm, rmdir } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { getAirQuality, getGreenSpaces } = require('../../services/environment')
const { readOsmSnapshot } = require('../../services/osmSnapshot')

test('a local OSM snapshot retains its provider timestamp and rejects missing data', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'urbanflow-osm-'))
  const file = join(directory, 'green-spaces.json')
  t.after(async () => {
    await rm(file, { force: true })
    await rmdir(directory)
  })
  assert.equal(await readOsmSnapshot('green-spaces', directory), null)
  const sourceDate = '2026-11-30T12:00:00Z'
  const elements = [{ type: 'way', id: 1 }]
  await writeFile(file, JSON.stringify({ elements, sourceDate }))
  assert.deepEqual(await readOsmSnapshot('green-spaces', directory), { elements, sourceDate, snapshot: true })
  await writeFile(file, JSON.stringify({ elements: [], sourceDate }))
  await assert.rejects(readOsmSnapshot('green-spaces', directory), /Invalid OpenStreetMap snapshot/)
})

test('Open-Meteo provider failures reject for graceful route-level handling', async () => {
  const originalFetch = global.fetch
  global.fetch = async () => ({ ok: false, status: 503 })
  try {
    await assert.rejects(getAirQuality(), /503/)
  } finally {
    global.fetch = originalFetch
  }
})

test('green spaces retry timed-out Overpass requests at most three times', async () => {
  const originalFetch = global.fetch
  let calls = 0
  const signals = new Set()
  try {
    global.fetch = async (_url, { signal }) => {
      calls++
      signals.add(signal)
      if (calls === 1) return { ok: false, status: 504 }
      if (calls === 2) {
        return { ok: true, json: async () => ({ remark: 'runtime error: Query timed out' }) }
      }
      throw new DOMException('The request timed out', 'TimeoutError')
    }
    await assert.rejects(getGreenSpaces(), { name: 'TimeoutError' })
    assert.equal(calls, 4)
    assert.equal(signals.size, 4)

    calls = 0
    global.fetch = async () => {
      calls++
      return { ok: false, status: 400 }
    }
    await assert.rejects(getGreenSpaces(), /400/)
    assert.equal(calls, 1)

    calls = 0
    global.fetch = async () => {
      calls++
      if (calls === 1) throw new DOMException('The request timed out', 'TimeoutError')
      return { ok: true, json: async () => ({ elements: [] }) }
    }
    assert.deepEqual((await getGreenSpaces()).features, [])
    assert.equal(calls, 2)
  } finally {
    global.fetch = originalFetch
  }
})
