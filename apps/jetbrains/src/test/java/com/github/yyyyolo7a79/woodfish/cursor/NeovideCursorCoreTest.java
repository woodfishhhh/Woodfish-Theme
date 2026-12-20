package com.github.yyyyolo7a79.woodfish.cursor;

import com.github.yyyyolo7a79.woodfish.settings.NeovideCursorState;
import com.github.yyyyolo7a79.woodfish.settings.NeovideTrailMode;
import com.github.yyyyolo7a79.woodfish.settings.WoodfishState;
import com.intellij.openapi.editor.EditorKind;
import com.intellij.openapi.editor.colors.ColorKey;
import com.intellij.openapi.editor.colors.EditorColors;
import com.intellij.openapi.editor.colors.EditorColorsScheme;
import com.intellij.openapi.editor.colors.impl.AbstractColorsScheme;
import com.intellij.openapi.editor.colors.impl.DelegateColorScheme;
import com.intellij.openapi.editor.colors.impl.EditorColorsSchemeImpl;
import com.intellij.util.xmlb.XmlSerializer;
import org.jdom.Element;
import org.junit.jupiter.api.Test;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/** Neovide 光标拖尾物理、多边形外扩辉光、残影插值与配置序列化测试。 */
class NeovideCursorCoreTest {

    @Test
    void dampedSpringClosedFormMatchesAcrossFrameRates() {
        var coarse = new DampedSpring(0.1);
        coarse.setPosition(100.0);
        coarse.update(0.032);

        var fine = new DampedSpring(0.1);
        fine.setPosition(100.0);
        for (int i = 0; i < 4; i++) fine.update(0.008);

        assertEquals(coarse.getPosition(), fine.getPosition(), 1e-6, "临界阻尼闭式解应与帧率无关");
        for (int i = 0; i < 40; i++) fine.update(0.01);
        assertFalse(fine.update(0.01), "衰减后应静止并归零");
        assertEquals(0.0, fine.getPosition(), 1e-9);
    }

    @Test
    void springTrailStretchesOnJumpAndSettlesAtTarget() {
        var config = new NeovideConfig();
        var trail = new SpringTrail(config);
        assertTrue(trail.setTarget(10, 20, 2, 24));
        assertTrue(trail.setTarget(180, 20, 2, 24));

        assertTrue(trail.update(0.008, 9.0), "跳动首帧应处于拖尾拉伸中");
        assertTrue(trail.maxOffset() > 10.0, "后缘角点应明显滞后形成拉伸");

        double minX = Double.MAX_VALUE, maxX = -Double.MAX_VALUE;
        for (TrailCorner corner : trail.corners) {
            minX = Math.min(minX, corner.getCurrentX());
            maxX = Math.max(maxX, corner.getCurrentX());
        }
        assertTrue(maxX - minX > 20.0, "拖尾四边形应沿运动方向拉长");

        for (int i = 0; i < 60 && trail.update(0.008, 9.0); i++) {
            // 推进至完全收拢
        }
        assertTrue(trail.maxOffset() < 1.0, "足够时间后四角应归位");
    }

    @Test
    void afterimageTrailInterpolatesGapsAndExpires() {
        var trail = new AfterimageTrail();
        trail.setLifetime(0.2);
        long t0 = 1_000_000_000L;
        long t1 = t0 + 20_000_000L;
        trail.record(10, 20, 2, 24, t0);
        trail.record(70, 20, 2, 24, t1);

        List<AfterimageTrail.Ghost> visible = trail.collectVisible(t1);
        assertTrue(visible.size() > 5, "大跨度移动应在两点间补插值点");
        assertTrue(trail.alphaOf(visible.getFirst(), t1) > trail.alphaOf(visible.getLast(), t1));
        assertTrue(trail.collectVisible(t1 + 300_000_000L).isEmpty(), "超过存活时长后应全部淘汰");
    }

    @Test
    void quadGlowOffsetDirectionsExactOnRectAndClampedOnAcuteCorners() {
        double[] rectX = {10, 12, 12, 10};
        double[] rectY = {20, 20, 52, 52};
        double[] dx = new double[4];
        double[] dy = new double[4];
        QuadGlowPainter.computeOffsetDirections(rectX, rectY, dx, dy);
        double sqrt2 = Math.sqrt(2.0);
        for (int i = 0; i < 4; i++) {
            assertEquals(sqrt2, Math.hypot(dx[i], dy[i]), 1e-6, "正交矩形角点外扩向量模长应精确等于 √2");
        }
        assertEquals(0.0, dx[0] + dx[1] + dx[2] + dx[3], 1e-6, "中心零漂移");
        assertEquals(0.0, dy[0] + dy[1] + dy[2] + dy[3], 1e-6, "中心零漂移");

        // 细长斜向拖尾四边形：锐角外扩必须被截断到 √2，防止甩出尖刺
        double[] skewX = {0, 2, 102, 100};
        double[] skewY = {0, 0, 32, 32};
        QuadGlowPainter.computeOffsetDirections(skewX, skewY, dx, dy);
        for (int i = 0; i < 4; i++) {
            assertTrue(Math.hypot(dx[i], dy[i]) <= sqrt2 + 1e-6, "锐角外扩模长不得超过 √2");
        }
    }

