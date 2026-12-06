export const BACKGROUND_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type BackgroundImageType = (typeof BACKGROUND_IMAGE_TYPES)[number];

export const BACKGROUND_IMAGE_LIMITS = Object.freeze({
  maxEdge: 2560,
  compressAbove: 3 * 1024 * 1024,
  maxInputBytes: 40 * 1024 * 1024,
  maxStoredBytes: 6 * 1024 * 1024,
  maxStoredCount: 30,
  maxDecodeEdge: 16384,
});

export interface BackgroundImageInfo {
  type: BackgroundImageType;
  width: number;
  height: number;
}

const EXTENSIONS: Readonly<Record<BackgroundImageType, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function backgroundImageExtension(type: BackgroundImageType): string {
  return EXTENSIONS[type];
}

const ascii = (b: Uint8Array, s: number, n: number): string =>
  String.fromCharCode(...b.subarray(s, s + n));
const u16be = (b: Uint8Array, i: number): number => (b[i] << 8) | b[i + 1];
const u32be = (b: Uint8Array, i: number): number =>
  ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const u24le = (b: Uint8Array, i: number): number => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function readHeader(b: Uint8Array): BackgroundImageInfo | null {
  if (b.length >= 24 && PNG_SIG.every((v, i) => b[i] === v) && ascii(b, 12, 4) === 'IHDR') {
    return { type: 'image/png', width: u32be(b, 16), height: u32be(b, 20) };
  }
  if (b.length >= 30 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    const chunk = ascii(b, 12, 4);
    if (chunk === 'VP8X') {
      return { type: 'image/webp', width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
    }
    if (chunk === 'VP8L' && b[20] === 0x2f) {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return {
        type: 'image/webp',
        width: (bits & 0x3fff) + 1,
        height: ((bits >>> 14) & 0x3fff) + 1,
      };
    }
    if (chunk === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
      return {
        type: 'image/webp',
        width: (b[26] | (b[27] << 8)) & 0x3fff,
        height: (b[28] | (b[29] << 8)) & 0x3fff,
      };
    }
    return null;
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    let at = 2;
    while (at + 9 < b.length) {
      if (b[at] !== 0xff) return null;
      const m = b[at + 1];
      if (m === 0xff) {
        at += 1;
        continue;
      }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { type: 'image/jpeg', width: u16be(b, at + 7), height: u16be(b, at + 5) };
      }
      at += 2 + u16be(b, at + 2);
    }
  }
  return null;
}

export function readBackgroundImageInfo(bytes: Uint8Array): BackgroundImageInfo | null {
  const info = readHeader(bytes);
  return info &&
    info.width >= 1 &&
    info.height >= 1 &&
    info.width <= BACKGROUND_IMAGE_LIMITS.maxDecodeEdge &&
    info.height <= BACKGROUND_IMAGE_LIMITS.maxDecodeEdge
    ? info
    : null;
}

export function needsBackgroundCompression(info: BackgroundImageInfo, byteLength: number): boolean {
  return (
    Math.max(info.width, info.height) > BACKGROUND_IMAGE_LIMITS.maxEdge ||
    byteLength > BACKGROUND_IMAGE_LIMITS.compressAbove
  );
}
