package com.github.yyyyolo7a79.woodfish.ui;

import com.github.yyyyolo7a79.woodfish.cursor.NeovideColors;
import com.github.yyyyolo7a79.woodfish.settings.NeovideCursorState;
import com.github.yyyyolo7a79.woodfish.settings.NeovideTrailMode;
import com.intellij.openapi.Disposable;
import com.intellij.openapi.util.Disposer;
import com.intellij.ui.ColorPanel;
import com.intellij.ui.JBColor;
import com.intellij.ui.TitledSeparator;
import com.intellij.ui.components.JBCheckBox;
import com.intellij.ui.components.JBLabel;
import com.intellij.ui.components.JBRadioButton;
import com.intellij.ui.components.JBScrollPane;
import com.intellij.util.ui.FormBuilder;
import com.intellij.util.ui.JBUI;
import com.intellij.util.ui.UIUtil;

import javax.swing.*;
import java.awt.*;
import java.awt.event.MouseAdapter;
import java.awt.event.MouseEvent;

import static com.github.yyyyolo7a79.woodfish.ui.WoodfishBundle.text;

/** Neovide 光标拖尾设置面板：顶部实时预览 + 颜色/辉光/动画/高级参数表单。 */
final class NeovideCursorSettingsPanel implements Disposable {
    private static final String[][] PRESETS = {
            {"neovide.preset.sakura", "#FFC0CB"},
            {"neovide.preset.lavender", "#BD93F9"},
            {"neovide.preset.glacier", "#8BE9FD"},
            {"neovide.preset.mint", "#50FA7B"},
            {"neovide.preset.amber", "#FFB86C"},
            {"neovide.preset.lemon", "#F1FA8C"},
            {"neovide.preset.moonlight", "#F8F8F2"}
    };

    private final NeovideTrailPreview preview = new NeovideTrailPreview();
    private final JPanel root = new JPanel(new BorderLayout());
    private final JBCheckBox enabledBox = new JBCheckBox(text("neovide.enabled"));
    private final JBCheckBox hideNativeBox = new JBCheckBox(text("neovide.hideNativeCaret"));
    private final JBRadioButton springRadio = new JBRadioButton(text("neovide.mode.spring"));
    private final JBRadioButton afterimageRadio = new JBRadioButton(text("neovide.mode.afterimage"));
    private final JBCheckBox followThemeBox = new JBCheckBox(text("neovide.followTheme"));
    private final ColorPanel tailColorPanel = new ColorPanel();
    private final ValueSlider tailOpacity = ValueSlider.percent(10, 100);
    private final JBCheckBox useShadowBox = new JBCheckBox(text("neovide.useShadow"));
    private final ColorPanel shadowColorPanel = new ColorPanel();
    private final ValueSlider glowOpacity = ValueSlider.percent(0, 95);
    private final ValueSlider glowSize = new ValueSlider(0, 0.6, 100.0, v -> String.format("%.2f", v / 100.0));
    private final ValueSlider animationLength = ValueSlider.millis(20, 300);
    private final ValueSlider shortAnimationLength = ValueSlider.millis(10, 200);
    private final ValueSlider afterimageLifetime = ValueSlider.millis(50, 300);
    private final ValueSlider disappearDelay = new ValueSlider(0, 500, 1.0, v -> v + " ms");
    private final ValueSlider fadeOutDuration = ValueSlider.millis(0, 500);
    private final ValueSlider cursorWidth = new ValueSlider(1, 12, 1.0, v -> v + " px");
    private final ValueSlider maxTrailDistance = new ValueSlider(2, 60, 1.0,
            v -> text("neovide.unit.lineHeights", v));
    private final ValueSlider glowLayers = new ValueSlider(1, 16, 1.0, v -> text("neovide.unit.layers", v));
    private final ValueSlider[] sliders = {tailOpacity, glowOpacity, glowSize, animationLength,
            shortAnimationLength, afterimageLifetime, disappearDelay, fadeOutDuration,
            cursorWidth, maxTrailDistance, glowLayers};

    private NeovideCursorState base = new NeovideCursorState();
    private boolean loading;

    NeovideCursorSettingsPanel() {
        Disposer.register(this, preview);
        ButtonGroup modes = new ButtonGroup();
        modes.add(springRadio);
        modes.add(afterimageRadio);

        root.add(buildPreviewHeader(), BorderLayout.NORTH);
        JPanel form = buildForm();
        form.setBorder(JBUI.Borders.empty(0, 0, 8, 12));
        JBScrollPane scroll = new JBScrollPane(form);
        scroll.setBorder(JBUI.Borders.empty());
        root.add(scroll, BorderLayout.CENTER);
        wireListeners();
    }

    private JPanel buildPreviewHeader() {
        JBLabel hint = new JBLabel(text("neovide.preview.hint"));
        hint.setForeground(UIUtil.getContextHelpForeground());
        JPanel top = new JPanel(new BorderLayout(0, JBUI.scale(4)));
        top.add(preview.getComponent(), BorderLayout.CENTER);
        top.add(hint, BorderLayout.SOUTH);
        top.setBorder(JBUI.Borders.empty(0, 0, 8, 12));
        return top;
    }

