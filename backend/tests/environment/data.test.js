const test = require('node:test')
const assert = require('node:assert/strict')
const { toGrid, elementFeature, featureArea, rasterCoverage } = require('../../services/environment')

test('normalizes provider point responses into grid cells and preserves hourly units', () => {
  const grid = toGrid([{ latitude: 44.4, longitude: 26.1, hourly_units: { pm2_5: 'µg/m³' },
    hourly: { time: ['2026-01-01T00:00'], pm2_5: [3.2] } }], ['pm2_5'])
  assert.equal(grid.cells.length, 1)
  assert.equal(grid.cells[0].hourly.pm2_5[0], 3.2)
  assert.equal(grid.units.pm2_5, 'µg/m³')
})

test('parses an OSM park polygon and computes its area', () => {
  const feature = elementFeature({ type: 'way', id: 1, tags: { leisure: 'park' },
    geometry: [{ lon: 26.1, lat: 44.4 }, { lon: 26.101, lat: 44.4 },
      { lon: 26.101, lat: 44.401 }, { lon: 26.1, lat: 44.4 }] })
  assert.equal(feature.geometry.type, 'Polygon')
  assert.ok(featureArea(feature) > 0)
})

test('counts overlapping green polygons once in approximate coverage statistics', () => {
  const sector = { type: 'Feature', id: 'sector', geometry: { type: 'Polygon', coordinates: [[
    [25.88, 44.31], [26.34, 44.31], [26.34, 44.58], [25.88, 44.58], [25.88, 44.31],
  ]] }, properties: { name: 'Sector 1' } }
  const green = { type: 'Feature', id: 'park', geometry: { type: 'Polygon', coordinates: [[
    [26.10, 44.42], [26.102, 44.42], [26.102, 44.422], [26.10, 44.422], [26.10, 44.42],
  ]] }, properties: { areaM2: 100 } }
  const single = rasterCoverage([green], [sector], 100)
  const result = rasterCoverage([green, { ...green, id: 'duplicate' }], [sector], 100)
  assert.equal(result.sectors.length, 1)
  assert.equal(result.mappedAreaM2, single.mappedAreaM2)
  assert.equal(result.sectors[0].mappedAreaM2, single.sectors[0].mappedAreaM2)
})
