import { useLanguage } from '../languages/LanguageContext'
import { displayMinutes, facilityLabel } from '../utils/emergency'

const TYPES = ['hospital', 'fireStation']

export default function EmergencyDetails({
  facility,
  cell,
  metric,
  routes,
  facilityById,
  onClose,
}) {
  const { lang, t } = useLanguage()
  const label = (key) => t(`emergency.${key}`)
  const minutes = (seconds) =>
    t('emergency.minutes', { value: displayMinutes(seconds, lang) })
  const distance = (metres) =>
    t('emergency.kilometres', {
      value: (metres / 1000).toLocaleString(lang, { maximumFractionDigits: 2 }),
    })
  const outcome = (result) =>
    result?.status === 'available'
      ? `${facilityLabel(facilityById.get(result.facilityId), t)} · ${minutes(result.seconds)}`
      : label(result?.status ?? 'missing')

  if (!facility && !cell && !routes) return null
  return (
    <section className="panel emergency-details">
      <div className="emergency-details-heading">
        <h2>
          {facility
            ? facilityLabel(facility, t)
            : label(cell ? 'cellDetails' : 'routeResults')}
        </h2>
        {onClose && (
          <button type="button" className="back-button" onClick={onClose}>
            {label('close')}
          </button>
        )}
      </div>
      {facility && (
        <dl>
          <div>
            <dt>{label('facilityType')}</dt>
            <dd>{label(facility.type)}</dd>
          </div>
          {facility.address && (
            <div>
              <dt>{label('address')}</dt>
              <dd>{facility.address}</dd>
            </div>
          )}
          {facility.sector && (
            <div>
              <dt>{label('sector')}</dt>
              <dd>{facility.sector}</dd>
            </div>
          )}
          {facility.type === 'hospital' && (
            <div>
              <dt>{label('department')}</dt>
              <dd>
                {label(
                  facility.emergencyDepartment === true
                    ? 'departmentYes'
                    : facility.emergencyDepartment === false
                      ? 'departmentNo'
                      : 'departmentUnknown',
                )}
              </dd>
            </div>
          )}
          <div>
            <dt>{label('source')}</dt>
            <dd>{label('osm')}</dd>
          </div>
        </dl>
      )}
      {cell && (
        <>
          <p>
            <strong>{label(cell.properties.categories[metric])}</strong>
          </p>
          <dl>
            {TYPES.map((kind) => (
              <div key={kind}>
                <dt>{label(kind)}</dt>
                <dd>{outcome(cell.properties[kind])}</dd>
              </div>
            ))}
          </dl>
          <p>
            {label(
              cell.properties.categories[metric] === 'missing'
                ? 'whyMissing'
                : cell.properties.categories[metric] === 'inaccessible'
                  ? 'whyInaccessible'
                  : metric === 'combined'
                    ? 'whyCombined'
                    : 'whySingle',
            )}
          </p>
        </>
      )}
      {routes && (
        <>
          <p>{label('drivingEstimate')}</p>
          {routes.status === 'missing' ? (
            <p>{label('cannotSnap')}</p>
          ) : (
            <dl>
              {TYPES.map((kind) => {
                const route = routes[kind]
                return (
                  <div key={kind}>
                    <dt>{label(kind)}</dt>
                    <dd>
                      {outcome(route)}
                      {route?.status === 'available' && (
                        <small>
                          {distance(route.distanceM)} ·{' '}
                          {label(`${kind}Direction`)}
                        </small>
                      )}
                    </dd>
                  </div>
                )
              })}
            </dl>
          )}
        </>
      )}
    </section>
  )
}
