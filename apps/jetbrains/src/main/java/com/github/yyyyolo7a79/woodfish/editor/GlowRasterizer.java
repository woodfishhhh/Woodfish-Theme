package com.github.yyyyolo7a79.woodfish.editor;

import com.github.yyyyolo7a79.woodfish.core.color.GlowBlur;

import java.awt.*;
import java.awt.font.FontRenderContext;
import java.awt.geom.AffineTransform;
import java.awt.image.*;
import java.util.Arrays;

/** Rasterizes a {@link GlowSpec} into a premultiplied glow image off-EDT. */
final class GlowRasterizer {
    static final int MAX_PIXELS = 4_000_000;
    private static final int NEAR = 0, MID = 1, FAR = 2;
    private static final int NORMAL_ONLY = 0, PUNCTUATION_ONLY = 1, ALL = 2;

    private record Layer(double radius, int color, int target) {}

    private static final Layer[] DARK = {
            new Layer(GlowParams.FAR, FAR, NORMAL_ONLY), new Layer(GlowParams.MID, MID, NORMAL_ONLY),
            new Layer(GlowParams.PUNCTUATION_FAR, MID, PUNCTUATION_ONLY),
            new Layer(GlowParams.NEAR, NEAR, NORMAL_ONLY),
            new Layer(GlowParams.PUNCTUATION_NEAR, NEAR, PUNCTUATION_ONLY),
    };
    private static final Layer[] LIGHT = {new Layer(GlowParams.LIGHT, MID, ALL), new Layer(GlowParams.LIGHT_NEAR, NEAR, ALL)};
    private static final Layer[] CLASSIC = {new Layer(GlowParams.CLASSIC, FAR, ALL)};

    private GlowRasterizer() {}

    static GlowImage rasterize(GlowSpec spec) {
        GlowParams p = spec.params;
        double sx = p.scaleX(), sy = p.scaleY();
        int pad = p.padDevice(), originX = (int) Math.floor(spec.minX * sx) - pad, originY = -pad;
        int w = (int) Math.ceil(spec.maxX * sx) + pad - originX, h = (int) Math.ceil(spec.lineHeight * sy) + 2 * pad;
        if (w <= 0 || h <= 0 || (long) w * h > MAX_PIXELS) return GlowImage.NONE;

        var layerImage = new BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB_PRE);
        int[] layerPixels = ((DataBufferInt) layerImage.getRaster().getDataBuffer()).getData();
        int[] accumulated = null;
        FontRenderContext editorFrc = p.editorContext();

