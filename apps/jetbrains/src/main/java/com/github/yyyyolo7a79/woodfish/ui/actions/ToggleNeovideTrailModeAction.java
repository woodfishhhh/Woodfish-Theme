package com.github.yyyyolo7a79.woodfish.ui.actions;

import com.github.yyyyolo7a79.woodfish.settings.EffectSettings;
import com.github.yyyyolo7a79.woodfish.settings.NeovideTrailMode;
import com.github.yyyyolo7a79.woodfish.settings.WoodfishState;
import org.jetbrains.annotations.NotNull;

/** 切换 Neovide 拖尾模型：勾选为残影模式，取消回到弹簧拉伸模式。 */
public final class ToggleNeovideTrailModeAction extends EffectToggleAction {
    @Override
    protected boolean read(@NotNull EffectSettings settings) {
        return settings.neovideCursor().trailMode == NeovideTrailMode.AFTERIMAGE;
    }

    @Override
    protected void write(@NotNull WoodfishState state, boolean enabled) {
        state.neovideCursor.trailMode = enabled ? NeovideTrailMode.AFTERIMAGE : NeovideTrailMode.SPRING;
    }
}
