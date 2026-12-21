package com.github.yyyyolo7a79.woodfish.cursor;

import com.github.yyyyolo7a79.woodfish.settings.NeovideCursorState;
import com.github.yyyyolo7a79.woodfish.settings.NeovideTrailMode;
import com.intellij.openapi.editor.Editor;
import com.intellij.openapi.editor.EditorFactory;
import com.intellij.openapi.editor.EditorKind;
import com.intellij.openapi.editor.colors.EditorColorsScheme;
import com.intellij.openapi.editor.ex.EditorEx;
import com.intellij.openapi.project.Project;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import java.awt.Color;
import java.awt.Component;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Neovide 光标拖尾的全局编辑器生命周期协调器。
 *
 * <p>严格对齐 {@code WoodfishEditorManager} 的过滤条件（跳过单行输入框、控制台与终端），
 * 且隐藏原生光标仅作用于已挂载编辑器的内存 {@code DelegateColorScheme}，绝不触碰全局配色方案。
 */
public final class NeovideCaretManager {
    private static final Map<Editor, CaretAnimator> ANIMATORS = new ConcurrentHashMap<>();
    private static final NeovideConfig CONFIG = new NeovideConfig();

    private NeovideCaretManager() {}

    public static void editorCreated(@NotNull Editor editor, @NotNull NeovideCursorState state) {
        CONFIG.applyFrom(state);
        if (!CONFIG.enabled) return;
        install(editor);
    }

    public static void editorReleased(@NotNull Editor editor) {
        CaretAnimator animator = ANIMATORS.remove(editor);
        if (animator != null) {
            NativeCaretGuard.restoreForEditor(editor);
            animator.dispose();
        }
    }

    /** 设置变化时在 EDT 上刷新或重建拖尾动画器。 */
    public static void applySettings(@NotNull NeovideCursorState next) {
        boolean remount = next.enabled != CONFIG.enabled || next.hideNativeCaret != CONFIG.hideNativeCaret;
        if (remount) {
            teardownEditors();
            CONFIG.applyFrom(next);
            if (CONFIG.enabled) mountAllOpenEditors();
            return;
        }
        NeovideTrailMode previousMode = CONFIG.trailMode;
        CONFIG.applyFrom(next);
        if (!CONFIG.enabled) return;
        notifyAnimators(previousMode != CONFIG.trailMode);
    }

    /** 配色方案变化时刷新跟随主题色的拖尾样式（单编辑器代理自动继承新方案）。 */
    public static void schemeChanged() {
        if (!CONFIG.enabled) return;
        notifyAnimators(false);
    }

    public static void disposeAll() {
        teardownEditors();
        RenderScheduler.shutdown();
        CONFIG.applyFrom(new NeovideCursorState());
    }

    public static Color visibleCaretColor(@Nullable EditorColorsScheme scheme) {
        return NativeCaretGuard.visibleCaretColor(scheme);
    }

    private static void mountAllOpenEditors() {
        for (Editor editor : EditorFactory.getInstance().getAllEditors()) install(editor);
    }

    private static void teardownEditors() {
        for (var entry : ANIMATORS.entrySet()) {
            NativeCaretGuard.restoreForEditor(entry.getKey());
            entry.getValue().dispose();
        }
        ANIMATORS.clear();
    }

    private static void notifyAnimators(boolean modeChanged) {
        for (var entry : ANIMATORS.entrySet()) {
            Editor editor = entry.getKey();
            Project project = editor.getProject();
            if (editor.isDisposed() || (project != null && project.isDisposed())) {
                if (ANIMATORS.remove(editor, entry.getValue())) {
                    NativeCaretGuard.restoreForEditor(editor);
                    entry.getValue().dispose();
                }
                continue;
            }
            if (modeChanged) entry.getValue().onModeChanged();
            entry.getValue().onConfigChanged();
        }
    }

    private static void install(Editor editor) {
        if (!isEligible(editor)) return;
        try {
            if (CONFIG.hideNativeCaret) NativeCaretGuard.hideForEditor(editor);
            ANIMATORS.computeIfAbsent(editor,
                    e -> new CaretAnimator(e, CONFIG, () -> NativeCaretGuard.visibleCaretColor(e.getColorsScheme())));
        } catch (Throwable ignored) {
        }
    }

    static boolean isEligible(@Nullable Editor editor) {
        if (!(editor instanceof EditorEx ex)) return false;
        Project project = ex.getProject();
        return isEligibleKind(ex.isDisposed(), ex.isOneLineMode(),
                project != null && !project.isDisposed(), ex.getEditorKind())
                && !isTerminalEditor(ex);
    }

    static boolean isEligibleKind(boolean disposed, boolean oneLineMode, boolean hasLiveProject, EditorKind kind) {
        if (disposed || oneLineMode || !hasLiveProject) return false;
        return kind == EditorKind.MAIN_EDITOR || kind == EditorKind.DIFF || kind == EditorKind.PREVIEW;
    }

    private static boolean isTerminalEditor(Editor editor) {
        try {
            Component c = editor.getContentComponent();
            for (int depth = 0; c != null && depth < 16; depth++, c = c.getParent()) {
                String name = c.getClass().getName();
                if (name.startsWith("com.intellij.terminal")
                        || name.startsWith("org.jetbrains.plugins.terminal")
                        || name.contains("JediTerm")) {
                    return true;
                }
            }
        } catch (Throwable ignored) {
        }
        return false;
    }
}
