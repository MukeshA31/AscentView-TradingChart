import { TouchGestureController } from './touch-gesture-controller';

describe('TouchGestureController', () => {
  let controller: TouchGestureController;
  let events: string[];

  beforeEach(() => {
    events = [];
    controller = new TouchGestureController(
      {
        onModeChange: (m) => events.push(`mode:${m}`),
        onActivateCrosshair: (pt) => events.push(`activate:${pt.x},${pt.y}`),
        onMoveCrosshair: (pt) => events.push(`move:${pt.x},${pt.y}`),
        onDismissCrosshair: () => events.push('dismiss'),
        onBeginPan: (pt) => events.push(`pan:${pt.x},${pt.y}`),
      },
      {
        activationMode: 'long_press',
        longPressDurationMs: 350,
        movementThresholdPx: 8,
        retainCrosshairOnRelease: true,
        dismissCrosshairOnNextTouch: true,
        touchOffsetMode: 'direct',
        snapToCandle: true,
        enableHapticFeedback: false,
      }
    );
  });

  afterEach(() => {
    controller.destroy();
  });

  it('transitions IDLE -> TOUCH_PENDING -> PANNING -> IDLE on immediate drag', () => {
    controller.onSingleTouchDown(1, { x: 100, y: 100 });
    expect(controller.getMode()).toBe('TOUCH_PENDING');

    const action = controller.onTouchMove(1, { x: 120, y: 100 });
    expect(action).toBe('PAN');
    expect(controller.getMode()).toBe('PANNING');
    expect(events).toContain('pan:100,100');

    controller.onTouchUp(1, 0);
    expect(controller.getMode()).toBe('IDLE');
  });

  it('activates CROSSHAIR_INSPECTION after long press and pins on release', async () => {
    controller.onSingleTouchDown(1, { x: 150, y: 200 });
    await new Promise((r) => setTimeout(r, 380));

    expect(controller.getMode()).toBe('CROSSHAIR_INSPECTION');
    expect(events).toContain('activate:150,200');

    const moveAction = controller.onTouchMove(1, { x: 175, y: 190 });
    expect(moveAction).toBe('CROSSHAIR');
    expect(events).toContain('move:175,190');
    expect(events.some((e) => e.startsWith('pan:'))).toBe(false);

    controller.onTouchUp(1, 0);
    expect(controller.getMode()).toBe('CROSSHAIR_PINNED');
    expect(controller.getPinnedPoint()).toEqual({ x: 175, y: 190 });
  });

  it('dismisses pinned crosshair on next touch and returns to panning on drag', async () => {
    controller.onSingleTouchDown(1, { x: 150, y: 200 });
    await new Promise((r) => setTimeout(r, 380));
    controller.onTouchUp(1, 0);
    expect(controller.getMode()).toBe('CROSSHAIR_PINNED');

    controller.onSingleTouchDown(2, { x: 100, y: 100 });
    expect(events).toContain('dismiss');
    expect(controller.getMode()).toBe('TOUCH_PENDING');

    const action = controller.onTouchMove(2, { x: 125, y: 100 });
    expect(action).toBe('PAN');
    expect(controller.getMode()).toBe('PANNING');
  });

  it('cancels long press and enters PINCH_ZOOM on second finger', () => {
    controller.onSingleTouchDown(1, { x: 100, y: 100 });
    controller.onSecondTouchDown();
    expect(controller.getMode()).toBe('PINCH_ZOOM');

    controller.onTouchUp(2, 1);
    expect(controller.getMode()).toBe('PINCH_ZOOM');

    controller.onTouchUp(1, 0);
    expect(controller.getMode()).toBe('IDLE');
  });
});
