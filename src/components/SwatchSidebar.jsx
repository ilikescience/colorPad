import { useState, useMemo, useEffect } from 'react';
import { converter, formatHex, clampRgb, filterDeficiencyProt, filterDeficiencyDeuter, filterDeficiencyTrit } from 'culori';
import { rgbLuminance, wcagContrast } from '../color/math.js';

const toRgb = converter('rgb');

function actualLuminance(sw) {
  return rgbLuminance(sw.rgb.r / 255, sw.rgb.g / 255, sw.rgb.b / 255);
}

const CVD_FILTERS = {
  deutan: filterDeficiencyDeuter(1.0),
  protan: filterDeficiencyProt(1.0),
  tritan: filterDeficiencyTrit(1.0),
};

const CVD_LABELS = {
  deutan: 'Deuteranopia',
  protan: 'Protanopia',
  tritan: 'Tritanopia',
};

export default function SwatchSidebar({ swatch, onOverride, onRemoveOverride, onClose, cvdMode }) {
  const { hueId, scale, pinned, hasOverride, allSwatches } = swatch;

  const [h, setH] = useState(swatch.okhsl.h);
  const [s, setS] = useState(swatch.okhsl.s * 100);
  const [l, setL] = useState(swatch.okhsl.l * 100);

  useEffect(() => {
    setH(swatch.okhsl.h);
    setS(swatch.okhsl.s * 100);
    setL(swatch.okhsl.l * 100);
  }, [swatch.hueId, swatch.scale, swatch.pinId]);

  const computed = useMemo(() => {
    const okhsl = { mode: 'okhsl', h, s: s / 100, l: l / 100 };
    const rgb = clampRgb(toRgb(okhsl));
    const hex = formatHex(rgb);
    const Y = rgbLuminance(rgb.r, rgb.g, rgb.b);
    const filter = cvdMode && cvdMode !== 'none' ? CVD_FILTERS[cvdMode] : null;
    const simHex = filter ? formatHex(clampRgb(filter(rgb))) : hex;
    return { hex, luminance: Y, simHex };
  }, [h, s, l, cvdMode]);

  const contrastPairs = useMemo(() => {
    if (!allSwatches) return {};
    const result = {};

    // Closest swatch at scale >= selected + 500
    let above = null;
    for (const sw of allSwatches) {
      if (sw.scale >= scale + 500) {
        if (!above || sw.scale < above.scale) above = sw;
      }
    }
    if (above) {
      result.above = { ...above, contrast: wcagContrast(computed.luminance, actualLuminance(above)) };
    }

    // Closest swatch at scale <= selected - 500
    let below = null;
    for (const sw of allSwatches) {
      if (sw.scale <= scale - 500) {
        if (!below || sw.scale > below.scale) below = sw;
      }
    }
    if (below) {
      result.below = { ...below, contrast: wcagContrast(computed.luminance, actualLuminance(below)) };
    }

    return result;
  }, [allSwatches, scale, computed.luminance]);

  function applyOverrideFromLocal(hVal, sVal, lVal) {
    if (!pinned) onOverride(hueId, scale, { h: hVal, s: sVal / 100, l: lVal / 100 });
  }

  function handleH(e) {
    const val = parseFloat(e.target.value);
    if (isNaN(val)) return;
    setH(val);
    applyOverrideFromLocal(val, s, l);
  }

  function handleS(e) {
    const val = parseFloat(e.target.value);
    if (isNaN(val)) return;
    setS(val);
    applyOverrideFromLocal(h, val, l);
  }

  function handleL(e) {
    const val = parseFloat(e.target.value);
    if (isNaN(val)) return;
    setL(val);
    applyOverrideFromLocal(h, s, val);
  }

  function handleCopy() {
    navigator.clipboard.writeText(computed.hex);
  }

  const fg = computed.luminance > 0.18 ? '#000' : '#fff';

  return (
    <div className="swatch-sidebar">
      <div className="swatch-sidebar-header">
        <span className="swatch-sidebar-title">{scale}</span>
        <button className="swatch-sidebar-close" onClick={onClose}>&times;</button>
      </div>
      <div
        className="swatch-sidebar-preview"
        style={{ backgroundColor: computed.simHex, color: fg }}
        onClick={handleCopy}
      >
        <span className="swatch-sidebar-hex">{computed.hex}</span>
      </div>
      {cvdMode && cvdMode !== 'none' && (
        <div className="swatch-sidebar-cvd-label">Simulated: {CVD_LABELS[cvdMode]}</div>
      )}
      <div className="swatch-sidebar-fields">
        <label className="swatch-sidebar-field">
          <span className="swatch-sidebar-field-label">H</span>
          <input type="number" min="0" max="360" step="1" value={Math.round(h)} onChange={handleH} disabled={pinned} />
          <span className="swatch-sidebar-field-unit">&deg;</span>
        </label>
        <label className="swatch-sidebar-field">
          <span className="swatch-sidebar-field-label">S</span>
          <input type="number" min="0" max="100" step="1" value={Math.round(s)} onChange={handleS} disabled={pinned} />
          <span className="swatch-sidebar-field-unit">%</span>
        </label>
        <label className="swatch-sidebar-field">
          <span className="swatch-sidebar-field-label">L</span>
          <input type="number" min="0" max="100" step="1" value={Math.round(l)} onChange={handleL} disabled={pinned} />
          <span className="swatch-sidebar-field-unit">%</span>
        </label>
      </div>
      {(contrastPairs.above || contrastPairs.below) && (
        <div className="swatch-sidebar-contrast">
          <span className="swatch-sidebar-section-title">Contrast</span>
          {contrastPairs.above && (
            <ContrastRow label={`vs ${contrastPairs.above.scale}`} pair={contrastPairs.above} />
          )}
          {contrastPairs.below && (
            <ContrastRow label={`vs ${contrastPairs.below.scale}`} pair={contrastPairs.below} />
          )}
        </div>
      )}
      <div className="swatch-sidebar-actions">
        <button className="swatch-sidebar-btn" onClick={handleCopy}>Copy hex</button>
        {hasOverride && !pinned && (
          <button className="swatch-sidebar-btn" onClick={() => onRemoveOverride(hueId, scale)}>Reset</button>
        )}
      </div>
    </div>
  );
}

function ContrastRow({ label, pair }) {
  const pass = pair.contrast >= 4.5;
  const fg = pair.luminance > 0.18 ? '#000' : '#fff';
  return (
    <div className="swatch-sidebar-contrast-pair">
      <div className="swatch-sidebar-contrast-swatch" style={{ backgroundColor: pair.hex, color: fg }}>
        {pair.scale}
      </div>
      <div className="swatch-sidebar-contrast-info">
        <span className="swatch-sidebar-contrast-label">{label}</span>
        <span className={`swatch-sidebar-contrast-ratio ${pass ? 'pass' : 'fail'}`}>
          {pair.contrast.toFixed(2)}:1 {pass ? 'AA' : ''}
        </span>
      </div>
    </div>
  );
}