    @Test
    void trailPanelPaintsQuadGlowAndFollowsThemeAccent() {
        var config = new NeovideConfig();
        config.followTheme = true;
        config.useShadow = true;
        var panel = new CaretTrailPanel(config, new Color(0x00, 0xFF, 0x88));
        panel.setBounds(0, 0, 120, 80);
        panel.updateGlowRadius(2, 24);
        panel.beginQuads();
        panel.addQuad(new double[]{20, 60, 62, 22}, new double[]{20, 20, 44, 44}, 1.0f);

        var image = new BufferedImage(120, 80, BufferedImage.TYPE_INT_ARGB);
        var g = image.createGraphics();
        try {
            panel.paint(g);
        } finally {
            g.dispose();
        }
        int centerRgb = image.getRGB(40, 32);
        assertEquals(0x00FF88, centerRgb & 0xFFFFFF, "开启跟随主题色时应采用传入主题强调色");
    }

    @Test
    void stateNormalizationAndLegacyXmlCompatibility() {
        var state = new NeovideCursorState();
        assertFalse(state.enabled, "Woodfish 已有拖尾开关，Neovide 拖尾应默认关闭");
        state.tailColor = "not-a-color";
        state.shadowColor = "8be9fd";
        state.tailOpacity = 99f;
        state.glowOpacity = -2f;
        state.animationLength = 0.04f;
        state.shortAnimationLength = 0.2f;
        state.glowLayers = 999;
        state.cursorWidth = 0f;
        state.trailMode = null;
        state.normalize();

        assertEquals(NeovideCursorState.DEFAULT_COLOR, state.tailColor);
        assertEquals("#8be9fd", state.shadowColor);
        assertEquals(1.0f, state.tailOpacity);
        assertEquals(0.0f, state.glowOpacity);
        assertEquals(0.04f, state.shortAnimationLength, "短距离时长不得大于常规时长");
        assertEquals(16, state.glowLayers);
        assertEquals(1.0f, state.cursorWidth);
        assertEquals(NeovideTrailMode.SPRING, state.trailMode);

        // 旧版不含 neovideCursor 字段的 XML 应无缝反序列化
        var legacyXml = new Element("WoodfishState");
        legacyXml.addContent(new Element("option").setAttribute("name", "hueShift").setAttribute("value", "24.0"));
        WoodfishState restored = XmlSerializer.deserialize(legacyXml, WoodfishState.class).normalize();
        assertEquals(24.0, restored.hueShift);
        assertNotNull(restored.neovideCursor);
        assertFalse(restored.neovideCursor.enabled);
    }

    @Test
    void editorEligibilityRejectsOneLineInputsConsolesAndDisposedEditors() {
        assertTrue(NeovideCaretManager.isEligibleKind(false, false, true, EditorKind.MAIN_EDITOR));
        assertTrue(NeovideCaretManager.isEligibleKind(false, false, true, EditorKind.DIFF));
        assertTrue(NeovideCaretManager.isEligibleKind(false, false, true, EditorKind.PREVIEW));

        assertFalse(NeovideCaretManager.isEligibleKind(false, true, true, EditorKind.MAIN_EDITOR), "必须过滤单行输入框");
        assertFalse(NeovideCaretManager.isEligibleKind(false, false, true, EditorKind.CONSOLE), "不应挂载到控制台");
        assertFalse(NeovideCaretManager.isEligibleKind(false, false, true, EditorKind.UNTYPED));
        assertFalse(NeovideCaretManager.isEligibleKind(true, false, true, EditorKind.MAIN_EDITOR));
        assertFalse(NeovideCaretManager.isEligibleKind(false, false, false, EditorKind.MAIN_EDITOR));
    }

    @Test
    void nativeCaretGuardOnlyOverridesPerEditorDelegateAndNeverMutatesGlobalScheme() {
        var global = new EditorColorsSchemeImpl(null);
        Color originalCaret = new Color(0xEA, 0xCD, 0x61);
        global.setColor(EditorColors.CARET_COLOR, originalCaret);

        // 对非 DelegateColorScheme（即全局方案本身）必须拒绝写入，彻底杜绝落盘污染
        assertFalse(NativeCaretGuard.hideInScheme(global));
        assertEquals(originalCaret, global.getColor(EditorColors.CARET_COLOR));

        // 未覆写 setColor 的 DelegateColorScheme 基类包装器会默认透传到底层全局方案，必须同样拒绝
        var passThroughWrapper = new DelegateColorScheme(global) {};
        assertFalse(NativeCaretGuard.isIsolatedDelegate(passThroughWrapper));
        assertFalse(NativeCaretGuard.hideInScheme(passThroughWrapper));
        assertEquals(originalCaret, global.getColor(EditorColors.CARET_COLOR), "透传包装器不得改脏全局光标色");

        // 模拟 EditorImpl 的单编辑器内存 DelegateColorScheme
        var perEditor = new DelegateColorScheme(global) {
            private final Map<ColorKey, Color> own = new HashMap<>();

            @Override
            public Color getColor(ColorKey key) {
                return own.containsKey(key) ? own.get(key) : getDelegate().getColor(key);
            }

            @Override
            public void setColor(ColorKey key, Color color) {
                if (color == AbstractColorsScheme.INHERITED_COLOR_MARKER) own.remove(key);
                else own.put(key, color);
            }
        };

        assertTrue(NativeCaretGuard.hideInScheme(perEditor));
        assertEquals(0, perEditor.getColor(EditorColors.CARET_COLOR).getAlpha(), "当前编辑器代理光标应隐藏");
        assertEquals(originalCaret, global.getColor(EditorColors.CARET_COLOR), "全局配色方案必须保持完全不变");
        assertEquals(originalCaret, NativeCaretGuard.visibleCaretColor(perEditor), "跟随主题色应穿透代理读取真实光标色");

        assertTrue(NativeCaretGuard.restoreInScheme(perEditor));
        assertEquals(originalCaret, perEditor.getColor(EditorColors.CARET_COLOR), "恢复后应重新继承全局光标色");
    }
}
