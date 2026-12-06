import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchJson } from '../api'
import AiReport from './AiReport'
import { useLanguage } from '../languages/LanguageContext'
import {
  aqiCategory,
  canUseMlBackground,
  cellValue,
  concentrationGrid,
  concentrationColors,
  dispersionBackground,
  AQI_STEPS,
  CONCENTRATION_DIFFERENCE_COLORS,
  gridGeoJson,
  greenSpaceStats,
  matchesGreenSector,
  pmForecastValue,
  preferredForecastTime,
  temperatureScale,
} from '../utils/environment'
import EnvironmentMap from './EnvironmentMap'
import LanguageSwitcher from './LanguageSwitcher'
import ResizableSidebar from './ResizableSidebar'
import DataProvenance from './DataProvenance'
import {
  ENVIRONMENT_SCENARIO_KEY,
  ENVIRONMENT_FOCUS_KEY,
  readEnvironmentScenario,
} from '../utils/traffic'

const EMPTY = { cells: [], times: [] }
const POLLUTANTS = [
  'pm2_5',
  'pm10',
  'nitrogen_dioxide',
  'carbon_monoxide',
  'sulphur_dioxide',
  'ozone',
]
const EMISSION_POLLUTANTS = [
  'pm2_5',
  'pm10',
  'nox_emission',
  'carbon_monoxide',
  'co2_emission',
]
const AQI_COLORS = AQI_STEPS.map(({ color, max }, index) => {
  const lower = AQI_STEPS[index - 1]?.max ?? 0
  const width = Number.isFinite(max) ? max - lower : 20
  return [lower + width / 2, color]
})
const LAYERS = ['air', 'pollution', 'temperature', 'green']

