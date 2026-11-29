import { useEffect, useState } from 'react'
import { fetchJson } from '../api'
import { useLanguage } from '../languages/LanguageContext'
import {
  CLOSED_COLOR,
  IMPACT_COLORS,
  LEVEL_COLORS,
  LEVEL_KEYS,
} from '../utils/traffic'
import LanguageSwitcher from './LanguageSwitcher'
import TrafficMap from './TrafficMap'
import ResizableSidebar from './ResizableSidebar'

const MAX_RESTRICTIONS = 20

function TrafficPage({ setActiveModule }) {
  const { t } = useLanguage()
  const [roads, setRoads] = useState([])
  const [state, setState] = useState(null)
  const [status, setStatus] = useState('loading')
  const [hour, setHour] = useState(8)
  const [view, setView] = useState('congestion')
  const [tool, setTool] = useState('none')
  const [radiusM, setRadiusM] = useState(600)
  const [maxSpeed, setMaxSpeed] = useState(30)
  const [restrictions, setRestrictions] = useState([])
  const [focus, setFocus] = useState(null)
  const [mode, setMode] = useState('simulation')
  const [liveAvailable, setLiveAvailable] = useState(false)
  const live = mode === 'live'

  useEffect(() => {
    fetchJson('/api/traffic/live/status')
      .then((data) => setLiveAvailable(data.available))
      .catch(() => setLiveAvailable(false))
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
        body: JSON.stringify({
          hour,
          closures: restrictions
            .filter((item) => item.type === 'closure')
            .map(({ lat, lon, radiusM }) => ({ lat, lon, radiusM })),
          speedZones: restrictions
            .filter((item) => item.type === 'speed')
            .map(({ lat, lon, radiusM, maxSpeed }) => ({
              lat,
              lon,
              radiusM,
              maxSpeed,
            })),
        }),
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

  const addRestriction = ({ lat, lon }) => {
    if (restrictions.length >= MAX_RESTRICTIONS) return
    setRestrictions((current) => [
      ...current,
      { id: Date.now(), type: tool, lat, lon, radiusM, maxSpeed },
    ])
  }

  const removeRestriction = (id) =>
    setRestrictions((current) => current.filter((item) => item.id !== id))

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
          {!liveAvailable && <p>{t('traffic.liveUnavailable')}</p>}
          {live && <p>{t('traffic.liveNote')}</p>}

          {live && (
            <div className="traffic-legend">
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
                onChange={(e) => setHour(Number(e.target.value))}
                className="simulation-slider"
              />

              <label className="filter-label">{t('traffic.view')}</label>
              <select
                className="filter-input"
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
              <div className="traffic-legend">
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
          <section className="panel">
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

            <p>{t('traffic.congestedKm', { value: summary.congestedKm })}</p>
            {summary.closedSegments > 0 && (
              <p>
                {t('traffic.closedRoads', { value: summary.closedSegments })}
              </p>
            )}
          </section>
        )}

        {!live && (
          <section className="panel">
            <h2>{t('traffic.restrictions')}</h2>
            <p>{t('traffic.restrictionHint')}</p>

            <div className="layer-buttons">
              {[
                ['none', 'toolNone'],
                ['closure', 'toolClosure'],
                ['speed', 'toolSpeed'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  className={tool === key ? 'active' : ''}
                  onClick={() => setTool(key)}
                >
                  {t(`traffic.${label}`)}
                </button>
              ))}
            </div>

            <label className="filter-label">
              {t('traffic.radius', { value: radiusM })}
            </label>
            <input
              type="range"
              min="200"
              max="3000"
              step="100"
              value={radiusM}
              onChange={(e) => setRadiusM(Number(e.target.value))}
              className="simulation-slider"
            />

            {tool === 'speed' && (
              <>
                <label className="filter-label">
                  {t('traffic.maxSpeed', { value: maxSpeed })}
                </label>
                <input
                  type="range"
                  min="10"
                  max="50"
                  step="10"
                  value={maxSpeed}
                  onChange={(e) => setMaxSpeed(Number(e.target.value))}
                  className="simulation-slider"
                />
              </>
            )}

            {restrictions.map((item) => (
              <div className="risk-row" key={item.id}>
                <span>
                  {item.type === 'closure'
                    ? t('traffic.closureItem', { radius: item.radiusM })
                    : t('traffic.speedItem', {
                        speed: item.maxSpeed,
                        radius: item.radiusM,
                      })}
                </span>
                <button
                  className="link-button"
                  onClick={() => removeRestriction(item.id)}
                >
                  {t('traffic.remove')}
                </button>
              </div>
            ))}

            {hasRestrictions && (
              <button
                className="reset-button"
                onClick={() => {
                  setRestrictions([])
                  setView('congestion')
                }}
              >
                {t('traffic.clear')}
              </button>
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
          hotspots={state?.hotspots ?? []}
          focus={focus}
          live={live}
        />
      </main>
    </div>
  )
}

export default TrafficPage
