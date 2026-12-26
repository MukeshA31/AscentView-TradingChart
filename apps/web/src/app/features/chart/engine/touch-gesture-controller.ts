export type TouchInteractionMode =
  | 'IDLE'
  | 'TOUCH_PENDING'
  | 'PANNING'
  | 'CROSSHAIR_INSPECTION'
  | 'CROSSHAIR_PINNED'
  | 'PINCH_ZOOM'
  | 'AXIS_SCALING'
  | 'DRAWING';

export type CrosshairActivationMode = 'long_press' | 'always_active' | 'disabled';
export type CrosshairTouchOffsetMode = 'direct' | 'offset';

export interface TouchInteractionConfig {
  activationMode: CrosshairActivationMode;
  longPressDurationMs: number;
  movementThresholdPx: number;
  retainCrosshairOnRelease: boolean;
  dismissCrosshairOnNextTouch: boolean;
  touchOffsetMode: CrosshairTouchOffsetMode;
  snapToCandle: boolean;
  enableHapticFeedback: boolean;
}

export const DEFAULT_TOUCH_INTERACTION_CONFIG: TouchInteractionConfig = {
  activationMode: 'long_press',
  longPressDurationMs: 350,
  movementThresholdPx: 8,
  retainCrosshairOnRelease: true,
  dismissCrosshairOnNextTouch: true,
  touchOffsetMode: 'direct',
  snapToCandle: true,
  enableHapticFeedback: false,
};

const STORAGE_KEY = 'ascentview_touch_interactions';

export function loadTouchInteractionConfig(): TouchInteractionConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TOUCH_INTERACTION_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_TOUCH_INTERACTION_CONFIG,
      ...parsed,
      longPressDurationMs: Math.max(250, Math.min(600, Number(parsed.longPressDurationMs) || 350)),
    };
  } catch {
    return { ...DEFAULT_TOUCH_INTERACTION_CONFIG };
  }
}

