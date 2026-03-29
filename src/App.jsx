import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';
import { Tooltip } from '@base-ui/react/tooltip';
import PaletteGrid from './components/PaletteGrid.jsx';
import HexInput from './components/HexInput.jsx';
import CurveEditor from './components/CurveEditor.jsx';
import SwatchSidebar from './components/SwatchSidebar.jsx';
import ImportDialog from './components/ImportDialog.jsx';
import { generatePalette, generateSwatch, applyOverrides, huesToDTCG, huesToCSS, huesToTailwind, parseHexToHueData, findMatchingHue, parseDTCGImport } from './color/palette.js';
import { monotoneCubic, SAT_PRESETS, HUE_PRESETS } from './color/spline.js';
import { fitImportedGroup } from './color/curveFit.js';
import { hexToLuminance } from './color/math.js';
import { parse as parseColor, formatHex, clampRgb, converter } from 'culori';

const toRgb = converter('rgb');

let nextId = 1;

const DEFAULT_SAT_CURVE = { preset: 'parabolic', points: SAT_PRESETS.parabolic.map((p) => ({ ...p })) };
const DEFAULT_HUE_CURVE = { preset: 'flat', points: HUE_PRESETS.flat.map((p) => ({ ...p })) };

function createHue(hue = 220, saturation = 0.8, overrides) {
  return { id: nextId++, hue, saturation, name: '', pins: [], steps: [], removedSteps: [], overrides: {}, satCurve: null, hueCurve: null, hueRange: 30, ...overrides };
}

function createPin(hex, scaleOverride, Yb = 1) {
  const data = parseHexToHueData(hex, Yb);
  if (!data) return null;
  const scale = scaleOverride ?? data.scale;
  return {
    id: crypto.randomUUID(),
    hex: data.hex,
    scale: Math.max(0, Math.min(1000, scale)),
    okhsl: data.okhsl,
    rgb: data.rgb,
    luminance: data.luminance,
  };
}

const STATE_VERSION = 4;

function encodeCurvePoints(points) {
  return points.map((p) => [Math.round(p.x * 100), Math.round(p.y * 100)]);
}

function encodeHueCurvePoints(points) {
  return points.map((p) => [Math.round(p.x * 100), Math.round((p.y + 1) * 50)]);
}

function decodeCurvePoints(arr) {
  return arr.map(([x, y]) => ({ x: x / 100, y: y / 100 }));
}

function decodeHueCurvePoints(arr) {
  return arr.map(([x, y]) => ({ x: x / 100, y: y / 50 - 1 }));
}

function detectPreset(points, presets) {
  for (const [key, presetPoints] of Object.entries(presets)) {
    if (points.length !== presetPoints.length) continue;
    const match = points.every((p, i) =>
      Math.abs(p.x - presetPoints[i].x) < 0.005 && Math.abs(p.y - presetPoints[i].y) < 0.005
    );
    if (match) return key;
  }
  return null;
}

function encodeState(hues, globalSatCurve, globalHueCurve) {
  const payload = {
    v: STATE_VERSION,
    g: {
      sc: encodeCurvePoints(globalSatCurve.points),
      hc: encodeHueCurvePoints(globalHueCurve.points),
    },
    d: hues.map((h) => {
      const obj = { h: Math.round(h.hue), s: Math.round(h.saturation * 100) };
      if (h.name) obj.n = h.name;
      if (h.pins?.length) obj.p = h.pins.map((pin) => pin.hex.slice(1));
      if (h.steps?.length) obj.t = h.steps;
      if (h.removedSteps?.length) obj.r = h.removedSteps;
      if (h.satCurve) obj.sc = encodeCurvePoints(h.satCurve.points);
      if (h.hueCurve) obj.hc = encodeHueCurvePoints(h.hueCurve.points);
      if (h.hueRange !== 30) obj.hr = h.hueRange;
      const ov = Object.entries(h.overrides || {});
      if (ov.length) obj.o = ov.map(([sc, v]) => [+sc, Math.round(v.h), Math.round(v.s * 100), Math.round(v.l * 100)]);
      return obj;
    }),
  };
  return compressToEncodedURIComponent(JSON.stringify(payload));
}

