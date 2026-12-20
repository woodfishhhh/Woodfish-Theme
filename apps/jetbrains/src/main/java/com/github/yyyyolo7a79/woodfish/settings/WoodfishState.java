package com.github.yyyyolo7a79.woodfish.settings;

import java.util.*;

/** Persisted state for WoodfishSettings (XmlSerializer requires public fields with defaults). */
public final class WoodfishState {
    public static final int CURRENT_MIGRATION_VERSION = 2;
    public static final int MAX_CUSTOM_PRESETS = 32;

    public static final double HUE_SHIFT_MIN = SharedDefaults.number("overlay.hueShift.min"),
            HUE_SHIFT_MAX = SharedDefaults.number("overlay.hueShift.max");
    public static final double LIGHTNESS_DELTA_MIN = SharedDefaults.number("overlay.lightnessDelta.min"),
            LIGHTNESS_DELTA_MAX = SharedDefaults.number("overlay.lightnessDelta.max");
    public static final double NEUTRAL_CHROMA_MIN = SharedDefaults.number("overlay.neutralChroma.min"),
            NEUTRAL_CHROMA_MAX = SharedDefaults.number("overlay.neutralChroma.max");
    public static final double ANGLE_MIN = SharedDefaults.number("overlay.angle.min"),
            ANGLE_MAX = SharedDefaults.number("overlay.angle.max");
    public static final double GLOW_INTENSITY_MIN = SharedDefaults.number("glow.intensity.min"),
            GLOW_INTENSITY_MAX = SharedDefaults.number("glow.intensity.max");

    public static final double DEFAULT_HUE_SHIFT = SharedDefaults.number("overlay.hueShift");
    public static final double DEFAULT_LIGHTNESS_DELTA = SharedDefaults.number("overlay.lightnessDelta");
    public static final double DEFAULT_NEUTRAL_CHROMA = SharedDefaults.number("overlay.neutralChroma");
    public static final double DEFAULT_ANGLE = SharedDefaults.number("overlay.angle");
    public static final double DEFAULT_GLOW_INTENSITY = SharedDefaults.number("glow.intensity");

    public boolean overlayEnabled = true;
    public double hueShift = DEFAULT_HUE_SHIFT;
    public double lightnessDelta = DEFAULT_LIGHTNESS_DELTA;
    public double neutralChroma = DEFAULT_NEUTRAL_CHROMA;
    public double angle = DEFAULT_ANGLE;
    public boolean syntaxGradientEnabled = true;
    public boolean cjkGradientEnabled = true;
    public int migrationVersion = 0;
    public boolean glowEnabled = true;
    public double glowIntensity = DEFAULT_GLOW_INTENSITY;
    public Map<String, String> options = new LinkedHashMap<>();
    public List<CustomPreset> customPresets = new ArrayList<>();
    public NeovideCursorState neovideCursor = new NeovideCursorState();
    public boolean welcomeShown = false;

    public static final class CustomPreset {
        public int schemaVersion;
        public String name = "";
        public double hueShift = Double.NaN, lightnessDelta = Double.NaN, neutralChroma = Double.NaN, angle = Double.NaN;
        public boolean syntaxGradientEnabled = true, cjkGradientEnabled = true, glowEnabled = true;
        public double glowIntensity = DEFAULT_GLOW_INTENSITY;
        public Map<String, String> options = new LinkedHashMap<>();

        public CustomPreset() {}

        public static CustomPreset capture(String name, WoodfishState s) {
            var p = new CustomPreset();
            p.schemaVersion = 1;
            p.name = name;
            p.hueShift = s.hueShift;
            p.lightnessDelta = s.lightnessDelta;
            p.neutralChroma = s.neutralChroma;
            p.angle = s.angle;
            p.syntaxGradientEnabled = s.syntaxGradientEnabled;
            p.cjkGradientEnabled = s.cjkGradientEnabled;
            p.glowEnabled = s.glowEnabled;
            p.glowIntensity = s.glowIntensity;
            p.options = NativeOptions.normalize(s.options);
            return p;
        }