    private JPanel buildForm() {
        FormBuilder form = FormBuilder.createFormBuilder();
        appendBasicSection(form);
        appendColorSection(form);
        appendAnimationSection(form);
        appendAdvancedSection(form);
        return form.addComponentFillVertically(new JPanel(), 0).getPanel();
    }

    private void appendBasicSection(FormBuilder form) {
        JButton resetButton = new JButton(text("neovide.reset"));
        resetButton.setToolTipText(text("neovide.reset.tooltip"));
        resetButton.addActionListener(e -> load(new NeovideCursorState()));
        form.addComponent(new TitledSeparator(text("neovide.section.basic")))
                .addComponent(row(enabledBox, resetButton))
                .addTooltip(text("neovide.coexist.hint"))
                .addComponent(hideNativeBox)
                .addLabeledComponent(text("neovide.trailMode"), row(springRadio, afterimageRadio));
    }

    private void appendColorSection(FormBuilder form) {
        form.addComponent(new TitledSeparator(text("neovide.section.color")))
                .addComponent(followThemeBox)
                .addLabeledComponent(text("neovide.tailColor"), row(tailColorPanel, presetChips()))
                .addLabeledComponent(text("neovide.tailOpacity"), tailOpacity.getComponent())
                .addComponent(useShadowBox)
                .addLabeledComponent(text("neovide.shadowColor"), row(shadowColorPanel))
                .addLabeledComponent(text("neovide.glowOpacity"), glowOpacity.getComponent())
                .addLabeledComponent(text("neovide.shadowBlurFactor"), glowSize.getComponent());
    }

    private void appendAnimationSection(FormBuilder form) {
        form.addComponent(new TitledSeparator(text("neovide.section.animation")))
                .addLabeledComponent(text("neovide.animationLength"), animationLength.getComponent())
                .addTooltip(text("neovide.animationLength.tooltip"))
                .addLabeledComponent(text("neovide.shortAnimationLength"), shortAnimationLength.getComponent())
                .addLabeledComponent(text("neovide.afterimageLifetime"), afterimageLifetime.getComponent())
                .addLabeledComponent(text("neovide.disappearDelay"), disappearDelay.getComponent())
                .addLabeledComponent(text("neovide.fadeOutDuration"), fadeOutDuration.getComponent());
    }

    private void appendAdvancedSection(FormBuilder form) {
        form.addComponent(new TitledSeparator(text("neovide.section.advanced")))
                .addLabeledComponent(text("neovide.cursorWidth"), cursorWidth.getComponent())
                .addTooltip(text("neovide.cursorWidth.tooltip"))
                .addLabeledComponent(text("neovide.maxTrailDistance"), maxTrailDistance.getComponent())
                .addTooltip(text("neovide.maxTrailDistance.tooltip"))
                .addLabeledComponent(text("neovide.glowLayers"), glowLayers.getComponent());
    }

    private void wireListeners() {
        for (AbstractButton b : new AbstractButton[]{
                enabledBox, hideNativeBox, springRadio, afterimageRadio, followThemeBox, useShadowBox}) {
            b.addActionListener(e -> onChanged());
        }
        tailColorPanel.addActionListener(e -> onChanged());
        shadowColorPanel.addActionListener(e -> onChanged());
        for (ValueSlider slider : sliders) slider.onChange(this::onChanged);
    }

    JComponent getComponent() { return root; }
    JComponent getPreferredFocusedComponent() { return enabledBox; }

    void load(NeovideCursorState s) {
        base = s.copy();
        loading = true;
        try {
            enabledBox.setSelected(s.enabled);
            hideNativeBox.setSelected(s.hideNativeCaret);
            springRadio.setSelected(s.trailMode != NeovideTrailMode.AFTERIMAGE);
            afterimageRadio.setSelected(s.trailMode == NeovideTrailMode.AFTERIMAGE);
            followThemeBox.setSelected(s.followTheme);
            tailColorPanel.setSelectedColor(NeovideColors.opaqueRgb(s.tailColor));
            tailOpacity.set(s.tailOpacity);
            useShadowBox.setSelected(s.useShadow);
            shadowColorPanel.setSelectedColor(NeovideColors.opaqueRgb(s.shadowColor));
            glowOpacity.set(s.glowOpacity);
            glowSize.set(s.shadowBlurFactor);
            animationLength.set(s.animationLength);
            shortAnimationLength.set(s.shortAnimationLength);
            afterimageLifetime.set(s.afterimageLifetime);
            disappearDelay.set(s.cursorDisappearDelay);
            fadeOutDuration.set(s.cursorFadeOutDuration);
            cursorWidth.set(s.cursorWidth);
            maxTrailDistance.set(s.maxTrailDistanceFactor);
            glowLayers.set(s.glowLayers);
        } finally {
            loading = false;
        }
        onChanged();
    }

