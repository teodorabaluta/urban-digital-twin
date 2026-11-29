const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8000'

async function callAi(path, options) {
  const response = await fetch(`${AI_SERVICE_URL}${path}`, options)

  if (!response.ok) {
    throw new Error(`AI service responded with ${response.status}`)
  }

  return response.json()
}

function postAi(path, body) {
  return callAi(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

module.exports = { callAi, postAi }
