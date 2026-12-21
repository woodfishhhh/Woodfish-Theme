package com.github.yyyyolo7a79.woodfish.cursor;

/**
 * 拖尾四边形的单个角点：按运动方向与角点方向的对齐度分配滞后系数与硬吸附。
 */
public final class TrailCorner {
    private final double relativeX;
    private final double relativeY;
    private final double relativeNormX;
    private final double relativeNormY;
    private final DampedSpring springX;
    private final DampedSpring springY;
    private final NeovideConfig config;
    private double currentX;
    private double currentY;
    private double previousDestX = -1e5;
    private double previousDestY = -1e5;

    public TrailCorner(double relativeX, double relativeY, NeovideConfig config) {
        this.relativeX = relativeX;
        this.relativeY = relativeY;
        this.config = config;
        double len = Math.hypot(relativeX, relativeY);
        this.relativeNormX = len != 0 ? relativeX / len : 0;
        this.relativeNormY = len != 0 ? relativeY / len : 0;
        this.springX = new DampedSpring(config.animationLength);
        this.springY = new DampedSpring(config.animationLength);
    }

    private double destX(double centerX, double width) { return centerX + relativeX * width; }
    private double destY(double centerY, double height) { return centerY + relativeY * height; }

    public double calculateDirectionAlignment(double width, double height, double centerX, double centerY) {
        double dx = destX(centerX, width) - currentX;
        double dy = destY(centerY, height) - currentY;
        double len = Math.hypot(dx, dy);
        return len == 0 ? 0 : (dx / len) * relativeNormX + (dy / len) * relativeNormY;
    }

    public void jump(double width, double height, double centerX, double centerY, int rank, double charWidth) {
        double dx = destX(centerX, width) - previousDestX;
        double jumpX = dx / width;
        double jumpY = (destY(centerY, height) - previousDestY) / height;
        double len = Math.hypot(jumpX, jumpY);
        double alignment = len == 0 ? 0 : (jumpX / len) * relativeNormX + (jumpY / len) * relativeNormY;
        double shortUnitX = Math.max(width, charWidth * config.shortMoveMinChars / config.shortMoveThreshold);
        boolean isShortMove = Math.hypot(dx / shortUnitX, jumpY) <= config.shortMoveThreshold;
        double baseTime = isShortMove ? config.shortAnimationLength : config.animationLength;
        boolean useSnap = config.useHardSnap && alignment > config.leadingSnapThreshold;
        double factor = useSnap ? config.leadingSnapFactor
                : (rank < config.trailFactors.length ? config.trailFactors[rank] : 1.0f);
        double animLen = useSnap ? config.snapAnimationLength : baseTime * Math.clamp(factor, 0.0, 1.0);
        springX.setAnimationLength(animLen);
        springY.setAnimationLength(animLen);
        if (animLen > config.animationResetThreshold) {
            springX.reset();
            springY.reset();
        }
    }

    public boolean update(double width, double height, double centerX, double centerY, double dt, boolean immediate) {
        double dx = destX(centerX, width);
        double dy = destY(centerY, height);
        if (dx != previousDestX || dy != previousDestY) {
            springX.setPosition(dx - currentX);
            springY.setPosition(dy - currentY);
            previousDestX = dx;
            previousDestY = dy;
        }
        if (immediate) {
            snapDirect(dx, dy);
            return false;
        }
        springX.update(dt);
        springY.update(dt);
        double maxDist = Math.max(width, height) * config.maxTrailDistanceFactor;
        clampSpring(springX, maxDist);
        clampSpring(springY, maxDist);
        currentX = dx - springX.getPosition();
        currentY = dy - springY.getPosition();
        return Math.abs(springX.getPosition()) > 0.5 || Math.abs(springY.getPosition()) > 0.5;
    }

    public void snapTo(double width, double height, double centerX, double centerY) {
        snapDirect(destX(centerX, width), destY(centerY, height));
    }

    public void placeAt(double x, double y) {
        snapDirect(x, y);
    }

    private void snapDirect(double x, double y) {
        currentX = previousDestX = x;
        currentY = previousDestY = y;
        springX.reset();
        springY.reset();
    }

    private static void clampSpring(DampedSpring spring, double max) {
        double p = spring.getPosition();
        if (p > max) spring.setPosition(max);
        else if (p < -max) spring.setPosition(-max);
    }

    public double getCurrentX() { return currentX; }
    public double getCurrentY() { return currentY; }
    public double getOffsetMagnitude() { return Math.hypot(springX.getPosition(), springY.getPosition()); }
}