export function saveTouchInteractionConfig(config: TouchInteractionConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export interface TouchPoint {
  x: number;
  y: number;
}

export interface TouchControllerCallbacks {
  onModeChange?: (mode: TouchInteractionMode) => void;
  onActivateCrosshair: (pt: TouchPoint) => void;
  onMoveCrosshair: (pt: TouchPoint) => void;
  onDismissCrosshair: () => void;
  onBeginPan: (pt: TouchPoint) => void;
}

/**
 * Centralized state machine for mobile/tablet touch gestures on the chart canvas.
 * Ensures chart panning and crosshair inspection are strictly mutually exclusive.
 */
export class TouchGestureController {
  private mode: TouchInteractionMode = 'IDLE';
  private config: TouchInteractionConfig;
  private startPoint: TouchPoint = { x: 0, y: 0 };
  private lastPoint: TouchPoint = { x: 0, y: 0 };
  private pinnedPoint: TouchPoint | null = null;
  private activePointerId: number | null = null;
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly callbacks: TouchControllerCallbacks,
    initialConfig?: TouchInteractionConfig
  ) {
    this.config = initialConfig ? { ...initialConfig } : loadTouchInteractionConfig();
  }

  getMode(): TouchInteractionMode {
    return this.mode;
  }

  getConfig(): TouchInteractionConfig {
    return { ...this.config };
  }

  updateConfig(partial: Partial<TouchInteractionConfig>): void {
    this.config = { ...this.config, ...partial };
    saveTouchInteractionConfig(this.config);
  }

  resetConfig(): TouchInteractionConfig {
    this.config = { ...DEFAULT_TOUCH_INTERACTION_CONFIG };
    saveTouchInteractionConfig(this.config);
    return this.getConfig();
  }

  getPinnedPoint(): TouchPoint | null {
    return this.pinnedPoint ? { ...this.pinnedPoint } : null;
  }

  applyTouchOffset(pt: TouchPoint, maxWidth: number, maxHeight: number): TouchPoint {
    const yOffset = this.config.touchOffsetMode === 'offset' ? -26 : 0;
    return {
      x: Math.max(0, Math.min(maxWidth, pt.x)),
      y: Math.max(0, Math.min(maxHeight, pt.y + yOffset)),
    };
  }

  private setMode(next: TouchInteractionMode): void {
    if (this.mode !== next) {
      this.mode = next;
      this.callbacks.onModeChange?.(next);
    }
  }

  private clearTimer(): void {
    if (this.longPressTimer !== null) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  onSingleTouchDown(
    pointerId: number,
    pt: TouchPoint,
    context: { isAxis?: boolean; isDrawing?: boolean } = {}
  ): void {
    this.clearTimer();
    this.activePointerId = pointerId;
    this.startPoint = { ...pt };
    this.lastPoint = { ...pt };

    if (this.mode === 'CROSSHAIR_PINNED' && this.config.dismissCrosshairOnNextTouch) {
      this.pinnedPoint = null;
      this.callbacks.onDismissCrosshair();
    }

    if (context.isAxis) {
      this.setMode('AXIS_SCALING');
      return;
    }
    if (context.isDrawing) {
      this.setMode('DRAWING');
      return;
    }

    if (this.config.activationMode === 'always_active') {
      this.setMode('CROSSHAIR_INSPECTION');
      this.callbacks.onActivateCrosshair(pt);
      return;
    }

    this.setMode('TOUCH_PENDING');

    if (this.config.activationMode === 'long_press') {
      this.longPressTimer = setTimeout(() => {
        this.longPressTimer = null;
        if (this.mode === 'TOUCH_PENDING') {
          this.setMode('CROSSHAIR_INSPECTION');
          if (this.config.enableHapticFeedback && typeof navigator !== 'undefined' && navigator.vibrate) {
            try {
              navigator.vibrate(12);
            } catch {
              // Ignore vibration errors
            }
          }
          this.callbacks.onActivateCrosshair(this.lastPoint);
        }
      }, this.config.longPressDurationMs);
    }
  }

  onSecondTouchDown(): void {
    this.clearTimer();
    if (this.mode === 'CROSSHAIR_INSPECTION' || this.mode === 'CROSSHAIR_PINNED') {
      this.pinnedPoint = null;
      this.callbacks.onDismissCrosshair();
    }
    this.setMode('PINCH_ZOOM');
  }

  onTouchMove(pointerId: number, pt: TouchPoint): 'PAN' | 'CROSSHAIR' | 'PINCH' | 'AXIS' | 'DRAW' | 'NONE' {
    if (this.mode === 'PINCH_ZOOM') return 'PINCH';
    if (this.mode === 'AXIS_SCALING') return 'AXIS';
    if (this.mode === 'DRAWING') return 'DRAW';
    if (this.activePointerId !== null && pointerId !== this.activePointerId) return 'NONE';

    this.lastPoint = { ...pt };

    if (this.mode === 'TOUCH_PENDING') {
      const dist = Math.hypot(pt.x - this.startPoint.x, pt.y - this.startPoint.y);
      if (dist > this.config.movementThresholdPx) {
        this.clearTimer();
        this.setMode('PANNING');
        this.callbacks.onBeginPan(this.startPoint);
        return 'PAN';
      }
      return 'NONE';
    }

    if (this.mode === 'PANNING') {
      return 'PAN';
    }

    if (this.mode === 'CROSSHAIR_INSPECTION') {
      this.callbacks.onMoveCrosshair(pt);
      return 'CROSSHAIR';
    }

    return 'NONE';
  }

  onTouchUp(pointerId: number, remainingPointers: number): void {
    this.clearTimer();

    if (this.mode === 'PINCH_ZOOM') {
      if (remainingPointers === 0) {
        this.activePointerId = null;
        this.setMode('IDLE');
      }
      return;
    }

    if (this.activePointerId !== null && pointerId !== this.activePointerId) {
      return;
    }

    this.activePointerId = null;

    if (this.mode === 'CROSSHAIR_INSPECTION') {
      if (this.config.retainCrosshairOnRelease) {
        this.pinnedPoint = { ...this.lastPoint };
        this.setMode('CROSSHAIR_PINNED');
      } else {
        this.pinnedPoint = null;
        this.callbacks.onDismissCrosshair();
        this.setMode('IDLE');
      }
      return;
    }

    this.setMode('IDLE');
  }

  cancel(): void {
    this.clearTimer();
    this.activePointerId = null;
    if (this.mode === 'CROSSHAIR_INSPECTION') {
      this.pinnedPoint = null;
      this.callbacks.onDismissCrosshair();
    }
    this.setMode('IDLE');
  }

  destroy(): void {
    this.clearTimer();
    this.activePointerId = null;
    this.pinnedPoint = null;
    this.mode = 'IDLE';
  }
}
