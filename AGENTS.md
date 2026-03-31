# colorPad

Accessible color palette builder. Scale numbers (0–1000) encode WCAG contrast ratios — any two swatches 500+ apart meet WCAG AA (4.5:1).

## Quick start

```
npm install
npm run dev      # Vite dev server with debug API
npm run build    # Production build to dist/
```

## Architecture

Single-page React 19 app. No router, no server — just Vite + React.

### Source layout

```
src/
  color/
    math.js          # Core math: contrastRatio, foregroundLuminance, luminanceToScale, rgbLuminance, wcagContrast, hexToLuminance, srgbToLinear, yToOkhslLightness
    palette.js       # Palette generation (with binary-search luminance solver), pin/step parsing, hue matching, DTCG/CSS/Tailwind export
    spline.js        # Monotone cubic Hermite interpolation (Fritsch-Carlson) + curve presets
    curveFit.js      # Curve fitting for token import: greedy iterative thinning with fit quality measurement
    api.js           # Pure-function API for LLM/programmatic access (generateScale, fitScale, checkContrast, exportScales)
    debug-api.js     # Vite plugin mounting /api/* endpoints for validation
  components/
    PaletteGrid.jsx  # Vertical stack of MemoHueRamps + hex-input "Add hue" form
    HueRamp.jsx      # Single ramp: swatch row + controls + curve editors + copy/paste curves
    HueControls.jsx  # Name input + hue/saturation sliders (Base UI Slider)
    CurveEditor.jsx  # SVG spline editor with drag, keyboard nav, add/remove points, presets
    Swatch.jsx       # Single color swatch with hide/remove distinction
    SwatchSidebar.jsx # Fixed right panel: live OKHsl editing, contrast readout, CVD simulation, override controls
    HexInput.jsx     # Hex input with culori validation and error feedback
    ImportDialog.jsx # Modal for DTCG import: "pins" vs "fit curves" with quality indicator
  App.jsx            # Root state, URL persistence, global curves, background Yb, export menu, all CRUD
  App.css            # All styles (single file, dark theme)
  main.jsx           # Entry point
mcp-server.js        # MCP server exposing colorPad API for LLM tool use
```

### Key dependencies

- **culori** — color space conversions (OKHsl, OKLab, sRGB), CVD simulation filters, Delta E. Use `converter()`, `parse()`, `formatHex()`, `clampRgb()`.
- **@base-ui/react** — headless Slider and Tooltip components.
- **lz-string** — URL state compression via `compressToEncodedURIComponent`.
- **@terrazzo/cli + @terrazzo/plugin-css** — optional DTCG token → CSS build (`npx tz build`).

### Data model

All state lives in `App.jsx`. Top-level state is `{ hues, globalSatCurve, globalHueCurve }`:

```js
// Global curve (applies to all ramps by default)
{ preset: 'parabolic' | 'linear' | 'flat' | null, points: [{x, y}, ...] }

// Per-hue config
{
  id: number,
  hue: number,          // 0–360
  saturation: number,   // 0–1
  name: string,         // user-editable, used in export keys
  pins: [               // arbitrary colors snapped to this ramp
    { id, hex, scale, okhsl: {h,s,l}, rgb: {r,g,b}, luminance }
  ],
  steps: [number],       // arbitrary scale values (0–1000), colors generated from ramp hue/sat
  removedSteps: [number], // standard steps (0,50,...,1000) hidden by the user
  overrides: { [scale]: {h, s, l} }, // OKHsl overrides for generated swatches (keeps scale, changes color)
  satCurve: null | curve, // null = inherit global, otherwise per-ramp override
  hueCurve: null | curve, // null = inherit global, otherwise per-ramp override
  hueRange: number,       // max hue offset in degrees (default 30)
}
```

**Curves** control how saturation and hue vary across the scale range. `preset` is cosmetic (highlights the matching button). Selecting a preset replaces points via `onPresetChange` only (not `onChange`). Manual drags set `preset: null`.

**Resolution:** `effectiveSatCurve = hueConfig.satCurve ?? globalSatCurve`. When `satCurve !== null`, base saturation is forced to 1 (the curve IS the absolute saturation).

