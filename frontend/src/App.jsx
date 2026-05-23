import { useEffect, useState } from 'react'
import Dashboard from './components/Dashboard'
import RiskSidebar from './components/RiskSidebar'
import RiskMap from './components/RiskMap'
import BuildingDetailsPanel from './components/BuildingDetailsPanel'
import 'maplibre-gl/dist/maplibre-gl.css'
import './App.css'

function App() {
  const [activeModule, setActiveModule] = useState('dashboard')
  const [riskBuildings, setRiskBuildings] = useState([])
  const [selectedBuilding, setSelectedBuilding] = useState(null)
  const [selectedSector, setSelectedSector] = useState('all')
  const [searchTerm, setSearchTerm] = useState('')

  useEffect(() => {
    fetch('http://localhost:5000/api/risk-buildings')
      .then((response) => response.json())
      .then((data) => setRiskBuildings(data))
      .catch((error) => console.error('Eroare la încărcarea clădirilor:', error))
  }, [])

  const filteredBuildings = riskBuildings.filter((building) => {
    const matchesSector =
      selectedSector === 'all' || building.sector === selectedSector

    const fullAddress = `${building.street} ${building.street_number}`.toLowerCase()
    const matchesSearch = fullAddress.includes(searchTerm.toLowerCase())

    return matchesSector && matchesSearch
  })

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
      />

      <main className="map-section">
        <div className="map-header">
          <div>
            <h2>Risk Analysis</h2>
            <p>Analiză spațială a clădirilor cu risc seismic din București</p>
          </div>
        </div>

        <RiskMap
          filteredBuildings={filteredBuildings}
          selectedBuilding={selectedBuilding}
          setSelectedBuilding={setSelectedBuilding}
        />
      </main>

      <BuildingDetailsPanel
  selectedBuilding={selectedBuilding}
  onClose={() => setSelectedBuilding(null)}
/>

    </div>
  )
}

export default App