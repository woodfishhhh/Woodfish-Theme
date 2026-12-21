package com.github.yyyyolo7a79.woodfish.cursor;

import com.github.yyyyolo7a79.woodfish.settings.NeovideTrailMode;
import com.intellij.openapi.Disposable;
import com.intellij.openapi.editor.Caret;
import com.intellij.openapi.editor.Editor;
import com.intellij.openapi.editor.VisualPosition;
import com.intellij.openapi.editor.event.*;
import com.intellij.openapi.editor.ex.util.EditorUtil;
import com.intellij.openapi.util.Disposer;
import org.jetbrains.annotations.NotNull;

import javax.swing.JComponent;
import java.awt.*;
import java.awt.event.ComponentAdapter;
import java.awt.event.ComponentEvent;
import java.awt.event.ComponentListener;
import java.awt.event.HierarchyEvent;
import java.awt.event.HierarchyListener;
import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

/**
 * 单个代码编辑器的 Neovide 光标拖尾动画控制器。
 *
 * <p>事件驱动 + 极短收敛窗口：光标移动、文档编辑、视口滚动或面板尺寸变化时唤醒高帧率调度；
 * 动画与淡出完成后立刻进入 {@link RenderScheduler#DORMANT} 休眠态，静止期间零重绘、零 EDT 唤醒。
 */
public final class CaretAnimator implements Disposable, CaretListener {
    private static final int ACTIVE_DELAY_MS = 8;
    private static final int MAX_ADAPTIVE_DELAY_MS = 40;
    private static final int DORMANT_DELAY = -1;
    private static final int SETTLE_TICKS = 3;
    private static final double MAX_DT = 1.0 / 30.0;
    private static final double GLOW_FADE_START = 0.5;
    private static final double GLOW_FADE_END = 2.5;
    private static final int MAX_TRAILS = 64;

    private final Editor editor;
    private final JComponent content;
    private final NeovideConfig config;
    private final Supplier<Color> themeAccent;
    private final CaretTrailPanel panel;
    private final Disposable listenerLifetime = Disposer.newDisposable("Woodfish neovide caret");
    private final DocumentListener documentListener;
    private final VisibleAreaListener visibleAreaListener;
    private final ComponentListener componentListener;
    private final HierarchyListener hierarchyListener;
    private final Map<Caret, SpringTrail> trails = new IdentityHashMap<>();
    private final List<SpringTrail> activeTrails = new ArrayList<>();
    private final double[] quadX = new double[4];
    private final double[] quadY = new double[4];
    private final AfterimageTrail afterimageTrail = new AfterimageTrail();
    private final List<float[]> ghostBuffer = new ArrayList<>(32);
    private final Rectangle lastDirtyRegion = new Rectangle();
    private final Rectangle currentBounds = new Rectangle();

    volatile long nextDueNanos = RenderScheduler.DORMANT;
    private int currentDelayMs = DORMANT_DELAY;
    private int settleTicks;
    private volatile boolean disposed;
    private int glowPadding;
    private long lastNanos;
    private long lastTickNanos;
    private double smoothedIntervalMs = ACTIVE_DELAY_MS;
    private long lastAnimatingNanos;
    private double centerX;
    private double centerY;
    private double cursorWidth;
    private double cursorHeight;
    private double charWidth;
    private boolean initialized;
    private boolean forceResync;

    public CaretAnimator(@NotNull Editor editor, @NotNull NeovideConfig config, @NotNull Supplier<Color> themeAccent) {
        this.editor = editor;
        this.config = config;
        this.themeAccent = themeAccent;
        this.content = editor.getContentComponent();
        this.panel = new CaretTrailPanel(config, themeAccent.get());
        this.afterimageTrail.setLifetime(config.afterimageLifetime);
        this.glowPadding = (int) Math.ceil(Math.max(3f, config.shadowBlurFactor * 32f)) + 4;
        this.documentListener = createDocumentListener();
        this.visibleAreaListener = e -> wakeUp();
        this.componentListener = createComponentListener();
        this.hierarchyListener = createHierarchyListener();
        panel.setBounds(0, 0, Math.max(content.getWidth(), 1), Math.max(content.getHeight(), 1));
        content.add(panel);
        attachListeners();
        refreshTarget();
        RenderScheduler.register(this);
        if (config.hideNativeCaret) wakeUp();
    }

    private DocumentListener createDocumentListener() {
        return new DocumentListener() {
            @Override public void documentChanged(@NotNull DocumentEvent event) { onLayoutDirty(); }
            @Override public void bulkUpdateFinished(@NotNull com.intellij.openapi.editor.Document doc) { onLayoutDirty(); }
        };
    }

    private ComponentListener createComponentListener() {
        return new ComponentAdapter() {
            @Override public void componentResized(ComponentEvent e) { onLayoutDirty(); }
        };
    }

