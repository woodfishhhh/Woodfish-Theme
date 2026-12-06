package com.github.yyyyolo7a79.woodfish.editor;

import com.github.yyyyolo7a79.woodfish.core.color.*;
import com.github.yyyyolo7a79.woodfish.settings.EffectSettings;
import com.intellij.openapi.editor.Editor;
import com.intellij.openapi.editor.markup.*;
import org.jetbrains.annotations.NotNull;

import java.awt.*;
import java.awt.font.FontRenderContext;
import java.awt.geom.*;
import java.util.*;
import java.util.List;

/** Foreground gradient pass painted after editor text (equivalent to background-clip: text). */
final class GradientRenderer implements CustomHighlighterRenderer {
    private static final int PAINT_CACHE_CAPACITY = 512;

    private record PaintKey(List<Color> stops, double angle, int width4, int height4) {}
    private record DrawPass(Graphics2D graphics, AffineTransform transform, FontRenderContext frc,
                            Rectangle clip, PaintFrame frame, EffectSettings settings) {}

    private final SyntaxEffects effects;
    private final TextPieces.GlyphCache glyphs = new TextPieces.GlyphCache();
    private final LcdGradientPainter solid = new LcdGradientPainter();
    private final Map<PaintKey, LinearGradientPaint> paints = new LinkedHashMap<>(256, 0.75f, true) {
        @Override protected boolean removeEldestEntry(Map.Entry<PaintKey, LinearGradientPaint> eldest) {
            return size() > PAINT_CACHE_CAPACITY;
        }
    };

    GradientRenderer(SyntaxEffects effects) { this.effects = effects; }

    @Override public CustomHighlighterOrder getOrder() { return CustomHighlighterOrder.AFTER_TEXT; }

    @Override public void paint(@NotNull Editor editor, @NotNull RangeHighlighter highlighter, @NotNull Graphics g) {
        EffectSettings settings = effects.settings();
        if (!settings.gradientActive() || effects.isDisabled() || !(g instanceof Graphics2D g2)) return;
        try {
            paintGradient(g2, settings);
            effects.renderSucceeded();
        } catch (Throwable t) {
            effects.renderFailed(t, "渐变");
        } finally {
            effects.scanner().endSession();
        }
    }

    void clearCaches() {
        paints.clear();
        glyphs.clear();
    }

    private void paintGradient(Graphics2D graphics, EffectSettings settings) {
        Rectangle clip = effects.clipOf(graphics);
        if (clip == null) return;
        PaintFrame frame = effects.scanner().scan(graphics, clip, 0, effects.skipSelectedText());
        if (frame.pieceCount == 0) return;
        Graphics2D g = (Graphics2D) graphics.create();
        try {
            var pass = new DrawPass(g, g.getTransform(), g.getFontRenderContext(), clip, frame, settings);
            for (int line = 0; line < frame.lineCount; line++) {
                int top = frame.lineTop[line];
                if (top >= clip.y + clip.height || top + frame.lineHeight <= clip.y) continue;
                for (int token = frame.lineTokenFrom[line]; token < frame.lineTokenTo[line]; token++) {
                    paintToken(pass, token, top + frame.ascent);
                }
            }
        } finally { g.dispose(); }
    }

    private void paintToken(DrawPass pass, int token, float baseline) {
        PaintFrame f = pass.frame();
        float margin = f.tokenEm[token], left = pass.clip().x - margin, right = pass.clip().x + pass.clip().width + margin;
        if (f.tokenX1[token] < left || f.tokenX0[token] > right) return;
        TokenColors colors = effects.deriver().derive(f.tokenColor[token], f.tokenPunctuation[token]);
        if (colors.solidBase()) return;
        float pad = 0.12f * margin;
        int boxX = (int) Math.floor(f.tokenX0[token] - pad), boxY = (int) Math.floor(f.tokenTop[token]);
        double angle = colors.angle() < 0 ? pass.settings().angle() : colors.angle();
        LinearGradientPaint paint = paint(colors, f.tokenX1[token] + pad - boxX, f.tokenBottom[token] - boxY, angle);
        if (paint == null) return;
        Graphics2D g = pass.graphics();
        g.setTransform(pass.transform());
        g.translate(boxX, boxY);
        g.setPaint(paint);
        for (int p = f.tokenPieceFrom[token]; p < f.tokenPieceTo[token]; p++) {
            if (f.pieceX[p] > right || f.pieceX[p] + f.pieceWidth[p] < left) continue;
            if (f.pieceSelection[p] == PaintFrame.SELECTION_FULL) continue;
            if (f.pieceCjk[p] && !pass.settings().cjkGradientEnabled()) continue;
            paintPiece(pass, token, p, paint, colors, margin, boxX, boxY, baseline);
        }
    }

