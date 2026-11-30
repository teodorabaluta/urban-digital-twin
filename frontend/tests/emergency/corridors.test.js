import assert from 'node:assert/strict'
import test from 'node:test'
import { corridorBounds, groupCorridorSegments, matchingCorridorRoad } from '../../src/utils/emergency.js'

function edge(id, name, coordinates) {
  return { id, properties: { name }, geometry: { type: 'LineString', coordinates } }
}

test('shows one corridor option per named road while preserving all ranked segments', () => {
  const a = edge(1, 'Calea Rahovei', [[26.08, 44.4], [26.09, 44.42]])
  const b = edge(2, 'Șoseaua Pantelimon', [[26.16, 44.44], [26.18, 44.45]])
  const c = edge(3, 'Calea Rahovei', [[26.07, 44.39], [26.08, 44.4]])
  const groups = groupCorridorSegments([a, b, c])
  assert.deepEqual(groups.map(({ name }) => name), ['Calea Rahovei', 'Șoseaua Pantelimon'])
  assert.deepEqual(groups[0].features.map(({ id }) => id), [1, 3])
  assert.deepEqual(corridorBounds(groups[0].features), [[26.07, 44.39], [26.09, 44.42]])
  assert.deepEqual(corridorBounds([a, b, c]), [[26.07, 44.39], [26.18, 44.45]])
})

test('keeps unnamed segments separate and handles an empty corridor layer', () => {
  const a = edge(1, null, [[26, 44], [26.01, 44]])
  const b = edge(2, '', [[26, 44], [26.01, 44]])
  assert.equal(groupCorridorSegments([a, b]).length, 2)
  assert.equal(corridorBounds([]), null)
})

test('uses the named road geometry for context beyond the ranked segment', () => {
  const ranked = edge(1, 'Calea Rahovei', [[26.08, 44.4], [26.09, 44.42]])
  const other = edge(2, 'Another road', [[26.16, 44.44], [26.18, 44.45]])
  const extension = edge(3, 'Calea Rahovei', [[26.05, 44.38], [26.08, 44.4]])
  const context = matchingCorridorRoad([ranked, other, extension], 'calea rahovei')
  assert.deepEqual(context.map(({ id }) => id), [1, 3])
  assert.deepEqual(corridorBounds(context), [[26.05, 44.38], [26.09, 44.42]])
})
