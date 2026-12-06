package com.github.yyyyolo7a79.woodfish.settings;

import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.components.*;
import org.jetbrains.annotations.NotNull;

import java.util.function.Consumer;

/** Application-level persistent settings service (woodfish-theme.xml). */
@Service(Service.Level.APP)
@State(name = "WoodfishThemeSettings", storages = @Storage("woodfish-theme.xml"))
public final class WoodfishSettings implements PersistentStateComponent<WoodfishState> {
    private volatile WoodfishState state = new WoodfishState().migrateLegacySettings();
    private volatile EffectSettings effective = EffectSettings.from(state, 0);
    private long version;

    public static @NotNull WoodfishSettings getInstance() {
        return ApplicationManager.getApplication().getService(WoodfishSettings.class);
    }

    @Override public @NotNull WoodfishState getState() { return state; }
    public @NotNull WoodfishState snapshotState() { return state.copy(); }
    public @NotNull EffectSettings effective() { return effective; }

    @Override public void loadState(@NotNull WoodfishState loaded) {
        EffectSettings snapshot;
        synchronized (this) {
            state = loaded.copy().migrateLegacySettings().normalize();
            snapshot = advance();
        }
        broadcast(snapshot);
    }

    public boolean update(@NotNull Consumer<WoodfishState> mutator) {
        EffectSettings snapshot;
        synchronized (this) {
            WoodfishState next = state.copy().migrateLegacySettings();
            mutator.accept(next);
            next.normalize();
            if (next.equals(state)) return false;
            state = next;
            snapshot = advance();
        }
        broadcast(snapshot);
        return true;
    }

    public boolean replace(@NotNull WoodfishState newState) {
        WoodfishState c = newState.copy();
        return update(s -> {
            s.overlayEnabled = c.overlayEnabled;
            s.hueShift = c.hueShift;
            s.lightnessDelta = c.lightnessDelta;
            s.neutralChroma = c.neutralChroma;
            s.angle = c.angle;
            s.syntaxGradientEnabled = c.syntaxGradientEnabled;
            s.cjkGradientEnabled = c.cjkGradientEnabled;
            s.glowEnabled = c.glowEnabled;
            s.glowIntensity = c.glowIntensity;
            s.welcomeShown = c.welcomeShown;
            s.customPresets = c.customPresets;
            s.options = c.options;
        });
    }

    private EffectSettings advance() { return effective = EffectSettings.from(state, ++version); }

    private static void broadcast(EffectSettings snapshot) {
        var app = ApplicationManager.getApplication();
        if (app != null && !app.isDisposed()) {
            app.getMessageBus().syncPublisher(WoodfishSettingsListener.TOPIC).settingsChanged(snapshot);
        }
    }
}
