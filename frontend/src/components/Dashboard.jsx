function Dashboard({ setActiveModule }) {
    return (
      <div className="dashboard-page">
        <div className="dashboard-overlay">
          <div className="dashboard-content">
            <h1>Urban Digital Twin</h1>
            <p>Alege funcționalitatea pe care vrei să o explorezi.</p>
  
            <div className="module-grid">
              <button onClick={() => setActiveModule('risk')}>
                <h2>Risk Analysis</h2>
                <p>Analiză clădiri cu risc seismic și vulnerabilitate urbană.</p>
              </button>
  
              <button onClick={() => setActiveModule('traffic')}>
                <h2>Traffic Intelligence</h2>
                <p>Analiză trafic și simulări de mobilitate urbană.</p>
              </button>
  
              <button onClick={() => setActiveModule('environment')}>
                <h2>Environmental Monitoring</h2>
                <p>Indicatori de mediu, poluare și calitate a aerului.</p>
              </button>
  
              <button onClick={() => setActiveModule('emergency')}>
                <h2>Emergency Response</h2>
                <p>Scenarii de intervenție și rute de evacuare.</p>
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }
  
  export default Dashboard