    /** 切 tab 改变的是祖先容器的可见性，需用 SHOWING_CHANGED 而非仅作用于组件自身的 componentShown。 */
    private HierarchyListener createHierarchyListener() {
        return e -> {
            if ((e.getChangeFlags() & HierarchyEvent.SHOWING_CHANGED) == 0) return;
            if (content.isShowing()) {
                onLayoutDirty();
            } else {
                panel.clearCorners();
                settleTicks = 0;
                currentDelayMs = DORMANT_DELAY;
                nextDueNanos = RenderScheduler.DORMANT;
            }
        };
    }

    private void attachListeners() {
        editor.getCaretModel().addCaretListener(this, listenerLifetime);
        editor.getDocument().addDocumentListener(documentListener, listenerLifetime);
        editor.getScrollingModel().addVisibleAreaListener(visibleAreaListener, listenerLifetime);
        content.addComponentListener(componentListener);
        content.addHierarchyListener(hierarchyListener);
    }

    private void onLayoutDirty() {
        forceResync = true;
        wakeUp();
    }

    void runTick() {
        if (disposed) return;
        if (editor.isDisposed()) {
            dispose();
            return;
        }
        try {
            tick();
        } finally {
            nextDueNanos = currentDelayMs < 0
                    ? RenderScheduler.DORMANT
                    : System.nanoTime() + currentDelayMs * 1_000_000L;
        }
    }

    private void wakeUp() {
        if (disposed) return;
        long now = System.nanoTime();
        if (currentDelayMs < 0) {
            lastNanos = now;
            smoothedIntervalMs = ACTIVE_DELAY_MS;
            lastTickNanos = 0L;
        }
        settleTicks = SETTLE_TICKS;
        currentDelayMs = ACTIVE_DELAY_MS;
        nextDueNanos = now;
        RenderScheduler.wakeUp();
    }

    @Override public void caretPositionChanged(@NotNull CaretEvent event) { wakeUp(); }
    @Override public void caretAdded(@NotNull CaretEvent event) { wakeUp(); }
    @Override public void caretRemoved(@NotNull CaretEvent event) { wakeUp(); }

    private void tick() {
        long now = System.nanoTime();
        double dt = Math.min((now - lastNanos) / 1_000_000_000.0, MAX_DT);
        lastNanos = now;
        updateSmoothedInterval(now);

        boolean moved = refreshTarget();
        if (!initialized || !content.isShowing()) {
            if (!content.isShowing()) panel.clearCorners();
            settleTicks = 0;
            currentDelayMs = DORMANT_DELAY;
            return;
        }
        syncPanelBounds();
        if (settleTicks > 0) settleTicks--;
        boolean animating = stepMode(now, dt, moved);
        currentDelayMs = (moved || animating || settleTicks > 0) ? computeAdaptiveDelay() : DORMANT_DELAY;
    }

    private void updateSmoothedInterval(long now) {
        if (lastTickNanos != 0L) {
            double actualMs = (now - lastTickNanos) / 1_000_000.0;
            double weight = actualMs < smoothedIntervalMs ? 0.4 : 0.1;
            smoothedIntervalMs += (actualMs - smoothedIntervalMs) * weight;
        }
        lastTickNanos = now;
    }

    private void syncPanelBounds() {
        if (panel.getWidth() == content.getWidth() && panel.getHeight() == content.getHeight()) return;
        panel.setBounds(0, 0, Math.max(content.getWidth(), 1), Math.max(content.getHeight(), 1));
        lastDirtyRegion.setBounds(0, 0, 0, 0);
        forceResync = true;
    }

    private boolean stepMode(long now, double dt, boolean moved) {
        if (config.trailMode == NeovideTrailMode.AFTERIMAGE) return tickAfterimage(now, moved);
        return tickSpring(now, dt, moved);
    }

    private int computeAdaptiveDelay() {
        int adaptive = (int) Math.round(smoothedIntervalMs * 0.85);
        return Math.clamp(adaptive, ACTIVE_DELAY_MS, MAX_ADAPTIVE_DELAY_MS);
    }

    private boolean refreshTarget() {
        try {
            List<Caret> carets = editor.getCaretModel().getAllCarets();
            Caret primary = editor.getCaretModel().getPrimaryCaret();
            double height = editor.getLineHeight();
            double width = config.cursorWidth;
            long stamp = editor.getDocument().getModificationStamp();
            boolean resync = forceResync;
            forceResync = false;
            boolean changed = syncAllCarets(carets, primary, width, height, stamp, resync);
            updateMetrics(width, height);
            initialized = !activeTrails.isEmpty();
            return changed;
        } catch (Throwable t) {
            return false;
        }
    }