**Pins** are fixed colors (hex doesn't change when sliders move). **Steps** are generated colors that update with hue/saturation/curves. **Removed steps** hide standard generated swatches from the ramp and export. **Overrides** change a generated swatch's color while keeping its scale; they are persisted in URL state and included in all exports.

**Background color** (`previewBg` → `backgroundY`) is part of the actual palette model, not cosmetic. It flows through all generation, export, pin placement, and curve fitting. Scale 0 always matches the background; scale 1000 is maximally contrasting.

### Color math

The scale system is built on a single exponential: `contrastRatio(scale) = e^(3.04 * scale/1000)`, where 3.04 ≈ ln(21) maps scale 1000 to the WCAG maximum contrast ratio of 21:1.

- `foregroundLuminance(scale, Yb)` — target CIE Y for a given scale on background Yb. Light backgrounds (Yb > 0.18) produce darker foregrounds; dark backgrounds produce lighter foregrounds.
- `luminanceToScale(Y, Yb)` — algebraic inverse, handles both light and dark backgrounds.
- `solveOkhslLightness(targetY, h, s)` — **binary search** (16 iterations) finding the OKHsl L that produces exact target CIE Y for a given hue and saturation. Required because OKHsl L is perceptual, not radiometric — a gray and a chromatic color at the same L have different CIE Y. This guarantees exact WCAG contrast ratios for all colors.
- `rgbLuminance(r, g, b)` — WCAG relative luminance from linear RGB (0–1).
- `wcagContrast(Y1, Y2)` — WCAG contrast ratio from two luminance values.
- `hexToLuminance(hex)` — hex string → CIE Y luminance.

### Curve fitting (`curveFit.js`)

`fitCurveToPoints(targets, maxPoints, maxError)` — greedy iterative thinning. Starts with all target points, iteratively removes the interior point whose removal causes the least max error (measured via `monotoneCubic` evaluation at all targets). Stops when ≤ maxPoints or error threshold exceeded.

`fitImportedGroup(tokens, Yb)` — full pipeline: parse tokens to OKHsl, compute base hue (saturation-weighted circular mean), derive hue range, fit saturation and hue curves, measure fit quality as max Delta E.

### Export formats

All export functions apply overrides before output:

- **DTCG** (`huesToDTCG`) — structured `$value` with colorSpace, components, hex
- **CSS** (`huesToCSS`) — `:root { --{name}-{scale}: {hex}; }`
- **Tailwind** (`huesToTailwind`) — `{ theme: { extend: { colors: { name: { scale: hex } } } } }`

### MCP server

`mcp-server.js` exposes 4 tools for LLM integration:

- `generate_scale` — create palette from hue/saturation/background
- `fit_scale` — derive palette from existing hex colors
- `check_contrast` — WCAG contrast between two colors
- `export_scales` — export as CSS/Tailwind/DTCG

Configure: `{ "command": "node", "args": ["/path/to/colorPad/mcp-server.js"] }`

### Programmatic API (`api.js`)

Pure functions, JSON in/out, no React dependency:

```js
import { generateScale, fitScale, checkContrast, exportScales } from './src/color/api.js';
```

### URL state

Versioned payload (currently v4), compressed via lz-string. Short keys: `h`=hue, `s`=saturation (0–100), `n`=name, `p`=pin hexes (no #), `t`=custom steps, `r`=removed steps, `o`=overrides `[scale, h, s*100, l*100]`, `g`=global curves, `sc`=sat curve, `hc`=hue curve, `hr`=hue range.

**When changing the state shape**, bump `STATE_VERSION` in App.jsx and add a migration function to the `migrators` object keyed by the old version number.

### Selection model

The sidebar stores only the selection identity (`hueId`, `scale`, `pinId`). Live swatch data is derived via `useMemo` from current `hues` state, so the sidebar always reflects the latest palette — it never operates on stale snapshots.

### Debug API (dev only)

- `GET /api/contrastRatio?scale=500`
- `GET /api/foregroundLuminance?scale=500&Yb=1`
- `GET /api/luminanceToScale?Y=0.18`
- `GET /api/palette?hue=220&saturation=0.8`
- `GET /api/validate` — runs all math checks, returns pass/fail

## Conventions

- No TypeScript — plain JSX.
- All styles in `App.css` — no CSS modules, no CSS-in-JS.
- Prefer native APIs and culori over additional dependencies.
- Color math belongs in `math.js`, palette/export logic in `palette.js`, spline math in `spline.js`, curve fitting in `curveFit.js`, UI in components.
- State flows down from App.jsx via props. No context, no state management library.
- `backgroundY` must be passed through the entire chain: generation, export, pin creation, curve fitting, hue matching. Never default to white silently.
- HueRamp receives stable callback refs (`onUpdateHue`, `onRemoveHue`, etc.) plus `hueId`, and calls them as `callback(hueId, ...)`. This enables `React.memo` to prevent unnecessary re-renders.
- CurveEditor presets use `onPresetChange` only (not `onChange`) to avoid self-overwriting the preset state.
- Overrides are included in all export paths via `applyOverrides`.
- Hue matching uses circular distance for chromatic colors and a saturation threshold (< 0.05) for neutrals.
