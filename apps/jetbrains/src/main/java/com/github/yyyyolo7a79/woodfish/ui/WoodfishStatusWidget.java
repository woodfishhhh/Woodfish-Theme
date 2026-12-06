package com.github.yyyyolo7a79.woodfish.ui;

import com.github.yyyyolo7a79.woodfish.settings.*;
import com.intellij.ide.DataManager;
import com.intellij.openapi.actionSystem.DataContext;
import com.intellij.openapi.actionSystem.impl.SimpleDataContext;
import com.intellij.openapi.application.*;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.ui.popup.JBPopup;
import com.intellij.openapi.wm.*;
import org.jetbrains.annotations.*;

/** Status bar widget displaying Woodfish state and opening the feature menu popup. */
final class WoodfishStatusWidget implements StatusBarWidget, StatusBarWidget.MultipleTextValuesPresentation {
    private final Project project;
    private volatile StatusBar statusBar;

    WoodfishStatusWidget(@NotNull Project project) { this.project = project; }

    @Override public @NotNull String ID() { return WoodfishStatusWidgetFactory.ID; }
    @Override public @NotNull WidgetPresentation getPresentation() { return this; }
    @Override public @NotNull String getSelectedValue() { return StatusBarText.text(WoodfishSettings.getInstance().effective()); }
    @Override public @NotNull String getTooltipText() { return StatusBarText.tooltip(WoodfishSettings.getInstance().effective()); }
    @Override public void dispose() { statusBar = null; }

    @Override public void install(@NotNull StatusBar statusBar) {
        this.statusBar = statusBar;
        ApplicationManager.getApplication().getMessageBus().connect(this)
                .subscribe(WoodfishSettingsListener.TOPIC, settings -> refresh());
    }

    @Override public @Nullable JBPopup getPopup() {
        StatusBar bar = statusBar;
        DataContext ctx = bar != null ? DataManager.getInstance().getDataContext(bar.getComponent())
                : SimpleDataContext.getProjectContext(project);
        return WoodfishMenus.createFeatureMenu(ctx);
    }

    private void refresh() {
        StatusBar bar = statusBar;
        if (bar == null) return;
        var app = ApplicationManager.getApplication();
        if (app.isDispatchThread()) {
            bar.updateWidget(ID());
        } else {
            app.invokeLater(() -> {
                StatusBar cur = statusBar;
                if (cur != null) cur.updateWidget(ID());
            }, ModalityState.any());
        }
    }
}
