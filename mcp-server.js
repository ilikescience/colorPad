#!/usr/bin/env node

/**
 * colorPad MCP Server
 *
 * Exposes colorPad's palette generation and curve-fitting as MCP tools.
 *
 * Usage:
 *   node mcp-server.js                # stdio transport (for Claude Code / local dev)
 *   node mcp-server.js --http         # HTTP transport on http://localhost:3001/mcp
 *   PORT=8080 node mcp-server.js --http
 *
 * Configure in .mcp.json:
 *   { "mcpServers": { "colorpad": { "command": "node", "args": ["/path/to/mcp-server.js"] } } }
 */

import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import process from 'node:process';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { generateScale, fitScale, checkContrast, exportScales, colorToScale } from './src/color/api.js';
import { hexToLuminance } from './src/color/math.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

const HEX_COLOR_SCHEMA = z
  .string()
  .refine((value) => hexToLuminance(value) !== null, 'Must be a valid hex color')
  .describe('Hex color');
const HUE_SCHEMA = z.number().finite().min(0).max(360).describe('Hue angle 0-360');
const SATURATION_SCHEMA = z.number().finite().min(0).max(1).describe('Peak saturation 0-1');
const STEP_SCHEMA = z.number().finite().min(0).max(1000).describe('Scale value 0-1000');
const SCALE_NAME_SCHEMA = z.string().trim().min(1).describe('Scale name');
const SCALE_DEFINITION_SCHEMA = z.object({
  hue: HUE_SCHEMA,
  saturation: SATURATION_SCHEMA.optional(),
  name: SCALE_NAME_SCHEMA.optional(),
  background: HEX_COLOR_SCHEMA.optional().describe('Background hex color'),
});
const EXPORT_SCALES_SCHEMA = z
  .array(SCALE_DEFINITION_SCHEMA)
  .min(1)
  .superRefine((scales, ctx) => {
    const seen = new Set();

    scales.forEach((scale, index) => {
      const name = scale.name || `hue-${Math.round(scale.hue)}`;
      if (seen.has(name)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Scale names must be unique; duplicate name "${name}" would overwrite export output`,
          path: [index, 'name'],
        });
        return;
      }
      seen.add(name);
    });
  })
  .describe('Array of scale definitions');

function createColorPadServer() {
  const server = new McpServer({
    name: 'colorpad',
    version: '1.0.0',
  });

  server.tool(
    'generate_scale',
    `Generate an accessible color scale from a hue and saturation. Scale numbers (0-1000) encode WCAG contrast ratios against the background — any two swatches 500+ apart meet WCAG AA (4.5:1). Scale 0 matches the background, scale 1000 is maximally contrasting.`,
    {
      hue: HUE_SCHEMA,
      saturation: SATURATION_SCHEMA.optional(),
      name: SCALE_NAME_SCHEMA.optional(),
      background: HEX_COLOR_SCHEMA.optional().describe('Background hex color'),
      steps: z.array(STEP_SCHEMA).min(1).optional().describe('Specific scale values to generate'),
      format: z.enum(['hex', 'rgb', 'full']).optional().describe('Output format'),
    },
    async (args) => {
      const result = generateScale(args);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !!result?.error };
    },
  );

  server.tool(
    'fit_scale',
    `Derive an accessible color scale from existing hex colors. Fits saturation and hue curves to reproduce the input colors and extrapolate to all standard steps. Use when you have brand colors and want a full accessible palette.`,
    {
      hexes: z.array(HEX_COLOR_SCHEMA).min(1).describe('Array of hex colors to fit'),
      name: SCALE_NAME_SCHEMA.optional(),
      background: HEX_COLOR_SCHEMA.optional().describe('Background hex color'),
      format: z.enum(['hex', 'rgb', 'full']).optional().describe('Output format'),
    },
    async (args) => {
      const result = fitScale(args.hexes, args);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !!result?.error };
    },
  );

  server.tool(
    'check_contrast',
    'Check the WCAG contrast ratio between two colors. Returns the ratio and whether it meets AA (4.5:1) and AAA (7:1) thresholds.',
    {
      hex1: HEX_COLOR_SCHEMA.describe('First hex color'),
      hex2: HEX_COLOR_SCHEMA.describe('Second hex color'),
    },
    async (args) => {
      const result = checkContrast(args.hex1, args.hex2);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !!result?.error };
    },
  );

  server.tool(
    'export_scales',
    'Export one or more color scales as CSS custom properties, Tailwind config, or DTCG design tokens.',
    {
      scales: EXPORT_SCALES_SCHEMA,
      format: z.enum(['css', 'tailwind', 'dtcg']).optional().describe('Export format'),
    },
    async (args) => {
      const result = exportScales(args.scales, args.format);
      const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
      return { content: [{ type: 'text', text }], isError: !!result?.error };
    },
  );

  server.tool(
    'color_to_scale',
    `Map hex colors to their scale positions (0–1000) against a background. This is the "pin" operation — given a color, find where it sits on the contrast scale. Returns the scale number, contrast ratio vs background, and OKHsl values for each color.`,
    {
      hexes: z.array(HEX_COLOR_SCHEMA).min(1).describe('Array of hex colors to map'),
      background: HEX_COLOR_SCHEMA.optional().describe('Background hex color'),
    },
    async (args) => {
      const result = colorToScale(args.hexes, args);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: !!result?.error };
    },
  );

  return server;
}

function readSessionIdHeader(req) {
  const header = req.headers['mcp-session-id'];
  return typeof header === 'string' && header.length > 0 ? header : null;
}

function sendPlainError(res, statusCode, message) {
  if (res.headersSent) return;
  res.writeHead(statusCode, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(message);
}

function sendJsonRpcError(res, statusCode, code, message) {
  if (res.headersSent) return;
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({
    jsonrpc: '2.0',
    error: { code, message },
    id: null,
  }));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];

    req.on('data', (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve(undefined);
        return;
      }

      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (error) {
        reject(error);
      }
    });

    req.on('error', reject);
  });
}

const useHttp = process.argv.includes('--http');

if (useHttp) {
  const { StreamableHTTPServerTransport } = await import('@modelcontextprotocol/sdk/server/streamableHttp.js');
  const PORT = Number.parseInt(process.env.PORT || '3001', 10);
  const transports = new Map();

  const httpServer = createHttpServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://localhost:${PORT}`);
      if (url.pathname !== '/mcp') {
        res.writeHead(404);
        res.end('Not found');
        return;
      }

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, mcp-session-id');
      res.setHeader('Access-Control-Expose-Headers', 'mcp-session-id');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const sessionId = readSessionIdHeader(req);
      const existingTransport = sessionId ? transports.get(sessionId) : undefined;

      if (req.method === 'POST') {
        if (existingTransport) {
          await existingTransport.handleRequest(req, res);
          return;
        }

        if (sessionId) {
          sendPlainError(res, 400, 'Missing session');
          return;
        }

        let parsedBody;
        try {
          parsedBody = await readJsonBody(req);
        } catch {
          sendJsonRpcError(res, 400, -32700, 'Parse error');
          return;
        }

        if (!isInitializeRequest(parsedBody)) {
          sendJsonRpcError(res, 400, -32600, 'Bad Request: No valid session ID provided');
          return;
        }

        let transport;
        const sessionServer = createColorPadServer();

        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (newSessionId) => {
            transports.set(newSessionId, transport);
          },
        });

        transport.onclose = () => {
          const activeSessionId = transport.sessionId;
          if (activeSessionId) {
            transports.delete(activeSessionId);
          }
        };

        await sessionServer.connect(transport);
        await transport.handleRequest(req, res, parsedBody);
        return;
      }

      if (req.method === 'GET') {
        if (!existingTransport) {
          sendPlainError(res, 400, 'Missing session');
          return;
        }

        await existingTransport.handleRequest(req, res);
        return;
      }

      if (req.method === 'DELETE') {
        if (!existingTransport) {
          sendPlainError(res, 400, 'Missing session');
          return;
        }

        try {
          await existingTransport.handleRequest(req, res);
        } finally {
          if (sessionId) {
            transports.delete(sessionId);
          }
        }
        return;
      }

      res.writeHead(405);
      res.end('Method not allowed');
    } catch (error) {
      console.error('Error handling MCP request:', error);
      sendJsonRpcError(res, 500, -32603, 'Internal server error');
    }
  });

  httpServer.listen(PORT, () => console.error(`colorPad MCP server running at http://localhost:${PORT}/mcp`));
} else {
  const transport = new StdioServerTransport();
  await createColorPadServer().connect(transport);
}
