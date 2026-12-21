package com.github.yyyyolo7a79.woodfish.settings;

import java.util.Objects;

/**
 * Neovide 风格光标拖尾的可持久化参数集合（嵌入 {@link WoodfishState} 存入 {@code woodfish-theme.xml}）。
 *
 * <p>默认关闭（与 Woodfish 现有输入动效一致）；开启时自动避让共享版丝带拖尾，避免双拖尾叠加。
 */
public final class NeovideCursorState {
    public static final String DEFAULT_COLOR = "#FFC0CB";
    public static final float DEFAULT_TAIL_OPACITY = 1.0f;
    public static final float DEFAULT_GLOW_OPACITY = 0.55f;
    public static final float DEFAULT_SHADOW_BLUR_FACTOR = 0.2f;
    public static final float DEFAULT_ANIMATION_LENGTH = 0.1f;
    public static final float DEFAULT_SHORT_ANIMATION_LENGTH = 0.05f;
    public static final float DEFAULT_AFTERIMAGE_LIFETIME = 0.22f;
    public static final int DEFAULT_DISAPPEAR_DELAY = 50;
    public static final float DEFAULT_FADE_OUT_DURATION = 0.075f;
    public static final float DEFAULT_CURSOR_WIDTH = 2.0f;
    public static final float DEFAULT_MAX_TRAIL_DISTANCE = 60.0f;
    public static final int DEFAULT_GLOW_LAYERS = 12;

    // ===== 基本 =====
    public boolean enabled = false;
    public boolean hideNativeCaret = false;
    public NeovideTrailMode trailMode = NeovideTrailMode.SPRING;

    // ===== 颜色与辉光 =====
    public boolean followTheme = false;
    public String tailColor = DEFAULT_COLOR;
    public float tailOpacity = DEFAULT_TAIL_OPACITY;
    public boolean useShadow = true;
    public String shadowColor = DEFAULT_COLOR;
    public float glowOpacity = DEFAULT_GLOW_OPACITY;
    public float shadowBlurFactor = DEFAULT_SHADOW_BLUR_FACTOR;

    // ===== 动画 =====
    public float animationLength = DEFAULT_ANIMATION_LENGTH;
    public float shortAnimationLength = DEFAULT_SHORT_ANIMATION_LENGTH;
    public float afterimageLifetime = DEFAULT_AFTERIMAGE_LIFETIME;
    public int cursorDisappearDelay = DEFAULT_DISAPPEAR_DELAY;
    public float cursorFadeOutDuration = DEFAULT_FADE_OUT_DURATION;

    // ===== 高级 =====
    public float cursorWidth = DEFAULT_CURSOR_WIDTH;
    public float maxTrailDistanceFactor = DEFAULT_MAX_TRAIL_DISTANCE;
    public int glowLayers = DEFAULT_GLOW_LAYERS;

    public NeovideCursorState copy() {
        var s = new NeovideCursorState();
        s.enabled = enabled;
        s.hideNativeCaret = hideNativeCaret;
        s.trailMode = trailMode;
        s.followTheme = followTheme;
        s.tailColor = tailColor;
        s.tailOpacity = tailOpacity;
        s.useShadow = useShadow;
        s.shadowColor = shadowColor;
        s.glowOpacity = glowOpacity;
        s.shadowBlurFactor = shadowBlurFactor;
        s.animationLength = animationLength;
        s.shortAnimationLength = shortAnimationLength;
        s.afterimageLifetime = afterimageLifetime;
        s.cursorDisappearDelay = cursorDisappearDelay;
        s.cursorFadeOutDuration = cursorFadeOutDuration;
        s.cursorWidth = cursorWidth;
        s.maxTrailDistanceFactor = maxTrailDistanceFactor;
        s.glowLayers = glowLayers;
        return s;
    }

