import { eligible, scaleNativeLength } from './squircle';

const LENGTH = /^(\d*\.?\d+)(px|rem|em)$/;
const FULL = /%|infinity|--(?:radius-full|vscode-cornerRadius-circle)\b/;
const RADIUS = /^border(?:-(?:top|bottom)-(?:left|right)|-(?:start|end)-(?:start|end))?-radius$/;
const KEYWORD = /^(inherit|initial|unset|revert|revert-layer)$/;
const nativeCornerCache = new Map<string, { radius: string; shape: string }>();

function originalRadii(value: string): string {
  if (!value.includes('var(')) return value;
  const variable = /var\(\s*(--[\w-]+)\s*/gi;
  let out = '';
  let end = 0;
  for (let m = variable.exec(value); m; m = variable.exec(value)) {
    const name = m[1];
    const args = variable.lastIndex;
    let close = args;
    let depth = 1;
    for (; close < value.length && depth; close += 1) {
      if (value[close] === '(') depth += 1;
      else if (value[close] === ')') depth -= 1;
    }
    const inner = depth === 0 ? value.slice(args, close - 1) : value.slice(args);
    const raw = `var(${name}${originalRadii(inner)})`;
    out +=
      value.slice(end, m.index) +
      (/radius/i.test(name) && !/^--woodfish-/i.test(name)
        ? `var(--woodfish-original${name}, ${raw})`
        : raw);
    end = variable.lastIndex = close;
  }
  return out + value.slice(end);
}

export function nativeCorner(value: string): { radius: string; shape: string } {
  const cached = nativeCornerCache.get(value);
  if (cached) return { ...cached };
  let res: { radius: string; shape: string };
  if (FULL.test(value) || /^0(?:px)?$/.test(value)) {
    res = { radius: value, shape: 'round' };
  } else if (KEYWORD.test(value)) {
    res = { radius: value, shape: value };
  } else {
    const fixed = LENGTH.exec(value);
    if (fixed && fixed[2] === 'px') {
      const r = Number(fixed[1]);
      res =
        r < 5 || r >= 100
          ? { radius: value, shape: 'round' }
          : {
              radius: `calc(${value} * var(--squircle-k, 1))`,
              shape: 'var(--squircle-shape, round)',
            };
    } else {
      const raw = originalRadii(value);
      res = {
        radius: scaleNativeLength(raw),
        shape: `var(--woodfish-native-shape, superellipse(calc(1 + (var(--squircle-exponent, 2) - 1) * ${eligible(raw)})))`,
      };
    }
  }
  if (nativeCornerCache.size >= 512) nativeCornerCache.clear();
  nativeCornerCache.set(value, res);
  return { ...res };
}

function splitTokens(v: string): string[] {
  const words: string[] = [];
  let start = 0;
  let depth = 0;
  for (let i = 0; i <= v.length; i += 1) {
    const ch = v[i];
    if (ch === '(') depth += 1;
    else if (ch === ')' && depth > 0) depth -= 1;
    if (!depth && (i === v.length || /\s/.test(ch))) {
      if (i > start) words.push(v.slice(start, i));
      start = i + 1;
    }
  }
  return words;
}

function declarations(style: CSSStyleDeclaration): string {
  const result: string[] = [];
  const props = new Set(Array.from(style));
  const shorthand = style.getPropertyValue('border-radius');
  if (shorthand) props.add('border-radius');
  for (const prop of props) {
    if (prop.startsWith('--') && /radius/i.test(prop) && !prop.startsWith('--woodfish-')) {
      result.push(`--woodfish-original${prop}:${originalRadii(style.getPropertyValue(prop))}`);
      continue;
    }
    if ((shorthand && /^border-(top|bottom)-/.test(prop)) || !RADIUS.test(prop)) continue;
    const v = style.getPropertyValue(prop).trim();
    if (!v || v.includes('/')) continue;
    const words = splitTokens(v);
    if (!words.length || words.length > 4) continue;
    const corners = words.map(nativeCorner);
    const imp = style.getPropertyPriority(prop) ? ' !important' : '';
    result.push(`${prop}:${corners.map((c) => c.radius).join(' ')}${imp}`);
    const shape = prop.replace('border', 'corner').replace('radius', 'shape');
    if (!style.getPropertyValue(shape)) {
      result.push(`${shape}:${corners.map((c) => c.shape).join(' ')}${imp}`);
    }
  }
  return result.join(';');
}

function mirror(rules: CSSRuleList): string {
  const out: string[] = [];
  for (let i = 0; i < rules.length; i += 1) {
    const rule = rules[i];
    if (rule instanceof CSSStyleRule) {
      const decl = declarations(rule.style);
      const nested = rule.cssRules?.length ? mirror(rule.cssRules) : '';
      if (decl || nested) out.push(`${rule.selectorText}{${decl};${nested}}`);
    } else if (
      'cssRules' in rule &&
      /^(?:@media|@supports|@container|@layer|@scope)\b/.test(rule.cssText)
    ) {
      const nested = mirror((rule as CSSGroupingRule).cssRules);
      if (nested) out.push(`${rule.cssText.slice(0, rule.cssText.indexOf('{'))}{${nested}}`);
    }
  }
  return out.join('\n');
}

function readSheetRules(sheet: CSSStyleSheet): CSSRuleList | null {
  try {
    return sheet.cssRules;
  } catch (err) {
    if (
      (err instanceof DOMException || (typeof err === 'object' && err !== null && 'name' in err)) &&
      (err as { name?: unknown }).name === 'SecurityError'
    ) {
      return null;
    }
    throw err;
  }
}

type SheetNode = HTMLStyleElement | HTMLLinkElement;

export function startNativeCorners(): () => void {
  if (!globalThis.CSS?.supports?.('corner-shape', 'squircle')) return () => undefined;
  const copies = new Map<SheetNode, HTMLStyleElement>();
  const scan = (node: Node): void => {
    if (
      !(node instanceof HTMLStyleElement || node instanceof HTMLLinkElement) ||
      !node.sheet ||
      (node.id.includes('woodfish') &&
        !/fx-(?:accent|caret|glass|stream-cursor)-js$/.test(node.id)) ||
      node.hasAttribute('data-woodfish-native-corners') ||
      node.hasAttribute('data-woodfish-theme') ||
      node.hasAttribute('data-woodfish-user-css')
    ) {
      return;
    }
    const rules = readSheetRules(node.sheet);
    if (!rules) return;
    const css = mirror(rules);
    let copy = copies.get(node);
    if (!css) {
      copy?.remove();
      copies.delete(node);
      return;
    }
    if (!copy) {
      copy = document.createElement('style');
      copy.setAttribute('data-woodfish-native-corners', '');
      copy.media = node.media;
      copy.nonce = node.nonce;
      copies.set(node, copy);
      node.after(copy);
    }
    copy.textContent = css;
  };
  for (const sheet of Array.from(document.styleSheets)) if (sheet.ownerNode) scan(sheet.ownerNode);
  const observer = new MutationObserver((records) => {
    const changed = new Set<Node>();
    for (const r of records) {
      changed.add(r.target);
      r.addedNodes.forEach((n) => changed.add(n));
      r.removedNodes.forEach((n) => {
        if (n instanceof HTMLStyleElement || n instanceof HTMLLinkElement) {
          copies.get(n)?.remove();
          copies.delete(n);
        }
      });
    }
    changed.forEach(scan);
  });
  observer.observe(document.head, { childList: true, subtree: true });

  const roots = new WeakSet<ShadowRoot>();
  const adopted = new Set<HTMLStyleElement>();
  const enterShadow = (event: Event): void => {
    for (const root of event.composedPath()) {
      if (!(root instanceof ShadowRoot) || roots.has(root)) continue;
      roots.add(root);
      for (const [s] of copies) if (!s.isConnected) copies.delete(s);
      for (const c of adopted) if (!c.isConnected) adopted.delete(c);
      for (const sheet of Array.from(root.styleSheets ?? [])) {
        if (sheet.ownerNode) scan(sheet.ownerNode);
      }
      const css = (root.adoptedStyleSheets ?? [])
        .map((sheet) => {
          const rules = readSheetRules(sheet);
          return rules ? mirror(rules) : '';
        })
        .filter(Boolean)
        .join('\n');
      if (css) {
        const copy = document.createElement('style');
        copy.setAttribute('data-woodfish-native-corners', '');
        copy.textContent = css;
        root.append(copy);
        adopted.add(copy);
      }
    }
  };
  const loaded = (e: Event): void => {
    if (e.target instanceof HTMLLinkElement) scan(e.target);
  };
  document.addEventListener('focusin', enterShadow, true);
  document.addEventListener('pointerover', enterShadow, true);
  document.addEventListener('load', loaded, true);
  return () => {
    document.removeEventListener('focusin', enterShadow, true);
    document.removeEventListener('pointerover', enterShadow, true);
    document.removeEventListener('load', loaded, true);
    observer.disconnect();
    adopted.forEach((c) => c.remove());
    copies.forEach((c) => c.remove());
  };
}
