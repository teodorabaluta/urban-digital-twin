const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()

function normalizeStreet(raw) {
  return clean(raw)
    .replace(/\([^)]*\)/g, ' ')
    // The source sometimes mixes the number and building notes into the street.
    .replace(/\s*(?:nr\.?|num(?:arul|ărul)?\.?)\s*\d.*$/i, '')
    .replace(/\s*(?:[,;]\s*)(?:corp(?:ul)?|bl(?:oc)?\.?|sector|sc(?:ara)?\.?|et(?:aj)?\.?|ap(?:artament)?\.?)\b.*$/i, '')
    .replace(/\s+sector\s*\d.*$/i, '')
    .replace(/[\s,;.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeNumber(raw) {
  const value = clean(raw)
  const match = value.match(/^(\d+\s*[A-Za-z]?)/)
  return match ? match[1].replace(/\s/g, '') : ''
}

function normalizeSector(raw) {
  const match = clean(raw).match(/(\d)/)
  return match ? `Sector ${match[1]}` : null
}

function formatGeocodeAddress({ street, number, sector, fallback }) {
  const normalizedStreet = normalizeStreet(street)
  if (!normalizedStreet) return clean(fallback)

  return [
    [normalizedStreet, normalizeNumber(number)].filter(Boolean).join(' '),
    normalizeSector(sector),
    'București',
    'România',
  ]
    .filter(Boolean)
    .join(', ')
}

module.exports = { formatGeocodeAddress, normalizeNumber, normalizeSector, normalizeStreet }
