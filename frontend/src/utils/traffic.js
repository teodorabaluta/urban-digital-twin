export const LEVEL_KEYS = ['free', 'moderate', 'heavy', 'severe']
export const LEVEL_COLORS = ['#16a34a', '#eab308', '#f97316', '#dc2626']
export const CLOSED_COLOR = '#111827'
export const CLOSED_LEVEL = 4

export const IMPACT_COLORS = {
  worse: '#dc2626',
  slower: '#f97316',
  better: '#16a34a',
  unchanged: '#cbd5e1',
}

export function impactColor(level, delta) {
  if (level === CLOSED_LEVEL) return CLOSED_COLOR
  if (delta <= -10) return IMPACT_COLORS.worse
  if (delta <= -3) return IMPACT_COLORS.slower
  if (delta >= 3) return IMPACT_COLORS.better
  return IMPACT_COLORS.unchanged
}
