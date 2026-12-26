import * as http from 'http';
import { AddressInfo } from 'net';
import { WebSocket, WebSocketServer } from 'ws';
import {
  CODEX_ADAPTER_VERSION,
  CODEX_BACKGROUND_BINDING,
  CODEX_RELOAD_BINDING,
  CODEX_SETTINGS_BINDING,
  applyCodexSettingsPatch,
  normalizeCodexSettings,
} from '@woodfish/chatgpt-app';
import { CdpConnection, WebSocketConstructor, evaluate } from '../cdp/client';
import { fetchTargets, fetchVersion, isDebugPortAlive } from '../cdp/http';
import { isMainWindowTarget, looksLikeCodexTargets, validateDebuggerUrl } from '../cdp/targets';
import { answerBackgroundRequest, startWatcher, WatcherBackgrounds } from '../inject/watcher';

interface FakeController {
  source: 'cdp' | 'userscript';
  version: string;
  build: string;
}

interface Page {
  targetId: string;
  url: string;
  type: string;
  scripts: Map<string, string>;
  evaluated: string[];
  bindings?: string[];
  sessionId?: string;
  controller?: FakeController | null;
}

/** A tiny fake of the Chromium DevTools endpoint: HTTP discovery plus a browser socket. */
class FakeBrowser {
  public readonly pages: Page[] = [
    {
      targetId: 'MAIN',
      url: 'app://-/index.html',
      type: 'page',
      scripts: new Map(),
      evaluated: [],
    },
    {
      targetId: 'AVATAR',
      url: 'app://-/index.html?initialRoute=%2Favatar-overlay',
      type: 'page',
      scripts: new Map(),
      evaluated: [],
    },
  ];
  private server!: http.Server;
  private wss!: WebSocketServer;
  private sockets = new Set<WebSocket>();
  private nextScript = 1;
  public port = 0;
  public commands: string[] = [];
  public gpuCrashCount = 0;
  public onCommand?: (method: string) => void;
  /** Optional gate invoked before replying to `Runtime.evaluate` (for concurrency tests). */
  public onEvaluate?: (expression: string, sessionId?: string) => Promise<void> | void;

  public async start(): Promise<void> {
    this.server = http.createServer((request, response) => {
      response.setHeader('content-type', 'application/json');
      if (request.url === '/json/version') {
        response.end(
          JSON.stringify({
            Browser: 'Chrome/155.0.0.0',
            'Protocol-Version': '1.3',
            webSocketDebuggerUrl: `ws://127.0.0.1:${this.port}/devtools/browser/abc-123`,
          })
        );
        return;
      }
      if (request.url === '/json/list') {
        response.end(
          JSON.stringify(
            this.pages.map((page) => ({
              id: page.targetId,
              type: page.type,
              url: page.url,
              webSocketDebuggerUrl: `ws://127.0.0.1:${this.port}/devtools/page/${page.targetId}`,
            }))
          )
        );
        return;
      }
      response.statusCode = 404;
      response.end('{}');
    });
    this.wss = new WebSocketServer({ server: this.server });
    this.wss.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('message', (raw) => this.handle(socket, JSON.parse(String(raw))));
      socket.on('close', () => this.sockets.delete(socket));
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.port = (this.server.address() as AddressInfo).port;
  }

