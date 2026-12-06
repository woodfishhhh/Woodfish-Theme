import {
  blurColorControl,
  createColorControlState,
  focusColorControl,
  inputColorControl,
  keyDownColorControl,
  pickColorControl,
  syncColorControlValue,
} from '../client/colorControlState';

describe('ColorParamControl state machine', () => {
  it('flushes immediately on blur even after a debounced preview already updated props.value', () => {
    let state = createColorControlState('#ffffff');
    let value = '#ffffff';

    state = focusColorControl(state, value);
    expect(state).toEqual({
      draft: '#ffffff',
      editing: true,
      initialValue: '#ffffff',
      pendingPersist: false,
    });

    // Typing a valid color emits a debounced preview and runtime updates props.value immediately.
    const typed = inputColorControl(state, ' #ff00aa ', value);
    expect(typed.emit).toEqual({ value: '#ff00aa', immediate: false });
    expect(typed.blur).toBe(false);
    expect(typed.state.pendingPersist).toBe(true);
    state = typed.state;
    value = '#ff00aa';

    // Syncing external value during editing keeps the raw draft and focus snapshot intact.
    expect(syncColorControlValue(state, value)).toBe(state);

    // Blurring within the 180ms debounce window MUST still emit immediate: true despite candidate === value.
    const blurred = blurColorControl(state, value);
    expect(blurred.emit).toEqual({ value: '#ff00aa', immediate: true });
    expect(blurred.state).toEqual({
      draft: '#ff00aa',
      editing: false,
      initialValue: '#ff00aa',
      pendingPersist: false,
    });
  });

  it('commits immediately and blurs on Enter without double-emitting on the subsequent blur', () => {
    let state = focusColorControl(createColorControlState('#112233'), '#112233');
    let value = '#112233';

    const typed = inputColorControl(state, '#445566', value);
    state = typed.state;
    value = '#445566';

    const entered = keyDownColorControl(state, 'Enter', value);
    expect(entered).not.toBeNull();
    expect(entered?.emit).toEqual({ value: '#445566', immediate: true });
    expect(entered?.blur).toBe(true);
    expect(entered?.state.editing).toBe(false);

    // Synchronous blur triggered by input.blur() right after Enter must be a no-op.
    const afterBlur = blurColorControl(entered!.state, value);
    expect(afterBlur.emit).toBeNull();
    expect(afterBlur.state).toBe(entered!.state);
  });

  it('rolls back to the focus snapshot on Escape even after valid previews changed props.value', () => {
    let state = focusColorControl(createColorControlState('#112233'), '#112233');
    let value = '#112233';

    // Valid preview updates props.value to #445566.
    const typed = inputColorControl(state, '#445566', value);
    expect(typed.emit).toEqual({ value: '#445566', immediate: false });
    state = typed.state;
    value = '#445566';

    // Escape rolls back to #112233 (the focus initial snapshot), flushes immediately, and blurs.
    const escaped = keyDownColorControl(state, 'Escape', value);
    expect(escaped).not.toBeNull();
    expect(escaped?.emit).toEqual({ value: '#112233', immediate: true });
    expect(escaped?.blur).toBe(true);
    expect(escaped?.state).toEqual({
      draft: '#112233',
      editing: false,
      initialValue: '#112233',
      pendingPersist: false,
    });

    // Subsequent blur is a no-op.
    expect(blurColorControl(escaped!.state, '#112233').emit).toBeNull();
  });

  it('reverts invalid input on Escape without emitting when no preview was sent', () => {
    let state = focusColorControl(createColorControlState('#112233'), '#112233');
    const typed = inputColorControl(state, '#12', '#112233');
    expect(typed.emit).toBeNull();
    state = typed.state;

    const escaped = keyDownColorControl(state, 'Escape', '#112233');
    expect(escaped?.emit).toBeNull();
    expect(escaped?.blur).toBe(true);
    expect(escaped?.state.draft).toBe('#112233');
    expect(escaped?.state.editing).toBe(false);
  });

  it('reverts invalid draft on blur and still flushes if an earlier valid preview is pending', () => {
    let state = focusColorControl(createColorControlState('#112233'), '#112233');
    let value = '#112233';

    // Valid preview first.
    const valid = inputColorControl(state, '#abcdef', value);
    state = valid.state;
    value = '#abcdef';

    // Then user types garbage.
    const invalid = inputColorControl(state, '#abcdefg', value);
    expect(invalid.emit).toBeNull();
    state = invalid.state;

    // On blur, display reverts to last valid value (#abcdef) AND immediately persists it.
    const blurred = blurColorControl(state, value);
    expect(blurred.state.draft).toBe('#abcdef');
    expect(blurred.emit).toEqual({ value: '#abcdef', immediate: true });
  });

  it('does not emit when focusing and blurring without any edit, and ignores unrelated keys', () => {
    const focused = focusColorControl(createColorControlState('#ffffff'), '#ffffff');
    expect(keyDownColorControl(focused, 'a', '#ffffff')).toBeNull();

    const blurred = blurColorControl(focused, '#ffffff');
    expect(blurred.emit).toBeNull();
    expect(blurred.state.editing).toBe(false);
  });

  it('syncs external values when idle and handles native color picker changes', () => {
    const initial = createColorControlState('#ffffff');
    const synced = syncColorControlValue(initial, '#00ff00');
    expect(synced).toEqual({
      draft: '#00ff00',
      editing: false,
      initialValue: '#00ff00',
      pendingPersist: false,
    });

    const picked = pickColorControl('#123456');
    expect(picked.emit).toEqual({ value: '#123456', immediate: false });
    expect(picked.state).toEqual({
      draft: '#123456',
      editing: false,
      initialValue: '#123456',
      pendingPersist: false,
    });
  });
});
