const test = require('node:test')
const assert = require('node:assert/strict')
const { toRow, backfillAssessmentYears } = require('../../scripts/risk-buildings/importRiskBuildings')

test('reads the assessment year and backfills unambiguous buildings only', async () => {
  const record = {
    Adresa: 'Str. Lipscani',
    Nr: '23',
    Sector: '3',
    'Anul construirii': '1900',
    'Ultima incadrare in clasa de risc': 'RsI',
    'Anul Elaborarii Expertizei Tehnice': 'expertiză din 1994',
  }
  const row = toRow(record)
  assert.equal(row.at(-1), '1994')
  assert.equal(toRow({ ...record, 'Anul Elaborarii Expertizei Tehnice': '—' }).at(-1), null)
  let updates
  const client = {
    async query(sql, [payload]) {
      assert.match(sql, /building\.assessment_year IS NULL/)
      updates = JSON.parse(payload)
    },
  }
  await backfillAssessmentYears(client, [
    row,
    toRow({ ...record, Nr: '25' }),
    toRow({ ...record, Nr: '25', 'Anul Elaborarii Expertizei Tehnice': '2010' }),
  ])
  assert.deepEqual(updates.map(({ street_number, assessment_year }) => [street_number, assessment_year]), [['23', '1994']])
})
