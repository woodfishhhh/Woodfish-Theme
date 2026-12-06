package com.github.yyyyolo7a79.woodfish.editor;

import com.github.yyyyolo7a79.woodfish.WoodfishPluginDisposable;
import com.github.yyyyolo7a79.woodfish.core.SharedCore;
import com.github.yyyyolo7a79.woodfish.core.color.TokenColorDeriver;
import com.github.yyyyolo7a79.woodfish.settings.*;
import com.intellij.openapi.Disposable;
import com.intellij.openapi.application.*;
import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.editor.*;
import com.intellij.openapi.editor.event.*;
import com.intellij.openapi.editor.ex.EditorEx;
import com.intellij.openapi.editor.markup.*;
import com.intellij.openapi.util.Disposer;
import com.intellij.util.concurrency.AppExecutorUtil;
import org.jetbrains.annotations.NotNull;

import java.awt.*;
import java.util.concurrent.CompletableFuture;

/** Gradient + glow overlay on a single editor (all lifecycle methods run on EDT). */
public final class SyntaxEffects implements Disposable {
    private static final Logger LOG = Logger.getInstance(SyntaxEffects.class);

    private static final class Runtime {
        static final CompletableFuture<Void> READY =
                CompletableFuture.runAsync(SharedCore::warmUp, AppExecutorUtil.getAppExecutorService());
    }

    private final EditorEx editor;
    private final Disposable lifetime = Disposer.newDisposable("Woodfish syntax effects");
    private final FrameScanner scanner;
    private final EditorBackdrop backdrop;
    private final GlowRenderer glowRenderer = new GlowRenderer(this);
    private final GradientRenderer gradientRenderer = new GradientRenderer(this);
    private final RenderGuard guard = new RenderGuard();

    private volatile EffectSettings settings;
    private volatile TokenColorDeriver deriver;
    private double anchorHue;
    private CaretOverlay caretOverlay;
    private RangeHighlighter backgroundHighlighter, glowHighlighter, gradientHighlighter;
    private boolean repairScheduled, disabled, disposed;

    private SyntaxEffects(EditorEx editor, EffectSettings settings) {
        this.editor = editor;
        this.settings = settings;
        this.scanner = new FrameScanner(editor);
        this.backdrop = new EditorBackdrop(editor);
    }

    public static @NotNull SyntaxEffects install(@NotNull EditorEx editor, @NotNull EffectSettings settings) {
        var effects = new SyntaxEffects(editor, settings);
        try {
            effects.attach();
        } catch (RuntimeException | Error e) {
            effects.dispose();
            throw e;
        }
        return effects;
    }

    private void attach() {
        Disposer.register(lifetime, this::cleanup);
        try { Disposer.register(WoodfishPluginDisposable.getInstance(), lifetime); }
        catch (Throwable t) { LOG.debug("woodfish: 未能挂到插件生命周期（插件可能正在卸载）", t); }
        Runtime.READY.whenComplete((unused, failure) -> ApplicationManager.getApplication().invokeLater(() -> {
            if (disposed || editor.isDisposed()) return;
            if (failure != null) {
                LOG.warn("woodfish: 无法加载动效运行时", failure);
                return;
            }
            try {
                attachReady();
                editor.getContentComponent().repaint();
            } catch (RuntimeException | LinkageError e) {
                dispose();
                LOG.warn("woodfish: 无法挂载编辑器效果", e);
            }
        }, ModalityState.any()));
    }

    private void attachReady() {
        anchorHue = AnchorHueResolver.resolve(editor.getColorsScheme());
        deriver = newDeriver(settings, anchorHue);
        backdrop.configure(settings);
        addHighlighters();
        caretOverlay = new CaretOverlay(editor, settings, lifetime);
        editor.getDocument().addDocumentListener(new DocumentListener() {
            @Override public void documentChanged(@NotNull DocumentEvent event) {
                if (event.getDocument().isInBulkUpdate()) return;
                checkHighlighters();
                if (event.getNewLength() > 0) caretOverlay.inserted();
            }
            @Override public void bulkUpdateFinished(@NotNull Document document) { checkHighlighters(); }
        }, lifetime);
        EditorFactory.getInstance().addEditorFactoryListener(new EditorFactoryListener() {
            @Override public void editorReleased(@NotNull EditorFactoryEvent event) {
                if (event.getEditor() == editor) dispose();
            }
        }, lifetime);
    }

    public void settingsChanged(@NotNull EffectSettings next) {
        EffectSettings old = settings;
        settings = next;
        if (disposed || deriver == null) return;
        if (Double.compare(old.hueShift(), next.hueShift()) != 0
                || Double.compare(old.lightnessDelta(), next.lightnessDelta()) != 0
                || Double.compare(old.neutralChroma(), next.neutralChroma()) != 0) {
            deriver = newDeriver(next, anchorHue);
        }
        if (classic(old) != classic(next)) {
            removeHighlighters();
            addHighlighters();
        }
        refresh();
    }

