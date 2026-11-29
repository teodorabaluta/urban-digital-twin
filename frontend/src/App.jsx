import { useEffect, useState } from 'react'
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

  const EPICENTERS = {
    vrancea: {
      latitude: 45.7,
      longitude: 26.6,
    },
    bucharest: {
      latitude: 44.4268,
      longitude: 26.1025,
    },
  }

  useEffect(() => {
    fetch(`${API_URL}/api/risk-buildings`)
      .then((response) => response.json())
      .then((data) => setRiskBuildings(Array.isArray(data) ? data : []))
      .catch((error) => console.error('Eroare la încărcarea clădirilor:', error))
  }, [])

  const filteredBuildings = riskBuildings.filter((building) => {
    const matchesSector =
      selectedSector === 'all' || building.sector === selectedSector

    const fullAddress = `${building.street} ${building.street_number}`.toLowerCase()
    const matchesSearch = fullAddress.includes(searchTerm.toLowerCase())

    return matchesSector && matchesSearch
  })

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
  epicenter={EPICENTERS[epicenter]}
/>
      </main>


    </div>
  )
}

export default App