import { useEffect, useMemo, useRef, useState } from 'react'
import Map, {
  Layer,
  Marker,
  NavigationControl,
  Source,
} from 'react-map-gl/maplibre'
import {
  corridorBounds,
  EMERGENCY_COLORS,
  facilityLabel,
  matchingCorridorRoad,
} from '../utils/emergency'
import { useLanguage } from '../languages/LanguageContext'
import { fetchJson } from '../api'
import { pointInGeometry } from '../utils/environment'

const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY
const INITIAL_VIEW = { latitude: 44.4268, longitude: 26.1025, zoom: 11 }
const CELL_LAYER = 'emergency-cells'
const CORRIDOR_LAYER = 'emergency-corridor-lines'
const LINE_COLORS = { hospital: '#2563eb', fireStation: '#dc2626' }
const ROAD_STYLE = {
  version: 8,
  sources: {},
  layers: [
    {
      id: 'local-background',
      type: 'background',
      paint: { 'background-color': '#edf2f7' },
    },
  ],
}

export default function EmergencyMap({
  mode,
  facilities,
  destination,
  routes,
  grid,
  corridors,
  selectedCorridor,
  onCorridor,
  metric,
  onFacility,
  onCell,
  onDestination,
}) {
  const { t } = useLanguage()
  const mapRef = useRef(null)
  const [localBaseMap, setLocalBaseMap] = useState(!MAPTILER_KEY)
  const [roads, setRoads] = useState(null)
  const needsRoads = localBaseMap || Boolean(selectedCorridor?.name)
  const selectedRoadFeatures = useMemo(
    () => matchingCorridorRoad(roads?.features ?? [], selectedCorridor?.name),
    [roads, selectedCorridor?.name],
  )
  useEffect(() => {
    if (!needsRoads || roads) return
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)
    fetchJson('/api/traffic/roads', { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted || !Array.isArray(data)) return
        setRoads({
          type: 'FeatureCollection',
          features: data.map(({ coords, name }) => ({
            type: 'Feature',
            properties: { name },
            geometry: {
              type: 'LineString',
              coordinates: coords.map(([lat, lon]) => [lon, lat]),
            },
          })),
        })
      })
      .catch(() => {})
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [needsRoads, roads])
  useEffect(() => {
    const visibleFeatures = selectedCorridor
      ? [...selectedCorridor.features, ...selectedRoadFeatures]
      : (corridors?.features ?? [])
    const bounds = corridorBounds(visibleFeatures)
    if (bounds) {
      mapRef.current?.fitBounds(bounds, {
        padding: 48,
        maxZoom: selectedCorridor ? 17 : 14,
        duration: 450,
      })
    }
  }, [corridors, selectedCorridor, selectedRoadFeatures])
  const routeLines = {
    type: 'FeatureCollection',
    features: Object.entries(LINE_COLORS).flatMap(([kind, color]) => {
      const coordinates = routes?.[kind]?.coordinates
      return coordinates
        ? [
            {
              type: 'Feature',
              properties: { color },
              geometry: { type: 'LineString', coordinates },
            },
          ]
        : []
    }),
  }
  return (
    <div className="map-container emergency-map">
      <Map
        ref={mapRef}
        initialViewState={INITIAL_VIEW}
        style={{ width: '100%', height: '100%' }}
        mapStyle={
          localBaseMap
            ? ROAD_STYLE
            : `https://api.maptiler.com/maps/streets-v2/style.json?key=${MAPTILER_KEY}`
        }
        onError={({ error }) => {
          if (!localBaseMap && error?.message?.includes('/style.json'))
            setLocalBaseMap(true)
        }}
        cursor={mode === 'routes' ? 'crosshair' : undefined}
        interactiveLayerIds={corridors?.features.length ? [CORRIDOR_LAYER] : []}
        onClick={({ lngLat, features }) => {
          const edge = features?.[0]?.properties?.edge
          if (Number.isInteger(edge)) {
            onCorridor(edge)
            return
          }
          if (mode === 'routes')
            onDestination({ lat: lngLat.lat, lon: lngLat.lng })
          if (mode === 'vulnerability') {
            const cell = grid?.features.find(({ geometry }) =>
              pointInGeometry([lngLat.lng, lngLat.lat], geometry),
            )
            onCell(cell?.id ?? null)
          }
        }}
      >
        <NavigationControl position="top-right" />
        {localBaseMap && roads && (
          <Source
            id="emergency-local-roads"
            type="geojson"
            data={roads}
            attribution="© OpenStreetMap contributors"
          >
            <Layer
              id="emergency-local-road-lines"
              type="line"
              paint={{ 'line-color': '#8999ad', 'line-width': 1.2 }}
            />
          </Source>
        )}
        {mode === 'vulnerability' && grid && (
          <Source id="emergency-grid" type="geojson" data={grid}>
            <Layer
              id={CELL_LAYER}
              type="fill"
              paint={{
                'fill-color': [
                  'match',
                  ['get', metric],
                  ...Object.entries(EMERGENCY_COLORS).flat(),
                  EMERGENCY_COLORS.missing,
                ],
                'fill-opacity': 0.48,
                'fill-outline-color': 'rgba(51, 65, 85, .25)',
              }}
            />
          </Source>
        )}
        {mode === 'routes' && routeLines.features.length > 0 && (
          <Source id="emergency-routes" type="geojson" data={routeLines}>
            <Layer
              id="emergency-route-casing"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': '#fff', 'line-width': 7 }}
            />
            <Layer
              id="emergency-route-lines"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': ['get', 'color'], 'line-width': 4 }}
            />
          </Source>
        )}
        {selectedRoadFeatures.length > 0 && (
          <Source
            id="emergency-corridor-road"
            type="geojson"
            data={{ type: 'FeatureCollection', features: selectedRoadFeatures }}
            attribution="© OpenStreetMap contributors"
          >
            <Layer
              id="emergency-corridor-road-context"
              type="line"
              paint={{
                'line-color': '#4338ca',
                'line-width': 5,
                'line-dasharray': [2, 1.4],
              }}
            />
          </Source>
        )}
        {corridors?.features.length > 0 && (
          <Source id="emergency-corridors" type="geojson" data={corridors}>
            <Layer
              id="emergency-corridor-casing"
              type="line"
              paint={{ 'line-color': '#fff', 'line-width': 8 }}
            />
            <Layer
              id={CORRIDOR_LAYER}
              type="line"
              paint={{ 'line-color': '#155e75', 'line-width': 5 }}
            />
            {selectedCorridor && (
              <Layer
                id="emergency-corridor-selected"
                type="line"
                filter={[
                  'in',
                  ['get', 'edge'],
                  ['literal', selectedCorridor.features.map(({ id }) => id)],
                ]}
                layout={{ 'line-cap': 'round' }}
                paint={{ 'line-color': '#0f172a', 'line-width': 8 }}
              />
            )}
          </Source>
        )}
        {mode !== 'vulnerability' &&
          facilities.map((facility) => (
            <Marker
              key={facility.id}
              latitude={facility.lat}
              longitude={facility.lon}
            >
              <button
                type="button"
                className={`emergency-marker emergency-marker-${facility.type}${facility.emergencyDepartment ? ' emergency-marker-confirmed' : ''}`}
                title={facilityLabel(facility, t)}
                aria-label={facilityLabel(facility, t)}
                onClick={(event) => {
                  event.stopPropagation()
                  onFacility(facility.id)
                }}
              >
                <span aria-hidden="true">
                  {facility.type === 'hospital' ? '✚' : '🔥'}
                </span>
              </button>
            </Marker>
          ))}
        {mode === 'routes' && destination && (
          <Marker
            latitude={destination.lat}
            longitude={destination.lon}
            anchor="bottom"
          >
            <span
              className="emergency-destination"
              role="img"
              aria-label={t('emergency.destination')}
              title={t('emergency.destination')}
            />
          </Marker>
        )}
      </Map>
      {localBaseMap && (
        <p className="emergency-map-status" role="status">
          {t(roads ? 'emergency.localBaseMap' : 'emergency.baseMapUnavailable')}
        </p>
      )}
    </div>
  )
}
