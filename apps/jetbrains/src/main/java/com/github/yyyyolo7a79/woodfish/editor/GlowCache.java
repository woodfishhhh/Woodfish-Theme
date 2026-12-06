package com.github.yyyyolo7a79.woodfish.editor;

import java.util.*;

/** Thread-safe byte-budgeted LRU cache of rasterized glow images. */
final class GlowCache {
    private final long budgetBytes;
    private final LinkedHashMap<GlowSpec, GlowImage> map = new LinkedHashMap<>(256, 0.75f, true);
    private long usedBytes;

    GlowCache(long budgetBytes) { this.budgetBytes = budgetBytes; }

    synchronized GlowImage get(GlowSpec spec) { return map.get(spec); }
    synchronized void clear() {
        map.clear();
        usedBytes = 0;
    }
    synchronized long usedBytes() { return usedBytes; }
    synchronized int size() { return map.size(); }
    long budgetBytes() { return budgetBytes; }

    synchronized void put(GlowSpec spec, GlowImage image) {
        GlowImage prev = map.put(spec, image);
        if (prev != null) usedBytes -= cost(spec, prev);
        usedBytes += cost(spec, image);
        for (var it = map.entrySet().iterator(); usedBytes > budgetBytes && map.size() > 1 && it.hasNext(); ) {
            var eldest = it.next();
            if (eldest.getKey() == spec) continue;
            usedBytes -= cost(eldest.getKey(), eldest.getValue());
            it.remove();
        }
    }

    private static long cost(GlowSpec spec, GlowImage image) { return spec.approximateBytes() + image.bytes(); }
}