const migrators = {
  1: (payload) => ({ ...payload, v: 2 }),
  2: (payload) => ({
    v: 3,
    g: {
      sc: [[0, 0], [25, 75], [50, 100], [75, 75], [100, 0]],
      hc: [[0, 50], [100, 50]],
    },
    d: payload.d,
  }),
  3: (payload) => ({ ...payload, v: 4 }),
};

function decodeState(hash) {
  if (!hash) return null;
  try {
    const json = decompressFromEncodedURIComponent(hash);
    if (!json) return null;
    let payload = JSON.parse(json);

    if (Array.isArray(payload)) {
      payload = { v: 1, d: payload };
    }

    for (let v = payload.v; v < STATE_VERSION; v++) {
      if (migrators[v]) payload = migrators[v](payload);
    }

    const data = payload.d;
    if (!Array.isArray(data) || !data.length) return null;

    // Decode global curves
    const globalSatCurve = payload.g?.sc
      ? { points: decodeCurvePoints(payload.g.sc), preset: detectPreset(decodeCurvePoints(payload.g.sc), SAT_PRESETS) }
      : { ...DEFAULT_SAT_CURVE, points: DEFAULT_SAT_CURVE.points.map((p) => ({ ...p })) };
    const globalHueCurve = payload.g?.hc
      ? { points: decodeHueCurvePoints(payload.g.hc), preset: detectPreset(decodeHueCurvePoints(payload.g.hc), HUE_PRESETS) }
      : { ...DEFAULT_HUE_CURVE, points: DEFAULT_HUE_CURVE.points.map((p) => ({ ...p })) };

    const hues = data.map((d) => {
      const pins = (d.p || []).map((hex) => {
        const info = parseHexToHueData('#' + hex);
        if (!info) return null;
        return { id: crypto.randomUUID(), hex: info.hex, scale: info.scale, okhsl: info.okhsl, rgb: info.rgb, luminance: info.luminance };
      }).filter(Boolean);

      let satCurve = null;
      if (d.sc) {
        const pts = decodeCurvePoints(d.sc);
        satCurve = { points: pts, preset: detectPreset(pts, SAT_PRESETS) };
      }
      let hueCurve = null;
      if (d.hc) {
        const pts = decodeHueCurvePoints(d.hc);
        hueCurve = { points: pts, preset: detectPreset(pts, HUE_PRESETS) };
      }

      const overrides = {};
      if (d.o) {
        for (const [sc, oh, os, ol] of d.o) {
          overrides[sc] = { h: oh, s: os / 100, l: ol / 100 };
        }
      }

      return {
        id: nextId++,
        hue: d.h,
        saturation: d.s / 100,
        name: d.n || '',
        pins,
        steps: d.t || [],
        removedSteps: d.r || [],
        overrides,
        satCurve,
        hueCurve,
        hueRange: d.hr ?? 30,
      };
    });

    return { hues, globalSatCurve, globalHueCurve };
  } catch { return null; }
}

function initState() {
  const decoded = decodeState(location.hash.slice(1));
  if (decoded) return decoded;
  return {
    hues: [createHue()],
    globalSatCurve: { ...DEFAULT_SAT_CURVE, points: DEFAULT_SAT_CURVE.points.map((p) => ({ ...p })) },
    globalHueCurve: { ...DEFAULT_HUE_CURVE, points: DEFAULT_HUE_CURVE.points.map((p) => ({ ...p })) },
  };
}

const MAX_UNDO = 100;

function useUndoState(init) {
  const [state, setRaw] = useState(init);
  const past = useRef([]);
  const future = useRef([]);
  const batchStart = useRef(null);
  const timer = useRef(null);

  const setState = useCallback((updater) => {
    setRaw((prev) => {
      if (batchStart.current === null) batchStart.current = prev;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (batchStart.current !== null) {
          past.current.push(batchStart.current);
          if (past.current.length > MAX_UNDO) past.current.shift();
          batchStart.current = null;
          future.current.length = 0;
        }
      }, 300);
      return typeof updater === 'function' ? updater(prev) : updater;
    });
  }, []);

  const undo = useCallback(() => {
    clearTimeout(timer.current);
    setRaw((current) => {
      if (batchStart.current !== null) {
        past.current.push(batchStart.current);
        batchStart.current = null;
        future.current.length = 0;
      }
      if (past.current.length === 0) return current;
      future.current.push(current);
      return past.current.pop();
    });
  }, []);

  const redo = useCallback(() => {
    clearTimeout(timer.current);
    batchStart.current = null;
    setRaw((current) => {
      if (future.current.length === 0) return current;
      past.current.push(current);
      return future.current.pop();
    });
  }, []);

  return [state, setState, undo, redo];
}

