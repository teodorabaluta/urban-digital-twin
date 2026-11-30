import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import PriorityZoneList from '../../src/components/PriorityZoneList.js'
import { translations } from '../../src/languages/translations.js'
import { clampPriorityZoneParams, schedulePriorityZoneRequest } from '../../src/utils/priorityZones.js'

test('uses default values and clamps priority-zone parameters', () => {
  assert.deepEqual(clampPriorityZoneParams({}), { radiusM: 200, minBuildings: 5 })
  assert.deepEqual(clampPriorityZoneParams({ radiusM: '20', minBuildings: '70' }), { radiusM: 50, minBuildings: 50 })
  assert.deepEqual(clampPriorityZoneParams({ radiusM: 'bad', minBuildings: null }), { radiusM: 200, minBuildings: 5 })
})

test('debounces slider changes and cancels earlier requests', (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  const calls = []
  const cancel = schedulePriorityZoneRequest(() => calls.push(200))
  context.mock.timers.tick(100)
  cancel()
  schedulePriorityZoneRequest(() => calls.push(250))
  context.mock.timers.tick(299)
  assert.deepEqual(calls, [])
  context.mock.timers.tick(1)
  assert.deepEqual(calls, [250])
})

test('renders the server ranking and marks the selected zone', () => {
  const fixture = [
    { id: 7, rank: 1, buildingCount: 9, score: 19.5 },
    { id: 3, rank: 2, buildingCount: 14, score: 14 },
  ]
  const t = (key, params = {}) =>
    translations.en.priorityZones[key.split('.')[1]].replace(
      /\{(\w+)\}/g,
      (_, name) => params[name],
    )
  const html = renderToStaticMarkup(createElement(PriorityZoneList, {
    zones: fixture, selectedId: 3, select: () => {}, t, format: String,
  }))
  assert.match(html, /aria-label="Ranked priority zones"/)
  assert.match(html, /aria-pressed="false"><strong>Zone #1.*9 buildings · score 19.5/)
  assert.match(html, /aria-pressed="true"><strong>Zone #2.*14 buildings · score 14/)
  assert.ok(html.indexOf('Zone #1') < html.indexOf('Zone #2'))
})
