import { prepareWorkshopClock } from '../renderer/workshopClock';
import { startWorkshopScene } from '../renderer/workshopScene';

jest.mock('../renderer/workshopClock');

function start(load: () => Promise<void>) {
  const file = new File([], 'scene.pkg');
  const project = {};
  jest.mocked(prepareWorkshopClock).mockResolvedValue({ file, project });
  const engine = { load: jest.fn(load), destroy: jest.fn() };
  const host = globalThis as typeof globalThis & { __woodfishLocalSceneEngine?: unknown };
  const previous = host.__woodfishLocalSceneEngine;
  host.__woodfishLocalSceneEngine = { createScene: () => engine };
  const ready = jest.fn();
  const fallback = jest.fn();
  const controller = startWorkshopScene(
    'we-1',
    { getScene: async () => ({ file, project }) },
    () => 'cover',
    ready,
    fallback
  );
  return {
    engine,
    ready,
    fallback,
    controller,
    restore() {
      controller.dispose();
      host.__woodfishLocalSceneEngine = previous;
    },
  };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

test('destroys an unfinished Scene immediately when the background changes', async () => {
  let finish: (() => void) | undefined;
  const run = start(() => new Promise((resolve) => (finish = resolve)));
  try {
    await settle();
    expect(run.engine.load).toHaveBeenCalledTimes(1);
    run.controller.dispose();
    expect(run.engine.destroy).toHaveBeenCalledTimes(1);
    finish?.();
    await settle();
    expect(run.engine.destroy).toHaveBeenCalledTimes(1);
    expect(run.ready).not.toHaveBeenCalled();
    expect(run.fallback).not.toHaveBeenCalled();
    expect(document.querySelector('#woodfish-codex-workshop-scene')).toBeNull();
  } finally {
    run.restore();
  }
});

test('destroys the Scene when loading fails before its first frame', async () => {
  const run = start(async () => {
    throw new Error('mount timed out');
  });
  try {
    await settle();
    expect(run.engine.destroy).toHaveBeenCalledTimes(1);
    expect(run.ready).not.toHaveBeenCalled();
    expect(run.fallback).toHaveBeenCalledWith('mount timed out');
    expect(document.querySelector('#woodfish-codex-workshop-scene')).toBeNull();
  } finally {
    run.restore();
  }
});
