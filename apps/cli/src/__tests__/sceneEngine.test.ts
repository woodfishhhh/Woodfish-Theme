import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runInNewContext } from 'node:vm';
import {
  hasLocalSceneEngine,
  localSceneEngine,
  localSceneEngineReady,
  readLocalSceneEngine,
  SCENE_ENGINE_MAX_BYTES,
} from '../inject/sceneEngine';

const source = fs.readFileSync(require.resolve('webwallgl'), 'utf8');

function scope() {
  return {
    window: Object.assign(new EventTarget(), { __scene: 'host-owned value' }),
    document: new EventTarget(),
    TextDecoder,
    TextEncoder,
    URL,
    Request,
  };
}

it('loads the installed WebWallGL without intercepting the host context menu', () => {
  const host = scope();
  const listener = jest.fn();
  host.window.addEventListener('contextmenu', listener);
  runInNewContext(localSceneEngine(source), host);
  expect(runInNewContext(localSceneEngineReady, host)).toBe(true);
  for (const target of [host.window, host.document]) {
    const event = new Event('contextmenu', { cancelable: true });
    expect(target.dispatchEvent(event)).toBe(true);
    expect(event.defaultPrevented).toBe(false);
  }
  expect(listener).toHaveBeenCalledTimes(1);
});

it('keeps scene debug references private and clears them even when destroy throws', () => {
  const host = scope();
  const fixture = `
    globalThis.WebWallGL = {
      createScene() {
        window.__scene = { layers: [] };
        window.__memStats = () => window.__scene;
        return {
          debug: () => window.__memStats?.(),
          destroy() { throw new Error("renderer teardown failed"); }
        };
      }
    };
  `;
  runInNewContext(localSceneEngine(source + '\n' + fixture), host);
  const scene = runInNewContext('globalThis.__woodfishLocalSceneEngine.createScene()', host) as {
    debug(): unknown;
    destroy(): void;
  };
  expect(scene.debug()).toEqual({ layers: [] });
  expect(host.window.__scene).toBe('host-owned value');
  expect(host.window).not.toHaveProperty('__memStats');
  expect(() => scene.destroy()).toThrow('renderer teardown failed');
  expect(scene.debug()).toBeUndefined();
  expect(host.window.__scene).toBe('host-owned value');
});

it.each([
  ['font', 'new FontFace(be,`url(${$e})`)'],
  ['bake', 'webSandbox:e.webSandbox,localAssets:e.localAssets'],
  ['clock', 'for(const C of Vn)C.lastKey=null;'],
  ['contextmenu', 'window.addEventListener("contextmenu",t,!0)'],
])('rejects a build missing the %s patch site', (label, marker) => {
  expect(source).toContain(marker);
  expect(() => localSceneEngine(source.replace(marker, ''))).toThrow(label);
});

it('reads only nonempty regular renderer files within the size limit', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'woodfish-scene-engine-'));
  const file = path.join(dir, 'woodfish-scene-engine.js');
  const target = path.join(dir, 'target.js');
  try {
    expect(await hasLocalSceneEngine(file)).toBe(false);
    expect(await hasLocalSceneEngine(dir)).toBe(false);
    await expect(readLocalSceneEngine(dir)).rejects.toThrow('常规文件');
    fs.writeFileSync(file, source);
    expect(await hasLocalSceneEngine(file)).toBe(true);
    expect(await readLocalSceneEngine(file)).toBe(source);
    fs.truncateSync(file, SCENE_ENGINE_MAX_BYTES + 1);
    expect(await hasLocalSceneEngine(file)).toBe(false);
    await expect(readLocalSceneEngine(file)).rejects.toThrow('4 MiB');
    fs.truncateSync(file, 0);
    expect(await hasLocalSceneEngine(file)).toBe(false);
    fs.renameSync(file, target);
    fs.writeFileSync(target, source);
    try {
      fs.symlinkSync(target, file, 'file');
    } catch (error) {
      if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM')
        throw error;
      // Unprivileged Windows runners cannot always create file symlinks; try a junction.
      const folder = path.join(dir, 'target-dir');
      fs.mkdirSync(folder);
      fs.symlinkSync(folder, file, 'junction');
    }
    expect(await hasLocalSceneEngine(file)).toBe(false);
    await expect(readLocalSceneEngine(file)).rejects.toThrow('常规文件');
  } finally {
    fs.rmSync(dir, { force: true, recursive: true });
  }
});
