package com.github.yyyyolo7a79.woodfish.ui;

import com.github.yyyyolo7a79.woodfish.editor.WoodfishEditorManager;
import com.github.yyyyolo7a79.woodfish.settings.WoodfishSettings;
import com.github.yyyyolo7a79.woodfish.ui.DiagnosticsReport.Facts;
import com.intellij.ide.plugins.cl.PluginAwareClassLoader;
import com.intellij.ide.ui.LafManager;
import com.intellij.openapi.application.ApplicationInfo;
import com.intellij.openapi.editor.colors.*;
import com.intellij.openapi.fileEditor.FileEditorManager;
import com.intellij.openapi.project.Project;
import com.intellij.testFramework.LightVirtualFile;
import com.intellij.ui.scale.JBUIScale;
import org.jetbrains.annotations.*;

import java.awt.GraphicsEnvironment;
import java.util.Locale;

/** Collects IDE, JBR, display, and Woodfish state for the diagnostics markdown report. */
public final class WoodfishDiagnostics {
    private static final String UNKNOWN = WoodfishBundle.text("report.unknown");

    private WoodfishDiagnostics() {}

    public static @NotNull String build() {
        return DiagnosticsReport.format(collect(), WoodfishSettings.getInstance().snapshotState());
    }

    public static void openInEditor(@NotNull Project project, @NotNull String report) {
        if (!project.isDisposed()) {
            FileEditorManager.getInstance(project).openFile(new LightVirtualFile("woodfish-diagnostics.md", report), true);
        }
    }

    private static Facts collect() {
        ApplicationInfo app = ApplicationInfo.getInstance();
        EditorColorsScheme scheme = EditorColorsManager.getInstance().getGlobalScheme();
        String schemeName = scheme.getDisplayName().equals(scheme.getName())
                ? scheme.getName() : scheme.getDisplayName() + "（" + scheme.getName() + "）";
        String theme = LafManager.getInstance().getCurrentUIThemeLookAndFeel().getName();
        return new Facts(pluginVersion(), app.getFullApplicationName(), app.getBuild().asString(),
                System.getProperty("java.runtime.version", UNKNOWN) + "（" + System.getProperty("java.vm.vendor", UNKNOWN) + "）",
                System.getProperty("os.name", UNKNOWN) + " " + System.getProperty("os.version", "") + "（" + System.getProperty("os.arch", UNKNOWN) + "）",
                uiScale(), theme == null ? UNKNOWN : theme, schemeName, WoodfishEditorManager.installedCount());
    }

    private static String pluginVersion() {
        if (WoodfishDiagnostics.class.getClassLoader() instanceof PluginAwareClassLoader loader) {
            String v = loader.getPluginDescriptor().getVersion();
            if (v != null) return v;
        }
        return UNKNOWN;
    }

    private static String uiScale() {
        String ide = percent(JBUIScale.scale(1f));
        Double sys = systemScale();
        return sys == null ? "IDE " + ide : WoodfishBundle.text("report.scale.both", ide, percent(sys.floatValue()));
    }

    private static @Nullable Double systemScale() {
        try {
            return GraphicsEnvironment.isHeadless() ? null
                    : GraphicsEnvironment.getLocalGraphicsEnvironment().getDefaultScreenDevice()
                            .getDefaultConfiguration().getDefaultTransform().getScaleX();
        } catch (RuntimeException e) { return null; }
    }

    private static String percent(float scale) { return String.format(Locale.ROOT, "%.0f%%", scale * 100); }
}
