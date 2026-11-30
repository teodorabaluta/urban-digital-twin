import test from 'node:test'
import assert from 'node:assert/strict'
import {
  aqiCategory,
  canUseMlBackground,
  dispersionBackground,
  concentrationGrid,
  concentrationColors,
  gridGeoJson,
  greenSpaceStats,
  pointInGeometry,
  POLLUTANT_STOPS,
  preferredForecastTime,
  sampleEnvironmentalSurface,
  temperatureScale,
} from '../../src/utils/environment.js'

test('starts at the first ML-corrected hour and preserves a manual timeline selection', () => {
  const times = ['2026-11-30T00:00', '2026-11-30T13:00']
  const corrections = { [times[1]]: { 'PM2.5': { p50: 2 }, PM10: { p50: 3 } } }
  assert.equal(preferredForecastTime(times, '', corrections), times[1])
  assert.equal(preferredForecastTime(times, times[0], corrections), times[0])
  assert.equal(preferredForecastTime(times, '', undefined), times[0])
})
import {
  ENVIRONMENT_SCENARIO_KEY,
  readEnvironmentScenario,
  readTrafficScenario,
  saveTrafficScenario,
} from '../../src/utils/traffic.js'

test('confirmed traffic survives navigation and resetting the environmental comparison', () => {
  const entries = new Map()
  const storage = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  }
  const baseline = { hour: 17, restrictions: [] }
  saveTrafficScenario(baseline, storage)
  assert.deepEqual(readTrafficScenario(storage), baseline)
  assert.equal(readEnvironmentScenario(storage), null)

  const scenario = { ...baseline, restrictions: [{ id: 'road', type: 'closure' }] }
  saveTrafficScenario(scenario, storage)
  assert.deepEqual(readTrafficScenario(storage), scenario)
  assert.deepEqual(readEnvironmentScenario(storage), scenario)

  storage.removeItem(ENVIRONMENT_SCENARIO_KEY)
  assert.equal(readEnvironmentScenario(storage), null)
  assert.deepEqual(readTrafficScenario(storage), scenario)

  saveTrafficScenario(scenario, storage)
  saveTrafficScenario(baseline, storage)
  assert.equal(readEnvironmentScenario(storage), null)
  assert.deepEqual(readTrafficScenario(storage), baseline)
})

test('background toggle requires a gated ML forecast for the current CAMS snapshot', () => {
  const feed = { camsFetchedAt: 'snapshot', model: { passedGate: true } }
  assert.equal(canUseMlBackground({ ...feed, source: 'cams' }, 'snapshot'), false)
  assert.equal(canUseMlBackground({ ...feed, source: 'ml' }, 'other'), false)
  assert.equal(canUseMlBackground({ ...feed, source: 'ml' }, 'snapshot'), true)
  assert.equal(canUseMlBackground({ ...feed, source: 'ml', model: { passedGate: false } }, 'snapshot'), false)
  assert.equal(canUseMlBackground({ ...feed, source: 'ml', model: { passedGate: false, experimental: true } }, 'snapshot'), true)
  const cells = [{ lat: 44.43, lon: 26.1, hourly: { pm2_5: [10], pm10: [20] } }]
  assert.deepEqual(dispersionBackground(cells, 0), [
    { lat: 44.43, lon: 26.1, background: { 'PM2.5': 10, PM10: 20 } },
  ])
  assert.deepEqual(dispersionBackground(cells, 0, { 'PM2.5': { p50: -20 }, PM10: { p50: 3 } }), [
    { lat: 44.43, lon: 26.1, background: { 'PM2.5': 0, PM10: 23 } },
  ])
})