  public async stop(): Promise<void> {
    for (const socket of this.sockets) {
      socket.terminate();
    }
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  public broadcast(message: unknown): void {
    for (const socket of this.sockets) {
      socket.send(JSON.stringify(message));
    }
  }

  public closeAll(): void {
    for (const socket of this.sockets) {
      socket.close();
    }
  }

  private page(sessionId?: string): Page | undefined {
    return this.pages.find((page) => page.sessionId === sessionId);
  }

  private handle(
    socket: WebSocket,
    message: { id: number; method: string; params: Record<string, unknown>; sessionId?: string }
  ): void {
    this.commands.push(message.method);
    this.onCommand?.(message.method);
    const reply = (result: Record<string, unknown>): void =>
      socket.send(JSON.stringify({ id: message.id, result, sessionId: message.sessionId }));
    switch (message.method) {
      case 'SystemInfo.getInfo':
        reply({ gpu: { auxAttributes: { processCrashCount: this.gpuCrashCount } } });
        return;
      case 'Target.setDiscoverTargets':
      case 'DOM.setFileInputFiles':
      case 'Runtime.releaseObject':
      case 'Page.enable':
        reply({});
        return;
      case 'Target.getTargets':
        reply({
          targetInfos: this.pages.map((page) => ({
            targetId: page.targetId,
            type: page.type,
            url: page.url,
          })),
        });
        return;
      case 'Target.attachToTarget': {
        const page = this.pages.find((candidate) => candidate.targetId === message.params.targetId);
        if (page) {
          page.sessionId = `session-${page.targetId}`;
        }
        reply({ sessionId: page?.sessionId });
        return;
      }
      case 'Page.addScriptToEvaluateOnNewDocument': {
        const identifier = String(this.nextScript++);
        this.page(message.sessionId)?.scripts.set(identifier, String(message.params.source));
        reply({ identifier });
        return;
      }
      case 'Runtime.addBinding': {
        const page = this.page(message.sessionId);
        if (page) {
          page.bindings = [...(page.bindings ?? []), String(message.params.name)];
        }
        reply({});
        return;
      }
      case 'Page.removeScriptToEvaluateOnNewDocument':
        this.page(message.sessionId)?.scripts.delete(String(message.params.identifier));
        reply({});
        return;
      case 'Runtime.evaluate': {
        const expression = String(message.params.expression);
        const page = this.page(message.sessionId);
        page?.evaluated.push(expression);
        const respond = (): void => {
          if (expression === 'throw') {
            socket.send(
              JSON.stringify({
                id: message.id,
                result: {
                  result: {},
                  exceptionDetails: { text: 'Uncaught', exception: { description: 'Error: boom' } },
                },
              })
            );
            return;
          }
          if (expression.includes('?.backgroundFile?.(')) {
            reply({ result: { type: 'object', objectId: 'background-file-input' } });
            return;
          }
          if (expression.includes('Boolean(globalThis.__woodfishCodexController)')) {
            reply({ result: { type: 'boolean', value: Boolean(page?.controller) } });
            return;
          }
          if (expression.includes('controller.update(')) {
            const ctrl = page?.controller;
            if (!ctrl) {
              reply({ result: { type: 'string', value: 'missing' } });
              return;
            }
            if (ctrl.source === 'userscript') {
              reply({ result: { type: 'string', value: 'userscript' } });
              return;
            }
            const expectedVersion = /controller\.version !== "([^"]+)"/.exec(expression)?.[1];
            const expectedBuild = /controller\.build !== "([^"]+)"/.exec(expression)?.[1];
            if (
              (expectedVersion && ctrl.version !== expectedVersion) ||
              (expectedBuild && ctrl.build !== expectedBuild)
            ) {
              reply({ result: { type: 'string', value: 'mismatch' } });
              return;
            }
            reply({ result: { type: 'string', value: 'updated' } });
            return;
          }
          if (expression.includes('//# sourceURL=woodfish-codex-overlay.js')) {
            const build = /\(build ([0-9a-f]+)\)/.exec(expression)?.[1] ?? 'dev';
            if (page && page.controller?.source !== 'userscript') {
              page.controller = { source: 'cdp', version: CODEX_ADAPTER_VERSION, build };
            }
            reply({ result: { type: 'undefined' } });
            return;
          }
          reply({
            result: { type: 'boolean', value: expression.includes('Boolean(') ? true : 42 },
          });
        };
        const gate = this.onEvaluate?.(expression, message.sessionId);
        if (gate && typeof (gate as Promise<void>).then === 'function') {
          void (gate as Promise<void>).then(respond);
        } else {
          respond();
        }
        return;
      }
      default:
        socket.send(
          JSON.stringify({ id: message.id, error: { message: `unknown ${message.method}` } })
        );
    }
  }
}

const WebSocketCtor = WebSocket as unknown as WebSocketConstructor;
let browser: FakeBrowser;

beforeEach(async () => {
  browser = new FakeBrowser();
  await browser.start();
});

afterEach(async () => {
  await browser.stop();
});

describe('targets', () => {
  it('accepts only loopback DevTools URLs on the expected port', () => {
    expect(validateDebuggerUrl('ws://127.0.0.1:9333/devtools/page/AB-12', 9333)).toBe(
      'ws://127.0.0.1:9333/devtools/page/AB-12'
    );
    for (const url of [
      'ws://10.0.0.5:9333/devtools/page/AB',
      'ws://127.0.0.1:9334/devtools/page/AB',
      'wss://127.0.0.1:9333/devtools/page/AB',
      'ws://127.0.0.1:9333/devtools/page/AB?x=1',
      'ws://user:pw@127.0.0.1:9333/devtools/page/AB',
      'ws://127.0.0.1:9333/evil',
      'not a url',
    ]) {
      expect(() => validateDebuggerUrl(url, 9333)).toThrow();
    }
  });

  it('recognises the main window and Codex targets', () => {
    expect(isMainWindowTarget({ type: 'page', url: 'app://-/index.html' })).toBe(true);
    expect(isMainWindowTarget({ type: 'page', url: 'app://-/index.html?restoreLastRoute=1' })).toBe(
      true
    );
    expect(isMainWindowTarget({ type: 'page', url: 'app://-/index.html#thread-1' })).toBe(true);
    expect(
      isMainWindowTarget({ type: 'page', url: 'app://-/index.html?restoreLastRoute=1#home' })
    ).toBe(true);
    expect(isMainWindowTarget({ type: 'page', url: 'app://-/index.html?initialRoute=x' })).toBe(
      false
    );
    expect(
      isMainWindowTarget({ type: 'page', url: 'app://-/index.html?initialRoute=%2Favatar-overlay' })
    ).toBe(false);
    expect(isMainWindowTarget({ type: 'page', url: 'app://-/detached-window.html' })).toBe(false);
    expect(isMainWindowTarget({ type: 'page', url: 'app://other/index.html' })).toBe(false);
    expect(isMainWindowTarget({ type: 'page', url: 'https://-/index.html' })).toBe(false);
    expect(isMainWindowTarget({ type: 'page', url: 'app://-:9222/index.html' })).toBe(false);
    expect(isMainWindowTarget({ type: 'page', url: 'not a url' })).toBe(false);
    expect(
      isMainWindowTarget({ type: 'webview', url: 'app://-/index.html?restoreLastRoute=1' })
    ).toBe(false);
    expect(isMainWindowTarget({ type: 'webview', url: 'app://-/index.html' })).toBe(false);
    expect(
      looksLikeCodexTargets([
        { id: '1', type: 'page', url: 'app://-/index.html?restoreLastRoute=1' },
      ])
    ).toBe(true);
    expect(looksLikeCodexTargets([{ id: '1', type: 'page', url: 'https://example.com' }])).toBe(
      false
    );
  });
});

