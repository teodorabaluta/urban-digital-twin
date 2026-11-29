import { useEffect, useMemo, useState } from 'react'
import Dashboard from './components/Dashboard'
import RiskSidebar from './components/RiskSidebar'
import RiskMap from './components/RiskMap'
import 'maplibre-gl/dist/maplibre-gl.css'
import './App.css'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:5000'

function App() {
  const [activeModule, setActiveModule] = useState('dashboard')
  const [riskBuildings, setRiskBuildings] = useState([])
  const [selectedBuilding, setSelectedBuilding] = useState(null)
  const [selectedSector, setSelectedSector] = useState('all')
  const [searchTerm, setSearchTerm] = useState('')
  const [simulationResult, setSimulationResult] = useState(null)
  const [earthquakeMagnitude, setEarthquakeMagnitude] = useState(7.4)
  const [isSimulating, setIsSimulating] = useState(false)
  const [epicenter, setEpicenter] = useState('vrancea')
  const [epicenters, setEpicenters] = useState([])
  const [riskDistribution, setRiskDistribution] = useState({
    rsi: 0,
    rsii: 0,
    rsiii: 0,
  })

  useEffect(() => {
    fetch(`${API_URL}/api/epicenters`)
      .then((response) => response.json())
      .then((data) => setEpicenters(Array.isArray(data) ? data : []))
      .catch((error) => console.error('Eroare la încărcarea epicentrelor:', error))
  }, [])

  const selectedEpicenter = epicenters.find((item) => item.key === epicenter)

  useEffect(() => {
    fetch(`${API_URL}/api/risk-buildings`)
      .then((response) => response.json())
      .then((data) => setRiskBuildings(Array.isArray(data) ? data : []))
      .catch((error) => console.error('Eroare la încărcarea clădirilor:', error))
  }, [])

  const filteredBuildings = useMemo(
    () =>
      riskBuildings.filter((building) => {
        const matchesSector =
          selectedSector === 'all' || building.sector === selectedSector

        const fullAddress =
          `${building.street} ${building.street_number}`.toLowerCase()
        const matchesSearch = fullAddress.includes(searchTerm.toLowerCase())

        return matchesSector && matchesSearch
      }),
    [riskBuildings, selectedSector, searchTerm]
  )

  useEffect(() => {
    const controller = new AbortController()

    // Debounced so typing in the search box does not flood the API
    const timeout = setTimeout(() => {
      fetch(`${API_URL}/api/risk-stats`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          risk_classes: filteredBuildings.map((building) => building.risk_class),
        }),
      })
        .then((response) => response.json())
        .then((data) => {
          if (data.percentages) setRiskDistribution(data.percentages)
        })
        .catch((error) => {
          if (error.name !== 'AbortError') {
            console.error('Eroare la calculul statisticilor:', error)
          }
        })
    }, 300)

    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [filteredBuildings])

  const displayedBuildings =
  simulationResult?.buildings || filteredBuildings

  const runEarthquakeSimulation = async () => {
    try {
      setIsSimulating(true)
  
      const response = await fetch(
  `${API_URL}/api/simulations/earthquake`,
  {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      magnitude: earthquakeMagnitude,
      epicenter,
    }),
  }
)
  
      const data = await response.json()
      setSimulationResult(data)
    } catch (error) {
      console.error('Eroare simulare:', error)
    } finally {
      setIsSimulating(false)
    }
  }

  if (activeModule === 'dashboard') {
    return <Dashboard setActiveModule={setActiveModule} />
  }

  return (
    <div className="app-shell">
    <RiskSidebar
  setActiveModule={setActiveModule}
  riskBuildings={riskBuildings}
  filteredBuildings={filteredBuildings}
  selectedSector={selectedSector}
  setSelectedSector={setSelectedSector}
  searchTerm={searchTerm}
  setSearchTerm={setSearchTerm}

  earthquakeMagnitude={earthquakeMagnitude}
  setEarthquakeMagnitude={setEarthquakeMagnitude}

  runEarthquakeSimulation={runEarthquakeSimulation}
  isSimulating={isSimulating}

  simulationResult={simulationResult}
  setSimulationResult={setSimulationResult}

  epicenter={epicenter}
  setEpicenter={setEpicenter}
  epicenters={epicenters}
  riskDistribution={riskDistribution}
/>

      <main className="map-section">
        <div className="map-header">
          <div>
            <h2>Risk Analysis</h2>
            <p>Analiză spațială a clădirilor cu risc seismic din București</p>
          </div>
        </div>

        <RiskMap
  filteredBuildings={displayedBuildings}
  selectedBuilding={selectedBuilding}
  setSelectedBuilding={setSelectedBuilding}
  epicenter={selectedEpicenter}
/>
      </main>


    </div>
  )
}

export default App