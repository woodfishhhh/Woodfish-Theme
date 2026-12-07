package com.github.yyyyolo7a79.woodfish.core.color;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.awt.Color;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import org.junit.jupiter.api.Test;

/** Deterministic property-based tests for GlowBlur, CssGradient, and TextClassifier invariants. */
class PropertyInvariantsTest {

    @Test
    void glowBlurPreservesPremultipliedInvariantAndDeterminismAcrossRandomSizes() {
        Random rng = new Random(0x20261207L);
        double[] sigmas = {Double.NaN, -5, 0, 0.49, 0.5, 1.0, 2.5, 6.0, 25.0, 1e9, Double.POSITIVE_INFINITY};

        int prevRadius = 0;
        for (double s : new double[] {0, 0.5, 1, 2, 4, 8, 16, 64, 16384, Double.POSITIVE_INFINITY}) {
            int r = GlowBlur.kernelRadius(s);
            assertTrue(r >= prevRadius, "kernelRadius must be monotone non-decreasing for sigma=" + s);
            prevRadius = r;
        }

        for (int trial = 0; trial < 120; trial++) {
            int w = trial < 10 ? trial % 3 : 1 + rng.nextInt(32);
            int h = trial < 10 ? (trial / 3) % 3 : 1 + rng.nextInt(24);
            double sigma = sigmas[trial % sigmas.length];
            int[] pixels = new int[w * h];
            for (int i = 0; i < pixels.length; i++) {
                int a = rng.nextInt(256);
                pixels[i] = a << 24 | rng.nextInt(a + 1) << 16 | rng.nextInt(a + 1) << 8 | rng.nextInt(a + 1);
            }
            int[] copy = pixels.clone();
            GlowBlur.blurPremultiplied(pixels, w, h, sigma);
            GlowBlur.blurPremultiplied(copy, w, h, sigma);
            assertArrayEquals(pixels, copy, "blurPremultiplied must be deterministic");
            for (int p : pixels) {
                int a = p >>> 24;
                int r = (p >>> 16) & 0xFF;
                int g = (p >>> 8) & 0xFF;
                int b = p & 0xFF;
                assertTrue(r <= a && g <= a && b <= a, "premultiplied invariant violated: " + Integer.toHexString(p));
            }
        }
    }

    @Test
    void cssGradientNeverThrowsOrEmitsNaNIncludingSingleStopAndBoundaryT() {
        Random rng = new Random(0x6ad1e7L);
        // Explicit regression for single-stop colorAt IndexOutOfBoundsException (CE-10)
        List<Color> single = List.of(Color.RED);
        for (double t : new double[] {-1, 0, 0.25, 0.5, Math.nextDown(1.0), 1, 2, Double.NaN}) {
            assertEquals(Color.RED.getRGB(), CssGradient.colorAt(single, t));
        }

        // Explicit regression for positionAt NaN and overflow inputs (R1 P2)
        for (double[] args : new double[][] {
                {0, 0, 10, 0, Double.NaN, 0},
                {0, 0, 10, 0, 0, Double.NaN},
                {Double.NaN, 0, 10, 0, 5, 0},
                {0, 0, 1e200, 1e200, 1e100, 1e100},
                {0, 0, 1e10, 0, 1e308, 0},
                {0, 0, 1e10, 0, -1e308, 0},
                {0, 0, Double.POSITIVE_INFINITY, 0, 5, 0},
        }) {
            double pos = CssGradient.positionAt(args[0], args[1], args[2], args[3], args[4], args[5]);
            assertTrue(Double.isFinite(pos) && pos >= 0 && pos <= 1, "positionAt must be finite in [0, 1]: " + pos);
        }

        for (int i = 0; i < 300; i++) {
            double x = (rng.nextDouble() - 0.5) * 1000;
            double y = (rng.nextDouble() - 0.5) * 1000;
            double w = rng.nextDouble() * 500;
            double h = rng.nextDouble() * 500;
            double angle = i % 10 == 0 ? Double.NaN
                    : i % 10 == 1 ? Double.POSITIVE_INFINITY
                    : (rng.nextDouble() - 0.5) * 1440;
            double[] ep = CssGradient.endpoints(x, y, w, h, angle);
            for (double v : ep) assertTrue(Double.isFinite(v), "endpoint must be finite");
            assertEquals(x + w / 2, (ep[0] + ep[2]) / 2, 1e-6);
            assertEquals(y + h / 2, (ep[1] + ep[3]) / 2, 1e-6);

            double pos = CssGradient.positionAt(ep[0], ep[1], ep[2], ep[3], rng.nextDouble() * 500, rng.nextDouble() * 500);
            assertTrue(pos >= 0 && pos <= 1, "positionAt must lie in [0, 1]");

            int stopCount = 1 + rng.nextInt(10);
            List<Color> stops = new ArrayList<>(stopCount);
            for (int s = 0; s < stopCount; s++) {
                stops.add(new Color(rng.nextInt(), true));
            }
            assertEquals(stops.getFirst().getRGB(), CssGradient.colorAt(stops, 0));
            assertEquals(stops.getLast().getRGB(), CssGradient.colorAt(stops, 1));
            assertEquals(stops.getFirst().getRGB(), CssGradient.colorAt(stops, Double.NaN));
            CssGradient.colorAt(stops, Math.nextDown(1.0));
            CssGradient.colorAt(stops, rng.nextDouble());
        }
    }

    @Test
    void textClassifierHandlesEmptyCjkFullwidthAndSurrogateSlicesDeterministically() {
        Random rng = new Random(0xc1a55L);
        String[] chunks = {
                " ", "\u00a0", "(", "=>", "{};", "abc", "中文", "日本語", "한글", "ＡＢＣ", "，。",
                "\uD840\uDC00", "\uD83D\uDE00", "\uD83D", "\uDE00", ""
        };
        assertFalse(TextClassifier.isPunctuationOnly(""));
        assertFalse(TextClassifier.isPunctuationOnly("   \u00a0  "));
        assertFalse(TextClassifier.isPunctuationOnly("中文"));
        assertFalse(TextClassifier.isPunctuationOnly("\uD840\uDC00"));
        assertTrue(TextClassifier.isPunctuationOnly(" (=>) "));

        for (int trial = 0; trial < 300; trial++) {
            StringBuilder sb = new StringBuilder();
            int n = rng.nextInt(8);
            for (int k = 0; k < n; k++) sb.append(chunks[rng.nextInt(chunks.length)]);
            String s = sb.toString();
            int len = s.length();
            int from = len == 0 ? 0 : rng.nextInt(len + 1);
            int to = len == 0 ? 0 : from + rng.nextInt(len - from + 1);
            boolean r1 = TextClassifier.isPunctuationOnly(s, from, to);
            boolean r2 = TextClassifier.isPunctuationOnly(s.substring(from, to));
            assertEquals(r1, r2, "slice classification must match substring classification");
        }
    }
}
