package com.github.yyyyolo7a79.woodfish.editor;

import com.intellij.openapi.editor.*;
import com.intellij.openapi.editor.colors.EditorColorsScheme;
import com.intellij.openapi.editor.ex.*;
import com.intellij.openapi.editor.highlighter.HighlighterIterator;
import com.intellij.openapi.editor.markup.*;
import com.intellij.util.*;

import java.awt.*;

/** Collects lexer, document markup, and editor markup highlighters into {@link RunMerger} (EDT only). */
final class TokenRunCollector {
    private final RunMerger merger = new RunMerger(HighlighterLayer.SYNTAX);
    private Document document;
    private EditorColorsScheme scheme;
    private Color defaultForeground;
    private int defaultFont;
    private final Processor<RangeHighlighterEx> gatherer = h -> {
        add(h);
        return true;
    };

    void collect(EditorEx editor, int queryStart, int queryEnd, int spanStart, int spanEnd,
                 int visibleStart, int visibleEnd, RunMerger.Runs out) {
        merger.reset();
        document = editor.getDocument();
        scheme = editor.getColorsScheme();
        Color fg = scheme.getDefaultForeground();
        defaultForeground = fg != null ? fg : Color.GRAY;
        TextAttributes text = scheme.getAttributes(HighlighterColors.TEXT);
        defaultFont = text == null ? Font.PLAIN : text.getFontType();

        editor.getFilteredDocumentMarkupModel().processRangeHighlightersOverlappingWith(queryStart, queryEnd, gatherer);
        editor.getMarkupModel().processRangeHighlightersOverlappingWith(queryStart, queryEnd, gatherer);
        merger.finishGathering();

        int left = visibleStart, right = visibleEnd;
        for (long step = 1; ; step *= 2) {
            mergeWindow(editor, queryStart, queryEnd, spanStart, spanEnd, left, right, out);
            int last = out.count - 1;
            left = out.start[0];
            right = out.end[last];
            boolean extL = left > spanStart && out.end[0] > visibleStart;
            boolean extR = right < spanEnd && out.start[last] < visibleEnd;
            if (!extL && !extR) return;
            if (extL) left = (int) Math.max(spanStart, left - step);
            if (extR) right = (int) Math.min(spanEnd, right + step);
        }
    }

    private void mergeWindow(EditorEx editor, int qStart, int qEnd, int spanStart, int spanEnd,
                             int left, int right, RunMerger.Runs out) {
        out.clear();
        merger.resetLexemes();
        int start = left, end = right;
        HighlighterIterator it = editor.getHighlighter().createIterator(left);
        if (it.atEnd()) {
            start = spanStart;
            end = spanEnd;
        }
        while (!it.atEnd() && it.getStart() < right) {
            int s = align(Math.max(it.getStart(), spanStart)), e = align(Math.min(it.getEnd(), spanEnd));
            start = Math.min(start, s);
            end = Math.max(end, e);
            TextAttributes attrs = it.getTextAttributes();
            merger.addLexeme(s, e, attrs == null ? null : attrs.getForegroundColor(),
                    attrs == null ? Font.PLAIN : attrs.getFontType());
            it.advance();
        }
        merger.merge(qStart, qEnd, start, end, defaultForeground, defaultFont, out);
    }

    void release() {
        merger.reset();
        document = null;
        scheme = null;
    }

    private void add(RangeHighlighterEx h) {
        if (!h.isValid() || h.isAfterEndOfLine()) return;
        TextAttributes attrs = h.getTextAttributes(scheme);
        if (attrs == null) return;
        boolean erase = attrs == TextAttributes.ERASE_MARKER;
        Color fg = erase ? null : attrs.getForegroundColor();
        int fontType = erase ? Font.PLAIN : attrs.getFontType();
        if (!erase && fg == null && fontType == Font.PLAIN) return;
        int aStart = h.getAffectedAreaStartOffset(), aEnd = h.getAffectedAreaEndOffset();
        merger.addHighlighter(h.getStartOffset(), h.getEndOffset(), align(aStart), align(aEnd), aEnd - aStart,
                h.getLayer(), fg, fontType, !erase && attrs.getBackgroundColor() != null, erase,
                h.getCustomRenderer() instanceof GradientRenderer && fontType == Font.BOLD);
    }

    private int align(int offset) { return DocumentUtil.alignToCodePointBoundary(document, offset); }
}