    private boolean syncAllCarets(List<Caret> carets, Caret primary, double width, double height,
                                  long stamp, boolean resync) {
        int count = Math.min(carets.size(), MAX_TRAILS);
        boolean changed = count != activeTrails.size();
        activeTrails.clear();
        SpringTrail previous = null;
        for (int i = 0; i < count; i++) {
            Caret caret = carets.get(i);
            SpringTrail trail = obtainTrail(caret, previous);
            if (trails.putIfAbsent(caret, trail) == null) changed = true;
            activeTrails.add(trail);
            previous = trail;
            if (syncTrailPosition(caret, trail, width, height, stamp, resync)) changed = true;
            if (caret == primary) {
                centerX = trail.centerX;
                centerY = trail.centerY;
            }
        }
        if (trails.size() > activeTrails.size()) {
            trails.values().removeIf(t -> !activeTrails.contains(t));
            changed = true;
        }
        return changed;
    }

    private SpringTrail obtainTrail(Caret caret, SpringTrail previous) {
        SpringTrail existing = trails.get(caret);
        if (existing != null) return existing;
        SpringTrail created = new SpringTrail(config);
        SpringTrail source = previous != null ? previous : firstInitializedTrail();
        if (source != null) created.startFrom(source);
        return created;
    }

    private boolean syncTrailPosition(Caret caret, SpringTrail trail, double width, double height,
                                      long stamp, boolean resync) {
        VisualPosition vp = caret.getVisualPosition();
        if (!resync && trail.isInitialized() && trail.isAt(vp.line, vp.column, stamp)) return false;
        Point p = editor.visualPositionToXY(vp);
        trail.markAt(vp.line, vp.column, stamp);
        return trail.setTarget(p.x + width / 2.0, p.y + height / 2.0, width, height);
    }

    private void updateMetrics(double width, double height) {
        if (height == cursorHeight && width == cursorWidth) return;
        cursorWidth = width;
        cursorHeight = height;
        charWidth = EditorUtil.getPlainSpaceWidth(editor);
        panel.updateGlowRadius(width, height);
        glowPadding = (int) Math.ceil(panel.getGlowWidth()) + 4;
    }

    private SpringTrail firstInitializedTrail() {
        for (SpringTrail t : trails.values()) {
            if (t.isInitialized()) return t;
        }
        return null;
    }

    private boolean tickSpring(long now, double dt, boolean moved) {
        boolean anyAnimating = false;
        for (SpringTrail trail : activeTrails) {
            if (trail.update(dt, charWidth)) anyAnimating = true;
        }
        if (config.hideNativeCaret) {
            // 常驻光标模式：静止且面板已有光标时跳过重绘，杜绝空转重绘。
            if (!moved && !anyAnimating && panel.hasContent()) return false;
            panel.setOverlayAlpha(1f);
            paintSpringFrame();
            return anyAnimating;
        }
        if (anyAnimating) lastAnimatingNanos = now;
        float alpha = overlayAlpha(now);
        if (alpha <= 0f) {
            clearOverlayIfNeeded();
            return false;
        }
        panel.setOverlayAlpha(alpha);
        paintSpringFrame();
        return true;
    }

    private void paintSpringFrame() {
        pushQuads(true);
        computeTrailBounds(currentBounds);
        submitRepaint();
    }

    private void clearOverlayIfNeeded() {
        if (!panel.hasContent()) return;
        panel.clearCorners();
        submitClear();
    }

    private float overlayAlpha(long now) {
        if (lastAnimatingNanos == 0L) return 0f;
        double sinceStop = (now - lastAnimatingNanos) / 1_000_000_000.0 - config.cursorDisappearDelay / 1000.0;
        if (sinceStop <= 0) return 1f;
        double fade = config.cursorFadeOutDuration;
        if (fade <= 0 || sinceStop >= fade) return 0f;
        return (float) (1.0 - sinceStop / fade);
    }

    private void pushQuads(boolean withGlow) {
        panel.beginQuads();
        for (SpringTrail trail : activeTrails) {
            for (int j = 0; j < 4; j++) {
                quadX[j] = trail.corners[j].getCurrentX();
                quadY[j] = trail.corners[j].getCurrentY();
            }
            float glow = withGlow
                    ? (float) ((trail.maxOffset() - GLOW_FADE_START) / (GLOW_FADE_END - GLOW_FADE_START)) : 0f;
            panel.addQuad(quadX, quadY, glow);
        }
    }

    private boolean tickAfterimage(long now, boolean moved) {
        afterimageTrail.record(centerX, centerY, cursorWidth, cursorHeight, now);
        boolean hasTail = collectGhostShapes(afterimageTrail.collectVisible(now), now);
        if (config.hideNativeCaret) {
            ghostBuffer.add(new float[]{
                    (float) (centerX - cursorWidth / 2.0), (float) (centerY - cursorHeight / 2.0),
                    (float) cursorWidth, (float) cursorHeight, 1.0f});
        }
        if (ghostBuffer.isEmpty()) {
            clearOverlayIfNeeded();
            return false;
        }
        panel.setOverlayAlpha(1f);
        if (moved || hasTail || !panel.hasContent()) {
            panel.updateGhosts(ghostBuffer);
            computeGhostBounds(currentBounds);
            submitRepaint();
        }
        return hasTail;
    }

