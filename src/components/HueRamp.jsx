import { useMemo, useState } from 'react';
import { generatePalette, generateSwatch, mergePinsIntoPalette, applyOverrides } from '../color/palette.js';
import { monotoneCubic, SAT_PRESETS, HUE_PRESETS } from '../color/spline.js';
import HueControls from './HueControls.jsx';
import CurveEditor from './CurveEditor.jsx';
import Swatch from './Swatch.jsx';

export default function HueRamp({ hueId, hueConfig, globalSatCurve, globalHueCurve, onUpdateHue, onRemoveHue, onDuplicateHue, onRemovePin, onAddStep, onRemoveStep, onHideStep, canRemove, onSelectSwatch, selectedKey, cvdMode, backgroundY }) {
  const [stepValue, setStepValue] = useState('');
  const [stepError, setStepError] = useState(false);

  const effectiveSatCurve = hueConfig.satCurve ?? globalSatCurve;
  const effectiveHueCurve = hueConfig.hueCurve ?? globalHueCurve;
  const hasCustomCurves = hueConfig.satCurve !== null || hueConfig.hueCurve !== null;

  // Custom curves: saturation curve is absolute (saturation=1).
  // Default curves: saturation curve is a multiplier against the slider value.
  const effectiveSaturation = hasCustomCurves ? 1 : hueConfig.saturation;

  const satEval = useMemo(() => monotoneCubic(effectiveSatCurve.points), [effectiveSatCurve.points]);
  const hueEval = useMemo(() => monotoneCubic(effectiveHueCurve.points), [effectiveHueCurve.points]);

  const palette = useMemo(
    () => generatePalette(hueConfig.hue, effectiveSaturation, satEval, hueEval, hueConfig.hueRange, backgroundY),
    [hueConfig.hue, effectiveSaturation, satEval, hueEval, hueConfig.hueRange, backgroundY],
  );

  const removed = hueConfig.removedSteps || [];

  const merged = useMemo(() => {
    const filtered = palette.filter((s) => !removed.includes(s.scale));
    const withPins = mergePinsIntoPalette(filtered, hueConfig.pins);
    const stepSwatches = (hueConfig.steps || []).map((scale) => ({
      ...generateSwatch(hueConfig.hue, effectiveSaturation, scale, satEval, hueEval, hueConfig.hueRange, backgroundY),
      customStep: true,
    }));
    const sorted = [...withPins, ...stepSwatches].sort((a, b) => a.scale - b.scale);
    return applyOverrides(sorted, hueConfig.overrides);
  }, [palette, removed, hueConfig.pins, hueConfig.steps, hueConfig.hue, effectiveSaturation, satEval, hueEval, hueConfig.hueRange, hueConfig.overrides, backgroundY]);

  function handleAddStep(e) {
    e.preventDefault();
    const val = parseInt(stepValue);
    if (!isNaN(val) && val >= 0 && val <= 1000) {
      onAddStep(hueId, val);
      setStepValue('');
      setStepError(false);
    } else if (stepValue.trim()) {
      setStepError(true);
    }
  }

  function switchToDefault() {
    if (hasCustomCurves) {
      onUpdateHue(hueId, { satCurve: null, hueCurve: null });
    }
  }

  function switchToCustom() {
    if (!hasCustomCurves) {
      // Scale the default sat curve points by the current slider saturation
      // so the palette doesn't visually change on toggle.
      const sat = hueConfig.saturation;
      onUpdateHue(hueId, {
        satCurve: {
          preset: null,
          points: effectiveSatCurve.points.map((p) => ({ x: p.x, y: Math.min(1, p.y * sat) })),
        },
        hueCurve: { preset: effectiveHueCurve.preset, points: effectiveHueCurve.points.map((p) => ({ ...p })) },
      });
    }
  }

  return (
    <div className="hue-ramp">
      <div className={`swatch-row${cvdMode && cvdMode !== 'none' ? ` swatch-row--${cvdMode}` : ''}`}>
        {merged.map((swatch, i) => {
          const prev = i > 0 ? merged[i - 1].scale : 0;
          const next = i < merged.length - 1 ? merged[i + 1].scale : 1000;
          const left = i === 0 ? 0 : (prev + swatch.scale) / 2;
          const right = i === merged.length - 1 ? 1000 : (swatch.scale + next) / 2;
          const weight = right - left;
          const swatchKey = `${hueConfig.id}-${swatch.scale}-${swatch.pinId || ''}`;
          return (
            <Swatch
              key={swatch.pinned ? `pin-${swatch.pinId}` : swatch.customStep ? `step-${swatch.scale}` : swatch.scale}
              {...swatch}
              weight={weight}
              selected={selectedKey === swatchKey}
              onSelect={(data) => onSelectSwatch({ hueId, ...data, allSwatches: merged })}
              removeLabel={swatch.pinned ? 'Remove pin' : swatch.customStep ? 'Remove step' : 'Hide step'}
              onRemove={
                swatch.pinned ? () => onRemovePin(hueId, swatch.pinId) :
                swatch.customStep ? () => onRemoveStep(hueId, swatch.scale) :
                () => onHideStep(hueId, swatch.scale)
              }
            />
          );
        })}
      </div>
      <div className="hue-ramp-controls">
        <HueControls
          hue={hueConfig.hue}
          saturation={hueConfig.saturation}
          name={hueConfig.name}
          onHueChange={(val) => onUpdateHue(hueId, { hue: val })}
          onSaturationChange={(val) => onUpdateHue(hueId, { saturation: val })}
          onNameChange={(val) => onUpdateHue(hueId, { name: val })}
          onRemove={() => onRemoveHue(hueId)}
          onDuplicate={() => onDuplicateHue(hueId)}
          canRemove={canRemove}
          hideSaturation={hasCustomCurves}
        />
        <form className="step-input" onSubmit={handleAddStep}>
          <input
            type="number"
            min="0"
            max="1000"
            value={stepValue}
            onChange={(e) => { setStepValue(e.target.value); setStepError(false); }}
            placeholder="+ step"
            className={`step-input-field${stepError ? ' step-input-field--error' : ''}`}
          />
        </form>
      </div>
      <details className="hue-ramp-curves">
        <summary className="hue-ramp-curves-title">Curves</summary>
        <div className="curve-toggle-group">
          <button
            className={`curve-toggle-btn${!hasCustomCurves ? ' active' : ''}`}
            onClick={switchToDefault}
          >
            Default curves
          </button>
          <button
            className={`curve-toggle-btn${hasCustomCurves ? ' active' : ''}`}
            onClick={switchToCustom}
          >
            Custom curves
          </button>
        </div>
        {hasCustomCurves && (
          <>
            <div className="curve-copy-actions">
              <button
                className="curve-copy-btn"
                onClick={() => {
                  navigator.clipboard.writeText(JSON.stringify({
                    satCurve: hueConfig.satCurve,
                    hueCurve: hueConfig.hueCurve,
                    hueRange: hueConfig.hueRange,
                  }));
                }}
              >
                Copy curves
              </button>
              <button
                className="curve-copy-btn"
                onClick={async () => {
                  try {
                    const text = await navigator.clipboard.readText();
                    const data = JSON.parse(text);
                    if (data.satCurve && data.hueCurve) {
                      onUpdateHue(hueId, { satCurve: data.satCurve, hueCurve: data.hueCurve, hueRange: data.hueRange ?? hueConfig.hueRange });
                    }
                  } catch { /* ignore invalid clipboard */ }
                }}
              >
                Paste curves
              </button>
            </div>
            <CurveEditor
              points={hueConfig.satCurve.points}
              onChange={(pts) => onUpdateHue(hueId, { satCurve: { preset: null, points: pts } })}
              preset={hueConfig.satCurve.preset}
              onPresetChange={(key) => {
                if (key && SAT_PRESETS[key]) {
                  onUpdateHue(hueId, { satCurve: { preset: key, points: SAT_PRESETS[key].map((p) => ({ ...p })) } });
                }
              }}
              presets={SAT_PRESETS}
              yMin={0}
              yMax={1}
              label="Saturation"
            />
            <CurveEditor
              points={hueConfig.hueCurve.points}
              onChange={(pts) => onUpdateHue(hueId, { hueCurve: { preset: null, points: pts } })}
              preset={hueConfig.hueCurve.preset}
              onPresetChange={(key) => {
                if (key && HUE_PRESETS[key]) {
                  onUpdateHue(hueId, { hueCurve: { preset: key, points: HUE_PRESETS[key].map((p) => ({ ...p })) } });
                }
              }}
              presets={HUE_PRESETS}
              yMin={-1}
              yMax={1}
              label="Hue offset"
              rangeValue={hueConfig.hueRange}
              onRangeChange={(val) => onUpdateHue(hueId, { hueRange: val })}
            />
          </>
        )}
      </details>
    </div>
  );
}
