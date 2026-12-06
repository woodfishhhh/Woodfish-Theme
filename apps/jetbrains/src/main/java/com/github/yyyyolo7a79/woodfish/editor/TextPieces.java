package com.github.yyyyolo7a79.woodfish.editor;

import java.awt.*;
import java.awt.font.*;
import java.awt.geom.Point2D;
import java.util.*;

/** Draws text runs matching IntelliJ SimpleTextFragment / ComplexTextFragment layout rules. */
final class TextPieces {
    static final double GRID_TOLERANCE = 0.001;
    private static final int LAYOUT_FLAGS =
            Font.LAYOUT_LEFT_TO_RIGHT | Font.LAYOUT_NO_START_CONTEXT | Font.LAYOUT_NO_LIMIT_CONTEXT;

    private TextPieces() {}

    static boolean needsLayout(Font font, char[] chars, int from, int to) {
        return font.hasLayoutAttributes() || Font.textRequiresLayout(chars, from, to);
    }

    static boolean containsCjk(char[] chars, int from, int to) {
        for (int i = from; i < to; ) {
            char c = chars[i];
            if (c < 0x1100) {
                i++;
                continue;
            }
            int cp = Character.codePointAt(chars, i, to);
            var script = Character.UnicodeScript.of(cp);
            if (script == Character.UnicodeScript.HAN || script == Character.UnicodeScript.HIRAGANA
                    || script == Character.UnicodeScript.KATAKANA || script == Character.UnicodeScript.HANGUL
                    || script == Character.UnicodeScript.BOPOMOFO
                    || Character.UnicodeBlock.of(cp) == Character.UnicodeBlock.CJK_SYMBOLS_AND_PUNCTUATION
                    || Character.UnicodeBlock.of(cp) == Character.UnicodeBlock.HALFWIDTH_AND_FULLWIDTH_FORMS) {
                return true;
            }
            i += Character.charCount(cp);
        }
        return false;
    }

    static void drawRun(Graphics2D g, Font font, char[] chars, int from, int to, float x, float baseline) {
        g.setFont(font);
        int xi = (int) x, yi = (int) baseline;
        if (xi == x && yi == baseline) g.drawChars(chars, from, to - from, xi, yi);
        else g.drawString(new String(chars, from, to - from), x, baseline);
    }

    static GlyphVector layout(Font font, FontRenderContext frc, char[] chars, int from, int to, float[] cells) {
        GlyphVector vector = font.layoutGlyphVector(frc, chars, from, to, LAYOUT_FLAGS);
        if (cells != null) alignToGrid(vector, cells, from, to);
        return vector;
    }

    static void alignToGrid(GlyphVector vector, float[] cells, int from, int to) {
        int count = vector.getNumGlyphs();
        int[] indices = vector.getGlyphCharIndices(0, count, null);
        for (int i = 1; i < count; i++) if (indices[i] < indices[i - 1]) return;
        float[] xy = vector.getGlyphPositions(0, count + 1, null);
        double x = xy[0];
        for (int i = 0; i < count; ) {
            int next = i + 1;
            while (next < count && indices[next] == indices[i]) next++;
            int charEnd = next == count ? to : from + indices[next];
            double measured = 0;
            for (int c = from + indices[i]; c < charEnd; c++) measured += cells[c];
            double natural = xy[2 * next] - xy[2 * i];
            double advance = Math.abs(measured - natural) < GRID_TOLERANCE ? natural : measured;
            double shift = x - xy[2 * i] + Math.max(0, (advance - natural) / 2);
            for (int k = i; k < next; k++) vector.setGlyphPosition(k, new Point2D.Double(xy[2 * k] + shift, xy[2 * k + 1]));
            x += advance;
            i = next;
        }
        vector.setGlyphPosition(count, new Point2D.Double(x, xy[2 * count + 1]));
    }

    static void drawEach(Graphics2D g, Font font, char[] chars, float[] charX, int from, int to, float dx, float baseline) {
        g.setFont(font);
        for (int i = from; i < to; i++) g.drawString(String.valueOf(chars[i]), charX[i] + dx, baseline);
    }

    static final class GlyphCache {
        private static final int CAPACITY = 2048;
        private record Key(Font font, FontRenderContext frc, String text) {}
        private final Map<Key, GlyphVector> map = new LinkedHashMap<>(256, 0.75f, true) {
            @Override protected boolean removeEldestEntry(Map.Entry<Key, GlyphVector> eldest) { return size() > CAPACITY; }
        };

        GlyphVector get(Font font, FontRenderContext frc, char[] chars, int from, int to, float[] cells) {
            if (cells != null) return layout(font, frc, chars, from, to, cells);
            return map.computeIfAbsent(new Key(font, frc, new String(chars, from, to - from)),
                    k -> layout(font, frc, chars, from, to, null));
        }

        void clear() { map.clear(); }
    }
}
