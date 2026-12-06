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
    private static final String JAVA = "// " + SAMPLE_HDR + "\npublic final class Greeter {\n    private static final int MAX = 42;\n\n    public String greet(String name) {\n        if (name == null || name.isBlank()) {\n            return \"Hello, Woodfish!\";\n        }\n        return \"Hi, \" + name.strip() + \"!\";\n    }\n}";

    private static final List<Sample> SAMPLES = List.of(
            new Sample("Preview.java", List.of("JAVA"), JAVA),
            new Sample("Preview.kt", List.of("kotlin"), "// " + SAMPLE_HDR + "\nclass Greeter(private val max: Int = 42) {\n    fun greet(name: String?): String {\n        if (name.isNullOrBlank()) {\n            return \"Hello, Woodfish!\"\n        }\n        return \"Hi, ${name.take(max)}\"\n    }\n}"),
            new Sample("preview.py", List.of("Python"), "# " + SAMPLE_HDR + "\nclass Greeter:\n    MAX = 42\n\n    def greet(self, name: str | None) -> str:\n        if not name:\n            return \"Hello, Woodfish!\"\n        return f\"Hi, {name[:self.MAX]}\""),
            new Sample("preview.ts", List.of("TypeScript"), "// " + SAMPLE_HDR + "\nexport class Greeter {\n    private readonly max = 42;\n\n    greet(name?: string): string {\n        if (!name) {\n            return \"Hello, Woodfish!\";\n        }\n        return `Hi, ${name.slice(0, this.max)}`;\n    }\n}"),
            new Sample("preview.js", List.of("JavaScript", "ECMAScript 6"), "// " + SAMPLE_HDR + "\nexport class Greeter {\n    max = 42;\n\n    greet(name) {\n        if (!name) {\n            return \"Hello, Woodfish!\";\n        }\n        return `Hi, ${name.slice(0, this.max)}`;\n    }\n}"),
            new Sample("preview.json", List.of("JSON"), "{\n  \"name\": \"Woodfish Theme\",\n  \"version\": 7,\n  \"effects\": [\"gradient\", \"glow\"],\n  \"glow\": { \"intensity\": 1.0, \"enabled\": true },\n  \"cursor\": null\n}"));
    private static final Sample PLAIN = new Sample("preview.txt", List.of(), JAVA);

    private final EditorEx editor;
    private final JPanel component = new JPanel(new BorderLayout());
    private SyntaxEffects effects;
    private long version = VERSION_BASE;
    private boolean effectsFailed;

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
        EditorSettings s = editor.getSettings();
        s.setLineNumbersShown(false); s.setFoldingOutlineShown(false); s.setLineMarkerAreaShown(false);
        s.setGutterIconsShown(false); s.setIndentGuidesShown(false); s.setRightMarginShown(false);
        s.setCaretRowShown(false); s.setUseSoftWraps(false); s.setAdditionalLinesCount(0); s.setAdditionalColumnsCount(1);
        editor.setCaretEnabled(false); editor.setVerticalScrollbarVisible(false); editor.setHorizontalScrollbarVisible(false);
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

    private void schemeChanged() {
        if (effects == null || effectsFailed || editor.isDisposed()) return;
        Runnable task = () -> { if (effects != null && !effectsFailed && !editor.isDisposed()) effects.schemeChanged(); };
        var app = ApplicationManager.getApplication();
        if (app.isDispatchThread()) task.run();
        else app.invokeLater(task, ModalityState.stateForComponent(component));
    }

    @Override public void dispose() {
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
