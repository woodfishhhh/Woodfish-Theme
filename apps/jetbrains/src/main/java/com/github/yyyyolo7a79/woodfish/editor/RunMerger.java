package com.github.yyyyolo7a79.woodfish.editor;

import java.awt.*;
import java.util.Arrays;

/** Merges highlighter and lexer foreground colors and font styles matching platform IterationState. */
final class RunMerger {
    static final int FLAG_FOREGROUND = 1, FLAG_BACKGROUND = 2, FLAG_ERASE = 4;
    private static final int FLAG_CLASSIC_BOLD = 8;

    private final int syntaxLayer;
    private int count, lexCount, resolvedFont;
    private int[] queryStart = new int[64], queryEnd = new int[64], start = new int[64], end = new int[64];
    private int[] length = new int[64], layer = new int[64], font = new int[64];
    private byte[] flags = new byte[64];
    private Color[] foreground = new Color[64];

    private int[] lexStart = new int[128], lexEnd = new int[128], lexFont = new int[128];
    private Color[] lexForeground = new Color[128];

    private long[] sorted = new long[64];
    private int[] candidates = new int[64], active = new int[16];
    private Color resolvedForeground;

    RunMerger(int syntaxLayer) { this.syntaxLayer = syntaxLayer; }

    void reset() {
        Arrays.fill(foreground, 0, count, null);
        count = 0;
        resetLexemes();
    }

    void resetLexemes() {
        Arrays.fill(lexForeground, 0, lexCount, null);
        lexCount = 0;
    }

    void addHighlighter(int rangeStart, int rangeEnd, int affectedStart, int affectedEnd,
                        int affectedLength, int highlighterLayer, Color fg, int fontType,
                        boolean hasBackground, boolean erase, boolean classicBold) {
        if (affectedEnd <= affectedStart) return;
        if (count == start.length) growHighlighters();
        int i = count++;
        queryStart[i] = rangeStart;
        queryEnd[i] = rangeEnd;
        start[i] = affectedStart;
        end[i] = affectedEnd;
        length[i] = affectedLength;
        layer[i] = highlighterLayer;
        foreground[i] = erase ? null : fg;
        font[i] = erase ? Font.PLAIN : fontType;
        flags[i] = (byte) ((fg != null && !erase ? FLAG_FOREGROUND : 0) | (hasBackground ? FLAG_BACKGROUND : 0)
                | (erase ? FLAG_ERASE : 0) | (classicBold ? FLAG_CLASSIC_BOLD : 0));
    }

    void addLexeme(int lexemeStart, int lexemeEnd, Color fg, int fontType) {
        if (lexemeEnd <= lexemeStart) return;
        if (lexCount == lexStart.length) {
            int n = lexCount * 2;
            lexStart = Arrays.copyOf(lexStart, n);
            lexEnd = Arrays.copyOf(lexEnd, n);
            lexFont = Arrays.copyOf(lexFont, n);
            lexForeground = Arrays.copyOf(lexForeground, n);
        }
        lexStart[lexCount] = lexemeStart;
        lexEnd[lexCount] = lexemeEnd;
        lexFont[lexCount] = fontType;
        lexForeground[lexCount++] = fg;
    }

    void finishGathering() {
        for (int i = 0; i < count; i++) sorted[i] = (long) start[i] << 32 | i;
        Arrays.sort(sorted, 0, count);
    }

    void merge(int scopeQueryStart, int scopeQueryEnd, int applyStart, int applyEnd,
               Color defaultForeground, int defaultFont, Runs out) {
        int candCount = selectCandidates(scopeQueryStart, scopeQueryEnd, applyStart, applyEnd);
        int lexeme = 0, activeCount = 0, nextCand = 0, pos = applyStart;
        while (pos < applyEnd) {
            while (nextCand < candCount && start[candidates[nextCand]] <= pos) {
                int h = candidates[nextCand++];
                if (end[h] > pos) {
                    if (activeCount == active.length) active = Arrays.copyOf(active, activeCount * 2);
                    active[activeCount++] = h;
                }
            }
            int kept = 0;
            for (int j = 0; j < activeCount; j++) if (end[active[j]] > pos) active[kept++] = active[j];
            activeCount = kept;
            while (lexeme < lexCount && lexEnd[lexeme] <= pos) lexeme++;

            int next = applyEnd;
            if (lexeme < lexCount) next = Math.min(next, lexStart[lexeme] > pos ? lexStart[lexeme] : lexEnd[lexeme]);
            if (nextCand < candCount) next = Math.min(next, start[candidates[nextCand]]);
            for (int j = 0; j < activeCount; j++) next = Math.min(next, end[active[j]]);

            resolve(activeCount, lexeme < lexCount && lexStart[lexeme] <= pos ? lexeme : -1, defaultForeground, defaultFont);
            out.append(pos, next, resolvedForeground, resolvedFont);
            pos = next;
        }
    }

