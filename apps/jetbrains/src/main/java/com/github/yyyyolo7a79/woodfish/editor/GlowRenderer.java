package com.github.yyyyolo7a79.woodfish.editor;

import com.github.yyyyolo7a79.woodfish.settings.EffectSettings;
import com.intellij.openapi.application.*;
import com.intellij.openapi.editor.Editor;
import com.intellij.openapi.editor.markup.*;
import com.intellij.ui.ColorUtil;
import org.jetbrains.annotations.NotNull;

import javax.swing.JComponent;
import java.awt.*;
import java.awt.geom.AffineTransform;
import java.util.*;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.atomic.AtomicBoolean;

/** Glow layer drawn after background and before text using cached off-EDT rasterized images. */
final class GlowRenderer implements CustomHighlighterRenderer, GlowService.Client {
    private static final int MAX_TRACKED_LINES = 4096;

    private static final class Drawn {
        int startOffset;
        GlowSpec spec;
        GlowImage shown;
        boolean pending;
        final Rectangle shownBounds = new Rectangle(), specBounds = new Rectangle();
    }

    private static final class GlowPass {
        final AffineTransform tx;
        final Rectangle clip;
        final int pad, originX;
        final GlowService service = GlowService.getInstance();
        final List<GlowSpec> requests = new ArrayList<>();
        final List<Rectangle> repaints = new ArrayList<>();
        GlowPass(AffineTransform tx, Rectangle clip, int pad) {
            this.tx = tx;
            this.clip = clip;
            this.pad = pad;
            originX = (int) Math.round(tx.getTranslateX());
        }
    }

    private final SyntaxEffects effects;
    private final Map<Integer, Drawn> drawn = new HashMap<>();
    private final ConcurrentLinkedQueue<GlowSpec> ready = new ConcurrentLinkedQueue<>();
    private final AtomicBoolean drainScheduled = new AtomicBoolean();
    private volatile Set<GlowSpec> wanted = Set.of();
    private volatile boolean disposed;

    GlowRenderer(SyntaxEffects effects) { this.effects = effects; }

    @Override public CustomHighlighterOrder getOrder() { return CustomHighlighterOrder.AFTER_BACKGROUND; }

    @Override public void paint(@NotNull Editor editor, @NotNull RangeHighlighter highlighter, @NotNull Graphics g) {
        EffectSettings settings = effects.settings();
        if (!settings.glowActive() || effects.isDisabled() || !(g instanceof Graphics2D g2)) return;
        try {
            paintGlow(g2, settings);
            effects.renderSucceeded();
        } catch (Throwable t) {
            effects.renderFailed(t, "发光");
        } finally {
            if (!settings.gradientActive()) effects.scanner().endSession();
        }
    }

    void reset() {
        drawn.clear();
        wanted = Set.of();
        ready.clear();
    }

    void dispose() {
        disposed = true;
        reset();
    }

    @Override public boolean wants(GlowSpec spec) { return !disposed && wanted.contains(spec); }

    @Override public void glowReady(GlowSpec spec) {
        if (disposed) return;
        ready.add(spec);
        if (drainScheduled.compareAndSet(false, true)) {
            ApplicationManager.getApplication().invokeLater(this::drainReady, ModalityState.any(), o -> disposed);
        }
    }

    private void paintGlow(Graphics2D g, EffectSettings settings) {
        AffineTransform tx = g.getTransform();
        if (tx.getShearX() != 0 || tx.getShearY() != 0 || !(tx.getScaleX() > 0) || !(tx.getScaleY() > 0)) return;
        Rectangle clip = effects.clipOf(g);
        if (clip == null) return;
        boolean light = !ColorUtil.isDark(effects.editor().getColorsScheme().getDefaultBackground());
        boolean fractional = g.getRenderingHint(RenderingHints.KEY_FRACTIONALMETRICS) == RenderingHints.VALUE_FRACTIONALMETRICS_ON;
        var params = new GlowParams(tx.getScaleX(), tx.getScaleY(), settings.glowIntensity(), light, fractional,
                g.getFontRenderContext().getAntiAliasingHint(), settings.value("overlay.style").equals("classic"));
        int pad = params.padUser();
        var frame = effects.scanner().scan(g, clip, pad, settings.gradientActive() && effects.skipSelectedText());
        var pass = new GlowPass(tx, clip, pad);
        Graphics2D device = (Graphics2D) g.create();
        try {
            device.setTransform(new AffineTransform());
            for (int line = 0; line < frame.lineCount; line++) {
                GlowSpec spec = GlowSpec.create(frame, line, params, effects.deriver(), settings.cjkGradientEnabled());
                paintLine(device, pass, frame.lineTop[line], frame.lineStart[line], spec);
            }
        } finally { device.dispose(); }
        prune(pad);
        publishWanted();
        for (GlowSpec req : pass.requests) pass.service.request(req, this);
        for (Rectangle r : pass.repaints) effects.editor().getContentComponent().repaint(r);
    }

