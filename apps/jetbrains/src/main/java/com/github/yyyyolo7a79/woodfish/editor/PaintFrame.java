package com.github.yyyyolo7a79.woodfish.editor;

import com.intellij.util.text.CharArrayUtil;

import java.awt.*;
import java.util.Arrays;

/** Reusable per-paint layout snapshot (visual lines -> tokens -> pieces) shared by glow and gradient passes on EDT. */
final class PaintFrame {
    static final byte SELECTION_NONE = 0, SELECTION_PARTIAL = 1, SELECTION_FULL = 2;
    static final int MAX_CHARS = 65536;

    Object session;
    final Rectangle clip = new Rectangle();
    int padUser, lineHeight, ascent, textBase, charCount, lineCount, tokenCount, pieceCount, fontCount, selectionCount;
    boolean collectedSelection, hasMeasuredCells;

    char[] chars = new char[4096];
    float[] charX = new float[4096], charCell = new float[4096];

    int[] lineTop = new int[64], lineStart = new int[64], lineTokenFrom = new int[64], lineTokenTo = new int[64];

    Color[] tokenColor = new Color[256];
    boolean[] tokenPunctuation = new boolean[256];
    float[] tokenX0 = new float[256], tokenX1 = new float[256], tokenTop = new float[256], tokenBottom = new float[256], tokenEm = new float[256];
    int[] tokenPieceFrom = new int[256], tokenPieceTo = new int[256];

    int[] pieceBase = new int[512], pieceFrom = new int[512], pieceTo = new int[512], pieceFont = new int[512];
    float[] pieceX = new float[512], pieceWidth = new float[512];
    byte[] pieceSelection = new byte[512];
    boolean[] pieceCjk = new boolean[512], pieceNativeRisk = new boolean[512], pieceGridAligned = new boolean[512];

    Font[] fonts = new Font[8];
    int[] selectionStart = new int[8], selectionEnd = new int[8];

    boolean isSession(Object graphics, Rectangle clipBounds, int requiredPad, boolean needSelection) {
        return session == graphics && clip.equals(clipBounds) && padUser >= requiredPad
                && (collectedSelection || !needSelection);
    }

    void begin(Object graphics, Rectangle clipBounds, int pad, boolean selection) {
        session = graphics;
        clip.setBounds(clipBounds);
        padUser = pad;
        collectedSelection = selection;
        Arrays.fill(tokenColor, 0, tokenCount, null);
        Arrays.fill(fonts, 0, fontCount, null);
        lineCount = tokenCount = pieceCount = fontCount = selectionCount = charCount = 0;
        hasMeasuredCells = false;
    }

    void end() { session = null; }
    void clearAll() { begin(null, new Rectangle(), 0, false); }
    float[] gridCells() { return hasMeasuredCells ? charCell : null; }

    int appendVisible(CharSequence document, int start, int end) {
        int len = Math.min(end - start, MAX_CHARS - charCount);
        textBase = start - charCount;
        int needed = charCount + len;
        if (chars.length < needed) {
            int cap = Math.min(MAX_CHARS, Math.max(needed, chars.length * 2));
            chars = Arrays.copyOf(chars, cap);
            charX = Arrays.copyOf(charX, cap);
            charCell = Arrays.copyOf(charCell, cap);
        }
        CharArrayUtil.getChars(document, chars, start, charCount, len);
        charCount = needed;
        return start + len;
    }

    int addLine(int top, int startOffset) {
        if (lineCount == lineTop.length) {
            int n = lineCount * 2;
            lineTop = Arrays.copyOf(lineTop, n);
            lineStart = Arrays.copyOf(lineStart, n);
            lineTokenFrom = Arrays.copyOf(lineTokenFrom, n);
            lineTokenTo = Arrays.copyOf(lineTokenTo, n);
        }
        int line = lineCount++;
        lineTop[line] = top;
        lineStart[line] = startOffset;
        lineTokenFrom[line] = lineTokenTo[line] = tokenCount;
        return line;
    }

