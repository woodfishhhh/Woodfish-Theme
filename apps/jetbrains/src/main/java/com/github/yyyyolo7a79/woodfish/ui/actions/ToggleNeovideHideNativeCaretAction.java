package com.github.yyyyolo7a79.woodfish.ui.actions;

import com.github.yyyyolo7a79.woodfish.settings.EffectSettings;
import com.github.yyyyolo7a79.woodfish.settings.WoodfishState;
import org.jetbrains.annotations.NotNull;

/** 切换 Neovide 拖尾的「隐藏原生光标（常驻绘制）」选项。 */
public final class ToggleNeovideHideNativeCaretAction extends EffectToggleAction {
    @Override
    protected boolean read(@NotNull EffectSettings settings) {
        return settings.neovideCursor().hideNativeCaret;
    }

    @Override
    protected void write(@NotNull WoodfishState state, boolean enabled) {
        state.neovideCursor.hideNativeCaret = enabled;
    }
}
