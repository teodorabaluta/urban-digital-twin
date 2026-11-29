const fs = require('fs')
const path = require('path')
const { parse } = require('csv-parse/sync')
const pool = require('../../config/db')
const {
  formatGeocodeAddress,
  normalizeNumber,
  normalizeSector,
  normalizeStreet,
} = require('../../services/address')

const CSV_PATH =
  process.env.CSV_PATH || path.join(__dirname, '../../../data/RiscSeismic.csv')

const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()

function normalizeYear(raw) {
  const match = clean(raw).match(/\d{4}/)
  return match ? match[0] : null
}

function normalizeRiskClass(raw) {
  return clean(raw).replace(/^\d+\.\s*/, '').replace(/\.$/, '') || null
}

function toRow(record) {
  const street = normalizeStreet(record['Adresa'])
  const number = normalizeNumber(record['Nr'])
  const sector = normalizeSector(record['Sector'])
  if (!street) return null

  const address = formatGeocodeAddress({ street, number, sector })

  return [
    street,
    number,
    sector,
    normalizeYear(record['Anul construirii']),
    normalizeRiskClass(record['Ultima incadrare in clasa de risc']),
    address,
    normalizeYear(record['Anul Elaborarii Expertizei Tehnice']),
  ]
}

async function backfillAssessmentYears(client, rows) {
  const byBuilding = new Map()
  for (const [street, street_number, sector, year_built, risk_class, , assessment_year] of rows) {
    const key = JSON.stringify([street, street_number, sector, year_built, risk_class])
    if (byBuilding.has(key) && byBuilding.get(key)?.assessment_year !== assessment_year) {
      byBuilding.set(key, null)
    } else if (!byBuilding.has(key)) {
      byBuilding.set(key, { street, street_number, sector, year_built, risk_class, assessment_year })
    }
  }
  const updates = [...byBuilding.values()].filter((row) => row?.assessment_year)
  return client.query(
    `UPDATE risk_buildings AS building
       SET assessment_year = source.assessment_year
      FROM jsonb_to_recordset($1::jsonb) AS source(
        street text, street_number text, sector text, year_built text,
        risk_class text, assessment_year text
      )
     WHERE building.assessment_year IS NULL
       AND building.street IS NOT DISTINCT FROM source.street
       AND building.street_number IS NOT DISTINCT FROM source.street_number
       AND building.sector IS NOT DISTINCT FROM source.sector
       AND building.year_built IS NOT DISTINCT FROM source.year_built
       AND building.risk_class IS NOT DISTINCT FROM source.risk_class`,
    [JSON.stringify(updates)],
  )
}

async function main() {
  const reset = process.argv.includes('--reset')
  const records = parse(fs.readFileSync(CSV_PATH, 'utf8'), {
    columns: true,
    bom: true,
    relax_column_count: true,
    skip_empty_lines: true,
  })
  const rows = records.map(toRow).filter(Boolean)

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('LOCK TABLE risk_buildings IN SHARE ROW EXCLUSIVE MODE')
    const { rows: existing } = await client.query(
      'SELECT COUNT(*)::int AS count FROM risk_buildings'
    )
    if (existing[0].count > 0 && !reset) {
      const { rowCount } = await backfillAssessmentYears(client, rows)
      await client.query('COMMIT')
      console.log(`Backfilled ${rowCount} assessment years, preserving existing buildings and coordinates.`)
      return
    }

    if (reset) await client.query('TRUNCATE risk_buildings RESTART IDENTITY')

    for (const row of rows) {
      await client.query(
        `INSERT INTO risk_buildings
           (street, street_number, sector, year_built, risk_class, geocode_address_short,
            assessment_year, imported_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)`,
        row
      )
    }
    await client.query('COMMIT')
    console.log(`Imported ${rows.length} of ${records.length} CSV records.`)
  } catch (error) {
    await client.query('ROLLBACK')
    console.error('Import failed:', error)
    process.exitCode = 1
  } finally {
    client.release()
    await pool.end()
  }
}

if (require.main === module) main()

module.exports = { toRow, backfillAssessmentYears }
