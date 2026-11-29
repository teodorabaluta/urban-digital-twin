function Dashboard({ setActiveModule }) {
  return (
    <div className="dashboard-page">
      <div className="dashboard-overlay">
        <div className="dashboard-content">
          <h1>Urban Digital Twin</h1>
          <p>Choose the feature you want to explore.</p>

          <div className="module-grid">
            <button onClick={() => setActiveModule('risk')}>
              <h2>Risk Analysis</h2>
              <p>Seismic-risk buildings and urban vulnerability analysis.</p>
            </button>

            <button onClick={() => setActiveModule('traffic')}>
              <h2>Traffic Intelligence</h2>
              <p>Traffic analysis and urban mobility simulations.</p>
            </button>

            <button onClick={() => setActiveModule('environment')}>
              <h2>Environmental Monitoring</h2>
              <p>Environmental indicators, pollution and air quality.</p>
            </button>

            <button onClick={() => setActiveModule('emergency')}>
              <h2>Emergency Response</h2>
              <p>Intervention scenarios and evacuation routes.</p>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default Dashboard
