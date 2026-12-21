package com.github.yyyyolo7a79.woodfish.settings;

/** Neovide 光标拖尾渲染模式：弹簧拉伸或历史残影。 */
public enum NeovideTrailMode {
    /** 四角阻尼弹簧拉伸成四边形（Neovide 原版效果）。 */
    SPRING,
    /** 记录真实历史位置并补插值点，低帧率下轨迹不失真。 */
    AFTERIMAGE
}