        for (Layer layer : p.light() ? LIGHT : p.classic() ? CLASSIC : DARK) {
            Arrays.fill(layerPixels, 0);
            if (!renderLayer(spec, layer, layerImage, originX, originY, w, h, editorFrc)) continue;
            if (accumulated == null) accumulated = new int[w * h];
            double sigma = p.sigma(layer.radius);
            int factor = downsampleFactor(sigma);
            if (factor == 1) {
                GlowBlur.blurPremultiplied(layerPixels, w, h, sigma);
                over(layerPixels, accumulated);
            } else {
                int sw = (w + factor - 1) / factor, sh = (h + factor - 1) / factor;
                int[] small = downsample(layerPixels, w, h, factor, sw, sh);
                GlowBlur.blurPremultiplied(small, sw, sh, sigma / factor);
                upsampleOver(small, sw, sh, factor, accumulated, w, h);
            }
        }
        return accumulated == null ? GlowImage.NONE : crop(accumulated, w, h, originX, originY);
    }

    private static boolean renderLayer(GlowSpec spec, Layer layer, BufferedImage image,
                                       int originX, int originY, int w, int h, FontRenderContext editorFrc) {
        Graphics2D g = image.createGraphics();
        try {
            g.setClip(0, 0, w, h);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_FRACTIONALMETRICS, spec.params.fractionalMetrics()
                    ? RenderingHints.VALUE_FRACTIONALMETRICS_ON : RenderingHints.VALUE_FRACTIONALMETRICS_OFF);
            g.transform(new AffineTransform(spec.params.scaleX(), 0, 0, spec.params.scaleY(), -originX, -originY));
            FontRenderContext frc = g.getFontRenderContext();
            boolean drew = false;
            for (int i = 0; i < spec.pieceCount(); i++) {
                boolean punct = spec.punctuation[i];
                if (layer.target == NORMAL_ONLY && punct || layer.target == PUNCTUATION_ONLY && !punct) continue;
                int argb = layer.color == NEAR ? spec.near[i] : layer.color == MID ? spec.mid[i] : spec.far[i];
                if (argb >>> 24 == 0) continue;
                g.setColor(new Color(argb, true));
                drawPiece(g, spec, i, frc, editorFrc);
                drew = true;
            }
            return drew;
        } finally { g.dispose(); }
    }

    private static void drawPiece(Graphics2D g, GlowSpec spec, int i, FontRenderContext frc, FontRenderContext editorFrc) {
        Font font = spec.fonts[spec.font[i]];
        int from = spec.pieceStart(i), to = spec.pieceEnd[i];
        if (TextPieces.needsLayout(font, spec.text, from, to)) {
            g.drawGlyphVector(TextPieces.layout(font, spec.nativeRisk[i] ? editorFrc : frc,
                    spec.text, from, to, spec.gridAligned[i] ? spec.cells : null), spec.x[i], spec.ascent);
        } else if (spec.nativeRisk[i] || spec.gridAligned[i]) {
            TextPieces.drawEach(g, font, spec.text, spec.glyphX, from, to, 0, spec.ascent);
        } else {
            TextPieces.drawRun(g, font, spec.text, from, to, spec.x[i], spec.ascent);
        }
    }

    static int downsampleFactor(double sigma) {
        int f = 1;
        while (f < 8 && sigma / (f * 2) >= 2.5) f *= 2;
        return f;
    }

    static int[] downsample(int[] src, int w, int h, int factor, int sw, int sh) {
        int[] small = new int[sw * sh];
        int area = factor * factor, half = area / 2;
        for (int y = 0; y < sh; y++) {
            int y0 = y * factor, y1 = Math.min(h, y0 + factor);
            for (int x = 0; x < sw; x++) small[y * sw + x] = boxAverage(src, w, x * factor, Math.min(w, (x + 1) * factor), y0, y1, area, half);
        }
        return small;
    }

    private static int boxAverage(int[] src, int w, int x0, int x1, int y0, int y1, int area, int half) {
        int a = 0, r = 0, g = 0, b = 0;
        for (int yy = y0; yy < y1; yy++) {
            for (int row = yy * w, xx = x0; xx < x1; xx++) {
                int p = src[row + xx];
                if (p == 0) continue;
                a += p >>> 24;
                r += (p >>> 16) & 0xFF;
                g += (p >>> 8) & 0xFF;
                b += p & 0xFF;
            }
        }
        return a == 0 ? 0 : (a + half) / area << 24 | (r + half) / area << 16 | (g + half) / area << 8 | (b + half) / area;
    }

    static void upsampleOver(int[] small, int sw, int sh, int factor, int[] dst, int w, int h) {
        int[] x0 = new int[w], wx = new int[w];
        for (int x = 0; x < w; x++) {
            double fx = (x + 0.5) / factor - 0.5;
            x0[x] = (int) Math.floor(fx);
            wx[x] = (int) Math.round((fx - x0[x]) * 256);
        }
        for (int y = 0; y < h; y++) {
            double fy = (y + 0.5) / factor - 0.5;
            int iy = (int) Math.floor(fy), wy = (int) Math.round((fy - iy) * 256);
            int rowTop = iy >= 0 && iy < sh ? iy * sw : -1;
            int rowBot = iy + 1 >= 0 && iy + 1 < sh ? (iy + 1) * sw : -1;
            if (rowTop < 0 && rowBot < 0) continue;
            upsampleRow(small, sw, rowTop, rowBot, x0, wx, wy, dst, y * w, w);
        }
    }

    private static void upsampleRow(int[] small, int sw, int rowTop, int rowBot, int[] x0, int[] wx, int wy, int[] dst, int out, int w) {
        for (int x = 0; x < w; x++) {
            int ix = x0[x], wxi = wx[x];
            int p00 = sample(small, rowTop, ix, sw), p10 = sample(small, rowTop, ix + 1, sw);
            int p01 = sample(small, rowBot, ix, sw), p11 = sample(small, rowBot, ix + 1, sw);
            if ((p00 | p10 | p01 | p11) == 0) continue;
            int a = lerp2(p00 >>> 24, p10 >>> 24, p01 >>> 24, p11 >>> 24, wxi, wy);
            if (a == 0) continue;
            int r = lerp2((p00 >>> 16) & 0xFF, (p10 >>> 16) & 0xFF, (p01 >>> 16) & 0xFF, (p11 >>> 16) & 0xFF, wxi, wy);
            int g = lerp2((p00 >>> 8) & 0xFF, (p10 >>> 8) & 0xFF, (p01 >>> 8) & 0xFF, (p11 >>> 8) & 0xFF, wxi, wy);
            int b = lerp2(p00 & 0xFF, p10 & 0xFF, p01 & 0xFF, p11 & 0xFF, wxi, wy);
            dst[out + x] = overPixel(a << 24 | Math.min(r, a) << 16 | Math.min(g, a) << 8 | Math.min(b, a), dst[out + x]);
        }
    }

    private static int sample(int[] small, int row, int x, int sw) {
        return row < 0 || x < 0 || x >= sw ? 0 : small[row + x];
    }

    private static int lerp2(int p00, int p10, int p01, int p11, int wx, int wy) {
        return ((p00 * (256 - wx) + p10 * wx) * (256 - wy) + (p01 * (256 - wx) + p11 * wx) * wy + (1 << 15)) >>> 16;
    }

    static void over(int[] src, int[] dst) {
        for (int i = 0; i < src.length; i++) if (src[i] != 0) dst[i] = overPixel(src[i], dst[i]);
    }

    static int overPixel(int s, int d) {
        int sa = s >>> 24;
        if (sa == 255 || d == 0) return s;
        int k = 255 - sa;
        int a = sa + mul255(d >>> 24, k), r = ((s >>> 16) & 0xFF) + mul255((d >>> 16) & 0xFF, k);
        int g = ((s >>> 8) & 0xFF) + mul255((d >>> 8) & 0xFF, k), b = (s & 0xFF) + mul255(d & 0xFF, k);
        return Math.min(a, 255) << 24 | Math.min(r, 255) << 16 | Math.min(g, 255) << 8 | Math.min(b, 255);
    }

    private static int mul255(int x, int k) {
        int t = x * k + 128;
        return (t + (t >>> 8)) >>> 8;
    }

    private static GlowImage crop(int[] pixels, int w, int h, int originX, int originY) {
        int top = 0;
        while (top < h && rowEmpty(pixels, w, top)) top++;
        if (top == h) return GlowImage.NONE;
        int bottom = h - 1;
        while (bottom > top && rowEmpty(pixels, w, bottom)) bottom--;
        int left = w, right = -1;
        for (int y = top; y <= bottom; y++) {
            int row = y * w;
            for (int x = 0; x < left; x++) if (pixels[row + x] != 0) { left = x; break; }
            for (int x = w - 1; x > right; x--) if (pixels[row + x] != 0) { right = x; break; }
        }
        int cw = right - left + 1, ch = bottom - top + 1;
        int[] cropped = new int[cw * ch];
        for (int y = 0; y < ch; y++) System.arraycopy(pixels, (top + y) * w + left, cropped, y * cw, cw);
        var image = new BufferedImage(cw, ch, BufferedImage.TYPE_INT_ARGB_PRE);
        image.getRaster().setDataElements(0, 0, cw, ch, cropped);
        return new GlowImage(image, originX + left, originY + top);
    }

    private static boolean rowEmpty(int[] pixels, int w, int y) {
        for (int row = y * w, x = 0; x < w; x++) if (pixels[row + x] != 0) return false;
        return true;
    }
}