    private static boolean classic(EffectSettings v) { return v.anyActive() && v.value("overlay.style").equals("classic"); }

    public void schemeChanged() {
        if (disposed || deriver == null) return;
        anchorHue = AnchorHueResolver.resolve(editor.getColorsScheme());
        deriver = newDeriver(settings, anchorHue);
        GlowService.getInstance().clearCache();
        refresh();
    }

    @Override public void dispose() { Disposer.dispose(lifetime); }

    @NotNull EditorEx editor() { return editor; }
    @NotNull EffectSettings settings() { return settings; }
    @NotNull TokenColorDeriver deriver() { return deriver; }
    @NotNull FrameScanner scanner() { return scanner; }
    boolean isDisabled() { return disabled || disposed; }
    void renderSucceeded() { guard.success(); }

    boolean skipSelectedText() {
        return editor.getSelectionModel().hasSelection(true)
                && editor.getSelectionModel().getTextAttributes().getForegroundColor() != null;
    }

    Rectangle clipOf(Graphics2D g) {
        Rectangle clip = g.getClipBounds();
        if (clip == null) clip = editor.getScrollingModel().getVisibleArea();
        return clip.isEmpty() ? null : clip;
    }

    void renderFailed(Throwable t, String where) {
        scanner.endSession();
        if (!guard.failure(t, where)) return;
        disabled = true;
        ApplicationManager.getApplication().invokeLater(() -> {
            if (disposed) return;
            removeHighlighters();
            glowRenderer.reset();
            gradientRenderer.clearCaches();
            editor.getContentComponent().repaint();
        }, ModalityState.any());
    }

    private void refresh() {
        backdrop.configure(settings);
        caretOverlay.configure(settings);
        scanner.endSession();
        glowRenderer.reset();
        gradientRenderer.clearCaches();
        if (!editor.isDisposed()) editor.getContentComponent().repaint();
    }

    private TokenColorDeriver newDeriver(EffectSettings s, double hue) {
        var scheme = editor.getColorsScheme();
        var bg = scheme.getDefaultBackground();
        return new TokenColorDeriver(s.hueShift(), s.lightnessDelta(), s.neutralChroma(),
                hue, bg, SharedDefaults.editorForeground(bg, scheme.getDefaultForeground()));
    }

    private void addHighlighters() {
        backgroundHighlighter = addHighlighter(backdrop);
        glowHighlighter = addHighlighter(glowRenderer);
        gradientHighlighter = addHighlighter(gradientRenderer);
    }

    private RangeHighlighter addHighlighter(CustomHighlighterRenderer renderer) {
        var style = renderer == gradientRenderer && classic(settings)
                ? new TextAttributes(null, null, null, null, Font.BOLD) : null;
        RangeHighlighter h = editor.getMarkupModel().addRangeHighlighter(0, editor.getDocument().getTextLength(),
                HighlighterLayer.FIRST, style, HighlighterTargetArea.LINES_IN_RANGE);
        h.setGreedyToLeft(true);
        h.setGreedyToRight(true);
        h.setCustomRenderer(renderer);
        return h;
    }

    private void checkHighlighters() {
        if (repairScheduled || disposed || disabled) return;
        int len = editor.getDocument().getTextLength();
        if (covers(backgroundHighlighter, len) && covers(glowHighlighter, len) && covers(gradientHighlighter, len)) return;
        repairScheduled = true;
        ApplicationManager.getApplication().invokeLater(() -> {
            repairScheduled = false;
            if (disposed || disabled || editor.isDisposed()) return;
            int now = editor.getDocument().getTextLength();
            if (!covers(backgroundHighlighter, now) || !covers(glowHighlighter, now) || !covers(gradientHighlighter, now)) {
                removeHighlighters();
                addHighlighters();
            }
        }, ModalityState.any());
    }

    private static boolean covers(RangeHighlighter h, int len) {
        return h != null && h.isValid() && h.getStartOffset() == 0 && h.getEndOffset() == len;
    }

    private void removeHighlighters() {
        for (RangeHighlighter h : new RangeHighlighter[] {backgroundHighlighter, glowHighlighter, gradientHighlighter}) {
            if (h != null) {
                try {
                    h.dispose();
                } catch (Throwable t) {
                    LOG.debug("woodfish: 移除 highlighter 失败", t);
                }
            }
        }
        backgroundHighlighter = glowHighlighter = gradientHighlighter = null;
    }

    private void cleanup() {
        if (disposed) return;
        disposed = true;
        backdrop.clear();
        removeHighlighters();
        glowRenderer.dispose();
        gradientRenderer.clearCaches();
        scanner.dispose();
    }
}
