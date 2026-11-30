import { useEffect, useMemo, useState } from 'react'
import { fetchJson } from '../api'
import { useLanguage } from '../languages/LanguageContext'
import AiReport from './AiReport'
import {
  EMERGENCY_COLORS,
  facilityLabel,
  groupCorridorSegments,
} from '../utils/emergency'
import EmergencyMap from './EmergencyMap'
import EmergencyDetails from './EmergencyDetails'
import LanguageSwitcher from './LanguageSwitcher'
import ResizableSidebar from './ResizableSidebar'

const MODES = ['facilities', 'routes', 'vulnerability']
const METRICS = ['combined', 'hospital', 'fireStation']
const TYPES = ['hospital', 'fireStation']
const REQUEST_TIMEOUT = 95_000

function useEmergencyData(path, reload, body = null) {
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT)
    let active = true
    fetchJson(path, {
      signal: controller.signal,
      ...(body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      }),
    })
      .then((data) => {
        if (active) setResult({ path, reload, body, data })
      })
      .catch(() => {
        if (active) setResult({ path, reload, body, error: true })
      })
      .finally(() => clearTimeout(timer))
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [path, reload, body])
  if (
    !path ||
    result?.path !== path ||
    result.reload !== reload ||
    result.body !== body
  )
    return {}
  return result
}

function Choices({ choices, value, onChange, title, text }) {
  return (
    <div className="layer-buttons" role="group" aria-label={title}>
      {choices.map((choice) => (
        <button
          key={choice}
          type="button"
          aria-pressed={choice === value}
          className={choice === value ? 'active' : ''}
          onClick={() => onChange(choice)}
        >
          {text(choice)}
        </button>
      ))}
    </div>
  )
}

