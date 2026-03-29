#!/usr/bin/env node

/**
 * colorPad MCP Server
 *
 * Exposes colorPad's palette generation and curve-fitting as MCP tools
 * so any LLM can create accessible color scales.
 *
 * Usage:
 *   node mcp-server.js
 *
 * Configure in Claude Code settings or MCP client:
 *   { "command": "node", "args": ["/path/to/colorPad/mcp-server.js"] }
 */

import { generateScale, fitScale, checkContrast, exportScales } from './src/color/api.js';

const TOOLS = [
  {
    name: 'generate_scale',
    description: `Generate an accessible color scale from a hue and saturation. Scale numbers (0–1000) encode WCAG contrast ratios against the background — any two swatches 500+ apart meet WCAG AA (4.5:1). Scale 0 matches the background, scale 1000 is maximally contrasting.

Parameters:
- hue: Hue angle 0–360 (e.g. 220 for blue, 0 for red, 120 for green)
- saturation: Peak saturation 0–1 (default 0.8)
- name: Name for the scale (used in CSS/token export)
- background: Background hex color (default #ffffff). Dark backgrounds invert the scale.
- steps: Optional array of specific scale values to generate (default: all 21 standard steps)
- format: 'hex' (default), 'rgb', or 'full'`,
    inputSchema: {
      type: 'object',
      properties: {
        hue: { type: 'number', description: 'Hue angle 0–360' },
        saturation: { type: 'number', description: 'Peak saturation 0–1' },
        name: { type: 'string', description: 'Scale name' },
        background: { type: 'string', description: 'Background hex color' },
        steps: { type: 'array', items: { type: 'number' }, description: 'Specific scale values to generate' },
        format: { type: 'string', enum: ['hex', 'rgb', 'full'] },
      },
      required: ['hue'],
    },
  },
  {
    name: 'fit_scale',
    description: `Derive an accessible color scale from existing hex colors. Analyzes the input colors, computes their luminance-based scale positions, then fits saturation and hue offset curves to reproduce them and extrapolate to all standard steps (0, 50, 100, ..., 1000).

Returns the fitted scale with a quality metric (maxDeltaE) showing how closely the curves match the input colors. Also shows where each input color lands on the scale.

Use this when you have brand colors or a design system and want to generate a full accessible palette that includes those colors.`,
    inputSchema: {
      type: 'object',
      properties: {
        hexes: { type: 'array', items: { type: 'string' }, description: 'Array of hex colors to fit' },
        name: { type: 'string', description: 'Scale name' },
        background: { type: 'string', description: 'Background hex color' },
        format: { type: 'string', enum: ['hex', 'rgb', 'full'] },
      },
      required: ['hexes'],
    },
  },
  {
    name: 'check_contrast',
    description: 'Check the WCAG contrast ratio between two colors. Returns the ratio and whether it meets AA (4.5:1) and AAA (7:1) thresholds.',
    inputSchema: {
      type: 'object',
      properties: {
        hex1: { type: 'string', description: 'First hex color' },
        hex2: { type: 'string', description: 'Second hex color' },
      },
      required: ['hex1', 'hex2'],
    },
  },
  {
    name: 'export_scales',
    description: 'Export one or more color scales as CSS custom properties, Tailwind config, or DTCG design tokens.',
    inputSchema: {
      type: 'object',
      properties: {
        scales: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              hue: { type: 'number' },
              saturation: { type: 'number' },
              name: { type: 'string' },
            },
            required: ['hue'],
          },
          description: 'Array of scale definitions',
        },
        format: { type: 'string', enum: ['css', 'tailwind', 'dtcg'], description: 'Export format' },
      },
      required: ['scales'],
    },
  },
];

// ── MCP stdio transport ──

function send(msg) {
  const json = JSON.stringify(msg);
  process.stdout.write(`Content-Length: ${Buffer.byteLength(json)}\r\n\r\n${json}`);
}

function handleMessage(msg) {
  if (msg.method === 'initialize') {
    return send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'colorpad', version: '1.0.0' },
      },
    });
  }

  if (msg.method === 'notifications/initialized') return;

  if (msg.method === 'tools/list') {
    return send({ jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS } });
  }

  if (msg.method === 'tools/call') {
    const { name, arguments: args } = msg.params;
    let result;

    if (name === 'generate_scale') result = generateScale(args);
    else if (name === 'fit_scale') result = fitScale(args.hexes, args);
    else if (name === 'check_contrast') result = checkContrast(args.hex1, args.hex2);
    else if (name === 'export_scales') result = exportScales(args.scales, args.format);
    else result = { error: `Unknown tool: ${name}` };

    const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
    return send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        isError: !!result?.error,
        content: [{ type: 'text', text }],
      },
    });
  }

  if (msg.id != null) {
    send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } });
  }
}

// ── stdin parsing ──

let buffer = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (true) {
    const headerEnd = buffer.indexOf('\r\n\r\n');
    if (headerEnd === -1) break;
    const header = buffer.slice(0, headerEnd).toString();
    const match = header.match(/Content-Length:\s*(\d+)/i);
    if (!match) { buffer = buffer.slice(headerEnd + 4); continue; }
    const len = parseInt(match[1]);
    const bodyStart = headerEnd + 4;
    if (buffer.length < bodyStart + len) break;
    const body = buffer.slice(bodyStart, bodyStart + len).toString();
    buffer = buffer.slice(bodyStart + len);
    try { handleMessage(JSON.parse(body)); } catch (e) { process.stderr.write(`MCP error: ${e.message}\n`); }
  }
});
