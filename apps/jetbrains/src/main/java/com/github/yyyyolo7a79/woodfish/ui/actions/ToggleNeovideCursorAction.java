package com.github.yyyyolo7a79.woodfish.ui.actions;

import com.github.yyyyolo7a79.woodfish.settings.EffectSettings;
import com.github.yyyyolo7a79.woodfish.settings.WoodfishState;
import org.jetbrains.annotations.NotNull;

/** 开关 Neovide 光标拖尾特效。 */
public final class ToggleNeovideCursorAction extends EffectToggleAction {
    @Override
    protected boolean read(@NotNull EffectSettings settings) {
        return settings.neovideTrailActive();
    }

    @Override
    protected void write(@NotNull WoodfishState state, boolean enabled) {
        state.neovideCursor.enabled = enabled;
    }
}