function VulnerabilityLegend({ data, metric }) {
  const { lang, t } = useLanguage()
  const counts = data.counts[metric]
  const total = data.grid.features.length
  const [first, second, third] = data.thresholds
  const thresholds = {
    good: `0–${first}`,
    moderate: `>${first}–${second}`,
    high: `>${second}–${third}`,
    veryHigh: `>${third}`,
  }
  return (
    <dl className="emergency-legend">
      {Object.entries(EMERGENCY_COLORS).map(([key, color]) => (
        <div key={key}>
          <dt>
            <i style={{ background: color }} />
            {t(`emergency.${key}`)}
            {thresholds[key] &&
              ` (${t('emergency.minutes', { value: thresholds[key] })})`}
          </dt>
          <dd>
            {t('emergency.cellCount', {
              count: counts[key] ?? 0,
              percent: (total ? (counts[key] ?? 0) / total : 0).toLocaleString(
                lang,
                {
                  style: 'percent',
                  maximumFractionDigits: 1,
                },
              ),
            })}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export default function EmergencyPage({ setActiveModule }) {
  const { t } = useLanguage()
  const label = (key) => t(`emergency.${key}`)
  const [mode, setMode] = useState('facilities')
  const [metric, setMetric] = useState('combined')
  const [visible, setVisible] = useState({ hospital: true, fireStation: true })
  const [destination, setDestination] = useState(null)
  const [facilityIds, setFacilityIds] = useState({
    hospital: '',
    fireStation: '',
  })
  const [selectedFacility, setSelectedFacility] = useState(null)
  const [selectedCell, setSelectedCell] = useState(null)
  const [showCorridors, setShowCorridors] = useState(false)
  const [selectedCorridor, setSelectedCorridor] = useState(null)
  const [reload, setReload] = useState(0)
  const facilitiesRequest = useEmergencyData(
    '/api/emergency/facilities',
    reload,
  )
  const vulnerabilityRequest = useEmergencyData(
    '/api/emergency/vulnerability',
    reload,
  )
  const routeRequest = useEmergencyData(
    destination ? '/api/emergency/routes' : null,
    reload,
    destination
      ? JSON.stringify({
          destination,
          hospitalId: facilityIds.hospital || null,
          fireStationId: facilityIds.fireStation || null,
        })
      : null,
  )
  const facilities = facilitiesRequest.data?.facilities ?? []
  const data = vulnerabilityRequest.data
  const grid = useMemo(
    () =>
      data && {
        ...data.grid,
        features: data.grid.features.map((feature) => ({
          ...feature,
          properties: { ...feature.properties.categories },
        })),
      },
    [data],
  )
  const facilityById = new Map(
    facilities.map((facility) => [facility.id, facility]),
  )
  const activeRequest =
    mode === 'vulnerability'
      ? vulnerabilityRequest
      : mode === 'routes' && destination
        ? routeRequest
        : facilitiesRequest
  const facility =
    mode !== 'vulnerability' ? facilityById.get(selectedFacility) : null
  const cell =
    mode === 'vulnerability'
      ? data?.grid.features.find(({ id }) => id === selectedCell)
      : null
  const routes = mode === 'routes' ? routeRequest.data : null
  const corridors =
    mode === 'vulnerability' && showCorridors ? data?.corridors?.[metric] : null
  const corridorGroups = useMemo(
    () => groupCorridorSegments(corridors?.features ?? []),
    [corridors],
  )
  const corridor = corridorGroups.find(({ id }) => id === selectedCorridor)
  const selectCorridor = (id) => {
    setSelectedCorridor(id)
    setSelectedCell(null)
  }

  return (
    <div className="app-shell">
      <ResizableSidebar>
        <div>
          <h1>{t('appName')}</h1>
          <p className="subtitle">{t('city')}</p>
          <button
            type="button"
            className="back-button"
            onClick={() => setActiveModule('dashboard')}
          >
            {t('sidebar.back')}
          </button>
        </div>
        <section className="panel emergency-panel">
          <h2>{label('title')}</h2>
          <div className="stats-grid">
            {[
              ['hospitals', facilitiesRequest.data?.counts.hospitals],
              ['fireStations', facilitiesRequest.data?.counts.fireStations],
              [
                'highCells',
                data &&
                  (data.counts.combined.high ?? 0) +
                    (data.counts.combined.veryHigh ?? 0),
              ],
            ].map(([key, value]) => (
              <div className="stat-card" key={key}>
                <span>{label(key)}</span>
                <strong>{value ?? '—'}</strong>
              </div>
            ))}
          </div>
          <Choices
            choices={MODES}
            value={mode}
            title={label('mode')}
            text={label}
            onChange={(value) => {
              setMode(value)
              setSelectedCell(null)
              setSelectedFacility(null)
            }}
          />
        </section>
        <section className="panel emergency-panel">
          {mode === 'facilities' &&
            TYPES.map((kind) => (
              <label key={kind} className="environment-toggle">
                <input
                  type="checkbox"
                  checked={visible[kind]}
                  onChange={(event) => {
                    setVisible({ ...visible, [kind]: event.target.checked })
                    if (!event.target.checked && facility?.type === kind)
                      setSelectedFacility(null)
                  }}
                />
                {label(kind === 'hospital' ? 'hospitals' : 'fireStations')}
              </label>
            ))}
          {mode === 'routes' && (
            <>
              <p>{label('routeInstruction')}</p>
              {TYPES.map((kind) => (
                <label className="emergency-select" key={kind}>
                  <span className="filter-label">{label(kind)}</span>
                  <select
                    className="filter-input"
                    value={facilityIds[kind]}
                    onChange={(event) =>
                      setFacilityIds({
                        ...facilityIds,
                        [kind]: event.target.value,
                      })
                    }
                  >
                    <option value="">{label('automatic')}</option>
                    {facilities
                      .filter(
                        (item) =>
                          item.type === kind &&
                          (kind !== 'hospital' || item.emergencyDepartment),
                      )
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {facilityLabel(item, t)}
                        </option>
                      ))}
                  </select>
                </label>
              ))}
              {destination && (
                <button
                  type="button"
                  className="sidebar-action sidebar-action-secondary"
                  onClick={() => {
                    setDestination(null)
                    setSelectedFacility(null)
                  }}
                >
                  {label('clearDestination')}
                </button>
              )}
            </>
          )}
          {mode === 'vulnerability' && (
            <Choices
              choices={METRICS}
              value={metric}
              onChange={(value) => {
                setMetric(value)
                setSelectedCorridor(null)
              }}
              title={label('metric')}
              text={(key) =>
                label(
                  key === 'combined'
                    ? key
                    : key === 'hospital'
                      ? 'hospitals'
                      : 'fireStations',
                )
              }
            />
          )}
          <h2>{t('traffic.legend')}</h2>
          {mode === 'vulnerability' ? (
            data && (
              <>
                <VulnerabilityLegend data={data} metric={metric} />
                <p>{t('emergency.gridMethod', { size: data.cellSizeM })}</p>
                <label className="environment-toggle">
                  <input
                    type="checkbox"
                    checked={showCorridors}
                    onChange={(event) => {
                      setShowCorridors(event.target.checked)
                      setSelectedCorridor(null)
                    }}
                  />
                  {label('corridors')}
                </label>
                {showCorridors && (
                  <>
                    <p>{label('corridorMethod')}</p>
                    {corridorGroups.length ? (
                      <label className="emergency-select">
                        <span className="filter-label">
                          {label('corridorRoad')}
                        </span>
                        <select
                          className="filter-input"
                          value={selectedCorridor ?? ''}
                          onChange={(event) =>
                            selectCorridor(event.target.value || null)
                          }
                        >
                          <option value="">{label('selectCorridor')}</option>
                          {corridorGroups.map(({ id, name }) => (
                            <option key={id} value={id}>
                              {name || t('traffic.unnamedStreet')}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <p>{label('noCorridors')}</p>
                    )}
                  </>
                )}
              </>
            )
          ) : (
            <div className="map-legend">
              <span>
                <i style={{ background: '#2563eb' }} />
                {label(mode === 'routes' ? 'hospitalRoute' : 'hospitals')}
              </span>
              {mode === 'facilities' && (
                <span>
                  <i className="emergency-legend-confirmed" />
                  {label('department')}
                </span>
              )}
              <span>
                <i style={{ background: '#dc2626' }} />
                {label(mode === 'routes' ? 'fireStationRoute' : 'fireStations')}
              </span>
              {mode === 'routes' && (
                <span>
                  <i style={{ background: '#334155' }} />
                  {label('destination')}
                </span>
              )}
            </div>
          )}
          {mode !== 'facilities' && (
            <p>
              {t('emergency.trafficModel', {
                hour: String(routes?.hour ?? data?.hour ?? '—').padStart(
                  2,
                  '0',
                ),
              })}
            </p>
          )}
          {mode === 'vulnerability' && data && (
            <AiReport
              endpoint="/api/assistant/report/emergency"
              payload={{ mode, metric }}
            />
          )}
          {routes && destination && (
            <AiReport
              endpoint="/api/assistant/report/emergency"
              payload={{
                mode,
                destination,
                hospitalId: facilityIds.hospital || null,
                fireStationId: facilityIds.fireStation || null,
              }}
            />
          )}
          {(activeRequest.data?.stale || facilitiesRequest.data?.stale) && (
            <p role="status">{label('cached')}</p>
          )}
          {!activeRequest.data &&
            (activeRequest.error ? (
              <div role="alert">
                <p>{label('loadError')}</p>
                <button
                  type="button"
                  className="sidebar-action sidebar-action-secondary"
                  onClick={() => setReload((value) => value + 1)}
                >
                  {label('retry')}
                </button>
              </div>
            ) : (
              <p role="status">{label('loading')}</p>
            ))}
        </section>
        {corridor && (
          <section className="panel emergency-details">
            <h2>{corridor.name || t('traffic.unnamedStreet')}</h2>
            <p>
              {t('emergency.corridorCells', {
                count: corridor.features[0].properties.cells,
                total: corridor.features[0].properties.routedCells,
              })}
            </p>
            {corridor.name && <p>{label('corridorRoadContext')}</p>}
          </section>
        )}
        <EmergencyDetails
          facility={facility}
          cell={cell}
          metric={metric}
          routes={routes}
          facilityById={facilityById}
          onClose={
            facility || cell
              ? () => {
                  setSelectedFacility(null)
                  setSelectedCell(null)
                }
              : null
          }
        />
      </ResizableSidebar>
      <main className="map-section">
        <header className="map-header">
          <div>
            <h2>{label('title')}</h2>
            <p>{label('description')}</p>
          </div>
          <LanguageSwitcher />
        </header>
        <EmergencyMap
          mode={mode}
          metric={metric}
          grid={grid}
          corridors={corridors}
          selectedCorridor={corridor}
          onCorridor={(edge) => {
            const road = corridorGroups.find(({ features }) =>
              features.some(({ id }) => id === edge),
            )
            if (road) selectCorridor(road.id)
          }}
          facilities={
            mode === 'facilities'
              ? facilities.filter((item) => visible[item.type])
              : facilities
          }
          routes={routes}
          destination={destination}
          onFacility={setSelectedFacility}
          onCell={setSelectedCell}
          onDestination={(point) => {
            setDestination(point)
            setSelectedFacility(null)
          }}
        />
      </main>
    </div>
  )
}
