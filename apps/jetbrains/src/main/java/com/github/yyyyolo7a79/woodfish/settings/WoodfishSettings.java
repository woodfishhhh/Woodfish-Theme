package com.github.yyyyolo7a79.woodfish.settings;

import com.intellij.openapi.Disposable;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.application.ModalityState;
import com.intellij.openapi.components.*;
import org.jetbrains.annotations.NotNull;

import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;
import java.util.function.Predicate;

/** Application-level persistent settings service (woodfish-theme.xml). */
@Service(Service.Level.APP)
@State(name = "WoodfishThemeSettings", storages = @Storage("woodfish-theme.xml"))
public final class WoodfishSettings implements PersistentStateComponent<WoodfishState>, Disposable {
    private volatile WoodfishState state = new WoodfishState().migrateLegacySettings();
    private volatile EffectSettings effective = EffectSettings.from(state, 0);
    private long version;
    private boolean initialized;
    private volatile boolean disposed;
    private final AtomicBoolean reloadBroadcastPending = new AtomicBoolean();
    private final Consumer<EffectSettings> publisher;
    private final Predicate<Runnable> deferredRunner;

    public WoodfishSettings() {
        this(WoodfishSettings::publishToBus, WoodfishSettings::invokeLaterOnEdt);
    }

    /** 供单元测试注入事件发布与延迟调度器，验证初始化防重入与卸载守卫。 */
    WoodfishSettings(Consumer<EffectSettings> publisher, Predicate<Runnable> deferredRunner) {
        this.publisher = publisher;
        this.deferredRunner = deferredRunner;
    }

    public static @NotNull WoodfishSettings getInstance() {
        return ApplicationManager.getApplication().getService(WoodfishSettings.class);
    }

    @Override public @NotNull WoodfishState getState() { return state; }
    public @NotNull WoodfishState snapshotState() { return state.copy(); }
    public @NotNull EffectSettings effective() { return effective; }

    @Override
    public void noStateLoaded() {
        synchronized (this) {
            state = state.copy().migrateLegacySettings().normalize();
            advance();
        }
    }

    @Override
    public void initializeComponent() {
        synchronized (this) {
            initialized = true;
        }
    }

    @Override
    public void loadState(@NotNull WoodfishState loaded) {
        boolean runtimeReload;
        synchronized (this) {
            state = loaded.copy().migrateLegacySettings().normalize();
            advance();
            runtimeReload = initialized;
        }
        // 首次初始化位于 ComponentStoreImpl.initComponent 内部，禁止同步广播触发 getInstance() 重入死锁；
        // 运行时配置重载（如 Settings Sync / 外部修改 XML）合并延迟到下一轮 EDT 再广播。
        if (runtimeReload) {
            scheduleDeferredBroadcast();
        }
    }

    public boolean update(@NotNull Consumer<WoodfishState> mutator) {
        EffectSettings snapshot;
        synchronized (this) {
            initialized = true;
            WoodfishState next = state.copy().migrateLegacySettings();
            mutator.accept(next);
            next.normalize();
            if (next.equals(state)) return false;
            state = next;
            snapshot = advance();
        }
        if (!disposed) publisher.accept(snapshot);
        return true;
    }

    public boolean replace(@NotNull WoodfishState newState) {
        WoodfishState c = newState.copy();
        return update(s -> copyInto(c, s));
    }

    @Override
    public void dispose() {
        disposed = true;
        reloadBroadcastPending.set(false);
    }

    private static void copyInto(WoodfishState src, WoodfishState dst) {
        dst.overlayEnabled = src.overlayEnabled;
        dst.hueShift = src.hueShift;
        dst.lightnessDelta = src.lightnessDelta;
        dst.neutralChroma = src.neutralChroma;
        dst.angle = src.angle;
        dst.syntaxGradientEnabled = src.syntaxGradientEnabled;
        dst.cjkGradientEnabled = src.cjkGradientEnabled;
        dst.glowEnabled = src.glowEnabled;
        dst.glowIntensity = src.glowIntensity;
        dst.welcomeShown = src.welcomeShown;
        dst.customPresets = src.customPresets;
        dst.options = src.options;
        dst.neovideCursor = src.neovideCursor == null ? new NeovideCursorState() : src.neovideCursor.copy();
    }

    private EffectSettings advance() { return effective = EffectSettings.from(state, ++version); }

    private void scheduleDeferredBroadcast() {
        if (disposed || !reloadBroadcastPending.compareAndSet(false, true)) return;
        boolean scheduled = deferredRunner.test(() -> {
            reloadBroadcastPending.set(false);
            if (!disposed) publisher.accept(effective);
        });
        if (!scheduled) {
            reloadBroadcastPending.set(false);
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

    private static void publishToBus(EffectSettings snapshot) {
        var app = ApplicationManager.getApplication();
        if (app != null && !app.isDisposed()) {
            app.getMessageBus().syncPublisher(WoodfishSettingsListener.TOPIC).settingsChanged(snapshot);
        }
    }
}
