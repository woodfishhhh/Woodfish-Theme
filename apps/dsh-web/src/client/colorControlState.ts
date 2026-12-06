import { isValidCssColor } from '@woodfish/theme-core';

export interface ColorControlState {
  readonly draft: string;
  readonly editing: boolean;
  readonly initialValue: string;
  readonly pendingPersist: boolean;
}

export interface ColorControlEmit {
  readonly value: string;
  readonly immediate: boolean;
}

export interface ColorControlTransition {
  readonly state: ColorControlState;
  readonly emit: ColorControlEmit | null;
  readonly blur: boolean;
}

export const createColorControlState = (value: string): ColorControlState => ({
  draft: value,
  editing: false,
  initialValue: value,
  pendingPersist: false,
});

export function syncColorControlValue(state: ColorControlState, value: string): ColorControlState {
  if (state.editing) return state;
  if (state.draft === value && state.initialValue === value && !state.pendingPersist) return state;
  return createColorControlState(value);
}

export const focusColorControl = (state: ColorControlState, value: string): ColorControlState => ({
  draft: state.editing ? state.draft : value,
  editing: true,
  initialValue: value,
  pendingPersist: false,
});

export function inputColorControl(
  state: ColorControlState,
  raw: string,
  currentValue: string
): ColorControlTransition {
  const candidate = raw.trim();
  const base = state.editing ? state : focusColorControl(state, currentValue);
  if (isValidCssColor(candidate)) {
    const changed = candidate !== currentValue;
    return {
      state: { ...base, draft: raw, pendingPersist: base.pendingPersist || changed },
      emit: changed ? { value: candidate, immediate: false } : null,
      blur: false,
    };
  }
  return { state: { ...base, draft: raw }, emit: null, blur: false };
}

export const pickColorControl = (next: string): ColorControlTransition => ({
  state: createColorControlState(next),
  emit: { value: next, immediate: false },
  blur: false,
});

function finalizeCommit(
  state: ColorControlState,
  currentValue: string,
  blur: boolean
): ColorControlTransition {
  const candidate = state.draft.trim();
  if (isValidCssColor(candidate)) {
    const persist =
      state.pendingPersist || candidate !== state.initialValue || candidate !== currentValue;
    return {
      state: createColorControlState(candidate),
      emit: persist ? { value: candidate, immediate: true } : null,
      blur,
    };
  }
  return {
    state: createColorControlState(currentValue),
    emit: state.pendingPersist ? { value: currentValue, immediate: true } : null,
    blur,
  };
}

export function blurColorControl(
  state: ColorControlState,
  currentValue: string
): ColorControlTransition {
  return state.editing
    ? finalizeCommit(state, currentValue, false)
    : { state, emit: null, blur: false };
}

export function keyDownColorControl(
  state: ColorControlState,
  key: string,
  currentValue: string
): ColorControlTransition | null {
  if (key === 'Enter') {
    return finalizeCommit(
      state.editing ? state : focusColorControl(state, currentValue),
      currentValue,
      true
    );
  }
  if (key === 'Escape') {
    const target = state.editing ? state.initialValue : currentValue;
    return {
      state: createColorControlState(target),
      emit:
        state.pendingPersist || currentValue !== target ? { value: target, immediate: true } : null,
      blur: true,
    };
  }
  return null;
}