function EnvironmentPage({ setActiveModule }) {
  const { lang, t } = useLanguage()
  // Set by the Traffic "environment impact" button: open the pollution layer on the impact panel
  const [focusImpact] = useState(
    () => sessionStorage.getItem(ENVIRONMENT_FOCUS_KEY) === '1',
  )
  const impactRef = useRef(null)
  const [layer, setLayer] = useState('pollution')
  const [air, setAir] = useState(EMPTY)
  const [weather, setWeather] = useState(EMPTY)
  const [forecast, setForecast] = useState(null)
  const [backgroundSource, setBackgroundSource] = useState('ml')
  const [greens, setGreens] = useState(null)
  const [stations, setStations] = useState(null)
  const [roads, setRoads] = useState([])
  const [trafficState, setTrafficState] = useState(null)
  const [selection, setSelection] = useState(null)
  const [status, setStatus] = useState('loading')
  const [requestedTime, setRequestedTime] = useState('')
  const [pollutant, setPollutant] = useState('pm2_5')
  const [mode, setMode] = useState('concentration')
  const [compareView, setCompareView] = useState('after')
  const [greenCategory, setGreenCategory] = useState('all')
  const [sector, setSector] = useState('all')
  const [showGreens, setShowGreens] = useState(false)
  const [showTraffic, setShowTraffic] = useState(false)
  const [showStations, setShowStations] = useState(false)
  const [showStatistics, setShowStatistics] = useState(false)
  const [scenario, setScenario] = useState(() => readEnvironmentScenario())
  const [simulation, setSimulation] = useState(null)
  const [simulationRequest, setSimulationRequest] = useState(null)
  const [simulationStatus, setSimulationStatus] = useState('idle')

  const [flash, setFlash] = useState(false)

  useEffect(() => {
    if (!focusImpact) return
    sessionStorage.removeItem(ENVIRONMENT_FOCUS_KEY)
    impactRef.current?.scrollIntoView({ block: 'start' })
    // Start the blink after the scroll so it is visible
    const start = setTimeout(() => setFlash(true), 300)
    const stop = setTimeout(() => setFlash(false), 3500)
    return () => {
      clearTimeout(start)
      clearTimeout(stop)
    }
  }, [focusImpact])

  useEffect(() => {
    let active = true
    let coreLoaded = 0
    let coreFinished = 0
    const load = (path, setData, required = false, options) =>
      fetchJson(path, options)
        .then((data) => {
          if (!active) return
          setData(data)
          if (required) {
            coreLoaded += 1
            setStatus('ready')
          }
        })
        .catch((error) => {
          if (required) {
            coreFinished += 1
            if (active && coreFinished === 2 && coreLoaded === 0)
              setStatus('error')
          }
          console.warn(`Could not load environment data from ${path}:`, error)
        })

    load('/api/environment/air-quality', setAir, true)
    load('/api/environment/temperature', setWeather, true)
    load('/api/environment/green-spaces', setGreens)
    load('/api/environment/stations', setStations)
    load('/api/traffic/roads', setRoads)
    load('/api/traffic/state', setTrafficState, false, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hour: 8, restrictions: [] }),
    })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!air.fetchedAt) return
    const controller = new AbortController()
    fetchJson('/api/environment/forecast', { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setForecast(data)
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setForecast({ fallbackReason: 'service_error' })
      })
    return () => controller.abort()
  }, [air.fetchedAt])

  const currentTimes = layer === 'temperature' ? weather.times : air.times
  const mlBackgroundAvailable = canUseMlBackground(forecast, air.fetchedAt)
  const mlSelected = backgroundSource === 'ml'
  const showPmForecast =
    layer === 'pollution' &&
    mode === 'concentration' &&
    ['pm2_5', 'pm10'].includes(pollutant)
  const forecastPending =
    mlSelected && Boolean(air.fetchedAt) && forecast === null
  const preferredTime = preferredForecastTime(
    currentTimes,
    requestedTime,
    showPmForecast && mlBackgroundAvailable && mlSelected
      ? forecast.correction
      : undefined,
  )
  const forecastDays = [
    ...new Set(currentTimes.map((time) => time.slice(0, 10))),
  ]
  const requestedDay = preferredTime.slice(0, 10)
  const selectedDay = forecastDays.includes(requestedDay)
    ? requestedDay
    : forecastDays[0]
  const hours = currentTimes.filter((time) => time.slice(0, 10) === selectedDay)
  const selectedHour = Math.max(0, hours.indexOf(preferredTime))
  const currentHour = hours[selectedHour]
  const safeHourIndex = Math.max(0, currentTimes.indexOf(currentHour))
  const weatherHourIndex = Math.max(-1, weather.times.indexOf(currentHour))
  const airHourIndex = Math.max(-1, air.times.indexOf(currentHour))
  const offsets =
    mlBackgroundAvailable && mlSelected
      ? forecast.correction?.[currentHour]
      : undefined
  const currentWeather = weather.cells[0]
  const wind = useMemo(() => {
    const speed = cellValue(currentWeather, 'wind_speed_10m', weatherHourIndex)
    const direction = cellValue(
      currentWeather,
      'wind_direction_10m',
      weatherHourIndex,
    )
    return speed === null || direction === null
      ? null
      : { speedKmh: speed, directionDeg: direction }
  }, [currentWeather, weatherHourIndex])

  const runImpact = useCallback(
    async (signal) => {
      setSimulationStatus('loading')
      try {
        const background = dispersionBackground(
          air.cells,
          airHourIndex,
          offsets,
        )
        const request = {
          hour: scenario?.hour ?? 8,
          restrictions: scenario?.restrictions ?? [],
          wind,
          background,
        }
        const result = await fetchJson('/api/environment/simulate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(request),
          signal,
        })
        if (signal.aborted) return
        setSimulation(result)
        setSimulationRequest(request)
        setSimulationStatus('ready')
      } catch (error) {
        if (signal.aborted) return
        console.error('Environmental simulation failed:', error)
        setSimulationStatus('error')
      }
    },
    [scenario, air, airHourIndex, wind, offsets],
  )

  useEffect(() => {
    if (!air.cells.length || forecastPending) return undefined
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      runImpact(controller.signal)
    }, 0)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [air.cells.length, forecastPending, runImpact])

  const visibleGreens = useMemo(() => {
    if (!greens) return null
    return {
      ...greens,
      features: greens.features.filter((feature) => {
        const properties = feature.properties ?? {}
        if (properties.boundary === 'administrative') return false
        if (greenCategory !== 'all' && properties.category !== greenCategory)
          return false
        if (sector !== 'all' && !matchesGreenSector(properties.sector, sector))
          return false
        return true
      }),
    }
  }, [greens, greenCategory, sector])

  const greenStats = layer === 'green' ? greenSpaceStats(greens, sector) : null
  const greenArea =
    greenStats?.totalMappedAreaM2 == null
      ? '—'
      : `${(greenStats.totalMappedAreaM2 / 1e6).toFixed(1)} km²`
  const greenCoverage =
    greenStats?.coveragePercent == null ? '—' : `${greenStats.coveragePercent}%`

  const pick = (item) => {
    if (
      item.type === 'location' &&
      layer !== 'green' &&
      !(layer === 'pollution' && mode === 'emissions')
    ) {
      const cells = layer === 'temperature' ? weather.cells : air.cells
      const nearest = cells.reduce((best, cell) => {
        const distance = Math.hypot(
          cell.lat - item.properties.lat,
          (cell.lon - item.properties.lon) *
            Math.cos((item.properties.lat * Math.PI) / 180),
        )
        return !best || distance < best.distance ? { cell, distance } : best
      }, null)?.cell
      if (nearest) {
        const source = layer === 'temperature' ? weather : air
        setSelection({
          type: 'grid',
          properties: {
            lat: nearest.lat,
            lon: nearest.lon,
            hourly: nearest.hourly,
            unit:
              source.units?.[
                layer === 'temperature' ? 'temperature_2m' : pollutant
              ] ?? (layer === 'temperature' ? '°C' : 'µg/m³'),
            units: source.units,
            source: source.source,
            mode: source.mode,
            fetchedAt: source.fetchedAt,
            resolutionKm: source.resolutionKm,
            impact: simulation?.dispersion?.cells?.find(
              (cell) => cell.lat === nearest.lat && cell.lon === nearest.lon,
            ),
          },
        })
        return
      }
    }
    setSelection(item)
  }
  const selectedCell = selection?.type === 'grid' ? selection.properties : null
  const selectedIndex =
    selectedCell?.hourly?.time?.indexOf?.(currentHour) ?? safeHourIndex
  const displayIndex = selectedIndex >= 0 ? selectedIndex : safeHourIndex
  const selectedAqi = selectedCell
    ? cellValue({ hourly: selectedCell.hourly }, 'european_aqi', displayIndex)
    : null

  const dispersion = scenario ? simulation?.dispersion : null
  const concentrationDifference =
    compareView === 'difference' &&
    Boolean(dispersion?.available) &&
    ['pm2_5', 'pm10'].includes(pollutant)
  const surface = useMemo(() => {
    if (layer === 'temperature') {
      return {
        points: gridGeoJson(weather, 'temperature_2m', safeHourIndex).features,
        colors: temperatureScale(weather, safeHourIndex),
        unit: '°C',
      }
    }
    if (layer === 'air') {
      return {
        points: gridGeoJson(air, 'european_aqi', safeHourIndex).features,
        colors: AQI_COLORS,
      }
    }
    if (layer !== 'pollution' || mode !== 'concentration') return null

    return {
      points:
        showPmForecast && forecastPending
          ? []
          : concentrationGrid(
              air,
              pollutant,
              safeHourIndex,
              dispersion,
              compareView,
              offsets,
            ),
      colors: concentrationDifference
        ? CONCENTRATION_DIFFERENCE_COLORS
        : concentrationColors(pollutant),
      unit: air.units?.[pollutant] ?? 'µg/m³',
      stepped: concentrationDifference,
    }
  }, [
    layer,
    mode,
    weather,
    air,
    safeHourIndex,
    pollutant,
    dispersion,
    compareView,
    offsets,
    showPmForecast,
    forecastPending,
    concentrationDifference,
  ])

  const legendValues =
    layer === 'air' || (layer === 'pollution' && mode === 'concentration')
      ? (surface?.points ?? []).map(({ properties }) => properties.value)
      : []

  let legend
  if (layer === 'temperature') {
    legend = surface.colors.map(([value, color], index) => {
      const min = t('environment.temperatureMin')
      const max = t('environment.temperatureMax')
      const label =
        surface.colors.length === 1
          ? `${min} / ${max}`
          : index === 0
            ? min
            : max
      const formatted = value.toLocaleString(lang, { maximumFractionDigits: 2 })
      return [`${label} ${formatted} ${surface.unit}`, color]
    })
  } else if (layer === 'air') {
    legend = AQI_STEPS.map(({ key, color }) => [
      t(`environment.legend_${key}`),
      color,
    ])
  } else if (layer === 'green') {
    legend = [[t('environment.legend_greenMapped'), '#16a34a']]
  } else if (
    concentrationDifference ||
    (mode === 'emissions' && scenario && compareView === 'difference')
  ) {
    legend = ['lower', 'similar', 'higher'].map((key, index) => [
      t(`environment.legend_${key}`),
      CONCENTRATION_DIFFERENCE_COLORS[index][1],
    ])
  } else if (mode === 'emissions') {
    legend = [
      ['lowEmissions', '#22c55e'],
      ['moderateEmissions', '#facc15'],
      ['highEmissions', '#dc2626'],
    ].map(([key, color]) => [t(`environment.legend_${key}`), color])
  } else {
    legend = surface.colors
      .slice(0, -1)
      .map(([from, color], index) => [
        t('environment.range', { from, to: surface.colors[index + 1][0] }),
        color,
      ])
  }

  const summary =
    layer === 'air'
      ? air.cells.length
        ? (() => {
            const average = (key) => {
              const values = air.cells
                .map((item) => cellValue(item, key, safeHourIndex))
                .filter((value) => value !== null)
              return values.length
                ? (
                    values.reduce((sum, value) => sum + value, 0) /
                    values.length
                  ).toFixed(1)
                : '—'
            }
            return [
              {
                label: t('environment.averageAqi'),
                value: average('european_aqi'),
              },
              {
                label: t('environment.pm25'),
                value: `${average('pm2_5')} µg/m³`,
              },
            ]
          })()
        : []
      : layer === 'temperature'
        ? weather.cells.length
          ? [
              {
                label: t('environment.averageTemperature'),
                value: `${weather.cells
                  .map((cell) =>
                    cellValue(cell, 'temperature_2m', safeHourIndex),
                  )
                  .filter((value) => value !== null)
                  .reduce(
                    (sum, value, _index, values) => sum + value / values.length,
                    0,
                  )
                  .toFixed(1)} °C`,
              },
              {
                label: t('environment.wind'),
                value: `${wind?.speedKmh ?? '—'} km/h`,
              },
            ]
          : []
        : greenStats
          ? [
              {
                label: t('environment.mappedArea'),
                value: greenArea,
              },
              {
                label: t('environment.coverage'),
                value: greenCoverage,
              },
            ]
          : []

  const panelStatus =
    status === 'loading'
      ? t('environment.loading')
      : status === 'error'
        ? t('environment.dataUnavailable')
        : null
  const showTimeline = layer !== 'green' && hours.length > 0

  return (
    <div className="app-shell environment-shell">
      <ResizableSidebar>
        <div>
          <h1>{t('appName')}</h1>
          <p className="subtitle">{t('city')}</p>
          <button
            className="back-button"
            onClick={() => setActiveModule('dashboard')}
          >
            {t('sidebar.back')}
          </button>
        </div>
        <section className="panel environment-controls-panel">
          <h2>{t('environment.title')}</h2>
          <div
            className="layer-buttons"
            role="group"
            aria-label={t('environment.layers')}
          >
            {LAYERS.map((key) => (
              <button
                key={key}
                className={layer === key ? 'active' : ''}
                aria-pressed={layer === key}
                onClick={() => {
                  setLayer(key)
                  setSelection(null)
                }}
              >
                {t(`environment.layer${key[0].toUpperCase()}${key.slice(1)}`)}
              </button>
            ))}
          </div>
          {summary.length > 0 && (
            <div className="stats-grid">
              {summary.map((item) => (
                <div className="stat-card" key={item.label}>
                  <span>{item.label}</span>
                  <strong>{item.value}</strong>
                </div>
              ))}
            </div>
          )}
          {panelStatus && <p className="environment-status">{panelStatus}</p>}
        </section>
        <section className="panel environment-controls-panel">
          {layer === 'pollution' && (
            <>
              <label className="filter-label">
                {t('environment.pollutant')}
              </label>
              <select
                className="filter-input"
                value={pollutant}
                onChange={(event) => setPollutant(event.target.value)}
              >
                {(mode === 'emissions' ? EMISSION_POLLUTANTS : POLLUTANTS).map(
                  (key) => (
                    <option key={key} value={key}>
                      {t(`environment.pollutant_${key}`)}
                    </option>
                  ),
                )}
              </select>
              <div className="layer-buttons environment-mode-buttons">
                <button
                  className={mode === 'concentration' ? 'active' : ''}
                  onClick={() => {
                    setMode('concentration')
                    if (!POLLUTANTS.includes(pollutant)) setPollutant('pm2_5')
                  }}
                >
                  {t('environment.concentration')}
                </button>
                <button
                  className={mode === 'emissions' ? 'active' : ''}
                  onClick={() => {
                    setMode('emissions')
                    if (!EMISSION_POLLUTANTS.includes(pollutant))
                      setPollutant('pm2_5')
                  }}
                >
                  {t('environment.trafficEmissions')}
                </button>
              </div>
              {scenario &&
                (mode === 'emissions' ||
                  ['pm2_5', 'pm10'].includes(pollutant)) && (
                  <div className="layer-buttons environment-compare-buttons">
                    {['before', 'after', 'difference'].map((key) => (
                      <button
                        key={key}
                        className={compareView === key ? 'active' : ''}
                        onClick={() => setCompareView(key)}
                      >
                        {t(`environment.${key}`)}
                      </button>
                    ))}
                  </div>
                )}
              <p className="environment-small-note">
                {mode === 'emissions'
                  ? t(
                      ['nitrogen_dioxide', 'nox_emission'].includes(pollutant)
                        ? 'environment.noxEmissionNote'
                        : 'environment.emissionsNote',
                    )
                  : t('environment.concentrationNote')}
              </p>
            </>
          )}
          {layer === 'green' && (
            <>
              <label className="filter-label">
                {t('environment.category')}
              </label>
              <select
                className="filter-input"
                value={greenCategory}
                onChange={(event) => setGreenCategory(event.target.value)}
              >
                {[
                  'all',
                  'park',
                  'garden',
                  'grass',
                  'forest',
                  'recreation_ground',
                  'wood',
                ].map((key) => (
                  <option key={key} value={key}>
                    {t(`environment.category_${key}`)}
                  </option>
                ))}
              </select>
              <label className="filter-label">{t('environment.sector')}</label>
              <select
                className="filter-input"
                value={sector}
                onChange={(event) => setSector(event.target.value)}
              >
                <option value="all">{t('sidebar.allSectors')}</option>
                {[1, 2, 3, 4, 5, 6].map((value) => (
                  <option key={value} value={`Sector ${value}`}>
                    {t('environment.sectorName', { value })}
                  </option>
                ))}
              </select>
            </>
          )}
          {layer !== 'green' && (
            <>
              <label className="filter-label">{t('environment.sector')}</label>
              <select
                className="filter-input"
                value={sector}
                onChange={(event) => setSector(event.target.value)}
              >
                <option value="all">{t('sidebar.allSectors')}</option>
                {[1, 2, 3, 4, 5, 6].map((value) => (
                  <option key={value} value={`Sector ${value}`}>
                    {t('environment.sectorName', { value })}
                  </option>
                ))}
              </select>
            </>
          )}
          {layer !== 'green' && (
            <>
              {showTimeline && (
                <>
                  <span className="filter-label" id="environment-day-label">
                    {t('environment.forecastDay')}
                  </span>
                  <div
                    className="layer-buttons environment-day-buttons"
                    role="group"
                    aria-labelledby="environment-day-label"
                  >
                    {forecastDays.map((date) => (
                      <button
                        key={date}
                        type="button"
                        className={date === selectedDay ? 'active' : ''}
                        aria-pressed={date === selectedDay}
                        onClick={() => {
                          const dayHours = currentTimes.filter(
                            (time) => time.slice(0, 10) === date,
                          )
                          const sameHour = dayHours.find(
                            (time) =>
                              time.slice(11, 16) === currentHour.slice(11, 16),
                          )
                          setRequestedTime(sameHour ?? dayHours[0])
                        }}
                      >
                        {new Date(`${date}T00:00:00Z`).toLocaleDateString(
                          lang,
                          {
                            weekday: 'short',
                            day: 'numeric',
                            month: 'short',
                            timeZone: 'UTC',
                          },
                        )}
                      </button>
                    ))}
                  </div>
                  <label className="filter-label" htmlFor="environment-hour">
                    {t('environment.time', {
                      value: currentHour.slice(11, 16),
                    })}
                  </label>
                  <input
                    id="environment-hour"
                    className="simulation-slider"
                    type="range"
                    min="0"
                    max={hours.length - 1}
                    value={selectedHour}
                    aria-valuetext={currentHour.slice(11, 16)}
                    disabled={hours.length === 1}
                    onChange={(event) =>
                      setRequestedTime(hours[Number(event.target.value)])
                    }
                  />
                </>
              )}
              {(layer === 'temperature' || layer === 'pollution') && (
                <label className="environment-toggle">
                  <input
                    type="checkbox"
                    checked={showGreens}
                    onChange={(event) => setShowGreens(event.target.checked)}
                  />
                  <span>{t('environment.showGreenOverlay')}</span>
                </label>
              )}
              {layer === 'temperature' && (
                <p className="environment-small-note">
                  {t('environment.temperatureResolution')}
                </p>
              )}
              {layer === 'pollution' && (
                <label className="environment-toggle">
                  <input
                    type="checkbox"
                    checked={showTraffic}
                    onChange={(event) => setShowTraffic(event.target.checked)}
                  />
                  <span>{t('environment.showTraffic')}</span>
                </label>
              )}
              {layer === 'air' && stations?.features?.length > 0 && (
                <label className="environment-toggle">
                  <input
                    type="checkbox"
                    checked={showStations}
                    onChange={(event) => setShowStations(event.target.checked)}
                  />
                  <span>
                    {t('environment.showStations', {
                      count: stations.features.length,
                    })}
                  </span>
                </label>
              )}
            </>
          )}
          <span className="filter-label">{t('traffic.legend')}</span>
          <div className="map-legend">
            {legend.map(([key, color]) => (
              <span key={key}>
                <i style={{ background: color }} />
                {key}
              </span>
            ))}
          </div>
          {legendValues.length > 0 && (
            <div className="stats-grid">
              {[
                ['temperatureMin', Math.min(...legendValues)],
                ['temperatureMax', Math.max(...legendValues)],
              ].map(([key, value]) => (
                <div className="stat-card" key={key}>
                  <span>{t(`environment.${key}`)}</span>
                  <strong>
                    {value.toLocaleString(lang, { maximumFractionDigits: 2 })}
                    {surface.unit && ` ${surface.unit}`}
                  </strong>
                </div>
              ))}
            </div>
          )}
        </section>
        {layer === 'pollution' && scenario && (
          <section
            ref={impactRef}
            className={`panel environment-simulation-panel${flash ? ' impact-flash' : ''}`}
          >
            <h2>{t('environment.impactTitle')}</h2>
            <p>
              {t('environment.scenarioLoaded', {
                count: scenario.restrictions?.length ?? 0,
              })}
            </p>
            {simulationStatus === 'loading' && (
              <p>{t('environment.simulating')}</p>
            )}
            {simulationStatus === 'error' && (
              <p>{t('environment.simulationError')}</p>
            )}
            {simulation && (
              <>
                <div className="environment-emission-table">
                  <div className="environment-emission-heading">
                    <span>{t('environment.indicator')}</span>
                    <span>{t('environment.before')}</span>
                    <span>{t('environment.after')}</span>
                    <span>{t('environment.difference')}</span>
                  </div>
                  {['PM2.5', 'PM10', 'NOx', 'CO2'].map((key) => (
                    <div key={key}>
                      <span>
                        {t(`environment.metric_${key.replace('.', '_')}`)}
                      </span>
                      <small>{simulation.emissions.baselineGph[key]} g/h</small>
                      <small>
                        {simulation.emissions.simulatedGph[key]} g/h
                      </small>
                      <strong>
                        {simulation.emissions.differenceGph[key]} g/h (
                        {simulation.emissions.differencePercent[key]}%)
                      </strong>
                    </div>
                  ))}
                </div>
                <div className="environment-traffic-comparison">
                  <span>
                    {t('environment.averageSpeed')}:{' '}
                    {simulation.traffic.baseline.averageSpeedKmh} →{' '}
                    {simulation.traffic.simulated.averageSpeedKmh} km/h
                  </span>
                  <span>
                    {t('environment.travelTime')}:{' '}
                    {simulation.traffic.baseline.travelTimeHours} →{' '}
                    {simulation.traffic.simulated.travelTimeHours} h
                  </span>
                  <span>
                    {t('environment.congestedSegments')}:{' '}
                    {simulation.traffic.baseline.congestedSegments} →{' '}
                    {simulation.traffic.simulated.congestedSegments}
                  </span>
                </div>
                {simulation.dispersion.available ? (
                  <p className="environment-small-note">
                    {t('environment.dispersionAvailable')}
                  </p>
                ) : (
                  <p className="environment-small-note">
                    {t('environment.dispersionUnavailable')}
                  </p>
                )}
                <p className="environment-small-note">
                  {t('environment.noxEmissionNote')}
                </p>
                <details className="environment-method-details">
                  <summary>{t('environment.method')}</summary>
                  <p>{t('environment.fleetAssumption')}</p>
                  <p>{t('environment.modelLimitations')}</p>
                </details>
                {simulationRequest && (
                  <AiReport
                    endpoint="/api/assistant/report/environment"
                    payload={simulationRequest}
                  />
                )}
              </>
            )}
            <button
              className="link-button"
              onClick={() => {
                sessionStorage.removeItem(ENVIRONMENT_SCENARIO_KEY)
                setScenario(null)
                setSimulation(null)
                setSimulationRequest(null)
                setSimulationStatus('idle')
                setCompareView('after')
                setSelection(null)
              }}
            >
              {t('environment.resetScenario')}
            </button>
          </section>
        )}
        {selection && (
          <section className="panel environment-details-panel">
            <div className="environment-details-heading">
              <h2>{t('environment.details')}</h2>
              <button
                className="link-button"
                onClick={() => setSelection(null)}
              >
                {t('environment.close')}
              </button>
            </div>
            {selection.type === 'grid' && (
              <>
                <strong>
                  {layer === 'air'
                    ? t('environment.aqiAtPoint')
                    : layer === 'temperature'
                      ? t('environment.temperatureAtPoint')
                      : t('environment.pollutantAtPoint')}
                </strong>
                {layer === 'air' && (
                  <p>
                    {t('environment.aqi')}: {selectedAqi ?? '—'} ·{' '}
                    {selectedAqi === null
                      ? '—'
                      : t(
                          `environment.categoryValue_${aqiCategory(selectedAqi).key}`,
                        )}
                  </p>
                )}
                {layer === 'temperature' && (
                  <p>
                    {t('environment.temperature')}:{' '}
                    {cellValue(
                      { hourly: selectedCell.hourly },
                      'temperature_2m',
                      displayIndex,
                    ) ?? '—'}{' '}
                    °C
                  </p>
                )}
                {(layer === 'air' || layer === 'pollution') &&
                  (layer === 'air' ? POLLUTANTS : [pollutant]).map((key) => {
                    const raw = cellValue(
                      { hourly: selectedCell.hourly },
                      key,
                      displayIndex,
                    )
                    const pmMetric = { pm2_5: 'PM2.5', pm10: 'PM10' }[key]
                    const value = showPmForecast
                      ? pmForecastValue(raw, pmMetric, offsets)
                      : raw
                    return (
                      <p key={key}>
                        {t(`environment.pollutant_${key}`)}: {value ?? '—'}{' '}
                        {selectedCell.units?.[key] ?? 'µg/m³'}
                      </p>
                    )
                  })}
                {layer === 'temperature' && (
                  <>
                    <p>
                      {t('environment.humidity')}:{' '}
                      {cellValue(
                        { hourly: selectedCell.hourly },
                        'relative_humidity_2m',
                        displayIndex,
                      ) ?? '—'}
                      %
                    </p>
                    <p>
                      {t('environment.wind')}:{' '}
                      {cellValue(
                        { hourly: selectedCell.hourly },
                        'wind_speed_10m',
                        displayIndex,
                      ) ?? '—'}{' '}
                      km/h ·{' '}
                      {cellValue(
                        { hourly: selectedCell.hourly },
                        'wind_direction_10m',
                        displayIndex,
                      ) ?? '—'}
                      °
                    </p>
                    <p>
                      {t('environment.precipitation')}:{' '}
                      {cellValue(
                        { hourly: selectedCell.hourly },
                        'precipitation',
                        displayIndex,
                      ) ?? '—'}{' '}
                      mm
                    </p>
                  </>
                )}
                {selectedCell.hourly && (
                  <div
                    className="environment-hourly-chart"
                    aria-label={t('environment.hourlyChart')}
                  >
                    {(
                      selectedCell.hourly[
                        layer === 'temperature' ? 'temperature_2m' : pollutant
                      ] ?? []
                    )
                      .slice(Math.max(0, displayIndex - 8), displayIndex + 9)
                      .map((value, index) => (
                        <span
                          key={index}
                          title={`${value} ${selectedCell.units?.[layer === 'temperature' ? 'temperature_2m' : pollutant] ?? 'µg/m³'}`}
                          style={{
                            height: `${Math.max(5, Math.min(100, (Math.abs(value) / (layer === 'temperature' ? 45 : 100)) * 100))}%`,
                          }}
                        />
                      ))}
                  </div>
                )}
                {layer === 'pollution' &&
                  scenario &&
                  ['pm2_5', 'pm10'].includes(pollutant) &&
                  compareView !== 'difference' &&
                  selection.impact && (
                    <p>
                      {t('environment.concentrationComparison', {
                        before:
                          selection.impact.beforeUgM3?.[
                            pollutant === 'pm10' ? 'PM10' : 'PM2.5'
                          ] ?? '—',
                        after:
                          selection.impact.afterUgM3?.[
                            pollutant === 'pm10' ? 'PM10' : 'PM2.5'
                          ] ?? '—',
                        delta:
                          selection.impact.deltaUgM3?.[
                            pollutant === 'pm10' ? 'PM10' : 'PM2.5'
                          ] ?? '—',
                      })}
                    </p>
                  )}
                <p className="environment-small-note">
                  {selectedCell.resolutionKm
                    ? t('environment.gridResolution', {
                        value: selectedCell.resolutionKm,
                      })
                    : ''}
                </p>
              </>
            )}
            {selection.type === 'station' && (
              <>
                <strong>{selection.properties.name}</strong>
                <p>{t('environment.stationMeasuredNote')}</p>
                {Object.entries(selection.properties.measurements ?? {}).map(
                  ([key, item]) => (
                    <p key={key}>
                      {key}: {item.value} {item.unit} · {item.timestamp}
                    </p>
                  ),
                )}
              </>
            )}
            {layer === 'temperature' && weather.cells.length > 0 && (
              <details className="environment-temperature-stats">
                <summary>{t('environment.temperatureStatistics')}</summary>
                {(() => {
                  const values = weather.cells
                    .map((cell) =>
                      cellValue(cell, 'temperature_2m', safeHourIndex),
                    )
                    .filter((value) => value !== null)
                  if (!values.length) return null
                  return (
                    <div>
                      <p>
                        {t('environment.temperatureMin')}: {Math.min(...values)}{' '}
                        °C
                      </p>
                      <p>
                        {t('environment.temperatureAverage')}:{' '}
                        {(
                          values.reduce((sum, value) => sum + value, 0) /
                          values.length
                        ).toFixed(1)}{' '}
                        °C
                      </p>
                      <p>
                        {t('environment.temperatureMax')}: {Math.max(...values)}{' '}
                        °C
                      </p>
                    </div>
                  )
                })()}
                <p className="environment-small-note">
                  {t('environment.noGreenCoolingResolution')}
                </p>
              </details>
            )}
            {selection.type === 'road' && (
              <>
                <strong>
                  {selection.properties.name || t('traffic.unnamedStreet')}
                </strong>
                <p>
                  {t('environment.roadLength')}:{' '}
                  {Math.round(selection.properties.lengthM)} m
                </p>
                <p>
                  {t('environment.trafficVolume')}:{' '}
                  {selection.properties.flowVph} veh/h ·{' '}
                  {t('environment.averageSpeed')}:{' '}
                  {selection.properties.speedKmh} km/h
                </p>
                <p>
                  {t('environment.estimatedEmissions')}:{' '}
                  {selection.properties.emission?.toFixed(2)} g/h (
                  {t('environment.modeled')})
                </p>
              </>
            )}
            {selection.type === 'green' && (
              <>
                <strong>
                  {selection.properties.name || t('environment.unnamedGreen')}
                </strong>
                <p>
                  {t('environment.category')}:{' '}
                  {t(`environment.category_${selection.properties.category}`)}
                </p>
                <p>
                  {t('environment.area')}:{' '}
                  {(selection.properties.areaM2 / 10000).toFixed(2)} ha
                </p>
                <p>
                  {t('environment.sector')}:{' '}
                  {selection.properties.sector || '—'}
                </p>
                <p>
                  {t('environment.access')}:{' '}
                  {selection.properties.publicAccess === null
                    ? t('environment.unknown')
                    : selection.properties.publicAccess
                      ? t('environment.public')
                      : t('environment.private')}
                </p>
              </>
            )}
            {selection.type === 'location' && (
              <p>
                {selection.properties.lat.toFixed(5)},{' '}
                {selection.properties.lon.toFixed(5)}
              </p>
            )}
          </section>
        )}
        {greenStats && (
          <section className="panel environment-stats-panel">
            <details
              open={showStatistics}
              onToggle={(event) => setShowStatistics(event.currentTarget.open)}
            >
              <summary>{t('environment.statistics')}</summary>
              <p>
                {t('environment.mappedGreenCount', {
                  value: greenStats.greenSpaceCount,
                })}
              </p>
              <p>
                {t('environment.mappedParkCount', {
                  value: greenStats.parkCount,
                })}
              </p>
              <p>
                {t('environment.mappedArea')}: {greenArea} · {greenCoverage}
              </p>
              {greenStats.bySector.map((item) => (
                <p key={item.id}>
                  {item.name}: {item.coveragePercent}%
                </p>
              ))}
              <p className="environment-small-note">
                {t('environment.osmCompleteness')}
              </p>
            </details>
          </section>
        )}
        {showPmForecast && mlBackgroundAvailable && (
          <section className="panel environment-controls-panel">
            <label className="filter-label" htmlFor="pollution-background">
              {t('environment.backgroundSource')}
            </label>
            <select
              id="pollution-background"
              className="filter-input"
              value={backgroundSource}
              onChange={(event) => setBackgroundSource(event.target.value)}
            >
              <option value="cams">{t('environment.backgroundCams')}</option>
              <option value="ml">
                {t(
                  forecast.model.experimental
                    ? 'environment.backgroundExperimental'
                    : 'environment.backgroundMl',
                )}
              </option>
            </select>
            <p className="environment-small-note">
              {t('environment.backgroundCityLimit')}
            </p>
            {forecast.model.experimental && (
              <p className="environment-small-note">
                {t('environment.backgroundExperimentalNote')}
              </p>
            )}
            {backgroundSource === 'ml' && !offsets && (
              <p role="status">{t('environment.backgroundHourFallback')}</p>
            )}
            <DataProvenance
              source={t('dataProvenance.mlBackgroundSource')}
              type="mlBackgroundType"
              rows={[
                ['forecastModelVersion', forecast.model.version],
                [
                  'forecastTrainedThrough',
                  forecast.model.trainedThrough,
                  'date',
                ],
                ...['PM2.5', 'PM10'].map((pollutant, index) => {
                  const values = forecast.model.holdoutMae[pollutant]
                  const format = (value) =>
                    value.toLocaleString(lang, { maximumFractionDigits: 2 })
                  return [
                    index ? 'forecastMaePm10' : 'forecastMaePm25',
                    t('environment.backgroundMae', {
                      model: format(values.model.mae),
                      cams: format(values.cams.mae),
                    }),
                  ]
                }),
              ]}
            />
          </section>
        )}
        {showPmForecast && air.cells.length > 0 && !mlBackgroundAvailable && (
          <section className="panel environment-controls-panel" role="status">
            {!forecastPending && <p>{t('environment.backgroundCamsActive')}</p>}
            <p>
              {t(
                forecast === null
                  ? 'environment.backgroundChecking'
                  : ({
                      no_validated_model: 'environment.backgroundNoModel',
                      insufficient_inputs:
                        'environment.backgroundInsufficientInputs',
                      service_error: 'environment.backgroundServiceError',
                    }[forecast.fallbackReason] ??
                      'environment.backgroundUnavailable'),
              )}
            </p>
          </section>
        )}
        {selection?.type === 'station' ? (
          <DataProvenance
            source={stations?.source}
            type="provisionalObservation"
            rows={[
              [
                'latestObservation',
                Object.values(selection.properties.measurements ?? {})
                  .flatMap(({ timestamp }) => (timestamp ? [timestamp] : []))
                  .sort()
                  .at(-1),
                'timestamp',
              ],
              ['fetchedAt', stations?.fetchedAt, 'timestamp'],
            ]}
          />
        ) : layer === 'green' && greens ? (
          <DataProvenance
            source={greens.source}
            type="mappedFeatures"
            rows={[
              greens.sourceDate
                ? ['osmSnapshotDate', greens.sourceDate, 'timestamp']
                : ['fetchedAt', greens.fetchedAt, 'timestamp'],
            ]}
          />
        ) : layer === 'pollution' && mode === 'emissions' && simulation ? (
          <DataProvenance
            source={t('dataProvenance.emissionsModel')}
            type="modeledEmissions"
            rows={[
              [
                'scenarioHour',
                `${String(simulation.hour ?? scenario?.hour ?? 8).padStart(2, '0')}:00`,
              ],
            ]}
          />
        ) : (
          layer !== 'green' &&
          !(layer === 'pollution' && mode === 'emissions') &&
          (layer === 'temperature' ? weather.source : air.source) && (
            <DataProvenance
              source={layer === 'temperature' ? weather.source : air.source}
              type={
                layer === 'pollution' &&
                scenario &&
                dispersion?.available &&
                ['pm2_5', 'pm10'].includes(pollutant) &&
                compareView !== 'before'
                  ? 'modeledConcentration'
                  : 'modeledForecast'
              }
              rows={[
                ['forecastTime', currentHour, 'forecast'],
                [
                  'fetchedAt',
                  (layer === 'temperature' ? weather : air).fetchedAt,
                  'timestamp',
                ],
                ...(layer === 'air' || layer === 'pollution'
                  ? [
                      [
                        'camsDataset',
                        <a href="https://doi.org/10.24381/a4005cee">
                          {t('dataProvenance.camsDatasetName')}
                        </a>,
                      ],
                      [
                        'licence',
                        <a href="https://creativecommons.org/licenses/by/4.0/">
                          CC BY 4.0
                        </a>,
                      ],
                      ['dataProcessing', t('dataProvenance.camsProcessing')],
                    ]
                  : []),
              ]}
            />
          )
        )}
        {layer === 'air' && (
          <p className="environment-map-attribution">
            {t('environment.gridResolution', { value: air.resolutionKm ?? 11 })}
          </p>
        )}
      </ResizableSidebar>
      <main className="map-section environment-map-section">
        <div className="map-header">
          <div>
            <h2>{t('environment.title')}</h2>
            <p>{t('environment.subtitle')}</p>
          </div>
          <LanguageSwitcher />
        </div>
        {status === 'error' && (
          <div className="status-banner status-info">
            {t('environment.partialData')}
          </div>
        )}
        <div className="environment-map-wrap">
          <EnvironmentMap
            layer={layer}
            air={air}
            weather={weather}
            surfacePoints={surface?.points}
            surfaceColors={surface?.colors}
            surfaceUnit={surface?.unit}
            surfaceStepped={surface?.stepped}
            greens={visibleGreens}
            sectors={greens}
            sector={sector}
            roads={roads}
            trafficState={trafficState}
            simulation={simulation}
            pollutant={pollutant}
            mode={mode}
            compareView={compareView}
            showGreens={showGreens}
            showTraffic={showTraffic}
            showStations={showStations}
            stations={stations}
            onSelect={pick}
          />
        </div>
      </main>
    </div>
  )
}

export default EnvironmentPage