test('green-space statistics follow the selected sector and keep the city totals for all sectors', () => {
  const first = { id: 1, name: 'Sectorul 1', mappedAreaM2: 120_000, coveragePercent: 9 }
  const second = { id: 2, name: 'Sector 2', mappedAreaM2: 80_000, coveragePercent: 4 }
  const data = {
    stats: { totalMappedAreaM2: 200_000, bySector: [first, second] },
    features: [
      { properties: { sector: 'Sectorul 1', category: 'park' } },
      { properties: { sector: 'Sector 2', category: 'garden' } },
      { properties: { sector: 'Sector 2', category: 'grass' } },
    ],
  }
  assert.equal(greenSpaceStats(data, 'all'), data.stats)
  assert.deepEqual(greenSpaceStats(data, 'Sector 1'), {
    totalMappedAreaM2: 120_000,
    coveragePercent: 9,
    greenSpaceCount: 1,
    parkCount: 1,
    bySector: [first],
  })
  assert.equal(greenSpaceStats(data, 'Sector 2').greenSpaceCount, 2)
  assert.equal(greenSpaceStats(data, 'Sector 2').coveragePercent, 4)
  assert.equal(greenSpaceStats(data, 'Sector 3').coveragePercent, undefined)
})

test('interpolates the temperature surface and reduces opacity away from forecast points', () => {
  const weather = {
    cells: [
      { lat: 44.44, lon: 25.98, hourly: { temperature_2m: [-2.4] } },
      { lat: 44.44, lon: 26.22, hourly: { temperature_2m: [-1.9] } },
    ],
  }
  const points = gridGeoJson(weather, 'temperature_2m').features
    .map(({ properties }) => properties)
  const near = sampleEnvironmentalSurface(points, 25.98, 44.44)
  const middle = sampleEnvironmentalSurface(points, 26.10, 44.44)
  assert.ok(Math.abs(near.value - (-2.4)) < 0.01)
  assert.ok(Math.abs(middle.value - (-2.15)) < 0.02)
  assert.ok(near.opacity > middle.opacity && middle.opacity > 0)
  assert.ok(sampleEnvironmentalSurface(points, 25.881, 44.311).opacity > 0)
  assert.ok(sampleEnvironmentalSurface(points, 26.339, 44.579).opacity > 0)
  assert.ok(sampleEnvironmentalSurface(points, 26.43, 44.445).opacity < middle.opacity)
  assert.equal(sampleEnvironmentalSurface(points, 25.81, 44.26), null)

  const [[min, minColor], [max, maxColor]] = temperatureScale(weather, 0)
  assert.deepEqual([min, max], [-2.4, -1.9])
  assert.equal(minColor, maxColor)
})

test('retains the fixed concentration thresholds when displaying forecast and scenario values', () => {
  const air = {
    cells: [
      { lat: 44.4, lon: 26.1, hourly: { pm2_5: [12] } },
      { lat: 44.5, lon: 26.1, hourly: { pm2_5: [18] } },
    ],
  }
  const dispersion = {
    available: true,
    cells: [
      { lat: 44.4, lon: 26.1, deltaUgM3: { 'PM2.5': -2 } },
      { lat: 44.5, lon: 26.1, deltaUgM3: { 'PM2.5': 3 } },
    ],
  }
  const forecast = concentrationGrid(air, 'pm2_5', 0, null, 'after')
  assert.deepEqual(forecast.map(({ properties }) => properties.value), [12, 18])
  const difference = concentrationGrid(air, 'pm2_5', 0, dispersion, 'difference')
  assert.deepEqual(difference.map(({ properties }) => properties.value), [-2, 3])
  assert.deepEqual(concentrationColors('pm2_5').map(([value]) => value), POLLUTANT_STOPS.pm2_5)
})

test('maps official European AQI bands to their configured categories', () => {
  assert.equal(aqiCategory(20).key, 'good')
  assert.equal(aqiCategory(21).key, 'fair')
  assert.equal(aqiCategory(101).key, 'extremelyPoor')
})

test('builds regional grid features and exposes six pollutant scales', () => {
  const data = { cells: [{ lat: 44.4, lon: 26.1, hourly: { pm2_5: [12] } }] }
  const grid = gridGeoJson(data, 'pm2_5')
  assert.deepEqual(grid.features[0].geometry.coordinates, [26.1, 44.4])
  assert.equal(grid.features[0].properties.value, 12)
  assert.equal(Object.keys(POLLUTANT_STOPS).length, 6)
})

test('filters geographic points against polygon geometry', () => {
  const square = { type: 'Polygon', coordinates: [[
    [26, 44], [27, 44], [27, 45], [26, 45], [26, 44],
  ]] }
  assert.equal(pointInGeometry([26.5, 44.5], square), true)
  assert.equal(pointInGeometry([27.5, 44.5], square), false)
})
