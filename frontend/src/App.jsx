import { useEffect, useMemo, useState } from 'react'
import Dashboard from './components/Dashboard'
import LanguageSwitcher from './components/LanguageSwitcher'
import RiskSidebar from './components/RiskSidebar'
import RiskMap from './components/RiskMap'
import TrafficPage from './components/TrafficPage'
import EnvironmentPage from './components/EnvironmentPage'
import EmergencyPage from './components/EmergencyPage'
import { useLanguage } from './languages/LanguageContext'
import { moduleFromPath, pathForModule } from './routing'
import { fetchJson } from './api'
import { usePriorityZones } from './hooks/usePriorityZones'
import 'maplibre-gl/dist/maplibre-gl.css'
import './App.css'

function App() {
  const { lang, t } = useLanguage()
  const [activeModule, setActiveModule] = useState(
    () => moduleFromPath(window.location.pathname) ?? 'dashboard',
  )
  const emergencyActive = activeModule === 'emergency'
  const priorityZones = usePriorityZones(activeModule === 'risk')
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

  const navigateToModule = (module) => {
    const path = pathForModule(module)
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path)
    }
    setActiveModule(module)
  }

  useEffect(() => {
    const syncModuleFromUrl = () => {
      const module = moduleFromPath(window.location.pathname)
      if (!module) {
        window.history.replaceState({}, '', '/')
        setActiveModule('dashboard')
        return
      }

      const canonicalPath = pathForModule(module)
      if (window.location.pathname !== canonicalPath) {
        window.history.replaceState({}, '', canonicalPath)
      }
      setActiveModule(module)
    }

    syncModuleFromUrl()
    window.addEventListener('popstate', syncModuleFromUrl)
    return () => window.removeEventListener('popstate', syncModuleFromUrl)
  }, [])

  useEffect(() => {
    if (emergencyActive) return
    fetchJson('/api/epicenters')
      .then((data) => setEpicenters(Array.isArray(data) ? data : []))
      .catch((error) => console.error('Failed to load epicenters:', error))
  }, [emergencyActive])

  const selectedEpicenter = epicenters.find((item) => item.key === epicenter)

  useEffect(() => {
    if (emergencyActive) return
    fetchJson('/api/risk-buildings')
      .then((data) => {
        setRiskBuildings(Array.isArray(data) ? data : [])
        setBuildingsStatus('ready')
      })
      .catch((error) => {
        console.error('Failed to load buildings:', error)
        setBuildingsStatus('error')
      })
  }, [emergencyActive])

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
    if (emergencyActive) return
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
  }, [filteredBuildings, emergencyActive])

  const displayedBuildings = simulationResult?.buildings || filteredBuildings
  const selectPriorityZone = (id) => {
    setSelectedBuilding(null)
    priorityZones.select(id)
  }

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
          lang,
        }),
      })

      setSimulationResult(data)
    } catch (error) {
      console.error('Simulation error:', error)
      setSimulationError(
        error.message || t('app.requestFailed', { status: error.status }),
      )
    } finally {
      setIsSimulating(false)
    }
  }

  const statusMessage = (() => {
    if (simulationError) {
      return {
        type: 'error',
        text: t('app.simulationFailed', { error: simulationError }),
      }
    }
    if (buildingsStatus === 'loading') {
      return { type: 'info', text: t('app.loadingBuildings') }
    }
    if (buildingsStatus === 'error') {
      return { type: 'error', text: t('app.loadError') }
    }
    if (riskBuildings.length === 0) {
      return { type: 'info', text: t('app.noBuildings') }
    }
    return null
  })()

  if (activeModule === 'dashboard') {
    return <Dashboard setActiveModule={navigateToModule} />
  }

  if (activeModule === 'traffic') {
    return <TrafficPage setActiveModule={navigateToModule} />
  }

  if (activeModule === 'environment') {
    return <EnvironmentPage setActiveModule={navigateToModule} />
  }

  if (activeModule === 'emergency') {
    return <EmergencyPage setActiveModule={navigateToModule} />
  }

  if (activeModule !== 'risk') {
    return (
      <div className="dashboard-page">
        <LanguageSwitcher className="dashboard-language" />
        <div className="dashboard-overlay">
          <main className="module-placeholder">
            <h1>{t(`dashboard.${activeModule}.title`)}</h1>
            <p>{t(`dashboard.${activeModule}.text`)}</p>
            <button
              className="back-button"
              onClick={() => navigateToModule('dashboard')}
            >
              {t('sidebar.back')}
            </button>
          </main>
        </div>
      </div>
    )
  }

  return (
    <div className="app-shell">
      <RiskSidebar
        setActiveModule={navigateToModule}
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
        priorityZones={priorityZones}
        selectPriorityZone={selectPriorityZone}
      />

      <main className="map-section">
        <div className="map-header">
          <div>
            <h2>{t('app.riskTitle')}</h2>
            <p>{t('app.riskSubtitle')}</p>
          </div>
          <LanguageSwitcher />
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
          zones={priorityZones.data?.zones}
          selectedZoneId={priorityZones.selectedZone?.id}
          selectPriorityZone={selectPriorityZone}
        />
      </main>
    </div>
  )
}

export default App
