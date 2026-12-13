import {
  BACKGROUND_IMAGE_LIMITS,
  BackgroundParams,
  readBackgroundImageInfo,
} from '@woodfish/theme-core';
import type { StyleManager } from './styleManager';
import { formatCssNumber } from './tokenCss';

export const BACKGROUND_IMAGE_VARIABLE = '--woodfish-background-image';
export const BACKGROUND_SOFT_IMAGE_VARIABLE = '--woodfish-background-image-soft';
const LUMINOSITY_VARIABLE = '--woodfish-background-luminosity';
const SOFT_EDGE = 640;

export interface BackgroundLayerOptions {
  layerSelector: string;
  base: string;
  lightScope: string;
  image?: string;
}

export interface BackgroundCopyOptions {
  base: string;
  image?: string;
  soft?: boolean;
  tint?: string;
}

const pct = (v: number): string => `${formatCssNumber(v * 100)}%`;
const rule = (selector: string, decls: string[]): string => `${selector} {\n${decls.join('\n')}\n}`;
const veil = (base: string, p: BackgroundParams): string => {
  const c = `color-mix(in oklab, ${base} ${pct(1 - p.opacity)}, transparent)`;
  return `linear-gradient(${c}, ${c})`;
};

export function buildBackgroundFillImage(fill: readonly string[]): string {
  return `linear-gradient(180deg, ${fill.join(', ')})`;
}

export function buildBackgroundLayerCss(
  params: BackgroundParams,
  options: BackgroundLayerOptions
): string {
  const image = options.image ?? `var(${BACKGROUND_IMAGE_VARIABLE}, none)`;
  return [
    rule(':root', [`  ${LUMINOSITY_VARIABLE}: rgb(51 51 51 / ${pct(params.luminosity)});`]),
    rule(options.lightScope, [
      `  ${LUMINOSITY_VARIABLE}: rgb(204 204 204 / ${pct(params.luminosity)});`,
    ]),
    rule(options.layerSelector, [
      '  content: "";',
      '  position: fixed;',
      '  inset: 0;',
      '  z-index: -1;',
      '  pointer-events: none;',
      '  contain: strict;',
      '  transform: translateZ(0);',
      `  background-color: ${options.base};`,
      `  background-image: ${veil(options.base, params)}, ${image};`,
      `  background-size: auto, ${params.size};`,
      `  background-position: center, ${params.position};`,
      '  background-repeat: no-repeat;',
    ]),
  ].join('\n\n');
}

export function buildBackgroundCopyDeclarations(
  params: BackgroundParams,
  options: BackgroundCopyOptions
): string[] {
  const image =
    options.image ??
    (options.soft
      ? `var(${BACKGROUND_SOFT_IMAGE_VARIABLE}, var(${BACKGROUND_IMAGE_VARIABLE}, none))`
      : `var(${BACKGROUND_IMAGE_VARIABLE}, none)`);
  const layers: string[] = [];
  if (options.tint) {
    const color = `color-mix(in oklab, ${options.tint} ${pct(params.mask)}, transparent)`;
    layers.push(
      `linear-gradient(${color}, ${color})`,
      `linear-gradient(var(${LUMINOSITY_VARIABLE}), var(${LUMINOSITY_VARIABLE}))`
    );
  }
  layers.push(veil(options.base, params), image);
  const each = (last: string, other: string): string =>
    layers.map((_, i) => (i === layers.length - 1 ? last : other)).join(', ');
  const decls = [
    `  background-color: ${options.base} !important;`,
    `  background-image: ${layers.join(', ')} !important;`,
    `  background-size: ${each(params.size, 'auto')} !important;`,
    `  background-position: ${each(params.position, 'center')} !important;`,
    '  background-repeat: no-repeat !important;',
    '  background-attachment: scroll !important;',
  ];
  if (params.transition > 0) {
    decls.push(`  transition: background-color ${formatCssNumber(params.transition)}ms ease;`);
  }
  return decls;
}

