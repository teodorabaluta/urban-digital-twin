const { Pool } = require('pg')
require('./env')

const pool = new Pool({
  user: process.env.DB_USER || 'postgres',
  host: process.env.DB_HOST || 'localhost',
  database: process.env.DB_NAME || 'urban_digital_twin',
  password: process.env.DB_PASSWORD,
  port: process.env.DB_PORT || 5432,
})

module.exports = pool
