import { useEffect, useMemo, useState } from 'react'
import Dashboard from './components/Dashboard'
import RiskSidebar from './components/RiskSidebar'
import RiskMap from './components/RiskMap'
import 'maplibre-gl/dist/maplibre-gl.css'
import './App.css'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:5000'

async function fetchJson(path, options) {
  const response = await fetch(`${API_URL}${path}`, options)
  const data = await response.json().catch(() => null)

  if (!response.ok) {
    throw new Error(data?.error || `Request failed (${response.status})`)
  }

  return data
}

function App() {
  const [activeModule, setActiveModule] = useState('dashboard')
  const [riskBuildings, setRiskBuildings] = useState([])
  const [buildingsStatus, setBuildingsStatus] = useState('loading')
  const [simulationError, setSimulationError] = useState(null)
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
    fetchJson('/api/epicenters')
      .then((data) => setEpicenters(Array.isArray(data) ? data : []))
      .catch((error) => console.error('Failed to load epicenters:', error))
  }, [])

  const selectedEpicenter = epicenters.find((item) => item.key === epicenter)

  useEffect(() => {
    fetchJson('/api/risk-buildings')
      .then((data) => {
        setRiskBuildings(Array.isArray(data) ? data : [])
        setBuildingsStatus('ready')
      })
      .catch((error) => {
        console.error('Failed to load buildings:', error)
        setBuildingsStatus('error')
      })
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
    [riskBuildings, selectedSector, searchTerm],
  )

  useEffect(() => {
    const controller = new AbortController()

    // Debounced so typing in the search box does not flood the API
    const timeout = setTimeout(() => {
      fetchJson('/api/risk-stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          risk_classes: filteredBuildings.map(
            (building) => building.risk_class,
          ),
        }),
      })
        .then((data) => {
          if (data?.percentages) setRiskDistribution(data.percentages)
        })
        .catch((error) => {
          if (error.name !== 'AbortError') {
            console.error('Failed to compute statistics:', error)
          }
        })
    }, 300)

    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [filteredBuildings])

  const displayedBuildings = simulationResult?.buildings || filteredBuildings

  const runEarthquakeSimulation = async () => {
    try {
      setIsSimulating(true)
      setSimulationError(null)

      const data = await fetchJson('/api/simulations/earthquake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          magnitude: earthquakeMagnitude,
          epicenter,
        }),
      })

      setSimulationResult(data)
    } catch (error) {
      console.error('Simulation error:', error)
      setSimulationError(error.message)
    } finally {
      setIsSimulating(false)
    }
  }

  const statusMessage = (() => {
    if (simulationError) {
      return { type: 'error', text: `Simulation failed: ${simulationError}` }
    }
    if (buildingsStatus === 'loading') {
      return { type: 'info', text: 'Loading buildings...' }
    }
    if (buildingsStatus === 'error') {
      return {
        type: 'error',
        text: 'Could not load buildings. Check that the backend is running.',
      }
    }
    if (riskBuildings.length === 0) {
      return {
        type: 'info',
        text: 'No geocoded buildings found. Run the import and geocoding (see README).',
      }
    }
    return null
  })()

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
            <p>Spatial analysis of seismic-risk buildings in Bucharest</p>
          </div>
        </div>

        {statusMessage && (
          <div
            className={`status-banner status-${statusMessage.type}`}
            role="status"
          >
            {statusMessage.text}
          </div>
        )}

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
