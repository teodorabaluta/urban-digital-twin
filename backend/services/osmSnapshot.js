const { readFile } = require('node:fs/promises')
const { join } = require('node:path')

async function readOsmSnapshot(name, directory = process.env.OSM_SNAPSHOT_DIR) {
  if (!directory) return null
  let contents
  try {
    contents = await readFile(join(directory, `${name}.json`), 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
  const { elements, sourceDate } = JSON.parse(contents)
  if (!Array.isArray(elements) || !elements.length || !Number.isFinite(Date.parse(sourceDate))) {
    throw new Error(`Invalid OpenStreetMap snapshot for ${name}`)
  }
  return { elements, sourceDate, snapshot: true }
}

module.exports = { readOsmSnapshot }
