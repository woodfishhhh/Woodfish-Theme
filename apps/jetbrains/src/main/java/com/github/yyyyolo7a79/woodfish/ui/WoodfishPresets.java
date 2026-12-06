package com.github.yyyyolo7a79.woodfish.ui;

import com.github.yyyyolo7a79.woodfish.settings.NativeOptions;
import com.github.yyyyolo7a79.woodfish.settings.WoodfishState;
import com.github.yyyyolo7a79.woodfish.settings.WoodfishState.CustomPreset;
import com.google.gson.JsonParser;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import java.io.*;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Built-in presets and naming/save/delete rules for custom presets. */
public final class WoodfishPresets {
    public static final int MAX_NAME_LENGTH = 40;

    public record Preset(@NotNull String name, @NotNull String description, boolean builtIn,
                         @NotNull CustomPreset values, String id) {
        public Preset(String name, String description, boolean builtIn, CustomPreset values) {
            this(name, description, builtIn, values, null);
        }

        public void applyTo(@NotNull WoodfishState state) {
            var previous = state.options;
            values.applyTo(state);
            if (builtIn) previous.forEach((k, v) -> {
                if (!NativeOptions.PRESET_KEYS.contains(k)) state.options.put(k, v);
            });
        }
    }

    private static final List<Preset> BUILT_IN = readBuiltIns();

    private static List<Preset> readBuiltIns() {
        try (var reader = new InputStreamReader(Objects.requireNonNull(
                WoodfishPresets.class.getResourceAsStream("/woodfish/presets.json")), StandardCharsets.UTF_8)) {
            var result = new ArrayList<Preset>();
            for (var element : JsonParser.parseReader(reader).getAsJsonArray()) {
                var preset = element.getAsJsonObject();
                String name = preset.get("label").getAsString();
                var values = CustomPreset.capture(name, new WoodfishState());
                preset.getAsJsonObject("values").entrySet().forEach(e -> {
                    if (!e.getValue().isJsonNull()) setValue(values, e.getKey(), e.getValue().getAsString());
                });
                result.add(new Preset(name, preset.get("description").getAsString(), true, values, preset.get("id").getAsString()));
            }
            return List.copyOf(result);
        } catch (IOException e) { throw new ExceptionInInitializerError(e); }
    }

    private static void setValue(CustomPreset p, String key, String value) {
        switch (key) {
            case "overlay.hueShift" -> p.hueShift = Double.parseDouble(value);
            case "overlay.lightnessDelta" -> p.lightnessDelta = Double.parseDouble(value);
            case "overlay.neutralChroma" -> p.neutralChroma = Double.parseDouble(value);
            case "overlay.angle" -> p.angle = Double.parseDouble(value);
            case "glow.intensity" -> p.glowIntensity = Double.parseDouble(value);
            case "syntaxGradient.enabled" -> p.syntaxGradientEnabled = Boolean.parseBoolean(value);
            case "glow.enabled" -> p.glowEnabled = Boolean.parseBoolean(value);
            default -> { if (NativeOptions.KEYS.contains(key)) NativeOptions.set(p.options, key, value); }
        }
    }

    static String displayName(Preset p) { return p.builtIn() ? WoodfishBundle.text("preset." + p.id()) : p.name(); }

    static String displayDescription(Preset p) {
        return p.builtIn() ? WoodfishBundle.text("preset." + p.id() + ".description") : WoodfishBundle.text("preset.custom");
    }

    private WoodfishPresets() {}

    public static @NotNull List<Preset> builtIns() { return BUILT_IN; }

    public static @NotNull List<Preset> customs(@NotNull WoodfishState state) {
        List<Preset> result = new ArrayList<>();
        if (state.customPresets != null) {
            for (CustomPreset p : state.customPresets) {
                if (p != null && p.name != null && !p.name.isBlank()) result.add(new Preset(p.name, "", false, p.copy()));
            }
        }
        return result;
    }

    public static @NotNull List<Preset> all(@NotNull WoodfishState state) {
        List<Preset> result = new ArrayList<>(BUILT_IN);
        result.addAll(customs(state));
        return result;
    }

    public static @Nullable Preset matching(@NotNull WoodfishState state) {
        for (Preset p : all(state)) if (sameEffects(p.values(), state, p.builtIn())) return p;
        return null;
    }

