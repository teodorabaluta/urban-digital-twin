const test = require('node:test')
const assert = require('node:assert/strict')
const {
  formatGeocodeAddress,
  normalizeNumber,
  normalizeStreet,
} = require('../../services/address')

test('strips house and building details accidentally stored in the street', () => {
  assert.equal(
    normalizeStreet('Strada BIBESCU VODA nr. 24; corp A; sector 4'),
    'Strada BIBESCU VODA',
  )
  assert.equal(
    normalizeStreet('Aleea SOLIDARITATIInr.5; bl.M 19'),
    'Aleea SOLIDARITATII',
  )
  assert.equal(
    formatGeocodeAddress({
      street: 'Strada BIBESCU VODA nr. 24; corp A; sector 4',
      number: '24 (corp A)',
      sector: 'Sector 4',
    }),
    'Strada BIBESCU VODA 24, Sector 4, București, România',
  )
  assert.equal(
    formatGeocodeAddress({
      street: 'Aleea SOLIDARITATIInr.5; bl.M 19',
      number: '5',
      sector: 'sector 3',
    }),
    'Aleea SOLIDARITATII 5, Sector 3, București, România',
  )
})

test('keeps the distinct George Murgoci addresses as separate house numbers', () => {
  assert.equal(normalizeStreet('Strada GEORGE MURGOCI'), 'Strada GEORGE MURGOCI')
  assert.equal(normalizeNumber('9 (corp A+B)'), '9')
  assert.equal(
    formatGeocodeAddress({
      street: 'Strada GEORGE MURGOCI',
      number: '9 (corp A+B)',
      sector: 'Sector 4',
    }),
    'Strada GEORGE MURGOCI 9, Sector 4, București, România',
  )
})
