const NOT_SET = -1;
const STYLE_BITS = { italic: 1, bold: 2, underline: 4, strikethrough: 8 };

const parseFontStyle = (text) =>
  text === undefined ? NOT_SET : text.split(/\s+/).reduce((b, w) => b | (STYLE_BITS[w] ?? 0), 0);

const depthOf = (scope) => {
  let d = 1;
  for (let i = 0; i < scope.length; i++) if (scope.charCodeAt(i) === 46) d++;
  return d;
};

const rootOf = (scope) => {
  const dot = scope.indexOf('.');
  return dot === -1 ? scope : scope.slice(0, dot);
};

const isPrefix = (prefix, scope) =>
  scope === prefix ||
  (scope.length > prefix.length &&
    scope.startsWith(prefix) &&
    scope.charCodeAt(prefix.length) === 46);

const sameParents = (a, b) =>
  (a === null && b === null) || (a && b && a.length === b.length && a.every((v, i) => v === b[i]));

function parentsMatch(parents, scopes, limit) {
  if (parents === null) return true;
  let next = 0;
  for (let i = limit - 1; i >= 0 && next < parents.length; i--) {
    if (isPrefix(parents[next], scopes[i])) next++;
  }
  return next === parents.length;
}

function compareParents(a, b) {
  const left = a ?? [];
  const right = b ?? [];
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    if (left[i].length !== right[i].length) return right[i].length - left[i].length;
  }
  return right.length - left.length;
}

function indexRules(tokenColors) {
  const byRoot = new Map();
  tokenColors.forEach(({ scope, settings }, order) => {
    if (!scope || !settings) return;
    const style = {
      foreground: settings.foreground,
      fontStyle: parseFontStyle(settings.fontStyle),
    };
    const list = (Array.isArray(scope) ? scope : [scope])
      .flatMap((e) => e.split(','))
      .map((e) => e.trim())
      .filter(Boolean);
    for (const selector of list) {
      const parts = selector.split(/\s+/);
      const leaf = parts[parts.length - 1];
      const root = rootOf(leaf);
      let bucket = byRoot.get(root);
      if (!bucket) byRoot.set(root, (bucket = []));
      bucket.push({
        scope: leaf,
        depth: depthOf(leaf),
        parents: parts.length > 1 ? parts.slice(0, -1).reverse() : null,
        order,
        ...style,
      });
    }
  });
  return byRoot;
}

function candidatesFor(byRoot, scope) {
  const bucket = byRoot.get(rootOf(scope));
  if (!bucket) return [];
  const ordered = bucket
    .filter((r) => isPrefix(r.scope, scope))
    .sort(
      (a, b) =>
        a.depth - b.depth ||
        Number(a.parents !== null) - Number(b.parents !== null) ||
        a.order - b.order
    );
  const merged = [];
  for (const rule of ordered) {
    let into = merged.find((m) => sameParents(m.parents, rule.parents));
    if (!into) {
      const base = rule.parents ? merged.find((m) => m.parents === null) : null;
      into = {
        parents: rule.parents,
        depth: 0,
        foreground: base?.foreground,
        fontStyle: base?.fontStyle ?? NOT_SET,
      };
      merged.push(into);
    }
    into.depth = rule.depth;
    if (rule.foreground !== undefined) into.foreground = rule.foreground;
    if (rule.fontStyle !== NOT_SET) into.fontStyle = rule.fontStyle;
  }
  return merged.sort((a, b) => b.depth - a.depth || compareParents(a.parents, b.parents));
}

function createResolver(tokenColors) {
  const byRoot = indexRules(tokenColors);
  const cache = new Map();
  return (stack) => {
    const scopes = stack.split(/\s+/);
    let foreground;
    let fontStyle = 0;
    for (let i = 0; i < scopes.length; i++) {
      const scope = scopes[i];
      let cands = cache.get(scope);
      if (!cands) cache.set(scope, (cands = candidatesFor(byRoot, scope)));
      for (let j = 0; j < cands.length; j++) {
        const hit = cands[j];
        if (!parentsMatch(hit.parents, scopes, i)) continue;
        if (hit.foreground !== undefined) foreground = hit.foreground;
        if (hit.fontStyle !== NOT_SET) fontStyle = hit.fontStyle;
        break;
      }
    }
    return { foreground, fontStyle };
  };
}

module.exports = { createResolver, STYLE_BITS };
