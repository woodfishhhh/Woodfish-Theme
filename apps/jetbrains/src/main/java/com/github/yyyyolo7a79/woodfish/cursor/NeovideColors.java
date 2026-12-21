package com.github.yyyyolo7a79.woodfish.cursor;

import java.awt.Color;

/** HEX 颜色解析（支持 #RGB / #RRGGBB / #RRGGBBAA）与透明度叠加工具。 */
public final class NeovideColors {
    private NeovideColors() {}

    public static Color parse(String hex, float opacity) {
        try {
            String expanded = expandHex(hex);
            if (expanded == null) return Color.BLACK;
            int r = Integer.parseInt(expanded.substring(0, 2), 16);
            int g = Integer.parseInt(expanded.substring(2, 4), 16);
            int b = Integer.parseInt(expanded.substring(4, 6), 16);
            int a = Integer.parseInt(expanded.substring(6, 8), 16);
            float alpha = (a / 255.0f) * clamp01(opacity);
            return new Color(r, g, b, Math.round(alpha * 255));
        } catch (RuntimeException e) {
            return Color.BLACK;
        }
    }

    public static Color withOpacity(Color base, float opacity) {
        if (base == null) return Color.BLACK;
        int alpha = Math.round((base.getAlpha() / 255.0f) * clamp01(opacity) * 255);
        return new Color(base.getRed(), base.getGreen(), base.getBlue(), Math.clamp(alpha, 0, 255));
    }

    public static Color opaqueRgb(String hex) {
        return new Color(parse(hex, 1.0f).getRGB() & 0xFFFFFF);
    }

    private static String expandHex(String hex) {
        if (hex == null) return null;
        String h = hex.startsWith("#") ? hex.substring(1) : hex;
        if (h.length() == 3) {
            return "" + h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2) + "FF";
        }
        if (h.length() == 6) return h + "FF";
        return h.length() == 8 ? h : null;
    }

    private static float clamp01(float v) {
        return v < 0 ? 0 : Math.min(v, 1);
    }
}