    public static boolean sameEffects(@NotNull CustomPreset p, @NotNull WoodfishState s) { return sameEffects(p, s, false); }

    private static boolean sameEffects(CustomPreset p, WoodfishState s, boolean builtIn) {
        boolean sameOpts = builtIn
                ? NativeOptions.PRESET_KEYS.stream().allMatch(k -> Objects.equals(p.options.get(k), s.options.get(k)))
                : (p.schemaVersion == 0 && p.options.isEmpty()) || p.options.equals(s.options);
        return sameOpts && Double.compare(p.hueShift, s.hueShift) == 0
                && Double.compare(p.lightnessDelta, s.lightnessDelta) == 0
                && Double.compare(p.neutralChroma, s.neutralChroma) == 0 && Double.compare(p.angle, s.angle) == 0
                && p.syntaxGradientEnabled == s.syntaxGradientEnabled && p.cjkGradientEnabled == s.cjkGradientEnabled
                && p.glowEnabled == s.glowEnabled && Double.compare(p.glowIntensity, s.glowIntensity) == 0;
    }

    public static boolean isBuiltInName(@NotNull String name) {
        String stripped = name.strip();
        return BUILT_IN.stream().anyMatch(p -> p.name().equals(stripped) || displayName(p).equals(stripped));
    }

    public static @Nullable CustomPreset findCustom(@NotNull WoodfishState state, @NotNull String name) {
        String stripped = name.strip();
        if (state.customPresets != null) {
            for (CustomPreset p : state.customPresets) if (p != null && stripped.equals(p.name)) return p;
        }
        return null;
    }

    public static @NotNull String summary(@NotNull CustomPreset p) {
        List<String> parts = new ArrayList<>();
        parts.add(p.syntaxGradientEnabled ? WoodfishBundle.text("state.gradient", number(p.hueShift)) : WoodfishBundle.text("state.gradient.off"));
        if (!p.cjkGradientEnabled && (p.syntaxGradientEnabled || p.glowEnabled)) parts.add(WoodfishBundle.text("state.cjk.native"));
        parts.add(p.glowEnabled ? WoodfishBundle.text("state.glow", String.format(Locale.ROOT, "%.2f×", p.glowIntensity)) : WoodfishBundle.text("state.glow.off"));
        return String.join(" · ", parts);
    }

    public static @NotNull String suggestName(@NotNull WoodfishState state) {
        for (int i = 1; ; i++) {
            String candidate = WoodfishBundle.text("preset.unnamed", Integer.toString(i));
            if (findCustom(state, candidate) == null) return candidate;
        }
    }

    public static @Nullable String validateName(@Nullable String raw, @NotNull WoodfishState state) {
        String name = raw == null ? "" : raw.strip();
        if (name.isEmpty()) return WoodfishBundle.text("preset.name.empty");
        if (name.codePointCount(0, name.length()) > MAX_NAME_LENGTH) return WoodfishBundle.text("preset.name.long", MAX_NAME_LENGTH);
        if (isBuiltInName(name)) return WoodfishBundle.text("preset.name.reserved");
        if (findCustom(state, name) == null && customCount(state) >= WoodfishState.MAX_CUSTOM_PRESETS) {
            return WoodfishBundle.text("preset.name.limit", WoodfishState.MAX_CUSTOM_PRESETS);
        }
        return null;
    }

    public static void saveCurrent(@NotNull WoodfishState state, @NotNull String name) {
        String stripped = name.strip();
        CustomPreset captured = CustomPreset.capture(stripped, state);
        if (state.customPresets == null) state.customPresets = new ArrayList<>();
        for (int i = 0; i < state.customPresets.size(); i++) {
            CustomPreset existing = state.customPresets.get(i);
            if (existing != null && stripped.equals(existing.name)) {
                state.customPresets.set(i, captured);
                return;
            }
        }
        state.customPresets.add(captured);
    }

    public static boolean remove(@NotNull WoodfishState state, @NotNull String name) {
        String stripped = name.strip();
        return state.customPresets != null && state.customPresets.removeIf(p -> p != null && stripped.equals(p.name));
    }

    private static int customCount(WoodfishState state) {
        return state.customPresets == null ? 0
                : (int) state.customPresets.stream().filter(p -> p != null && p.name != null && !p.name.isBlank()).count();
    }

    static String number(double value) { return BigDecimal.valueOf(value).stripTrailingZeros().toPlainString(); }
}
