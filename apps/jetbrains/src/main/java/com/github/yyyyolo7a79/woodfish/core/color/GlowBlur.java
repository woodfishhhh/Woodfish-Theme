package com.github.yyyyolo7a79.woodfish.core.color;

import java.util.Objects;

/** Fast 3-pass sliding-window box blur approximating Gaussian blur on premultiplied ARGB pixels. */
public final class GlowBlur {
    private static final int PASSES = 3;
    private static final double MAX_SIGMA = 16384;

    private GlowBlur() {}

    public static void blurPremultiplied(int[] pixels, int width, int height, double sigma) {
        Objects.requireNonNull(pixels, "pixels");
        if (width < 0 || height < 0 || (long) width * height > pixels.length) {
            throw new IllegalArgumentException("像素数组与尺寸不符：length=" + pixels.length
                    + ", width=" + width + ", height=" + height);
        }
        if (!(sigma >= 0.5) || width == 0 || height == 0) return;
        double clamped = Math.min(sigma, MAX_SIGMA);
        int[] buffer = null;
        for (int pass = 0; pass < PASSES; pass++) {
            int radius = boxRadius(clamped, pass);
            if (radius == 0) continue;
            if (buffer == null) buffer = new int[width * height];
            blurLines(pixels, buffer, width, height, 1, width, radius);
            blurLines(buffer, pixels, height, width, width, 1, radius);
        }
    }

    public static int kernelRadius(double sigma) {
        if (!(sigma >= 0.5)) return 0;
        double clamped = Math.min(sigma, MAX_SIGMA);
        int total = 0;
        for (int pass = 0; pass < PASSES; pass++) total += boxRadius(clamped, pass);
        return total;
    }

    private static int boxRadius(double sigma, int pass) {
        double twelveVar = 12 * sigma * sigma;
        int lower = (int) Math.floor(Math.sqrt(twelveVar / PASSES + 1));
        if ((lower & 1) == 0) lower--;
        double wl = lower;
        long lowerCount = Math.round((twelveVar - PASSES * wl * wl - 4 * PASSES * wl - 3 * PASSES) / (-4 * wl - 4));
        return ((pass < lowerCount ? lower : lower + 2) - 1) / 2;
    }

    private static void blurLines(int[] src, int[] dst, int length, int lines, int stride, int lineStep, int radius) {
        int size = 2 * radius + 1, preload = Math.min(radius, length - 1);
        for (int line = 0; line < lines; line++) {
            int start = line * lineStep, a = 0, r = 0, g = 0, b = 0;
            for (int i = 0; i <= preload; i++) {
                int p = src[start + i * stride];
                if (p == 0) continue;
                a += p >>> 24;
                r += (p >>> 16) & 0xFF;
                g += (p >>> 8) & 0xFF;
                b += p & 0xFF;
            }
            for (int i = 0; i < length; i++) {
                dst[start + i * stride] = a == 0 ? 0
                        : (a + radius) / size << 24 | (r + radius) / size << 16 | (g + radius) / size << 8 | (b + radius) / size;
                int enter = i + radius + 1;
                if (enter < length) {
                    int p = src[start + enter * stride];
                    if (p != 0) {
                        a += p >>> 24;
                        r += (p >>> 16) & 0xFF;
                        g += (p >>> 8) & 0xFF;
                        b += p & 0xFF;
                    }
                }
                int leave = i - radius;
                if (leave >= 0) {
                    int p = src[start + leave * stride];
                    if (p != 0) {
                        a -= p >>> 24;
                        r -= (p >>> 16) & 0xFF;
                        g -= (p >>> 8) & 0xFF;
                        b -= p & 0xFF;
                    }
                }
            }
        }
    }
}
