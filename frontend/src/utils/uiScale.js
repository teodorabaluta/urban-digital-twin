// Text and controls grow on large screens (1x up to 1920px, 1.5x at 3840px)
export function getUiScale() {
  const scale = 1 + ((window.innerWidth - 1920) / 1920) * 0.5
  return Math.min(1.6, Math.max(1, scale))
}

export function applyUiScale() {
  document.documentElement.style.setProperty('--ui-scale', String(getUiScale()))
}
