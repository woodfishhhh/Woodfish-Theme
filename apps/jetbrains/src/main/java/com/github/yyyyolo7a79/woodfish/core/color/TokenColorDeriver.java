package com.github.yyyyolo7a79.woodfish.core.color;

import com.github.yyyyolo7a79.woodfish.core.SharedCore;
import com.github.yyyyolo7a79.woodfish.settings.SharedDefaults;

import java.awt.Color;
import java.util.*;
import java.util.concurrent.atomic.AtomicReferenceArray;

/** Thread-safe 4-way set-associative cache for derived token gradient and glow colors. */
public final class TokenColorDeriver {
    public static final double NEUTRAL_CHROMA_THRESHOLD = SharedDefaults.number("neutralThreshold");
    private static final int WAYS = 4, SETS = 1024;

    private record Entry(int argb, boolean punctuation, TokenColors colors) {}

    private final double hueShift, lightnessDelta, neutralChroma, anchorHue;
    private final Color background, foreground;
    private final AtomicReferenceArray<Entry> cache = new AtomicReferenceArray<>(SETS * WAYS);

    public TokenColorDeriver(double hueShift, double lightnessDelta, double neutralChroma, double anchorHue) {
        this(hueShift, lightnessDelta, neutralChroma, anchorHue, null, null);
    }

    public TokenColorDeriver(double hueShift, double lightnessDelta, double neutralChroma,
                             double anchorHue, Color background, Color foreground) {
        this.background = background;
        this.foreground = foreground;
        this.hueShift = requireFinite(hueShift, "hueShift");
        this.lightnessDelta = requireFinite(lightnessDelta, "lightnessDelta");
        this.neutralChroma = requireFinite(neutralChroma, "neutralChroma");
        this.anchorHue = requireFinite(anchorHue, "anchorHue");
    }

    public double anchorHue() { return anchorHue; }

    public TokenColors derive(Color source, boolean punctuation) {
        int argb = source.getRGB(), first = setIndex(argb, punctuation) * WAYS;
        for (int i = first; i < first + WAYS; i++) {
            Entry e = cache.getAcquire(i);
            if (e != null && e.argb == argb && e.punctuation == punctuation) return e.colors;
        }
        TokenColors colors = compute(argb, punctuation);
        for (int i = first + WAYS - 1; i > first; i--) cache.setRelease(i, cache.getAcquire(i - 1));
        cache.setRelease(first, new Entry(argb, punctuation, colors));
        return colors;
    }

    private TokenColors compute(int argb, boolean punctuation) {
        Color base = new Color(argb, true);
        if (background == null) {
            double[] c = SharedCore.numbers("symmetric", argb, punctuation, hueShift, lightnessDelta, neutralChroma, anchorHue);
            return new TokenColors(List.of(color(c[0]), base, color(c[1])), -1, base,
                    color(c[2]), color(c[3]), color(c[4]), c[5] != 0, punctuation);
        }
        double[] c = SharedCore.numbers("token", argb, punctuation, hueShift, lightnessDelta, neutralChroma,
                anchorHue, background.getRGB(), foreground.getRGB());
        List<Color> stops = new ArrayList<>(c.length - 5);
        for (int i = 5; i < c.length; i++) stops.add(color(c[i]));
        return new TokenColors(stops, c[0], base, color(c[2]), color(c[3]), color(c[4]), c[1] != 0, punctuation);
    }

    private static Color color(double argb) { return new Color((int) argb, true); }

    private static int setIndex(int argb, boolean punctuation) {
        int h = punctuation ? argb ^ 0x9E3779B9 : argb;
        h ^= h >>> 16;
        h *= 0x85EBCA6B;
        h ^= h >>> 13;
        h *= 0xC2B2AE35;
        h ^= h >>> 16;
        return h & (SETS - 1);
    }

    private static double requireFinite(double v, String name) {
        if (!Double.isFinite(v)) throw new IllegalArgumentException(name + " 必须是有限值：" + v);
        return v;
    }
}