export function buildFrostedPanelDeclarations(
  tint: string,
  params: BackgroundParams,
  blur: number | null
): string[] {
  const color = `color-mix(in oklab, ${tint} ${pct(params.mask)}, transparent)`;
  const decls = [
    `  background-color: var(${LUMINOSITY_VARIABLE}) !important;`,
    `  background-image: linear-gradient(${color}, ${color}) !important;`,
  ];
  if (blur !== null && blur > 0) {
    const f = `blur(${formatCssNumber(blur)}px) saturate(${formatCssNumber(params.saturate)}%)`;
    decls.push(
      `  -webkit-backdrop-filter: ${f} !important;`,
      `  backdrop-filter: ${f} !important;`
    );
  }
  if (params.transition > 0) {
    const ms = formatCssNumber(params.transition);
    decls.push(`  transition: background-color ${ms}ms ease, background-image ${ms}ms ease;`);
  }
  return decls;
}

export function base64ToBlob(base64: string, type: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  }
  return btoa(chunks.join(''));
}

export class BackgroundImageError extends Error {}

async function redraw(
  picture: Blob,
  maxEdge: number,
  quality: number,
  draw: (ctx: CanvasRenderingContext2D, bitmap: ImageBitmap) => void
): Promise<Blob> {
  if (picture.size > BACKGROUND_IMAGE_LIMITS.maxInputBytes) {
    throw new BackgroundImageError('图片太大（超过 40 MB）');
  }
  const info = readBackgroundImageInfo(new Uint8Array(await picture.arrayBuffer()));
  if (!info) throw new BackgroundImageError('只支持 JPG、PNG 和 WebP 图片');
  const scale = Math.min(1, maxEdge / Math.max(info.width, info.height));
  const bitmap = await createImageBitmap(picture, {
    resizeWidth: Math.max(1, Math.round(info.width * scale)),
    resizeHeight: Math.max(1, Math.round(info.height * scale)),
    resizeQuality: 'high',
  });
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new BackgroundImageError('无法处理这张图片');
    draw(ctx, bitmap);
    const encoded = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', quality));
    if (!encoded) throw new BackgroundImageError('无法处理这张图片');
    return encoded;
  } finally {
    bitmap.close();
  }
}

export function resizeBackgroundImage(
  picture: Blob,
  maxEdge: number = BACKGROUND_IMAGE_LIMITS.maxEdge,
  quality = 0.85
): Promise<Blob> {
  return redraw(picture, maxEdge, quality, (ctx, bitmap) => ctx.drawImage(bitmap, 0, 0));
}

export function blurBackgroundImage(
  picture: Blob,
  params: Pick<BackgroundParams, 'blur' | 'saturate' | 'size'>,
  viewport: { width: number; height: number }
): Promise<Blob> {
  return redraw(picture, SOFT_EDGE, 0.9, (ctx, bitmap) => {
    const { width, height } = bitmap;
    const shown =
      params.size === 'cover'
        ? Math.max(viewport.width / width, viewport.height / height)
        : Math.min(viewport.width / width, viewport.height / height);
    const radius = params.blur / Math.max(shown, 0.01);
    ctx.filter = `blur(${formatCssNumber(radius)}px) saturate(${formatCssNumber(params.saturate)}%)`;
    const pad = radius * 2;
    ctx.drawImage(bitmap, -pad, -pad, width + pad * 2, height + pad * 2);
  });
}

export interface BackgroundLayer {
  show: (
    key: string | null,
    load: () => Promise<Blob>,
    soften: (picture: Blob) => Promise<Blob>
  ) => Promise<void>;
  dispose: () => void;
}

export function createBackgroundLayer(styles: StyleManager): BackgroundLayer {
  let current: { key: string; urls: string[] } | null = null;
  let wanted: string | null = null;
  const release = (entry: { urls: string[] } | null): void => {
    for (const url of entry?.urls ?? []) URL.revokeObjectURL(url);
  };
  const clear = (): void => {
    styles.remove('background-image');
    release(current);
    current = null;
  };
  return {
    async show(key, load, soften): Promise<void> {
      wanted = key;
      if (key === null) return clear();
      if (current?.key === key) return;
      const picture = await load();
      const soft = await soften(picture).catch(() => null);
      if (wanted !== key) return;
      const previous = current;
      const url = URL.createObjectURL(picture);
      const softUrl = soft ? URL.createObjectURL(soft) : url;
      current = { key, urls: soft ? [url, softUrl] : [url] };
      styles.upsert(
        'background-image',
        `:root { ${BACKGROUND_IMAGE_VARIABLE}: url("${url}"); ${BACKGROUND_SOFT_IMAGE_VARIABLE}: url("${softUrl}"); }`
      );
      release(previous);
    },
    dispose(): void {
      wanted = null;
      clear();
    },
  };
}
