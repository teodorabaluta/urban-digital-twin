const express = require('express')
const cors = require('cors')
require('dotenv').config()

const riskZonesRoutes = require('./routes/riskZones')
const analyticsRoutes = require('./routes/analytics')

const simulationsRoutes = require('./routes/simulations')

const app = express()

app.use(cors())
app.use(express.json())
app.use('/api/simulations', simulationsRoutes)

app.get('/', (req, res) => {
  res.json({
    message: 'Urban Digital Twin API',
  })
})

app.use('/api/risk-buildings', riskZonesRoutes)
app.use('/api', analyticsRoutes)

const PORT = process.env.PORT || 5000

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`)
})