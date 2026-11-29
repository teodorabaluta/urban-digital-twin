export const MODULE_PATHS = Object.freeze({
  dashboard: '/',
  risk: '/risk-analysis',
  traffic: '/traffic-intelligence',
  environment: '/environmental-monitoring',
  emergency: '/emergency-response',
})

const MODULE_BY_PATH = Object.fromEntries(
  Object.entries(MODULE_PATHS).map(([module, path]) => [path, module]),
)

export function moduleFromPath(pathname) {
  const normalizedPath = pathname.replace(/\/+$/, '') || '/'
  if (normalizedPath === '/dashboard') return 'dashboard'
  return MODULE_BY_PATH[normalizedPath] ?? null
}

export function pathForModule(module) {
  return MODULE_PATHS[module] ?? MODULE_PATHS.dashboard
}
