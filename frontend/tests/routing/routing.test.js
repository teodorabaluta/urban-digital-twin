import test from 'node:test'
import assert from 'node:assert/strict'
import { MODULE_PATHS, moduleFromPath, pathForModule } from '../../src/routing.js'
import { translations } from '../../src/languages/translations.js'

test('module routes map each module to a distinct direct URL', () => {
  const paths = Object.values(MODULE_PATHS)
  assert.equal(new Set(paths).size, paths.length)
  for (const [module, path] of Object.entries(MODULE_PATHS)) {
    assert.equal(moduleFromPath(path), module)
  }
})

test('module routes accept trailing slashes and the dashboard alias', () => {
  assert.equal(moduleFromPath('/risk-analysis/'), 'risk')
  assert.equal(moduleFromPath('/dashboard'), 'dashboard')
})

test('module routes fall back cleanly for unknown paths and modules', () => {
  assert.equal(moduleFromPath('/not-a-module'), null)
  assert.equal(pathForModule('not-a-module'), '/')
})

test('emergency navigation preserves the previous path and supports both languages', () => {
  assert.equal(pathForModule('emergency'), '/emergency-management')
  assert.equal(moduleFromPath('/emergency-response/'), 'emergency')
  assert.deepEqual(Object.keys(translations.ro.emergency), Object.keys(translations.en.emergency))
  for (const lang of ['en', 'ro']) {
    assert.equal(translations[lang].dashboard.emergency.title, translations[lang].emergency.title)
  }
})
