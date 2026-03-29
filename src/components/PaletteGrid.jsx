import { useState, memo } from 'react';
import HueRamp from './HueRamp.jsx';

const MemoHueRamp = memo(HueRamp);

export default function PaletteGrid({ hues, globalSatCurve, globalHueCurve, onUpdateHue, onRemoveHue, onDuplicateHue, onRemovePin, onAddStep, onRemoveStep, onHideStep, onAddHue, onAddHueFromHexes, onSelectSwatch, selectedKey, cvdMode, backgroundY }) {
  const [hexInput, setHexInput] = useState('');

  function handleSubmitHexes(e) {
    e.preventDefault();
    if (!hexInput.trim()) {
      onAddHue();
      return;
    }
    onAddHueFromHexes(hexInput);
    setHexInput('');
  }

  return (
    <div className="palette-grid">
      {hues.map((hueConfig) => (
        <MemoHueRamp
          key={hueConfig.id}
          hueId={hueConfig.id}
          hueConfig={hueConfig}
          globalSatCurve={globalSatCurve}
          globalHueCurve={globalHueCurve}
          onUpdateHue={onUpdateHue}
          onRemoveHue={onRemoveHue}
          onDuplicateHue={onDuplicateHue}
          onRemovePin={onRemovePin}
          onAddStep={onAddStep}
          onRemoveStep={onRemoveStep}
          onHideStep={onHideStep}
          canRemove={hues.length > 1}
          onSelectSwatch={onSelectSwatch}
          selectedKey={selectedKey}
          cvdMode={cvdMode}
          backgroundY={backgroundY}
        />
      ))}
      <form className="add-hue-form" onSubmit={handleSubmitHexes}>
        <input
          type="text"
          className="add-hue-input"
          value={hexInput}
          onChange={(e) => setHexInput(e.target.value)}
          placeholder="#e63946, #457b9d, #1d3557, ..."
        />
        <button type="submit" className="add-hue-btn">
          {hexInput.trim() ? '+ Add from colors' : '+ Add hue'}
        </button>
      </form>
    </div>
  );
}
