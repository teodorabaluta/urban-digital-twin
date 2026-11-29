import { useLanguage } from '../languages/LanguageContext'
import DataProvenance from './DataProvenance'

function BuildingDetailsPanel({ selectedBuilding, onClose }) {
  const { t } = useLanguage()

  if (!selectedBuilding) {
    return (
      <aside className="details-panel empty">
        <h2>{t('details.inspector')}</h2>
        <p>{t('details.selectHint')}</p>
      </aside>
    )
  }

  return (
    <aside className="details-panel">
      <button className="details-close" onClick={onClose}>
        ×
      </button>

      <h2>
        {selectedBuilding.street} {selectedBuilding.street_number}
      </h2>
      <p className="details-subtitle">{selectedBuilding.sector}</p>

      <div className="details-card danger">
        <span>{t('details.riskClass')}</span>
        <strong>{selectedBuilding.risk_class || t('details.unknown')}</strong>
      </div>

      <div className="details-grid">
        <div>
          <span>{t('details.yearBuilt')}</span>
          <strong>{selectedBuilding.year_built || t('details.na')}</strong>
        </div>
        <div>
          <span>{t('details.buildingId')}</span>
          <strong>{selectedBuilding.id}</strong>
        </div>
      </div>

      <div className="details-note">{t('details.note')}</div>
      <DataProvenance
        source={selectedBuilding.source ?? 'AMCCRS'}
        type="technicalAssessment"
        rows={[
          ['assessmentYear', selectedBuilding.assessment_year],
          ['sourceUpdatedAt', selectedBuilding.source_updated_at, 'date'],
          ['importedAt', selectedBuilding.imported_at, 'date'],
        ]}
      />
    </aside>
  )
}

export default BuildingDetailsPanel
