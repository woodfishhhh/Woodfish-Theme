package com.github.yyyyolo7a79.woodfish.editor;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.awt.Color;
import java.awt.Font;
import java.util.Random;
import org.junit.jupiter.api.Test;

/** Deterministic property-based tests for CJK detection, surrogate slices, and RunMerger partitions. */
class EditorPropertyInvariantsTest {

    @Test
    void containsCjkHandlesEmptyFullwidthCjkAndSurrogatePairBoundariesWithoutExceptions() {
        Random rng = new Random(0xc7c0deL);
        String[] cjkChunks = {"中", "あ", "ア", "한", "ㄅ", "。", "Ａ", "\uD840\uDC00"};
        String[] asciiChunks = {"a", "Z", "0", " ", "=>", "\uD83D\uDE00", "\uD83D", "\uDE00"};

        assertFalse(TextPieces.containsCjk(new char[0], 0, 0));
        assertTrue(TextPieces.containsCjk("\uD840\uDC00".toCharArray(), 0, 2));
        // Lone high surrogate from a split CJK Extension B pair must not throw
        assertFalse(TextPieces.containsCjk("\uD840\uDC00".toCharArray(), 0, 1));
        assertFalse(TextPieces.containsCjk("\uD840\uDC00".toCharArray(), 1, 2));

        for (int trial = 0; trial < 300; trial++) {
            boolean expectCjk = rng.nextBoolean();
            StringBuilder sb = new StringBuilder();
            int len = 1 + rng.nextInt(12);
            for (int i = 0; i < len; i++) {
                sb.append(asciiChunks[rng.nextInt(asciiChunks.length)]);
            }
            if (expectCjk) {
                int pos = rng.nextInt(sb.length() + 1);
                // Avoid inserting in the middle of a surrogate pair
                if (pos > 0 && pos < sb.length() && Character.isHighSurrogate(sb.charAt(pos - 1))) pos++;
                sb.insert(pos, cjkChunks[rng.nextInt(cjkChunks.length)]);
            }
            char[] chars = sb.toString().toCharArray();
            assertEquals(expectCjk, TextPieces.containsCjk(chars, 0, chars.length));
            // Random sub-slices must be deterministic and never throw
            int from = rng.nextInt(chars.length + 1);
            int to = from + rng.nextInt(chars.length - from + 1);
            boolean first = TextPieces.containsCjk(chars, from, to);
            assertEquals(first, TextPieces.containsCjk(chars, from, to));
        }
    }

    @Test
    void runMergerProducesExactCoalescedPartitionAndMatchesClippedRepaints() {
        Random rng = new Random(0x3e46e4L);
        Color[] palette = {Color.RED, Color.BLUE, Color.GREEN, Color.ORANGE, Color.MAGENTA, Color.CYAN};
        int[] fonts = {Font.PLAIN, Font.BOLD, Font.ITALIC, Font.BOLD | Font.ITALIC};

        for (int trial = 0; trial < 150; trial++) {
            int lineLen = 1 + rng.nextInt(80);
            RunMerger merger = new RunMerger(100);
            int lexPos = 0;
            while (lexPos < lineLen) {
                int step = 1 + rng.nextInt(Math.min(12, lineLen - lexPos));
                if (rng.nextInt(4) != 0) {
                    merger.addLexeme(lexPos, lexPos + step, palette[rng.nextInt(palette.length)],
                            fonts[rng.nextInt(fonts.length)]);
                }
                lexPos += step;
            }
            int hlCount = rng.nextInt(25);
            for (int h = 0; h < hlCount; h++) {
                int s = rng.nextInt(lineLen);
                int e = s + rng.nextInt(lineLen - s + 1);
                boolean erase = rng.nextInt(10) == 0;
                boolean classicBold = !erase && rng.nextInt(6) == 0;
                Color fg = (!erase && !classicBold && rng.nextBoolean()) ? palette[rng.nextInt(palette.length)] : null;
                int fontType = classicBold ? Font.BOLD : fonts[rng.nextInt(fonts.length)];
                merger.addHighlighter(0, lineLen, s, e, Math.max(1, e - s),
                        rng.nextInt(250), fg, fontType, rng.nextBoolean(), erase, classicBold);
            }
            merger.finishGathering();

            RunMerger.Runs full = new RunMerger.Runs();
            merger.merge(0, lineLen, 0, lineLen, Color.WHITE, Font.PLAIN, full);
            assertTrue(full.count >= 1, "non-empty range must produce at least one run");
            assertEquals(0, full.start[0]);
            assertEquals(lineLen, full.end[full.count - 1]);
            for (int i = 0; i < full.count; i++) {
                assertTrue(full.start[i] < full.end[i], "run must have positive width");
                if (i > 0) {
                    assertEquals(full.end[i - 1], full.start[i], "runs must be contiguous");
                    boolean sameStyle = full.font[i - 1] == full.font[i]
                            && full.foreground[i - 1].getRGB() == full.foreground[i].getRGB();
                    assertFalse(sameStyle, "adjacent runs with identical style must be coalesced");
                }
            }

            // Clipped repaint equivalence on a random sub-window [clipStart, clipEnd)
            int clipStart = rng.nextInt(lineLen);
            int clipEnd = clipStart + 1 + rng.nextInt(lineLen - clipStart);
            RunMerger.Runs clipped = new RunMerger.Runs();
            merger.merge(0, lineLen, clipStart, clipEnd, Color.WHITE, Font.PLAIN, clipped);
            assertEquals(clipStart, clipped.start[0]);
            assertEquals(clipEnd, clipped.end[clipped.count - 1]);
            for (int pos = clipStart; pos < clipEnd; pos++) {
                int fullIdx = findRun(full, pos);
                int clipIdx = findRun(clipped, pos);
                assertEquals(full.foreground[fullIdx].getRGB(), clipped.foreground[clipIdx].getRGB());
                assertEquals(full.font[fullIdx], clipped.font[clipIdx]);
            }
        }
    }

    private static int findRun(RunMerger.Runs runs, int offset) {
        for (int i = 0; i < runs.count; i++) {
            if (offset >= runs.start[i] && offset < runs.end[i]) return i;
        }
        throw new AssertionError("offset not covered: " + offset);
    }
}
