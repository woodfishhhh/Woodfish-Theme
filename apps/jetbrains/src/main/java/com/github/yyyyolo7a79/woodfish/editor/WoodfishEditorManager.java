package com.github.yyyyolo7a79.woodfish.editor;

import com.github.yyyyolo7a79.woodfish.WoodfishPluginDisposable;
import com.github.yyyyolo7a79.woodfish.cursor.NeovideCaretManager;
import com.github.yyyyolo7a79.woodfish.settings.*;
import com.github.yyyyolo7a79.woodfish.ui.ThemeAppearance;
import com.intellij.ide.ui.*;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.application.ModalityState;
import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.editor.*;
import com.intellij.openapi.editor.colors.*;
import com.intellij.openapi.editor.event.*;
import com.intellij.openapi.editor.ex.EditorEx;
import com.intellij.openapi.project.Project;
import org.jetbrains.annotations.NotNull;

import javax.swing.UIManager;
import java.awt.Component;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import java.util.function.Predicate;

/** Global lifecycle manager attaching SyntaxEffects to eligible code editors and dispatching setting/scheme updates. */
public final class WoodfishEditorManager implements EditorFactoryListener {
    private static final ThemeAppearance APPEARANCE = new ThemeAppearance();
    private static final Logger LOG = Logger.getInstance(WoodfishEditorManager.class);
    private static final Map<Editor, SyntaxEffects> INSTALLED = new ConcurrentHashMap<>();
    private static final Startup STARTUP = new Startup();
    private static final RefreshScheduler REFRESH = new RefreshScheduler(
            WoodfishEditorManager::invokeLaterOnEdt,
            WoodfishEditorManager::applyAppearanceFromSettings,
            WoodfishEditorManager::applySettingsSnapshot,
            WoodfishEditorManager::applySchemeChange);
    private static volatile boolean initialScanDone;

    /** 一次性启动门栓：仅用原子标记防重复，避免持锁回调订阅或外观同步。 */
    static final class Startup {
        private final AtomicBoolean started = new AtomicBoolean();

        void start(Runnable subscribe, Runnable appearance) {
            if (!started.compareAndSet(false, true)) return;
            subscribe.run();
            appearance.run();
        }

        void reset() {
            started.set(false);
        }
    }

    /**
     * 合并异步刷新调度器：绝不在当前调用栈同步重入，并带代际号卸载守卫，
     * 防止插件动态卸载后已排队的 invokeLater 任务再次跑起来覆盖 UIManager 或触发服务初始化。
     */
    static final class RefreshScheduler {
        private final Predicate<Runnable> defer;
        private final Runnable onAppearance;
        private final Consumer<EffectSettings> onSettings;
        private final Runnable onScheme;
        private final AtomicLong generation = new AtomicLong();
        private final AtomicBoolean active = new AtomicBoolean();
        private final AtomicBoolean appearancePending = new AtomicBoolean();
        private final AtomicBoolean settingsPending = new AtomicBoolean();
        private final AtomicBoolean schemePending = new AtomicBoolean();
        private final AtomicReference<EffectSettings> latestSettings = new AtomicReference<>();

        RefreshScheduler(Predicate<Runnable> defer, Runnable onAppearance,
                         Consumer<EffectSettings> onSettings, Runnable onScheme) {
            this.defer = defer;
            this.onAppearance = onAppearance;
            this.onSettings = onSettings;
            this.onScheme = onScheme;
        }

        void activate() {
            generation.incrementAndGet();
            active.set(true);
        }

        void deactivate() {
            active.set(false);
            generation.incrementAndGet();
            appearancePending.set(false);
            settingsPending.set(false);
            schemePending.set(false);
            latestSettings.set(null);
        }

        void scheduleAppearance() {
            scheduleFlag(appearancePending, onAppearance);
        }

        void scheduleSettings(EffectSettings settings) {
            if (!active.get()) return;
            latestSettings.set(settings);
            scheduleFlag(settingsPending, this::flushLatestSettings);
        }

        void scheduleScheme() {
            scheduleFlag(schemePending, onScheme);
        }

        private void flushLatestSettings() {
            EffectSettings next = latestSettings.get();
            if (next != null) onSettings.accept(next);
        }

        private void scheduleFlag(AtomicBoolean pending, Runnable action) {
            if (!active.get() || !pending.compareAndSet(false, true)) return;
            long token = generation.get();
            if (!defer.test(() -> runIfCurrent(token, pending, action))) {
                pending.set(false);
            }
        }

