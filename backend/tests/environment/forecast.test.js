const test = require('node:test')
const assert = require('node:assert/strict')
const router = require('../../routes/environment')

const handler = router.stack.find((layer) => layer.route?.path === '/forecast').route.stack[0].handle

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this },
    set() {},
    json(body) { this.body = body; return this },
  }
}

test('forecast proxies cached feeds with timezone metadata and preserves the CAMS fallback', async () => {
  const originalFetch = global.fetch
  const fallback = { source: 'cams', model: { passedGate: false }, series: [], correction: {} }
  let calls = 0
  let fail = false
  global.fetch = async (url, options) => {
    if (String(url).endsWith('/environment/forecast')) {
      const request = JSON.parse(options.body)
      assert.equal(request.hours, 24)
      assert.equal(request.cams[0].utcOffsetSeconds, 7200)
      assert.deepEqual(request.weather[0].hourly.time, request.cams[0].hourly.time)
      if (fail) throw new Error('AI offline')
      return { ok: true, json: async () => fallback }
    }
    calls++
    return { ok: true, json: async () => ({
      latitude: 44.43, longitude: 26.10, utc_offset_seconds: 7200,
      hourly: { time: ['2025-01-01T15:00'] },
    }) }
  }
  try {
    const success = response()
    await handler({ query: { hours: '24' } }, success)
    assert.equal(success.body.source, 'cams')
    assert.equal(success.body.model.passedGate, false)
    assert.ok(success.body.camsFetchedAt)
    fail = true
    const error = response()
    await handler({ query: { hours: '24' } }, error)
    assert.equal(error.statusCode, 502)
    assert.equal(calls, 2)
  } finally {
    global.fetch = originalFetch
  }
})
