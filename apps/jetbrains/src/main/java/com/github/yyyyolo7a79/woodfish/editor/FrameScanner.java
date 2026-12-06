package com.github.yyyyolo7a79.woodfish.editor;

import com.github.yyyyolo7a79.woodfish.core.color.TextClassifier;
import com.intellij.openapi.editor.*;
import com.intellij.openapi.editor.colors.FontPreferences;
import com.intellij.openapi.editor.ex.*;
import com.intellij.openapi.editor.impl.*;
import com.intellij.util.DocumentUtil;
import org.jetbrains.annotations.NotNull;

import java.awt.*;
import java.awt.font.FontRenderContext;
import java.awt.geom.*;
import java.text.Bidi;
import java.util.*;

/** Scans clip-covered visual lines into {@link PaintFrame} (EDT only). */
final class FrameScanner {
    static final int MAX_LINES = 400;
    static final int MAX_PIECES = 20_000;
    static final int LONG_LINE = 512;
    private static final int MAX_FONT_CHECKS = 256;

    private final EditorEx editor;
    private final PaintFrame frame = new PaintFrame();
    private final TokenRunCollector collector = new TokenRunCollector();
    private final RunMerger.Runs runs = new RunMerger.Runs();
    private final FontFallbackIterator fallback = new FontFallbackIterator();
    private final FontInfo[] primaryFonts = new FontInfo[4];
    private final Map<Font, Boolean> grayscaleSafe = new IdentityHashMap<>();
    private final Map<TokenRange, Boolean> longTokenPunctuation = new HashMap<>();

    private FontRenderContext frc, lastFrc, probeContext;
    private Object textAntialiasing;
    private FontPreferences preferences;
    private int foldCount, foldCursor, inlayCount, lineTop, windowStart, windowEnd, queryEnd;
    private int[] foldStart = new int[16], foldEnd = new int[16], inlayOffsets = new int[16];
    private long punctuationStamp;

    private record TokenRange(int start, int end) {}
    interface Span { void accept(int start, int end, int queryStart); }

    FrameScanner(@NotNull EditorEx editor) { this.editor = editor; }

    PaintFrame scan(@NotNull Graphics2D g, @NotNull Rectangle clip, int padUser, boolean selection) {
        if (frame.isSession(g, clip, padUser, selection)) return frame;
        frame.begin(g, clip, padUser, selection);
        try {
            fill(g, clip, padUser, selection);
        } catch (RuntimeException | Error e) {
            frame.end();
            throw e;
        } finally {
            collector.release();
            Arrays.fill(primaryFonts, null);
            frc = null;
            textAntialiasing = null;
            preferences = null;
        }
        return frame;
    }

    void endSession() { frame.end(); }

    void dispose() {
        frame.clearAll();
        longTokenPunctuation.clear();
        collector.release();
        grayscaleSafe.clear();
        lastFrc = probeContext = null;
    }

    private void fill(Graphics2D g, Rectangle clip, int padUser, boolean selection) {
        Document doc = editor.getDocument();
        long stamp = doc.getModificationStamp();
        if (stamp != punctuationStamp) {
            longTokenPunctuation.clear();
            punctuationStamp = stamp;
        }
        int length = doc.getTextLength();
        frame.lineHeight = editor.getLineHeight();
        frame.ascent = editor.getAscent();
        if (length == 0) return;

        int yFrom = Math.max(0, clip.y - padUser), yTo = clip.y + clip.height + padUser;
        int lastLine = editor.offsetToVisualLine(length, false);
        int first = editor.yToVisualLine(yFrom);
        int last = Math.min(lastLine, editor.yToVisualLine(Math.max(yFrom, yTo - 1)));
        if (first > last) return;
        last = Math.min(last, first + MAX_LINES - 1);

        int rangeStart = visualLineStart(first);
        int rangeEnd = last < lastLine ? visualLineStart(last + 1) : length;
        if (rangeEnd <= rangeStart) return;

        frc = g.getFontRenderContext();
        textAntialiasing = frc.getAntiAliasingHint();
        updateProbeContext();
        preferences = editor.getColorsScheme().getFontPreferences();
        collectFolds(rangeStart, rangeEnd);
        if (selection) collectSelection(rangeStart, rangeEnd);
        collectLines(first, last, rangeStart, rangeEnd, clip, padUser);
    }

