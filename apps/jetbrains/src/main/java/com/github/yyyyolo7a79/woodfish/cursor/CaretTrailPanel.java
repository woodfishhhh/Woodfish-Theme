package com.github.yyyyolo7a79.woodfish.cursor;

import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import javax.swing.JComponent;
import java.awt.*;
import java.awt.geom.Path2D;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * 挂在编辑器 {@code contentComponent} 上的透明拖尾绘制面板。
 *
 * <p>{@code contentComponent} 的 layout 为 null，不会被 LayoutManager 拉伸；
 * 本面板绝不绘制背景矩形且 {@link #contains} 恒返回 false，确保鼠标事件完全穿透。
 */
public final class CaretTrailPanel extends JComponent {
    private static final int QUAD_STRIDE = 9;

    private final NeovideConfig config;
    private final QuadGlowPainter glowPainter = new QuadGlowPainter();
    private double[] quads = new double[QUAD_STRIDE * 4];
    private int quadCount;
    private final double[] polyX = new double[4];
    private final double[] polyY = new double[4];
    private final Path2D.Double quadPath = new Path2D.Double();
    private final List<float[]> ghosts = new ArrayList<>(32);
    private boolean hasGhosts;
    private Color fillColor;
    private Color glowColor;
    private float glowWidth = 12f;
    private float overlayAlpha = 1f;

    public CaretTrailPanel(@NotNull NeovideConfig config, @Nullable Color themeAccent) {
        this.config = config;
        setOpaque(false);
        refreshStyles(themeAccent);
    }

    public void refreshStyles(@Nullable Color themeAccent) {
        if (config.followTheme && themeAccent != null) {
            fillColor = NeovideColors.withOpacity(themeAccent, config.tailOpacity);
            glowColor = NeovideColors.withOpacity(themeAccent, 1.0f);
            return;
        }
        fillColor = NeovideColors.parse(config.tailColor, config.tailOpacity);
        glowColor = NeovideColors.parse(config.shadowColor, 1.0f);
    }

    public void updateGlowRadius(double cursorWidth, double cursorHeight) {
        float next = (float) (config.shadowBlurFactor * Math.max(cursorWidth, cursorHeight));
        if (Math.abs(next - glowWidth) > 0.5f) glowWidth = next;
    }

    public float getGlowWidth() { return glowWidth; }

    public void beginQuads() {
        quadCount = 0;
        hasGhosts = false;
    }

    public void addQuad(double[] xs, double[] ys, float glow) {
        int need = (quadCount + 1) * QUAD_STRIDE;
        if (need > quads.length) quads = Arrays.copyOf(quads, Math.max(need, quads.length * 2));
        int base = quadCount * QUAD_STRIDE;
        for (int j = 0; j < 4; j++) {
            quads[base + j * 2] = xs[j];
            quads[base + j * 2 + 1] = ys[j];
        }
        quads[base + 8] = Math.clamp(glow, 0f, 1f);
        quadCount++;
    }

    public void updateGhosts(@NotNull List<float[]> shapes) {
        ghosts.clear();
        ghosts.addAll(shapes);
        hasGhosts = true;
        quadCount = 0;
    }

    public void setOverlayAlpha(float alpha) {
        this.overlayAlpha = Math.clamp(alpha, 0f, 1f);
    }

    public boolean hasContent() { return quadCount > 0 || hasGhosts; }

    public void clearCorners() {
        quadCount = 0;
        hasGhosts = false;
        ghosts.clear();
    }

    @Override
    public boolean contains(int x, int y) { return false; }

    @Override
    protected void paintComponent(Graphics g) {
        if (quadCount == 0 && !hasGhosts) return;
        Graphics2D g2 = (Graphics2D) g.create();
        try {
            g2.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g2.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
            if (overlayAlpha < 1f) {
                g2.setComposite(AlphaComposite.getInstance(AlphaComposite.SRC_OVER, overlayAlpha));
            }
            if (hasGhosts) paintGhosts(g2);
            paintAllQuads(g2);
        } finally {
            g2.dispose();
        }
    }

    private void paintAllQuads(Graphics2D g2) {
        for (int i = 0; i < quadCount; i++) {
            int base = i * QUAD_STRIDE;
            for (int j = 0; j < 4; j++) {
                polyX[j] = quads[base + j * 2];
                polyY[j] = quads[base + j * 2 + 1];
            }
            paintQuad(g2, (float) quads[base + 8]);
        }
    }

    private void paintQuad(Graphics2D g2, float glowStrength) {
        if (config.useShadow) {
            glowPainter.paint(g2, polyX, polyY, glowColor, glowWidth, config.glowLayers,
                    config.glowOpacity, glowStrength);
        }
        quadPath.reset();
        quadPath.moveTo(polyX[0], polyY[0]);
        for (int j = 1; j < 4; j++) quadPath.lineTo(polyX[j], polyY[j]);
        quadPath.closePath();
        g2.setColor(fillColor);
        g2.fill(quadPath);
    }

    private void paintGhosts(Graphics2D g2) {
        for (float[] shape : ghosts) {
            float alpha = Math.clamp(shape[4], 0f, 1f);
            if (alpha <= 0.02f) continue;
            paintSingleGhost(g2, Math.round(shape[0]), Math.round(shape[1]),
                    Math.max(1, Math.round(shape[2])), Math.max(1, Math.round(shape[3])), alpha);
        }
    }

    private void paintSingleGhost(Graphics2D g2, int x, int y, int w, int h, float alpha) {
        if (config.useShadow && alpha > 0.55f) {
            int glowAlpha = Math.min(255, Math.round(alpha * config.glowOpacity * 60f));
            if (glowAlpha > 3) {
                g2.setStroke(new BasicStroke(Math.max(2f, glowWidth * 2f),
                        BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
                g2.setColor(new Color(glowColor.getRed(), glowColor.getGreen(), glowColor.getBlue(), glowAlpha));
                g2.drawRect(x, y, w, h);
            }
        }
        int a = Math.round(alpha * fillColor.getAlpha());
        g2.setColor(new Color(fillColor.getRed(), fillColor.getGreen(), fillColor.getBlue(), a));
        g2.fillRect(x, y, w, h);
    }
}
