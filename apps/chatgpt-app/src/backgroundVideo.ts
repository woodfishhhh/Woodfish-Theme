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

function videoExtension(bytes: Uint8Array): VideoExtension | null {
  if (bytes.length < 16) return null;
  const container = ascii(bytes, 0, 4);
  const box = ascii(bytes, 4, 8);
  const brand = ascii(bytes, 8, 12);
  if (container === '\x1a\x45\xdf\xa3') {
    // The EBML DocType element distinguishes WebM from Matroska.
    const header = ascii(bytes, 4, 4096);
    if (/\x42\x82\x84webm/.test(header)) return 'webm';
    if (/\x42\x82\x88matroska/.test(header)) return 'mkv';
  }
  if (box === 'ftyp') {
    if (brand === 'qt  ') return 'mov';
    if (/^(isom|iso[2-9]|mp4[12]|M4V |avc1|dash|MSNV)$/.test(brand)) return 'mp4';
  }
  if (box === 'moov' || box === 'mdat' || box === 'wide') return 'mov';
  return null;
}

export function readBackgroundVideoFormat(
  bytes: Uint8Array
): { extension: VideoExtension; type: BackgroundVideoType } | null {
  const extension = videoExtension(bytes);
  return extension ? { extension, type: videoTypes[extension] } : null;
}