    private void collectLines(int first, int last, int rangeStart, int rangeEnd, Rectangle clip, int padUser) {
        int lineStart = rangeStart;
        for (int visualLine = first; visualLine <= last; visualLine++) {
            int lineEnd = visualLine < last ? visualLineStart(visualLine + 1) : rangeEnd;
            int top = editor.visualLineToY(visualLine);
            int line = frame.addLine(top, lineStart);
            if (lineEnd > lineStart && frame.pieceCount < MAX_PIECES) scanLine(top, lineStart, lineEnd, clip, padUser);
            frame.endLine(line);
            lineStart = lineEnd;
        }
    }

    private int visualLineStart(int visualLine) {
        return editor.visualPositionToOffset(new VisualPosition(visualLine, 0));
    }

    private void collectFolds(int rangeStart, int rangeEnd) {
        foldCount = foldCursor = 0;
        FoldingModelEx folding = editor.getFoldingModel();
        FoldRegion[] collapsed = folding.fetchTopLevel();
        if (collapsed == null) return;
        int from = Math.max(0, folding.getLastCollapsedRegionBefore(rangeStart) + 1);
        for (int i = from; i < collapsed.length; i++) {
            FoldRegion r = collapsed[i];
            if (!r.isValid() || r.isExpanded() || r.getEndOffset() <= rangeStart) continue;
            if (r.getStartOffset() >= rangeEnd) break;
            if (foldCount == foldStart.length) {
                foldStart = Arrays.copyOf(foldStart, foldCount * 2);
                foldEnd = Arrays.copyOf(foldEnd, foldCount * 2);
            }
            foldStart[foldCount] = r.getStartOffset();
            foldEnd[foldCount++] = r.getEndOffset();
        }
    }

    private void collectInlays(int rangeStart, int rangeEnd) {
        inlayCount = 0;
        for (Inlay<?> inlay : editor.getInlayModel().getInlineElementsInRange(rangeStart, rangeEnd)) {
            if (inlayCount == inlayOffsets.length) inlayOffsets = Arrays.copyOf(inlayOffsets, inlayCount * 2);
            inlayOffsets[inlayCount++] = inlay.getOffset();
        }
        Arrays.sort(inlayOffsets, 0, inlayCount);
    }

    private void collectSelection(int rangeStart, int rangeEnd) {
        int[] starts = editor.getSelectionModel().getBlockSelectionStarts();
        int[] ends = editor.getSelectionModel().getBlockSelectionEnds();
        int n = Math.min(starts.length, ends.length), count = 0;
        long[] packed = new long[n];
        for (int i = 0; i < n; i++) {
            if (ends[i] > starts[i] && ends[i] > rangeStart && starts[i] < rangeEnd)
                packed[count++] = (long) starts[i] << 32 | ends[i];
        }
        Arrays.sort(packed, 0, count);
        for (int i = 0; i < count; i++) frame.addSelection((int) (packed[i] >>> 32), (int) packed[i]);
    }

    private void scanLine(int top, int lineStart, int lineEnd, Rectangle clip, int padUser) {
        lineTop = top;
        windowStart = lineStart;
        windowEnd = queryEnd = lineEnd;
        if (lineEnd - lineStart > LONG_LINE) {
            windowStart = Math.max(lineStart, offsetAtX(clip.x - padUser, top) - 1);
            windowEnd = Math.min(lineEnd, offsetAtX(clip.x + clip.width + padUser, top) + 2);
        }
        boolean soft = lineStart > 0 && editor.getSoftWrapModel().getSoftWrap(lineStart) != null;
        int queryStart = soft ? DocumentUtil.getPreviousCodePointOffset(editor.getDocument(), lineStart) : lineStart;
        while (foldCursor < foldCount && foldEnd[foldCursor] <= lineStart) foldCursor++;
        visibleSpans(lineStart, lineEnd, queryStart, foldStart, foldEnd, foldCursor, foldCount, this::scanVisible);
    }

