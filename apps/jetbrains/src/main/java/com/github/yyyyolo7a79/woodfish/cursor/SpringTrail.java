package com.github.yyyyolo7a79.woodfish.cursor;

/** 单个光标的四角弹簧拖尾状态与快速路径缓存。 */
final class SpringTrail {
    private static final double[][] CORNER_RELATIVE = {
            {-0.5, -0.5}, {0.5, -0.5}, {0.5, 0.5}, {-0.5, 0.5}
    };

    final TrailCorner[] corners;
    double centerX;
    double centerY;
    private double width;
    private double height;
    private int lastLine = Integer.MIN_VALUE;
    private int lastColumn = Integer.MIN_VALUE;
    private long lastStamp = Long.MIN_VALUE;
    private boolean jumped;
    private boolean initialized;
    private double maxOffset;

    SpringTrail(NeovideConfig config) {
        corners = new TrailCorner[CORNER_RELATIVE.length];
        for (int i = 0; i < CORNER_RELATIVE.length; i++) {
            corners[i] = new TrailCorner(CORNER_RELATIVE[i][0], CORNER_RELATIVE[i][1], config);
        }
    }

    boolean isInitialized() { return initialized; }

    boolean isAt(int line, int column, long stamp) {
        return line == lastLine && column == lastColumn && stamp == lastStamp;
    }

    void markAt(int line, int column, long stamp) {
        lastLine = line;
        lastColumn = column;
        lastStamp = stamp;
    }

    void startFrom(SpringTrail source) {
        if (!source.initialized) return;
        for (int i = 0; i < corners.length; i++) {
            corners[i].placeAt(source.corners[i].getCurrentX(), source.corners[i].getCurrentY());
        }
        width = source.width;
        height = source.height;
        initialized = true;
    }

    boolean setTarget(double cx, double cy, double w, double h) {
        if (initialized && cx == centerX && cy == centerY && w == width && h == height) return false;
        centerX = cx;
        centerY = cy;
        width = w;
        height = h;
        if (!initialized) {
            snapToTarget();
            initialized = true;
        } else {
            jumped = true;
        }
        return true;
    }

    void snapToTarget() {
        for (TrailCorner corner : corners) corner.snapTo(width, height, centerX, centerY);
        jumped = false;
        maxOffset = 0;
    }

    boolean update(double dt, double charWidth) {
        if (jumped) {
            assignRanks(charWidth);
            jumped = false;
        }
        boolean animating = false;
        maxOffset = 0;
        for (TrailCorner corner : corners) {
            if (corner.update(width, height, centerX, centerY, dt, false)) animating = true;
            maxOffset = Math.max(maxOffset, corner.getOffsetMagnitude());
        }
        return animating;
    }

    double maxOffset() { return maxOffset; }

    private void assignRanks(double charWidth) {
        double[] alignment = new double[corners.length];
        for (int i = 0; i < corners.length; i++) {
            alignment[i] = corners[i].calculateDirectionAlignment(width, height, centerX, centerY);
        }
        for (int i = 0; i < corners.length; i++) {
            int rank = 0;
            for (double other : alignment) {
                if (other < alignment[i]) rank++;
            }
            corners[i].jump(width, height, centerX, centerY, rank, charWidth);
        }
    }
}
