import { useMemo, useRef } from 'react'
import MapView, {
  Layer,
  Marker,
  NavigationControl,
  Source,
} from 'react-map-gl/maplibre'
import { useLanguage } from '../languages/LanguageContext'
import {
  featureCollection,
  pointInGeometry,
  environmentalSurfaceImage,
} from '../utils/environment'

const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY
const INITIAL_VIEW_STATE = { longitude: 26.1025, latitude: 44.4268, zoom: 10.6 }
function EnvironmentMap({
  layer,
  air,
  weather,
  surfaceColors,
  surfacePoints,
  surfaceUnit,
  surfaceStepped,
  greens,
  sectors,
  sector,
  roads,
  trafficState,
  simulation,
  pollutant,
  mode,
  compareView = 'after',
  showGreens,
  showTraffic,
  showStations,
  stations,
  onSelect,
}) {
  const { lang } = useLanguage()
  const mapRef = useRef(null)
  const data = layer === 'temperature' ? weather : air
  const variable =
    layer === 'temperature'
      ? 'temperature_2m'
      : layer === 'pollution'
        ? pollutant
        : 'european_aqi'
  const selectedSector = sectors?.features?.find(
    (feature) =>
      feature.properties?.name === sector ||
      `Sector ${feature.properties?.ref}` === sector,
  )
  const visibleSurfacePoints = useMemo(() => {
    if (!surfacePoints || sector === 'all' || !selectedSector)
      return surfacePoints
    return surfacePoints.filter((feature) =>
      pointInGeometry(feature.geometry.coordinates, selectedSector.geometry),
    )
  }, [surfacePoints, sector, selectedSector])
  const surfaceOverlay = useMemo(
    () =>
      surfacePoints
        ? environmentalSurfaceImage(
            surfacePoints,
            surfaceColors,
            sector === 'all' ? undefined : selectedSector?.geometry,
            surfaceStepped,
          )
        : null,
    [surfacePoints, surfaceColors, sector, selectedSector, surfaceStepped],
  )
  const greenFeatures = useMemo(
    () =>
      featureCollection(
        (greens?.features ?? []).filter((item) =>
          ['Polygon', 'MultiPolygon'].includes(item.geometry?.type),
        ),
      ),
    [greens],
  )
  const roadFeatures = useMemo(() => {
    if (mode === 'emissions' && layer === 'pollution' && simulation) {
      const key = ['nitrogen_dioxide', 'nox_emission'].includes(pollutant)
        ? 'NOx'
        : pollutant === 'pm2_5'
          ? 'PM2.5'
          : pollutant === 'pm10'
            ? 'PM10'
            : pollutant === 'carbon_monoxide'
              ? 'CO'
              : pollutant === 'co2_emission'
                ? 'CO2'
                : 'NOx'
      const after = new Map(
        (simulation.roadEmissions ?? []).map((item) => [item.id, item]),
      )
      const before = new Map(
        (simulation.baselineRoadEmissions ?? []).map((item) => [item.id, item]),
      )
      return featureCollection(
        roads.map((road) => {
          const current = (compareView === 'before' ? before : after).get(
            road.id,
          )
          const old = before.get(road.id)
          const latest = after.get(road.id)
          return {
            type: 'Feature',
            id: road.id,
            geometry: {
              type: 'LineString',
              coordinates: road.coords.map(([lat, lon]) => [lon, lat]),
            },
            properties: {
              id: road.id,
              name: road.name,
              lengthM: current?.lengthM ?? 0,
              flowVph: current?.flowVph ?? 0,
              speedKmh: current?.speedKmh ?? 0,
              emission: current?.emissionsGph?.[key] ?? 0,
              emissionDifference:
                (latest?.emissionsGph?.[key] ?? 0) -
                (old?.emissionsGph?.[key] ?? 0),
            },
          }
        }),
      )
    }
    return featureCollection(
      roads.map((road, index) => ({
        type: 'Feature',
        id: road.id,
        geometry: {
          type: 'LineString',
          coordinates: road.coords.map(([lat, lon]) => [lon, lat]),
        },
        properties: {
          id: road.id,
          name: road.name,
          lengthM: road.coords.slice(1).reduce((sum, point, pointIndex) => {
            const previous = road.coords[pointIndex]
            const radians = Math.PI / 180
            const dLat = (point[0] - previous[0]) * radians
            const dLon = (point[1] - previous[1]) * radians
            const a =
              Math.sin(dLat / 2) ** 2 +
              Math.cos(previous[0] * radians) *
                Math.cos(point[0] * radians) *
                Math.sin(dLon / 2) ** 2
            return (
              sum + 6371008.8 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
            )
          }, 0),
          flowVph: trafficState?.load?.[index] ?? 0,
          speedKmh: trafficState?.speed?.[index] ?? 0,
          level: trafficState?.level?.[index] ?? 0,
          emission: 0,
        },
      })),
    )
  }, [roads, mode, layer, simulation, pollutant, compareView, trafficState])
  const stationsList = stations?.features ?? []

  const selectGrid = (feature) => {
    const cell = (data?.cells ?? []).find(
      (item) =>
        item.lat === feature.properties.lat &&
        item.lon === feature.properties.lon,
    )
    const impact = simulation?.dispersion?.cells?.find(
      (item) =>
        item.lat === feature.properties.lat &&
        item.lon === feature.properties.lon,
    )
    onSelect({
      type: 'grid',
      properties: {
        ...feature.properties,
        hourly: cell?.hourly,
        impact,
        unit:
          data?.units?.[variable] ?? (layer === 'temperature' ? '°C' : 'µg/m³'),
        source: data?.source,
        mode: data?.mode,
        fetchedAt: data?.fetchedAt,
        resolutionKm: data?.resolutionKm,
        units: data?.units,
      },
    })
  }

  const interactiveLayers = []
  if (layer === 'green') interactiveLayers.push('green-hit-layer')
  if (layer === 'pollution' && mode === 'emissions')
    interactiveLayers.push('emission-hit-layer')

  return (
    <div className="map-container environment-map-container">
      <MapView
        ref={mapRef}
        initialViewState={INITIAL_VIEW_STATE}
        style={{ width: '100%', height: '100%' }}
        mapStyle={`https://api.maptiler.com/maps/streets-v2/style.json?key=${MAPTILER_KEY}`}
        interactiveLayerIds={interactiveLayers}
        onClick={(event) => {
          const feature = event.features?.[0]
          if (feature?.layer.id === 'green-hit-layer')
            onSelect({ type: 'green', properties: feature.properties })
          else if (feature?.layer.id === 'emission-hit-layer')
            onSelect({ type: 'road', properties: feature.properties })
          else
            onSelect({
              type: 'location',
              properties: { lat: event.lngLat.lat, lon: event.lngLat.lng },
            })
        }}
      >
        <NavigationControl position="top-right" />
        {surfaceOverlay && (
          <Source id="environment-surface" type="image" {...surfaceOverlay}>
            <Layer
              id="environment-surface-raster"
              type="raster"
              paint={{
                'raster-resampling': 'linear',
                'raster-fade-duration': 0,
              }}
            />
          </Source>
        )}
        {visibleSurfacePoints?.map((feature) => {
          const { lat, lon, value } = feature.properties
          return (
            <Marker key={`${lat},${lon}`} latitude={lat} longitude={lon}>
              <button
                type="button"
                className="environment-value-marker"
                onClick={(event) => {
                  event.stopPropagation()
                  selectGrid(feature)
                }}
              >
                {value.toLocaleString(lang, {
                  maximumFractionDigits: layer === 'temperature' ? 1 : 2,
                })}
                {surfaceUnit && ` ${surfaceUnit}`}
              </button>
            </Marker>
          )
        })}
        {(layer === 'green' || showGreens) && (
          <Source id="green-spaces" type="geojson" data={greenFeatures}>
            <Layer
              id="green-fill"
              type="fill"
              paint={{
                'fill-color': '#16a34a',
                'fill-opacity': layer === 'green' ? 0.42 : 0.26,
              }}
            />
            <Layer
              id="green-outline"
              type="line"
              paint={{ 'line-color': '#166534', 'line-width': 1.5 }}
            />
            {layer === 'green' && (
              <Layer
                id="green-hit-layer"
                type="fill"
                paint={{ 'fill-color': '#fff', 'fill-opacity': 0 }}
              />
            )}
          </Source>
        )}
        {((layer === 'pollution' && mode === 'emissions') || showTraffic) && (
          <>
            <Source id="environment-roads" type="geojson" data={roadFeatures}>
              <Layer
                id="environment-road-lines"
                type="line"
                paint={{
                  'line-color':
                    mode === 'emissions' && layer === 'pollution'
                      ? compareView === 'difference'
                        ? [
                            'case',
                            ['>', ['get', 'emissionDifference'], 0.01],
                            '#dc2626',
                            ['<', ['get', 'emissionDifference'], -0.01],
                            '#16a34a',
                            '#94a3b8',
                          ]
                        : [
                            'interpolate',
                            ['linear'],
                            ['get', 'emission'],
                            0,
                            '#22c55e',
                            10,
                            '#a3e635',
                            50,
                            '#facc15',
                            200,
                            '#f97316',
                            1000,
                            '#dc2626',
                          ]
                      : [
                          'match',
                          ['get', 'level'],
                          0,
                          '#22c55e',
                          1,
                          '#facc15',
                          2,
                          '#f97316',
                          3,
                          '#dc2626',
                          4,
                          '#111827',
                          '#64748b',
                        ],
                  'line-width':
                    mode === 'emissions' && layer === 'pollution' ? 2.5 : 1.5,
                  'line-opacity': 0.88,
                }}
              />
            </Source>
            {layer === 'pollution' && mode === 'emissions' && (
              <Source
                id="environment-roads-hit"
                type="geojson"
                data={roadFeatures}
              >
                <Layer
                  id="emission-hit-layer"
                  type="line"
                  paint={{ 'line-width': 12, 'line-opacity': 0 }}
                />
              </Source>
            )}
          </>
        )}
        {showStations &&
          stationsList.map((feature) => {
            const [longitude, latitude] = feature.geometry.coordinates
            return (
              <Marker
                key={feature.id}
                longitude={longitude}
                latitude={latitude}
                anchor="center"
              >
                <button
                  className="environment-station-marker"
                  title={feature.properties.name}
                  onClick={(event) => {
                    event.stopPropagation()
                    onSelect({
                      type: 'station',
                      properties: feature.properties,
                    })
                  }}
                />
              </Marker>
            )
          })}
      </MapView>
    </div>
  )
}

export default EnvironmentMap
