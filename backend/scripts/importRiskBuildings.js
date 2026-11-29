const fs = require('fs')
const path = require('path')
const { parse } = require('csv-parse/sync')
const pool = require('../config/db')

const CSV_PATH =
  process.env.CSV_PATH || path.join(__dirname, '../../data/RiscSeismic.csv')

const clean = (value) => (value || '').replace(/\s+/g, ' ').trim()

function normalizeStreet(raw) {
  // drop notes in parentheses, e.g. "Strada X (Hotel Y)"
  return clean(raw.replace(/\([^)]*\)?/g, ''))
}

function normalizeNumber(raw) {
  // keep the first number of ranges/lists, e.g. "19÷21 (corp A)" -> "19"
  const match = clean(raw).match(/^\d+\s?[A-Za-z]?(?![\dA-Za-z])/)
  return match ? match[0].replace(/\s/g, '') : clean(raw)
}

function normalizeSector(raw) {
  const match = clean(raw).match(/(\d)/)
  return match ? `Sector ${match[1]}` : null
}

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

  const address = [`${street} ${number}`.trim(), sector, 'București']
    .filter(Boolean)
    .join(', ')

  return [
    street,
    number,
    sector,
    normalizeYear(record['Anul construirii']),
    normalizeRiskClass(record['Ultima incadrare in clasa de risc']),
    address,
  ]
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
    const { rows: existing } = await client.query(
      'SELECT COUNT(*)::int AS count FROM risk_buildings'
    )
    if (existing[0].count > 0 && !reset) {
      console.log(
        `risk_buildings already has ${existing[0].count} rows. Use --reset to re-import.`
      )
      return
    }

    await client.query('BEGIN')
    if (reset) await client.query('TRUNCATE risk_buildings RESTART IDENTITY')

    for (const row of rows) {
      await client.query(
        `INSERT INTO risk_buildings
           (street, street_number, sector, year_built, risk_class, geocode_address_short)
         VALUES ($1, $2, $3, $4, $5, $6)`,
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

main()
