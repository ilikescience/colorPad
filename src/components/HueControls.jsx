import { Slider } from '@base-ui/react/slider';

export default function HueControls({ hue, saturation, name, onHueChange, onSaturationChange, onNameChange, onRemove, onDuplicate, canRemove, hideSaturation }) {
  return (
    <div className="hue-controls">
      <input
        className="hue-name-input"
        type="text"
        value={name}
        onChange={(e) => onNameChange(e.target.value)}
        placeholder={`hue-${Math.round(hue)}`}
      />
      <label className="slider-label">
        <span>Hue <strong>{Math.round(hue)}°</strong></span>
        <Slider.Root
          value={hue}
          onValueChange={(val) => onHueChange(val)}
          min={0}
          max={360}
          step={1}
        >
          <Slider.Control className="slider-control">
            <Slider.Track className="slider-track hue-track">
              <Slider.Thumb className="slider-thumb" />
            </Slider.Track>
          </Slider.Control>
        </Slider.Root>
      </label>

      {!hideSaturation && (
        <label className="slider-label">
          <span>Saturation <strong>{Math.round(saturation * 100)}%</strong></span>
          <Slider.Root
            value={saturation}
            onValueChange={(val) => onSaturationChange(val)}
            min={0}
            max={1}
            step={0.01}
          >
            <Slider.Control className="slider-control">
              <Slider.Track className="slider-track">
                <Slider.Indicator className="slider-indicator" />
                <Slider.Thumb className="slider-thumb" />
              </Slider.Track>
            </Slider.Control>
          </Slider.Root>
        </label>
      )}

      <button className="duplicate-btn" onClick={onDuplicate} aria-label="Duplicate hue">
        <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M4 4V1a1 1 0 011-1h10a1 1 0 011 1v10a1 1 0 01-1 1h-3v3a1 1 0 01-1 1H1a1 1 0 01-1-1V5a1 1 0 011-1h3zm2 0h5a1 1 0 011 1v5h2V2H6v2z"/></svg>
      </button>
      {canRemove && (
        <button className="remove-btn" onClick={onRemove} aria-label="Remove hue">
          &times;
        </button>
      )}
    </div>
  );
}