    private boolean collectGhostShapes(List<AfterimageTrail.Ghost> visible, long now) {
        ghostBuffer.clear();
        for (AfterimageTrail.Ghost ghost : visible) {
            if (ghost.centerX() == centerX && ghost.centerY() == centerY) continue;
            float alpha = afterimageTrail.alphaOf(ghost, now);
            if (alpha <= 0.02f) continue;
            ghostBuffer.add(new float[]{
                    (float) (ghost.centerX() - ghost.width() / 2.0),
                    (float) (ghost.centerY() - ghost.height() / 2.0),
                    (float) ghost.width(), (float) ghost.height(), alpha});
        }
        return !ghostBuffer.isEmpty();
    }

    private void computeTrailBounds(Rectangle out) {
        if (activeTrails.isEmpty()) {
            out.setBounds(0, 0, 0, 0);
            return;
        }
        double minX = Double.MAX_VALUE, minY = Double.MAX_VALUE;
        double maxX = -Double.MAX_VALUE, maxY = -Double.MAX_VALUE;
        for (SpringTrail trail : activeTrails) {
            for (TrailCorner corner : trail.corners) {
                minX = Math.min(minX, corner.getCurrentX());
                maxX = Math.max(maxX, corner.getCurrentX());
                minY = Math.min(minY, corner.getCurrentY());
                maxY = Math.max(maxY, corner.getCurrentY());
            }
        }
        writePaddedBounds(out, minX, minY, maxX, maxY);
    }

    private void computeGhostBounds(Rectangle out) {
        double minX = Double.MAX_VALUE, minY = Double.MAX_VALUE;
        double maxX = -Double.MAX_VALUE, maxY = -Double.MAX_VALUE;
        for (float[] shape : ghostBuffer) {
            minX = Math.min(minX, shape[0]);
            minY = Math.min(minY, shape[1]);
            maxX = Math.max(maxX, shape[0] + shape[2]);
            maxY = Math.max(maxY, shape[1] + shape[3]);
        }
        writePaddedBounds(out, minX, minY, maxX, maxY);
    }

    private void writePaddedBounds(Rectangle out, double minX, double minY, double maxX, double maxY) {
        int pad = glowPadding;
        out.setBounds((int) Math.floor(minX) - pad, (int) Math.floor(minY) - pad,
                (int) Math.ceil(maxX - minX) + pad * 2, (int) Math.ceil(maxY - minY) + pad * 2);
    }

    private void submitRepaint() {
        repaintRegion(lastDirtyRegion);
        repaintRegion(currentBounds);
        lastDirtyRegion.setBounds(currentBounds);
    }

    private void submitClear() {
        repaintRegion(lastDirtyRegion);
        lastDirtyRegion.setBounds(0, 0, 0, 0);
    }

    private void repaintRegion(Rectangle region) {
        int x1 = Math.max(0, region.x);
        int y1 = Math.max(0, region.y);
        int x2 = Math.min(panel.getWidth(), region.x + region.width);
        int y2 = Math.min(panel.getHeight(), region.y + region.height);
        if (x2 > x1 && y2 > y1) panel.repaint(x1, y1, x2 - x1, y2 - y1);
    }

    public void onModeChanged() {
        afterimageTrail.clear();
        afterimageTrail.setLifetime(config.afterimageLifetime);
        for (SpringTrail trail : trails.values()) trail.snapToTarget();
        panel.clearCorners();
        panel.refreshStyles(themeAccent.get());
        forceResync = true;
        lastDirtyRegion.setBounds(0, 0, 0, 0);
        wakeUp();
    }

    public void onConfigChanged() {
        panel.refreshStyles(themeAccent.get());
        afterimageTrail.setLifetime(config.afterimageLifetime);
        cursorHeight = 0;
        forceResync = true;
        panel.clearCorners();
        submitClear();
        wakeUp();
    }

    @Override
    public void dispose() {
        disposed = true;
        nextDueNanos = RenderScheduler.DORMANT;
        RenderScheduler.unregister(this);
        detachListeners();
        try {
            content.remove(panel);
            content.repaint();
        } catch (Throwable ignored) {}
    }

    private void detachListeners() {
        try { Disposer.dispose(listenerLifetime); } catch (Throwable ignored) {}
        try { content.removeComponentListener(componentListener); } catch (Throwable ignored) {}
        try { content.removeHierarchyListener(hierarchyListener); } catch (Throwable ignored) {}
    }
}
