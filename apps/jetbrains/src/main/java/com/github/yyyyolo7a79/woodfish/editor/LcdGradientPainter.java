package com.github.yyyyolo7a79.woodfish.editor;

import com.github.yyyyolo7a79.woodfish.core.color.CssGradient;

import java.awt.*;
import java.awt.font.*;
import java.awt.geom.AffineTransform;
import java.util.List;

/** Approximates gradients with clipped solid-color passes to preserve LCD subpixel text (EDT only). */
final class LcdGradientPainter {
    static final double MAX_STEP = 1.0 / 12;
    static final int MAX_GLYPH_SLICES = 3, MAX_BANDS = 4, MAX_TILES = 16;
    private static final double MINUS_INF = Double.NEGATIVE_INFINITY, PLUS_INF = Double.POSITIVE_INFINITY;
    private static final int DEVICE_FAR = 1 << 28;
    private static final AffineTransform IDENTITY = new AffineTransform();

    private Graphics2D g;
    private AffineTransform user;
    private List<Color> stops;
    private double x0, y0, x1, y1, bandTop, bandBottom;
    private int bands, lastArgb, from, to;
    private Color lastColor;
    private Font font;
    private char[] chars;
    private float drawX, drawY;
    private GlyphVector vector;

    static int divisions(double span, int max) {
        return !(span > MAX_STEP) ? 1 : (int) Math.min(max, Math.ceil(span / MAX_STEP));
    }

    void paint(Graphics2D g, PaintFrame f, int token, int piece, double[] ends, List<Color> stops,
               int boxX, int boxY, float baseline, FontRenderContext frc, TextPieces.GlyphCache glyphs) {
        double lenSq = (ends[2] - ends[0]) * (ends[2] - ends[0]) + (ends[3] - ends[1]) * (ends[3] - ends[1]);
        if (!(lenSq > 0)) return;
        this.g = g;
        this.user = g.getTransform();
        this.stops = stops;
        x0 = ends[0];
        y0 = ends[1];
        x1 = ends[2];
        y1 = ends[3];
        double perX = Math.abs(x1 - x0) / lenSq, perY = Math.abs(y1 - y0) / lenSq;
        bandTop = f.tokenTop[token] - boxY;
        bandBottom = f.tokenBottom[token] - boxY;
        bands = divisions(perY * (bandBottom - bandTop), MAX_BANDS);
        lastColor = null;

        Paint saved = g.getPaint();
        font = f.fonts[f.pieceFont[piece]];
        chars = f.chars;
        drawY = baseline - boxY;
        try {
            paintGlyphs(f, piece, boxX, perX, frc, glyphs);
        } finally {
            g.setPaint(saved);
            clearFrame();
        }
    }

    private void clearFrame() {
        vector = null;
        chars = null;
        font = null;
        lastColor = null;
        g = null;
        stops = null;
        user = null;
    }

    private void paintGlyphs(PaintFrame f, int piece, int boxX, double perX, FontRenderContext frc,
                             TextPieces.GlyphCache glyphs) {
        int start = f.pieceFrom[piece], end = f.pieceTo[piece];
        double left = f.pieceX[piece] - boxX, right = left + f.pieceWidth[piece];
        boolean partial = f.pieceSelection[piece] == PaintFrame.SELECTION_PARTIAL;
        if (TextPieces.needsLayout(font, chars, start, end)) {
            if (partial) return;
            vector = glyphs.get(font, frc, chars, start, end, f.pieceGridAligned[piece] ? f.charCell : null);
            drawX = (float) left;
            paintColumns(left, right, divisions(perX * (right - left), MAX_TILES));
            return;
        }
        vector = null;
        if (!partial && !f.pieceGridAligned[piece] && divisions(perX * (right - left), 2) == 1) {
            setChars(start, end, (float) left);
            paintColumns(left, right, 1);
            return;
        }
        int slices = divisions(perX * (right - left) / Math.max(1, end - start), MAX_GLYPH_SLICES);
        for (int i = start; i < end; i++) {
            if (partial && f.selectionState(f.pieceBase[piece] + i, f.pieceBase[piece] + i + 1) == PaintFrame.SELECTION_FULL) continue;
            double charLeft = f.charX[i] - boxX, charRight = i + 1 < end ? f.charX[i + 1] - boxX : right;
            setChars(i, i + 1, (float) charLeft);
            paintColumns(charLeft, charRight, slices);
        }
    }

    private void paintColumns(double left, double right, int n) {
        for (int c = 0; c < n; c++) {
            double a = left + (right - left) * c / n, b = c + 1 == n ? right : left + (right - left) * (c + 1) / n;
            double cx = (a + b) / 2, clipL = c == 0 ? MINUS_INF : a, clipR = c + 1 == n ? PLUS_INF : b;
            for (int r = 0; r < bands; r++) {
                double top = bandTop + (bandBottom - bandTop) * r / bands;
                double bot = r + 1 == bands ? bandBottom : bandTop + (bandBottom - bandTop) * (r + 1) / bands;
                cell(clipL, r == 0 ? MINUS_INF : top, clipR, r + 1 == bands ? PLUS_INF : bot, cx, (top + bot) / 2);
            }
        }
    }

    private void cell(double left, double top, double right, double bottom, double cx, double cy) {
        int argb = CssGradient.colorAt(stops, CssGradient.positionAt(x0, y0, x1, y1, cx, cy));
        if (lastColor == null || argb != lastArgb) {
            lastArgb = argb;
            lastColor = new Color(argb, true);
        }
        if (left == MINUS_INF && right == PLUS_INF && top == MINUS_INF && bottom == PLUS_INF) {
            g.setColor(lastColor);
            drawContent(g);
            return;
        }
        int dx0 = deviceCoord(left, user.getScaleX(), user.getTranslateX());
        int dx1 = deviceCoord(right, user.getScaleX(), user.getTranslateX());
        int dy0 = deviceCoord(top, user.getScaleY(), user.getTranslateY());
        int dy1 = deviceCoord(bottom, user.getScaleY(), user.getTranslateY());
        if (dx1 <= dx0 || dy1 <= dy0) return;
        Graphics2D sub = (Graphics2D) g.create();
        try {
            sub.setTransform(IDENTITY);
            sub.clipRect(dx0, dy0, dx1 - dx0, dy1 - dy0);
            sub.setTransform(user);
            sub.setColor(lastColor);
            drawContent(sub);
        } finally { sub.dispose(); }
    }

    private static int deviceCoord(double v, double scale, double translate) {
        return v == MINUS_INF ? -DEVICE_FAR : v == PLUS_INF ? DEVICE_FAR : (int) Math.floor(scale * v + translate + 0.5);
    }

    private void setChars(int from, int to, float x) {
        this.from = from;
        this.to = to;
        this.drawX = x;
    }

    private void drawContent(Graphics2D target) {
        if (vector != null) target.drawGlyphVector(vector, drawX, drawY);
        else TextPieces.drawRun(target, font, chars, from, to, drawX, drawY);
    }
}
