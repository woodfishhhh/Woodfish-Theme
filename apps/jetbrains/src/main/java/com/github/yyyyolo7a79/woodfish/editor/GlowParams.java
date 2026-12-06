package com.github.yyyyolo7a79.woodfish.editor;

import com.github.yyyyolo7a79.woodfish.core.color.GlowBlur;
import com.github.yyyyolo7a79.woodfish.settings.SharedDefaults;

import java.awt.RenderingHints;
import java.awt.font.FontRenderContext;
import java.awt.geom.AffineTransform;

/** Immutable glow rasterization parameters shared across threads. */
record GlowParams(double scaleX, double scaleY, double intensity, boolean light, boolean fractionalMetrics,
                  Object textAntialiasing, boolean classic) {
    GlowParams(double scaleX, double scaleY, double intensity, boolean light, boolean fractionalMetrics, Object aa) {
        this(scaleX, scaleY, intensity, light, fractionalMetrics, aa, false);
    }

    static final double FAR = SharedDefaults.number("radius.far"), MID = SharedDefaults.number("radius.mid");
    static final double PUNCTUATION_FAR = SharedDefaults.number("radius.punctuationFar");
    static final double NEAR = SharedDefaults.number("radius.near"), PUNCTUATION_NEAR = SharedDefaults.number("radius.punctuationNear");
    static final double LIGHT_NEAR = SharedDefaults.number("radius.lightNear"), LIGHT = SharedDefaults.number("radius.lightMid");
    static final double CLASSIC = SharedDefaults.number("radius.classic");

    double radius(double base) { return Math.max(0.5, base * intensity); }
    double sigma(double base) { return radius(base) * scaleX / 2; }
    int padDevice() { return GlowBlur.kernelRadius(sigma(light ? LIGHT : classic ? CLASSIC : FAR)) + 2; }
    int padUser() { return (int) Math.ceil(padDevice() / Math.min(scaleX, scaleY)); }

    FontRenderContext editorContext() {
        var scale = AffineTransform.getScaleInstance(scaleX, scaleY);
        Object fm = fractionalMetrics ? RenderingHints.VALUE_FRACTIONALMETRICS_ON : RenderingHints.VALUE_FRACTIONALMETRICS_OFF;
        try { return new FontRenderContext(scale, textAntialiasing, fm); }
        catch (IllegalArgumentException e) { return new FontRenderContext(scale, RenderingHints.VALUE_TEXT_ANTIALIAS_ON, fm); }
    }
}
