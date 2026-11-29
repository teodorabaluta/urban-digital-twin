export const EMERGENCY_COLORS = {
  good: '#22c55e',
  moderate: '#eab308',
  high: '#f97316',
  veryHigh: '#dc2626',
  inaccessible: '#581c87',
  missing: '#64748b',
}

export const facilityLabel = (facility, t) =>
  facility?.name || t('emergency.unnamed')

export function displayMinutes(seconds, lang) {
  return (seconds / 60).toLocaleString(lang, { maximumFractionDigits: 1 })
}
