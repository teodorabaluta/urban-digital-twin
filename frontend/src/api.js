export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:5000'

export async function fetchJson(path, options) {
  const response = await fetch(`${API_URL}${path}`, options)
  const data = await response.json().catch(() => null)

  if (!response.ok) {
    throw Object.assign(new Error(data?.error || ''), {
      status: response.status,
    })
  }

  return data
}

export function fetchPriorityZones({ radiusM, minBuildings }, options) {
  const query = new URLSearchParams({ radius: radiusM, min: minBuildings })
  return fetchJson(`/api/risk-zones?${query}`, options)
}
