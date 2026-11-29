import { useLanguage } from '../languages/LanguageContext'

function formatValue(value, format, lang) {
  if (!format) return value
  const isLocalForecast = format === 'forecast'
  const isDateOnly = format === 'date'
  const timestamp = new Date(isLocalForecast ? `${value}Z` : value)
  if (Number.isNaN(timestamp.valueOf())) return value
  return timestamp.toLocaleString(lang, {
    dateStyle: 'medium',
    ...(isDateOnly ? {} : { timeStyle: 'short' }),
    timeZone: isLocalForecast ? 'UTC' : 'Europe/Bucharest',
  })
}

export default function DataProvenance({ source, type, rows = [] }) {
  const { lang, t } = useLanguage()
  return (
    <details className="data-provenance">
      <summary>{t('dataProvenance.title')}</summary>
      <dl>
        {[
          ['source', source],
          ['type', t(`dataProvenance.${type}`)],
          ...rows,
        ].map(([key, value, format]) => (
          <div key={key}>
            <dt>{t(`dataProvenance.${key}`)}</dt>
            <dd>
              {value
                ? formatValue(value, format, lang)
                : t('dataProvenance.unspecified')}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  )
}
