import { useEffect, useRef } from 'react'
import Map, {
  NavigationControl,
  Marker,
  Source,
  Layer,
  Popup,
} from 'react-map-gl/maplibre'
import { useLanguage } from '../languages/LanguageContext'

const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY

const INITIAL_VIEW_STATE = {
  longitude: 26.1025,
  latitude: 44.4268,
  zoom: 13,
  pitch: 55,
  bearing: -15,
}

function createCircle(center, radiusKm) {
  const points = []

  for (let i = 0; i <= 64; i++) {
    const angle = (i * 360) / 64

    const dx = radiusKm * Math.cos((angle * Math.PI) / 180)
    const dy = radiusKm * Math.sin((angle * Math.PI) / 180)

    const lng =
      center.longitude +
      dx / (111.32 * Math.cos((center.latitude * Math.PI) / 180))

    const lat = center.latitude + dy / 110.574

    points.push([lng, lat])
  }

  return {
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [points],
    },
  }
}

function RiskMap({
  filteredBuildings,
  selectedBuilding,
  setSelectedBuilding,
  epicenter,
}) {
  const { t } = useLanguage()
  const mapRef = useRef(null)

  const handleMapLoad = () => {
    const map = mapRef.current?.getMap()
    if (!map) return

    if (map.getLayer('3d-buildings')) return

    if (!map.getSource('openmaptiles')) {
      console.warn('The openmaptiles source is missing from the current style.')
      return
    }

    const layers = map.getStyle().layers || []

    const labelLayerId = layers.find(
      (layer) =>
        layer.type === 'symbol' && layer.layout && layer.layout['text-field'],
    )?.id

    map.addLayer(
      {
        id: '3d-buildings',
        source: 'openmaptiles',
        'source-layer': 'building',
        type: 'fill-extrusion',
        minzoom: 15,
        paint: {
          'fill-extrusion-color': '#cbd5e1',
          'fill-extrusion-height': [
            'coalesce',
            ['get', 'render_height'],
            ['get', 'height'],
            20,
          ],
          'fill-extrusion-base': [
            'coalesce',
            ['get', 'render_min_height'],
            ['get', 'min_height'],
            0,
          ],
          'fill-extrusion-opacity': 0.9,
        },
      },
      labelLayerId,
    )
  }

  useEffect(() => {
    if (!selectedBuilding || !mapRef.current) return

    const map = mapRef.current.getMap()

    map.flyTo({
      center: [
        Number(selectedBuilding.longitude),
        Number(selectedBuilding.latitude),
      ],
      zoom: 17.5,
      pitch: 65,
      bearing: -20,
      speed: 0.8,
      curve: 1.4,
      essential: true,
    })
  }, [selectedBuilding])

  const normalizeRiskClass = (riskClass = '') => {
    const text = riskClass
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()

    if (
      text.includes('neincadrat ') ||
      text.includes('consolidat') ||
      text.includes('consolidate')
    ) {
      return 'SAFE'
    }

    if (
      text.includes('incadrare in categorie de urgenta') ||
      text.includes('incadrare in categoria de urgenta') ||
      text.includes('u2')
    ) {
      return 'HIGH'
    }

    if (text.includes('rsiii') || text.includes('rsiv')) {
      return 'LOW'
    }

    if (text.includes('rsii')) {
      return 'MEDIUM'
    }

    if (text.includes('rsi')) {
      return 'HIGH'
    }

    return 'UNKNOWN'
  }

  const getRiskColor = (riskClass = '') => {
    const normalized = normalizeRiskClass(riskClass)

    switch (normalized) {
      case 'HIGH':
        return '#dc2626'
      case 'MEDIUM':
        return '#f97316'
      case 'LOW':
        return '#facc15'
      case 'SAFE':
        return '#22c55e'
      default:
        return '#94a3b8'
    }
  }

  const getImpactColor = (building) => {
    if (!building.impact_level) {
      return getRiskColor(building.risk_class)
    }

    switch (building.impact_level) {
      case 'critical':
        return '#7f1d1d'
      case 'high':
        return '#dc2626'
      case 'moderate':
        return '#f97316'
      case 'low':
        return '#22c55e'
      default:
        return '#94a3b8'
    }
  }

  const getMarkerScale = (building) => {
    switch (building.impact_level) {
      case 'critical':
        return 1.6
      case 'high':
        return 1.35
      case 'moderate':
        return 1.15
      default:
        return 1
    }
  }

  return (
    <div className="map-container">
      <Map
        ref={mapRef}
        initialViewState={INITIAL_VIEW_STATE}
        onLoad={handleMapLoad}
        style={{ width: '100%', height: '100%' }}
        mapStyle={`https://api.maptiler.com/maps/streets-v2/style.json?key=${MAPTILER_KEY}`}
        antialias={true}
      >
        <NavigationControl position="top-right" />

        {epicenter && (
          <>
            <Marker
              longitude={epicenter.longitude}
              latitude={epicenter.latitude}
              anchor="center"
            >
              <div className="epicenter-marker" />
            </Marker>

            {[50, 100, 150, 200].map((radius) => (
              <Source
                key={radius}
                id={`circle-${radius}`}
                type="geojson"
                data={createCircle(epicenter, radius)}
              >
                <Layer
                  id={`circle-fill-${radius}`}
                  type="fill"
                  paint={{
                    'fill-color': '#dc2626',
                    'fill-opacity': 0.035,
                  }}
                />

                <Layer
                  id={`circle-line-${radius}`}
                  type="line"
                  paint={{
                    'line-color': '#dc2626',
                    'line-width': 2,
                    'line-opacity': 0.45,
                  }}
                />
              </Source>
            ))}
          </>
        )}

        {filteredBuildings.map((building) => (
          <Marker
            key={building.id}
            longitude={Number(building.longitude)}
            latitude={Number(building.latitude)}
            anchor="bottom"
          >
            <button
              className={`risk-marker ${
                selectedBuilding?.id === building.id ? 'selected' : ''
              }`}
              style={{
                backgroundColor: getImpactColor(building),
                transform: `scale(${getMarkerScale(building)})`,
              }}
              onClick={(e) => {
                e.stopPropagation()
                setSelectedBuilding(building)
              }}
            />
          </Marker>
        ))}

        {selectedBuilding && (
          <Popup
            longitude={Number(selectedBuilding.longitude)}
            latitude={Number(selectedBuilding.latitude)}
            anchor="top"
            onClose={() => setSelectedBuilding(null)}
            closeOnClick={false}
          >
            <div className="building-popup">
              <h3>
                {selectedBuilding.street} {selectedBuilding.street_number}
              </h3>

              <p>{selectedBuilding.sector}</p>

              <div className="popup-grid">
                <div>
                  <span>{t('map.year')}</span>
                  <strong>
                    {selectedBuilding.year_built || t('map.unknownYear')}
                  </strong>
                </div>

                <div>
                  <span>{t('map.impact')}</span>
                  <strong>
                    {selectedBuilding.impact_level
                      ? t(`impact.${selectedBuilding.impact_level}`)
                      : t('map.notAvailable')}
                  </strong>
                </div>
              </div>

              <p className="popup-risk">{selectedBuilding.risk_class}</p>
            </div>
          </Popup>
        )}
      </Map>
    </div>
  )
}

export default RiskMap
