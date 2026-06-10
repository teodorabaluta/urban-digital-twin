const express = require('express')
const router = express.Router()
const pool = require('../config/db')

const EPICENTERS = {
  bucharest: {
    name: 'București',
    latitude: 44.4268,
    longitude: 26.1025,
  },
  vrancea: {
    name: 'Vrancea',
    latitude: 45.7,
    longitude: 26.6,
  },
}

function normalizeText(value = '') {
  return String(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeRiskClass(riskClass = '') {
  const text = normalizeText(riskClass)

  if (
    text.includes('incadrare in categorie de urgenta') ||
    text.includes('incadrare in categoria de urgenta') ||
    text.includes('u2')
  ) {
    return 'HIGH'
  }

  if (text.includes('rsiii') || text.includes('rsiv')) {
    return 'LOW'
  }

  if (text.includes('rsii')) {
    return 'MEDIUM'
  }

  if (text.includes('rsi')) {
    return 'HIGH'
  }

  if (
    text.includes('neincadrat') ||
    text.includes('consolidat') ||
    text.includes('consolidate')
  ) {
    return 'SAFE'
  }

  return 'UNKNOWN'
}

function getDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371

  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))

  return R * c
}

function getBuildingAgeFactor(yearBuilt) {
    const year = Number(String(yearBuilt).slice(0, 4))
  
    if (!year || Number.isNaN(year)) return 0.6
    if (year < 1940) return 1.2
    if (year < 1977) return 0.9
    if (year < 1990) return 0.6
    return 0.35
  }
  
  function getRiskFactor(risk) {
    switch (risk) {
      case 'HIGH':
        return 1.4
      case 'MEDIUM':
        return 1.0
      case 'LOW':
        return 0.6
      case 'SAFE':
        return 0.25
      default:
        return 0.4
    }
  }
  
  function getImpactLevel(riskClass, magnitude, distanceKm, yearBuilt) {
    const risk = normalizeRiskClass(riskClass)
  
    const distanceFactor = Math.min(distanceKm / 180, 2.5)
    const localIntensity = Math.max(magnitude - distanceFactor, 0)
  
    const riskFactor = getRiskFactor(risk)
    const ageFactor = getBuildingAgeFactor(yearBuilt)
  
    const damageIndex = localIntensity * riskFactor * ageFactor
  
    if (damageIndex >= 10) return 'critical'
    if (damageIndex >= 7) return 'high'
    if (damageIndex >= 4) return 'moderate'
    return 'low'
  }

function getImpactWeight(impactLevel) {
  switch (impactLevel) {
    case 'critical':
      return 1
    case 'high':
      return 0.75
    case 'moderate':
      return 0.45
    case 'low':
      return 0.15
    default:
      return 0
  }
}

function generateRiskAssessment(summary, buildings) {
    const criticalBuildings = buildings.filter((b) => b.impact_level === 'critical')
    const highBuildings = buildings.filter((b) => b.impact_level === 'high')
  
    const sectorCounts = {}
  
    criticalBuildings.forEach((building) => {
      const sector = building.sector || 'Necunoscut'
      sectorCounts[sector] = (sectorCounts[sector] || 0) + 1
    })
  
    const mostAffectedSectors = Object.entries(sectorCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
  
    const oldCriticalBuildings = criticalBuildings.filter((building) => {
      const year = Number(String(building.year_built).slice(0, 4))
      return year && year < 1940
    })
  
    const recommendationLevel =
      summary.impactScore >= 75
        ? 'ridicat'
        : summary.impactScore >= 45
          ? 'mediu'
          : 'redus'
  
    return {
      title: `Evaluare AI pentru cutremur M${summary.magnitude}`,
      riskLevel: recommendationLevel,
      text: `Simularea indică un nivel de impact ${recommendationLevel} pentru București, în scenariul unui cutremur cu epicentrul în ${summary.epicenter}. Au fost identificate ${summary.critical} clădiri cu impact critic și ${summary.high} clădiri cu afectare ridicată. O parte importantă dintre clădirile critice sunt construcții vechi, realizate înainte de 1940, ceea ce crește vulnerabilitatea urbană.`,
      mostAffectedSectors,
      recommendations: [
        'Prioritizarea clădirilor cu impact critic pentru inspecții tehnice rapide.',
        'Concentrarea intervențiilor în sectoarele cu cele mai multe clădiri critice.',
        'Corelarea rezultatelor cu rutele de evacuare și accesul echipajelor de urgență.',
        'Actualizarea bazei de date cu informații despre structură, regim de înălțime și stare de conservare.',
      ],
      oldCriticalBuildings: oldCriticalBuildings.length,
    }
  }

router.post('/earthquake', async (req, res) => {
  try {
    const magnitude = Number(req.body.magnitude || 7.0)
    const epicenterKey = req.body.epicenter || 'vrancea'
    const epicenter = EPICENTERS[epicenterKey] || EPICENTERS.vrancea

    if (Number.isNaN(magnitude) || magnitude < 1 || magnitude > 15) {
      return res.status(400).json({
        error: 'Invalid magnitude. Use a number between 1 and 15.',
      })
    }

    const result = await pool.query(`
      SELECT
        id,
        street,
        street_number,
        sector,
        year_built,
        risk_class,
        latitude,
        longitude
      FROM risk_buildings
      WHERE latitude IS NOT NULL
        AND longitude IS NOT NULL
    `)

    const buildings = result.rows.map((building) => {
      const normalizedRisk = normalizeRiskClass(building.risk_class)

      const distanceKm = getDistanceKm(
        epicenter.latitude,
        epicenter.longitude,
        Number(building.latitude),
        Number(building.longitude)
      )

      const impactLevel = getImpactLevel(
        building.risk_class,
        magnitude,
        distanceKm,
        building.year_built
      )

      return {
        ...building,
        normalized_risk: normalizedRisk,
        impact_level: impactLevel,
        distance_km: Math.round(distanceKm * 10) / 10,
      }
    })

    const summary = {
      magnitude,
      epicenter: epicenter.name,
      epicenterKey,
      total: buildings.length,
      critical: buildings.filter((b) => b.impact_level === 'critical').length,
      high: buildings.filter((b) => b.impact_level === 'high').length,
      moderate: buildings.filter((b) => b.impact_level === 'moderate').length,
      low: buildings.filter((b) => b.impact_level === 'low').length,
      unknown: buildings.filter((b) => b.impact_level === 'unknown').length,
    }

    const weightedImpact = buildings.reduce((sum, building) => {
      return sum + getImpactWeight(building.impact_level)
    }, 0)

    const impactScore = Math.round(
      (weightedImpact / Math.max(summary.total, 1)) * 100
    )

    const finalSummary = {
  ...summary,
  impactScore,
}

const assessment = generateRiskAssessment(finalSummary, buildings)

res.json({
  summary: finalSummary,
  assessment,
  
  buildings,
})

  } catch (error) {
    console.error('Simulation error:', error)
    res.status(500).json({ error: 'Simulation failed' })
  }
})

module.exports = router