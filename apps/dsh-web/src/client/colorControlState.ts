import { isValidCssColor } from '@woodfish/theme-core';

export interface ColorControlState {
  /** Current text input value. */
  readonly draft: string;
  /** Whether the text input is actively being edited. */
  readonly editing: boolean;
  /** Committed value snapshot captured when the text input gained focus (used by Escape rollback). */
  readonly initialValue: string;
  /**
   * Whether a valid preview change was emitted (debounced) during this editing session
   * and still needs an immediate persist flush on commit/blur.
   */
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

export function createColorControlState(value: string): ColorControlState {
  return {
    draft: value,
    editing: false,
    initialValue: value,
    pendingPersist: false,
  };
}

/** Syncs external `props.value` into the state when not actively editing the text input. */
export function syncColorControlValue(state: ColorControlState, value: string): ColorControlState {
  if (state.editing) {
    return state;
  }
  if (state.draft === value && state.initialValue === value && !state.pendingPersist) {
    return state;
  }
  return {
    draft: value,
    editing: false,
    initialValue: value,
    pendingPersist: false,
  };
}

/** Captures the initial snapshot when the text input receives focus. */
export function focusColorControl(state: ColorControlState, value: string): ColorControlState {
  return {
    draft: state.editing ? state.draft : value,
    editing: true,
    initialValue: value,
    pendingPersist: false,
  };
}

/** Handles typing in the text input: previews valid CSS colors (debounced). */
export function inputColorControl(
  state: ColorControlState,
  raw: string,
  currentValue: string
): ColorControlTransition {
  const candidate = raw.trim();
  const base: ColorControlState = state.editing
    ? state
    : {
        draft: currentValue,
        editing: true,
        initialValue: currentValue,
        pendingPersist: false,
      };
  if (isValidCssColor(candidate)) {
    const changed = candidate !== currentValue;
    return {
      state: {
        ...base,
        draft: raw,
        pendingPersist: base.pendingPersist || changed,
      },
      emit: changed ? { value: candidate, immediate: false } : null,
      blur: false,
    };
  }
  return {
    state: {
      ...base,
      draft: raw,
    },
    emit: null,
    blur: false,
  };
}

/** Handles picking a color from `<input type="color">`. */
export function pickColorControl(next: string): ColorControlTransition {
  return {
    state: {
      draft: next,
      editing: false,
      initialValue: next,
      pendingPersist: false,
    },
    emit: { value: next, immediate: false },
    blur: false,
  };
}

function finalizeCommit(
  state: ColorControlState,
  currentValue: string,
  blur: boolean
): ColorControlTransition {
  const candidate = state.draft.trim();
  if (isValidCssColor(candidate)) {
    const shouldPersist =
      state.pendingPersist || candidate !== state.initialValue || candidate !== currentValue;
    return {
      state: {
        draft: candidate,
        editing: false,
        initialValue: candidate,
        pendingPersist: false,
      },
      emit: shouldPersist ? { value: candidate, immediate: true } : null,
      blur,
    };
  }
  // Invalid draft: revert display to currentValue; flush immediately if an earlier valid
  // preview during this session is still waiting on the debounce timer.
  return {
    state: {
      draft: currentValue,
      editing: false,
      initialValue: currentValue,
      pendingPersist: false,
    },
    emit: state.pendingPersist ? { value: currentValue, immediate: true } : null,
    blur,
  };
}

/** Commits on blur; ignores a redundant blur right after Enter/Escape already ended editing. */
export function blurColorControl(
  state: ColorControlState,
  currentValue: string
): ColorControlTransition {
  if (!state.editing) {
    return { state, emit: null, blur: false };
  }
  return finalizeCommit(state, currentValue, false);
}

/** Handles Enter (immediate commit + blur) and Escape (rollback to focus snapshot + blur). */
export function keyDownColorControl(
  state: ColorControlState,
  key: string,
  currentValue: string
): ColorControlTransition | null {
  if (key === 'Enter') {
    const active = state.editing ? state : focusColorControl(state, currentValue);
    return finalizeCommit(active, currentValue, true);
  }
  if (key === 'Escape') {
    const target = state.editing ? state.initialValue : currentValue;
    const needsRollback = state.pendingPersist || currentValue !== target;
    return {
      state: {
        draft: target,
        editing: false,
        initialValue: target,
        pendingPersist: false,
      },
      emit: needsRollback ? { value: target, immediate: true } : null,
      blur: true,
    };
  }
  return null;
}
