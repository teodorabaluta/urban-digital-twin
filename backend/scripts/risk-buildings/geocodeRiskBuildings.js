const axios = require('axios')
const pool = require('../../config/db')
const { formatGeocodeAddress } = require('../../services/address')
const path = require('path')
require('dotenv').config({ path: path.join(__dirname, '..', '..', '..', '.env') })

const MAPTILER_API_KEY = process.env.MAPTILER_API_KEY
// keys restricted to allowed origins reject requests without an Origin header
const MAPTILER_ORIGIN = process.env.MAPTILER_ORIGIN || 'http://localhost:8080'
const BUCHAREST_BOUNDS = { west: 25.9, south: 44.2, east: 26.3, north: 44.6 }
const BUCHAREST_PROXIMITY = '26.1025,44.4268'

function isValidBucharest(latitude, longitude) {
  return (
    latitude > BUCHAREST_BOUNDS.south &&
    latitude < BUCHAREST_BOUNDS.north &&
    longitude > BUCHAREST_BOUNDS.west &&
    longitude < BUCHAREST_BOUNDS.east
  )
}

async function geocodeAddress(address) {
  try {
    const url = `https://api.maptiler.com/geocoding/${encodeURIComponent(address)}.json`
    const response = await axios.get(url, {
      params: {
        key: MAPTILER_API_KEY,
        language: 'ro',
        limit: 5,
        country: 'ro',
        bbox: `${BUCHAREST_BOUNDS.west},${BUCHAREST_BOUNDS.south},${BUCHAREST_BOUNDS.east},${BUCHAREST_BOUNDS.north}`,
        proximity: BUCHAREST_PROXIMITY,
      },
      headers: { Origin: MAPTILER_ORIGIN, Referer: `${MAPTILER_ORIGIN}/` },
    })

    const candidates = response.data.features ?? []
    const match = candidates.find((feature) => {
      const center = feature.center
      return (
        Array.isArray(center) &&
        center.length >= 2 &&
        isValidBucharest(center[1], center[0])
      )
    })
    if (!match) return null

    const [longitude, latitude] = match.center
    return { latitude, longitude }
  } catch (error) {
    console.error(
      `Geocoding error for address: ${address} (${error.response?.status ?? error.message})`,
    )
    return null
  }
}

async function main() {
  if (!MAPTILER_API_KEY) {
    console.warn('MAPTILER_API_KEY is not set, skipping geocoding.')
    await pool.end()
    return
  }

  const client = await pool.connect()

  try {
    const result = await client.query(`
        SELECT id, street, street_number, sector, geocode_address_short
        FROM risk_buildings
        WHERE latitude IS NULL
           OR longitude IS NULL
        ORDER BY id
        --LIMIT 10
      `)

    console.log(`Found ${result.rows.length} addresses to geocode.`)

    for (const row of result.rows) {
      const { id, street, street_number, sector, geocode_address_short } = row
      const address = formatGeocodeAddress({
        street,
        number: street_number,
        sector,
        fallback: geocode_address_short,
      })

      console.log(`Geocoding [${id}]: ${address}`)

      const coordinates = await geocodeAddress(address)

      if (coordinates) {
        const { latitude, longitude } = coordinates

        if (!isValidBucharest(latitude, longitude)) {
          console.log(`Invalid location for Bucharest [${id}] -> ${latitude}, ${longitude}`)

          await client.query(
            `
            UPDATE risk_buildings
            SET geocoding_status = 'invalid'
            WHERE id = $1
            `,
            [id]
          )

          continue
        }

        await client.query(
          `
          UPDATE risk_buildings
          SET latitude = $1,
              longitude = $2,
              geocoding_status = 'success'
          WHERE id = $3
          `,
          [latitude, longitude, id]
        )

        console.log(`Success [${id}] -> ${latitude}, ${longitude}`)
      } else {
        await client.query(
          `
          UPDATE risk_buildings
          SET geocoding_status = 'failed'
          WHERE id = $1
          `,
          [id]
        )
        console.log(`Failed [${id}]`)
      }

      // mic delay, ca să nu bombardăm API-ul
      await new Promise((resolve) => setTimeout(resolve, 250))
    }

    console.log('Geocoding completed.')
  } catch (error) {
    console.error('Error during geocoding process:', error)
  } finally {
    client.release()
    await pool.end()
  }
}

main()
