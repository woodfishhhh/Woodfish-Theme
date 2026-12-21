package com.github.yyyyolo7a79.woodfish.ui;

import com.github.yyyyolo7a79.woodfish.settings.WoodfishState;
import org.jetbrains.annotations.NotNull;

import java.util.*;

/** Formats the Markdown diagnostics report (pure logic, no IDE dependencies). */
final class DiagnosticsReport {
    record Facts(String pluginVersion, String ide, String build, String jbr, String os, String uiScale,
                 String uiTheme, String colorScheme, int installedEditors) {}

    private DiagnosticsReport() {}

    static @NotNull String format(@NotNull Facts f, @NotNull WoodfishState s) {
        return String.join("\n", List.of(
                WoodfishBundle.text("report.title"), "", WoodfishBundle.text("report.header"), "| --- | --- |",
                row(WoodfishBundle.text("report.version"), f.pluginVersion()),
                row("IDE", f.ide()), row("Build", f.build()), row("JBR", f.jbr()),
                row(WoodfishBundle.text("report.os"), f.os()), row(WoodfishBundle.text("report.scale"), f.uiScale()),
                row(WoodfishBundle.text("report.theme"), f.uiTheme()), row(WoodfishBundle.text("report.scheme"), f.colorScheme()),
                row(WoodfishBundle.text("report.editors"), String.valueOf(f.installedEditors())),
                "", WoodfishBundle.text("report.settings"), "", "```json", "{",
                "  \"overlayEnabled\": " + s.overlayEnabled + ",",
                "  \"syntaxGradientEnabled\": " + s.syntaxGradientEnabled + ",",
                "  \"cjkGradientEnabled\": " + s.cjkGradientEnabled + ",",
                "  \"glowEnabled\": " + s.glowEnabled + ",",
                "  \"hueShift\": " + WoodfishPresets.number(s.hueShift) + ",",
                "  \"lightnessDelta\": " + WoodfishPresets.number(s.lightnessDelta) + ",",
                "  \"neutralChroma\": " + WoodfishPresets.number(s.neutralChroma) + ",",
                "  \"angle\": " + WoodfishPresets.number(s.angle) + ",",
                "  \"glowIntensity\": " + WoodfishPresets.number(s.glowIntensity) + ",",
                "  \"neovideCursorEnabled\": " + s.neovideCursor.enabled + ",",
                "  \"neovideTrailMode\": \"" + s.neovideCursor.trailMode + "\",",
                "  \"customPresets\": " + presetNames(s) + ",",
                "  \"welcomeShown\": " + s.welcomeShown,
                "}", "```")) + "\n";
    }

    private static String row(String key, String value) { return "| " + key + " | " + value.replace("|", "\\|") + " |"; }

    private static String presetNames(WoodfishState s) {
        List<String> names = new ArrayList<>();
        for (WoodfishPresets.Preset p : WoodfishPresets.customs(s)) {
            names.add("\"" + p.name().replace("\\", "\\\\").replace("\"", "\\\"") + "\"");
        }
        return "[" + String.join(", ", names) + "]";
    }
}
