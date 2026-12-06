package com.github.yyyyolo7a79.woodfish.ui;

import com.github.yyyyolo7a79.woodfish.settings.EffectSettings;
import org.jetbrains.annotations.NotNull;

import java.util.Locale;

/** Pure status-bar label and tooltip formatting. */
final class StatusBarText {
    private StatusBarText() {}

    static @NotNull String text(@NotNull EffectSettings s) {
        if (!s.anyActive()) return "Woodfish off";
        return "Woodfish on · " + (s.gradientActive() ? "A" : "") + (s.glowActive() ? "G" : "");
    }

    static @NotNull String tooltip(@NotNull EffectSettings s) {
        String overlay = WoodfishBundle.text(!s.overlayEnabled() ? "status.master.off"
                : !s.anyActive() ? "status.master.quiet" : "status.master.on");
        String glowState = layerState(s.overlayEnabled(), s.glow());
        if (s.glowActive()) glowState += WoodfishBundle.text("status.intensity", String.format(Locale.ROOT, "%.2f×", s.glowIntensity()));
        return WoodfishBundle.text("status.tooltip", overlay, layerState(s.overlayEnabled(), s.syntaxGradient()), glowState);
    }

    private static String layerState(boolean overlayEnabled, boolean layerEnabled) {
        return WoodfishBundle.text(!layerEnabled ? "status.layer.off" : overlayEnabled ? "status.layer.on" : "status.layer.pending");
    }
}
