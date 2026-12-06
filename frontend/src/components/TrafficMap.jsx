import { useEffect, useMemo, useRef, useState } from 'react'
import Map, {
  Layer,
  Marker,
  NavigationControl,
  Source,
} from 'react-map-gl/maplibre'
import { API_URL } from '../api'
import { useLanguage } from '../languages/LanguageContext'
import { createCircle, LOCAL_ROAD_STYLE } from '../utils/geo'
import {
  CLOSED_COLOR,
  CLOSED_LEVEL,
  LEVEL_COLORS,
  impactColor,
} from '../utils/traffic'

const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY
const MAPTILER_STYLE = `https://api.maptiler.com/maps/streets-v2/style.json?key=${MAPTILER_KEY}`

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
  pending,
  selection = [],
}) {
  const { t } = useLanguage()
  const mapRef = useRef(null)
  const [localBaseMap, setLocalBaseMap] = useState(!MAPTILER_KEY)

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

  const restrictionFeatures = [
    ...restrictions,
    ...(pending ? [pending] : []),
  ].flatMap((item) => {
    if (item.type === 'area')
      return [
        {
          ...createCircle(
            { latitude: item.lat, longitude: item.lon },
            item.radius_m / 1000,
          ),
          properties: { kind: 'area' },
        },
      ]
    if (!item.section?.coords) return []
    return [
      {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: item.section.coords.map(([lat, lon]) => [lon, lat]),
        },
        properties: { kind: item.type },
      },
    ]
  })
  const restrictionsGeoJson = {
    type: 'FeatureCollection',
    features: restrictionFeatures,
  }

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
        mapStyle={localBaseMap ? LOCAL_ROAD_STYLE : MAPTILER_STYLE}
        onError={({ error }) => {
          if ((error?.url ?? error?.message)?.includes('/style.json'))
            setLocalBaseMap(true)
        }}
        cursor={tool === 'none' ? undefined : 'crosshair'}
        onClick={(event) => {
          if (tool !== 'none') {
            onMapClick({ lat: event.lngLat.lat, lon: event.lngLat.lng })
          }
        }}
      >
        <NavigationControl position="top-right" />

        <Source
          id="traffic-roads"
          type="geojson"
          data={live && !localBaseMap ? EMPTY : roadsGeoJson}
          attribution="© OpenStreetMap contributors"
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
              'line-color': live ? '#8999ad' : ['get', 'color'],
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

        {live && (
          <Source
            id="live-traffic"
            type="raster"
            tiles={[
              `${API_URL || window.location.origin}/api/traffic/live/tiles/{z}/{x}/{y}.png`,
            ]}
            tileSize={256}
            maxzoom={18}
          >
            <Layer id="live-traffic-layer" type="raster" />
          </Source>
        )}

        <Source
          id="traffic-restrictions"
          type="geojson"
          data={live ? EMPTY : restrictionsGeoJson}
        >
          <Layer
            id="restriction-fill"
            type="fill"
            paint={{
              'fill-color': '#7c3aed',
              'fill-opacity': 0.12,
            }}
          />
          <Layer
            id="restriction-line"
            type="line"
            paint={{
              'line-color': [
                'match',
                ['get', 'kind'],
                'closure',
                '#dc2626',
                'speed',
                '#2563eb',
                '#7c3aed',
              ],
              'line-width': ['match', ['get', 'kind'], 'area', 2, 8],
              'line-dasharray': [
                'match',
                ['get', 'kind'],
                'closure',
                [1, 1],
                'area',
                [2, 2],
                [1, 0],
              ],
            }}
          />
          <Layer
            id="restriction-closure-core"
            type="line"
            filter={['==', ['get', 'kind'], 'closure']}
            paint={{
              'line-color': '#fff',
              'line-width': 2,
              'line-dasharray': [1, 1],
            }}
          />
        </Source>

        {[
          ...restrictions.flatMap((item) =>
            item.section
              ? [
                  {
                    point: { lat: item.section.a.lat, lon: item.section.a.lon },
                    label: 'A',
                  },
                  {
                    point: { lat: item.section.b.lat, lon: item.section.b.lon },
                    label: 'B',
                  },
                  {
                    point: item.section.middle,
                    label:
                      item.type === 'closure' ? '⛔' : `${item.max_speed} km/h`,
                  },
                ]
              : [],
          ),
          ...selection.map((point, index) => ({
            point,
            label: index === 0 ? 'A' : 'B',
          })),
          ...(pending?.section
            ? [
                {
                  point: {
                    lat: pending.section.a.lat,
                    lon: pending.section.a.lon,
                  },
                  label: 'A',
                },
                {
                  point: {
                    lat: pending.section.b.lat,
                    lon: pending.section.b.lon,
                  },
                  label: 'B',
                },
              ]
            : []),
          ...(pending?.section?.middle
            ? [
                {
                  point: pending.section.middle,
                  label:
                    pending.type === 'closure'
                      ? '⛔'
                      : `${pending.max_speed} km/h`,
                },
              ]
            : []),
        ].map(({ point, label }, index) => (
          <Marker
            key={`restriction-${index}-${point.lat}`}
            longitude={point.lon}
            latitude={point.lat}
            anchor="center"
          >
            <div className="restriction-marker">{label}</div>
          </Marker>
        ))}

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
      {localBaseMap && roads.length > 0 && (
        <p className="local-map-status" role="status">
          {t('traffic.localBaseMap')}
        </p>
      )}
    </div>
  )
}

export default TrafficMap
