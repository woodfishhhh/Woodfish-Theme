import * as fs from 'node:fs';
import type { FileHandle } from 'node:fs/promises';

export const SCENE_ENGINE_MAX_BYTES = 4 * 1024 * 1024;
const ENGINE_TAG = 'woodfish-3.1.1';

async function withEngineFile<T>(
  file: string,
  read: (handle: FileHandle, size: number) => Promise<T> | T
): Promise<T> {
  // O_NOFOLLOW is not available on Windows. Use lstat there as well and verify the opened file.
  const before = await fs.promises.lstat(file);
  if (!before.isFile()) throw new Error('场景渲染器必须是常规文件');
  const fd = await fs.promises.open(
    file,
    fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0)
  );
  try {
    const stat = await fd.stat();
    if (!stat.isFile() || stat.dev !== before.dev || stat.ino !== before.ino)
      throw new Error('场景渲染器必须是常规文件');
    if (stat.size <= 0 || stat.size > SCENE_ENGINE_MAX_BYTES)
      throw new Error('场景渲染器为空或超过 4 MiB');
    return await read(fd, stat.size);
  } finally {
    await fd.close();
  }
}

export async function hasLocalSceneEngine(file: string): Promise<boolean> {
  try {
    return await withEngineFile(file, () => true);
  } catch {
    return false;
  }
}

export function readLocalSceneEngine(file: string): Promise<string> {
  return withEngineFile(file, async (fd, size) => {
    const data = Buffer.alloc(size + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await fd.read(data, offset, data.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== size) throw new Error('读取场景渲染器时文件已变化');
    return data.toString('utf8', 0, size);
  });
}

function replaceRequired(source: string, label: string, before: string, after: string): string {
  const at = source.indexOf(before);
  if (at < 0 || source.indexOf(before, at + before.length) !== -1)
    throw new Error('不兼容的 WebWallGL 渲染器，请重新构建本地渲染器（' + label + '）');
  return source.slice(0, at) + after + source.slice(at + before.length);
}

export const localSceneEngineReady =
  'globalThis.__woodfishLocalSceneEngine?.tag === ' +
  JSON.stringify(ENGINE_TAG) +
  ' && typeof globalThis.__woodfishLocalSceneEngine.createScene === "function"';

export function localSceneEngine(source: string): string {
  let patched = replaceRequired(
    source,
    'font',
    'new FontFace(be,`url(${$e})`)',
    'new FontFace(be,se)'
  );
  patched = replaceRequired(
    patched,
    'bake',
    'webSandbox:e.webSandbox,localAssets:e.localAssets',
    'webSandbox:e.webSandbox,localAssets:e.localAssets,bake:e.bake'
  );
  patched = replaceRequired(
    patched,
    'clock',
    'for(const C of Vn)C.lastKey=null;',
    'for(const C of Vn){const text=C.layer.srcObject?.text,key=$r(text);' +
      'if(key?.startsWith("woodfishClock")&&key in R&&typeof text.value==="string")' +
      'C.layer.text=text.value;C.lastKey=null;}'
  );
  patched = replaceRequired(
    patched,
    'contextmenu',
    '(()=>{const t=e=>e.preventDefault();window.addEventListener("contextmenu",t,!0),document.addEventListener("contextmenu",t,!0),window.__blockContextMenu=e=>e.addEventListener("contextmenu",t,!0)})();',
    ''
  );
  // Keep both the debug writes and their upstream cleanup away from Codex's real window.
  patched = replaceRequired(
    patched,
    'debug cleanup',
    'const e=window;for(const n of Ym)',
    'const e=globalThis;for(const n of Ym)'
  );
  patched = replaceRequired(
    patched,
    'animation debug log',
    'const pe=window,ye=pe.__animEventLog',
    'const pe=globalThis,ye=pe.__animEventLog'
  );
  patched = patched.replace(/\bwindow\.(?=__\w+)/g, 'globalThis.');
  // Scope the library's asset requests without changing Codex's own fetch.
  return `(() => {
    if (${localSceneEngineReady}) return;
    const fetch = (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      return /^(blob:|data:)/i.test(url)
        ? globalThis.fetch(input, init)
        : Promise.reject(new Error('Only local scene assets are allowed'));
    };
    const local = {};
    ((globalThis) => { ${patched}\n })(local);
    const engine = local.WebWallGL;
    if (typeof engine?.createScene !== "function") throw new Error("无效的本地场景渲染器");
    const clearDebug = () => {
      for (const key of Object.keys(local)) if (key.startsWith("__")) delete local[key];
    };
    globalThis.__woodfishLocalSceneEngine = {
      tag: ${JSON.stringify(ENGINE_TAG)},
      createScene(...args) {
        try {
          const scene = engine.createScene(...args);
          const destroy = scene.destroy;
          scene.destroy = function (...args) {
            try { return destroy.apply(this, args); }
            finally { clearDebug(); }
          };
          return scene;
        } catch (error) {
          clearDebug();
          throw error;
        }
      }
    };
  })()`;
}