    void endLine(int line) { lineTokenTo[line] = tokenCount; }

    int addToken(Color color, boolean punctuation, float top, float bottom, float em) {
        if (tokenCount == tokenColor.length) {
            int n = tokenCount * 2;
            tokenColor = Arrays.copyOf(tokenColor, n);
            tokenPunctuation = Arrays.copyOf(tokenPunctuation, n);
            tokenX0 = Arrays.copyOf(tokenX0, n);
            tokenX1 = Arrays.copyOf(tokenX1, n);
            tokenTop = Arrays.copyOf(tokenTop, n);
            tokenBottom = Arrays.copyOf(tokenBottom, n);
            tokenEm = Arrays.copyOf(tokenEm, n);
            tokenPieceFrom = Arrays.copyOf(tokenPieceFrom, n);
            tokenPieceTo = Arrays.copyOf(tokenPieceTo, n);
        }
        int t = tokenCount++;
        tokenColor[t] = color;
        tokenPunctuation[t] = punctuation;
        tokenTop[t] = top;
        tokenBottom[t] = bottom;
        tokenEm[t] = em;
        tokenPieceFrom[t] = tokenPieceTo[t] = pieceCount;
        return t;
    }

    void endToken(int token, float x0, float x1) {
        tokenPieceTo[token] = pieceCount;
        if (tokenPieceFrom[token] == pieceCount) {
            tokenColor[token] = null;
            tokenCount = token;
            return;
        }
        tokenX0[token] = x0;
        tokenX1[token] = x1;
    }

    int addPiece(int from, int to, float x, float width, int font, byte selection) {
        if (pieceCount == pieceFrom.length) {
            int n = pieceCount * 2;
            pieceBase = Arrays.copyOf(pieceBase, n);
            pieceFrom = Arrays.copyOf(pieceFrom, n);
            pieceTo = Arrays.copyOf(pieceTo, n);
            pieceX = Arrays.copyOf(pieceX, n);
            pieceWidth = Arrays.copyOf(pieceWidth, n);
            pieceFont = Arrays.copyOf(pieceFont, n);
            pieceSelection = Arrays.copyOf(pieceSelection, n);
            pieceCjk = Arrays.copyOf(pieceCjk, n);
            pieceNativeRisk = Arrays.copyOf(pieceNativeRisk, n);
            pieceGridAligned = Arrays.copyOf(pieceGridAligned, n);
        }
        int p = pieceCount++;
        pieceBase[p] = textBase;
        pieceFrom[p] = from;
        pieceTo[p] = to;
        pieceX[p] = x;
        pieceWidth[p] = width;
        pieceFont[p] = font;
        pieceSelection[p] = selection;
        pieceCjk[p] = TextPieces.containsCjk(chars, from, to);
        pieceNativeRisk[p] = pieceGridAligned[p] = false;
        return p;
    }

    int fontIndex(Font font) {
        for (int i = 0; i < fontCount; i++) if (fonts[i] == font) return i;
        if (fontCount == fonts.length) fonts = Arrays.copyOf(fonts, fontCount * 2);
        fonts[fontCount] = font;
        return fontCount++;
    }

    void addSelection(int start, int end) {
        if (selectionCount == selectionStart.length) {
            selectionStart = Arrays.copyOf(selectionStart, selectionCount * 2);
            selectionEnd = Arrays.copyOf(selectionEnd, selectionCount * 2);
        }
        selectionStart[selectionCount] = start;
        selectionEnd[selectionCount++] = end;
    }

    byte selectionState(int start, int end) {
        if (selectionCount == 0) return SELECTION_NONE;
        int lo = 0, hi = selectionCount;
        while (lo < hi) {
            int mid = (lo + hi) >>> 1;
            if (selectionEnd[mid] <= start) lo = mid + 1;
            else hi = mid;
        }
        if (lo == selectionCount || selectionStart[lo] >= end) return SELECTION_NONE;
        return selectionStart[lo] <= start && selectionEnd[lo] >= end ? SELECTION_FULL : SELECTION_PARTIAL;
    }
}