    private int selectCandidates(int qStart, int qEnd, int aStart, int aEnd) {
        int n = 0;
        for (int r = 0; r < count; r++) {
            int i = (int) sorted[r];
            if (start[i] >= aEnd) break;
            if (end[i] > aStart && queryStart[i] <= qEnd && queryEnd[i] >= qStart) {
                if (n == candidates.length) candidates = Arrays.copyOf(candidates, n * 2);
                candidates[n++] = i;
            }
        }
        return n;
    }

    private void resolve(int activeCount, int syntax, Color defaultForeground, int defaultFont) {
        for (int i = 1; i < activeCount; i++) {
            int h = active[i], j = i - 1;
            while (j >= 0 && compare(active[j], h) > 0) active[j + 1] = active[j--];
            active[j + 1] = h;
        }
        boolean erase = false;
        for (int i = 0; i < activeCount; i++) erase |= (flags[active[i]] & FLAG_ERASE) != 0;
        boolean syntaxPending = syntax >= 0 && !erase;
        Color fg = null;
        int fontType = Font.PLAIN, extraFont = Font.PLAIN;
        for (int i = 0; i < activeCount; i++) {
            int h = active[i];
            if (syntaxPending && layer[h] < syntaxLayer) {
                if (fg == null) fg = lexForeground[syntax];
                if (fontType == Font.PLAIN) fontType = lexFont[syntax];
                syntaxPending = false;
            }
            if ((flags[h] & FLAG_ERASE) != 0) continue;
            if (fg == null) fg = foreground[h];
            if ((flags[h] & FLAG_CLASSIC_BOLD) != 0) extraFont = Font.BOLD;
            else if (fontType == Font.PLAIN) fontType = font[h];
        }
        if (syntaxPending) {
            if (fg == null) fg = lexForeground[syntax];
            if (fontType == Font.PLAIN) fontType = lexFont[syntax];
        }
        resolvedForeground = fg != null ? fg : defaultForeground;
        resolvedFont = (fontType != Font.PLAIN ? fontType : defaultFont) | extraFont;
    }

    private int compare(int a, int b) {
        if (layer[a] != layer[b]) return layer[a] > layer[b] ? -1 : 1;
        if (length[a] != length[b]) return length[a] < length[b] ? -1 : 1;
        int fa = flags[a] & FLAG_FOREGROUND, fb = flags[b] & FLAG_FOREGROUND;
        if (fa != fb) return fa != 0 ? -1 : 1;
        int ba = flags[a] & FLAG_BACKGROUND, bb = flags[b] & FLAG_BACKGROUND;
        return ba == bb ? 0 : (ba != 0 ? -1 : 1);
    }

    private void growHighlighters() {
        int n = Math.max(64, count * 2);
        sorted = Arrays.copyOf(sorted, n);
        queryStart = Arrays.copyOf(queryStart, n);
        queryEnd = Arrays.copyOf(queryEnd, n);
        start = Arrays.copyOf(start, n);
        end = Arrays.copyOf(end, n);
        length = Arrays.copyOf(length, n);
        layer = Arrays.copyOf(layer, n);
        font = Arrays.copyOf(font, n);
        flags = Arrays.copyOf(flags, n);
        foreground = Arrays.copyOf(foreground, n);
    }

    static final class Runs {
        int count;
        int[] start = new int[64], end = new int[64], font = new int[64];
        Color[] foreground = new Color[64];

        void clear() {
            Arrays.fill(foreground, 0, count, null);
            count = 0;
        }

        void append(int s, int e, Color fg, int fontType) {
            if (count > 0) {
                int last = count - 1;
                if (end[last] == s && font[last] == fontType && foreground[last].getRGB() == fg.getRGB()) {
                    end[last] = e;
                    return;
                }
            }
            if (count == start.length) {
                int n = count * 2;
                start = Arrays.copyOf(start, n);
                end = Arrays.copyOf(end, n);
                font = Arrays.copyOf(font, n);
                foreground = Arrays.copyOf(foreground, n);
            }
            start[count] = s;
            end[count] = e;
            font[count] = fontType;
            foreground[count++] = fg;
        }
    }
}
