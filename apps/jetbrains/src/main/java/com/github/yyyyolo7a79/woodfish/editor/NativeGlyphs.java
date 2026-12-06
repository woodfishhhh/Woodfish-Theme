package com.github.yyyyolo7a79.woodfish.editor;

import java.awt.*;
import java.awt.font.*;
import java.io.File;
import java.util.*;

/** Checks whether a font can safely be repainted via Java2D grayscale glyph cache under LCD editors. */
final class NativeGlyphs {
    private static final String PROBE = "HamburgefonstivMW0123456789";
    private static final double TOLERANCE = 0.01;

    private NativeGlyphs() {}

    static boolean isGrayscale(Object textAntialiasing) { return textAntialiasing == RenderingHints.VALUE_TEXT_ANTIALIAS_ON; }
    static boolean isBundledFamily(Font font) { return Bundled.FAMILIES.contains(font.getFamily(Locale.ROOT)); }

    static boolean grayscaleMatches(Font font, FontRenderContext editor) {
        if (isGrayscale(editor.getAntiAliasingHint())) return true;
        if (!isBundledFamily(font)) return false;
        var gray = new FontRenderContext(editor.getTransform(), RenderingHints.VALUE_TEXT_ANTIALIAS_ON, editor.getFractionalMetricsHint());
        GlyphVector a = font.createGlyphVector(editor, PROBE), b = font.createGlyphVector(gray, PROBE);
        for (int i = 1; i <= PROBE.length(); i++) {
            if (Math.abs(a.getGlyphPosition(i).getX() - b.getGlyphPosition(i).getX()) > TOLERANCE) return false;
        }
        return true;
    }

    private static final class Bundled {
        static final Set<String> FAMILIES = scan();
        private static Set<String> scan() {
            File[] files = new File(System.getProperty("java.home", ""), "lib/fonts").listFiles();
            if (files == null) return Set.of();
            Set<String> families = new HashSet<>();
            for (File f : files) {
                String name = f.getName().toLowerCase(Locale.ROOT);
                if (!name.endsWith(".ttf") && !name.endsWith(".otf")) continue;
                try { families.add(Font.createFont(Font.TRUETYPE_FONT, f).getFamily(Locale.ROOT)); }
                catch (Exception | LinkageError ignored) {}
            }
            return Set.copyOf(families);
        }
    }
}
