package com.github.yyyyolo7a79.woodfish.editor;

import com.github.yyyyolo7a79.woodfish.core.color.AnchorHue;
import com.intellij.openapi.editor.DefaultLanguageHighlighterColors;
import com.intellij.openapi.editor.colors.*;
import com.intellij.openapi.editor.markup.TextAttributes;
import com.intellij.util.ui.JBUI;
import org.jetbrains.annotations.NotNull;

import java.awt.Color;
import java.util.*;

/** Resolves the neutral-token anchor hue from weighted syntax colors in the active color scheme. */
final class AnchorHueResolver {
    private record Source(TextAttributesKey key, double weight) {}

    private static final List<Source> SOURCES = List.of(
            new Source(DefaultLanguageHighlighterColors.IDENTIFIER, 20),
            new Source(DefaultLanguageHighlighterColors.KEYWORD, 14),
            new Source(DefaultLanguageHighlighterColors.FUNCTION_CALL, 10),
            new Source(DefaultLanguageHighlighterColors.LOCAL_VARIABLE, 8),
            new Source(DefaultLanguageHighlighterColors.STRING, 8),
            new Source(DefaultLanguageHighlighterColors.CLASS_REFERENCE, 6),
            new Source(DefaultLanguageHighlighterColors.INSTANCE_FIELD, 6),
            new Source(DefaultLanguageHighlighterColors.PARAMETER, 5),
            new Source(DefaultLanguageHighlighterColors.INSTANCE_METHOD, 4),
            new Source(DefaultLanguageHighlighterColors.NUMBER, 4),
            new Source(DefaultLanguageHighlighterColors.MARKUP_TAG, 4),
            new Source(DefaultLanguageHighlighterColors.FUNCTION_DECLARATION, 3),
            new Source(DefaultLanguageHighlighterColors.CONSTANT, 3),
            new Source(DefaultLanguageHighlighterColors.MARKUP_ATTRIBUTE, 3),
            new Source(DefaultLanguageHighlighterColors.CLASS_NAME, 2),
            new Source(DefaultLanguageHighlighterColors.STATIC_FIELD, 2),
            new Source(DefaultLanguageHighlighterColors.STATIC_METHOD, 2),
            new Source(DefaultLanguageHighlighterColors.METADATA, 2),
            new Source(DefaultLanguageHighlighterColors.PREDEFINED_SYMBOL, 2),
            new Source(DefaultLanguageHighlighterColors.GLOBAL_VARIABLE, 1));

    private AnchorHueResolver() {}

    static double resolve(@NotNull EditorColorsScheme scheme) {
        Color defaultFg = scheme.getDefaultForeground();
        List<AnchorHue.WeightedColor> candidates = new ArrayList<>(SOURCES.size());
        for (Source s : SOURCES) {
            TextAttributes a = scheme.getAttributes(s.key());
            Color fg = a == null ? null : a.getForegroundColor();
            candidates.add(new AnchorHue.WeightedColor(fg != null ? fg : defaultFg, s.weight()));
        }
        return AnchorHue.resolve(candidates, List.of(JBUI.CurrentTheme.Focus.focusColor(), JBUI.CurrentTheme.Link.Foreground.ENABLED));
    }
}
