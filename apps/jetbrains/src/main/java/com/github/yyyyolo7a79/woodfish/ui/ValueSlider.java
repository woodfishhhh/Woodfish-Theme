package com.github.yyyyolo7a79.woodfish.ui;

import com.intellij.ui.components.JBLabel;
import com.intellij.util.ui.JBUI;

import javax.swing.*;
import java.awt.*;
import java.util.function.IntFunction;

/** Integer-tick slider with formatted value label and lossless original value preservation. */
final class ValueSlider {
    private final JSlider slider;
    private final JBLabel label = new JBLabel();
    private final JPanel component = new JPanel(new BorderLayout(JBUI.scale(8), 0));
    private final double ticksPerUnit;
    private final IntFunction<String> text;

    ValueSlider(double min, double max, double ticksPerUnit, IntFunction<String> text) {
        this.ticksPerUnit = ticksPerUnit;
        this.text = text;
        int minTick = toTick(min), maxTick = toTick(max);
        slider = new JSlider(minTick, maxTick, minTick);
        int width = 0;
        for (int tick : new int[] {minTick, maxTick, (minTick + maxTick) / 2}) {
            label.setText(text.apply(tick));
            width = Math.max(width, label.getPreferredSize().width);
        }
        label.setPreferredSize(new Dimension(Math.max(width, JBUI.scale(56)), label.getPreferredSize().height));
        slider.addChangeListener(e -> label.setText(text.apply(slider.getValue())));
        component.add(slider, BorderLayout.CENTER);
        component.add(label, BorderLayout.EAST);
    }

    static ValueSlider percent(int minPercent, int maxPercent) {
        return new ValueSlider(minPercent / 100.0, maxPercent / 100.0, 100.0, v -> v + "%");
    }

    static ValueSlider millis(int minMs, int maxMs) {
        return new ValueSlider(minMs / 1000.0, maxMs / 1000.0, 1000.0, v -> v + " ms");
    }

    void set(double value) {
        slider.setValue(toTick(value));
        label.setText(text.apply(slider.getValue()));
    }

    int tick() { return slider.getValue(); }

    void setTick(int tick) {
        slider.setValue(tick);
        label.setText(text.apply(slider.getValue()));
    }

    double get(double original) {
        int tick = slider.getValue();
        return tick == toTick(original) ? original : tick / ticksPerUnit;
    }

    void onChange(Runnable listener) { slider.addChangeListener(e -> listener.run()); }

    void setEnabled(boolean enabled) {
        slider.setEnabled(enabled);
        label.setEnabled(enabled);
    }

    ValueSlider named(String name) {
        slider.getAccessibleContext().setAccessibleName(name);
        return this;
    }
    JComponent getComponent() { return component; }
    private int toTick(double value) { return (int) Math.round(value * ticksPerUnit); }
}