        private void runIfCurrent(long token, AtomicBoolean pending, Runnable action) {
            if (!active.get() || generation.get() != token) return;
            pending.set(false);
            action.run();
        }
    }

    @Override
    public void editorCreated(@NotNull EditorFactoryEvent event) {
        STARTUP.start(() -> {
            REFRESH.activate();
            subscribe();
        }, REFRESH::scheduleAppearance);
        EffectSettings current = WoodfishSettings.getInstance().effective();
        if (!initialScanDone) {
            initialScanDone = true;
            for (Editor existing : EditorFactory.getInstance().getAllEditors()) install(existing, current);
        }
        install(event.getEditor(), current);
    }

    @Override
    public void editorReleased(@NotNull EditorFactoryEvent event) {
        SyntaxEffects effects = INSTALLED.remove(event.getEditor());
        if (effects != null) disposeQuietly(effects);
        NeovideCaretManager.editorReleased(event.getEditor());
    }

    public static int installedCount() { return INSTALLED.size(); }

    public static void disposeAll() {
        REFRESH.deactivate();
        STARTUP.reset();
        initialScanDone = false;
        INSTALLED.values().forEach(WoodfishEditorManager::disposeQuietly);
        INSTALLED.clear();
        NeovideCaretManager.disposeAll();
        EditorBackdrop.clearCache();
        if (APPEARANCE.restore()) LafManager.getInstance().repaintUI();
    }

    private static void install(Editor editor, EffectSettings settings) {
        if (!(editor instanceof EditorEx ex) || INSTALLED.containsKey(editor) || !isEligible(ex)) return;
        NeovideCaretManager.editorCreated(ex, settings.neovideCursor());
        try { INSTALLED.put(editor, SyntaxEffects.install(ex, settings)); }
        catch (Throwable t) { LOG.warn("woodfish: 挂载编辑器失败", t); }
    }

    private static boolean isEligible(EditorEx editor) {
        if (editor.isDisposed() || editor.isOneLineMode()) return false;
        Project project = editor.getProject();
        if (project == null || project.isDisposed()) return false;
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
        conn.subscribe(LafManagerListener.TOPIC, manager -> REFRESH.scheduleAppearance());
        conn.subscribe(WoodfishSettingsListener.TOPIC, REFRESH::scheduleSettings);
        conn.subscribe(EditorColorsManager.TOPIC, (EditorColorsListener) scheme -> REFRESH.scheduleScheme());
    }

    private static void applyAppearanceFromSettings() {
        syncAppearance(WoodfishSettings.getInstance().effective());
    }

    private static void applySettingsSnapshot(EffectSettings settings) {
        syncAppearance(settings);
        forEachLiveEditor(effects -> effects.settingsChanged(settings));
        NeovideCaretManager.applySettings(settings.neovideCursor());
    }

    private static void applySchemeChange() {
        forEachLiveEditor(SyntaxEffects::schemeChanged);
        NeovideCaretManager.schemeChanged();
    }

    private static void forEachLiveEditor(Consumer<SyntaxEffects> action) {
        for (var entry : INSTALLED.entrySet()) {
            Editor editor = entry.getKey();
            Project project = editor.getProject();
            if (editor.isDisposed() || (project != null && project.isDisposed())) {
                if (INSTALLED.remove(editor, entry.getValue())) disposeQuietly(entry.getValue());
                continue;
            }
            action.accept(entry.getValue());
        }
    }

    private static void syncAppearance(EffectSettings settings) {
        var theme = LafManager.getInstance().getCurrentUIThemeLookAndFeel();
        if (APPEARANCE.apply(UIManager.getLookAndFeelDefaults(), settings,
                theme == null ? null : theme.getId())) {
            LafManager.getInstance().repaintUI();
        }
    }

    private static boolean invokeLaterOnEdt(Runnable task) {
        var app = ApplicationManager.getApplication();
        if (app == null || app.isDisposed()) return false;
        app.invokeLater(() -> {
            if (!app.isDisposed()) task.run();
        }, ModalityState.any());
        return true;
    }

    private static void disposeQuietly(SyntaxEffects effects) {
        try {
            effects.dispose();
        } catch (Throwable t) {
            LOG.warn("woodfish: 卸载编辑器效果失败", t);
        }
    }
}
