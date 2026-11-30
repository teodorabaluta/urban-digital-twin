export const PRIORITY_ZONE_LIMITS = {
  radiusM: { min: 50, max: 1000, defaultValue: 200, step: 10 },
  minBuildings: { min: 2, max: 50, defaultValue: 5, step: 1 },
}

export function clampPriorityZoneParams(params) {
  return Object.fromEntries(
    Object.entries(PRIORITY_ZONE_LIMITS).map(([key, limits]) => {
      const value = params[key]
      const number = value === '' || value == null ? NaN : Number(value)
      return [
        key,
        Number.isFinite(number)
          ? Math.min(limits.max, Math.max(limits.min, Math.round(number)))
          : limits.defaultValue,
      ]
    }),
  )
}

export function schedulePriorityZoneRequest(run) {
  const timer = setTimeout(run, 300)
  return () => clearTimeout(timer)
}