    static void visibleSpans(int start, int end, int queryStart, int[] starts, int[] ends, int fold, int count, Span visit) {
        while (fold < count && starts[fold] < end) {
            if (starts[fold] > start) visit.accept(start, starts[fold], queryStart);
            start = Math.max(start, ends[fold++]);
            queryStart = start;
        }
        if (start < end) visit.accept(start, end, queryStart);
    }

    private void scanVisible(int spanStart, int spanEnd, int queryStart) {
        int start = Math.max(windowStart, spanStart), stop = Math.min(windowEnd, spanEnd);
        if (start >= stop || frame.charCount == PaintFrame.MAX_CHARS) return;
        int end = frame.appendVisible(editor.getDocument().getImmutableCharSequence(), start, stop);
        if (Bidi.requiresBidi(frame.chars, start - frame.textBase, end - frame.textBase)) return;
        collector.collect(editor, queryStart, queryEnd, spanStart, spanEnd, start, end, runs);
        collectInlays(runs.start[0], runs.end[runs.count - 1]);
        for (int r = 0; r < runs.count && frame.pieceCount < MAX_PIECES; r++) {
            if (runs.end[r] <= start || runs.start[r] >= end) continue;
            splitAtInlays(runs.start[r], runs.end[r], runs.foreground[r], runs.font[r]);
        }
    }

    private int offsetAtX(int x, int y) {
        return editor.visualPositionToOffset(editor.xyToVisualPosition(new Point2D.Double(Math.max(0, x), y)));
    }

    private void splitAtInlays(int start, int end, Color color, int fontType) {
        int i = Arrays.binarySearch(inlayOffsets, 0, inlayCount, start + 1);
        if (i < 0) i = -i - 1;
        int s = start;
        while (i < inlayCount && inlayOffsets[i] < end) {
            if (inlayOffsets[i] > s) {
                addToken(s, inlayOffsets[i], color, fontType);
                s = inlayOffsets[i];
            }
            i++;
        }
        addToken(s, end, color, fontType);
    }

    private void addToken(int start, int end, Color color, int fontType) {
        int base = frame.textBase, from = Math.max(start, windowStart), to = Math.min(end, base + frame.charCount);
        char[] chars = frame.chars;
        while (from < to && !isDrawable(chars[from - base])) from++;
        while (to > from && !isDrawable(chars[to - 1 - base])) to--;
        if (from >= to) return;
        CharSequence doc = editor.getDocument().getImmutableCharSequence();
        while (start < from && !isDrawable(doc.charAt(start))) start++;
        while (end > to && !isDrawable(doc.charAt(end - 1))) end--;

        FontInfo primary = primaryFont(fontType);
        FontMetrics m = primary.fontMetrics();
        float em = primary.getSize2D(), baseline = lineTop + frame.ascent;
        int token = frame.addToken(color, isPunctuationOnly(doc, start, end),
                baseline - m.getAscent() - 0.08f * em, baseline + m.getDescent() + 0.08f * em, em);
        for (int i = from; i < to && frame.pieceCount < MAX_PIECES; ) {
            while (i < to && !isDrawable(chars[i - base])) i += Character.isHighSurrogate(chars[i - base]) ? 2 : 1;
            int word = i;
            while (i < to && isDrawable(chars[i - base])) i++;
            if (i > word) addWord(word, Math.min(i, to), fontType, primary);
        }
        int firstPiece = frame.tokenPieceFrom[token];
        if (firstPiece == frame.pieceCount) {
            frame.endToken(token, 0, 0);
            return;
        }
        int lastPiece = frame.pieceCount - 1;
        frame.endToken(token, start < from ? xOf(start, true) : frame.pieceX[firstPiece],
                end > to ? xOf(end, false) : frame.pieceX[lastPiece] + frame.pieceWidth[lastPiece]);
    }

