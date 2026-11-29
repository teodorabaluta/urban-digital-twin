const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8000'

async function callAi(path, options) {
  const response = await fetch(`${AI_SERVICE_URL}${path}`, options)

  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw Object.assign(new Error(`AI service responded with ${response.status}`), {
      status: response.status,
      data,
    })
  }

  return response.json()
}

function postAi(path, body, options = {}) {
  return callAi(path, {
    ...options,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

module.exports = { callAi, postAi }
