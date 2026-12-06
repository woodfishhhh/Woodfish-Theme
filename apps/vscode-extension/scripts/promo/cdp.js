'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function readDevToolsPort(profileDir) {
  const file = path.join(profileDir, 'DevToolsActivePort');
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (fs.existsSync(file)) {
      const port = Number(fs.readFileSync(file, 'utf8').split(/\r?\n/)[0]);
      if (Number.isInteger(port) && port > 0) return port;
    }
    await delay(100);
  }
  throw new Error('Chrome did not open its DevTools port');
}

class CdpSession {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    socket.addEventListener('message', (e) => this.receive(JSON.parse(String(e.data))));
    socket.addEventListener('close', () => {
      for (const { reject } of this.pending.values()) reject(new Error('DevTools connection closed'));
      this.pending.clear();
    });
  }
  receive(msg) {
    if (msg.id !== undefined) {
      const w = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (!w) return;
      if (msg.error) w.reject(new Error(`${w.method}: ${msg.error.message}`));
      else w.resolve(msg.result);
      return;
    }
    for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  once(method) {
    return new Promise((resolve) => {
      const fn = (params) => {
        this.listeners.set(method, (this.listeners.get(method) ?? []).filter((e) => e !== fn));
        resolve(params);
      };
      this.listeners.set(method, [...(this.listeners.get(method) ?? []), fn]);
    });
  }
  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
    }
    return res.result.value;
  }
}

async function launchPage(chromePath, profileDir, { width, height }) {
  fs.mkdirSync(profileDir, { recursive: true });
  const chrome = spawn(
    chromePath,
    [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
      '--allow-file-access-from-files', '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`, `--window-size=${width},${height}`, 'about:blank',
    ],
    { stdio: 'ignore' }
  );
  const port = await readDevToolsPort(profileDir);
  const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
  if (!page) {
    chrome.kill();
    throw new Error('Chrome opened no page');
  }
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('DevTools socket failed')), { once: true });
  });
  const session = new CdpSession(socket);
  await session.send('Page.enable');
  await session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  return {
    session,
    async close() {
      const exited = new Promise((r) => chrome.once('exit', r));
      socket.close();
      chrome.kill();
      await Promise.race([exited, delay(5000)]);
    },
  };
}

module.exports = { launchPage };
