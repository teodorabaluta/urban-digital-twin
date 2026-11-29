import { useEffect, useMemo, useRef } from 'react'
import Map, {
  Layer,
  Marker,
  NavigationControl,
  Source,
} from 'react-map-gl/maplibre'
import { API_URL } from '../api'
import { createCircle } from '../utils/geo'
import {
  CLOSED_COLOR,
  CLOSED_LEVEL,
  LEVEL_COLORS,
  impactColor,
} from '../utils/traffic'

const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY

const EMPTY = { type: 'FeatureCollection', features: [] }

const INITIAL_VIEW_STATE = {
  longitude: 26.1025,
  latitude: 44.4268,
  zoom: 11.6,
}

function TrafficMap({
  roads,
  state,
  view,
  restrictions,
  tool,
  onMapClick,
  hotspots,
  focus,
  live,
}) {
  const mapRef = useRef(null)

  const roadsGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection',
      features: roads.map((road, index) => {
        const level = state?.level[index] ?? 0
        const delta = state?.delta?.[index] ?? 0
        return {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: road.coords.map(([lat, lon]) => [lon, lat]),
          },
          properties: {
            highway: road.highway,
            level,
            color:
              view === 'impact' && state?.delta
                ? impactColor(level, delta)
                : level === CLOSED_LEVEL
                  ? CLOSED_COLOR
                  : LEVEL_COLORS[level],
          },
        }
      }),
    }),
    [roads, state, view],
  )

  const restrictionsGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection',
      features: restrictions.map((item) => ({
        ...createCircle(
          { latitude: item.lat, longitude: item.lon },
          item.radiusM / 1000,
        ),
        properties: { type: item.type },
      })),
    }),
    [restrictions],
  )

  useEffect(() => {
    if (focus) {
      mapRef.current?.flyTo({
        center: [focus.lon, focus.lat],
        zoom: 14.5,
        duration: 800,
      })
    }
  }, [focus])

  return (
    <div className="map-container">
      <Map
        ref={mapRef}
        initialViewState={INITIAL_VIEW_STATE}
        style={{ width: '100%', height: '100%' }}
        mapStyle={`https://api.maptiler.com/maps/streets-v2/style.json?key=${MAPTILER_KEY}`}
        cursor={tool === 'none' ? undefined : 'crosshair'}
        onClick={(event) => {
          if (tool !== 'none') {
            onMapClick({ lat: event.lngLat.lat, lon: event.lngLat.lng })
          }
        }}
      >
        <NavigationControl position="top-right" />

        {live && (
          <Source
            id="live-traffic"
            type="raster"
            tiles={[`${API_URL}/api/traffic/live/tiles/{z}/{x}/{y}.png`]}
            tileSize={256}
            maxzoom={18}
          >
            <Layer id="live-traffic-layer" type="raster" />
          </Source>
        )}

        <Source
          id="traffic-roads"
          type="geojson"
          data={live ? EMPTY : roadsGeoJson}
        >
          <Layer
            id="traffic-lines"
            type="line"
            layout={{
              'line-cap': 'round',
              'line-join': 'round',
              'line-sort-key': ['get', 'level'],
            }}
            paint={{
              'line-color': ['get', 'color'],
              'line-opacity': 0.9,
              'line-width': [
                'interpolate',
                ['linear'],
                ['zoom'],
                10,
                [
                  'match',
                  ['get', 'highway'],
                  'motorway',
                  2.5,
                  'trunk',
                  2.5,
                  'primary',
                  2,
                  1.2,
                ],
                16,
                [
                  'match',
                  ['get', 'highway'],
                  'motorway',
                  8,
                  'trunk',
                  8,
                  'primary',
                  6,
                  4,
                ],
              ],
            }}
          />
        </Source>

        <Source
          id="traffic-restrictions"
          type="geojson"
          data={live ? EMPTY : restrictionsGeoJson}
        >
          <Layer
            id="restriction-fill"
            type="fill"
            paint={{
              'fill-color': [
                'match',
                ['get', 'type'],
                'closure',
                '#111827',
                '#2563eb',
              ],
              'fill-opacity': 0.12,
            }}
          />
          <Layer
            id="restriction-line"
            type="line"
            paint={{
              'line-color': [
                'match',
                ['get', 'type'],
                'closure',
                '#111827',
                '#2563eb',
              ],
              'line-width': 2,
              'line-dasharray': [2, 2],
            }}
          />
        </Source>

        {!live &&
          hotspots.map((hotspot, index) => (
            <Marker
              key={`${hotspot.lat}-${hotspot.lon}`}
              longitude={hotspot.lon}
              latitude={hotspot.lat}
              anchor="center"
            >
              <div className="hotspot-marker">{index + 1}</div>
            </Marker>
          ))}
      </Map>
    </div>
  )
}

export default TrafficMap
