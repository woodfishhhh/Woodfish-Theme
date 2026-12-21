package com.github.yyyyolo7a79.woodfish.cursor;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;

/**
 * 残影轨迹模型：记录光标每帧真实位置并在大跨度间补插值点，低帧率下轨迹不失真。
 */
public final class AfterimageTrail {
    private static final int MAX_GHOSTS = 48;
    private static final double MAX_GAP_PX = 5.0;
    private static final int MAX_GAP_STEPS = 28;

    public record Ghost(double centerX, double centerY, double width, double height, long timeNanos) {}

    private final Deque<Ghost> history = new ArrayDeque<>();
    private final List<Ghost> visibleBuffer = new ArrayList<>(MAX_GHOSTS);
    private double lifetime = 0.22;

    public void record(double centerX, double centerY, double width, double height, long nowNanos) {
        Ghost last = history.peekFirst();
        if (last != null) {
            if (last.centerX == centerX && last.centerY == centerY
                    && last.width == width && last.height == height) {
                return;
            }
            interpolateGap(last, centerX, centerY, width, height, nowNanos);
        }
        history.addFirst(new Ghost(centerX, centerY, width, height, nowNanos));
        prune(nowNanos);
    }

    private void interpolateGap(Ghost last, double cx, double cy, double w, double h, long nowNanos) {
        double dx = cx - last.centerX;
        double dy = cy - last.centerY;
        double dist = Math.hypot(dx, dy);
        if (dist <= MAX_GAP_PX) return;
        int steps = (int) Math.min(MAX_GAP_STEPS, Math.ceil(dist / MAX_GAP_PX));
        for (int i = 1; i < steps; i++) {
            double t = (double) i / steps;
            long interpTime = (long) (last.timeNanos + (nowNanos - last.timeNanos) * t);
            history.addFirst(new Ghost(last.centerX + dx * t, last.centerY + dy * t, w, h, interpTime));
        }
    }

    private void prune(long nowNanos) {
        long cutoff = nowNanos - (long) (lifetime * 1_000_000_000L);
        while (!history.isEmpty() && history.peekLast().timeNanos < cutoff) {
            history.removeLast();
        }
        while (history.size() > MAX_GHOSTS) {
            history.removeLast();
        }
    }

    public List<Ghost> collectVisible(long nowNanos) {
        visibleBuffer.clear();
        long lifetimeNanos = (long) (lifetime * 1_000_000_000L);
        for (Ghost ghost : history) {
            if (nowNanos - ghost.timeNanos > lifetimeNanos) break;
            visibleBuffer.add(ghost);
        }
        return visibleBuffer;
    }

    public float alphaOf(Ghost ghost, long nowNanos) {
        double age = (nowNanos - ghost.timeNanos) / (lifetime * 1_000_000_000.0);
        double t = Math.clamp(age, 0.0, 1.0);
        return (float) Math.pow(1.0 - t, 0.7);
    }

    public void clear() { history.clear(); }
    public boolean isEmpty() { return history.isEmpty(); }
    public double getLifetime() { return lifetime; }
    public void setLifetime(double lifetime) { this.lifetime = Math.max(0.02, lifetime); }
}
