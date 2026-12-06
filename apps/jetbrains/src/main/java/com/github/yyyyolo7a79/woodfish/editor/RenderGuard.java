package com.github.yyyyolo7a79.woodfish.editor;

import com.intellij.openapi.diagnostic.*;

/** Per-editor circuit breaker tripping after consecutive paint failures (EDT only). */
final class RenderGuard {
    private static final Logger LOG = Logger.getInstance(RenderGuard.class);
    static final int MAX_CONSECUTIVE_FAILURES = 3;

    private int consecutiveFailures;
    private boolean tripped, logged;

    boolean isTripped() { return tripped; }
    void success() { consecutiveFailures = 0; }

    boolean failure(Throwable t, String where) {
        if (t instanceof ControlFlowException) return false;
        if (tripped || ++consecutiveFailures < MAX_CONSECUTIVE_FAILURES && !(t instanceof VirtualMachineError)) {
            LOG.debug("woodfish: " + where + " 绘制失败", t);
            return false;
        }
        tripped = true;
        if (!logged) {
            logged = true;
            LOG.warn("woodfish: " + where + " 连续绘制失败，已停用该编辑器的渐变与发光（重新打开编辑器可恢复）", t);
        }
        return true;
    }
}
