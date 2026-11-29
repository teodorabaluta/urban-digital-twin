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
}) {
  const getPercent = (value) => value ?? 0

  return (
    <aside className="sidebar">
      <div>
        <h1>Urban Digital Twin</h1>
        <p className="subtitle">Bucharest</p>

        <button
          className="back-button"
          onClick={() => setActiveModule('dashboard')}
        >
          ← Back to menu
        </button>
      </div>

      <section className="panel">
        <h2>Risk Analysis</h2>

        <label className="filter-label">Search address</label>
        <input
          className="filter-input"
          type="text"
          placeholder="Ex: Academiei"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />

        <label className="filter-label">Sector</label>
        <select
          className="filter-input"
          value={selectedSector}
          onChange={(e) => setSelectedSector(e.target.value)}
        >
          <option value="all">All sectors</option>
          <option value="Sector 1">Sector 1</option>
          <option value="Sector 2">Sector 2</option>
          <option value="Sector 3">Sector 3</option>
          <option value="Sector 4">Sector 4</option>
          <option value="Sector 5">Sector 5</option>
          <option value="Sector 6">Sector 6</option>
        </select>
      </section>

      <section className="panel">
        <h2>Earthquake simulation</h2>

        <label className="filter-label">Magnitude: {earthquakeMagnitude}</label>

        <input
          type="range"
          min="1"
          max="12"
          step="0.1"
          value={earthquakeMagnitude}
          onChange={(e) => setEarthquakeMagnitude(Number(e.target.value))}
          className="simulation-slider"
        />
        <label className="filter-label">Epicenter</label>

        <select
          className="filter-input"
          value={epicenter}
          onChange={(e) => setEpicenter(e.target.value)}
        >
          {epicenters.map((item) => (
            <option key={item.key} value={item.key}>
              {item.name}
            </option>
          ))}
        </select>
        <button
          className="simulation-button"
          onClick={runEarthquakeSimulation}
          disabled={isSimulating}
        >
          {isSimulating ? 'Running...' : 'Run simulation'}
        </button>

        {simulationResult && (
          <button
            className="reset-button"
            onClick={() => setSimulationResult(null)}
          >
            Reset simulation
          </button>
        )}
      </section>

      {simulationResult && (
        <section className="panel">
          <h2>Simulation result</h2>

          <div className="stat-card">
            <span>Impact score</span>
            <strong>{simulationResult.summary.impactScore}/100</strong>
          </div>

          <div className="risk-row">
            <span>Critical</span>
            <strong>{simulationResult.summary.critical}</strong>
          </div>

          <div className="risk-row">
            <span>High impact</span>
            <strong>{simulationResult.summary.high}</strong>
          </div>

          <div className="risk-row">
            <span>Moderate impact</span>
            <strong>{simulationResult.summary.moderate}</strong>
          </div>

          <div className="risk-row">
            <span>Low impact</span>
            <strong>{simulationResult.summary.low}</strong>
          </div>
        </section>
      )}

      {simulationResult?.assessment && (
        <div className="ai-assessment">
          <h3>AI assessment</h3>

          <div className="risk-row">
            <span>Risk level</span>
            <strong>{simulationResult.assessment.riskLevel}</strong>
          </div>

          <p>{simulationResult.assessment.text}</p>

          <h4>Affected sectors</h4>

          {simulationResult.assessment.mostAffectedSectors.map(
            ([sector, count]) => (
              <div className="risk-row" key={sector}>
                <span>{sector}</span>
                <strong>{count}</strong>
              </div>
            ),
          )}

          <h4>Recommendations</h4>

          <ul>
            {simulationResult.assessment.recommendations.map((rec) => (
              <li key={rec}>{rec}</li>
            ))}
          </ul>
        </div>
      )}

      <section className="panel">
        <h2>Indicators</h2>

        <div className="stats-grid">
          <div className="stat-card">
            <span>Buildings shown</span>
            <strong>{filteredBuildings.length}</strong>
          </div>

          <div className="stat-card">
            <span>Total loaded</span>
            <strong>{riskBuildings.length}</strong>
          </div>

          <div className="stat-card">
            <span>Sector</span>
            <strong>{selectedSector === 'all' ? 'All' : selectedSector}</strong>
          </div>

          <div className="stat-card">
            <span>Active module</span>
            <strong>Risk</strong>
          </div>
        </div>
      </section>

      <section className="panel">
        <h2>Risk distribution</h2>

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
        <h2>Description</h2>
        <p>
          Analysis module for identifying and exploring seismically vulnerable
          buildings across the city.
        </p>
      </section>
    </aside>
  )
}

export default RiskSidebar
