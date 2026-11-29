function BuildingDetailsPanel({ selectedBuilding, onClose }) {
  if (!selectedBuilding) {
    return (
      <aside className="details-panel empty">
        <h2>Urban inspector</h2>
        <p>Select a building on the map to see its details.</p>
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
        <span>Seismic risk class</span>
        <strong>{selectedBuilding.risk_class || 'Unknown'}</strong>
      </div>

      <div className="details-grid">
        <div>
          <span>Year built</span>
          <strong>{selectedBuilding.year_built || 'N/A'}</strong>
        </div>
        <div>
          <span>Building ID</span>
          <strong>{selectedBuilding.id}</strong>
        </div>
      </div>

      <div className="details-note">
        This building is part of the AMCCRS dataset and is shown using the
        coordinates obtained through geocoding.
      </div>
    </aside>
  )
}

export default BuildingDetailsPanel
