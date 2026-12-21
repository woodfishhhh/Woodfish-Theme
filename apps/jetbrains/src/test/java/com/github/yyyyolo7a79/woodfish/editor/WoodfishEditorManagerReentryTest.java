package com.github.yyyyolo7a79.woodfish.editor;

import com.github.yyyyolo7a79.woodfish.settings.EffectSettings;
import com.github.yyyyolo7a79.woodfish.settings.WoodfishSettings;
import com.github.yyyyolo7a79.woodfish.settings.WoodfishState;
import org.junit.jupiter.api.Test;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;

/** 验证 WoodfishEditorManager 启动顺序、异步刷新合并与动态卸载守卫。 */
class WoodfishEditorManagerReentryTest {

    @Test
    void startupDefersAppearanceUntilAfterServiceInitializationCompletes() {
        Deque<Runnable> edtQueue = new ArrayDeque<>();
        AtomicBoolean serviceInitializing = new AtomicBoolean(false);
        AtomicBoolean serviceInitialized = new AtomicBoolean(false);
        AtomicInteger appearanceApplied = new AtomicInteger();
        List<EffectSettings> settingsApplied = new ArrayList<>();

        var persisted = new WoodfishState();
        persisted.options.put("squircleCorners.enabled", "false");
        persisted.options.put("glass.enabled", "true");

        var settingsHolder = new WoodfishSettings[1];
        var scheduler = new WoodfishEditorManager.RefreshScheduler(
                task -> {
                    edtQueue.add(task);
                    return true;
                },
                () -> {
                    assertFalse(serviceInitializing.get(), "外观同步绝不能在服务初始化栈内执行");
                    assertTrue(serviceInitialized.get(), "外观同步应在服务初始化完成后执行");
                    appearanceApplied.incrementAndGet();
                },
                settingsApplied::add,
                () -> {});

        Supplier<WoodfishSettings> getService = () -> {
            if (serviceInitializing.get()) {
                throw new IllegalStateException("重入调用 getInstance()：真实 IntelliJ 会在此处 EDT 死锁");
            }
            if (settingsHolder[0] == null) {
                serviceInitializing.set(true);
                try {
                    var svc = new WoodfishSettings();
                    svc.loadState(persisted);
                    svc.initializeComponent();
                    settingsHolder[0] = svc;
                    serviceInitialized.set(true);
                } finally {
                    serviceInitializing.set(false);
                }
            }
            return settingsHolder[0];
        };

        var startup = new WoodfishEditorManager.Startup();
        startup.start(scheduler::activate, scheduler::scheduleAppearance);
        assertEquals(0, appearanceApplied.get(), "editorCreated 首次启动不得在当前栈同步执行外观刷新");
        EffectSettings current = getService.get().effective();
        assertFalse(current.on("squircleCorners.enabled"));
        assertTrue(current.on("glass.enabled"));

        assertEquals(1, edtQueue.size());
        edtQueue.poll().run();
        assertEquals(1, appearanceApplied.get());
        assertTrue(settingsApplied.isEmpty());
    }

    @Test
    void refreshSchedulerCoalescesBurstUpdatesAndDeliversLatestSnapshot() {
        Deque<Runnable> edtQueue = new ArrayDeque<>();
        AtomicInteger appearanceRuns = new AtomicInteger();
        AtomicInteger schemeRuns = new AtomicInteger();
        List<EffectSettings> delivered = new ArrayList<>();

        var scheduler = new WoodfishEditorManager.RefreshScheduler(
                task -> {
                    edtQueue.add(task);
                    return true;
                },
                appearanceRuns::incrementAndGet,
                delivered::add,
                schemeRuns::incrementAndGet);
        scheduler.activate();

        scheduler.scheduleAppearance();
        scheduler.scheduleAppearance();
        scheduler.scheduleScheme();
        scheduler.scheduleScheme();

        var s1 = new WoodfishState();
        s1.hueShift = 12;
        var s2 = new WoodfishState();
        s2.hueShift = 44;
        scheduler.scheduleSettings(EffectSettings.from(s1, 1));
        scheduler.scheduleSettings(EffectSettings.from(s2, 2));

        assertEquals(3, edtQueue.size(), "外观、配色与设置刷新各应只排队一次");
        while (!edtQueue.isEmpty()) edtQueue.poll().run();

        assertEquals(1, appearanceRuns.get());
        assertEquals(1, schemeRuns.get());
        assertEquals(1, delivered.size());
        assertEquals(44, delivered.getFirst().hueShift());
    }

    @Test
    void deactivateDropsAlreadyQueuedTasksAndRejectsNewSchedulesEvenAfterReactivate() {
        Deque<Runnable> edtQueue = new ArrayDeque<>();
        AtomicInteger appearanceRuns = new AtomicInteger();
        AtomicInteger schemeRuns = new AtomicInteger();
        List<EffectSettings> delivered = new ArrayList<>();

        var scheduler = new WoodfishEditorManager.RefreshScheduler(
                task -> {
                    edtQueue.add(task);
                    return true;
                },
                appearanceRuns::incrementAndGet,
                delivered::add,
                schemeRuns::incrementAndGet);
        scheduler.activate();

        var s = new WoodfishState();
        s.hueShift = 18;
        scheduler.scheduleAppearance();
        scheduler.scheduleSettings(EffectSettings.from(s, 1));
        scheduler.scheduleScheme();
        assertEquals(3, edtQueue.size());

        // 插件动态卸载：此前排队的任务即使在 EDT 上执行也必须被忽略
        scheduler.deactivate();
        scheduler.scheduleAppearance();
        scheduler.scheduleSettings(EffectSettings.from(s, 2));
        scheduler.scheduleScheme();
        assertEquals(3, edtQueue.size(), "失活期间不得继续入队");

        // 即使之后重新激活，旧代际遗留任务也必须被代际号拦截
        scheduler.activate();
        while (!edtQueue.isEmpty()) edtQueue.poll().run();

        assertEquals(0, appearanceRuns.get());
        assertEquals(0, schemeRuns.get());
        assertTrue(delivered.isEmpty());

        // 重新激活后新排队的任务应正常工作
        scheduler.scheduleAppearance();
        assertEquals(1, edtQueue.size());
        edtQueue.poll().run();
        assertEquals(1, appearanceRuns.get());
    }
}
