package com.github.yyyyolo7a79.woodfish.ui;

import com.github.yyyyolo7a79.woodfish.editor.SyntaxEffects;
import com.github.yyyyolo7a79.woodfish.settings.*;
import com.intellij.openapi.Disposable;
import com.intellij.openapi.application.*;
import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.editor.*;
import com.intellij.openapi.editor.colors.*;
import com.intellij.openapi.editor.ex.EditorEx;
import com.intellij.openapi.editor.highlighter.EditorHighlighterFactory;
import com.intellij.openapi.fileTypes.*;
import com.intellij.ui.JBColor;
import com.intellij.util.ui.JBUI;
import org.jetbrains.annotations.NotNull;

import javax.swing.*;
import java.awt.*;
import java.util.List;

/** Live settings preview backed by a real read-only editor with SyntaxEffects. */
final class EffectPreview implements Disposable {
    private static final Logger LOG = Logger.getInstance(EffectPreview.class);
    private static final long VERSION_BASE = 1L << 62;

    private record Sample(String fileName, List<String> languageIds, String text) {}

    private static final String SAMPLE_HDR = WoodfishBundle.text("preview.sample");
    private static final String JAVA = "// " + SAMPLE_HDR + "\n" + """
            public final class Greeter {
                private static final int MAX = 42;

                public String greet(String name) {
                    if (name == null || name.isBlank()) {
                        return "Hello, Woodfish!";
                    }
                    return "Hi, " + name.strip() + "!";
                }
            }""";

    private static final List<Sample> SAMPLES = List.of(
            new Sample("Preview.java", List.of("JAVA"), JAVA),
            new Sample("Preview.kt", List.of("kotlin"), "// " + SAMPLE_HDR + "\n" + """
                    class Greeter(private val max: Int = 42) {
                        fun greet(name: String?): String {
                            if (name.isNullOrBlank()) {
                                return "Hello, Woodfish!"
                            }
                            return "Hi, ${name.take(max)}"
                        }
                    }"""),
            new Sample("preview.py", List.of("Python"), "# " + SAMPLE_HDR + "\n" + """
                    class Greeter:
                        MAX = 42

                        def greet(self, name: str | None) -> str:
                            if not name:
                                return "Hello, Woodfish!"
                            return f"Hi, {name[:self.MAX]}\""""),
            new Sample("preview.ts", List.of("TypeScript"), "// " + SAMPLE_HDR + "\n" + """
                    export class Greeter {
                        private readonly max = 42;

                        greet(name?: string): string {
                            if (!name) {
                                return "Hello, Woodfish!";
                            }
                            return `Hi, ${name.slice(0, this.max)}`;
                        }
                    }"""),
            new Sample("preview.js", List.of("JavaScript", "ECMAScript 6"), "// " + SAMPLE_HDR + "\n" + """
                    export class Greeter {
                        max = 42;

                        greet(name) {
                            if (!name) {
                                return "Hello, Woodfish!";
                            }
                            return `Hi, ${name.slice(0, this.max)}`;
                        }
                    }"""),
            new Sample("preview.json", List.of("JSON"), """
                    {
                      "name": "Woodfish Theme",
                      "version": 7,
                      "effects": ["gradient", "glow"],
                      "glow": { "intensity": 1.0, "enabled": true },
                      "cursor": null
                    }"""));
    private static final Sample PLAIN = new Sample("preview.txt", List.of(), JAVA);

    private final EditorEx editor;
    private final JPanel component = new JPanel(new BorderLayout());
    private SyntaxEffects effects;
    private long version = VERSION_BASE;
    private boolean effectsFailed;
    private volatile boolean disposed;

    EffectPreview() {
        Sample sample = pickSample();
        EditorFactory factory = EditorFactory.getInstance();
        Document document = factory.createDocument(sample.text());
        editor = (EditorEx) factory.createViewer(document, null, EditorKind.PREVIEW);
        try {
            editor.setHighlighter(EditorHighlighterFactory.getInstance()
                    .createEditorHighlighter(editor.getColorsScheme(), sample.fileName(), null));
        } catch (RuntimeException | LinkageError e) {
            LOG.info("woodfish: 预览语法高亮创建失败，按纯文本显示（" + sample.fileName() + "）", e);
        }
        configurePreviewEditor(editor);
        int lines = Math.max(1, document.getLineCount());
        editor.getComponent().setPreferredSize(new Dimension(JBUI.scale(420), editor.getLineHeight() * lines + JBUI.scale(12)));
        component.add(editor.getComponent(), BorderLayout.CENTER);
        component.setBorder(JBUI.Borders.customLine(JBColor.border(), 1));
        ApplicationManager.getApplication().getMessageBus().connect(this)
                .subscribe(EditorColorsManager.TOPIC, (EditorColorsListener) scheme -> schemeChanged());
    }

    JComponent getComponent() { return component; }

    void update(@NotNull WoodfishState edited) {
        if (effectsFailed || editor.isDisposed()) return;
        EffectSettings settings = EffectSettings.from(edited.copy().normalize(), ++version);
        try {
            if (effects == null) effects = SyntaxEffects.install(editor, settings);
            else effects.settingsChanged(settings);
        } catch (RuntimeException | LinkageError e) {
            effectsFailed = true;
            LOG.warn("woodfish: 设置页预览挂载效果失败", e);
        }
    }

    private static void configurePreviewEditor(EditorEx preview) {
        EditorSettings s = preview.getSettings();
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
        preview.setCaretEnabled(false);
        preview.setVerticalScrollbarVisible(false);
        preview.setHorizontalScrollbarVisible(false);
    }

    private void schemeChanged() {
        if (disposed || effects == null || effectsFailed || editor.isDisposed()) return;
        var app = ApplicationManager.getApplication();
        if (app == null || app.isDisposed()) return;
        app.invokeLater(() -> {
            if (!disposed && effects != null && !effectsFailed && !editor.isDisposed()) {
                effects.schemeChanged();
            }
        }, ModalityState.stateForComponent(component));
    }

    @Override public void dispose() {
        disposed = true;
        try { if (effects != null) effects.dispose(); }
        catch (RuntimeException | LinkageError e) { LOG.warn("woodfish: 卸载预览效果失败", e); }
        finally {
            effects = null;
            if (!editor.isDisposed()) EditorFactory.getInstance().releaseEditor(editor);
        }
    }

    private static Sample pickSample() {
        FileTypeRegistry reg = FileTypeRegistry.getInstance();
        for (Sample s : SAMPLES) {
            if (reg.getFileTypeByFileName(s.fileName()) instanceof LanguageFileType lft) {
                String id = lft.getLanguage().getID();
                if (s.languageIds().stream().anyMatch(id::equalsIgnoreCase)) return s;
            }
        }
        return PLAIN;
    }
}
