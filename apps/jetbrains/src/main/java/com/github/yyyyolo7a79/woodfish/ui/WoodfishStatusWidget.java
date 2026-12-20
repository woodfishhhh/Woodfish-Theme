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

import java.util.concurrent.atomic.AtomicBoolean;

/** Status bar widget displaying Woodfish state and opening the feature menu popup. */
final class WoodfishStatusWidget implements StatusBarWidget, StatusBarWidget.MultipleTextValuesPresentation {
    private final Project project;
    private final AtomicBoolean refreshPending = new AtomicBoolean();
    private volatile boolean disposed;
    private volatile StatusBar statusBar;
    private volatile EffectSettings latestSettings;

    WoodfishStatusWidget(@NotNull Project project) { this.project = project; }

    @Override public @NotNull String ID() { return WoodfishStatusWidgetFactory.ID; }
    @Override public @NotNull WidgetPresentation getPresentation() { return this; }
    @Override public @NotNull String getSelectedValue() { return StatusBarText.text(currentSettings()); }
    @Override public @NotNull String getTooltipText() { return StatusBarText.tooltip(currentSettings()); }

    @Override
    public void dispose() {
        disposed = true;
        statusBar = null;
        refreshPending.set(false);
    }

    @Override
    public void install(@NotNull StatusBar statusBar) {
        this.statusBar = statusBar;
        ApplicationManager.getApplication().getMessageBus().connect(this)
                .subscribe(WoodfishSettingsListener.TOPIC, settings -> {
                    latestSettings = settings;
                    scheduleRefresh();
                });
    }

    @Override
    public @Nullable JBPopup getPopup() {
        StatusBar bar = statusBar;
        DataContext ctx = bar != null ? DataManager.getInstance().getDataContext(bar.getComponent())
                : SimpleDataContext.getProjectContext(project);
        return WoodfishMenus.createFeatureMenu(ctx);
    }

    private EffectSettings currentSettings() {
        EffectSettings cached = latestSettings;
        return cached != null ? cached : WoodfishSettings.getInstance().effective();
    }

    private void scheduleRefresh() {
        if (disposed || statusBar == null || project.isDisposed()) return;
        if (!refreshPending.compareAndSet(false, true)) return;
        var app = ApplicationManager.getApplication();
        if (app == null || app.isDisposed()) {
            refreshPending.set(false);
            return;
        }
        // 统一异步合并刷新并带卸载守卫，避免消息总线回调中同步重入 getInstance() 或卸载后刷新已销毁小部件。
        app.invokeLater(() -> {
            refreshPending.set(false);
            StatusBar cur = statusBar;
            if (!disposed && cur != null && !project.isDisposed() && !app.isDisposed()) {
                cur.updateWidget(ID());
            }
        }, ModalityState.any());
    }
}