        private void restoreXmlDefaults(Map<String, String> stored) {
            boolean mainSnap = schemaVersion == 0 && stored != null && !stored.isEmpty();
            if (Double.isNaN(hueShift)) hueShift = mainSnap ? 32 : 24;
            if (Double.isNaN(lightnessDelta)) lightnessDelta = mainSnap ? .12 : .06;
            if (Double.isNaN(neutralChroma)) neutralChroma = mainSnap ? .075 : .06;
            if (Double.isNaN(angle)) angle = mainSnap ? 45 : 90;
            if (mainSnap) schemaVersion = 1;
        }

        public void applyTo(WoodfishState s) {
            restoreXmlDefaults(options);
            s.hueShift = hueShift;
            s.lightnessDelta = lightnessDelta;
            s.neutralChroma = neutralChroma;
            s.angle = angle;
            s.syntaxGradientEnabled = syntaxGradientEnabled;
            s.cjkGradientEnabled = cjkGradientEnabled;
            s.glowEnabled = glowEnabled;
            s.glowIntensity = glowIntensity;
            if (schemaVersion > 0) s.options = NativeOptions.normalize(options);
        }

        public CustomPreset copy() {
            var p = new CustomPreset();
            p.schemaVersion = schemaVersion;
            p.name = name;
            p.hueShift = hueShift;
            p.lightnessDelta = lightnessDelta;
            p.neutralChroma = neutralChroma;
            p.angle = angle;
            p.syntaxGradientEnabled = syntaxGradientEnabled;
            p.cjkGradientEnabled = cjkGradientEnabled;
            p.glowEnabled = glowEnabled;
            p.glowIntensity = glowIntensity;
            p.restoreXmlDefaults(options);
            p.options = NativeOptions.normalize(options);
            return p;
        }

        @Override public boolean equals(Object o) {
            return this == o || o instanceof CustomPreset p && schemaVersion == p.schemaVersion
                    && Objects.equals(options, p.options) && Objects.equals(name, p.name)
                    && Double.compare(hueShift, p.hueShift) == 0 && Double.compare(lightnessDelta, p.lightnessDelta) == 0
                    && Double.compare(neutralChroma, p.neutralChroma) == 0 && Double.compare(angle, p.angle) == 0
                    && syntaxGradientEnabled == p.syntaxGradientEnabled && cjkGradientEnabled == p.cjkGradientEnabled
                    && glowEnabled == p.glowEnabled && Double.compare(glowIntensity, p.glowIntensity) == 0;
        }

        @Override public int hashCode() {
            return Objects.hash(schemaVersion, options, name, hueShift, lightnessDelta, neutralChroma, angle,
                    syntaxGradientEnabled, cjkGradientEnabled, glowEnabled, glowIntensity);
        }
    }

    public WoodfishState copy() {
        var s = new WoodfishState();
        s.overlayEnabled = overlayEnabled;
        s.hueShift = hueShift;
        s.lightnessDelta = lightnessDelta;
        s.neutralChroma = neutralChroma;
        s.angle = angle;
        s.syntaxGradientEnabled = syntaxGradientEnabled;
        s.cjkGradientEnabled = cjkGradientEnabled;
        s.migrationVersion = migrationVersion;
        s.glowEnabled = glowEnabled;
        s.glowIntensity = glowIntensity;
        s.options = NativeOptions.normalize(options);
        s.neovideCursor = neovideCursor == null ? new NeovideCursorState() : neovideCursor.copy();
        s.welcomeShown = welcomeShown;
        if (customPresets != null) {
            for (CustomPreset p : customPresets) {
                if (p != null) s.customPresets.add(p.copy());
            }
        }
        return s;
    }

    WoodfishState migrateLegacySettings() {
        if (migrationVersion < CURRENT_MIGRATION_VERSION) migrationVersion = CURRENT_MIGRATION_VERSION;
        return this;
    }

