package com.github.yyyyolo7a79.woodfish.settings;

import org.junit.jupiter.api.Test;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;

/** 针对冷启动 EDT 服务初始化重入死锁（#55）、运行时重载合并及插件卸载守卫的回归测试。 */
class WoodfishSettingsReentryTest {

    @Test
    void initialLoadStateDoesNotSynchronouslyBroadcastOrReenterServiceInit() {
        AtomicBoolean initializingService = new AtomicBoolean(false);
        List<EffectSettings> delivered = new ArrayList<>();
        Deque<Runnable> deferredQueue = new ArrayDeque<>();

        var settings = new WoodfishSettings(
                snapshot -> {
                    if (initializingService.get()) {
                        fail("首次 loadState() 期间发生同步广播，会触发 getInstance() EDT 自等待死锁");
                    }
                    delivered.add(snapshot);
                },
                task -> {
                    deferredQueue.add(task);
                    return true;
                });

        var persisted = new WoodfishState();
        persisted.hueShift = 18;
        persisted.glowIntensity = 1.4;
        persisted.options.put("background.enabled", "true");

        initializingService.set(true);
        try {
            settings.loadState(persisted);
            settings.initializeComponent();
        } finally {
            initializingService.set(false);
        }

        assertTrue(delivered.isEmpty(), "首次初始化期间不应触发任何同步广播");
        assertTrue(deferredQueue.isEmpty(), "首次初始化由调用方在 getService() 返回后直接读取最新快照");
        EffectSettings loaded = settings.effective();
        assertEquals(18, loaded.hueShift());
        assertEquals(1.4, loaded.glowIntensity());
        assertTrue(loaded.on("background.enabled"));
    }

    @Test
    void emptyConfigNoStateLoadedThenRuntimeReloadPublishesDeferredUpdate() {
        List<EffectSettings> delivered = new ArrayList<>();
        Deque<Runnable> deferredQueue = new ArrayDeque<>();
        var settings = new WoodfishSettings(delivered::add, task -> {
            deferredQueue.add(task);
            return true;
        });

        settings.noStateLoaded();
        settings.initializeComponent();
        assertTrue(delivered.isEmpty());
        assertTrue(deferredQueue.isEmpty());

        var synced = new WoodfishState();
        synced.glowEnabled = false;
        settings.loadState(synced);

        assertTrue(delivered.isEmpty(), "运行时重载不应在 loadState 栈内同步广播");
        assertEquals(1, deferredQueue.size(), "运行时重载应投递异步刷新");
        deferredQueue.poll().run();

        assertEquals(1, delivered.size());
        assertFalse(delivered.getFirst().glow());
    }

    @Test
    void runtimeReloadCoalescesMultipleLoadStatesIntoLatestSnapshot() {
        List<EffectSettings> delivered = new ArrayList<>();
        Deque<Runnable> deferredQueue = new ArrayDeque<>();
        var settings = new WoodfishSettings(delivered::add, task -> {
            deferredQueue.add(task);
            return true;
        });
        settings.initializeComponent();

        var first = new WoodfishState();
        first.hueShift = 10;
        var second = new WoodfishState();
        second.hueShift = 48;
        settings.loadState(first);
        settings.loadState(second);

        assertEquals(1, deferredQueue.size(), "多次连续重载应合并为一次延迟广播");
        deferredQueue.poll().run();

        assertEquals(1, delivered.size());
        assertEquals(48, delivered.getFirst().hueShift());
    }

    @Test
    void disposedSettingsDropsQueuedReloadBroadcastAndSkipsFuturePublishes() {
        List<EffectSettings> delivered = new ArrayList<>();
        Deque<Runnable> deferredQueue = new ArrayDeque<>();
        var settings = new WoodfishSettings(delivered::add, task -> {
            deferredQueue.add(task);
            return true;
        });
        settings.initializeComponent();

        var reloaded = new WoodfishState();
        reloaded.hueShift = 22;
        settings.loadState(reloaded);
        assertEquals(1, deferredQueue.size());

        // 模拟插件动态卸载后，已排队的延迟广播才轮到 EDT 执行
        settings.dispose();
        deferredQueue.poll().run();
        assertTrue(delivered.isEmpty(), "插件卸载后不得再执行已排队的延迟广播");

        settings.loadState(reloaded);
        assertTrue(deferredQueue.isEmpty(), "插件卸载后不应继续调度新广播");
        assertTrue(settings.update(s -> s.hueShift = 30));
        assertTrue(delivered.isEmpty(), "插件卸载后不应继续发布更新事件");
    }

    @Test
    void userUpdateAndReplacePublishImmediatelyAndSkipNoOp() {
        List<EffectSettings> delivered = new ArrayList<>();
        var settings = new WoodfishSettings(delivered::add, task -> true);
        settings.initializeComponent();

        assertTrue(settings.update(s -> s.hueShift = 20));
        assertEquals(1, delivered.size());
        assertEquals(20, delivered.getFirst().hueShift());

        assertFalse(settings.update(s -> s.hueShift = 20), "无变化时不应重复广播");
        assertEquals(1, delivered.size());

        WoodfishState replaced = settings.snapshotState();
        replaced.glowEnabled = false;
        assertTrue(settings.replace(replaced));
        assertEquals(2, delivered.size());
        assertFalse(delivered.get(1).glow());
    }
}
