import { useLanguage } from '../languages/LanguageContext'
import { PRIORITY_ZONE_LIMITS } from '../utils/priorityZones'
import PriorityZoneList from './PriorityZoneList'

function PriorityZoneDetails({ zone, t, format }) {
  const { stats } = zone
  const rows = [
    ['buildings', zone.buildingCount],
    ['score', zone.score],
    ['averageYear', stats.averageYearBuilt],
    ['medianYear', stats.medianYearBuilt],
    ['before1940', stats.builtBefore1940],
    ...(Object.hasOwn(stats, 'apartmentCount')
      ? [['apartments', stats.apartmentCount]]
      : []),
  ]
  return (
    <div className="priority-zone-details">
      <h3>{t('priorityZones.zone', { rank: zone.rank })}</h3>
      <dl>
        {rows.map(([key, value]) => (
          <div className="risk-row" key={key}>
            <dt>{t(`priorityZones.${key}`)}</dt>
            <dd>
              {value == null
                ? t('map.notAvailable')
                : format(value, !key.endsWith('Year'))}
            </dd>
          </div>
        ))}
      </dl>
      <h4>{t('priorityZones.riskClasses')}</h4>
      <dl>
        {Object.entries(stats.riskCounts).map(([risk, count]) => (
          <div className="risk-row" key={risk}>
            <dt>{t(`priorityZones.risk.${risk}`)}</dt>
            <dd>{format(count)}</dd>
          </div>
        ))}
      </dl>
      {stats.topSectors.length > 0 && (
        <>
          <h4>{t('priorityZones.topSectors')}</h4>
          <dl>
            {stats.topSectors.map(({ sector, count }) => (
              <div className="risk-row" key={sector}>
                <dt>{sector}</dt>
                <dd>{format(count)}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </div>
  )
}

export default function PriorityZonesPanel({ state, onSelect }) {
  const { lang, t } = useLanguage()
  const format = (value, useGrouping = true) =>
    value.toLocaleString(lang, { maximumFractionDigits: 2, useGrouping })
  const {
    visible,
    setVisible,
    params,
    setParam,
    data,
    error,
    selectedZone,
    retry,
  } = state

  return (
    <section className="panel priority-zones-panel">
      <h2>{t('priorityZones.title')}</h2>
      <label className="environment-toggle">
        <input
          type="checkbox"
          checked={visible}
          onChange={(event) => setVisible(event.target.checked)}
        />
        {t('priorityZones.show')}
      </label>
      {visible && (
        <>
          <p className="environment-small-note">{t('priorityZones.method')}</p>
          {Object.entries(PRIORITY_ZONE_LIMITS).map(
            ([key, { min, max, step }]) => (
              <label className="filter-label" key={key}>
                {t(`priorityZones.${key}`, { value: format(params[key]) })}
                <input
                  className="simulation-slider"
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={params[key]}
                  onChange={(event) => setParam(key, event.target.value)}
                />
              </label>
            ),
          )}
          {error ? (
            <div role="alert">
              <p>{t('priorityZones.error')}</p>
              <button
                type="button"
                className="sidebar-action sidebar-action-secondary"
                onClick={retry}
              >
                {t('priorityZones.retry')}
              </button>
            </div>
          ) : !data ? (
            <p role="status">{t('priorityZones.loading')}</p>
          ) : (
            <>
              <p>
                {t('priorityZones.ungrouped', {
                  count: format(data.noiseCount),
                })}
              </p>
              {data.zones.length ? (
                <>
                  <PriorityZoneList
                    zones={data.zones}
                    selectedId={selectedZone?.id}
                    select={onSelect}
                    t={t}
                    format={format}
                  />
                  {selectedZone && (
                    <PriorityZoneDetails
                      zone={selectedZone}
                      t={t}
                      format={format}
                    />
                  )}
                </>
              ) : (
                <p role="status">{t('priorityZones.empty')}</p>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}
