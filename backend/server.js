const express = require('express')
const cors = require('cors')
require('./config/env')

const riskZonesRoutes = require('./routes/riskZones')
const priorityZonesRoutes = require('./routes/priorityZones')
const analyticsRoutes = require('./routes/analytics')
const simulationsRoutes = require('./routes/simulations')
const trafficRoutes = require('./routes/traffic')
const environmentRoutes = require('./routes/environment')
const emergencyRoutes = require('./routes/emergency')
const assistantRoutes = require('./routes/assistant')

const app = express()

const allowedOrigins = (
  process.env.CORS_ORIGINS || 'http://localhost:8080,http://localhost:5173'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

app.disable('x-powered-by')
app.use(cors({ origin: allowedOrigins }))
app.use(express.json({ limit: '1mb' }))

app.get('/', (req, res) => {
  res.json({
    message: 'Urban Digital Twin API',
  })
})

app.get('/health', (req, res) => {
  res.json({ status: 'ok' })
})

app.use('/api/risk-buildings', riskZonesRoutes)
app.use('/api/risk-zones', priorityZonesRoutes)
app.use('/api/simulations', simulationsRoutes)
app.use('/api/traffic', trafficRoutes)
app.use('/api/environment', environmentRoutes)
app.use('/api/emergency', emergencyRoutes)
app.use('/api/assistant', assistantRoutes)
app.use('/api', analyticsRoutes)

const PORT = process.env.PORT || 5000

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`)
})
