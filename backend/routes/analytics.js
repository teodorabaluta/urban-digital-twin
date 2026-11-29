const express = require('express')
const router = express.Router()
const { callAi, postAi } = require('../services/aiClient')

router.get('/epicenters', async (req, res) => {
  try {
    res.json(await callAi('/epicenters'))
  } catch (error) {
    console.error('AI service error:', error)
    res.status(502).json({ error: 'AI service unavailable' })
  }
})

router.post('/risk-stats', async (req, res) => {
  const { risk_classes: riskClasses } = req.body

  if (!Array.isArray(riskClasses)) {
    return res.status(400).json({ error: 'risk_classes must be an array' })
  }

  try {
    res.json(await postAi('/stats/risk-classes', { risk_classes: riskClasses }))
  } catch (error) {
    console.error('AI service error:', error)
    res.status(502).json({ error: 'AI service unavailable' })
  }
})

module.exports = router
