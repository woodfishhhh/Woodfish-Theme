package com.github.yyyyolo7a79.woodfish.cursor;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.geom.Path2D;

/**
 * 四边形精确外扩多层辉光绘制器。
 *
 * <p>逐边求单位外法线后按相邻边交点合成角点外扩向量 {@code (n1+n2)/(1+n1·n2)}，
 * 并将偏移向量模长截断在 {@code √2} 以抑制斜向拖尾锐角处的长尖刺；
 * 每层不透明度按 {@code 1 - (1 - peak)^(1/N)} 反解，保证层数只影响平滑度不改变总亮度。
 */
final class QuadGlowPainter {
    private static final double SQRT_2 = Math.sqrt(2.0);

    private final double[] dirX = new double[4];
    private final double[] dirY = new double[4];
    private final Path2D.Double layerPath = new Path2D.Double();

    void paint(Graphics2D g2, double[] px, double[] py, Color glowColor,
               float glowWidth, int layers, float glowOpacity, float glowStrength) {
        if (layers <= 0 || glowWidth <= 0.5f) return;
        float peak = glowOpacity * (glowColor.getAlpha() / 255f) * glowStrength;
        if (peak <= 0f) return;
        int argb = (int) Math.round((1.0 - Math.pow(1.0 - peak, 1.0 / layers)) * 255);
        if (argb < 1) return;

        g2.setColor(new Color(glowColor.getRed(), glowColor.getGreen(), glowColor.getBlue(), argb));
        computeOffsetDirections(px, py, dirX, dirY);
        for (int i = layers; i >= 1; i--) {
            fillExpandedLayer(g2, px, py, glowWidth * (double) i / layers);
        }
    }

    private void fillExpandedLayer(Graphics2D g2, double[] px, double[] py, double radius) {
        layerPath.reset();
        layerPath.moveTo(px[0] + dirX[0] * radius, py[0] + dirY[0] * radius);
        for (int j = 1; j < 4; j++) {
            layerPath.lineTo(px[j] + dirX[j] * radius, py[j] + dirY[j] * radius);
        }
        layerPath.closePath();
        g2.fill(layerPath);
    }

    static void computeOffsetDirections(double[] px, double[] py, double[] outDirX, double[] outDirY) {
        double[] nx = new double[4];
        double[] ny = new double[4];
        computeEdgeNormals(px, py, nx, ny);
        for (int j = 0; j < 4; j++) {
            combineCornerOffset(nx[(j + 3) % 4], ny[(j + 3) % 4], nx[j], ny[j], outDirX, outDirY, j);
        }
    }

    private static void computeEdgeNormals(double[] px, double[] py, double[] nx, double[] ny) {
        double cx = (px[0] + px[1] + px[2] + px[3]) / 4.0;
        double cy = (py[0] + py[1] + py[2] + py[3]) / 4.0;
        for (int j = 0; j < 4; j++) {
            int next = (j + 1) % 4;
            double ex = px[next] - px[j];
            double ey = py[next] - py[j];
            double len = Math.hypot(ex, ey);
            if (len < 1e-6) continue;
            double vx = -ey / len;
            double vy = ex / len;
            double mx = (px[j] + px[next]) / 2.0 - cx;
            double my = (py[j] + py[next]) / 2.0 - cy;
            if (vx * mx + vy * my < 0) {
                vx = -vx;
                vy = -vy;
            }
            nx[j] = vx;
            ny[j] = vy;
        }
    }

    private static void combineCornerOffset(double n1x, double n1y, double n2x, double n2y,
                                            double[] outX, double[] outY, int index) {
        double denom = 1.0 + (n1x * n2x + n1y * n2y);
        double dx = Math.abs(denom) < 1e-6 ? (n1x + n2x) : (n1x + n2x) / denom;
        double dy = Math.abs(denom) < 1e-6 ? (n1y + n2y) : (n1y + n2y) / denom;
        double mag = Math.hypot(dx, dy);
        if (mag > SQRT_2) {
            double scale = SQRT_2 / mag;
            dx *= scale;
            dy *= scale;
        }
        outX[index] = dx;
        outY[index] = dy;
    }
}
