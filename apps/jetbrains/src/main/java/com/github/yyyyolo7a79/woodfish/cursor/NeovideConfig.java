package com.github.yyyyolo7a79.woodfish.cursor;

import com.github.yyyyolo7a79.woodfish.settings.NeovideCursorState;
import com.github.yyyyolo7a79.woodfish.settings.NeovideTrailMode;

/**
 * Neovide 光标拖尾运行时配置：合并用户持久化参数与弹簧/短距离判定等内部算法常量。
 */
public final class NeovideConfig {
    public boolean enabled = false;
    public boolean hideNativeCaret = false;
    public NeovideTrailMode trailMode = NeovideTrailMode.SPRING;
    public boolean followTheme = false;
    public String tailColor = NeovideCursorState.DEFAULT_COLOR;
    public float tailOpacity = NeovideCursorState.DEFAULT_TAIL_OPACITY;
    public boolean useShadow = true;
    public String shadowColor = NeovideCursorState.DEFAULT_COLOR;
    public float glowOpacity = NeovideCursorState.DEFAULT_GLOW_OPACITY;
    public float shadowBlurFactor = NeovideCursorState.DEFAULT_SHADOW_BLUR_FACTOR;
    public int glowLayers = NeovideCursorState.DEFAULT_GLOW_LAYERS;
    public int cursorDisappearDelay = NeovideCursorState.DEFAULT_DISAPPEAR_DELAY;
    public float cursorFadeOutDuration = NeovideCursorState.DEFAULT_FADE_OUT_DURATION;
    public float animationLength = NeovideCursorState.DEFAULT_ANIMATION_LENGTH;
    public float shortAnimationLength = NeovideCursorState.DEFAULT_SHORT_ANIMATION_LENGTH;
    public float afterimageLifetime = NeovideCursorState.DEFAULT_AFTERIMAGE_LIFETIME;
    public float cursorWidth = NeovideCursorState.DEFAULT_CURSOR_WIDTH;
    public float maxTrailDistanceFactor = NeovideCursorState.DEFAULT_MAX_TRAIL_DISTANCE;

    // 与算法强绑定的内部物理调校常量
    public float shortMoveThreshold = 8.0f;
    public float shortMoveMinChars = 2.5f;
    public float[] trailFactors = {1.0f, 0.9f, 0.5f, 0.3f};
    public boolean useHardSnap = true;
    public float leadingSnapFactor = 0.1f;
    public float leadingSnapThreshold = 0.5f;
    public float animationResetThreshold = 0.09f;
    public float snapAnimationLength = 0.0f;

    public void applyFrom(NeovideCursorState state) {
        NeovideCursorState s = state == null ? new NeovideCursorState() : state;
        enabled = s.enabled;
        hideNativeCaret = s.hideNativeCaret;
        trailMode = s.trailMode == null ? NeovideTrailMode.SPRING : s.trailMode;
        followTheme = s.followTheme;
        tailColor = s.tailColor;
        tailOpacity = s.tailOpacity;
        useShadow = s.useShadow;
        shadowColor = s.shadowColor;
        glowOpacity = s.glowOpacity;
        shadowBlurFactor = s.shadowBlurFactor;
        glowLayers = s.glowLayers;
        cursorDisappearDelay = s.cursorDisappearDelay;
        cursorFadeOutDuration = s.cursorFadeOutDuration;
        animationLength = s.animationLength;
        shortAnimationLength = s.shortAnimationLength;
        afterimageLifetime = s.afterimageLifetime;
        cursorWidth = s.cursorWidth;
        maxTrailDistanceFactor = s.maxTrailDistanceFactor;
    }
}