    NeovideCursorState save() {
        NeovideCursorState s = base.copy();
        s.enabled = enabledBox.isSelected();
        s.hideNativeCaret = hideNativeBox.isSelected();
        s.trailMode = afterimageRadio.isSelected() ? NeovideTrailMode.AFTERIMAGE : NeovideTrailMode.SPRING;
        s.followTheme = followThemeBox.isSelected();
        s.tailColor = saveColor(tailColorPanel, base.tailColor);
        s.tailOpacity = (float) tailOpacity.get(base.tailOpacity);
        s.useShadow = useShadowBox.isSelected();
        s.shadowColor = saveColor(shadowColorPanel, base.shadowColor);
        s.glowOpacity = (float) glowOpacity.get(base.glowOpacity);
        s.shadowBlurFactor = (float) glowSize.get(base.shadowBlurFactor);
        s.animationLength = (float) animationLength.get(base.animationLength);
        s.shortAnimationLength = (float) shortAnimationLength.get(base.shortAnimationLength);
        s.afterimageLifetime = (float) afterimageLifetime.get(base.afterimageLifetime);
        s.cursorDisappearDelay = (int) Math.round(disappearDelay.get(base.cursorDisappearDelay));
        s.cursorFadeOutDuration = (float) fadeOutDuration.get(base.cursorFadeOutDuration);
        s.cursorWidth = (float) cursorWidth.get(base.cursorWidth);
        s.maxTrailDistanceFactor = (float) maxTrailDistance.get(base.maxTrailDistanceFactor);
        s.glowLayers = (int) Math.round(glowLayers.get(base.glowLayers));
        return s;
    }

    private void onChanged() {
        if (loading) return;
        if (shortAnimationLength.tick() > animationLength.tick()) {
            shortAnimationLength.setTick(animationLength.tick());
            return;
        }
        updateEnabledStates();
        preview.update(save());
    }

    private void updateEnabledStates() {
        boolean spring = springRadio.isSelected();
        boolean glow = useShadowBox.isSelected();
        boolean customColor = !followThemeBox.isSelected();
        tailColorPanel.setEnabled(customColor);
        shadowColorPanel.setEnabled(glow && customColor);
        glowOpacity.setEnabled(glow);
        glowSize.setEnabled(glow);
        glowLayers.setEnabled(glow && spring);
        animationLength.setEnabled(spring);
        shortAnimationLength.setEnabled(spring);
        maxTrailDistance.setEnabled(spring);
        afterimageLifetime.setEnabled(!spring);
        boolean fade = spring && !hideNativeBox.isSelected();
        disappearDelay.setEnabled(fade);
        fadeOutDuration.setEnabled(fade);
    }

    private JPanel presetChips() {
        JPanel p = new JPanel(new FlowLayout(FlowLayout.LEFT, JBUI.scale(4), 0));
        for (String[] preset : PRESETS) {
            Color c = NeovideColors.opaqueRgb(preset[1]);
            p.add(new PresetChip(text(preset[0]) + "  " + preset[1], c, () -> applyPresetColor(c)));
        }
        return p;
    }

    private void applyPresetColor(Color c) {
        loading = true;
        try {
            followThemeBox.setSelected(false);
            tailColorPanel.setSelectedColor(c);
            shadowColorPanel.setSelectedColor(c);
        } finally {
            loading = false;
        }
        onChanged();
    }

    private static JPanel row(JComponent... items) {
        JPanel p = new JPanel(new FlowLayout(FlowLayout.LEFT, 0, 0));
        for (int i = 0; i < items.length; i++) {
            if (i > 0) p.add(Box.createHorizontalStrut(JBUI.scale(8)));
            p.add(items[i]);
        }
        return p;
    }

    private static String saveColor(ColorPanel panel, String original) {
        Color c = panel.getSelectedColor();
        int origRgb = NeovideColors.opaqueRgb(original).getRGB() & 0xFFFFFF;
        if (c == null || (c.getRGB() & 0xFFFFFF) == origRgb) return original;
        return String.format("#%06X", c.getRGB() & 0xFFFFFF);
    }

    @Override public void dispose() {}

    private static final class PresetChip extends JComponent {
        private final Color color;

        PresetChip(String tooltip, Color color, Runnable onClick) {
            this.color = color;
            setToolTipText(tooltip);
            setPreferredSize(new Dimension(JBUI.scale(18), JBUI.scale(18)));
            setCursor(Cursor.getPredefinedCursor(Cursor.HAND_CURSOR));
            addMouseListener(new MouseAdapter() {
                @Override public void mousePressed(MouseEvent e) { onClick.run(); }
            });
        }

        @Override
        protected void paintComponent(Graphics g) {
            Graphics2D g2 = (Graphics2D) g.create();
            try {
                g2.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
                int arc = JBUI.scale(5);
                g2.setColor(color);
                g2.fillRoundRect(1, 1, getWidth() - 2, getHeight() - 2, arc, arc);
                g2.setColor(JBColor.border());
                g2.drawRoundRect(1, 1, getWidth() - 3, getHeight() - 3, arc, arc);
            } finally {
                g2.dispose();
            }
        }
    }
}
