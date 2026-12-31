import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { of, Subject } from 'rxjs';
import { ChartContainerComponent } from './chart-container.component';
import { ChartMarketDataService, CandleResponse, ILiveTickMessage } from '../services/chart-market-data.service';
import { WorkstationStateService } from '../../../core/state/workstation.state';
import { DrawingStateService } from '../drawing/services/drawing-state.service';
import { IndicatorStateService } from '../indicators/services/indicator-state.service';
import { MultiChartSyncBusService } from '../multi-chart/services/multi-chart-sync-bus.service';
import { MultiChartWorkspaceService } from '../multi-chart/services/multi-chart-workspace.service';
import { ICandle, DEFAULT_CHART_INTERACTION, DEFAULT_CHART_SETTINGS } from '../models/chart-models';
import { CoordinateTransformer } from '../engine/coordinate-transformer';

function createMockCandles(count: number, endTime: number, stepMs: number = 15 * 60 * 1000, startPrice: number = 1350): ICandle[] {
  const list: ICandle[] = [];
  for (let i = 0; i < count; i++) {
    const ts = endTime - (count - 1 - i) * stepMs;
    const base = startPrice + Math.sin(i / 5) * 10;
    list.push({
      timestamp: ts,
      open: Number(base.toFixed(2)),
      high: Number((base + 4).toFixed(2)),
      low: Number((base - 4).toFixed(2)),
      close: Number((base + 1).toFixed(2)),
      volume: 10000 + i * 50
    });
  }
  return list;
}

function makePointerEvent(
  clientX: number,
  clientY: number,
  opts: Partial<{ pointerId: number; button: number; pointerType: string }> = {}
): PointerEvent {
  return {
    clientX,
    clientY,
    pointerId: opts.pointerId ?? 1,
    button: opts.button ?? 0,
    pointerType: opts.pointerType ?? 'mouse',
    preventDefault: jest.fn()
  } as unknown as PointerEvent;
}