    public WoodfishState normalize() {
        options = NativeOptions.normalize(options);
        neovideCursor = (neovideCursor == null ? new NeovideCursorState() : neovideCursor).normalize();
        hueShift = clamp(hueShift, HUE_SHIFT_MIN, HUE_SHIFT_MAX, DEFAULT_HUE_SHIFT);
        lightnessDelta = clamp(lightnessDelta, LIGHTNESS_DELTA_MIN, LIGHTNESS_DELTA_MAX, DEFAULT_LIGHTNESS_DELTA);
        neutralChroma = clamp(neutralChroma, NEUTRAL_CHROMA_MIN, NEUTRAL_CHROMA_MAX, DEFAULT_NEUTRAL_CHROMA);
        angle = clamp(angle, ANGLE_MIN, ANGLE_MAX, DEFAULT_ANGLE);
        glowIntensity = clamp(glowIntensity, GLOW_INTENSITY_MIN, GLOW_INTENSITY_MAX, DEFAULT_GLOW_INTENSITY);

        List<CustomPreset> cleaned = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        if (customPresets != null) {
            for (CustomPreset p : customPresets) {
                if (p == null || p.name == null || p.name.isBlank()) continue;
                p.name = p.name.strip();
                if (!seen.add(p.name) || cleaned.size() >= MAX_CUSTOM_PRESETS) continue;
                p.restoreXmlDefaults(p.options);
                p.hueShift = clamp(p.hueShift, HUE_SHIFT_MIN, HUE_SHIFT_MAX, DEFAULT_HUE_SHIFT);
                p.lightnessDelta = clamp(p.lightnessDelta, LIGHTNESS_DELTA_MIN, LIGHTNESS_DELTA_MAX, DEFAULT_LIGHTNESS_DELTA);
                p.neutralChroma = clamp(p.neutralChroma, NEUTRAL_CHROMA_MIN, NEUTRAL_CHROMA_MAX, DEFAULT_NEUTRAL_CHROMA);
                p.angle = clamp(p.angle, ANGLE_MIN, ANGLE_MAX, DEFAULT_ANGLE);
                p.glowIntensity = clamp(p.glowIntensity, GLOW_INTENSITY_MIN, GLOW_INTENSITY_MAX, DEFAULT_GLOW_INTENSITY);
                p.options = NativeOptions.normalize(p.options);
                cleaned.add(p);
            }
        }
        customPresets = cleaned;
        return this;
    }

    public void resetEffects() {
        var d = new WoodfishState();
        hueShift = d.hueShift;
        lightnessDelta = d.lightnessDelta;
        neutralChroma = d.neutralChroma;
        angle = d.angle;
        syntaxGradientEnabled = d.syntaxGradientEnabled;
        cjkGradientEnabled = d.cjkGradientEnabled;
        glowEnabled = d.glowEnabled;
        glowIntensity = d.glowIntensity;
        options.clear();
        neovideCursor = new NeovideCursorState();
    }

    private static double clamp(double v, double min, double max, double fallback) {
        return Double.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
    }

    @Override public boolean equals(Object o) {
        return this == o || o instanceof WoodfishState s && Objects.equals(options, s.options)
                && overlayEnabled == s.overlayEnabled && Double.compare(hueShift, s.hueShift) == 0
                && Double.compare(lightnessDelta, s.lightnessDelta) == 0 && Double.compare(neutralChroma, s.neutralChroma) == 0
                && Double.compare(angle, s.angle) == 0 && syntaxGradientEnabled == s.syntaxGradientEnabled
                && cjkGradientEnabled == s.cjkGradientEnabled && migrationVersion == s.migrationVersion
                && glowEnabled == s.glowEnabled && Double.compare(glowIntensity, s.glowIntensity) == 0
                && welcomeShown == s.welcomeShown && Objects.equals(customPresets, s.customPresets)
                && Objects.equals(neovideCursor, s.neovideCursor);
    }

    @Override public int hashCode() {
        return Objects.hash(options, overlayEnabled, hueShift, lightnessDelta, neutralChroma, angle,
                syntaxGradientEnabled, cjkGradientEnabled, migrationVersion, glowEnabled, glowIntensity,
                welcomeShown, customPresets, neovideCursor);
    }
}
