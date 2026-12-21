package com.github.yyyyolo7a79.woodfish.cursor;

import com.intellij.openapi.editor.Editor;
import com.intellij.openapi.editor.colors.ColorKey;
import com.intellij.openapi.editor.colors.EditorColors;
import com.intellij.openapi.editor.colors.EditorColorsManager;
import com.intellij.openapi.editor.colors.EditorColorsScheme;
import com.intellij.openapi.editor.colors.impl.AbstractColorsScheme;
import com.intellij.openapi.editor.colors.impl.DelegateColorScheme;
import com.intellij.openapi.editor.ex.EditorEx;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import java.awt.Color;

/**
 * 单编辑器维度的原生光标隐藏守卫（纯内存操作，绝不修改全局配色方案或写入磁盘 .icls）。
 *
 * <p>{@link DelegateColorScheme#setColor} 基类默认直接透传给底层方案；因此本类不仅要求目标方案
 * 覆写了 {@code setColor}，在真实编辑器上还会比对 {@link EditorEx#createBoundColorSchemeDelegate}
 * 返回的编辑器绑定代理类型，避免任何透传包装器间接改脏全局配色。
 */
public final class NativeCaretGuard {
    private static final Color TRANSPARENT = new Color(0, 0, 0, 0);
    private static final Color FALLBACK_CARET_COLOR = new Color(0xA9, 0xB7, 0xC6);

    private NativeCaretGuard() {}

    /** 仅隐藏指定编辑器绑定代理内存中的原生光标；不符合安全条件则跳过，绝不触碰全局方案。 */
    public static boolean hideForEditor(@NotNull Editor editor) {
        if (editor.isDisposed()) return false;
        EditorColorsScheme scheme = editor.getColorsScheme();
        return isBoundEditorScheme(editor, scheme) && hideInScheme(scheme);
    }

    /** 移除指定编辑器私有的 CARET_COLOR 覆盖，恢复实时继承全局配色方案。 */
    public static boolean restoreForEditor(@NotNull Editor editor) {
        if (editor.isDisposed()) return false;
        EditorColorsScheme scheme = editor.getColorsScheme();
        if (!isBoundEditorScheme(editor, scheme)) return false;
        boolean restored = restoreInScheme(scheme);
        if (restored) repaintQuietly(editor);
        return restored;
    }

    static boolean hideInScheme(@Nullable EditorColorsScheme scheme) {
        if (!isIsolatedDelegate(scheme)) return false;
        scheme.setColor(EditorColors.CARET_COLOR, TRANSPARENT);
        return true;
    }

    static boolean restoreInScheme(@Nullable EditorColorsScheme scheme) {
        if (!isIsolatedDelegate(scheme)) return false;
        scheme.setColor(EditorColors.CARET_COLOR, AbstractColorsScheme.INHERITED_COLOR_MARKER);
        return true;
    }

    private static boolean isBoundEditorScheme(Editor editor, @Nullable EditorColorsScheme scheme) {
        if (!(editor instanceof EditorEx ex) || !isIsolatedDelegate(scheme)) return false;
        try {
            EditorColorsScheme probe = ex.createBoundColorSchemeDelegate(null);
            return isIsolatedDelegate(probe) && scheme.getClass() == probe.getClass();
        } catch (Throwable ignored) {
            return false;
        }
    }

    /** 拒绝未覆写 setColor 的 DelegateColorScheme 透传包装器，避免改脏底层全局配色。 */
    static boolean isIsolatedDelegate(@Nullable EditorColorsScheme scheme) {
        if (!(scheme instanceof DelegateColorScheme delegate)) return false;
        EditorColorsScheme parent = delegate.getDelegate();
        if (parent == null || parent == scheme) return false;
        try {
            return scheme.getClass()
                    .getMethod("setColor", ColorKey.class, Color.class)
                    .getDeclaringClass() != DelegateColorScheme.class;
        } catch (NoSuchMethodException e) {
            return false;
        }
    }

    /**
     * 解析当前配色方案本来的可见光标强调色：若传入的是单编辑器 DelegateColorScheme，
     * 穿透到其底层真实配色读取，避免读到为隐藏原生光标写入的全透明色。
     */
    public static Color visibleCaretColor(@Nullable EditorColorsScheme scheme) {
        try {
            EditorColorsScheme target = unwrap(scheme != null
                    ? scheme : EditorColorsManager.getInstance().getGlobalScheme());
            Color caret = target.getColor(EditorColors.CARET_COLOR);
            if (caret != null && caret.getAlpha() > 0) return caret;
            Color fg = target.getDefaultForeground();
            if (fg != null && fg.getAlpha() > 0) return fg;
        } catch (Throwable ignored) {
        }
        return FALLBACK_CARET_COLOR;
    }

    private static EditorColorsScheme unwrap(EditorColorsScheme scheme) {
        EditorColorsScheme cur = scheme;
        for (int depth = 0; depth < 8 && cur instanceof DelegateColorScheme delegate; depth++) {
            EditorColorsScheme parent = delegate.getDelegate();
            if (parent == null || parent == cur) break;
            cur = parent;
        }
        return cur;
    }

    private static void repaintQuietly(Editor editor) {
        try {
            editor.getContentComponent().repaint();
        } catch (Throwable ignored) {
        }
    }
}
