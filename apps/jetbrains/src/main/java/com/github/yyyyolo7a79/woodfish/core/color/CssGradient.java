package com.github.yyyyolo7a79.woodfish.core.color;

import java.awt.Color;
import java.util.List;

/** CSS linear-gradient geometry and sRGB stop interpolation for Java2D paints. */
public final class CssGradient {
    private CssGradient() {}

    public static double[] endpoints(double x, double y, double width, double height, double angleDeg) {
        double deg = Double.isFinite(angleDeg) ? angleDeg % 360 : 0;
        if (deg < 0) deg += 360;
        double sin, cos;
        if (deg % 90 == 0) {
            int q = (int) (deg / 90) & 3;
            sin = q == 1 ? 1 : q == 3 ? -1 : 0;
            cos = q == 0 ? 1 : q == 2 ? -1 : 0;
        } else {
            double rad = Math.toRadians(deg);
            sin = Math.sin(rad);
            cos = Math.cos(rad);
        }
        double half = (Math.abs(width * sin) + Math.abs(height * cos)) / 2;
        double cx = x + width / 2, cy = y + height / 2, dx = sin * half, dy = -cos * half;
        return new double[] {cx - dx, cy - dy, cx + dx, cy + dy};
    }

    public static double positionAt(double x0, double y0, double x1, double y1, double x, double y) {
        double dx = x1 - x0, dy = y1 - y0, lenSq = dx * dx + dy * dy;
        if (!(lenSq > 0) || !Double.isFinite(lenSq)) return 0.5;
        double t = ((x - x0) * dx + (y - y0) * dy) / lenSq;
        if (!Double.isFinite(t)) return Double.isNaN(t) ? 0.5 : (t > 0 ? 1 : 0);
        return t <= 0 ? 0 : t >= 1 ? 1 : t;
    }

    public static int colorAt(int light, int base, int dark, double t) {
        if (!(t > 0)) return light;
        if (t >= 1) return dark;
        return t < 0.5 ? lerp(light, base, t * 2) : lerp(base, dark, t * 2 - 1);
    }

    public static int colorAt(List<Color> stops, double t) {
        if (stops.size() <= 1 || !(t > 0)) return stops.getFirst().getRGB();
        if (t >= 1) return stops.getLast().getRGB();
        double idx = t * (stops.size() - 1);
        int from = Math.min((int) idx, stops.size() - 2);
        return lerp(stops.get(from).getRGB(), stops.get(from + 1).getRGB(), idx - from);
    }

    private static int lerp(int a, int b, double u) {
        int a0 = a >>> 24, r0 = (a >>> 16) & 0xFF, g0 = (a >>> 8) & 0xFF, b0 = a & 0xFF;
        return (int) Math.round(a0 + ((b >>> 24) - a0) * u) << 24
                | (int) Math.round(r0 + (((b >>> 16) & 0xFF) - r0) * u) << 16
                | (int) Math.round(g0 + (((b >>> 8) & 0xFF) - g0) * u) << 8
                | (int) Math.round(b0 + ((b & 0xFF) - b0) * u);
    }
}
