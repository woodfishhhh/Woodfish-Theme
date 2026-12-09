const videoTypes = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
} as const;
type VideoExtension = keyof typeof videoTypes;
export type BackgroundVideoType = (typeof videoTypes)[VideoExtension];
export const BACKGROUND_VIDEO_EXTENSIONS = Object.keys(videoTypes);
export const BACKGROUND_VIDEO_FORMATS = BACKGROUND_VIDEO_EXTENSIONS.map((ext) =>
  ext === 'webm' ? 'WebM' : ext.toUpperCase()
).join('、');
export const BACKGROUND_FORMAT_HELP = `只支持 JPG、PNG、静态 WebP 图片，或 ${BACKGROUND_VIDEO_FORMATS} 视频`;

export const CODEX_BACKGROUND_VIDEO_MAX_MB = 216;
export const CODEX_BACKGROUND_VIDEO_MAX_BYTES = CODEX_BACKGROUND_VIDEO_MAX_MB * 1024 * 1024;
export const CODEX_BACKGROUND_VIDEO_NODE_ID = 'woodfish-codex-background-video';
export const CODEX_BACKGROUND_VIDEO_READY = 'data-woodfish-background-video-ready';
export const CODEX_BACKGROUND_VIDEO_STILL = 'data-woodfish-background-video-still';
export const CODEX_BACKGROUND_VIDEO_FRAME = 'data-woodfish-background-video-frame';

const ascii = (bytes: Uint8Array, start: number, end: number): string =>
  String.fromCharCode(...bytes.subarray(start, end));

export function isBackgroundVideoType(type: string): type is BackgroundVideoType {
  return Object.values(videoTypes).some((videoType) => videoType === type);
}

export function isAnimatedBackgroundWebp(bytes: Uint8Array): boolean {
  return (
    ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 16) === 'WEBPVP8X' && (bytes[20] & 0x02) !== 0
  );
}

const MP4_BRAND = /^(isom|iso[2-9]|mp4[12]|M4V |avc1|av01|hev1|hvc1|dash|MSNV)$/;

function videoExtension(bytes: Uint8Array, fileSize: number): VideoExtension | null {
  if (bytes.length < 16) return null;
  const container = ascii(bytes, 0, 4);
  if (container === '\x1a\x45\xdf\xa3') {
    // The EBML DocType element distinguishes WebM from Matroska.
    const header = ascii(bytes, 4, 4096);
    if (/\x42\x82\x84webm/.test(header)) return 'webm';
    if (/\x42\x82\x88matroska/.test(header)) return 'mkv';
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const box = ascii(bytes, 4, 8);
  const size32 = view.getUint32(0);
  const headerSize = size32 === 1 ? 16 : 8;
  const boxSize = size32 === 0 ? fileSize : size32 === 1 ? Number(view.getBigUint64(8)) : size32;
  if (boxSize < headerSize || boxSize > fileSize) return null;
  if (box === 'ftyp') {
    if (
      size32 === 0 ||
      boxSize < headerSize + 8 ||
      bytes.length < headerSize + 8 ||
      (boxSize - headerSize) % 4 !== 0
    )
      return null;
    const brand = ascii(bytes, headerSize, headerSize + 4);
    if (brand === 'qt  ') return 'mov';
    if (MP4_BRAND.test(brand)) return 'mp4';
    let quickTime = false;
    for (let offset = headerSize + 8; offset + 4 <= Math.min(boxSize, bytes.length); offset += 4) {
      const compatible = ascii(bytes, offset, offset + 4);
      if (MP4_BRAND.test(compatible)) return 'mp4';
      quickTime ||= compatible === 'qt  ';
    }
    return quickTime ? 'mov' : null;
  }
  if (box === 'wide' && size32 === 8) return 'mov';
  if (box === 'mdat' || (box === 'moov' && size32 !== 0 && boxSize >= headerSize + 8)) return 'mov';
  return null;
}

export function readBackgroundVideoFormat(
  bytes: Uint8Array,
  fileSize = bytes.length
): { extension: VideoExtension; type: BackgroundVideoType } | null {
  const extension = videoExtension(bytes, fileSize);
  return extension ? { extension, type: videoTypes[extension] } : null;
}
