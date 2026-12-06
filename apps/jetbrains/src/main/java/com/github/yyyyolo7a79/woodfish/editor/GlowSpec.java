package com.github.yyyyolo7a79.woodfish.editor;

import com.github.yyyyolo7a79.woodfish.core.color.*;

import java.awt.Font;
import java.util.Arrays;

/** Immutable per-visual-line glow input used as both cache key and off-EDT rasterization job. */
final class GlowSpec {
    final GlowParams params;
    final int lineHeight, ascent;
    final char[] text;
    final int[] pieceEnd, font, near, mid, far;
    final float[] x, width, glyphX, cells;
    final Font[] fonts;
    final boolean[] punctuation, nativeRisk, gridAligned;
    final float minX, maxX;
    private final int hash;

    private GlowSpec(PaintFrame frame, int line, GlowParams params, TokenColorDeriver deriver,
                     boolean includeCjk, int pieces, int chars) {
        this.params = params;
        lineHeight = frame.lineHeight;
        ascent = frame.ascent;
        text = new char[chars];
        glyphX = new float[chars];
        pieceEnd = new int[pieces];
        x = new float[pieces];
        width = new float[pieces];
        font = new int[pieces];
        near = new int[pieces];
        mid = new int[pieces];
        far = new int[pieces];
        punctuation = new boolean[pieces];
        nativeRisk = new boolean[pieces];
        gridAligned = new boolean[pieces];
        cells = frame.gridCells() == null ? null : new float[chars];
        fonts = copyTokens(frame, line, deriver, includeCjk);
        float lo = Float.POSITIVE_INFINITY, hi = Float.NEGATIVE_INFINITY;
        for (int i = 0; i < x.length; i++) {
            lo = Math.min(lo, x[i]);
            hi = Math.max(hi, x[i] + width[i]);
        }
        minX = lo;
        maxX = hi;
        hash = computeHash();
    }

    static GlowSpec create(PaintFrame f, int line, GlowParams params, TokenColorDeriver deriver, boolean includeCjk) {
        int start = f.lineTokenFrom[line], end = f.lineTokenTo[line];
        if (start == end) return null;
        int pieces = 0, chars = 0;
        for (int p = f.tokenPieceFrom[start]; p < f.tokenPieceTo[end - 1]; p++) {
            if (!includeCjk && f.pieceCjk[p]) continue;
            pieces++;
            chars += f.pieceTo[p] - f.pieceFrom[p];
        }
        return pieces == 0 ? null : new GlowSpec(f, line, params, deriver, includeCjk, pieces, chars);
    }

    private Font[] copyTokens(PaintFrame f, int line, TokenColorDeriver deriver, boolean includeCjk) {
        Font[] table = new Font[Math.min(f.fontCount, pieceEnd.length)];
        int used = 0, i = 0;
        for (int t = f.lineTokenFrom[line]; t < f.lineTokenTo[line]; t++) {
            TokenColors colors = deriver.derive(f.tokenColor[t], f.tokenPunctuation[t]);
            int outer = params.classic() && !params.light() ? colors.base().getRGB() : colors.glowFar().getRGB();
            for (int p = f.tokenPieceFrom[t]; p < f.tokenPieceTo[t]; p++) {
                if (!includeCjk && f.pieceCjk[p]) continue;
                Font typeface = f.fonts[f.pieceFont[p]];
                int slot = 0;
                while (slot < used && table[slot] != typeface) slot++;
                if (slot == used) table[used++] = typeface;
                font[i] = slot;
                near[i] = colors.glowNear().getRGB();
                mid[i] = colors.glowMid().getRGB();
                far[i] = outer;
                punctuation[i] = f.tokenPunctuation[t];
                copyPiece(f, p, i++);
            }
        }
        return Arrays.copyOf(table, used);
    }

    private void copyPiece(PaintFrame f, int p, int i) {
        int cursor = i == 0 ? 0 : pieceEnd[i - 1], from = f.pieceFrom[p], len = f.pieceTo[p] - from;
        System.arraycopy(f.chars, from, text, cursor, len);
        System.arraycopy(f.charX, from, glyphX, cursor, len);
        if (cells != null) System.arraycopy(f.charCell, from, cells, cursor, len);
        pieceEnd[i] = cursor + len;
        x[i] = f.pieceX[p];
        width[i] = f.pieceWidth[p];
        nativeRisk[i] = f.pieceNativeRisk[p];
        gridAligned[i] = f.pieceGridAligned[p];
    }

    int pieceCount() { return pieceEnd.length; }
    int pieceStart(int piece) { return piece == 0 ? 0 : pieceEnd[piece - 1]; }
    long approximateBytes() { return 160L + text.length * (cells != null ? 10L : 6L) + pieceEnd.length * 35L + fonts.length * 8L; }

    private int computeHash() {
        int h = params.hashCode();
        h = 31 * h + lineHeight;
        h = 31 * h + ascent;
        h = 31 * h + Arrays.hashCode(text);
        h = 31 * h + Arrays.hashCode(pieceEnd);
        h = 31 * h + Arrays.hashCode(x);
        h = 31 * h + Arrays.hashCode(width);
        for (int f : font) h = 31 * h + fonts[f].hashCode();
        h = 31 * h + Arrays.hashCode(near);
        h = 31 * h + Arrays.hashCode(mid);
        h = 31 * h + Arrays.hashCode(far);
        h = 31 * h + Arrays.hashCode(punctuation);
        h = 31 * h + Arrays.hashCode(glyphX);
        h = 31 * h + Arrays.hashCode(nativeRisk);
        h = 31 * h + Arrays.hashCode(cells);
        return 31 * h + Arrays.hashCode(gridAligned);
    }

    @Override public int hashCode() { return hash; }

    @Override public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof GlowSpec other) || hash != other.hash) return false;
        if (lineHeight != other.lineHeight || ascent != other.ascent || !params.equals(other.params)
                || !Arrays.equals(text, other.text) || !Arrays.equals(pieceEnd, other.pieceEnd)
                || !Arrays.equals(x, other.x) || !Arrays.equals(width, other.width)
                || !Arrays.equals(near, other.near) || !Arrays.equals(mid, other.mid)
                || !Arrays.equals(far, other.far) || !Arrays.equals(punctuation, other.punctuation)
                || !Arrays.equals(glyphX, other.glyphX) || !Arrays.equals(nativeRisk, other.nativeRisk)
                || !Arrays.equals(cells, other.cells) || !Arrays.equals(gridAligned, other.gridAligned)) {
            return false;
        }
        for (int i = 0; i < font.length; i++) if (!fonts[font[i]].equals(other.fonts[other.font[i]])) return false;
        return true;
    }
}
