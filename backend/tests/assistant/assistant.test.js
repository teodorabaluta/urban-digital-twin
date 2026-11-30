const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const express = require('express')

const buildingsPath = require.resolve('../../services/buildingsRepository')
require.cache[buildingsPath] = {
  id: buildingsPath,
  filename: buildingsPath,
  loaded: true,
  exports: { findGeocodedBuildings: async () => [{ latitude: 44.4, longitude: 26.1 }] },
}

const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server))
  })
const baseUrl = (server) => `http://127.0.0.1:${server.address().port}`

// aiClient reads the URL at load time, so the fake AI server must exist first
async function setup(aiHandler) {
  const ai = await listen(aiHandler)
  process.env.AI_SERVICE_URL = baseUrl(ai)
  process.env.ASSISTANT_PROXY_TIMEOUT_MS = '300'
  for (const name of ['routes/assistant', 'services/aiClient']) {
    delete require.cache[require.resolve(`../../${name}`)]
  }
  const app = express()
  app.use(express.json())
  app.use('/api/assistant', require('../../routes/assistant'))
  const api = await listen(app)
  return { ai, api, close: () => { ai.close(); api.close() } }
}

const post = (ctx, path, body) =>
  fetch(`${baseUrl(ctx.api)}/api/assistant${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

test('status reports unavailable when the AI service is down', async () => {
  const ctx = await setup((req, res) => res.end())
  ctx.ai.close()
  try {
    const response = await fetch(`${baseUrl(ctx.api)}/api/assistant/status`)
    assert.deepEqual(await response.json(), { available: false })
  } finally {
    ctx.api.close()
  }
})

test('report routes validate input before calling the AI service', async () => {
  let calls = 0
  const ctx = await setup((req, res) => { calls += 1; res.end('{}') })
  try {
    assert.equal((await post(ctx, '/report/earthquake', { magnitude: 99 })).status, 400)
    assert.equal((await post(ctx, '/report/earthquake', { lang: 'fr' })).status, 400)
    assert.equal((await post(ctx, '/report/traffic', { hour: 30 })).status, 400)
    assert.equal((await post(ctx, '/report/traffic', { restrictions: 'x' })).status, 400)
    assert.equal((await post(ctx, '/report/environment', { wind: { speedKmh: 'a' } })).status, 400)
    assert.equal(calls, 0)
  } finally {
    ctx.close()
  }
})

test('report proxies the AI response and maps 503 to assistant_unavailable', async () => {
  let mode = 'ok'
  const ctx = await setup((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (mode === 'ok') return res.end(JSON.stringify({ source: 'ai', headline: 'h' }))
    res.statusCode = 503
    res.end(JSON.stringify({ detail: { error: 'assistant_unavailable' } }))
  })
  try {
    const ok = await post(ctx, '/report/traffic', { hour: 8, lang: 'ro' })
    assert.equal(ok.status, 200)
    assert.equal((await ok.json()).source, 'ai')

    mode = 'down'
    const down = await post(ctx, '/report/environment', { hour: 8 })
    assert.equal(down.status, 503)
    assert.deepEqual(await down.json(), { error: 'assistant_unavailable' })
    assert.equal((await post(ctx, '/report/earthquake', { magnitude: 7 })).status, 503)
  } finally {
    ctx.close()
  }
})

test('report maps a slow AI service to 503', async () => {
  const ctx = await setup(() => {})
  try {
    const response = await post(ctx, '/report/traffic', { hour: 8 })
    assert.equal(response.status, 503)
  } finally {
    ctx.ai.closeAllConnections()
    ctx.close()
  }
})
