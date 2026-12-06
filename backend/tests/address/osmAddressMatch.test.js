const test = require('node:test')
const assert = require('node:assert/strict')
const { matchAddresses } = require('../../scripts/risk-buildings/matchOsmAddresses')

const boundary = {
  type: 'Polygon', coordinates: [[[26, 44.4], [26.2, 44.4], [26.2, 44.5], [26, 44.5], [26, 44.4]]],
}
const building = (id, street_number) => ({ id, street: 'Strada Exemplului', street_number })
const address = (number, lon) => ({ street: 'Str. Exemplului', number, lat: 44.43, lon })

test('matches only unique exact addresses within the city boundary', () => {
  const first = building(1, '12 A (corp A)')
  const { matches, ambiguous } = matchAddresses(
    [first, building(2, '12'), building(3, '12–14'), building(4, '20'), building(5, '22')],
    [address('12a', 26.1), address('12A', 26.1001), address('20', 26.1), address('20', 26.15), address('22', 26.3)],
    boundary,
  )
  assert.deepEqual(matches, [{ ...first, lat: 44.43, lon: 26.1 }])
  assert.equal(ambiguous, 1)
})