describe('CDP HTTP and client', () => {
  it('reads version and targets and detects a dead port', async () => {
    expect((await fetchVersion(browser.port)).Browser).toContain('Chrome');
    expect((await fetchTargets(browser.port)).map((target) => target.id)).toEqual([
      'MAIN',
      'AVATAR',
    ]);
    expect(await isDebugPortAlive(browser.port)).toBe(true);
    await browser.stop();
    browser = new FakeBrowser();
    await browser.start();
    expect(await isDebugPortAlive(1)).toBe(false);
  });

  it('sends commands, surfaces page exceptions and rejects pending calls on close', async () => {
    const connection = await CdpConnection.open(
      `ws://127.0.0.1:${browser.port}/devtools/browser/abc-123`,
      { WebSocketCtor, timeoutMs: 2000 }
    );
    expect(await evaluate(connection, '1 + 1')).toBe(42);
    await expect(evaluate(connection, 'throw')).rejects.toThrow('Error: boom');
    await expect(connection.send('Nope.method')).rejects.toThrow('unknown Nope.method');
    const closed = new Promise<void>((resolve) => connection.onClose(resolve));
    browser.closeAll();
    await closed;
    expect(connection.isClosed).toBe(true);
    await expect(connection.send('Target.getTargets')).rejects.toThrow('调试连接已关闭');
  });
});

describe('answerBackgroundRequest Workshop access', () => {
  const id = 'we-1234567890';
  const nonce = 'workshop-request';
  const entries = [{ id, name: 'Workshop image', kind: 'image' as const }];

  const makeStore = (enabled?: boolean) => ({
    list: jest.fn(() => []),
    listWorkshop: jest.fn(() => entries),
    ...(enabled === undefined ? {} : { workshopEnabled: jest.fn(() => enabled) }),
    workshopPreview: jest.fn(() => ({ type: 'image/png', data: Buffer.from('preview') })),
    get: jest.fn(() => ({ type: 'image/webp', data: Buffer.from('image') })),
    video: jest.fn(() => ({ type: 'video/mp4', file: 'workshop.mp4' })),
    save: jest.fn(() => '123456789abc'),
    getThumbnail: jest.fn(() => Buffer.from('local-thumbnail')),
    saveThumbnail: jest.fn(),
    remove: jest.fn(),
  });

  const expectNoMediaAccess = (store: WatcherBackgrounds): void => {
    for (const method of [
      store.list,
      store.listWorkshop,
      store.workshopPreview,
      store.get,
      store.video,
      store.save,
      store.getThumbnail,
      store.saveThumbnail,
      store.remove,
    ]) {
      expect(method).not.toHaveBeenCalled();
    }
  };

  it.each([false, undefined])(
    'returns an empty Workshop list without scanning when enabled is %s',
    async (enabled) => {
      const store = makeStore(enabled);
      expect(await answerBackgroundRequest(store, { type: 'list-workshop', nonce })).toEqual({
        nonce,
        reply: { ok: true, workshop: [] },
      });
      expectNoMediaAccess(store);
    }
  );

  it.each(['get', 'get-thumbnail', 'remove', 'save-thumbnail'])(
    'rejects disabled Workshop %s before touching any media method',
    async (type) => {
      for (const enabled of [false, undefined]) {
        const store = makeStore(enabled);
        expect(
          await answerBackgroundRequest(store, { type, nonce, id, data: 'cHJldmlldw==' })
        ).toEqual({
          nonce,
          reply: { ok: false, error: '创意工坊未启用' },
        });
        expectNoMediaAccess(store);
      }
    }
  );

  it('lists enabled Workshop entries and fetches the selected image', async () => {
    const store = makeStore(true);
    expect(await answerBackgroundRequest(store, { type: 'list-workshop', nonce })).toEqual({
      nonce,
      reply: { ok: true, workshop: entries },
    });
    expect(store.listWorkshop).toHaveBeenCalledTimes(1);
    expect(await answerBackgroundRequest(store, { type: 'get', nonce, id })).toEqual({
      nonce,
      reply: { ok: true, type: 'image/webp', data: Buffer.from('image').toString('base64') },
    });
    expect(store.get).toHaveBeenCalledWith(id);
  });

  it('does not publish a scan that finishes after Workshop is turned off', async () => {
    const store = makeStore(true);
    let finish!: (value: typeof entries) => void;
    const listWorkshop = () => new Promise<typeof entries>((resolve) => (finish = resolve));
    const pending = answerBackgroundRequest(
      { ...store, listWorkshop },
      { type: 'list-workshop', nonce }
    );
    store.workshopEnabled!.mockReturnValue(false);
    finish(entries);
    expect(await pending).toEqual({ nonce, reply: { ok: true, workshop: [] } });
  });

  it.each(['image/png', 'image/jpeg', 'image/webp'])(
    'preserves %s Workshop preview MIME without using local thumbnails',
    async (type) => {
      const store = makeStore(true);
      const data = Buffer.from('workshop-preview');
      store.workshopPreview.mockReturnValue({ type, data });
      expect(await answerBackgroundRequest(store, { type: 'get-thumbnail', nonce, id })).toEqual({
        nonce,
        reply: { ok: true, type, data: data.toString('base64') },
      });
      expect(store.workshopPreview).toHaveBeenCalledWith(id);
      expect(store.getThumbnail).not.toHaveBeenCalled();
      expect(store.get).not.toHaveBeenCalled();
    }
  );

  it.each(['remove', 'save-thumbnail'])(
    'rejects enabled Workshop %s as read-only without mutation',
    async (type) => {
      const store = makeStore(true);
      expect(
        await answerBackgroundRequest(store, { type, nonce, id, data: 'cHJldmlldw==' })
      ).toEqual({
        nonce,
        reply: { ok: false, error: '工坊素材仅供只读引用' },
      });
      expectNoMediaAccess(store);
    }
  );
});

