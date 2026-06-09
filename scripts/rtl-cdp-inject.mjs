#!/usr/bin/env node
/**
 * RTL CDP Injector for Claude Desktop App
 *
 * Connects to Claude Desktop via Chrome DevTools Protocol and injects
 * RTL support CSS/JS into the claude.ai webview.
 *
 * Usage:
 *   node rtl-cdp-inject.mjs [--port=9222] [--once] [--quiet]
 *
 * Options:
 *   --port=N    CDP port (default: 9222)
 *   --once      Inject once and exit (don't persist with addScriptToEvaluateOnNewDocument)
 *   --quiet     Suppress status messages
 *
 * No external dependencies — uses only Node.js built-in modules.
 */

import { readFileSync } from 'node:fs';
import { get } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createConnection } from 'node:net';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ============================================================
// Configuration
// ============================================================

const args = process.argv.slice(2);
const PORT = parseInt(args.find(a => a.startsWith('--port='))?.split('=')[1] || '9222', 10);
const ONCE = args.includes('--once');
const QUIET = args.includes('--quiet');

function log(...msg) {
  if (!QUIET) console.log('[RTL Inject]', ...msg);
}

function logError(...msg) {
  console.error('[RTL Inject ERROR]', ...msg);
}

// ============================================================
// Load the RTL payload
// ============================================================

let RTL_PAYLOAD;
try {
  RTL_PAYLOAD = readFileSync(join(__dirname, 'rtl-desktop.js'), 'utf8');
} catch (err) {
  logError('Failed to read rtl-desktop.js:', err.message);
  process.exit(1);
}

// ============================================================
// HTTP helper: GET JSON
// ============================================================

function httpGetJSON(url) {
  return new Promise((resolve, reject) => {
    const req = get(url, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error(`Invalid JSON from ${url}: ${data.substring(0, 200)}`));
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => {
      req.destroy();
      reject(new Error('Timeout'));
    });
  });
}

// ============================================================
// Minimal WebSocket client (no external deps)
// ============================================================

class SimpleWebSocket {
  constructor(url) {
    this.url = url;
    this._msgId = 0;
    this._pending = new Map();
    this._socket = null;
    this._buffer = Buffer.alloc(0);
  }