    private void paintPiece(DrawPass pass, int token, int p, LinearGradientPaint paint, TokenColors colors,
                            float margin, int boxX, int boxY, float baseline) {
        PaintFrame f = pass.frame();
        if (f.pieceNativeRisk[p]) {
            if (pass.transform().getShearX() == 0 && pass.transform().getShearY() == 0) {
                solid.paint(pass.graphics(), f, token, p, endpoints(paint), colors.stops(), boxX, boxY, baseline, pass.frc(), glyphs);
            }
            return;
        }
        Font font = f.fonts[f.pieceFont[p]];
        if (f.pieceSelection[p] == PaintFrame.SELECTION_NONE) {
            drawPiece(pass.graphics(), f, p, font, boxX, boxY, baseline, pass.frc());
        } else {
            drawUnselected(pass.graphics(), f, p, 2 * margin, font, boxX, boxY, baseline, pass.frc());
        }
    }

    private void drawUnselected(Graphics2D g, PaintFrame f, int piece, float margin, Font font, int boxX, int boxY,
                                float baseline, FontRenderContext frc) {
        int start = f.pieceBase[piece] + f.pieceFrom[piece], end = f.pieceBase[piece] + f.pieceTo[piece], cursor = start;
        for (int s = 0; s < f.selectionCount && cursor < end; s++) {
            if (f.selectionEnd[s] <= cursor) continue;
            if (f.selectionStart[s] > cursor) {
                drawClipped(g, f, piece, font, cursor, Math.min(f.selectionStart[s], end), start, end, margin, boxX, boxY, baseline, frc);
            }
            cursor = Math.max(cursor, f.selectionEnd[s]);
        }
        if (cursor < end) drawClipped(g, f, piece, font, cursor, end, start, end, margin, boxX, boxY, baseline, frc);
    }

    private void drawClipped(Graphics2D g, PaintFrame f, int piece, Font font, int from, int to,
                             int pieceStart, int pieceEnd, float margin, int boxX, int boxY,
                             float baseline, FontRenderContext frc) {
        Editor editor = effects.editor();
        double x0 = from == pieceStart ? f.pieceX[piece] - margin : editor.offsetToPoint2D(from, true, false).getX();
        double x1 = to == pieceEnd ? f.pieceX[piece] + f.pieceWidth[piece] + margin : editor.offsetToPoint2D(to, false, true).getX();
        Graphics2D sub = (Graphics2D) g.create();
        try {
            sub.clip(new Rectangle2D.Double(x0 - boxX, -f.lineHeight, x1 - x0, 4.0 * f.lineHeight));
            drawPiece(sub, f, piece, font, boxX, boxY, baseline, frc);
        } finally { sub.dispose(); }
    }

    private void drawPiece(Graphics2D g, PaintFrame f, int piece, Font font, int boxX, int boxY, float baseline,
                           FontRenderContext frc) {
        int from = f.pieceFrom[piece], to = f.pieceTo[piece];
        if (TextPieces.needsLayout(font, f.chars, from, to)) {
            g.drawGlyphVector(glyphs.get(font, frc, f.chars, from, to, f.pieceGridAligned[piece] ? f.charCell : null),
                    f.pieceX[piece] - boxX, baseline - boxY);
        } else if (f.pieceGridAligned[piece]) {
            TextPieces.drawEach(g, font, f.chars, f.charX, from, to, -boxX, baseline - boxY);
        } else {
            TextPieces.drawRun(g, font, f.chars, from, to, f.pieceX[piece] - boxX, baseline - boxY);
        }
    }

    private static double[] endpoints(LinearGradientPaint paint) {
        return new double[] {paint.getStartPoint().getX(), paint.getStartPoint().getY(),
                paint.getEndPoint().getX(), paint.getEndPoint().getY()};
    }

    private LinearGradientPaint paint(TokenColors colors, float width, float height, double angle) {
        var key = new PaintKey(colors.stops(), angle, Math.round(width * 4), Math.round(height * 4));
        if (paints.containsKey(key)) return paints.get(key);
        double[] e = CssGradient.endpoints(0, 0, key.width4() / 4.0, key.height4() / 4.0, angle);
        LinearGradientPaint paint = null;
        double length = Math.hypot(e[2] - e[0], e[3] - e[1]);
        if (Double.isFinite(length) && length > 1e-3) {
            Color[] stops = colors.stops().toArray(Color[]::new);
            float[] fractions = new float[stops.length];
            for (int i = 0; i < stops.length; i++) fractions[i] = (float) i / (stops.length - 1);
            paint = new LinearGradientPaint((float) e[0], (float) e[1], (float) e[2], (float) e[3], fractions, stops,
                    MultipleGradientPaint.CycleMethod.NO_CYCLE);
        }
        paints.put(key, paint);
        return paint;
    }
}
