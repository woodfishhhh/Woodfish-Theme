package com.github.yyyyolo7a79.woodfish.ui;

import com.github.yyyyolo7a79.woodfish.settings.WoodfishSettings;
import com.intellij.openapi.options.Configurable;
import com.intellij.openapi.options.SearchableConfigurable;
import com.intellij.openapi.util.Disposer;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import javax.swing.JComponent;

/** Settings | Tools | Woodfish Theme | Neovide Caret Trail subpage. */
public final class NeovideCursorConfigurable implements SearchableConfigurable, Configurable.NoScroll {
    public static final String ID = "com.github.yyyyolo7a79.woodfish.cursorTrail";
    private NeovideCursorSettingsPanel panel;

    @Override public @NotNull String getId() { return ID; }
    @Override public String getDisplayName() { return WoodfishBundle.text("configurable.neovideCursor.name"); }

    @Override
    public @Nullable JComponent createComponent() {
        if (panel == null) panel = new NeovideCursorSettingsPanel();
        return panel.getComponent();
    }

    @Override
    public @Nullable JComponent getPreferredFocusedComponent() {
        return panel == null ? null : panel.getPreferredFocusedComponent();
    }

    @Override
    public boolean isModified() {
        return panel != null && !panel.save().normalize()
                .equals(WoodfishSettings.getInstance().snapshotState().neovideCursor);
    }

    @Override
    public void apply() {
        if (panel == null) return;
        WoodfishSettings.getInstance().update(s -> s.neovideCursor = panel.save().normalize());
    }

    @Override
    public void reset() {
        if (panel != null) panel.load(WoodfishSettings.getInstance().snapshotState().neovideCursor);
    }

    @Override
    public void disposeUIResources() {
        if (panel != null) {
            Disposer.dispose(panel);
            panel = null;
        }
    }
}
