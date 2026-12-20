package com.github.yyyyolo7a79.woodfish.cursor;

/**
 * 临界阻尼弹簧解析解：按时间步长 dt 直接推进到精确位置与速度，不受帧率波动影响。
 */
public final class DampedSpring {
    private double position;
    private double velocity;
    private double animationLength;

    public DampedSpring(double animationLength) {
        this.animationLength = animationLength;
    }

    public void setAnimationLength(double animationLength) {
        this.animationLength = animationLength;
    }

    public double getPosition() {
        return position;
    }

    public void setPosition(double position) {
        this.position = position;
    }

    public boolean update(double dt) {
        if (animationLength <= dt || Math.abs(position) < 0.001) {
            position = 0.0;
            velocity = 0.0;
            return false;
        }
        double o = 4.0 / animationLength;
        double c = Math.exp(-o * dt);
        double a = position;
        double b = position * o + velocity;
        position = (a + b * dt) * c;
        velocity = c * (-a * o - b * dt * o + b);
        return Math.abs(position) >= 0.01;
    }

    public void reset() {
        position = 0.0;
        velocity = 0.0;
    }
}