    private void paintLine(Graphics2D device, GlowPass pass, int top, int start, GlowSpec spec) {
        Drawn prev = drawn.get(top);
        if (spec != null && prev != null && spec.equals(prev.spec)) spec = prev.spec;
        GlowImage fresh = spec == null ? null : pass.service.lookup(spec);
        boolean pending = spec != null && fresh == null;
        GlowImage show = pending && prev != null && start == prev.startOffset ? prev.shown : fresh;
        if (show != null && show.isEmpty()) show = null;
        if (show != null) {
            int deviceTop = (int) Math.round(pass.tx.getScaleY() * top + pass.tx.getTranslateY());
            device.drawImage(show.image(), pass.originX + show.offsetX(), deviceTop + show.offsetY(), null);
        }
        Drawn state = prev;
        if (state == null) {
            drawn.put(top, state = new Drawn());
        } else if (state.shown != show) {
            Rectangle changed = union(state.shownBounds, bounds(show, top, pass.tx, new Rectangle()));
            if (!changed.isEmpty() && !pass.clip.contains(changed)) pass.repaints.add(changed);
        }
        state.startOffset = start;
        state.spec = spec;
        state.shown = show;
        state.pending = pending;
        bounds(show, top, pass.tx, state.shownBounds);
        specBounds(spec, top, pass.pad, state.specBounds);
        if (pending) pass.requests.add(spec);
    }

    private void drainReady() {
        drainScheduled.set(false);
        if (disposed || effects.isDisabled()) {
            ready.clear();
            return;
        }
        Set<GlowSpec> done = new HashSet<>();
        for (GlowSpec spec; (spec = ready.poll()) != null; ) done.add(spec);
        JComponent comp = effects.editor().getContentComponent();
        for (Drawn s : drawn.values()) {
            if (s.pending && s.spec != null && done.contains(s.spec)) comp.repaint(union(s.shownBounds, s.specBounds));
        }
    }

    private void prune(int pad) {
        if (drawn.size() > MAX_TRACKED_LINES) {
            drawn.clear();
            return;
        }
        Rectangle visible = effects.editor().getScrollingModel().getVisibleArea();
        int from = visible.y - 2 * pad - Math.max(1, effects.editor().getLineHeight());
        int to = visible.y + visible.height + 2 * pad;
        drawn.keySet().removeIf(top -> top < from || top > to);
    }

    private void publishWanted() {
        Set<GlowSpec> pending = null;
        for (Drawn s : drawn.values()) {
            if (s.pending && s.spec != null) {
                if (pending == null) pending = new HashSet<>();
                pending.add(s.spec);
            }
        }
        wanted = pending == null ? Set.of() : pending;
    }

    private static Rectangle bounds(GlowImage image, int top, AffineTransform tx, Rectangle out) {
        if (image == null || image.isEmpty()) {
            out.setBounds(0, 0, 0, 0);
            return out;
        }
        double sx = tx.getScaleX(), sy = tx.getScaleY();
        int x0 = (int) Math.floor(image.offsetX() / sx), y0 = top + (int) Math.floor(image.offsetY() / sy);
        int x1 = (int) Math.ceil((image.offsetX() + image.image().getWidth()) / sx);
        int y1 = top + (int) Math.ceil((image.offsetY() + image.image().getHeight()) / sy);
        out.setBounds(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2);
        return out;
    }

    private static void specBounds(GlowSpec spec, int top, int pad, Rectangle out) {
        if (spec == null) {
            out.setBounds(0, 0, 0, 0);
            return;
        }
        int m = pad + 2, x0 = (int) Math.floor(spec.minX) - m, x1 = (int) Math.ceil(spec.maxX) + m;
        out.setBounds(x0, top - m, x1 - x0, spec.lineHeight + 2 * m);
    }

    private static Rectangle union(Rectangle a, Rectangle b) {
        return a.isEmpty() ? new Rectangle(b) : b.isEmpty() ? new Rectangle(a) : a.union(b);
    }
}
