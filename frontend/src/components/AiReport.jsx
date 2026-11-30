import { useEffect, useState } from 'react'
import { fetchJson } from '../api'
import { useLanguage } from '../languages/LanguageContext'

let statusRequest = null

// One shared request: the status does not change while the page is open
function loadStatus() {
  statusRequest ??= fetchJson('/api/assistant/status')
    .then((data) => Boolean(data?.available))
    .catch(() => false)
  return statusRequest
}

function reportToText(report) {
  return [
    report.headline,
    report.summary,
    ...report.findings.map((item) => `- ${item}`),
    ...report.recommendations.map((item) => `- ${item}`),
    ...report.caveats,
  ].join('\n')
}

// endpoint: /api/assistant/report/<module>; payload: the same inputs as the module simulation
function AiReport({ endpoint, payload }) {
  const { lang, t } = useLanguage()
  const [available, setAvailable] = useState(null)
  const [state, setState] = useState({
    status: 'idle',
    report: null,
    key: null,
  })
  const [copied, setCopied] = useState(false)
  const [open, setOpen] = useState(true)
  const scenarioKey = JSON.stringify([payload, lang])

  useEffect(() => {
    let active = true
    loadStatus().then((value) => active && setAvailable(value))
    return () => {
      active = false
    }
  }, [])

  if (available === null) return null
  if (!available) {
    return <p className="ai-report-unavailable">{t('aiReport.unavailable')}</p>
  }

  const generate = async () => {
    setState((current) => ({ ...current, status: 'loading' }))
    try {
      const report = await fetchJson(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, lang }),
      })
      setState({ status: 'ready', report, key: scenarioKey })
    } catch (error) {
      console.error('Failed to generate report:', error)
      setState((current) => ({ ...current, status: 'error' }))
    }
  }

  const copy = async () => {
    await navigator.clipboard.writeText(reportToText(state.report))
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  const download = () => {
    const url = URL.createObjectURL(
      new Blob([reportToText(state.report)], { type: 'text/plain' }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = `${endpoint.split('/').pop()}-report-${state.report.lang}.txt`
    link.click()
    URL.revokeObjectURL(url)
  }

  const { report } = state
  const loading = state.status === 'loading'

  return (
    <div className="ai-report">
      <button className="link-button" onClick={generate} disabled={loading}>
        {loading
          ? t('aiReport.generating')
          : report
            ? t('aiReport.regenerate')
            : t('aiReport.generate')}
      </button>
      {state.status === 'error' && <p>{t('aiReport.error')}</p>}
      {report && (
        <button
          className="link-button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
        >
          {open ? t('aiReport.hide') : t('aiReport.show')}
        </button>
      )}
      {report && open && (
        <div className="ai-report-card">
          <span
            className={`ai-report-badge ${report.source === 'template' ? 'template' : ''}`}
          >
            {report.source === 'template'
              ? t('aiReport.badgeTemplate')
              : t('aiReport.badgeAi')}
          </span>
          {state.key !== scenarioKey && (
            <p className="ai-report-outdated">{t('aiReport.outdated')}</p>
          )}
          <h4>{report.headline}</h4>
          <p>{report.summary}</p>
          {report.findings.length > 0 && (
            <>
              <h5>{t('aiReport.findings')}</h5>
              <ul>
                {report.findings.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </>
          )}
          {report.recommendations.length > 0 && (
            <>
              <h5>{t('aiReport.recommendations')}</h5>
              <ul>
                {report.recommendations.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </>
          )}
          <h5>{t('aiReport.caveats')}</h5>
          <ul>
            {report.caveats.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <button className="link-button" onClick={copy}>
            {copied ? t('aiReport.copied') : t('aiReport.copy')}
          </button>{' '}
          <button className="link-button" onClick={download}>
            {t('aiReport.download')}
          </button>
        </div>
      )}
    </div>
  )
}

export default AiReport
