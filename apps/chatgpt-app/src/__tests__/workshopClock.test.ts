import { TextDecoder as NodeTextDecoder, TextEncoder as NodeTextEncoder } from 'node:util';
import { runInThisContext } from 'node:vm';
import { prepareWorkshopClock, readWorkshopSceneBytes } from '../renderer/workshopClock';

const encoder = new NodeTextEncoder();
const decoder = new NodeTextDecoder();
// The older jsdom AbortSignal lacks throwIfAborted() and abort reasons.
const NativeAbortController = runInThisContext('AbortController') as typeof AbortController;

beforeEach(() => {
  Object.assign(globalThis, { TextDecoder: NodeTextDecoder, TextEncoder: NodeTextEncoder });
});

function uint(value: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, true);
  return bytes;
}

const magic = [uint(8), 'PKGV0012'];
const packedEntry = (name: string, start: number, length: number): BlobPart[] => [
  uint(encoder.encode(name).length),
  name,
  uint(start),
  uint(length),
];

function pkg(entries: [string, number, number][], ...body: BlobPart[]): Blob {
  return new Blob([
    ...magic,
    uint(entries.length),
    ...entries.flatMap(([n, s, l]) => packedEntry(n, s, l)),
    ...body,
  ]);
}

function prepare(file: Blob, project: Record<string, unknown> = {}) {
  return prepareWorkshopClock(file, project, new NativeAbortController().signal);
}

it('rewrites supported clocks, shifts later offsets, and preserves the asset bytes', async () => {
  const scene = JSON.stringify({
    objects: [
      {
        text: {
          script: 'getHours(); getMinutes(); use24hFormat',
          scriptproperties: { use24hFormat: false, showSeconds: true },
        },
      },
    ],
  });
  const size = encoder.encode(scene).length;
  const asset = 'TEXTURE';
  const file = pkg(
    [
      ['scene.json', 0, size],
      ['asset', size, asset.length],
    ],
    scene,
    asset
  );
  const result = await prepare(file);
  expect(result.file).not.toBe(file);
  expect(result.values?.(new Date(2026, 0, 2, 13, 2, 3))).toEqual({ woodfishClock0: '01:02:03' });
  expect(result.project).toMatchObject({
    general: { properties: { woodfishClock0: { type: 'textinput' } } },
  });
  const bytes = await readWorkshopSceneBytes(result.file, new NativeAbortController().signal);
  const view = new DataView(bytes);
  const sceneLengthField = 16 + 4 + 'scene.json'.length + 4;
  const assetOffsetField = sceneLengthField + 4 + 4 + 'asset'.length;
  const sceneLength = view.getUint32(sceneLengthField, true);
  expect(view.getUint32(assetOffsetField, true)).toBe(sceneLength);
  const body = assetOffsetField + 8;
  expect(JSON.parse(decoder.decode(bytes.slice(body, body + sceneLength)))).toMatchObject({
    objects: [{ text: { user: 'woodfishClock0' } }],
  });
  expect(decoder.decode(bytes.slice(body + sceneLength))).toBe(asset);
});

it('keeps the original package when no supported clock is found', async () => {
  const file = pkg([['scene.json', 0, 2]], '{}');
  const project = { title: 'Scene' };
  expect(await prepare(file, project)).toEqual({ file, project });
});

it('rejects overlapping entries and offsets that would exceed uint32', async () => {
  await expect(
    prepare(
      pkg(
        [
          ['scene.json', 0, 2],
          ['asset', 1, 2],
        ],
        '{}x'
      )
    )
  ).rejects.toThrow('越界或重叠');
  await expect(prepare(pkg([['scene.json', 0xffffffff, 2]], '{}'))).rejects.toThrow('越界或重叠');
});

it('stops growing the header probe at 4 MiB and rejects long file names', async () => {
  const entry = packedEntry('a'.repeat(1024), 0, 0);
  const count = 4300;
  const file = new Blob([...magic, uint(count), ...Array<BlobPart[]>(count).fill(entry).flat()]);
  const slice = jest.spyOn(file, 'slice');
  await expect(prepare(file)).rejects.toThrow('4 MiB');
  expect(slice.mock.calls.map(([, end]) => end).pop()).toBe(4 * 1024 * 1024);
  await expect(prepare(pkg([['a'.repeat(4097), 0, 0]]))).rejects.toThrow('文件名长度');
});

it('rejects oversized scene JSON before reading it, even at a custom entry path', async () => {
  const size = 16 * 1024 * 1024 + 1;
  const file = pkg([['custom.json', 0, size]], new Uint8Array(size));
  const slice = jest.spyOn(file, 'slice');
  await expect(prepare(file, { file: './custom.json' })).rejects.toThrow('16 MiB');
  expect(slice.mock.calls).toEqual([[0, 64 * 1024]]);
});

it('aborts the in-progress blob read instead of returning the package to the engine', async () => {
  const file = pkg([['scene.json', 0, 2]], '{}');
  const controller = new NativeAbortController();
  const reason = new Error('scene replaced');
  const pending = prepareWorkshopClock(file, {}, controller.signal);
  controller.abort(reason);
  await expect(pending).rejects.toBe(reason);
});