describe('ChartContainerComponent — Phase 19 Hand Tool, Panning & Axis Navigation', () => {
  let fixture: ComponentFixture<ChartContainerComponent>;
  let component: ChartContainerComponent;
  let state: WorkstationStateService;
  let drawingState: DrawingStateService;
  let indicatorState: IndicatorStateService;
  let syncBus: MultiChartSyncBusService;
  let tickStream$: Subject<ILiveTickMessage>;
  let mockMarketData: {
    getHistoricalCandles: jest.Mock;
    connectLiveStream: jest.Mock;
    getLiveQuotes: jest.Mock;
    liveTicks$: Subject<ILiveTickMessage>;
  };

  const nowAligned = Math.floor(Date.now() / (15 * 60 * 1000)) * (15 * 60 * 1000);
  const initialBars = createMockCandles(150, nowAligned);

  beforeEach(async () => {
    localStorage.clear();
    tickStream$ = new Subject<ILiveTickMessage>();

    // Polyfill HTMLCanvasElement getContext & ResizeObserver in JSDOM
    if (typeof (globalThis as any).ResizeObserver === 'undefined') {
      (globalThis as any).ResizeObserver = class {
        observe() {}
        disconnect() {}
      };
    }

    HTMLCanvasElement.prototype.getContext = jest.fn(() => ({
      resetTransform: jest.fn(),
      scale: jest.fn(),
      clearRect: jest.fn(),
      fillRect: jest.fn(),
      strokeRect: jest.fn(),
      beginPath: jest.fn(),
      moveTo: jest.fn(),
      lineTo: jest.fn(),
      stroke: jest.fn(),
      fill: jest.fn(),
      arc: jest.fn(),
      closePath: jest.fn(),
      setLineDash: jest.fn(),
      fillText: jest.fn(),
      measureText: (text:string)=>({width:text.length*7}),
      rect: jest.fn(),
      roundRect: jest.fn(),
      translate: jest.fn(),
      rotate: jest.fn(),
      clip: jest.fn(),
      save: jest.fn(),
      restore: jest.fn(),
      createLinearGradient: jest.fn(() => ({ addColorStop: jest.fn() }))
    })) as any;

    mockMarketData = {
      getHistoricalCandles: jest.fn((symbol: string, tf: string, count: number, before?: number) => {
        if (before) {
          const older = createMockCandles(50, before - 15 * 60 * 1000, 15 * 60 * 1000, 1320);
          return of({ symbol, timeframe: tf, count: older.length, hasMore: false, candles: older } as CandleResponse);
        }
        return of({ symbol, timeframe: tf, count: initialBars.length, hasMore: true, candles: initialBars } as CandleResponse);
      }),
      connectLiveStream: jest.fn(() => tickStream$.asObservable()),
      getLiveQuotes: jest.fn(() => of([])),
      liveTicks$: tickStream$
    };

    await TestBed.configureTestingModule({
      imports: [ChartContainerComponent, HttpClientTestingModule],
      providers: [
        { provide: ChartMarketDataService, useValue: mockMarketData },
        WorkstationStateService,
        DrawingStateService,
        IndicatorStateService,
        MultiChartSyncBusService,
        MultiChartWorkspaceService
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(ChartContainerComponent);
    component = fixture.componentInstance;
    state = TestBed.inject(WorkstationStateService);
    state.setTimeframe('15m');
    drawingState = TestBed.inject(DrawingStateService);
    indicatorState = TestBed.inject(IndicatorStateService);
    syncBus = TestBed.inject(MultiChartSyncBusService);

    // Give wrapper realistic dimensions before detectChanges
    Object.defineProperty(component.wrapperRef?.nativeElement || document.createElement('div'), 'getBoundingClientRect', {
      value: () => ({ left: 0, top: 0, width: 865, height: 528, right: 865, bottom: 528 }),
      configurable: true
    });

    fixture.detectChanges();
    Object.defineProperty(component.wrapperRef.nativeElement, 'getBoundingClientRect', {
      value: () => ({ left: 0, top: 0, width: 865, height: 528, right: 865, bottom: 528 }),
      configurable: true
    });
    (component as any).handleResize();
  });

  afterEach(() => {
    fixture.destroy();
  });

  describe('Hand Tool Activation & Cursor States', () => {
    it('activates and deactivates hand tool cleanly and updates cursor state', () => {
      expect(component.overlayCursor()).toBe('crosshair');
      state.selectDrawingTool('hand');
      fixture.detectChanges();

      expect(state.isHandActive()).toBe(true);
      expect(state.isDrawingActive()).toBe(false);
      expect(component.overlayCursor()).toBe('grab');

      component.onPointerDown(makePointerEvent(400, 250));
      expect(component.isPanDragging()).toBe(true);
      expect(component.overlayCursor()).toBe('grabbing');

      component.onPointerUp(makePointerEvent(450, 250));
      expect(component.isPanDragging()).toBe(false);
      expect(component.overlayCursor()).toBe('grab');

      state.selectDrawingTool('hand');
      fixture.detectChanges();
      expect(state.activeDrawingTool()).toBeNull();
      expect(component.overlayCursor()).toBe('crosshair');
    });

    it('prevents text selection while actively dragging', () => {
      state.selectDrawingTool('hand');
      fixture.detectChanges();
      component.onPointerDown(makePointerEvent(300, 200));

      const ev = { preventDefault: jest.fn() } as unknown as Event;
      component.onSelectStart(ev);
      expect(ev.preventDefault).toHaveBeenCalled();

      component.onPointerUp(makePointerEvent(320, 200));
    });
  });

  describe('Horizontal Panning & Blank Right Margin', () => {
    it('pans right to navigate toward older historical candles and left toward newer/right space', () => {
      state.selectDrawingTool('hand');
      fixture.detectChanges();
      const spacing = component.settings.barSpacing; // 9px

      expect(component.getTransformSnapshot().scrollOffset).toBe(0);

      // Drag right by +90px => moves chart right by 10 * sensitivity bars => reveals older bars
      const sens = DEFAULT_CHART_INTERACTION.horizontalPanSensitivity;
      component.onPointerDown(makePointerEvent(400, 250));
      component.onPointerMove(makePointerEvent(490, 250));
      expect(component.getTransformSnapshot().scrollOffset).toBeCloseTo(-10 * sens, 4);

      // Continue dragging left back past latest bar into right-side blank margin
      component.onPointerMove(makePointerEvent(310, 250));
      expect(component.getTransformSnapshot().scrollOffset).toBeCloseTo(10 * sens, 4);

      component.onPointerUp(makePointerEvent(310, 250));
      // Scroll position stays preserved after release (does not reset chart)
      expect(component.getTransformSnapshot().scrollOffset).toBeCloseTo(10 * sens, 4);

      // Dragging very far left clamps cleanly within max right whitespace
      component.onPointerDown(makePointerEvent(600, 250));
      component.onPointerMove(makePointerEvent(600 - 200 * spacing, 250));
      const visibleBars = Math.floor(component.getTransformSnapshot().width / spacing);
      expect(component.getTransformSnapshot().scrollOffset).toBeLessThanOrEqual(Math.max(10, Math.floor(visibleBars * 0.6)));
      component.onPointerUp(makePointerEvent(100, 250));
    });

    it('supports panning past 50 bars across entire historical dataset', () => {
      state.selectDrawingTool('hand');
      fixture.detectChanges();
      const spacing = component.settings.barSpacing;

      const sens = DEFAULT_CHART_INTERACTION.horizontalPanSensitivity;
      component.onPointerDown(makePointerEvent(100, 250));
      component.onPointerMove(makePointerEvent(100 + 80 * spacing, 250));
      expect(component.getTransformSnapshot().scrollOffset).toBeCloseTo(-80 * sens, 4);
      component.onPointerUp(makePointerEvent(100 + 80 * spacing, 250));
    });
  });

  describe('Historical Boundary Loading During Pan', () => {
    it('loads older candles once near left boundary, deduplicates, prevents concurrent requests, and preserves visible range without jump', () => {
      const asyncOlder$ = new Subject<CandleResponse>();
      mockMarketData.getHistoricalCandles.mockImplementation((symbol: string, tf: string, count: number, before?: number) => {
        if (before) return asyncOlder$.asObservable();
        return of({ symbol, timeframe: tf, count: initialBars.length, hasMore: true, candles: initialBars } as CandleResponse);
      });

      state.selectDrawingTool('hand');
      fixture.detectChanges();
      const spacing = component.settings.barSpacing;

      const beforeLen = component.candles().length;
      const anchorBar = component.candles()[beforeLen - 80];

      // Pan toward left edge so leftIndex <= 15 (triggers 1 request)
      component.onPointerDown(makePointerEvent(100, 250));
      component.onPointerMove(makePointerEvent(100 + 70 * spacing, 250));
      component.onPointerMove(makePointerEvent(100 + 72 * spacing, 250)); // extra move while request pending
      component.onPointerUp(makePointerEvent(100 + 72 * spacing, 250));

      expect(component.isLoadingOlder()).toBe(true);
      const olderCalls = mockMarketData.getHistoricalCandles.mock.calls.filter(c => c[3] !== undefined);
      expect(olderCalls.length).toBe(1);
      expect(olderCalls[0]).toEqual(['NSE:RELIANCE', '15m', 300, initialBars[0].timestamp]);

      const transformer = new CoordinateTransformer(component.getTransformSnapshot(), spacing, 'normal');
      const xBeforePrepend = transformer.indexToScreenX(beforeLen - 80, beforeLen);

      // Resolve older candles response including 1 overlapping duplicate timestamp to test dedupe
      const older = createMockCandles(50, initialBars[0].timestamp - 15 * 60 * 1000, 15 * 60 * 1000, 1320);
      older.push({ ...initialBars[0] });
      asyncOlder$.next({ symbol: 'NSE:RELIANCE', timeframe: '15m', count: older.length, hasMore: false, candles: older });
      asyncOlder$.complete();

      expect(component.isLoadingOlder()).toBe(false);
      const afterList = component.candles();
      expect(afterList.length).toBe(beforeLen + 50);

      // Verify chronological ordering and zero duplicate timestamps
      for (let i = 1; i < afterList.length; i++) {
        expect(afterList[i].timestamp).toBeGreaterThan(afterList[i - 1].timestamp);
      }

      // Verify exact screen X position preservation before vs after prepend (zero jump)
      const newIdx = afterList.findIndex(c => c.timestamp === anchorBar.timestamp);
      transformer.update(component.getTransformSnapshot(), spacing, 'normal');
      const xAfterPrepend = transformer.indexToScreenX(newIdx, afterList.length);
      expect(xAfterPrepend).toBe(xBeforePrepend);

      // Should not re-request after hasMore became false
      const callCount = mockMarketData.getHistoricalCandles.mock.calls.length;
      component.loadOlderCandlesIfNeeded();
      expect(mockMarketData.getHistoricalCandles.mock.calls.length).toBe(callCount);
    });
  });

  describe('Vertical Panning, Auto-Scale & Scale Lock', () => {
    it('does not shift price bounds vertically while autoScale is enabled and never silently disables autoScale', () => {
      state.selectDrawingTool('hand');
      fixture.detectChanges();
      const snapBefore = component.getTransformSnapshot();

      component.onPointerDown(makePointerEvent(400, 250));
      component.onPointerMove(makePointerEvent(400, 330));
      component.onPointerUp(makePointerEvent(400, 330));

      const snapAfter = component.getTransformSnapshot();
      expect(component.settings.autoScale).toBe(true);
      expect(snapAfter.minPrice).toBeCloseTo(snapBefore.minPrice, 4);
      expect(snapAfter.maxPrice).toBeCloseTo(snapBefore.maxPrice, 4);
    });

    it('pans vertically when autoScale is disabled and scale is unlocked without altering candle data', () => {
      state.selectDrawingTool('hand');
      component.toggleAutoScale(); // autoScale = false
      fixture.detectChanges();

      const snapBefore = component.getTransformSnapshot();
      const candleSampleBefore = { ...component.candles()[0] };

      component.onPointerDown(makePointerEvent(400, 200));
      component.onPointerMove(makePointerEvent(400, 250)); // drag down 50px
      component.onPointerUp(makePointerEvent(400, 250));

      const snapAfter = component.getTransformSnapshot();
      expect(snapAfter.minPrice).toBeGreaterThan(snapBefore.minPrice);
      expect(snapAfter.maxPrice).toBeGreaterThan(snapBefore.maxPrice);
      expect(component.candles()[0]).toEqual(candleSampleBefore);
    });

    it('blocks vertical pan and price-axis drag scaling when lockScale is enabled', () => {
      state.selectDrawingTool('hand');
      component.toggleAutoScale(); // manual mode
      component.toggleLockScale(); // lockScale = true
      fixture.detectChanges();

      const snapBefore = component.getTransformSnapshot();
      component.onPointerDown(makePointerEvent(400, 200));
      component.onPointerMove(makePointerEvent(400, 280));
      component.onPointerUp(makePointerEvent(400, 280));

      expect(component.getTransformSnapshot().minPrice).toBe(snapBefore.minPrice);
      expect(component.getTransformSnapshot().maxPrice).toBe(snapBefore.maxPrice);

      // Also blocked on right price scale drag
      component.onPointerDown(makePointerEvent(830, 200));
      component.onPointerMove(makePointerEvent(830, 300));
      component.onPointerUp(makePointerEvent(830, 300));
      expect(component.getTransformSnapshot().minPrice).toBe(snapBefore.minPrice);
    });

    it('restores autoScale, unlocks scale, returns to latest price on resetView', () => {
      component.toggleAutoScale();
      component.toggleLockScale();
      component.zoomStep(1.5);
      component.resetView();

      expect(component.settings.autoScale).toBe(true);
      expect(component.settings.lockScale).toBe(false);
      expect(component.getTransformSnapshot().scrollOffset).toBe(0);
    });
  });

  describe('Zoom & Axis Interactions', () => {
    it('supports cursor-centered mouse wheel zoom, zoom controls, price axis drag, and time axis drag', () => {
      const startSpacing = component.settings.barSpacing;
      component.onWheel({ clientX: 500, clientY: 250, deltaY: -100, preventDefault: jest.fn() } as unknown as WheelEvent);
      expect(component.settings.barSpacing).toBeGreaterThan(startSpacing);

      component.zoomStep(0.8);
      const afterZoomOut = component.settings.barSpacing;
      expect(afterZoomOut).toBeLessThan(startSpacing * 1.15);

      // Time axis drag (y > transform.height = 500)
      component.onPointerDown(makePointerEvent(400, 512));
      expect(component.overlayCursor()).toBe('ew-resize');
      component.onPointerMove(makePointerEvent(460, 512));
      expect(component.settings.barSpacing).toBeGreaterThan(afterZoomOut);
      component.onPointerUp(makePointerEvent(460, 512));

      // Right Price axis drag (x > transform.width = 800) disables autoScale intentionally & scales Y range
      const prePriceSpan = component.getTransformSnapshot().maxPrice - component.getTransformSnapshot().minPrice;
      component.onPointerDown(makePointerEvent(830, 200));
      expect(component.overlayCursor()).toBe('ns-resize');
      component.onPointerMove(makePointerEvent(830, 300));
      const postPriceSpan = component.getTransformSnapshot().maxPrice - component.getTransformSnapshot().minPrice;
      expect(component.settings.autoScale).toBe(false);
      expect(postPriceSpan).toBeGreaterThan(prePriceSpan);
      component.onPointerUp(makePointerEvent(830, 300));
    });
  });

  describe('Drawing Tool Compatibility, Cancellation & Focus Loss', () => {
    it('does not create or select/drag drawings when hand tool is active', () => {
      drawingState.addDrawing('horizontal', 'NSE:RELIANCE', [{ time: initialBars[140].timestamp, price: initialBars[140].close }]);
      drawingState.selectDrawing(null);
      const initialDrawingSnapshot = JSON.stringify(drawingState.drawings());

      state.selectDrawingTool('hand');
      fixture.detectChanges();

      // Drag right over the drawing position
      const transformer = (component as any).renderer.transformer;
      const drawY = transformer.priceToScreenY(initialBars[140].close);
      component.onPointerDown(makePointerEvent(700, drawY));
      component.onPointerMove(makePointerEvent(750, drawY));
      component.onPointerUp(makePointerEvent(750, drawY));

      expect(drawingState.selectedDrawingId()).toBeNull();
      expect(JSON.stringify(drawingState.drawings())).toBe(initialDrawingSnapshot);
      expect(component.getTransformSnapshot().scrollOffset).toBeLessThan(0);
    });

    it('creates horizontal drawings cleanly when trend/horizontal tool is active and clears partial points on switch to hand', () => {
      state.selectDrawingTool('trendline');
      fixture.detectChanges();
      component.onPointerDown(makePointerEvent(300, 200)); // first point of 2-point trendline

      // Switching to hand discards partial drawing cleanly
      state.selectDrawingTool('hand');
      fixture.detectChanges();
      component.onPointerDown(makePointerEvent(400, 250));
      expect(drawingState.drawings().length).toBe(0);
    });

    it('recovers cleanly from pointercancel, pointerleave while dragging, and window blur', () => {
      state.selectDrawingTool('hand');
      fixture.detectChanges();

      component.onPointerDown(makePointerEvent(400, 250));
      expect(component.isPanDragging()).toBe(true);

      // Leaving canvas while captured drag is in progress keeps pan active
      component.onPointerLeave(makePointerEvent(-10, 250));
      expect(component.isPanDragging()).toBe(true);

      // Pointer cancel resets cleanly
      component.onPointerCancel(makePointerEvent(-10, 250));
      expect(component.isPanDragging()).toBe(false);
      expect(component.overlayCursor()).toBe('grab');

      // Window blur resets active drag state
      component.onPointerDown(makePointerEvent(400, 250));
      expect(component.isPanDragging()).toBe(true);
      component.onWindowBlur();
      expect(component.isPanDragging()).toBe(false);
    });
  });

  describe('Touch Navigation, Pinch Zoom & Realtime Updates Regression', () => {
    it('supports single-touch drag pan and two-finger pinch zoom', () => {
      const sens = DEFAULT_CHART_INTERACTION.horizontalPanSensitivity;
      component.onPointerDown(makePointerEvent(300, 250, { pointerId: 10, pointerType: 'touch' }));
      component.onPointerMove(makePointerEvent(390, 250, { pointerId: 10, pointerType: 'touch' }));
      expect(component.getTransformSnapshot().scrollOffset).toBeCloseTo(-10 * sens, 4);

      // Add second touch pointer -> pinch widen
      component.onPointerDown(makePointerEvent(490, 250, { pointerId: 11, pointerType: 'touch' }));
      const baseSpacing = component.settings.barSpacing;
      component.onPointerMove(makePointerEvent(590, 250, { pointerId: 11, pointerType: 'touch' }));
      expect(component.settings.barSpacing).toBeGreaterThan(baseSpacing);

      component.onPointerUp(makePointerEvent(590, 250, { pointerId: 11, pointerType: 'touch' }));
      component.onPointerUp(makePointerEvent(390, 250, { pointerId: 10, pointerType: 'touch' }));
    });

    it('preserves indicators, realtime ticks, and syncs multi-chart visible range during pan navigation', () => {
      indicatorState.addIndicator('sma', { period: 10 });
      fixture.detectChanges();

      const syncedEvents: any[] = [];
      const sub = syncBus.visibleRangeEvents$.subscribe(e => syncedEvents.push(e));

      // Pan back in history
      const sens = DEFAULT_CHART_INTERACTION.horizontalPanSensitivity;
      state.selectDrawingTool('hand');
      fixture.detectChanges();
      component.onPointerDown(makePointerEvent(400, 250));
      component.onPointerMove(makePointerEvent(490, 250));
      component.onPointerUp(makePointerEvent(490, 250));
      expect(syncedEvents.length).toBeGreaterThan(0);
      expect(component.getTransformSnapshot().scrollOffset).toBeCloseTo(-10 * sens, 4);

      // Realtime tick arrives while panned back -> updates latest bar without jumping scrollOffset back to 0
      const latestTs = component.candles()[component.candles().length - 1].timestamp;
      tickStream$.next({
        symbol: 'NSE:RELIANCE',
        candle: { timestamp: latestTs, open: 1358, high: 1365, low: 1355, close: 1364, volume: 250 }
      });

      expect(component.getTransformSnapshot().scrollOffset).toBeCloseTo(-10 * sens, 4);
      expect(component.candles()[component.candles().length - 1].close).toBe(1364);
      sub.unsubscribe();
    });

    it('handles symbol switch, timeframe switch, and resize cleanly during navigation', () => {
      const sens = DEFAULT_CHART_INTERACTION.horizontalPanSensitivity;
      state.selectDrawingTool('hand');
      component.onPointerDown(makePointerEvent(400, 250));
      component.onPointerMove(makePointerEvent(490, 250));
      component.onPointerUp(makePointerEvent(490, 250));
      expect(component.getTransformSnapshot().scrollOffset).toBeCloseTo(-10 * sens, 4);

      // Switch timeframe resets cleanly and loads fresh candles
      state.setTimeframe('1h');
      fixture.detectChanges();
      expect(component.getTransformSnapshot().scrollOffset).toBe(0);

      // Switch symbol updates seamlessly
      state.setSymbol('NSE:TCS');
      fixture.detectChanges();
      expect(mockMarketData.getHistoricalCandles).toHaveBeenCalledWith('NSE:TCS', '1h', 320);

      // Resize clamps viewport gracefully
      Object.defineProperty(component.wrapperRef.nativeElement, 'getBoundingClientRect', {
        value: () => ({ left: 0, top: 0, width: 465, height: 328, right: 465, bottom: 328 }),
        configurable: true
      });
      (component as any).handleResize();
      expect(component.getTransformSnapshot().width).toBe(465 - component.settings.rightPriceScaleWidth);
    });
  });

  describe('Axis Sensitivity, Cursor Zoom Anchoring, Double-Click Reset & Manual Scale Preservation', () => {
    it('keeps hovered candle anchored near cursor X during mouse wheel zoom', () => {
      const anchorX = 480;
      const len = component.candles().length;
      const beforeTransformer = new CoordinateTransformer(component.getTransformSnapshot(), component.settings.barSpacing, 'normal');
      const hoveredIdx = beforeTransformer.screenXToIndex(anchorX, len);
      const xBefore = beforeTransformer.indexToScreenX(hoveredIdx, len);

      component.onWheel({ clientX: anchorX, clientY: 250, deltaY: -100, deltaMode: 0, preventDefault: jest.fn() } as unknown as WheelEvent);

      const afterTransformer = new CoordinateTransformer(component.getTransformSnapshot(), component.settings.barSpacing, 'normal');
      const xAfter = afterTransformer.indexToScreenX(hoveredIdx, len);
      expect(Math.abs(xAfter - xBefore)).toBeLessThan(component.settings.barSpacing);
    });

    it('zooms vertical price scale on wheel over Y-axis and restores auto-scale on Y-axis double-click', () => {
      const spanBefore = component.getTransformSnapshot().maxPrice - component.getTransformSnapshot().minPrice;
      expect(component.settings.autoScale).toBe(true);

      // Wheel over right price scale (x = 830 > transform.width = 797)
      component.onWheel({ clientX: 830, clientY: 250, deltaY: 100, deltaMode: 0, preventDefault: jest.fn() } as unknown as WheelEvent);
      const spanAfter = component.getTransformSnapshot().maxPrice - component.getTransformSnapshot().minPrice;
      expect(component.settings.autoScale).toBe(false);
      expect(spanAfter).toBeGreaterThan(spanBefore);

      // Double-click right price scale restores auto-scale
      component.onDoubleClick({ clientX: 830, clientY: 250 } as unknown as MouseEvent);
      expect(component.settings.autoScale).toBe(true);
      const spanRestored = component.getTransformSnapshot().maxPrice - component.getTransformSnapshot().minPrice;
      expect(spanRestored).toBeCloseTo(spanBefore, 2);
    });

    it('resets barSpacing and scrollOffset on bottom time-axis double-click', () => {
      component.zoomStep(1.6);
      state.selectDrawingTool('hand');
      component.onPointerDown(makePointerEvent(300, 250));
      component.onPointerMove(makePointerEvent(420, 250));
      component.onPointerUp(makePointerEvent(420, 250));

      expect(component.settings.barSpacing).not.toBe(DEFAULT_CHART_SETTINGS.barSpacing);
      expect(component.getTransformSnapshot().scrollOffset).not.toBe(0);

      component.onDoubleClick({ clientX: 400, clientY: 515 } as unknown as MouseEvent);
      expect(component.settings.barSpacing).toBe(DEFAULT_CHART_SETTINGS.barSpacing);
      expect(component.getTransformSnapshot().scrollOffset).toBe(0);
    });

    it('preserves manual Y-axis scale during horizontal pan, horizontal zoom, and realtime ticks', () => {
      // Enter manual scale via Y-axis drag
      component.onPointerDown(makePointerEvent(830, 200));
      component.onPointerMove(makePointerEvent(830, 300));
      component.onPointerUp(makePointerEvent(830, 300));
      expect(component.settings.autoScale).toBe(false);

      const manualMin = component.getTransformSnapshot().minPrice;
      const manualMax = component.getTransformSnapshot().maxPrice;

      // Horizontal pan must not reset manual Y-axis range
      state.selectDrawingTool('hand');
      component.onPointerDown(makePointerEvent(400, 250));
      component.onPointerMove(makePointerEvent(500, 250));
      component.onPointerUp(makePointerEvent(500, 250));
      expect(component.getTransformSnapshot().minPrice).toBeCloseTo(manualMin, 4);
      expect(component.getTransformSnapshot().maxPrice).toBeCloseTo(manualMax, 4);

      // Horizontal zoom must not reset manual Y-axis range
      component.zoomStep(1.2);
      expect(component.getTransformSnapshot().minPrice).toBeCloseTo(manualMin, 4);
      expect(component.getTransformSnapshot().maxPrice).toBeCloseTo(manualMax, 4);

      // Realtime tick must not reset manual Y-axis range
      const latestTs = component.candles()[component.candles().length - 1].timestamp;
      tickStream$.next({
        symbol: 'NSE:RELIANCE',
        candle: { timestamp: latestTs, open: 1358, high: 1420, low: 1300, close: 1410, volume: 300 }
      });
      expect(component.getTransformSnapshot().minPrice).toBeCloseTo(manualMin, 4);
      expect(component.getTransformSnapshot().maxPrice).toBeCloseTo(manualMax, 4);
    });

    it('scales logarithmic Y-axis safely without collapsing below zero', () => {
      component.setScaleMode('logarithmic');
      component.onPointerDown(makePointerEvent(830, 200));
      component.onPointerMove(makePointerEvent(830, 320));
      component.onPointerUp(makePointerEvent(830, 320));

      const snap = component.getTransformSnapshot();
      expect(snap.minPrice).toBeGreaterThan(0);
      expect(snap.maxPrice).toBeGreaterThan(snap.minPrice);
    });

    it('restores saved scrollOffset and barSpacing for the same symbol and timeframe after reload', () => {
      state.selectDrawingTool('hand');
      component.zoomStep(1.3);
      component.onPointerDown(makePointerEvent(400, 250));
      component.onPointerMove(makePointerEvent(520, 250));
      component.onPointerUp(makePointerEvent(520, 250));

      const savedOffset = component.getTransformSnapshot().scrollOffset;
      const savedSpacing = component.settings.barSpacing;
      expect(savedOffset).toBeLessThan(0);

      // Simulate page refresh / component re-creation for the same symbol & timeframe
      const fixture2 = TestBed.createComponent(ChartContainerComponent);
      const comp2 = fixture2.componentInstance;
      fixture2.detectChanges();
      Object.defineProperty(comp2.wrapperRef.nativeElement, 'getBoundingClientRect', {
        value: () => ({ left: 0, top: 0, width: 865, height: 528, right: 865, bottom: 528 }),
        configurable: true
      });
      (comp2 as any).handleResize();

      expect(comp2.settings.barSpacing).toBeCloseTo(savedSpacing, 4);
      expect(comp2.getTransformSnapshot().scrollOffset).toBeCloseTo(savedOffset, 4);
      fixture2.destroy();
    });
  });
});
