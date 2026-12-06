package com.github.yyyyolo7a79.woodfish.editor;

import com.github.yyyyolo7a79.woodfish.WoodfishPluginDisposable;
import com.github.yyyyolo7a79.woodfish.settings.*;
import com.github.yyyyolo7a79.woodfish.ui.ThemeAppearance;
import com.intellij.ide.ui.*;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.editor.*;
import com.intellij.openapi.editor.colors.*;
import com.intellij.openapi.editor.event.*;
import com.intellij.openapi.editor.ex.EditorEx;
import org.jetbrains.annotations.NotNull;

import javax.swing.UIManager;
import java.awt.Component;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Global lifecycle manager attaching SyntaxEffects to eligible code editors and dispatching setting/scheme updates. */
public final class WoodfishEditorManager implements EditorFactoryListener {
    private static final ThemeAppearance APPEARANCE = new ThemeAppearance();
    private static final Logger LOG = Logger.getInstance(WoodfishEditorManager.class);
    private static final Map<Editor, SyntaxEffects> INSTALLED = new ConcurrentHashMap<>();
    private static final Startup STARTUP = new Startup();
    private static volatile boolean initialScanDone;

    static final class Startup {
        private boolean subscribed;
        synchronized void start(Runnable subscribe, Runnable appearance) {
            if (subscribed) return;
            subscribe.run();
            subscribed = true;
            appearance.run();
        }
    }

    @Override public void editorCreated(@NotNull EditorFactoryEvent event) {
        STARTUP.start(WoodfishEditorManager::subscribe, () -> onEdt(WoodfishEditorManager::syncAppearance));
        if (!initialScanDone) {
            initialScanDone = true;
            for (Editor existing : EditorFactory.getInstance().getAllEditors()) install(existing);
        }
        install(event.getEditor());
    }

    @Override public void editorReleased(@NotNull EditorFactoryEvent event) {
        SyntaxEffects effects = INSTALLED.remove(event.getEditor());
        if (effects != null) disposeQuietly(effects);
    }

    public static int installedCount() { return INSTALLED.size(); }

    public static void disposeAll() {
        INSTALLED.values().forEach(WoodfishEditorManager::disposeQuietly);
        INSTALLED.clear();
        EditorBackdrop.clearCache();
        if (APPEARANCE.restore()) LafManager.getInstance().repaintUI();
    }

    private static void install(Editor editor) {
        if (!(editor instanceof EditorEx ex) || INSTALLED.containsKey(editor) || !isEligible(ex)) return;
        try { INSTALLED.put(editor, SyntaxEffects.install(ex, WoodfishSettings.getInstance().effective())); }
        catch (Throwable t) { LOG.warn("woodfish: 挂载编辑器失败", t); }
    }

    private static boolean isEligible(EditorEx editor) {
        if (editor.isDisposed() || editor.isOneLineMode() || editor.getProject() == null) return false;
        EditorKind kind = editor.getEditorKind();
        return (kind == EditorKind.MAIN_EDITOR || kind == EditorKind.DIFF || kind == EditorKind.PREVIEW)
                && !isTerminalEditor(editor);
    }

    private static boolean isTerminalEditor(Editor editor) {
        try {
            Component c = editor.getContentComponent();
            for (int depth = 0; c != null && depth < 16; depth++, c = c.getParent()) {
                String name = c.getClass().getName();
                if (name.startsWith("com.intellij.terminal") || name.startsWith("org.jetbrains.plugins.terminal")
                        || name.contains("JediTerm")) return true;
            }
        } catch (Throwable ignored) {}
        return false;
    }

    private static void subscribe() {
        var conn = ApplicationManager.getApplication().getMessageBus().connect(WoodfishPluginDisposable.getInstance());
        conn.subscribe(LafManagerListener.TOPIC, manager -> onEdt(WoodfishEditorManager::syncAppearance));
        conn.subscribe(WoodfishSettingsListener.TOPIC, settings -> onEdt(() -> {
            syncAppearance();
            INSTALLED.values().forEach(e -> e.settingsChanged(settings));
        }));
        conn.subscribe(EditorColorsManager.TOPIC, (EditorColorsListener) scheme ->
                onEdt(() -> INSTALLED.values().forEach(SyntaxEffects::schemeChanged)));
    }

    private static void syncAppearance() {
        var theme = LafManager.getInstance().getCurrentUIThemeLookAndFeel();
        if (APPEARANCE.apply(UIManager.getLookAndFeelDefaults(), WoodfishSettings.getInstance().effective(),
                theme == null ? null : theme.getId())) {
            LafManager.getInstance().repaintUI();
        }
    }

    private static void onEdt(Runnable task) {
        var app = ApplicationManager.getApplication();
        if (app.isDispatchThread()) task.run();
        else app.invokeLater(task);
    }

    private static void disposeQuietly(SyntaxEffects effects) {
        try {
            effects.dispose();
        } catch (Throwable t) {
            LOG.warn("woodfish: 卸载编辑器效果失败", t);
        }
    }
}
