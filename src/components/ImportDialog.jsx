function qualityLabel(maxDeltaE) {
  if (maxDeltaE == null) return null;
  if (maxDeltaE < 1) return { text: 'Excellent fit', cls: 'pass' };
  if (maxDeltaE < 3) return { text: 'Good fit', cls: 'pass' };
  return { text: 'Approximate fit', cls: 'warn' };
}

export default function ImportDialog({ groups, fitResults, onImportPins, onImportFit, onCancel }) {
  const successfulFits = fitResults?.filter(Boolean) ?? [];
  const maxDE = successfulFits.length
    ? Math.max(...successfulFits.map((f) => f.maxDeltaE ?? 0))
    : null;
  const quality = qualityLabel(maxDE);

  return (
    <div className="import-overlay" onClick={onCancel}>
      <div className="import-dialog" onClick={(e) => e.stopPropagation()}>
        <h2 className="import-dialog-title">Import tokens</h2>
        <p className="import-dialog-subtitle">
          Found {groups.length} color {groups.length === 1 ? 'group' : 'groups'}:
        </p>
        <ul className="import-dialog-groups">
          {groups.map((g, i) => (
            <li key={i} className="import-dialog-group">
              <strong>{g.name}</strong>
              <span className="import-dialog-count">
                {g.tokens.length} {g.tokens.length === 1 ? 'color' : 'colors'}
              </span>
            </li>
          ))}
        </ul>
        <div className="import-dialog-options">
          <button className="import-dialog-btn" onClick={onImportPins}>
            <strong>Add as pins</strong>
            <span>Keep exact colors at their scale positions</span>
          </button>
          <button className="import-dialog-btn import-dialog-btn--primary" onClick={onImportFit}>
            <strong>Fit curves</strong>
            <span>Extrapolate to all standard steps</span>
            {quality && (
              <span className={`import-dialog-quality ${quality.cls}`}>{quality.text}</span>
            )}
          </button>
        </div>
        <button className="import-dialog-cancel" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
