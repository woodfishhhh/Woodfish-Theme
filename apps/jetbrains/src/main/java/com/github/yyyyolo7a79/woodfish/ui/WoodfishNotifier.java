package com.github.yyyyolo7a79.woodfish.ui;

import com.github.yyyyolo7a79.woodfish.settings.WoodfishSettings;
import com.intellij.notification.*;
import com.intellij.openapi.actionSystem.AnAction;
import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.util.text.StringUtil;
import org.jetbrains.annotations.*;

/** Central helper for balloon notifications in the Woodfish Theme group. */
public final class WoodfishNotifier {
    public static final String GROUP_ID = "Woodfish Theme";
    private static final Logger LOG = Logger.getInstance(WoodfishNotifier.class);

    private WoodfishNotifier() {}

    public static void notify(@Nullable Project project, @NotNull NotificationType type,
                              @NotNull String title, @NotNull String content, @NotNull AnAction... actions) {
        NotificationGroup group = NotificationGroupManager.getInstance().getNotificationGroup(GROUP_ID);
        if (group == null) {
            LOG.warn("woodfish: 通知组未注册：" + GROUP_ID);
            return;
        }
        Notification n = group.createNotification(title, content, type);
        for (AnAction a : actions) n.addAction(a);
        n.notify(project);
    }

    public static void info(@Nullable Project project, @NotNull String title, @NotNull String content, @NotNull AnAction... actions) {
        notify(project, NotificationType.INFORMATION, title, content, actions);
    }

    public static void warnIfOverlayOff(@Nullable Project project, @NotNull String what) {
        if (WoodfishSettings.getInstance().effective().overlayEnabled()) return;
        info(project, WoodfishBundle.text("tooltip.overlay.off.title"),
                WoodfishBundle.text("tooltip.overlay.off.detail", escape(what)),
                NotificationAction.createSimpleExpiring(WoodfishBundle.text("tooltip.overlay.enable"),
                        () -> WoodfishSettings.getInstance().update(s -> s.overlayEnabled = true)));
    }

    public static @NotNull String escape(@NotNull String text) { return StringUtil.escapeXmlEntities(text); }
}
