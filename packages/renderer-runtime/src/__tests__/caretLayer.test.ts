import { placeCaretLayer } from '../caretLayer';
import type { CaretEvent } from '../effectHost';

function fixture() {
  const parent = document.createElement('div');
  const owner = document.createElement('div');
  const layer = document.createElement('div');
  parent.append(owner);
  const caret: CaretEvent = {
    owner,
    source: 'user',
    visible: true,
    x: 650,
    y: 40,
    width: 0,
    height: 22,
    clip: { left: 100, top: 20, right: 760, bottom: 80 },
  };
  jest.spyOn(layer, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 80 } as DOMRect);
  return { parent, layer, caret };
}

it('keeps caret offsets and clipping in viewport pixels across zoom changes', () => {
  const { parent, layer, caret } = fixture();
  let zoom = 1.1;
  Object.defineProperty(parent, 'currentCSSZoom', { get: () => zoom });
  for (zoom of [1.1, 1.1, 0.8, 1.25, 1]) {
    const { x, y } = placeCaretLayer(layer, caret);
    const scale = zoom * Number(layer.style.zoom || 1);
    expect(scale).toBeCloseTo(1);
    expect(x * scale).toBeCloseTo(550);
    expect(y * scale).toBeCloseTo(-40);
    expect(layer.style.clipPath).toBe('polygon(0px -60px,660px -60px,660px 0px,0px 0px)');
  }
  expect(layer.style.zoom).toBe('');
});

it('drops the previous zoom when the owner moves to an unscaled parent', () => {
  const { parent, layer, caret } = fixture();
  Object.defineProperty(parent, 'currentCSSZoom', { value: 1.25 });
  placeCaretLayer(layer, caret);
  expect(Number(layer.style.zoom)).toBeCloseTo(0.8);
  const next = document.createElement('div');
  next.append(caret.owner!);
  placeCaretLayer(layer, caret);
  expect(layer.parentElement).toBe(next);
  expect(layer.style.zoom || '').toBe('');
});
