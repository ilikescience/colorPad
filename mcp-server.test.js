import { afterEach, describe, expect, it } from 'vitest';
import { createServer as createNetServer } from 'node:net';
import { spawn } from 'node:child_process';
import process from 'node:process';

const activeServers = [];
const PROTOCOL_VERSION = '2025-03-26';

afterEach(async () => {
  while (activeServers.length > 0) {
    const child = activeServers.pop();
    await stopServer(child);
  }
});

describe('mcp-server --http', () => {
  it('keeps serving valid requests after a malformed session header', async () => {
    const { child, endpoint } = await startServer();
    activeServers.push(child);

    const invalidResponse = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-session-id': '__proto__',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'check_contrast',
          arguments: { hex1: '#ffffff', hex2: '#000000' },
        },
      }),
    });

    expect(invalidResponse.status).toBe(400);
    expect(await invalidResponse.text()).toBe('Missing session');
    expect(child.exitCode).toBeNull();

    const { sessionId, protocolVersion } = await initializeSession(endpoint);
    const toolResponse = await callTool(endpoint, sessionId, protocolVersion, 'check_contrast', {
      hex1: '#ffffff',
      hex2: '#000000',
    });

    expect(toolResponse.result.content[0].text).toContain('"contrast": 21');
  });

  it('rejects out-of-range tool inputs at the MCP schema boundary', async () => {
    const { child, endpoint } = await startServer();
    activeServers.push(child);

    const { sessionId, protocolVersion } = await initializeSession(endpoint);
    const response = await callToolResponse(endpoint, sessionId, protocolVersion, 'generate_scale', {
      hue: 220,
      saturation: 5,
    });

    expect(response.status).toBe(200);
    const body = await parseMcpResponse(response);
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0].text).toContain('Invalid arguments for tool generate_scale');
    expect(body.result.content[0].text).toContain('"saturation"');
  });
});

async function startServer() {
  const port = await getFreePort();
  const child = spawn(process.execPath, ['mcp-server.js', '--http'], {
    cwd: '/tmp/colorPad-fix-mcp-review',
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await waitForServerReady(child, port);
  return { child, endpoint: `http://127.0.0.1:${port}/mcp` };
}

function waitForServerReady(child, port) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for MCP server on port ${port}`));
    }, 10000);

    const onExit = (code) => {
      clearTimeout(timer);
      reject(new Error(`MCP server exited early with code ${code}`));
    };

    child.once('exit', onExit);
    child.stderr.on('data', (chunk) => {
      if (!String(chunk).includes(`http://localhost:${port}/mcp`)) {
        return;
      }

      clearTimeout(timer);
      child.off('exit', onExit);
      resolve();
    });
  });
}

async function initializeSession(endpoint) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: {
          name: 'vitest',
          version: '1.0.0',
        },
      },
    }),
  });

  expect(response.status).toBe(200);
  const sessionId = response.headers.get('mcp-session-id');
  expect(sessionId).toBeTruthy();
  const body = await parseMcpResponse(response);
  expect(body.result.serverInfo.name).toBe('colorpad');

  const initialized = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': body.result.protocolVersion,
      'mcp-session-id': sessionId,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
      params: {},
    }),
  });
  expect([200, 202, 204]).toContain(initialized.status);

  return { sessionId, protocolVersion: body.result.protocolVersion, body };
}

async function callTool(endpoint, sessionId, protocolVersion, name, args) {
  const response = await callToolResponse(endpoint, sessionId, protocolVersion, name, args);
  expect(response.status).toBe(200);
  return parseMcpResponse(response);
}

function callToolResponse(endpoint, sessionId, protocolVersion, name, args) {
  return fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': protocolVersion,
      'mcp-session-id': sessionId,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name,
        arguments: args,
      },
    }),
  });
}

async function parseMcpResponse(response) {
  const contentType = response.headers.get('content-type') || '';
  const text = await response.text();

  if (contentType.includes('application/json')) {
    return JSON.parse(text);
  }

  if (contentType.includes('text/event-stream')) {
    return parseSseJson(text);
  }

  throw new Error(`Unexpected MCP response content type: ${contentType}`);
}

function parseSseJson(body) {
  for (const event of body.split('\n\n')) {
    const dataLines = event
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart());

    if (dataLines.length === 0) {
      continue;
    }

    return JSON.parse(dataLines.join('\n'));
  }

  throw new Error(`Could not find JSON payload in SSE body: ${body}`);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = createNetServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('Could not determine free port')));
        return;
      }

      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(address.port);
      });
    });
  });
}

function stopServer(child) {
  if (child.exitCode !== null) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
    }, 5000);

    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });

    child.kill('SIGTERM');
  });
}
