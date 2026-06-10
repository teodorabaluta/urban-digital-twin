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
})  {
  const riskStats = {
    rsi: filteredBuildings.filter((b) => b.risk_class?.includes('RsI')).length,
    rsii: filteredBuildings.filter((b) => b.risk_class?.includes('RsII')).length,
    rsiii: filteredBuildings.filter((b) => b.risk_class?.includes('RsIII')).length,
  }

  const getPercent = (value) => {
    if (filteredBuildings.length === 0) return 0
    return Math.round((value / filteredBuildings.length) * 100)
  }

  return (
    <aside className="sidebar">
      <div>
        <h1>Urban Digital Twin</h1>
        <p className="subtitle">București</p>

        <button
          className="back-button"
          onClick={() => setActiveModule('dashboard')}
        >
          ← Înapoi la meniu
        </button>
      </div>

      <section className="panel">
        <h2>Risk Analysis</h2>

        <label className="filter-label">Caută adresă</label>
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
          <option value="all">Toate sectoarele</option>
          <option value="Sector 1">Sector 1</option>
          <option value="Sector 2">Sector 2</option>
          <option value="Sector 3">Sector 3</option>
          <option value="Sector 4">Sector 4</option>
          <option value="Sector 5">Sector 5</option>
          <option value="Sector 6">Sector 6</option>
        </select>
      </section>

      <section className="panel">
        <h2>Simulare cutremur</h2>

        <label className="filter-label">
          Magnitudine: {earthquakeMagnitude}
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
<label className="filter-label">Epicentru</label>

<select
  className="filter-input"
  value={epicenter}
  onChange={(e) => setEpicenter(e.target.value)}
>
  <option value="vrancea">Vrancea</option>
  <option value="bucharest">București</option>
</select>
        <button
          className="simulation-button"
          onClick={runEarthquakeSimulation}
          disabled={isSimulating}
        >
          {isSimulating ? 'Se rulează...' : 'Rulează simulare'}
        </button>

        {simulationResult && (
          <button
            className="reset-button"
            onClick={() => setSimulationResult(null)}
          >
            Resetează simularea
          </button>
        )}
      </section>

      {simulationResult && (
        <section className="panel">
          <h2>Rezultat simulare</h2>

          <div className="stat-card">
            <span>Impact score</span>
            <strong>{simulationResult.summary.impactScore}/100</strong>
          </div>

          <div className="risk-row">
            <span>Critice</span>
            <strong>{simulationResult.summary.critical}</strong>
          </div>

          <div className="risk-row">
            <span>Afectare ridicată</span>
            <strong>{simulationResult.summary.high}</strong>
          </div>

          <div className="risk-row">
            <span>Afectare moderată</span>
            <strong>{simulationResult.summary.moderate}</strong>
          </div>

          <div className="risk-row">
            <span>Afectare redusă</span>
            <strong>{simulationResult.summary.low}</strong>
          </div>
        </section>
      )}

{simulationResult?.assessment && (
  <div className="ai-assessment">
    <h3>Evaluare AI</h3>

    <div className="risk-row">
      <span>Nivel risc</span>
      <strong>{simulationResult.assessment.riskLevel}</strong>
    </div>

    <p>{simulationResult.assessment.text}</p>

    <h4>Sectoare afectate</h4>

    {simulationResult.assessment.mostAffectedSectors.map(
      ([sector, count]) => (
        <div className="risk-row" key={sector}>
          <span>{sector}</span>
          <strong>{count}</strong>
        </div>
      )
    )}

    <h4>Recomandări</h4>

    <ul>
      {simulationResult.assessment.recommendations.map((rec) => (
        <li key={rec}>{rec}</li>
      ))}
    </ul>
  </div>
)}

      <section className="panel">
        <h2>Indicatori</h2>

        <div className="stats-grid">
          <div className="stat-card">
            <span>Clădiri afișate</span>
            <strong>{filteredBuildings.length}</strong>
          </div>

          <div className="stat-card">
            <span>Total încărcate</span>
            <strong>{riskBuildings.length}</strong>
          </div>

          <div className="stat-card">
            <span>Sector</span>
            <strong>{selectedSector === 'all' ? 'Toate' : selectedSector}</strong>
          </div>

          <div className="stat-card">
            <span>Modul activ</span>
            <strong>Risk</strong>
          </div>
        </div>
      </section>

      <section className="panel">
        <h2>Distribuție risc</h2>

        <div className="risk-row">
          <span>RsI</span>
          <strong>{getPercent(riskStats.rsi)}%</strong>
        </div>
        <div className="risk-bar">
          <div style={{ width: `${getPercent(riskStats.rsi)}%` }} />
        </div>

        <div className="risk-row">
          <span>RsII</span>
          <strong>{getPercent(riskStats.rsii)}%</strong>
        </div>
        <div className="risk-bar orange">
          <div style={{ width: `${getPercent(riskStats.rsii)}%` }} />
        </div>

        <div className="risk-row">
          <span>RsIII</span>
          <strong>{getPercent(riskStats.rsiii)}%</strong>
        </div>
        <div className="risk-bar yellow">
          <div style={{ width: `${getPercent(riskStats.rsiii)}%` }} />
        </div>
      </section>

      <section className="panel">
        <h2>Descriere</h2>
        <p>
          Modul de analiză pentru identificarea și explorarea clădirilor
          vulnerabile seismic la nivel urban.
        </p>
      </section>
    </aside>
  )
}

export default RiskSidebar