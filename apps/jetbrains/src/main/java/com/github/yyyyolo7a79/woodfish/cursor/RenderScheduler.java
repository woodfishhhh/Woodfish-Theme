package com.github.yyyyolo7a79.woodfish.cursor;

import com.intellij.openapi.application.Application;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.application.ModalityState;

import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 所有拖尾动画器共用的单线程高精度渲染调度器。
 *
 * <p>运动期间使用 {@code Thread.sleep} 获取 Windows 高精度定时器（~1.5ms），
 * 通过平台 {@link Application#invokeLater(Runnable, ModalityState)} 切回 EDT 绘制；
 * 当所有动画器均进入静止休眠态（{@link #DORMANT}）时，线程通过 {@code MONITOR.wait()} 彻底挂起，
 * 做到静止时零 CPU 唤醒、零 EDT 投递、零空转重绘。
 */
final class RenderScheduler {
    /** 标记动画器完全静止：调度线程不再轮询，等待事件主动 {@link #wakeUp()}。 */
    static final long DORMANT = Long.MAX_VALUE;

    private static final Object MONITOR = new Object();
    private static final Set<CaretAnimator> ANIMATORS = ConcurrentHashMap.newKeySet();
    private static final AtomicBoolean FRAME_PENDING = new AtomicBoolean(false);
    private static volatile Thread thread;
    private static boolean wakeupSignal;

    private RenderScheduler() {}

    static void register(CaretAnimator animator) {
        synchronized (MONITOR) {
            ANIMATORS.add(animator);
            if (thread == null || !thread.isAlive()) {
                Thread worker = new Thread(RenderScheduler::loop, "woodfish-neovide-cursor");
                worker.setDaemon(true);
                thread = worker;
                worker.start();
            }
            wakeupSignal = true;
            MONITOR.notifyAll();
        }
        interruptWorker();
    }

    static void unregister(CaretAnimator animator) {
        ANIMATORS.remove(animator);
        wakeUp();
    }

    static void shutdown() {
        synchronized (MONITOR) {
            ANIMATORS.clear();
            FRAME_PENDING.set(false);
            wakeupSignal = true;
            MONITOR.notifyAll();
        }
        interruptWorker();
    }

    static void wakeUp() {
        synchronized (MONITOR) {
            wakeupSignal = true;
            MONITOR.notifyAll();
        }
        interruptWorker();
    }

    private static void interruptWorker() {
        Thread worker = thread;
        if (worker != null) worker.interrupt();
    }

    private static void loop() {
        while (hasAnimatorsOrExit()) {
            long due = earliestDue();
            if (due == DORMANT) {
                parkUntilWakeup();
                continue;
            }
            if (!sleepUntil(due)) continue;
            if (!acquireFrameSlot()) continue;
            if (!dispatchFrame()) return;
        }
    }

    private static boolean dispatchFrame() {
        Application app = ApplicationManager.getApplication();
        if (app == null || app.isDisposed()) {
            FRAME_PENDING.set(false);
            clearThreadRef();
            return false;
        }
        app.invokeLater(() -> {
            if (app.isDisposed()) {
                FRAME_PENDING.set(false);
                return;
            }
            runDue();
        }, ModalityState.any());
        return true;
    }

    private static void clearThreadRef() {
        synchronized (MONITOR) {
            if (thread == Thread.currentThread()) thread = null;
        }
    }

    private static boolean hasAnimatorsOrExit() {
        synchronized (MONITOR) {
            if (!ANIMATORS.isEmpty()) return true;
            if (thread == Thread.currentThread()) thread = null;
            return false;
        }
    }

    private static long earliestDue() {
        long due = DORMANT;
        for (CaretAnimator a : ANIMATORS) {
            due = Math.min(due, a.nextDueNanos);
        }
        return due;
    }

    private static void parkUntilWakeup() {
        synchronized (MONITOR) {
            if (wakeupSignal) {
                wakeupSignal = false;
                return;
            }
            if (ANIMATORS.isEmpty() || earliestDue() != DORMANT) return;
            try {
                MONITOR.wait();
            } catch (InterruptedException ignored) {
            }
            wakeupSignal = false;
        }
    }

    private static boolean sleepUntil(long due) {
        long sleepMs = (due - System.nanoTime()) / 1_000_000L;
        if (sleepMs < 1) return true;
        try {
            Thread.sleep(sleepMs);
            return true;
        } catch (InterruptedException e) {
            return false;
        }
    }

    private static boolean acquireFrameSlot() {
        if (FRAME_PENDING.compareAndSet(false, true)) return true;
        try {
            Thread.sleep(1);
        } catch (InterruptedException ignored) {
        }
        return false;
    }

    private static void runDue() {
        FRAME_PENDING.set(false);
        long threshold = System.nanoTime() + 1_000_000L;
        for (CaretAnimator a : ANIMATORS) {
            long due = a.nextDueNanos;
            if (due != DORMANT && due <= threshold) a.runTick();
        }
    }
}
