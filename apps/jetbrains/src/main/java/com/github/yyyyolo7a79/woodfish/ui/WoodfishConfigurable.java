package com.github.yyyyolo7a79.woodfish.ui;

import com.github.yyyyolo7a79.woodfish.settings.*;
import com.intellij.openapi.options.*;
import com.intellij.openapi.util.Disposer;
import org.jetbrains.annotations.*;

import javax.swing.JComponent;

/** Settings | Tools | Woodfish Theme configurable. */
public final class WoodfishConfigurable implements SearchableConfigurable, Configurable.NoScroll {
    public static final String ID = "com.github.yyyyolo7a79.woodfish.settings";
    private WoodfishSettingsPanel panel;

    @Override public @NotNull String getId() { return ID; }
    @Override public String getDisplayName() { return "Woodfish Theme"; }

    @Override public @Nullable JComponent createComponent() {
        if (panel == null) panel = new WoodfishSettingsPanel();
        return panel.getComponent();
    }

    @Override public @Nullable JComponent getPreferredFocusedComponent() {
        return panel == null ? null : panel.getPreferredFocusedComponent();
    }

    @Override public boolean isModified() {
        return panel != null && (panel.hasInvalidInput() || !pending().equals(WoodfishSettings.getInstance().snapshotState()));
    }

    @Override public void apply() throws ConfigurationException {
        if (panel == null) return;
        panel.validateInput();
        WoodfishSettings.getInstance().replace(pending());
    }

    @Override public void reset() { if (panel != null) panel.load(WoodfishSettings.getInstance().snapshotState()); }

    @Override public void disposeUIResources() {
        if (panel != null) {
            Disposer.dispose(panel);
            panel = null;
        }
    }

    private WoodfishState pending() {
        WoodfishState state = panel.editedState();
        WoodfishState current = WoodfishSettings.getInstance().snapshotState();
        state.welcomeShown = current.welcomeShown;
        state.neovideCursor = current.neovideCursor;
        return state.normalize();
    }
}
