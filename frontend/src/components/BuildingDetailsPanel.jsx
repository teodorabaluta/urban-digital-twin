function BuildingDetailsPanel({ selectedBuilding, onClose }) {
    if (!selectedBuilding) {
      return (
        <aside className="details-panel empty">
          <h2>Inspector urban</h2>
          <p>Selectează o clădire de pe hartă pentru a vedea detalii.</p>
        </aside>
      )
    }
  
    return (
      <aside className="details-panel">
        <button className="details-close" onClick={onClose}>
          ×
        </button>
  
        <h2>{selectedBuilding.street} {selectedBuilding.street_number}</h2>
        <p className="details-subtitle">{selectedBuilding.sector}</p>
  
        <div className="details-card danger">
          <span>Clasa de risc seismic</span>
          <strong>{selectedBuilding.risk_class || 'Necunoscut'}</strong>
        </div>
  
        <div className="details-grid">
          <div>
            <span>An construcție</span>
            <strong>{selectedBuilding.year_built || 'N/A'}</strong>
          </div>
          <div>
            <span>ID clădire</span>
            <strong>{selectedBuilding.id}</strong>
          </div>
        </div>
  
        <div className="details-note">
          Această clădire face parte din setul de date AMCCRS și este afișată pe
          baza coordonatelor obținute prin geocodare.
        </div>
      </aside>
    )
  }
  
  export default BuildingDetailsPanel