import { useLanguage } from '../languages/LanguageContext'
import ResizableSidebar from './ResizableSidebar'
import DataProvenance from './DataProvenance'
import AiReport from './AiReport'
import PriorityZonesPanel from './PriorityZonesPanel'

const SECTORS = [1, 2, 3, 4, 5, 6]

function RiskSidebar({
  setActiveModule,
  riskBuildings,
  filteredBuildings,
  selectedSector,
  setSelectedSector,
  searchTerm,
  setSearchTerm,

  earthquakeMagnitude,
  setEarthquakeMagnitude,

  runEarthquakeSimulation,
  isSimulating,

  simulationResult,
  setSimulationResult,

  epicenter,
  setEpicenter,
  epicenters,
  riskDistribution,
  priorityZones,
  selectPriorityZone,
}) {
  const { t } = useLanguage()
  const getPercent = (value) => value ?? 0

  return (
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
        <h2>{t('dashboard.risk.title')}</h2>

        <label className="filter-label">{t('sidebar.searchAddress')}</label>
        <input
          className="filter-input"
          type="text"
          placeholder={t('sidebar.searchPlaceholder')}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />

        <label className="filter-label">{t('sidebar.sector')}</label>
        <select
          className="filter-input"
          value={selectedSector}
          onChange={(e) => setSelectedSector(e.target.value)}
        >
          <option value="all">{t('sidebar.allSectors')}</option>
          {SECTORS.map((n) => (
            <option key={n} value={`Sector ${n}`}>
              {t('sidebar.sector')} {n}
            </option>
          ))}
        </select>
      </section>

      <PriorityZonesPanel state={priorityZones} onSelect={selectPriorityZone} />

      <section className="panel">
        <h2>{t('sidebar.simulationTitle')}</h2>

        <label className="filter-label">
          {t('sidebar.magnitude', { value: earthquakeMagnitude })}
        </label>

        <input
          type="range"
          min="1"
          max="12"
          step="0.1"
          value={earthquakeMagnitude}
          onChange={(e) => setEarthquakeMagnitude(Number(e.target.value))}
          className="simulation-slider"
        />
        <label className="filter-label">{t('sidebar.epicenter')}</label>

        <select
          className="filter-input"
          value={epicenter}
          onChange={(e) => setEpicenter(e.target.value)}
        >
          {epicenters.map((item) => (
            <option key={item.key} value={item.key}>
              {t(`epicenters.${item.key}`) === `epicenters.${item.key}`
                ? item.name
                : t(`epicenters.${item.key}`)}
            </option>
          ))}
        </select>
        <div className="risk-simulation-actions">
          <button
            type="button"
            className="sidebar-action sidebar-action-primary"
            onClick={runEarthquakeSimulation}
            disabled={isSimulating}
          >
            {isSimulating ? t('sidebar.running') : t('sidebar.run')}
          </button>
          {simulationResult && (
            <button
              type="button"
              className="sidebar-action sidebar-action-secondary"
              onClick={() => setSimulationResult(null)}
            >
              {t('sidebar.reset')}
            </button>
          )}
        </div>
      </section>

      {simulationResult && (
        <section className="panel">
          <h2>{t('sidebar.resultTitle')}</h2>

          <div className="stat-card">
            <span>{t('sidebar.impactScore')}</span>
            <strong>{simulationResult.summary.impactScore}/100</strong>
          </div>

          <div className="risk-row">
            <span>{t('sidebar.critical')}</span>
            <strong>{simulationResult.summary.critical}</strong>
          </div>

          <div className="risk-row">
            <span>{t('sidebar.high')}</span>
            <strong>{simulationResult.summary.high}</strong>
          </div>

          <div className="risk-row">
            <span>{t('sidebar.moderate')}</span>
            <strong>{simulationResult.summary.moderate}</strong>
          </div>

          <div className="risk-row">
            <span>{t('sidebar.low')}</span>
            <strong>{simulationResult.summary.low}</strong>
          </div>
          <DataProvenance
            source={t('dataProvenance.seismicModel')}
            type="hypotheticalSimulation"
            rows={[
              ['calculatedAt', simulationResult.calculatedAt, 'timestamp'],
            ]}
          />
        </section>
      )}

      {/*
        NOT USED ANYMORE: heuristic "AI assessment" block. It is hidden because the
        AI-written report below (AiReport, Gemini) replaces it; that report falls back
        to this same heuristic text (assessment from ai/seismic/impact.py) when the
        model is unavailable or fails the number guard. Kept for reference only.

      {simulationResult?.assessment && (
        <div className="ai-assessment">
          <h3>{t('sidebar.aiAssessment')}</h3>

          <div className="risk-row">
            <span>{t('sidebar.riskLevel')}</span>
            <strong>
              {t(`level.${simulationResult.assessment.riskLevel}`)}
            </strong>
          </div>

          <p>{simulationResult.assessment.text}</p>

          <h4>{t('sidebar.affectedSectors')}</h4>

          {simulationResult.assessment.mostAffectedSectors.map(
            ([sector, count]) => (
              <div className="risk-row" key={sector}>
                <span>{sector}</span>
                <strong>{count}</strong>
              </div>
            ),
          )}

          <h4>{t('sidebar.recommendations')}</h4>

          <ul>
            {simulationResult.assessment.recommendations.map((rec) => (
              <li key={rec}>{rec}</li>
            ))}
          </ul>
        </div>
      )}
      */}

      {simulationResult?.assessment && (
        <AiReport
          endpoint="/api/assistant/report/earthquake"
          payload={{
            magnitude: simulationResult.summary.magnitude,
            epicenter: simulationResult.summary.epicenterKey,
          }}
        />
      )}

      <section className="panel">
        <h2>{t('sidebar.indicators')}</h2>

        <div className="stats-grid">
          <div className="stat-card">
            <span>{t('sidebar.buildingsShown')}</span>
            <strong>{filteredBuildings.length}</strong>
          </div>

          <div className="stat-card">
            <span>{t('sidebar.totalLoaded')}</span>
            <strong>{riskBuildings.length}</strong>
          </div>

          <div className="stat-card">
            <span>{t('sidebar.sector')}</span>
            <strong>
              {selectedSector === 'all' ? t('sidebar.all') : selectedSector}
            </strong>
          </div>

          <div className="stat-card">
            <span>{t('sidebar.activeModule')}</span>
            <strong>{t('sidebar.moduleRisk')}</strong>
          </div>
        </div>
      </section>

      <section className="panel">
        <h2>{t('sidebar.riskDistribution')}</h2>

        <div className="risk-row">
          <span>RsI</span>
          <strong>{getPercent(riskDistribution.rsi)}%</strong>
        </div>
        <div className="risk-bar">
          <div style={{ width: `${getPercent(riskDistribution.rsi)}%` }} />
        </div>

        <div className="risk-row">
          <span>RsII</span>
          <strong>{getPercent(riskDistribution.rsii)}%</strong>
        </div>
        <div className="risk-bar orange">
          <div style={{ width: `${getPercent(riskDistribution.rsii)}%` }} />
        </div>

        <div className="risk-row">
          <span>RsIII</span>
          <strong>{getPercent(riskDistribution.rsiii)}%</strong>
        </div>
        <div className="risk-bar yellow">
          <div style={{ width: `${getPercent(riskDistribution.rsiii)}%` }} />
        </div>
      </section>

      <section className="panel">
        <h2>{t('sidebar.description')}</h2>
        <p>{t('sidebar.descriptionText')}</p>
      </section>
    </ResizableSidebar>
  )
}

export default RiskSidebar
