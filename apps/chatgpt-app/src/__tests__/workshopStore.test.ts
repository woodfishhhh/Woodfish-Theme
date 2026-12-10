import { CODEX_BACKGROUND_BINDING, CodexBackgroundRequest } from '../protocol';
import { BackgroundStore, createBackgroundStore } from '../renderer/background';

describe('renderer Workshop background store', () => {
  const id = 'we-1234567890';
  const globals = globalThis as unknown as Record<string, unknown>;
  let store: BackgroundStore;
  let requests: CodexBackgroundRequest[];
  let binding: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    requests = [];
    binding = jest.fn((payload: string) => requests.push(JSON.parse(payload)));
    globals[CODEX_BACKGROUND_BINDING] = binding;
    store = createBackgroundStore('cdp');
  });

  afterEach(() => {
    store.dispose();
    delete globals[CODEX_BACKGROUND_BINDING];
    jest.useRealTimers();
  });

  it('returns an empty disabled Workshop list without invoking the binding', async () => {
    await expect(store.listWorkshop!()).resolves.toEqual([]);
    expect(binding).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each(['get', 'getThumbnail'] as const)(
    'rejects disabled Workshop %s without invoking or waiting for the binding',
    async (method) => {
      delete globals[CODEX_BACKGROUND_BINDING];
      await expect(store[method]!(id)).rejects.toThrow('创意工坊未启用');
      expect(binding).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
    }
  );

  it.each(['get', 'getThumbnail'] as const)(
    'rejects a pending Workshop %s immediately on opt-out and clears its timeout',
    async (method) => {
      store.setWorkshopEnabled!(true);
      const pending = store[method]!(id);
      await Promise.resolve();
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({
        type: method === 'get' ? 'get' : 'get-thumbnail',
        id,
      });
      expect(jest.getTimerCount()).toBe(1);

      const rejected = expect(pending).rejects.toThrow('创意工坊未启用');
      store.setWorkshopEnabled!(false);
      await rejected;
      expect(jest.getTimerCount()).toBe(0);
      expect(binding).toHaveBeenCalledTimes(1);
    }
  );

  it.each(['image/png', 'video/mp4'])(
    'ignores a late %s reply after opt-out and refetches rather than using a cached reply',
    async (type) => {
      store.setWorkshopEnabled!(true);
      const pending = store.get(id);
      await Promise.resolve();
      const firstNonce = requests[0].nonce;
      const rejected = expect(pending).rejects.toThrow('创意工坊未启用');
      store.setWorkshopEnabled!(false);
      await rejected;

      store.reply(firstNonce, { ok: true, type, data: btoa('stale') });
      await expect(store.get(id)).rejects.toThrow('创意工坊未启用');
      expect(binding).toHaveBeenCalledTimes(1);

      store.setWorkshopEnabled!(true);
      const refreshed = store.get(id);
      await Promise.resolve();
      expect(binding).toHaveBeenCalledTimes(2);
      expect(requests[1]).toMatchObject({ type: 'get', id });
      expect(requests[1].nonce).not.toBe(firstNonce);
      store.reply(requests[1].nonce, { ok: true, type, data: btoa('fresh-content') });
      await expect(refreshed).resolves.toMatchObject({ type, size: 'fresh-content'.length });
      expect(jest.getTimerCount()).toBe(0);
    }
  );

  it('wraps a non-Error scene abort reason and clears the request timeout', async () => {
    store.setWorkshopEnabled!(true);
    const controller = new AbortController();
    const pending = store.getScene!(id, controller.signal);
    await Promise.resolve();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ type: 'get-scene', id });
    expect(jest.getTimerCount()).toBe(1);

    controller.abort('切换壁纸');
    await expect(pending).rejects.toThrow('场景请求已取消');
    await expect(pending).rejects.toHaveProperty('cause', '切换壁纸');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('invalidates a pending Workshop list on opt-out and ignores its late entries', async () => {
    store.setWorkshopEnabled!(true);
    const pending = store.listWorkshop!();
    await Promise.resolve();
    expect(requests[0]).toMatchObject({ type: 'list-workshop' });
    const firstNonce = requests[0].nonce;
    const rejected = expect(pending).rejects.toThrow('创意工坊未启用');
    store.setWorkshopEnabled!(false);
    await rejected;
    expect(jest.getTimerCount()).toBe(0);

    store.reply(firstNonce, {
      ok: true,
      workshop: [{ id, name: 'stale item', kind: 'image' }],
    });
    await expect(store.listWorkshop!()).resolves.toEqual([]);
    expect(binding).toHaveBeenCalledTimes(1);

    store.setWorkshopEnabled!(true);
    const refreshed = store.listWorkshop!();
    await Promise.resolve();
    expect(binding).toHaveBeenCalledTimes(2);
    store.reply(requests[1].nonce, { ok: true, workshop: [] });
    await expect(refreshed).resolves.toEqual([]);
  });

  describe.each(['get', 'getThumbnail', 'listWorkshop'] as const)(
    'same-turn Workshop %s reply invalidation',
    (method) => {
      it.each([false, true])(
        'rejects a resolved transport reply after opt-out before its continuation (re-enable: %s)',
        async (reenable) => {
          const request = () =>
            method === 'listWorkshop' ? store.listWorkshop!() : store[method]!(id);
          store.setWorkshopEnabled!(true);
          const pending = request();
          await Promise.resolve();
          expect(requests).toHaveLength(1);
          const firstNonce = requests[0].nonce;
          const rejected = expect(pending).rejects.toThrow(/创意工坊/);

          // Keep these in one turn: reply removes the pending entry, but its consumer
          // must still honor a changed opt-in revision before exposing the answer.
          store.reply(firstNonce, {
            ok: true,
            type: 'image/png',
            data: btoa('stale-content'),
            workshop: [{ id, name: 'stale item', kind: 'image' }],
          });
          store.setWorkshopEnabled!(false);
          if (reenable) store.setWorkshopEnabled!(true);
          await rejected;
          expect(jest.getTimerCount()).toBe(0);

          store.setWorkshopEnabled!(true);
          const refreshed = request();
          await Promise.resolve();
          expect(binding).toHaveBeenCalledTimes(2);
          expect(requests[1].nonce).not.toBe(firstNonce);
          store.reply(requests[1].nonce, {
            ok: true,
            type: 'image/png',
            data: btoa('fresh'),
            workshop: [],
          });
          if (method === 'listWorkshop') {
            await expect(refreshed).resolves.toEqual([]);
          } else {
            await expect(refreshed).resolves.toMatchObject({ type: 'image/png', size: 5 });
          }
          expect(jest.getTimerCount()).toBe(0);
        }
      );
    }
  );

  it('invalidates a request still waiting for a binding across opt-out and re-enable', async () => {
    delete globals[CODEX_BACKGROUND_BINDING];
    store.setWorkshopEnabled!(true);
    const pending = store.get(id);
    const rejected = expect(pending).rejects.toThrow('创意工坊设置已改变');
    store.setWorkshopEnabled!(false);
    store.setWorkshopEnabled!(true);
    globals[CODEX_BACKGROUND_BINDING] = binding;
    await jest.advanceTimersByTimeAsync(200);
    await rejected;
    expect(binding).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });
});
