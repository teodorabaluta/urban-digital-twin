const test = require('node:test')
const assert = require('node:assert/strict')
const { getAirQuality } = require('../../services/environment')

test('Open-Meteo provider failures reject for graceful route-level handling', async () => {
  const originalFetch = global.fetch
  global.fetch = async () => ({ ok: false, status: 503 })
  try {
    await assert.rejects(getAirQuality(), /503/)
  } finally {
    global.fetch = originalFetch
  }
})
