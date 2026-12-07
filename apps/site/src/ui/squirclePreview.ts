import { SquircleShape, squircleExponent } from '@woodfish/renderer-runtime';

/**
 * Generates an SVG path string for a centered superellipse of width `w`, height `h`,
 * corner radius `r`, and superellipse exponent `n` (`n = 2` is a standard circular corner,
 * `n = 4` is the standard squircle curve).
 */
export function buildSuperellipsePath(w: number, h: number, r: number, exponent: number): string {
  const rx = Math.min(r, w / 2);
  const ry = Math.min(r, h / 2);
  const n = Math.max(1.2, exponent);
  const steps = 16;

  const cornerPoints = (
    cx: number,
    cy: number,
    sx: number,
    sy: number,
    startAngle: number,
    endAngle: number
  ): string[] => {
    const pts: string[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const t = startAngle + ((endAngle - startAngle) * i) / steps;
      const cosT = Math.cos(t);
      const sinT = Math.sin(t);
      const x = cx + sx * rx * Math.sign(cosT) * Math.pow(Math.abs(cosT), 2 / n);
      const y = cy + sy * ry * Math.sign(sinT) * Math.pow(Math.abs(sinT), 2 / n);
      pts.push(`${x.toFixed(2)} ${y.toFixed(2)}`);
    }
    return pts;
  };

  const parts = [
    ...cornerPoints(w - rx, ry, 1, -1, Math.PI / 2, 0),
    ...cornerPoints(w - rx, h - ry, 1, 1, 0, Math.PI / 2),
    ...cornerPoints(rx, h - ry, -1, 1, Math.PI / 2, 0),
    ...cornerPoints(rx, ry, -1, -1, 0, Math.PI / 2),
  ];

  return `M ${parts[0]} L ${parts.slice(1).join(' L ')} Z`;
}

/**
 * Renders the side-by-side Native Round vs Apple Squircle SVG comparator into `container`.
 */
export function renderSquircleComparator(
  container: HTMLElement,
  options: {
    enabled: boolean;
    scale: number;
    shape: SquircleShape;
    roundLabel: string;
    smoothLabel: string;
  }
): void {
  const baseR = 14;
  const smoothR = options.enabled ? Math.min(28, baseR * options.scale) : baseR;
  const exp = options.enabled ? 2 * squircleExponent(options.shape) : 2;
  const roundPath = buildSuperellipsePath(72, 46, baseR, 2);
  const smoothPath = buildSuperellipsePath(72, 46, smoothR, exp);

  container.innerHTML = '';

  const makeBox = (label: string, pathData: string, active: boolean): HTMLElement => {
    const wrap = document.createElement('div');
    wrap.className = `sq-item${active ? ' is-active' : ''}`;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 72 46');
    svg.setAttribute('width', '72');
    svg.setAttribute('height', '46');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', pathData);
    path.setAttribute('class', active ? 'sq-shape sq-shape--smooth' : 'sq-shape sq-shape--round');
    svg.appendChild(path);

    const caption = document.createElement('span');
    caption.className = 'sq-caption';
    caption.textContent = label;
    wrap.append(svg, caption);
    return wrap;
  };

  container.append(
    makeBox(options.roundLabel, roundPath, !options.enabled),
    makeBox(options.smoothLabel, smoothPath, options.enabled)
  );
}
