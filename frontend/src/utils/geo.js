export const LOCAL_ROAD_STYLE = {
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

// GeoJSON polygon approximating a circle (64 points) around a point
export function createCircle({ latitude, longitude }, radiusKm) {
  const points = []

  for (let i = 0; i <= 64; i++) {
    const angle = (i * 360) / 64

    const dx = radiusKm * Math.cos((angle * Math.PI) / 180)
    const dy = radiusKm * Math.sin((angle * Math.PI) / 180)

    const lng = longitude + dx / (111.32 * Math.cos((latitude * Math.PI) / 180))
    const lat = latitude + dy / 110.574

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
