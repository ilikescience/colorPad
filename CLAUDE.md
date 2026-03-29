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
    math.js          # Core math: contrastRatio, foregroundLuminance, luminanceToScale, rgbLuminance, srgbToLinear, yToOkhslLightness
    palette.js       # Palette generation, pin/step parsing, hue matching, DTCG/CSS/Tailwind export
    spline.js        # Monotone cubic Hermite interpolation + curve presets
    curveFit.js      # Curve fitting algorithm for token import (greedy iterative thinning)
    debug-api.js     # Vite plugin mounting /api/* endpoints for validation
  components/
    PaletteGrid.jsx  # Vertical stack of HueRamps + "Add hue" button
    HueRamp.jsx      # Single ramp: horizontal swatch row + controls below + curve editors
    HueControls.jsx  # Name input + hue/saturation sliders (Base UI Slider), horizontal layout
    CurveEditor.jsx  # SVG spline editor with drag, add/remove points, preset buttons
    Swatch.jsx       # Single color swatch, click to select/inspect
    SwatchSidebar.jsx # Fixed right panel: OKHsl editing, contrast readout, override controls
    HexInput.jsx     # Global hex input in header for pinning arbitrary colors (validates with culori)
    ImportDialog.jsx # Modal for DTCG import with "pins" vs "fit curves" options + quality indicator
  App.jsx            # Root state, URL persistence, global curves, pin/step/hue CRUD
  App.css            # All styles (single file)
  main.jsx           # Entry point
```

### Key dependencies

- **culori** — color space conversions (OKHsl, sRGB). Use `converter()`, `parse()`, `formatHex()`, `clampRgb()`.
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
  name: string,         // user-editable, used in DTCG export
  pins: [               // arbitrary colors snapped to this ramp
    { id, hex, scale, okhsl: {h,s,l}, rgb: {r,g,b}, luminance }
  ],
  steps: [number],       // arbitrary scale values (0–1000), colors generated from ramp hue/sat
  removedSteps: [number], // standard steps (0,50,...,1000) hidden by the user
  overrides: { [scale]: {h, s, l} }, // OKHsl overrides for generated swatches (keeps scale, changes color)
  satCurve: null | curve, // null = inherit global, otherwise per-ramp override
  hueCurve: null | curve, // null = inherit global, otherwise per-ramp override
}
```

**Curves** control how saturation and hue vary across the scale range. `preset` is cosmetic (highlights the matching button). Selecting a preset replaces points. Manual drags set `preset: null`.

**Resolution:** `effectiveSatCurve = hueConfig.satCurve ?? globalSatCurve`

**Pins** are fixed colors (hex doesn't change when sliders move). **Steps** are generated colors that update with hue/saturation/curves. **Removed steps** hide standard generated swatches from the ramp and DTCG export.

### Spline math (`spline.js`)

`monotoneCubic(points)` — Fritsch-Carlson monotone cubic Hermite interpolation. Takes sorted `[{x, y}, ...]` (min 2 points), returns a closure `(x) => y`. Clamps outside point range.

Presets:
- `SAT_PRESETS`: parabolic (approximates old `-4x²+4x`), linear, flat
- `HUE_PRESETS`: flat (no hue shift)

### Palette generation

`generatePalette(hue, saturation, satEval, hueEval, hueRange)` and `generateSwatch(...)` accept optional evaluator functions:
- `satEval(x)` — saturation multiplier at scale position x ∈ [0,1]. Default: parabolic.
- `hueEval(x)` — hue offset multiplier at x. Multiplied by `hueRange` (default 30°).

Evaluators are built from curve points via `monotoneCubic()` in `HueRamp.jsx` using `useMemo`.

### URL state

State is persisted in the URL hash via lz-string. Versioned payload (currently v4):

```json
{
  "v": 3,
  "g": {
    "sc": [[0,0],[25,75],[50,100],[75,75],[100,0]],
    "hc": [[0,50],[100,50]]
  },
  "d": [{ "h": 220, "s": 80, "n": "blue", "p": ["3b82f6"], "t": [437], "r": [150], "sc": null, "hc": null }]
}
```

Short keys: `h`=hue, `s`=saturation (0–100), `n`=name, `p`=pin hexes (no #), `t`=custom steps, `r`=removed steps, `o`=overrides (array of `[scale, h, s*100, l*100]`), `g`=global curves, `sc`=saturation curve, `hc`=hue curve.

Curve points are encoded as integer pairs `[x*100, y*100]`. Hue offset curves use `(y+1)*50` to map [-1,1] to [0,100]. Per-ramp `sc`/`hc` of `null` means inherit global.

**When changing the state shape**, bump `STATE_VERSION` in App.jsx and add a migration function to the `migrators` object keyed by the old version number.

### Color math

The scale system is built on a single exponential: `contrastRatio(scale) = e^(3.04 * scale/1000)`.

- `foregroundLuminance(scale, Yb)` — target CIE Y for a given scale on background Yb
- `luminanceToScale(Y, Yb)` — inverse of the above (used for pin placement)
- `yToOkhslLightness(Y)` — converts CIE Y to OKHsl lightness via sRGB gray
- `srgbToLinear(c)` — gamma decode for luminance calculation
- Saturation and hue offset follow user-editable spline curves (default: parabolic saturation, flat hue)

### DTCG export

Structured color values per the DTCG spec:

```json
{ "$value": { "colorSpace": "srgb", "components": [0.145, 0.388, 0.922], "hex": "#2563eb" } }
```

Group-level `$type: "color"` so children inherit it. Pins export as `{scale}-pin` with `$description`. Custom steps export as regular tokens at their scale number.

### Debug API (dev only)

Mounted by the Vite plugin in `debug-api.js`:

- `GET /api/contrastRatio?scale=500`
- `GET /api/foregroundLuminance?scale=500&Yb=1`
- `GET /api/yToOkhslLightness?Y=0.18`
- `GET /api/luminanceToScale?Y=0.18`
- `GET /api/parseHex?hex=%233b82f6`
- `GET /api/palette?hue=220&saturation=0.8`
- `GET /api/validate` — runs all math checks, returns pass/fail

## Conventions

- No TypeScript — plain JSX.
- All styles in `App.css` — no CSS modules, no CSS-in-JS.
- Prefer native APIs and culori over additional dependencies.
- Color math belongs in `math.js`, palette/export logic in `palette.js`, spline math in `spline.js`, UI in components.
- State flows down from App.jsx via props. No context, no state management library.
- Hue matching uses circular distance for chromatic colors and a saturation threshold (< 0.05) for neutrals.
- Layout is horizontal: swatches run left-to-right (light→dark), controls below each row.