    private boolean isPunctuationOnly(CharSequence text, int start, int end) {
        if (end - start <= LONG_LINE) return TextClassifier.isPunctuationOnly(text, start, end);
        var range = new TokenRange(start, end);
        Boolean cached = longTokenPunctuation.get(range);
        if (cached != null) return cached;
        if (longTokenPunctuation.size() >= 64) longTokenPunctuation.clear();
        boolean result = TextClassifier.isPunctuationOnly(text, start, end);
        longTokenPunctuation.put(range, result);
        return result;
    }

    private void addWord(int start, int end, int fontType, FontInfo primary) {
        int base = frame.textBase;
        char[] chars = frame.chars;
        boolean ascii = true;
        for (int i = start; i < end; i++) {
            if (chars[i - base] >= 0x80) {
                ascii = false;
                break;
            }
        }
        if (ascii) {
            addPiece(start, end, primary);
            return;
        }
        fallback.setPreferredFonts(preferences).setFontStyle(fontType).setFontRenderContext(frc);
        fallback.start(chars, start - base, end - base);
        while (!fallback.atEnd()) {
            addPiece(base + fallback.getStart(), base + fallback.getEnd(), fallback.getFontInfo());
            fallback.advance();
        }
    }

    private void addPiece(int start, int end, FontInfo font) {
        Point2D first = editor.offsetToPoint2D(start, true, false), last = editor.offsetToPoint2D(end, false, true);
        if ((int) first.getY() != lineTop || (int) last.getY() != lineTop) return;
        float x = (float) first.getX(), actualWidth = (float) last.getX() - x;
        if (actualWidth <= 0) return;
        int base = frame.textBase, from = start - base, to = end - base;
        for (int i = from; i < to; i++) frame.charCell[i] = font.charWidth2D(frame.chars[i]);
        int fit = EditorGrid.fit(from, to, x, frame.charX, frame.charCell, idx -> xOf(base + idx, false));
        if (fit < 0) return;
        boolean adjusted = fit > 0;
        int piece = frame.addPiece(from, to, x, actualWidth, frame.fontIndex(font.getFont()), frame.selectionState(start, end));
        frame.pieceNativeRisk[piece] = nativeRisk(frame.pieceCjk[piece], font.getFont());
        frame.pieceGridAligned[piece] = adjusted;
        frame.hasMeasuredCells |= adjusted;
    }

    private boolean nativeRisk(boolean cjk, Font font) {
        if (NativeGlyphs.isGrayscale(textAntialiasing)) return false;
        if (cjk || probeContext == null) return true;
        Boolean safe = grayscaleSafe.get(font);
        if (safe == null) {
            if (grayscaleSafe.size() >= MAX_FONT_CHECKS) grayscaleSafe.clear();
            safe = NativeGlyphs.grayscaleMatches(font, probeContext);
            grayscaleSafe.put(font, safe);
        }
        return !safe;
    }

    private void updateProbeContext() {
        if (frc.equals(lastFrc)) return;
        lastFrc = frc;
        grayscaleSafe.clear();
        AffineTransform t = frc.getTransform();
        try {
            probeContext = new FontRenderContext(new AffineTransform(t.getScaleX(), t.getShearY(),
                    t.getShearX(), t.getScaleY(), 0, 0), textAntialiasing, frc.getFractionalMetricsHint());
        } catch (IllegalArgumentException e) { probeContext = null; }
    }

    private float xOf(int offset, boolean leanForward) {
        return (float) editor.offsetToPoint2D(offset, leanForward, !leanForward).getX();
    }

    private FontInfo primaryFont(int fontType) {
        int style = fontType & 3;
        FontInfo info = primaryFonts[style];
        if (info == null) primaryFonts[style] = info = ComplementaryFontsRegistry.getFontAbleToDisplay('a', style, preferences, frc);
        return info;
    }

    static boolean isDrawable(char c) {
        if (c <= ' ' || c == '\u007F') return false;
        if (c < 0x80) return true;
        return c > '\u009F' && !Character.isSurrogate(c) && !Character.isSpaceChar(c) && Character.getType(c) != Character.FORMAT;
    }
}