export default function App() {
  const [{ hues, globalSatCurve, globalHueCurve }, setState, undo, redo] = useUndoState(initState);

  useEffect(() => {
    function handleKeyDown(e) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undo, redo]);

  const setHues = useCallback((updater) => {
    setState((prev) => ({
      ...prev,
      hues: typeof updater === 'function' ? updater(prev.hues) : updater,
    }));
  }, [setState]);

  const setGlobalSatCurve = useCallback((curve) => {
    setState((prev) => ({ ...prev, globalSatCurve: curve }));
  }, [setState]);

  const setGlobalHueCurve = useCallback((curve) => {
    setState((prev) => ({ ...prev, globalHueCurve: curve }));
  }, [setState]);

  useEffect(() => {
    history.replaceState(null, '', '#' + encodeState(hues, globalSatCurve, globalHueCurve));
  }, [hues, globalSatCurve, globalHueCurve]);

  const [previewBg, setPreviewBg] = useState(null);

  const backgroundY = useMemo(() => {
    if (!previewBg) return 1;
    return hexToLuminance(previewBg) ?? 1;
  }, [previewBg]);

  const pageBgHex = useMemo(() => {
    if (!previewBg) return null;
    const c = parseColor(previewBg);
    return c ? formatHex(clampRgb(toRgb(c))) : null;
  }, [previewBg]);
  const pageFg = backgroundY > 0.18 ? '#000' : '#fff';
  const pageFgMuted = backgroundY > 0.18 ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.45)';

  const addHue = useCallback(() => {
    setHues((prev) => [...prev, createHue(Math.round(Math.random() * 360))]);
  }, [setHues]);

  const addHueFromHexes = useCallback((hexList) => {
    const tokens = hexList
      .split(',')
      .map((s) => s.trim().replace(/^#?/, '#'))
      .filter((s) => s.length >= 4)
      .map((hex) => ({ key: '', hex, scaleFromKey: null }));
    if (tokens.length === 0) return;

    const fit = fitImportedGroup(tokens, backgroundY);
    if (!fit) return;

    setHues((prev) => [...prev, createHue(fit.hue, 1, {
      satCurve: fit.satCurve,
      hueCurve: fit.hueCurve,
      hueRange: fit.hueRange,
    })]);
  }, [setHues]);

  const removeHue = useCallback((id) => {
    setHues((prev) => prev.filter((h) => h.id !== id));
    setSelectionId((prev) => prev?.hueId === id ? null : prev);
  }, [setHues]);

  const duplicateHue = useCallback((id) => {
    setHues((prev) => {
      const idx = prev.findIndex((h) => h.id === id);
      if (idx === -1) return prev;
      const src = prev[idx];
      const copy = {
        ...src,
        id: nextId++,
        name: src.name ? `${src.name} copy` : '',
        pins: src.pins.map((p) => ({ ...p, id: crypto.randomUUID() })),
        steps: [...src.steps],
        removedSteps: [...src.removedSteps],
        overrides: Object.fromEntries(Object.entries(src.overrides || {}).map(([k, v]) => [k, { ...v }])),
        satCurve: src.satCurve ? { preset: src.satCurve.preset, points: src.satCurve.points.map((p) => ({ ...p })) } : null,
        hueCurve: src.hueCurve ? { preset: src.hueCurve.preset, points: src.hueCurve.points.map((p) => ({ ...p })) } : null,
      };
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  }, [setHues]);

  const updateHue = useCallback((id, updated) => {
    setHues((prev) => prev.map((h) => (h.id === id ? { ...h, ...updated } : h)));
  }, [setHues]);

  const addPin = useCallback((hex) => {
    const pin = createPin(hex, undefined, backgroundY);
    if (!pin) return;
    setHues((prev) => {
      const match = findMatchingHue(prev, pin.hex, pin.scale, globalSatCurve, globalHueCurve, backgroundY);
      if (match) {
        return prev.map((h) =>
          h.id === match.id ? { ...h, pins: [...h.pins, pin] } : h
        );
      }
      return [...prev, createHue(Math.round(pin.okhsl.h), pin.okhsl.s, { pins: [pin] })];
    });
  }, [globalSatCurve, globalHueCurve, backgroundY, setHues]);

  const removePin = useCallback((hueId, pinId) => {
    setHues((prev) => prev.map((h) =>
      h.id === hueId ? { ...h, pins: h.pins.filter((p) => p.id !== pinId) } : h
    ));
  }, [setHues]);

  const addStep = useCallback((hueId, scale) => {
    setHues((prev) => prev.map((h) =>
      h.id === hueId ? { ...h, steps: [...h.steps, scale] } : h
    ));
  }, [setHues]);

  const removeStep = useCallback((hueId, scale) => {
    setHues((prev) => prev.map((h) => {
      if (h.id !== hueId) return h;
      const idx = h.steps.indexOf(scale);
      if (idx === -1) return h;
      const next = [...h.steps];
      next.splice(idx, 1);
      return { ...h, steps: next };
    }));
  }, [setHues]);

  const hideStep = useCallback((hueId, scale) => {
    setHues((prev) => prev.map((h) =>
      h.id === hueId ? { ...h, removedSteps: [...h.removedSteps, scale] } : h
    ));
  }, [setHues]);

  // Selection stores only the identity; live data is derived below
  const [selectionId, setSelectionId] = useState(null);

  const selectSwatch = useCallback((swatchData) => {
    setSelectionId((prev) => {
      if (prev && prev.hueId === swatchData.hueId && prev.scale === swatchData.scale && prev.pinId === swatchData.pinId) {
        return null;
      }
      return { hueId: swatchData.hueId, scale: swatchData.scale, pinId: swatchData.pinId, allSwatches: swatchData.allSwatches };
    });
  }, []);

  const closeSidebar = useCallback(() => {
    setSelectionId(null);
  }, []);

  const setOverride = useCallback((hueId, scale, okhsl) => {
    setHues((prev) => prev.map((h) =>
      h.id === hueId ? { ...h, overrides: { ...(h.overrides || {}), [scale]: okhsl } } : h
    ));
  }, [setHues]);

  const removeOverride = useCallback((hueId, scale) => {
    setHues((prev) => prev.map((h) => {
      if (h.id !== hueId) return h;
      const { [scale]: _, ...rest } = h.overrides || {};
      return { ...h, overrides: rest };
    }));
    setSelectionId(null);
  }, [setHues]);

  const selectedKey = selectionId ? `${selectionId.hueId}-${selectionId.scale}-${selectionId.pinId || ''}` : null;

  // Derive live swatch data from current hues so sidebar never shows stale colors
  const selectedSwatch = useMemo(() => {
    if (!selectionId) return null;
    const { hueId, scale, pinId } = selectionId;
    const hueConfig = hues.find((h) => h.id === hueId);
    if (!hueConfig) return null;

    // If it's a pin, find it directly
    if (pinId) {
      const pin = hueConfig.pins.find((p) => p.id === pinId);
      if (!pin) return null;
      return { hueId, scale: Math.round(pin.scale), pinId, hex: pin.hex, okhsl: pin.okhsl, luminance: pin.luminance, pinned: true, customStep: false, hasOverride: false, allSwatches: selectionId.allSwatches };
    }

    // Regenerate the swatch from current hue state
    const effectiveSatCurve = hueConfig.satCurve ?? globalSatCurve;
    const effectiveHueCurve = hueConfig.hueCurve ?? globalHueCurve;
    const hasCustom = hueConfig.satCurve !== null;
    const sat = hasCustom ? 1 : hueConfig.saturation;
    const satEval = monotoneCubic(effectiveSatCurve.points);
    const hueEval = monotoneCubic(effectiveHueCurve.points);
    const sw = generateSwatch(hueConfig.hue, sat, scale, satEval, hueEval, hueConfig.hueRange, backgroundY);

    // Apply override if present
    const ov = hueConfig.overrides?.[scale];
    const overridden = ov ? applyOverrides([sw], { [scale]: ov })[0] : sw;

    const parsed = parseHexToHueData(overridden.hex, backgroundY);
    const okhsl = parsed ? parsed.okhsl : { h: 0, s: 0, l: 0 };
    const isCustomStep = hueConfig.steps.includes(scale);

    return { hueId, scale, hex: overridden.hex, okhsl, luminance: overridden.luminance, pinned: false, pinId: null, customStep: isCustomStep, hasOverride: !!ov, allSwatches: selectionId.allSwatches };
  }, [selectionId, hues, globalSatCurve, globalHueCurve, backgroundY]);

  const [pendingImport, setPendingImport] = useState(null);

  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        if (pendingImport) setPendingImport(null);
        else if (selectionId) setSelectionId(null);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectionId, pendingImport]);

  // Build evaluator pairs lazily (only for export, not on every render)
  function buildEvalPairs() {
    return hues.map((h) => {
      const hasCustom = h.satCurve !== null;
      const satCurve = h.satCurve ?? globalSatCurve;
      const hueCurve = h.hueCurve ?? globalHueCurve;
      return {
        satEval: monotoneCubic(satCurve.points),
        hueEval: monotoneCubic(hueCurve.points),
        saturation: hasCustom ? 1 : h.saturation,
        hueRange: h.hueRange,
      };
    });
  }

  const fileInputRef = useRef(null);
  const [importError, setImportError] = useState(null);
  const [cvdMode, setCvdMode] = useState('none');

  const importAsPins = useCallback((groups) => {
    const newHues = groups.map(({ name, tokens }) => {
      const pins = tokens
        .map(({ hex, scaleFromKey }) => createPin(hex, scaleFromKey ?? undefined, backgroundY))
        .filter(Boolean);
      if (pins.length === 0) return null;

      const midPin = pins.reduce((best, p) =>
        Math.abs(p.scale - 500) < Math.abs(best.scale - 500) ? p : best
      );

      return createHue(Math.round(midPin.okhsl.h), midPin.okhsl.s, { name, pins });
    }).filter(Boolean);

    if (newHues.length) {
      setHues((prev) => [...prev, ...newHues]);
    }
  }, [setHues]);

  const importWithCurveFit = useCallback((groups) => {
    const newHues = groups.map(({ name, tokens }) => {
      const fit = fitImportedGroup(tokens, backgroundY);
      if (!fit) return null;
      return createHue(fit.hue, 1, {
        name,
        satCurve: fit.satCurve,
        hueCurve: fit.hueCurve,
        hueRange: fit.hueRange,
      });
    }).filter(Boolean);

    if (newHues.length) {
      setHues((prev) => [...prev, ...newHues]);
    }
  }, [setHues]);

  const handleFileImport = useCallback((e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const json = JSON.parse(ev.target.result);
        const groups = parseDTCGImport(json);
        if (groups.length) {
          setPendingImport(groups);
          setImportError(null);
        } else {
          setImportError('No color groups found');
          setTimeout(() => setImportError(null), 3000);
        }
      } catch {
        setImportError('Invalid JSON file');
        setTimeout(() => setImportError(null), 3000);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }, []);

  function downloadFile(content, filename, type = 'application/json') {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  const [exportOpen, setExportOpen] = useState(false);

  function handleExport(format) {
    setExportOpen(false);
    const ep = buildEvalPairs();
    const palettes = hues.map((h, i) =>
      generatePalette(h.hue, ep[i].saturation, ep[i].satEval, ep[i].hueEval, ep[i].hueRange, backgroundY)
    );
    if (format === 'dtcg') {
      downloadFile(JSON.stringify(huesToDTCG(hues, palettes, ep, backgroundY), null, 2), 'tokens.json');
    } else if (format === 'css') {
      downloadFile(huesToCSS(hues, palettes, ep, backgroundY), 'tokens.css', 'text/css');
    } else if (format === 'tailwind') {
      downloadFile(JSON.stringify(huesToTailwind(hues, palettes, ep, backgroundY), null, 2), 'tailwind.colors.json');
    }
  }

  const pendingFitResults = useMemo(() => {
    if (!pendingImport) return null;
    return pendingImport.map(({ tokens }) => fitImportedGroup(tokens, backgroundY));
  }, [pendingImport]);

  return (
    <Tooltip.Provider>
      <div className="app" style={pageBgHex ? { '--page-bg': pageBgHex, '--page-fg': pageFg, '--page-fg-muted': pageFgMuted } : undefined}>
        <header className="app-header">
          <h1>colorPad</h1>
          <p className="app-subtitle">
            Build palettes where scale numbers encode contrast ratios.
            Any two swatches 500+ apart meet WCAG AA (4.5:1).
          </p>
          <div className="app-header-actions">
            <HexInput onAddPin={addPin} />
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              style={{ display: 'none' }}
              onChange={handleFileImport}
            />
            <button className="export-btn" onClick={() => fileInputRef.current?.click()}>
              Import tokens
            </button>
            {importError && <span className="import-error">{importError}</span>}
            <div className="export-menu-wrap">
              <button className="export-btn" onClick={() => setExportOpen((v) => !v)}>
                Export tokens
              </button>
              {exportOpen && (
                <div className="export-menu">
                  <button onClick={() => handleExport('dtcg')}>DTCG tokens (.json)</button>
                  <button onClick={() => handleExport('css')}>CSS variables (.css)</button>
                  <button onClick={() => handleExport('tailwind')}>Tailwind config (.json)</button>
                </div>
              )}
            </div>
            <input
              type="text"
              className="preview-bg-input"
              placeholder="Preview bg"
              value={previewBg ?? ''}
              onChange={(e) => {
                const v = e.target.value.trim();
                setPreviewBg(v || null);
              }}
            />
            <select className="preview-select" value={cvdMode} onChange={(e) => setCvdMode(e.target.value)}>
              <option value="none">Normal vision</option>
              <option value="deutan">Deuteranopia</option>
              <option value="protan">Protanopia</option>
              <option value="tritan">Tritanopia</option>
            </select>
          </div>
        </header>
        <details className="global-curves">
          <summary className="global-curves-title">Default curves</summary>
          <CurveEditor
            points={globalSatCurve.points}
            onChange={(pts) => setGlobalSatCurve({ preset: null, points: pts })}
            preset={globalSatCurve.preset}
            onPresetChange={(key) => {
              if (key && SAT_PRESETS[key]) {
                setGlobalSatCurve({ preset: key, points: SAT_PRESETS[key].map((p) => ({ ...p })) });
              }
            }}
            presets={SAT_PRESETS}
            yMin={0}
            yMax={1}
            label="Saturation"
          />
          <CurveEditor
            points={globalHueCurve.points}
            onChange={(pts) => setGlobalHueCurve({ preset: null, points: pts })}
            preset={globalHueCurve.preset}
            onPresetChange={(key) => {
              if (key && HUE_PRESETS[key]) {
                setGlobalHueCurve({ preset: key, points: HUE_PRESETS[key].map((p) => ({ ...p })) });
              }
            }}
            presets={HUE_PRESETS}
            yMin={-1}
            yMax={1}
            label="Hue offset"
          />
        </details>
        <main>
          <PaletteGrid
            hues={hues}
            globalSatCurve={globalSatCurve}
            globalHueCurve={globalHueCurve}
            onUpdateHue={updateHue}
            onRemoveHue={removeHue}
            onDuplicateHue={duplicateHue}
            onRemovePin={removePin}
            onAddStep={addStep}
            onRemoveStep={removeStep}
            onHideStep={hideStep}
            onAddHue={addHue}
            onAddHueFromHexes={addHueFromHexes}
            onSelectSwatch={selectSwatch}
            selectedKey={selectedKey}
            cvdMode={cvdMode}
            backgroundY={backgroundY}
          />
        </main>
      </div>
      {selectedSwatch && (
        <SwatchSidebar
          key={`${selectedSwatch.hueId}-${selectedSwatch.scale}-${selectedSwatch.pinId || ''}`}
          swatch={selectedSwatch}
          onOverride={setOverride}
          onRemoveOverride={removeOverride}
          onClose={closeSidebar}
          cvdMode={cvdMode}
        />
      )}
      {pendingImport && (
        <ImportDialog
          groups={pendingImport}
          fitResults={pendingFitResults}
          onImportPins={() => { importAsPins(pendingImport); setPendingImport(null); }}
          onImportFit={() => { importWithCurveFit(pendingImport); setPendingImport(null); }}
          onCancel={() => setPendingImport(null)}
        />
      )}
    </Tooltip.Provider>
  );
}