  connect() {
    return new Promise((resolve, reject) => {
      const parsed = new URL(this.url);
      const host = parsed.hostname;
      const port = parseInt(parsed.port, 10);
      const path = parsed.pathname + parsed.search;

      this._socket = createConnection({ host, port }, () => {
        // Send WebSocket upgrade request
        const key = Buffer.from(
          Array.from({ length: 16 }, () => Math.floor(Math.random() * 256))
        ).toString('base64');

        const upgradeReq = [
          `GET ${path} HTTP/1.1`,
          `Host: ${host}:${port}`,
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${key}`,
          'Sec-WebSocket-Version: 13',
          '',
          '',
        ].join('\r\n');

        this._socket.write(upgradeReq);
      });

      let handshakeDone = false;

      this._socket.on('data', (data) => {
        if (!handshakeDone) {
          // Check for successful upgrade
          const str = data.toString();
          if (str.includes('101')) {
            handshakeDone = true;
            // There might be frame data after the header
            const headerEnd = str.indexOf('\r\n\r\n');
            if (headerEnd !== -1) {
              const remaining = data.slice(Buffer.byteLength(str.substring(0, headerEnd + 4)));
              if (remaining.length > 0) {
                this._onData(remaining);
              }
            }
            resolve();
          } else {
            reject(new Error('WebSocket upgrade failed: ' + str.substring(0, 200)));
          }
        } else {
          this._onData(data);
        }
      });

      this._socket.on('error', (err) => {
        if (!handshakeDone) reject(err);
      });

      this._socket.on('close', () => {
        for (const [, { reject: rej }] of this._pending) {
          rej(new Error('Connection closed'));
        }
        this._pending.clear();
      });
    });
  }

  _onData(data) {
    this._buffer = Buffer.concat([this._buffer, data]);
    this._processFrames();
  }

  _processFrames() {
    while (this._buffer.length >= 2) {
      const firstByte = this._buffer[0];
      const secondByte = this._buffer[1];
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7F;
      let offset = 2;

      if (payloadLen === 126) {
        if (this._buffer.length < 4) return;
        payloadLen = this._buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this._buffer.length < 10) return;
        payloadLen = Number(this._buffer.readBigUInt64BE(2));
        offset = 10;
      }

      if (masked) offset += 4;

      const totalLen = offset + payloadLen;
      if (this._buffer.length < totalLen) return;

      let payload = this._buffer.slice(offset, totalLen);

      if (masked) {
        const maskKey = this._buffer.slice(offset - 4, offset);
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i % 4];
        }
      }

      this._buffer = this._buffer.slice(totalLen);

      const opcode = firstByte & 0x0F;
      if (opcode === 0x01) {
        // Text frame
        try {
          const msg = JSON.parse(payload.toString('utf8'));
          if (msg.id !== undefined && this._pending.has(msg.id)) {
            const { resolve: res, reject: rej } = this._pending.get(msg.id);
            this._pending.delete(msg.id);
            if (msg.error) {
              rej(new Error(msg.error.message || JSON.stringify(msg.error)));
            } else {
              res(msg.result);
            }
          }
        } catch (_) {
          // ignore non-JSON frames
        }
      } else if (opcode === 0x08) {
        // Close frame
        this.close();
      } else if (opcode === 0x09) {
        // Ping - send pong
        this._sendFrame(0x0A, payload);
      }
    }
  }

  _sendFrame(opcode, payload) {
    if (!this._socket || this._socket.destroyed) return;

    const payloadBuf = typeof payload === 'string' ? Buffer.from(payload, 'utf8') : payload;
    const len = payloadBuf.length;

    // Client frames MUST be masked
    const mask = Buffer.from([
      Math.floor(Math.random() * 256),
      Math.floor(Math.random() * 256),
      Math.floor(Math.random() * 256),
      Math.floor(Math.random() * 256),
    ]);

    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode; // FIN + opcode
      header[1] = 0x80 | len;    // MASK + length
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }

    const maskedPayload = Buffer.alloc(len);
    for (let i = 0; i < len; i++) {
      maskedPayload[i] = payloadBuf[i] ^ mask[i % 4];
    }

    this._socket.write(Buffer.concat([header, mask, maskedPayload]));
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this._msgId;
      this._pending.set(id, { resolve, reject });
      const msg = JSON.stringify({ id, method, params });
      this._sendFrame(0x01, msg);

      // Timeout after 10 seconds
      setTimeout(() => {
        if (this._pending.has(id)) {
          this._pending.delete(id);
          reject(new Error(`Timeout waiting for response to ${method}`));
        }
      }, 10000);
    });
  }

  close() {
    if (this._socket && !this._socket.destroyed) {
      this._sendFrame(0x08, Buffer.alloc(0));
      this._socket.end();
    }
  }
}

// ============================================================
// CDP Connection and Injection
// ============================================================

async function getTargets() {
  const targets = await httpGetJSON(`http://127.0.0.1:${PORT}/json/list`);
  return targets;
}

function findClaudeTarget(targets) {
  // Look for the claude.ai page target
  const priorities = [
    (t) => t.type === 'page' && t.url && t.url.includes('claude.ai'),
    (t) => t.type === 'page' && t.url && !t.url.startsWith('devtools://'),
    (t) => t.type === 'page',
  ];

  for (const pred of priorities) {
    const match = targets.find(pred);
    if (match) return match;
  }
  return null;
}

async function injectIntoTarget(target) {
  const wsUrl = target.webSocketDebuggerUrl;
  if (!wsUrl) {
    throw new Error('No WebSocket debugger URL for target: ' + target.url);
  }

  log(`Connecting to: ${target.url}`);
  const ws = new SimpleWebSocket(wsUrl);
  await ws.connect();
  log('Connected via WebSocket');

  // Enable required domains
  await ws.send('Runtime.enable');
  await ws.send('Page.enable');

  // Inject the RTL payload immediately
  log('Injecting RTL payload...');
  const evalResult = await ws.send('Runtime.evaluate', {
    expression: RTL_PAYLOAD,
    awaitPromise: false,
    returnByValue: false,
  });

  if (evalResult && evalResult.exceptionDetails) {
    logError('Injection error:', evalResult.exceptionDetails.text);
  } else {
    log('RTL payload injected successfully');
  }

  // Make it persistent across page navigations
  if (!ONCE) {
    log('Setting up persistent injection...');
    await ws.send('Page.addScriptToEvaluateOnNewDocument', {
      source: RTL_PAYLOAD,
    });
    log('Persistent injection configured');
  }

  ws.close();
  log('Done');
}

// ============================================================
// Wait for CDP to be ready
// ============================================================

async function waitForCDP(maxRetries = 30, intervalMs = 1000) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const targets = await getTargets();
      return targets;
    } catch (_) {
      if (i < maxRetries - 1) {
        await new Promise(r => setTimeout(r, intervalMs));
      }
    }
  }
  throw new Error(`CDP not available on port ${PORT} after ${maxRetries} attempts`);
}

// ============================================================
// Main
// ============================================================

async function main() {
  try {
    log(`Waiting for CDP on port ${PORT}...`);
    const targets = await waitForCDP();
    log(`Found ${targets.length} target(s)`);

    const target = findClaudeTarget(targets);
    if (!target) {
      logError('No suitable target found. Targets:', targets.map(t => `${t.type}: ${t.url}`).join(', '));
      process.exit(1);
    }

    await injectIntoTarget(target);
    process.exit(0);
  } catch (err) {
    logError(err.message);
    process.exit(1);
  }
}

main();
