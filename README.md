# colorPad

Accessible color palette builder. Scale numbers (0–1000) encode WCAG contrast ratios — any two swatches 500+ apart meet WCAG AA (4.5:1).

## Quick start

```
npm install
npm run dev        # Vite dev server
npm run build      # Production build
npm test           # Run test suite
```

## How it works

The scale system is built on a single exponential mapping scale values to contrast ratios: `e^(3.04 × scale/1000)`. A binary search on OKHsl lightness guarantees exact WCAG contrast ratios for every hue and saturation — not just grays.

- **Scale 0** matches the background color (contrast 1:1)
- **Scale 500** has ~4.57:1 contrast against the background
- **Scale 1000** has ~21:1 contrast (maximum)
- Any two swatches **500+ apart** meet WCAG AA (4.5:1)

Works on any background — light or dark. Dark backgrounds invert the scale direction.

## Features

- Generate palettes from hue/saturation with editable saturation and hue offset curves
- Import DTCG design tokens with curve fitting (greedy iterative thinning)
- Export to **CSS custom properties**, **Tailwind config**, and **DTCG tokens**
- Pin arbitrary colors at their contrast-correct scale positions
- Configurable background color with full math recalculation
- Color blindness simulation (deuteranopia, protanopia, tritanopia)
- Keyboard-accessible curve editor
- Undo/redo with URL state persistence

## MCP server

Exposes palette generation as tools for LLM integration:

```bash
node mcp-server.js           # stdio (for Claude Code)
node mcp-server.js --http    # HTTP on localhost:3001/mcp
```

**Tools:** `generate_scale`, `fit_scale`, `color_to_scale`, `check_contrast`, `export_scales`

Configure in `.mcp.json`:
```json
{
  "mcpServers": {
    "colorpad": {
      "command": "node",
      "args": ["/path/to/colorPad/mcp-server.js"]
    }
  }
}
```

## Programmatic API

```js
import { generateScale, fitScale, colorToScale, checkContrast, exportScales } from './src/color/api.js';

// Generate a blue scale on white background
generateScale({ hue: 220, saturation: 0.8, name: 'blue' });

// Fit brand colors into an accessible scale
fitScale(['#FF6B35', '#004E89', '#1A659E'], { name: 'brand' });

// Find where a color sits on the scale
colorToScale(['#3b82f6'], { background: '#ffffff' });
// → { colors: [{ hex: '#3b82f6', scale: 428, contrast: 3.68 }] }
```

## Tech stack

React 19, Vite, [culori](https://culorijs.org) for color math, [@base-ui/react](https://base-ui.com) for headless components, [lz-string](https://github.com/pieroxy/lz-string) for URL compression, [@modelcontextprotocol/sdk](https://modelcontextprotocol.io) for MCP.
