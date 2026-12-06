package com.github.yyyyolo7a79.woodfish.editor;

import com.github.yyyyolo7a79.woodfish.settings.EffectSettings;
import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.editor.Editor;
import com.intellij.openapi.editor.markup.*;
import com.intellij.util.concurrency.AppExecutorUtil;
import org.jetbrains.annotations.NotNull;

import javax.swing.SwingUtilities;
import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.lang.ref.WeakReference;
import java.nio.file.*;
import java.nio.file.attribute.*;
import java.util.*;
import java.util.concurrent.Executor;
import java.util.function.Consumer;

/** Editor-local cover image painted underneath ranges, selection, and text. */
final class EditorBackdrop implements CustomHighlighterRenderer {
    private static final Logger LOG = Logger.getInstance(EditorBackdrop.class);
    private static final Executor WORKERS = AppExecutorUtil.createBoundedApplicationPoolExecutor("Woodfish backgrounds", 1);
    record Picture(String file, double blur) {}
    private record Version(Picture picture, FileTime modified, long size) {}
    private static Map<Version, BufferedImage> recent = new LinkedHashMap<>(4, .75f, true);

    private final Editor editor;
    private final Requests requests = new Requests();
    private BufferedImage image;
    private float alpha;

    EditorBackdrop(Editor editor) { this.editor = editor; }

    void configure(EffectSettings settings) {
        alpha = (float) (settings.number("background.opacity") * (1 - settings.number("background.mask")));
        if (!settings.on("background.enabled")) {
            clear();
            return;
        }
        var owner = new WeakReference<>(this);
        requests.submit(WORKERS, new Picture(settings.value("background.image"), settings.number("background.blur")), decoded -> {
            var live = owner.get();
            if (live != null && !live.editor.isDisposed()) {
                live.image = decoded;
                live.editor.getContentComponent().repaint();
            }
        });
    }

    static final class Requests {
        private long generation;
        private Runnable pending;
        private boolean scheduled;

        synchronized void submit(Executor executor, Picture picture, Consumer<BufferedImage> apply) {
            long id = ++generation;
            pending = () -> {
                BufferedImage decoded = null;
                try { decoded = load(picture); }
                catch (IOException | InvalidPathException e) { LOG.warn("Woodfish background image could not be decoded", e); }
                var result = decoded;
                SwingUtilities.invokeLater(() -> {
                    if (current(id)) apply.accept(result);
                });
            };
            if (!scheduled) {
                scheduled = true;
                executor.execute(() -> runLatest(executor));
            }
        }

        private void runLatest(Executor executor) {
            Runnable next;
            synchronized (this) {
                next = pending;
                pending = null;
            }
            try { if (next != null) next.run(); }
            finally {
                synchronized (this) {
                    if (pending == null) scheduled = false;
                    else executor.execute(() -> runLatest(executor));
                }
            }
        }

        private synchronized boolean current(long id) { return generation == id; }

        synchronized void cancel() {
            generation++;
            pending = null;
        }
    }

    static BufferedImage load(Picture picture) throws IOException {
        var attrs = picture.file.isBlank() ? null : Files.readAttributes(Path.of(picture.file), BasicFileAttributes.class);
        var version = new Version(picture, attrs == null ? null : attrs.lastModifiedTime(), attrs == null ? 0 : attrs.size());
        Map<Version, BufferedImage> cache;
        synchronized (EditorBackdrop.class) {
            cache = recent;
            var hit = cache.get(version);
            if (hit != null) return hit;
        }
        BufferedImage img = BackdropImage.read(picture.file, picture.blur);
        synchronized (EditorBackdrop.class) {
            if (img != null) cache.put(version, img);
            if (cache.size() > 2) cache.remove(cache.keySet().iterator().next());
        }
        return img;
    }

    void clear() {
        requests.cancel();
        image = null;
    }
    static synchronized void clearCache() { recent = new LinkedHashMap<>(4, .75f, true); }
    @Override public @NotNull CustomHighlighterOrder getOrder() { return CustomHighlighterOrder.BEFORE_BACKGROUND; }

    @Override public void paint(@NotNull Editor editor, @NotNull RangeHighlighter highlighter, @NotNull Graphics graphics) {
        if (image == null || alpha <= 0 || !(graphics instanceof Graphics2D original)) return;
        Graphics2D g = (Graphics2D) original.create();
        try {
            paintCover(g, image, editor.getScrollingModel().getVisibleArea(), alpha);
        } finally {
            g.dispose();
        }
    }

    static void paintCover(Graphics2D g, BufferedImage image, Rectangle viewport, float alpha) {
        if (viewport.isEmpty()) return;
        double scale = Math.max((double) viewport.width / image.getWidth(), (double) viewport.height / image.getHeight());
        int w = (int) Math.ceil(image.getWidth() * scale), h = (int) Math.ceil(image.getHeight() * scale);
        g.clip(viewport);
        g.setComposite(AlphaComposite.SrcOver.derive(alpha));
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g.drawImage(image, viewport.x + (viewport.width - w) / 2, viewport.y + (viewport.height - h) / 2, w, h, null);
    }
}