    /** 收敛外部/手改配置中的越界值，保证滑块范围与物理参数安全。 */
    public NeovideCursorState normalize() {
        if (trailMode == null) trailMode = NeovideTrailMode.SPRING;
        tailColor = sanitizeHex(tailColor, DEFAULT_COLOR);
        shadowColor = sanitizeHex(shadowColor, DEFAULT_COLOR);
        tailOpacity = clamp(tailOpacity, 0.1f, 1.0f, DEFAULT_TAIL_OPACITY);
        glowOpacity = clamp(glowOpacity, 0.0f, 0.95f, DEFAULT_GLOW_OPACITY);
        shadowBlurFactor = clamp(shadowBlurFactor, 0.0f, 0.6f, DEFAULT_SHADOW_BLUR_FACTOR);
        animationLength = clamp(animationLength, 0.02f, 0.3f, DEFAULT_ANIMATION_LENGTH);
        shortAnimationLength = Math.min(animationLength,
                clamp(shortAnimationLength, 0.01f, 0.2f, DEFAULT_SHORT_ANIMATION_LENGTH));
        afterimageLifetime = clamp(afterimageLifetime, 0.05f, 0.3f, DEFAULT_AFTERIMAGE_LIFETIME);
        cursorFadeOutDuration = clamp(cursorFadeOutDuration, 0.0f, 0.5f, DEFAULT_FADE_OUT_DURATION);
        cursorDisappearDelay = Math.clamp(cursorDisappearDelay, 0, 500);
        cursorWidth = clamp(cursorWidth, 1.0f, 12.0f, DEFAULT_CURSOR_WIDTH);
        maxTrailDistanceFactor = clamp(maxTrailDistanceFactor, 2.0f, 60.0f, DEFAULT_MAX_TRAIL_DISTANCE);
        glowLayers = Math.clamp(glowLayers, 1, 16);
        return this;
    }

    private static String sanitizeHex(String raw, String fallback) {
        if (raw == null) return fallback;
        String stripped = raw.strip();
        String body = stripped.startsWith("#") ? stripped.substring(1) : stripped;
        if ((body.length() == 3 || body.length() == 6 || body.length() == 8)
                && body.matches("[0-9a-fA-F]+")) {
            return stripped.startsWith("#") ? stripped : "#" + body;
        }
        return fallback;
    }

    private static float clamp(float v, float min, float max, float fallback) {
        return Float.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
    }

    @Override
    public boolean equals(Object o) {
        return this == o || o instanceof NeovideCursorState s
                && enabled == s.enabled
                && hideNativeCaret == s.hideNativeCaret
                && trailMode == s.trailMode
                && followTheme == s.followTheme
                && sameColor(tailColor, s.tailColor)
                && Float.compare(tailOpacity, s.tailOpacity) == 0
                && useShadow == s.useShadow
                && sameColor(shadowColor, s.shadowColor)
                && Float.compare(glowOpacity, s.glowOpacity) == 0
                && Float.compare(shadowBlurFactor, s.shadowBlurFactor) == 0
                && Float.compare(animationLength, s.animationLength) == 0
                && Float.compare(shortAnimationLength, s.shortAnimationLength) == 0
                && Float.compare(afterimageLifetime, s.afterimageLifetime) == 0
                && cursorDisappearDelay == s.cursorDisappearDelay
                && Float.compare(cursorFadeOutDuration, s.cursorFadeOutDuration) == 0
                && Float.compare(cursorWidth, s.cursorWidth) == 0
                && Float.compare(maxTrailDistanceFactor, s.maxTrailDistanceFactor) == 0
                && glowLayers == s.glowLayers;
    }

    @Override
    public int hashCode() {
        return Objects.hash(enabled, hideNativeCaret, trailMode, followTheme, tailOpacity, useShadow,
                glowOpacity, shadowBlurFactor, animationLength, shortAnimationLength,
                afterimageLifetime, cursorDisappearDelay, cursorFadeOutDuration,
                cursorWidth, maxTrailDistanceFactor, glowLayers);
    }

    private static boolean sameColor(String a, String b) {
        return a == null ? b == null : a.equalsIgnoreCase(b);
    }
}
