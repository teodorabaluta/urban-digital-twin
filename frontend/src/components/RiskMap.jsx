import { useRef } from 'react'
import Map, { NavigationControl, Marker } from 'react-map-gl/maplibre'

const INITIAL_VIEW_STATE = {
  longitude: 26.1025,
  latitude: 44.4268,
  zoom: 13,
  pitch: 55,
  bearing: -15,
}

function RiskMap({ filteredBuildings, setSelectedBuilding }) {
  const mapRef = useRef(null)

  const handleMapLoad = () => {
    const map = mapRef.current?.getMap()
    if (!map) return

    if (map.getLayer('3d-buildings')) return

    if (!map.getSource('openmaptiles')) {
      console.warn('Sursa openmaptiles nu există în stilul curent.')
      return
    }

    const layers = map.getStyle().layers || []

    const labelLayerId = layers.find(
      (layer) =>
        layer.type === 'symbol' &&
        layer.layout &&
        layer.layout['text-field']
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
      labelLayerId
    )
  }

  return (
    <div className="map-container">
      <Map
        ref={mapRef}
        initialViewState={INITIAL_VIEW_STATE}
        onLoad={handleMapLoad}
        style={{ width: '100%', height: '100%' }}
        mapStyle="https://api.maptiler.com/maps/streets-v2/style.json?key=0twHBr7ah5Da4oIVxbh4"
        antialias={true}
      >
        <NavigationControl position="top-right" />

        {filteredBuildings.map((building) => (
          <Marker
            key={building.id}
            longitude={Number(building.longitude)}
            latitude={Number(building.latitude)}
            anchor="bottom"
          >
            <button
              className="risk-marker"
              onClick={(e) => {
                e.stopPropagation()
                setSelectedBuilding(building)
              }}
            />
          </Marker>
        ))}
      </Map>
    </div>
  )
}

export default RiskMap