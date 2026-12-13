import { sanitizeEnum } from './sanitize';

export const PERFORMANCE_MODES = ['standard', 'performance'] as const;
export type PerformanceMode = (typeof PERFORMANCE_MODES)[number];

export interface PerformanceModeSpec {
  readonly id: PerformanceMode;
  readonly label: string;
  readonly labelEn: string;
  readonly description: string;
  readonly descriptionEn: string;
}

export const PERFORMANCE_MODE_SPECS: readonly PerformanceModeSpec[] = /* @__PURE__ */ Object.freeze(
  [
    Object.freeze({
      id: 'standard' as const,
      label: '标准模式',
      labelEn: 'Standard',
      description: '完整呈现窗口背景、正文彩虹渐变、流光边框与浮层毛玻璃效果',
      descriptionEn:
        'Full window background, rainbow reply gradients, animated thread ring, and frosted overlays',
    }),
    Object.freeze({
      id: 'performance' as const,
      label: '流畅模式',
      labelEn: 'Performance',
      description:
        '专为 Windows 10 与核显滚动优化：保留配色、字体与苹果圆角，关闭全屏透明叠加、正文彩虹重绘、流光动画与大半径阴影',
      descriptionEn:
        'Optimized for smooth scrolling on Windows 10 and integrated GPUs: keeps palettes, typography, and squircle corners while disabling full-window transparency, rainbow text repaints, animated halos, and heavy shadows',
    }),
  ]
);

export const DEFAULT_PERFORMANCE_MODE: PerformanceMode = 'standard';

export function normalizePerformanceMode(value: unknown): PerformanceMode {
  return sanitizeEnum(value, PERFORMANCE_MODES, DEFAULT_PERFORMANCE_MODE);
}
