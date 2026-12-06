import { useEffect, useState } from 'react'
import { fetchJson } from '../api'
import AiReport from './AiReport'
import { useLanguage } from '../languages/LanguageContext'
import {
  CLOSED_COLOR,
  ENVIRONMENT_FOCUS_KEY,
  IMPACT_COLORS,
  LEVEL_COLORS,
  LEVEL_KEYS,
  readTrafficScenario,
  saveTrafficScenario,
} from '../utils/traffic'
import LanguageSwitcher from './LanguageSwitcher'
import TrafficMap from './TrafficMap'
import ResizableSidebar from './ResizableSidebar'
import DataProvenance from './DataProvenance'

const MAX_RESTRICTIONS = 20

function TrafficPage({ setActiveModule }) {
  const { t } = useLanguage()
  const [roads, setRoads] = useState([])
  const [state, setState] = useState(null)
  const [status, setStatus] = useState('loading')
  const [scenario, setScenario] = useState(() => readTrafficScenario())
  const { hour, restrictions } = scenario
  const [view, setView] = useState('congestion')
  const [tool, setTool] = useState('none')
  const [radiusM, setRadiusM] = useState(600)
  const [pending, setPending] = useState(null)
  const [selection, setSelection] = useState([])
  const [focus, setFocus] = useState(null)
  const [mode, setMode] = useState('simulation')
  const [liveStatus, setLiveStatus] = useState('checking')
  const liveAvailable = liveStatus === 'available'
  const live = mode === 'live'

  useEffect(() => {
    const controller = new AbortController()
    fetchJson('/api/traffic/live/status', {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((data) => {
        if (typeof data?.available !== 'boolean') {
          setLiveStatus('error')
          return
        }
        setLiveStatus(data.available ? 'available' : 'unconfigured')
      })
      .catch((error) => {
        if (error.name !== 'AbortError') setLiveStatus('error')
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    fetchJson('/api/traffic/roads')
      .then(setRoads)
      .catch((error) => {
        console.error('Failed to load roads:', error)
        setStatus('error')
      })
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    // Debounced so dragging the hour slider does not flood the API
    const timeout = setTimeout(() => {
      fetchJson('/api/traffic/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ hour, restrictions }),
      })
        .then((data) => {
          setState(data)
          setStatus('ready')
        })
        .catch((error) => {
          if (error.name !== 'AbortError') {
            console.error('Failed to load traffic state:', error)
            setStatus('error')
          }
        })
    }, 250)

    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [hour, restrictions])

  const addRestriction = async (point) => {
    if (restrictions.length >= MAX_RESTRICTIONS) return
    if (tool === 'area') {
      setPending({
        id: `${Date.now()}`,
        type: 'area',
        lat: point.lat,
        lon: point.lon,
        radius_m: radiusM,
        direction: 'both',
      })
      return
    }
    const next = [...selection, point]
    setSelection(next)
    if (next.length < 2) return
    try {
      const section = await fetchJson('/api/traffic/section', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ a: next[0], b: next[1] }),
      })
      setPending({
        id: `${Date.now()}`,
        type: tool,
        a: section.a,
        b: section.b,
        section,
        direction: 'both',
        max_speed: 30,
      })
    } catch {
      setStatus('error')
    }
    setSelection([])
  }

  const updateScenario = (next) => {
    setScenario(next)
    saveTrafficScenario(next)
  }

  const removeRestriction = (id) =>
    updateScenario({
      hour,
      restrictions: restrictions.filter((item) => item.id !== id),
    })

  const summary = state?.summary
  const baseline = state?.baseline
  const hasRestrictions = restrictions.length > 0

  const legendItems =
    view === 'impact' && hasRestrictions
      ? [
          ['worse', IMPACT_COLORS.worse],
          ['better', IMPACT_COLORS.better],
          ['unchanged', IMPACT_COLORS.unchanged],
          ['closed', CLOSED_COLOR],
        ]
      : [
          ...LEVEL_KEYS.map((key, index) => [key, LEVEL_COLORS[index]]),
          ['closed', CLOSED_COLOR],
        ]

  const statusMessage =
    status === 'error'
      ? { type: 'error', text: t('traffic.loadError') }
      : status === 'loading'
        ? { type: 'info', text: t('traffic.loading') }
        : null

  const guideSteps =
    tool === 'closure'
      ? [1, 2, 3].map((step) => t(`traffic.closureGuide${step}`))
      : tool === 'speed'
        ? [1, 2, 3].map((step) => t(`traffic.speedGuide${step}`))
        : tool === 'area'
          ? [1, 2, 3].map((step) => t(`traffic.areaGuide${step}`))
          : []
  const activeGuideStep = pending
    ? 3
    : tool === 'area' || selection.length > 0
      ? 2
      : 1

  return (
    <div className="app-shell">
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

        <section className="panel">
          <h2>{t('traffic.title')}</h2>

          <div className="layer-buttons">
            {[
              ['simulation', 'modeSimulation'],
              ['live', 'modeLive'],
            ].map(([key, label]) => (
              <button
                key={key}
                className={mode === key ? 'active' : ''}
                disabled={key === 'live' && !liveAvailable}
                onClick={() => setMode(key)}
              >
                {t(`traffic.${label}`)}
              </button>
            ))}
          </div>
          {liveStatus === 'unconfigured' && (
            <p>{t('traffic.liveUnavailable')}</p>
          )}
          {liveStatus === 'error' && <p>{t('traffic.liveStatusError')}</p>}
          {live && <p>{t('traffic.liveNote')}</p>}
          {(live || state) && (
            <DataProvenance
              source={live ? 'TomTom' : t('dataProvenance.trafficModel')}
              type={live ? 'liveTraffic' : 'modeledTraffic'}
              rows={
                live
                  ? [['observationTime', null]]
                  : [
                      [
                        'scenarioHour',
                        `${String(state.hour ?? hour).padStart(2, '0')}:00`,
                      ],
                    ]
              }
            />
          )}

          {live && (
            <div className="map-legend">
              {LEVEL_KEYS.map((key, index) => (
                <span key={key}>
                  <i style={{ background: LEVEL_COLORS[index] }} />
                  {t(`traffic.${key}`)}
                </span>
              ))}
            </div>
          )}

          {!live && (
            <>
              <label className="filter-label">
                {t('traffic.hour', { value: hour })}
              </label>
              <input
                type="range"
                min="0"
                max="23"
                step="1"
                value={hour}
                onChange={(e) =>
                  updateScenario({ hour: Number(e.target.value), restrictions })
                }
                className="simulation-slider"
              />

              <label className="filter-label">{t('traffic.view')}</label>
              <select
                className="filter-input traffic-view-select"
                value={view}
                onChange={(e) => setView(e.target.value)}
              >
                <option value="congestion">
                  {t('traffic.viewCongestion')}
                </option>
                <option value="impact" disabled={!hasRestrictions}>
                  {t('traffic.viewImpact')}
                </option>
              </select>

              <label className="filter-label">{t('traffic.legend')}</label>
              <div className="map-legend">
                {legendItems.map(([key, color]) => (
                  <span key={key}>
                    <i style={{ background: color }} />
                    {t(`traffic.${key}`)}
                  </span>
                ))}
              </div>
            </>
          )}
        </section>

        {!live && summary && (
          <section className="panel traffic-summary-panel">
            <h2>{t('traffic.summary')}</h2>

            <div className="stats-grid">
              <div className="stat-card">
                <span>{t('traffic.averageSpeed')}</span>
                <strong>
                  {t('traffic.kmh', { value: summary.averageSpeedKmh })}
                </strong>
                {baseline && (
                  <small>
                    {t('traffic.before')}:{' '}
                    {t('traffic.kmh', { value: baseline.averageSpeedKmh })}
                  </small>
                )}
              </div>

              <div className="stat-card">
                <span>{t('traffic.congestedShare')}</span>
                <strong>{summary.congestedShare}%</strong>
                {baseline && (
                  <small>
                    {t('traffic.before')}: {baseline.congestedShare}%
                  </small>
                )}
              </div>
            </div>

            <ul className="traffic-summary-details">
              <li>
                {t('traffic.congestedKm', { value: summary.congestedKm })}
              </li>
              <li>
                {t('traffic.estimatedTravelTime', {
                  value: summary.estimatedTravelTimeHours,
                })}
                {baseline &&
                  ` (${t('traffic.before')}: ${baseline.estimatedTravelTimeHours} h)`}
              </li>
              <li>
                {t('traffic.affectedSegments', {
                  value: state.affectedRoadSegments ?? 0,
                })}
              </li>
              <li>
                {t('traffic.restrictedLength', {
                  value: state.restrictedLengthM ?? 0,
                })}
              </li>
              <li>
                {t('traffic.newlyCongested', {
                  value: state.newlyCongestedSegments ?? 0,
                })}
              </li>
              {summary.closedSegments > 0 && (
                <li>
                  {t('traffic.closedRoads', {
                    value: summary.closedSegments,
                  })}
                </li>
              )}
            </ul>
            <AiReport
              endpoint="/api/assistant/report/traffic"
              payload={{ hour, restrictions }}
            />
          </section>
        )}

        {!live && (
          <section className="panel traffic-restrictions-panel">
            <h2>{t('traffic.restrictions')}</h2>
            <p className="traffic-restriction-intro">
              {t('traffic.restrictionHint')}
            </p>

            <div className="layer-buttons traffic-tool-buttons">
              {[
                ['none', 'toolNone'],
                ['closure', 'toolClosure'],
                ['speed', 'toolSpeed'],
                ['area', 'toolArea'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  className={tool === key ? 'active' : ''}
                  onClick={() => {
                    setTool(key)
                    setSelection([])
                    if (pending) setPending(null)
                  }}
                >
                  <span
                    className={`traffic-tool-icon traffic-tool-icon-${key}`}
                    aria-hidden="true"
                  >
                    {key === 'closure'
                      ? '⛔'
                      : key === 'speed'
                        ? '30'
                        : key === 'area'
                          ? '◌'
                          : '↖'}
                  </span>
                  {t(`traffic.${label}`)}
                </button>
              ))}
            </div>

            {guideSteps.length > 0 && (
              <div
                className={`traffic-tool-guide traffic-guide-${tool}`}
                aria-live="polite"
              >
                <div className="traffic-guide-heading">
                  <span className="traffic-guide-icon" aria-hidden="true">
                    {tool === 'closure' ? '⛔' : tool === 'speed' ? '30' : '◌'}
                  </span>
                  <div>
                    <strong>{t('traffic.howToUse')}</strong>
                    <p>{t(`traffic.${tool}GuideIntro`)}</p>
                  </div>
                </div>
                <ol className="traffic-guide-steps">
                  {guideSteps.map((step, index) => {
                    const stepNumber = index + 1
                    const stepState =
                      stepNumber === activeGuideStep
                        ? 'current'
                        : stepNumber < activeGuideStep
                          ? 'complete'
                          : 'upcoming'
                    return (
                      <li
                        className={`traffic-guide-step is-${stepState}`}
                        key={step}
                      >
                        <span>
                          {stepNumber < activeGuideStep ? '✓' : stepNumber}
                        </span>
                        <p>{step}</p>
                      </li>
                    )
                  })}
                </ol>
              </div>
            )}

            {tool === 'area' && (
              <>
                <label className="filter-label">
                  {t('traffic.radius', {
                    value:
                      pending?.type === 'area' ? pending.radius_m : radiusM,
                  })}
                </label>
                <input
                  type="range"
                  min="200"
                  max="3000"
                  step="100"
                  value={pending?.type === 'area' ? pending.radius_m : radiusM}
                  onChange={(e) => {
                    const nextRadius = Number(e.target.value)
                    setRadiusM(nextRadius)
                    if (pending?.type === 'area') {
                      setPending({ ...pending, radius_m: nextRadius })
                    }
                  }}
                  className="simulation-slider"
                />
              </>
            )}

            {pending && (
              <div className="traffic-pending-card">
                <div className="traffic-restriction-heading">
                  <span className="traffic-type-badge">
                    {pending.type === 'area'
                      ? t('traffic.toolArea')
                      : pending.type === 'closure'
                        ? t('traffic.toolClosure')
                        : t('traffic.toolSpeed')}
                  </span>
                  {pending.section && (
                    <strong>
                      {pending.section.name || t('traffic.unnamedStreet')}
                    </strong>
                  )}
                </div>
                {pending.section && (
                  <p className="traffic-config-detail">
                    {pending.section.lengthM} m ·{' '}
                    {t('traffic.originalSpeed', {
                      value:
                        pending.section.originalSpeedKmh ??
                        pending.section.assumedSpeedKmh,
                    })}
                  </p>
                )}
                {pending.section && (
                  <p className="traffic-travel-time-detail">
                    {t('traffic.travelTimes', {
                      before: Math.round(
                        (pending.section.lengthM /
                          pending.section.assumedSpeedKmh) *
                          3.6,
                      ),
                      after: Math.round(
                        (pending.section.lengthM /
                          Math.min(
                            pending.section.assumedSpeedKmh,
                            pending.max_speed ??
                              pending.section.assumedSpeedKmh,
                          )) *
                          3.6,
                      ),
                    })}
                  </p>
                )}
                {pending.type === 'speed' && (
                  <label className="traffic-control-label">
                    {t('traffic.maxSpeed', { value: pending.max_speed })}
                    <select
                      className="filter-input"
                      value={pending.max_speed}
                      onChange={(e) =>
                        setPending({
                          ...pending,
                          max_speed: Number(e.target.value),
                        })
                      }
                    >
                      {[10, 20, 30, 40, 50].map((value) => (
                        <option key={value} value={value}>
                          {value} km/h
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {pending.type !== 'area' && (
                  <label className="traffic-control-label">
                    {t('traffic.direction')}
                    <select
                      className="filter-input"
                      value={pending.direction}
                      onChange={(e) =>
                        setPending({ ...pending, direction: e.target.value })
                      }
                    >
                      <option value="both">
                        {t('traffic.bothDirections')}
                      </option>
                      <option value="ab">A → B</option>
                      <option value="ba">B → A</option>
                    </select>
                  </label>
                )}
                <div className="traffic-config-actions">
                  <button
                    className="sidebar-action sidebar-action-primary"
                    onClick={() => {
                      const { editing, ...restriction } = pending
                      updateScenario({
                        hour,
                        restrictions: editing
                          ? restrictions.map((item) =>
                              item.id === restriction.id ? restriction : item,
                            )
                          : [...restrictions, restriction],
                      })
                      setPending(null)
                      setTool('none')
                    }}
                  >
                    {t('traffic.confirm')}
                  </button>
                  <button
                    className="sidebar-action sidebar-action-secondary"
                    onClick={() => setPending(null)}
                  >
                    {t('traffic.cancel')}
                  </button>
                </div>
              </div>
            )}
            {selection.length > 0 && (
              <p className="traffic-selection-hint">
                <span>A</span>
                {t('traffic.selectPointB')}
              </p>
            )}
            {restrictions.map((item) => (
              <div
                className={`traffic-restriction-row traffic-row-${item.type}`}
                key={item.id}
              >
                <span className="traffic-restriction-copy">
                  <i className="traffic-restriction-dot" aria-hidden="true" />
                  {item.type === 'area'
                    ? t('traffic.closureItem', { radius: item.radius_m })
                    : `${item.section?.name || t('traffic.unnamedStreet')} · ${item.type === 'closure' ? t('traffic.toolClosure') : `${item.max_speed} km/h`} · ${item.section?.lengthM} m`}
                </span>
                <button
                  className="link-button traffic-row-action"
                  onClick={() => {
                    setPending({ ...item, editing: true })
                    setTool(item.type)
                  }}
                >
                  {t('traffic.edit')}
                </button>
                <button
                  className="link-button traffic-row-action"
                  onClick={() => removeRestriction(item.id)}
                >
                  {t('traffic.remove')}
                </button>
              </div>
            ))}

            {hasRestrictions && (
              <>
                <button
                  className="environment-primary-button traffic-environment-action"
                  onClick={() => {
                    saveTrafficScenario(scenario)
                    sessionStorage.setItem(ENVIRONMENT_FOCUS_KEY, '1')
                    setActiveModule('environment')
                  }}
                >
                  {t('traffic.analyzeEnvironment')}
                </button>
                <button
                  className="reset-button"
                  onClick={() => {
                    updateScenario({ hour, restrictions: [] })
                    setView('congestion')
                  }}
                >
                  {t('traffic.clear')}
                </button>
              </>
            )}
          </section>
        )}
        {!live && (
          <section className="panel">
            <h2>{t('traffic.hotspots')}</h2>

            {state?.hotspots.length === 0 && <p>{t('traffic.noHotspots')}</p>}

            {state?.hotspots.map((hotspot, index) => (
              <button
                key={`${hotspot.lat}-${hotspot.lon}`}
                className="hotspot-item"
                onClick={() => setFocus({ ...hotspot, key: Date.now() })}
              >
                <b>{index + 1}</b>
                <span>
                  {hotspot.streets.join(', ') || t('traffic.unnamedStreet')}
                </span>
                <small>
                  {t('traffic.hotspotScore', {
                    score: hotspot.congestionScore,
                  })}
                </small>
              </button>
            ))}
          </section>
        )}
      </ResizableSidebar>

      <main className="map-section">
        <div className="map-header">
          <div>
            <h2>{t('traffic.title')}</h2>
            <p>{t('traffic.subtitle')}</p>
            <p className="model-note">
              {live ? t('traffic.liveSource') : t('traffic.modelNote')}
            </p>
          </div>
          <LanguageSwitcher />
        </div>

        {statusMessage && (
          <div
            className={`status-banner status-${statusMessage.type}`}
            role="status"
          >
            {statusMessage.text}
          </div>
        )}

        <TrafficMap
          roads={roads}
          state={state}
          view={view}
          restrictions={restrictions}
          tool={live ? 'none' : tool}
          onMapClick={addRestriction}
          pending={pending}
          selection={selection}
          hotspots={state?.hotspots ?? []}
          focus={focus}
          live={live}
        />
      </main>
    </div>
  )
}

export default TrafficPage
