import { nativeCorner, startNativeCorners } from '../nativeCorners';
import {
  buildHostCornerCss,
  buildSquircleCss,
  prepareCornerRadii,
  squircleExponent,
} from '../squircle';

it('scales rectangles only on supporting engines and preserves pills, circles and inherited corners', () => {
  const css = buildSquircleCss(
    prepareCornerRadii(
      '.a { border-radius: 8px; } .pill { border-radius: 999px; } .circle { border-radius: 50%; } .child { border-radius: inherit; }'
    )
  );
  expect(css).toContain('@supports (corner-shape: squircle)');
  expect(css).toContain('--squircle-k: 1.78');
  expect(css).toContain('calc(8px * var(--squircle-k, 1))');
  expect(css).toContain('999px; corner-shape: round');
  expect(css).toContain('50%; corner-shape: round');
  expect(css).toContain('inherit; corner-shape: inherit');
});

it.each([
  '0',
  '0.5px',
  '2px',
  '4.99px',
  '100px',
  '999px',
  '50%',
  '100%',
  'calc(infinity * 1px)',
  'var(--radius-full)',
  'var(--vscode-cornerRadius-circle)',
])('keeps the original circular geometry of %s', (radius) => {
  expect(nativeCorner(radius)).toEqual({ radius, shape: 'round' });
});
it('scales a 5px native radius once and leaves token geometry to the theme', () => {
  expect(nativeCorner('5px').radius).toContain('5px * var(--squircle-k, 1)');
  expect(nativeCorner('var(--radius-lg)').radius).toContain(
    'var(--woodfish-original--radius-lg, var(--radius-lg))'
  );
  const css = buildHostCornerCss(':root', ['--radius-lg'], '.rounded-full');
  expect(css).toContain('--woodfish-original--radius-lg: var(--radius-lg)');
  expect(css).toContain('.rounded-full,');
  expect(css).toContain('--woodfish-native-shape: round');
});

it('adds and removes only companion sheets, including a menu stylesheet loaded after startup', async () => {
  const native = document.createElement('style');
  native.textContent = '.card { border-radius: 8px; } .badge { border-radius: 50%; }';
  document.head.append(native);
  // jsdom omits the ownerNode that the browser exposes for a style element.
  Object.defineProperty(native.sheet!, 'ownerNode', { value: native });
  const sourceRule = native.sheet!.cssRules[0];
  const cssDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'CSS');
  const ruleDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'CSSStyleRule');
  Object.defineProperty(globalThis, 'CSS', { configurable: true, value: { supports: () => true } });
  Object.defineProperty(globalThis, 'CSSStyleRule', {
    configurable: true,
    value: sourceRule.constructor,
  });
  const menu = document.createElement('style');
  const stop = startNativeCorners();
  try {
    menu.textContent = '.menu {border-radius: 4px;}';
    document.head.append(menu);
    await Promise.resolve();
    expect(menu.nextElementSibling?.textContent).toContain('corner-shape:round');
    expect(native.nextElementSibling?.textContent).toContain('8px * var(--squircle-k, 1)');
    stop();
    expect(document.querySelector('[data-woodfish-native-corners]')).toBeNull();
    expect(native.sheet!.cssRules[0]).toBe(sourceRule);
    expect(native.textContent).toBe('.card { border-radius: 8px; } .badge { border-radius: 50%; }');
  } finally {
    stop();
    native.remove();
    menu.remove();
    if (cssDescriptor) Object.defineProperty(globalThis, 'CSS', cssDescriptor);
    else Reflect.deleteProperty(globalThis, 'CSS');
    if (ruleDescriptor) Object.defineProperty(globalThis, 'CSSStyleRule', ruleDescriptor);
    else Reflect.deleteProperty(globalThis, 'CSSStyleRule');
  }
});

