export function localSceneEngine(source: string): string {
  const patched = source
    .replace('new FontFace(be,`url(${$e})`)', 'new FontFace(be,se)')
    .replace(
      'webSandbox:e.webSandbox,localAssets:e.localAssets',
      'webSandbox:e.webSandbox,localAssets:e.localAssets,bake:e.bake'
    )
    .replace(
      'for(const C of Vn)C.lastKey=null;',
      'for(const C of Vn){const text=C.layer.srcObject?.text,key=$r(text);' +
        'if(key?.startsWith("woodfishClock")&&key in R&&typeof text.value==="string")' +
        'C.layer.text=text.value;C.lastKey=null;}'
    );
  // Scope the library's asset requests without changing Codex's own fetch.
  return `(() => {
    if (globalThis.__woodfishLocalSceneEngine) return;
    const fetch = (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      return /^(blob:|data:)/i.test(url)
        ? globalThis.fetch(input, init)
        : Promise.reject(new Error('Only local scene assets are allowed'));
    };
    const local = {};
    ((globalThis) => { ${patched}\n })(local);
    globalThis.__woodfishLocalSceneEngine = local.WebWallGL;
  })()`;
}
