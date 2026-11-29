const axios = require('axios')
const pool = require('../config/db')
require('dotenv').config()

const MAPTILER_API_KEY = process.env.MAPTILER_API_KEY
// keys restricted to allowed origins reject requests without an Origin header
const MAPTILER_ORIGIN = process.env.MAPTILER_ORIGIN || 'http://localhost:8080'

async function geocodeAddress(address) {
  try {
    const url = `https://api.maptiler.com/geocoding/${encodeURIComponent(
      address
    )}.json?key=${MAPTILER_API_KEY}&language=ro&limit=1`

    const response = await axios.get(url, {
      headers: { Origin: MAPTILER_ORIGIN, Referer: `${MAPTILER_ORIGIN}/` },
    })

    const features = response.data.features
    if (!features || features.length === 0) {
      return null
    }

    const [longitude, latitude] = features[0].center
    return { latitude, longitude }
  } catch (error) {
    console.error(`Geocoding error for address: ${address}`)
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
        SELECT id, geocode_address_short
        FROM risk_buildings
        WHERE latitude IS NULL
           OR longitude IS NULL
        ORDER BY id
        --LIMIT 10
      `)

    console.log(`Found ${result.rows.length} addresses to geocode.`)

    for (const row of result.rows) {
      const { id, geocode_address_short } = row

      console.log(`Geocoding [${id}]: ${geocode_address_short}`)
      
      const coordinates = await geocodeAddress(geocode_address_short)

      if (coordinates) {
        const { latitude, longitude } = coordinates

const isValidBucharest =
  latitude > 44.2 &&
  latitude < 44.6 &&
  longitude > 25.9 &&
  longitude < 26.3
      
        if (!isValidBucharest) {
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