it('preserves fallback values while reading the unscaled primary and fallback tokens', () => {
  const input = 'var(--vscode-cornerRadius-large, var(--radius-md, 8px))';
  const raw =
    'var(--woodfish-original--vscode-cornerRadius-large, var(--vscode-cornerRadius-large, var(--woodfish-original--radius-md, var(--radius-md, 8px))))';
  expect(nativeCorner(input).radius).toContain(raw);
  expect(nativeCorner(input).shape).toContain(raw);
  expect(nativeCorner(input).shape).toContain('(var(--squircle-exponent, 2) - 1) *');

  const first = nativeCorner('8px');
  const expectedRadius = first.radius;
  first.radius = 'mutated';
  first.shape = 'mutated';
  expect(nativeCorner('8px').radius).toBe(expectedRadius);
});

it('maps shape presets to --squircle-exponent and passes options + extraCss in one @supports block', () => {
  expect(squircleExponent('soft')).toBe(1.6);
  expect(squircleExponent('squircle')).toBe(2);
  expect(squircleExponent('strong')).toBe(2.4);
  expect(squircleExponent('extreme')).toBe(3);
  expect(squircleExponent('unknown')).toBe(2);

  const css = buildHostCornerCss(':root', ['--radius-lg'], '.rounded-full', {
    scale: 2.1,
    shape: 'extreme',
    extraCss: '.composer { border-radius: calc(var(--r) * var(--squircle-k, 1)); }',
  });
  expect(css.match(/@supports \(corner-shape: squircle\)/g)).toHaveLength(1);
  expect(css).toContain('--squircle-shape: superellipse(3);');
  expect(css).toContain('--squircle-exponent: 3;');
  expect(css).toContain('--squircle-k: 2.1;');
  expect(css).toContain('--squircle-exponent: 1;');
  expect(css).toContain('.composer { border-radius: calc(var(--r) * var(--squircle-k, 1)); }');

  for (const unit of ['0.5rem', '1em', 'var(--radius-md)', 'calc(1rem + 2px)']) {
    expect(nativeCorner(unit).shape).toContain(
      'superellipse(calc(1 + (var(--squircle-exponent, 2) - 1) * '
    );
  }
});

it('tolerates SecurityError on ShadowRoot.adoptedStyleSheets while mirroring readable sibling sheets', () => {
  const probe = document.createElement('style');
  probe.textContent = '.probe { border-radius: 8px; }';
  document.head.append(probe);
  const sourceRule = probe.sheet!.cssRules[0];
  const cssDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'CSS');
  const ruleDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'CSSStyleRule');
  Object.defineProperty(globalThis, 'CSS', { configurable: true, value: { supports: () => true } });
  Object.defineProperty(globalThis, 'CSSStyleRule', {
    configurable: true,
    value: sourceRule.constructor,
  });

  const host = document.createElement('div');
  const shadow = host.attachShadow({ mode: 'open' });
  const target = document.createElement('button');
  shadow.append(target);
  document.body.append(host);

  const blockedSheet = {
    get cssRules(): CSSRuleList {
      throw new DOMException('Cannot access cross-origin sheet', 'SecurityError');
    },
  } as unknown as CSSStyleSheet;
  const readableSheet = {
    cssRules: probe.sheet!.cssRules,
  } as unknown as CSSStyleSheet;
  Object.defineProperty(shadow, 'adoptedStyleSheets', {
    configurable: true,
    value: [blockedSheet, readableSheet],
  });

  const stop = startNativeCorners();
  try {
    expect(() => {
      target.dispatchEvent(new Event('pointerover', { bubbles: true, composed: true }));
    }).not.toThrow();
    const mirrored = shadow.querySelector('style[data-woodfish-native-corners]');
    expect(mirrored?.textContent).toContain('8px * var(--squircle-k, 1)');
  } finally {
    stop();
    probe.remove();
    host.remove();
    if (cssDescriptor) Object.defineProperty(globalThis, 'CSS', cssDescriptor);
    else Reflect.deleteProperty(globalThis, 'CSS');
    if (ruleDescriptor) Object.defineProperty(globalThis, 'CSSStyleRule', ruleDescriptor);
    else Reflect.deleteProperty(globalThis, 'CSSStyleRule');
  }
});
