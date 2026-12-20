package com.github.yyyyolo7a79.woodfish.settings;

import java.util.*;

/** Immutable settings snapshot passed safely to renderers and background glow threads. */
public record EffectSettings(
        boolean overlayEnabled, double hueShift, double lightnessDelta, double neutralChroma, double angle,
        boolean syntaxGradient, boolean cjkGradientEnabled, boolean glow, double glowIntensity,
        long version, Map<String, String> options, NeovideCursorState neovideCursor) {

    public EffectSettings {
        neovideCursor = neovideCursor == null ? new NeovideCursorState() : neovideCursor.copy();
    }

    public EffectSettings(
            boolean overlayEnabled, double hueShift, double lightnessDelta, double neutralChroma, double angle,
            boolean syntaxGradient, boolean cjkGradientEnabled, boolean glow, double glowIntensity,
            long version, Map<String, String> options) {
        this(overlayEnabled, hueShift, lightnessDelta, neutralChroma, angle, syntaxGradient, cjkGradientEnabled,
                glow, glowIntensity, version, options, new NeovideCursorState());
    }

    public String value(String key) { return NativeOptions.get(options, key); }
    public boolean on(String key) { return Boolean.parseBoolean(value(key)); }
    public double number(String key) { return Double.parseDouble(value(key)); }

    public EffectSettings forScheme(String name) {
        var scoped = new HashMap<>(options);
        String prefix = "theme." + name.replaceFirst("^_@user_", "").replace(' ', '_') + ".";
        for (String key : NativeOptions.KEYS) {
            String themed = NativeOptions.schema(prefix + key);
            if (themed != null) scoped.putIfAbsent(key, themed);
        }
        return new EffectSettings(overlayEnabled, hueShift, lightnessDelta, neutralChroma, angle, syntaxGradient,
                cjkGradientEnabled, glow, glowIntensity, version, Map.copyOf(scoped), neovideCursor);
    }

    public static EffectSettings from(WoodfishState s, long version) {
        return new EffectSettings(s.overlayEnabled, s.hueShift, s.lightnessDelta, s.neutralChroma, s.angle,
                s.syntaxGradientEnabled, s.cjkGradientEnabled, s.glowEnabled, s.glowIntensity, version,
                Map.copyOf(s.options), s.neovideCursor);
    }

    @Override
    public NeovideCursorState neovideCursor() { return neovideCursor.copy(); }

    public boolean neovideTrailActive() { return neovideCursor.enabled; }
    public boolean gradientActive() { return overlayEnabled && syntaxGradient; }
    public boolean glowActive() { return overlayEnabled && glow; }
    public boolean anyActive() { return gradientActive() || glowActive(); }
}