describe('startWatcher', () => {
  const settings = normalizeCodexSettings({ palette: { dark: 'neon' } });

  it.each(['video', 'scene'] as const)(
    'does not hand off a Workshop %s when opted out during the file-input lookup',
    async (kind) => {
      const id = 'we-1234567890';
      const nonce = 'delayed-workshop-' + kind;
      let enabled = true;
      let releaseLookup: () => void = () => undefined;
      const lookupGate = new Promise<void>((resolve) => {
        releaseLookup = resolve;
      });
      let sawLookup: () => void = () => undefined;
      const lookupStarted = new Promise<void>((resolve) => {
        sawLookup = resolve;
      });
      let receiveReply: (expression: string) => void = () => undefined;
      const replied = new Promise<string>((resolve) => {
        receiveReply = resolve;
      });
      const video = jest.fn(() => ({ type: 'video/mp4', file: 'workshop.mp4' }));
      const workshopScene = jest.fn(async () => ({
        file: 'scene.pkg',
        project: { type: 'scene' },
      }));
      const loadSceneEngine = jest.fn(() => '/* engine */');
      const watcher = await startWatcher({
        port: browser.port,
        bundle: '/* bundle */',
        loadSettings: () => settings,
        backgrounds: {
          list: () => [],
          workshopEnabled: () => enabled,
          ...(kind === 'video' ? { video } : { workshopScene, loadSceneEngine }),
          get: () => null,
          save: () => '123456789abc',
          remove: () => undefined,
        },
        WebSocketCtor,
      });
      try {
        browser.onEvaluate = (expression) => {
          if (expression.includes(`backgroundFile?.("${nonce}")`)) {
            sawLookup();
            return lookupGate;
          }
          if (expression.includes(`backgroundReply?.("${nonce}"`)) receiveReply(expression);
          return undefined;
        };
        browser.broadcast({
          method: 'Runtime.bindingCalled',
          sessionId: browser.pages[0].sessionId,
          params: {
            name: CODEX_BACKGROUND_BINDING,
            payload: JSON.stringify({ type: kind === 'video' ? 'get' : 'get-scene', id, nonce }),
          },
        });
        await lookupStarted;
        expect(kind === 'video' ? video : workshopScene).toHaveBeenCalledWith(id);
        enabled = false;
        releaseLookup();
        const reply = await replied;
        expect(reply).toContain('"ok":false');
        expect(reply).toContain('创意工坊未启用');
        expect(browser.commands).not.toContain('DOM.setFileInputFiles');
        expect(loadSceneEngine).not.toHaveBeenCalled();
        expect(browser.commands).toContain('Runtime.releaseObject');
      } finally {
        releaseLookup();
        await watcher.stop();
      }
    }
  );

  it('starts GPU polling after enabling the same selected Workshop video', async () => {
    const id = 'we-1234567890';
    let current = normalizeCodexSettings({ backgroundImage: id, workshopEnabled: false });
    const video = jest.fn(() => ({ type: 'video/mp4', file: 'workshop.mp4' }));
    const watcher = await startWatcher({
      port: browser.port,
      bundle: '/* bundle */',
      loadSettings: () => current,
      backgrounds: {
        list: () => [],
        workshopEnabled: () => current.workshopEnabled,
        video,
        get: () => null,
        save: () => '123456789abc',
        remove: () => undefined,
      },
      WebSocketCtor,
    });
    try {
      expect(video).not.toHaveBeenCalled();
      expect(browser.commands).not.toContain('SystemInfo.getInfo');
      const polled = new Promise<void>((resolve) => {
        browser.onCommand = (method) => {
          if (method === 'SystemInfo.getInfo') resolve();
        };
      });
      current = normalizeCodexSettings({ backgroundImage: id, workshopEnabled: true });
      await watcher.refresh();
      await polled;
      expect(video).toHaveBeenCalledWith(id);
      const fallback = new Promise<string>((resolve) => {
        browser.onEvaluate = (expression) => {
          if (expression.includes('fallbackVideoBackground')) resolve(expression);
        };
      });
      browser.gpuCrashCount += 1;
      await expect(fallback).resolves.toContain(`fallbackVideoBackground?.("${id}")`);
    } finally {
      await watcher.stop();
    }
  }, 10000);

  it('asks the video background layer to fall back when the Chromium GPU restarts', async () => {
    const id = '123456789abc';
    const watcher = await startWatcher({
      port: browser.port,
      bundle: '/* bundle */',
      loadSettings: () => normalizeCodexSettings({ backgroundImage: id }),
      backgrounds: {
        list: () => [{ id, name: 'video.mp4', video: true }],
        get: () => null,
        save: () => id,
        remove: () => undefined,
      },
      WebSocketCtor,
    });
    try {
      const [main, avatar] = browser.pages;
      expect(main.evaluated.some((expr) => expr.includes('fallbackVideoBackground'))).toBe(false);
      const requested = new Promise<string>((resolve) => {
        browser.onEvaluate = (expression) => {
          if (expression.includes('fallbackVideoBackground')) resolve(expression);
        };
      });
      browser.gpuCrashCount += 1;
      await expect(requested).resolves.toContain(`fallbackVideoBackground?.("${id}")`);
      expect(avatar.evaluated).toEqual([]);
    } finally {
      await watcher.stop();
    }
  });

  it('injects only the main window, re-injects new main windows and stops cleanly', async () => {
    let current = settings;
    let notify: () => void = () => undefined;
    const watcher = await startWatcher({
      port: browser.port,
      bundle: '/* bundle */',
      loadSettings: () => current,
      watchSettings: (onChange) => {
        notify = onChange;
        return () => undefined;
      },
      WebSocketCtor,
      healthIntervalMs: 60000,
    });
    const [main, avatar] = browser.pages;
    expect(watcher.pages()).toBe(1);
    expect(main.scripts.size).toBe(1);
    expect([...main.scripts.values()][0]).toContain('"dark":"neon"');
    expect(main.evaluated.some((expression) => expression.includes('/* bundle */'))).toBe(true);
    expect(avatar.scripts.size).toBe(0);

    current = normalizeCodexSettings({ palette: { dark: 'black' } });
    const addScriptCallsBefore = browser.commands.filter(
      (cmd) => cmd === 'Page.addScriptToEvaluateOnNewDocument'
    ).length;
    notify();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(main.scripts.size).toBe(1);
    // Hot update uses the lightweight incremental channel instead of re-registering the bundle.
    expect(
      browser.commands.filter((cmd) => cmd === 'Page.addScriptToEvaluateOnNewDocument')
    ).toHaveLength(addScriptCallsBefore);
    const hotUpdate = main.evaluated.at(-1) ?? '';
    expect(hotUpdate).toContain('"dark":"black"');
    expect(hotUpdate).toContain('controller.update(');
    expect(hotUpdate).not.toContain('/* bundle */');

    const second: Page = {
      targetId: 'SECOND',
      url: 'app://-/index.html',
      type: 'page',
      scripts: new Map(),
      evaluated: [],
    };
    browser.pages.push(second);
    browser.broadcast({
      method: 'Target.targetCreated',
      params: { targetInfo: { targetId: 'SECOND', type: 'page', url: 'app://-/index.html' } },
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(watcher.pages()).toBe(2);
    expect(second.scripts.size).toBe(1);
    expect([...second.scripts.values()][0]).toContain('"dark":"black"');

    await watcher.stop();
    expect(main.scripts.size).toBe(0);
    expect(main.evaluated.some((expression) => expression.includes('dispose()'))).toBe(true);
  });

  it('saves panel changes, syncs other windows, and deduplicates disk echo for the origin window', async () => {
    const second: Page = {
      targetId: 'SECOND',
      url: 'app://-/index.html',
      type: 'page',
      scripts: new Map(),
      evaluated: [],
    };
    browser.pages.push(second);
    let current = settings;
    let userCss = '';
    let notifySettings: () => void = () => undefined;
    let notifyEffects: (reload: boolean) => void = () => undefined;
    const patches: unknown[] = [];
    const watcher = await startWatcher({
      port: browser.port,
      bundle: '/* bundle */',
      loadSettings: () => current,
      watchSettings: (onChange) => {
        notifySettings = onChange;
        return () => undefined;
      },
      loadEffects: () => 'globalThis["__woodfishCodexEffects"] = [];',
      loadUserCss: () => userCss,
      watchEffects: (onChange) => {
        notifyEffects = onChange;
        return () => undefined;
      },
      saveSettingsPatch: (patch) => {
        patches.push(patch);
        current = applyCodexSettingsPatch(current, patch);
      },
      WebSocketCtor,
      healthIntervalMs: 60000,
    });
    const [main, avatar] = browser.pages;
    expect(main.bindings).toContain(CODEX_SETTINGS_BINDING);
    expect(avatar.bindings).toBeUndefined();

    const mainEvalsBefore = main.evaluated.length;
    const secondEvalsBefore = second.evaluated.length;
    const call = (
      payload: string,
      name = CODEX_SETTINGS_BINDING,
      sessionId = main.sessionId
    ): void =>
      browser.broadcast({ method: 'Runtime.bindingCalled', sessionId, params: { name, payload } });
    call(JSON.stringify({ palette: { dark: 'dracula' } }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(patches).toEqual([{ palette: { dark: 'dracula' } }]);
    // Origin window already previewed its own edit; only the peer window receives the push.
    expect(main.evaluated).toHaveLength(mainEvalsBefore);
    expect(second.evaluated).toHaveLength(secondEvalsBefore + 1);
    expect(second.evaluated.at(-1)).toContain('"dark":"dracula"');
    expect(second.evaluated.at(-1)).not.toContain('/* bundle */');

    // Subsequent disk watcher events with the same self-written state are deduplicated.
    notifySettings();
    notifyEffects(false);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(main.evaluated).toHaveLength(mainEvalsBefore);
    expect(second.evaluated).toHaveLength(secondEvalsBefore + 1);

    // External user.css edit pushes a lightweight incremental update to every window.
    userCss = ':root { --woodfish-caret-trail-color: #00ff88; }';
    notifyEffects(false);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(main.evaluated).toHaveLength(mainEvalsBefore + 1);
    expect(second.evaluated).toHaveLength(secondEvalsBefore + 2);
    expect(main.evaluated.at(-1)).toContain('--woodfish-caret-trail-color: #00ff88');
    expect(main.evaluated.at(-1)).not.toContain('/* bundle */');

    // Other bindings, unknown sessions, oversized and malformed payloads are ignored.
    call(JSON.stringify({ glass: { enabled: false } }), 'somethingElse');
    call(JSON.stringify({ glass: { enabled: false } }), CODEX_SETTINGS_BINDING, 'session-unknown');
    call(JSON.stringify({ customCss: ['x'.repeat(5000)] }));
    call('{not json');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(patches).toHaveLength(1);
    await watcher.stop();
  });

  it('keeps hot-update payloads far smaller than the ~246 KB overlay bundle', async () => {
    const bigBundle = `/* overlay (build a1b2c3d4) */\nconst _pad = "${'a'.repeat(250_000)}";`;
    let current = settings;
    let effectsScript =
      'globalThis["__woodfishCodexEffects"] = [{ id: "demo", values: { count: 8 } }];';
    let userCss = '';
    let notifySettings: () => void = () => undefined;
    let notifyEffects: (reload: boolean) => void = () => undefined;
    const watcher = await startWatcher({
      port: browser.port,
      bundle: bigBundle,
      loadSettings: () => current,
      watchSettings: (onChange) => {
        notifySettings = onChange;
        return () => undefined;
      },
      loadEffects: () => effectsScript,
      loadUserCss: () => userCss,
      watchEffects: (onChange) => {
        notifyEffects = onChange;
        return () => undefined;
      },
      WebSocketCtor,
      healthIntervalMs: 60000,
    });
    const [main] = browser.pages;
    expect(main.evaluated[0].length).toBeGreaterThan(250_000);
    const coldAddCount = browser.commands.filter(
      (cmd) => cmd === 'Page.addScriptToEvaluateOnNewDocument'
    ).length;
    expect(coldAddCount).toBe(1);

    // 1) Settings-only hot update: tiny payload, no bundle, no effects re-sent.
    current = normalizeCodexSettings({ palette: { dark: 'nord' } });
    notifySettings();
    await new Promise((resolve) => setTimeout(resolve, 100));
    const settingsUpdate = main.evaluated.at(-1) ?? '';
    expect(settingsUpdate.length).toBeLessThan(2000);
    expect(settingsUpdate).not.toContain('_pad');
    expect(settingsUpdate).not.toContain('__woodfishCodexEffects');

    // 2) user.css-only hot update: tiny payload, no bundle, no effects re-sent.
    userCss = ':root { --woodfish-glass-blur: 18px; }';
    notifyEffects(false);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const cssUpdate = main.evaluated.at(-1) ?? '';
    expect(cssUpdate.length).toBeLessThan(2000);
    expect(cssUpdate).toContain('--woodfish-glass-blur: 18px');
    expect(cssUpdate).not.toContain('_pad');
    expect(cssUpdate).not.toContain('__woodfishCodexEffects');

    // 3) Effects params update: sends effects script without the 250 KB bundle.
    effectsScript =
      'globalThis["__woodfishCodexEffects"] = [{ id: "demo", values: { count: 20 } }];';
    notifyEffects(false);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const effectsUpdate = main.evaluated.at(-1) ?? '';
    expect(effectsUpdate.length).toBeLessThan(5000);
    expect(effectsUpdate).toContain('count: 20');
    expect(effectsUpdate).not.toContain('_pad');

    expect(
      browser.commands.filter((cmd) => cmd === 'Page.addScriptToEvaluateOnNewDocument')
    ).toHaveLength(coldAddCount);
    await watcher.stop();
  });

  it('falls back to full cold injection when controller is missing or build/version mismatches', async () => {
    const bundle = '/* overlay (build deadbeef) */\n/* full-bundle-body */';
    let current = settings;
    let notify: () => void = () => undefined;
    const watcher = await startWatcher({
      port: browser.port,
      bundle,
      loadSettings: () => current,
      watchSettings: (onChange) => {
        notify = onChange;
        return () => undefined;
      },
      WebSocketCtor,
      healthIntervalMs: 60000,
    });
    const [main] = browser.pages;
    expect(main.controller).toEqual({
      source: 'cdp',
      version: CODEX_ADAPTER_VERSION,
      build: 'deadbeef',
    });

    // Build mismatch triggers automatic cold injection self-healing.
    main.controller = { source: 'cdp', version: CODEX_ADAPTER_VERSION, build: '00000000' };
    current = normalizeCodexSettings({ palette: { dark: 'black' } });
    notify();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(main.evaluated.at(-1)).toContain('/* full-bundle-body */');
    expect(main.controller?.build).toBe('deadbeef');

    // Missing controller also falls back to cold injection.
    main.controller = null;
    current = normalizeCodexSettings({ palette: { dark: 'dracula' } });
    notify();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(main.evaluated.at(-1)).toContain('/* full-bundle-body */');
    expect((main.controller as FakeController | null)?.build).toBe('deadbeef');

    // Subsequent update returns to the lightweight incremental path.
    current = normalizeCodexSettings({ palette: { dark: 'nord' } });
    notify();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(main.evaluated.at(-1)).toContain('controller.update(');
    expect(main.evaluated.at(-1)).not.toContain('/* full-bundle-body */');

    // User-script owned page yields without cold injection.
    main.controller = { source: 'userscript', version: CODEX_ADAPTER_VERSION, build: 'other' };
    current = normalizeCodexSettings({ palette: { dark: 'neon' } });
    notify();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(main.evaluated.at(-1)).toContain('controller.update(');
    expect(main.evaluated.at(-1)).not.toContain('/* full-bundle-body */');

    await watcher.stop();
  });

  it('invalidates self-write dedupe on external changes so reverting back within 2.5s still pushes', async () => {
    let current = settings;
    let notifySettings: () => void = () => undefined;
    const watcher = await startWatcher({
      port: browser.port,
      bundle: '/* bundle */',
      loadSettings: () => current,
      watchSettings: (onChange) => {
        notifySettings = onChange;
        return () => undefined;
      },
      saveSettingsPatch: (patch) => {
        current = applyCodexSettingsPatch(current, patch);
      },
      WebSocketCtor,
      healthIntervalMs: 60000,
    });
    const [main] = browser.pages;
    const evalsBefore = main.evaluated.length;

    // Step 1: Panel saves B ("dracula") -> origin window skipped, self-write recorded for B.
    browser.broadcast({
      method: 'Runtime.bindingCalled',
      sessionId: main.sessionId,
      params: {
        name: CODEX_SETTINGS_BINDING,
        payload: JSON.stringify({ palette: { dark: 'dracula' } }),
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(main.evaluated).toHaveLength(evalsBefore);

    // Step 2: External edit switches disk to C ("black") -> pushed to MAIN, clearing self-write.
    current = normalizeCodexSettings({ palette: { dark: 'black' } });
    notifySettings();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(main.evaluated).toHaveLength(evalsBefore + 1);
    expect(main.evaluated.at(-1)).toContain('"dark":"black"');

    // Step 3: Within 2.5s, external edit reverts disk back to B ("dracula") -> MUST push to MAIN!
    current = normalizeCodexSettings({ palette: { dark: 'dracula' } });
    notifySettings();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(main.evaluated).toHaveLength(evalsBefore + 2);
    expect(main.evaluated.at(-1)).toContain('"dark":"dracula"');

    await watcher.stop();
  });

  it('does not skip the origin window when concurrent external changes already exist on disk', async () => {
    let current = settings;
    let userCss = '';
    const watcher = await startWatcher({
      port: browser.port,
      bundle: '/* bundle */',
      loadSettings: () => current,
      loadEffects: () => 'globalThis["__woodfishCodexEffects"] = [];',
      loadUserCss: () => userCss,
      saveSettingsPatch: (patch) => {
        current = applyCodexSettingsPatch(current, patch);
      },
      WebSocketCtor,
      healthIntervalMs: 60000,
    });
    const [main] = browser.pages;
    const evalsBefore = main.evaluated.length;

    // External edit changes user.css & light palette BEFORE fs.watch fires, then panel saves dark palette.
    userCss = ':root { --woodfish-external: 1; }';
    current = normalizeCodexSettings({ palette: { dark: 'neon', light: 'light' } });
    browser.broadcast({
      method: 'Runtime.bindingCalled',
      sessionId: main.sessionId,
      params: {
        name: CODEX_SETTINGS_BINDING,
        payload: JSON.stringify({ palette: { dark: 'dracula' } }),
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 100));

    // Origin window MUST receive the merged update so concurrent external edits are never dropped.
    expect(main.evaluated).toHaveLength(evalsBefore + 1);
    expect(main.evaluated.at(-1)).toContain('"dark":"dracula"');
    expect(main.evaluated.at(-1)).toContain('"light":"light"');
    expect(main.evaluated.at(-1)).toContain('--woodfish-external: 1');

    await watcher.stop();
  });

  it('serializes overlapping refreshes and preserves immutable snapshot revisions under slow CDP', async () => {
    let current = settings;
    const watcher = await startWatcher({
      port: browser.port,
      bundle: '/* bundle */',
      loadSettings: () => current,
      WebSocketCtor,
      healthIntervalMs: 60000,
    });
    const [main] = browser.pages;

    let releaseSlow!: () => void;
    const slowGate = new Promise<void>((resolve) => {
      releaseSlow = resolve;
    });
    let activeEvaluates = 0;
    let maxConcurrent = 0;
    browser.onEvaluate = async (expression) => {
      activeEvaluates += 1;
      maxConcurrent = Math.max(maxConcurrent, activeEvaluates);
      try {
        if (expression.includes('"dark":"black"')) {
          await slowGate;
        }
      } finally {
        activeEvaluates -= 1;
      }
    };

    // Start slow refresh for rev 1 ("black").
    current = normalizeCodexSettings({ palette: { dark: 'black' } });
    const first = watcher.refresh();
    await new Promise((resolve) => setTimeout(resolve, 30));

    // While rev 1 is still in flight, queue rev 2 ("dracula") and simulate a page reload.
    current = normalizeCodexSettings({ palette: { dark: 'dracula' } });
    const second = watcher.refresh();
    browser.broadcast({ method: 'Page.loadEventFired', sessionId: main.sessionId, params: {} });
    await new Promise((resolve) => setTimeout(resolve, 30));

    // Release slow rev 1 and wait for all queued refreshes to settle.
    releaseSlow();
    await Promise.all([first, second]);
    await new Promise((resolve) => setTimeout(resolve, 80));

    // Never overlapped two CDP evaluates on the same page; final applied state is rev 2 ("dracula").
    expect(maxConcurrent).toBe(1);
    const updateCalls = main.evaluated.filter((expr) => expr.includes('controller.update('));
    expect(updateCalls.at(-1)).toContain('"dark":"dracula"');

    await watcher.stop();
  });

  it('opens and resets user.css when the page asks through the reload binding', async () => {
    const actions: string[] = [];
    const watcher = await startWatcher({
      port: browser.port,
      bundle: '/* bundle */',
      loadSettings: () => settings,
      loadEffects: () => '',
      userCss: { open: () => actions.push('open'), reset: () => actions.push('reset') },
      WebSocketCtor,
      healthIntervalMs: 60000,
    });
    const [main] = browser.pages;
    const call = (payload: string): void =>
      browser.broadcast({
        method: 'Runtime.bindingCalled',
        sessionId: main.sessionId,
        params: { name: CODEX_RELOAD_BINDING, payload },
      });
    const evaluations = main.evaluated.length;
    call('open-user-css');
    call('reset-user-css');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(actions).toEqual(['open', 'reset']);
    expect(main.evaluated).toHaveLength(evaluations);
    call('reload');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(main.evaluated.length).toBeGreaterThan(evaluations);
    await watcher.stop();
  });

  it('skips re-injection when the settings did not change', async () => {
    let notify: () => void = () => undefined;
    const watcher = await startWatcher({
      port: browser.port,
      bundle: '/* bundle */',
      loadSettings: () => settings,
      watchSettings: (onChange) => {
        notify = onChange;
        return () => undefined;
      },
      WebSocketCtor,
      healthIntervalMs: 60000,
    });
    const [main] = browser.pages;
    const evaluations = main.evaluated.length;
    notify();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(main.evaluated).toHaveLength(evaluations);
    await watcher.refresh(true);
    expect(main.evaluated.length).toBeGreaterThan(evaluations);
    await watcher.stop();
  });

  it('resolves `closed` when Codex goes away', async () => {
    const watcher = await startWatcher({
      port: browser.port,
      bundle: '',
      loadSettings: () => settings,
      WebSocketCtor,
    });
    browser.closeAll();
    await expect(watcher.closed).resolves.toBeUndefined();
  });

  it('refuses a browser endpoint that points elsewhere', async () => {
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          Browser: 'x',
          'Protocol-Version': '1.3',
          webSocketDebuggerUrl: 'ws://evil.example:80/devtools/browser/x',
        })
      )) as unknown as typeof fetch;
    await expect(
      startWatcher({
        port: browser.port,
        bundle: '',
        loadSettings: () => settings,
        WebSocketCtor,
        fetchImpl,
      })
    ).rejects.toThrow('拒绝连接');
  });
});
