package com.github.yyyyolo7a79.woodfish.ui;

import com.github.yyyyolo7a79.woodfish.cursor.CaretAnimator;
import com.github.yyyyolo7a79.woodfish.cursor.NativeCaretGuard;
import com.github.yyyyolo7a79.woodfish.cursor.NeovideCaretManager;
import com.github.yyyyolo7a79.woodfish.cursor.NeovideConfig;
import com.github.yyyyolo7a79.woodfish.settings.NeovideCursorState;
import com.github.yyyyolo7a79.woodfish.settings.NeovideTrailMode;
import com.intellij.openapi.Disposable;
import com.intellij.openapi.editor.Document;
import com.intellij.openapi.editor.EditorFactory;
import com.intellij.openapi.editor.EditorSettings;
import com.intellij.openapi.editor.colors.EditorColorsManager;
import com.intellij.openapi.editor.ex.EditorEx;
import com.intellij.openapi.editor.highlighter.EditorHighlighterFactory;
import com.intellij.openapi.fileTypes.FileType;
import com.intellij.openapi.fileTypes.FileTypeRegistry;
import com.intellij.openapi.fileTypes.LanguageFileType;
import com.intellij.ui.JBColor;
import com.intellij.util.ui.JBUI;

import javax.swing.JComponent;
import javax.swing.JPanel;
import javax.swing.Timer;
import java.awt.BorderLayout;
import java.awt.Dimension;

/**
 * Neovide 光标拖尾设置页实时预览：运行真正的 {@link CaretAnimator}，支持未聚焦自动演示与点击亲手试用。
 */
final class NeovideTrailPreview implements Disposable {
    private static final int DEMO_INTERVAL_MS = 650;

    private record Sample(String fileName, String languageId, String text, int[][] route) {}

    private static final Sample[] SAMPLES = {
            new Sample("Demo.java", "JAVA", String.join("\n",
                    "public class Demo {",
                    "    String greeting = \"Hello, Woodfish\";",
                    "    // " + WoodfishBundle.text("neovide.preview.sample"),
                    "    void run() { System.out.println(greeting); }",
                    "}"),
                    new int[][]{{1, 10}, {1, 19}, {1, 38}, {2, 7}, {2, 8}, {2, 9}, {2, 12}, {3, 4}, {3, 30}, {0, 0}}),
            new Sample("demo.py", "Python", String.join("\n",
                    "class Demo:",
                    "    greeting = \"Hello, Woodfish\"",
                    "    # " + WoodfishBundle.text("neovide.preview.sample"),
                    "    def run(self):",
                    "        print(self.greeting)"),
                    new int[][]{{1, 12}, {1, 15}, {1, 28}, {2, 6}, {2, 7}, {2, 8}, {2, 11}, {3, 8}, {4, 26}, {0, 0}}),
            new Sample("demo.js", "JavaScript", String.join("\n",
                    "class Demo {",
                    "    greeting = \"Hello, Woodfish\";",
                    "    // " + WoodfishBundle.text("neovide.preview.sample"),
                    "    run() { console.log(this.greeting); }",
                    "}"),
                    new int[][]{{1, 12}, {1, 15}, {1, 30}, {2, 7}, {2, 8}, {2, 9}, {2, 12}, {3, 4}, {3, 38}, {0, 0}})
    };

    private final NeovideConfig config = new NeovideConfig();
    private final Sample sample = pickSample();
    private final EditorEx editor;
    private final JPanel container = new JPanel(new BorderLayout());
    private final Timer demoTimer;
    private CaretAnimator animator;
    private int demoIndex;

    NeovideTrailPreview() {
        Document doc = EditorFactory.getInstance().createDocument(sample.text());
        editor = (EditorEx) EditorFactory.getInstance().createEditor(doc);
        editor.setColorsScheme(editor.createBoundColorSchemeDelegate(
                EditorColorsManager.getInstance().getGlobalScheme()));
        installHighlighter();
        configureEditor(editor);
        editor.getComponent().setPreferredSize(new Dimension(
                JBUI.scale(420), editor.getLineHeight() * doc.getLineCount() + JBUI.scale(12)));
        container.add(editor.getComponent(), BorderLayout.CENTER);
        container.setBorder(JBUI.Borders.customLine(JBColor.border(), 1));
        demoTimer = new Timer(DEMO_INTERVAL_MS, e -> demoStep());
        demoTimer.start();
    }

    JComponent getComponent() { return container; }

    void update(NeovideCursorState state) {
        if (editor.isDisposed()) return;
        NeovideTrailMode previousMode = config.trailMode;
        config.applyFrom(state);
        setNativeCaretHidden(state.enabled && state.hideNativeCaret);
        if (!state.enabled) {
            disposeAnimator();
            return;
        }
        if (animator == null) {
            animator = new CaretAnimator(editor, config, () -> NeovideCaretManager.visibleCaretColor(null));
            return;
        }
        if (previousMode != config.trailMode) animator.onModeChanged();
        animator.onConfigChanged();
    }

    private void installHighlighter() {
        try {
            editor.setHighlighter(EditorHighlighterFactory.getInstance()
                    .createEditorHighlighter(editor.getColorsScheme(), sample.fileName(), null));
        } catch (Throwable ignored) {
        }
    }

    private static void configureEditor(EditorEx target) {
        EditorSettings s = target.getSettings();
        s.setLineNumbersShown(false);
        s.setFoldingOutlineShown(false);
        s.setLineMarkerAreaShown(false);
        s.setGutterIconsShown(false);
        s.setIndentGuidesShown(false);
        s.setRightMarginShown(false);
        s.setCaretRowShown(false);
        s.setUseSoftWraps(false);
        s.setAdditionalLinesCount(0);
        s.setAdditionalColumnsCount(1);
    }

    private void setNativeCaretHidden(boolean hidden) {
        if (hidden) NativeCaretGuard.hideForEditor(editor);
        else NativeCaretGuard.restoreForEditor(editor);
        editor.getContentComponent().repaint();
    }

    private void demoStep() {
        if (editor.isDisposed()) return;
        JComponent content = editor.getContentComponent();
        if (!content.isShowing() || content.hasFocus()) return;
        int[][] route = sample.route();
        int[] step = route[demoIndex];
        demoIndex = (demoIndex + 1) % route.length;
        Document doc = editor.getDocument();
        int line = Math.min(step[0], doc.getLineCount() - 1);
        int offset = Math.min(doc.getLineStartOffset(line) + step[1], doc.getLineEndOffset(line));
        editor.getCaretModel().removeSecondaryCarets();
        editor.getCaretModel().moveToOffset(offset);
    }

    private static Sample pickSample() {
        for (Sample s : SAMPLES) {
            FileType type = FileTypeRegistry.getInstance().getFileTypeByFileName(s.fileName());
            if (type instanceof LanguageFileType lft && s.languageId().equals(lft.getLanguage().getID())) return s;
        }
        return SAMPLES[0];
    }

    private void disposeAnimator() {
        if (animator != null) {
            animator.dispose();
            animator = null;
        }
    }

    @Override
    public void dispose() {
        demoTimer.stop();
        disposeAnimator();
        if (!editor.isDisposed()) EditorFactory.getInstance().releaseEditor(editor);
    }
}
